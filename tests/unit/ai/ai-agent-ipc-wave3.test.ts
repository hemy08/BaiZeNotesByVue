/**
 * 1.5.8 Wave 3：AI IPC 扩展单测（MCP 动态工具注入 + 插件工具路由 + hidden 桥不截断）
 *
 * 覆盖：
 * 1. `AI.CHAT_WITH_TOOLS`：MCP 工具按请求注入（名称 `mcp:<server>:<tool>`、schema 来自
 *    主进程缓存重建、描述使用服务器描述）；未请求 MCP 工具时不注入；注入上限；
 * 2. `AI.EXECUTE_TOOL` 路由：`mcp:*` → mcp-client（approved 透传）；`plugin.*` → 插件桥；
 *    `plugin-file.read/write` hidden 桥结果不截断（二进制完整性）；P1 模型可见文件工具 →
 *    UNSUPPORTED_TOOL（由渲染层执行）；
 * 3. 每次执行（含失败）写脱敏审计日志（toolId/ok/code/bytes/args）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

const mocks = vi.hoisted(() => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('electron', () => ({
    app: {
        getPath: () => os.tmpdir(),
        getVersion: () => '1.5.8-test',
        getAppPath: () => os.tmpdir(),
        isPackaged: false
    },
    safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.from('cipher'),
        decryptString: () => ''
    },
    shell: { showItemInFolder: vi.fn(), openExternal: vi.fn(), trashItem: vi.fn() },
    BrowserWindow: class {},
    ipcMain: { on: vi.fn(), handle: vi.fn() }
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: mocks.logger }))

import type { AiConfigSnapshot, AiToolDefinitionLite } from '../../../src/shared/types/ai'
import type { AiConfigStore } from '../../../src/main/ai/config-store'
import type {
    AiFetchLike,
    AiHttpResponseLike,
    AiProviderToolDefinition
} from '../../../src/main/ai/providers/types'
import type { McpClientManager } from '../../../src/main/mcp/mcp-client'
import type { AiAgentAuditEntry } from '../../../src/main/ai/agent-audit'
import { aiChatWithTools, aiExecuteTool } from '../../../src/main/ipc/llm/ai-ipc'
import { bytesToBase64, encodeUtf8 } from '../../../src/shared/utils/plugin-tool-runner'

/* ============================ 通用替身 ============================ */

/** 构造配置存储替身（本地 Ollama 模型） */
function makeStore(): AiConfigStore {
    const snapshot = (): AiConfigSnapshot => ({
        enabled: true,
        models: [
            {
                id: 'local-qwen',
                name: '本地 Qwen',
                provider: 'local',
                localProvider: 'ollama',
                baseUrl: '',
                model: 'qwen2.5',
                apiKeyConfigured: false
            }
        ],
        defaultModelId: 'local-qwen',
        apiKeyStorage: 'memory'
    })
    return {
        getSnapshot: vi.fn(async () => snapshot()),
        save: vi.fn(async () => snapshot()),
        getRuntimeApiKey: vi.fn(async () => null)
    }
}

/** Ollama 响应替身 */
function ollamaResponse(content: string): AiHttpResponseLike {
    return {
        ok: true,
        status: 200,
        statusText: '',
        text: async () =>
            JSON.stringify({
                model: 'qwen2.5',
                message: { role: 'assistant', content }
            })
    }
}

/** fetch 替身：捕获 /api/chat 请求体的 tools */
function makeFetch(): {
    fetchImpl: AiFetchLike
    calls: Array<{ url: string; body: Record<string, unknown> }>
} {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchImpl: AiFetchLike = async (url, init) => {
        calls.push({
            url,
            body:
                typeof init.body === 'string'
                    ? (JSON.parse(init.body) as Record<string, unknown>)
                    : {}
        })
        return ollamaResponse('好的')
    }
    return { fetchImpl, calls }
}

/** MCP 工具描述（主进程缓存重建形态） */
function mcpProviderTool(name: string): AiProviderToolDefinition {
    return {
        name,
        description: `MCP 服务器工具 ${name}`,
        parameters: {
            type: 'object',
            properties: { query: { type: 'string', description: '查询关键词' } },
            required: ['query']
        }
    }
}

/** MCP 管理器替身 */
function makeMcpManager(overrides: Record<string, unknown> = {}): McpClientManager {
    return {
        getAgentToolDefinitions: vi.fn(async () => [
            mcpProviderTool('mcp:srv-1:search'),
            mcpProviderTool('mcp:srv-1:read')
        ]),
        executeTool: vi.fn(async () => ({
            ok: true,
            result: '{"content":[{"type":"text","text":"mcp-result"}]}'
        })),
        ...overrides
    } as unknown as McpClientManager
}

/** 渲染层工具描述（只带名称；主进程会重建 schema） */
function requestedTool(name: string): AiToolDefinitionLite {
    return {
        name,
        description: '渲染层描述',
        parameters: { type: 'object', properties: {}, required: [] }
    }
}

let workspaceRoot = ''
let auditEntries: AiAgentAuditEntry[] = []

beforeEach(async () => {
    vi.clearAllMocks()
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-ai-ipc-wave3-'))
    auditEntries = []
})

afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true })
})

/** 公共 deps：临时工作区根 + 审计 spy */
function baseDeps(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        rootPath: workspaceRoot,
        auditWriter: (entry: AiAgentAuditEntry) => {
            auditEntries.push(entry)
            return true
        },
        ...overrides
    }
}

describe('AI.CHAT_WITH_TOOLS：MCP 动态工具注入', () => {
    it('渲染层请求 MCP 工具 → 模型工具列表包含（schema 按主进程缓存重建、描述用服务器描述）', async () => {
        const { fetchImpl, calls } = makeFetch()
        const mcpManager = makeMcpManager()
        const result = await aiChatWithTools(
            {
                messages: [{ role: 'user', content: '搜索' }],
                tools: [requestedTool('read_file'), requestedTool('mcp:srv-1:search')]
            },
            { store: makeStore(), fetchImpl, mcpManager } as never
        )
        expect(result.ok).toBe(true)
        const chatBody = calls[0].body as {
            tools?: Array<{
                function?: {
                    name?: string
                    description?: string
                    parameters?: { required?: string[] }
                }
            }>
        }
        const toolNames = (chatBody.tools ?? []).map((tool) => tool.function?.name)
        expect(toolNames).toContain('read_file')
        expect(toolNames).toContain('mcp:srv-1:search')
        expect(toolNames).not.toContain('mcp:srv-1:read')
        const mcpTool = (chatBody.tools ?? []).find(
            (tool) => tool.function?.name === 'mcp:srv-1:search'
        )!
        expect(mcpTool.function?.description).toBe('MCP 服务器工具 mcp:srv-1:search')
        expect(mcpTool.function?.parameters?.required).toEqual(['query'])
    })

    it('未请求 MCP 工具（只请求内置工具）→ 不注入 MCP；缺省 tools（全量）→ 注入已连接 MCP', async () => {
        const { fetchImpl, calls } = makeFetch()
        const mcpManager = makeMcpManager()
        const limited = await aiChatWithTools(
            {
                messages: [{ role: 'user', content: 'hi' }],
                tools: [requestedTool('read_file')]
            },
            { store: makeStore(), fetchImpl, mcpManager } as never
        )
        expect(limited.ok).toBe(true)
        const toolNames = (
            (calls[0].body as { tools?: Array<{ function?: { name?: string } }> }).tools ?? []
        ).map((tool) => tool.function?.name)
        expect(toolNames).not.toContain('mcp:srv-1:search')
        expect(mcpManager.getAgentToolDefinitions).not.toHaveBeenCalled()

        const all = await aiChatWithTools({ messages: [{ role: 'user', content: 'hi' }] }, {
            store: makeStore(),
            fetchImpl,
            mcpManager
        } as never)
        expect(all.ok).toBe(true)
        const allNames = (
            (calls[1].body as { tools?: Array<{ function?: { name?: string } }> }).tools ?? []
        ).map((tool) => tool.function?.name)
        expect(allNames).toContain('mcp:srv-1:search')
        expect(allNames).toContain('read_file')
        expect(allNames).toContain('plugin.json-format')
    })

    it('MCP 工具列表读取异常 → 本轮仅内置工具（不阻断对话）', async () => {
        const { fetchImpl, calls } = makeFetch()
        const mcpManager = makeMcpManager({
            getAgentToolDefinitions: vi.fn(async () => {
                throw new Error('mcp down')
            })
        })
        const result = await aiChatWithTools({ messages: [{ role: 'user', content: 'hi' }] }, {
            store: makeStore(),
            fetchImpl,
            mcpManager
        } as never)
        expect(result.ok).toBe(true)
        const names = (
            (calls[0].body as { tools?: Array<{ function?: { name?: string } }> }).tools ?? []
        ).map((tool) => tool.function?.name)
        expect(names).toContain('read_file')
        expect(names).not.toContain('mcp:srv-1:search')
        expect(mocks.logger.warn).toHaveBeenCalled()
    })
})

describe('AI.EXECUTE_TOOL：Wave 3 路由', () => {
    it('mcp:* → mcp-client（approved 透传，结果回填并写审计）', async () => {
        const mcpManager = makeMcpManager({
            executeTool: vi.fn(async () => ({
                ok: true,
                result: 'mcp 工具结果',
                truncated: false
            }))
        })
        const result = await aiExecuteTool(
            {
                toolId: 'mcp:srv-1:search',
                input: { query: 'x' },
                approved: true
            },
            baseDeps({ mcpManager }) as never
        )
        expect(result).toMatchObject({
            ok: true,
            toolId: 'mcp:srv-1:search',
            result: 'mcp 工具结果'
        })
        expect(mcpManager.executeTool).toHaveBeenCalledWith(
            'mcp:srv-1:search',
            { query: 'x' },
            { approved: true }
        )
        expect(auditEntries).toHaveLength(1)
        expect(auditEntries[0]).toMatchObject({ toolId: 'mcp:srv-1:search', ok: true })
    })

    it('mcp 审批拒绝/调用失败 → 结构化错误码 + 审计 code', async () => {
        const mcpManager = makeMcpManager({
            executeTool: vi.fn(async () => ({
                ok: false,
                code: 'APPROVAL_REQUIRED',
                error: '未审批'
            }))
        })
        const result = await aiExecuteTool(
            { toolId: 'mcp:srv-1:search', input: {} },
            baseDeps({ mcpManager }) as never
        )
        expect(result).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' })
        expect(auditEntries[0]).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' })
    })

    it('plugin.* P0 工具 → 插件桥执行（8 KiB 截断）', async () => {
        const result = await aiExecuteTool(
            { toolId: 'plugin.json-format', input: { text: '{"a":1}' } },
            baseDeps() as never
        )
        expect(result.ok).toBe(true)
        const payload = JSON.parse((result as { result: string }).result)
        expect(payload).toMatchObject({ ok: true, tool: 'plugin.json-format' })
        expect(payload.output).toBe('{\n  "a": 1\n}')
        // 大输出截断
        const big = await aiExecuteTool(
            {
                toolId: 'plugin.json-format',
                input: {
                    text: JSON.stringify(Array.from({ length: 5000 }, (_u, index) => index)),
                    mode: 'minify'
                }
            },
            baseDeps() as never
        )
        expect(big.ok).toBe(true)
        expect((big as { truncated?: boolean }).truncated).toBe(true)
    })

    it('plugin-file.* 模型可见工具 → UNSUPPORTED_TOOL（渲染层执行桥）', async () => {
        for (const toolId of [
            'plugin-file.encrypt',
            'plugin-file.decrypt',
            'plugin-file.image-compress',
            'plugin-file.image-convert'
        ]) {
            const result = await aiExecuteTool({ toolId, input: {} }, baseDeps() as never)
            expect(result.ok, toolId).toBe(false)
            expect((result as { code?: string }).code, toolId).toBe('UNSUPPORTED_TOOL')
        }
    })

    it('hidden 文件桥：写入未审批 → APPROVAL_REQUIRED；读取结果不截断（>8 KiB）', async () => {
        const content = 'x'.repeat(20 * 1024)
        await fs.writeFile(path.join(workspaceRoot, 'big.md'), content, 'utf8')
        const read = await aiExecuteTool(
            { toolId: 'plugin-file.read', input: { path: 'big.md' } },
            baseDeps() as never
        )
        expect(read.ok).toBe(true)
        expect((read as { truncated?: boolean }).truncated).toBeUndefined()
        const payload = JSON.parse((read as { result: string }).result)
        expect(payload.dataBase64.length).toBeGreaterThan(8 * 1024)
        expect(Buffer.from(payload.dataBase64, 'base64').toString('utf8')).toBe(content)

        const deniedWrite = await aiExecuteTool(
            {
                toolId: 'plugin-file.write',
                input: { path: 'out.txt', dataBase64: bytesToBase64(encodeUtf8('hello')) }
            },
            baseDeps() as never
        )
        expect(deniedWrite.ok).toBe(false)
        expect((deniedWrite as { code?: string }).code).toBe('APPROVAL_REQUIRED')

        const write = await aiExecuteTool(
            {
                toolId: 'plugin-file.write',
                input: { path: 'out.txt', dataBase64: bytesToBase64(encodeUtf8('hello')) },
                approved: true
            },
            baseDeps() as never
        )
        expect(write.ok).toBe(true)
        expect(await fs.readFile(path.join(workspaceRoot, 'out.txt'), 'utf8')).toBe('hello')
    })
})

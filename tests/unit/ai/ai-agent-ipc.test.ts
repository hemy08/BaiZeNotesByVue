/**
 * 1.5.8 Wave 1：AI Agent 通道单测（Provider tool-calling + IPC 业务入口）
 *
 * 覆盖：
 * 1. Provider `chatWithTools`：
 *    - Ollama：`POST /api/chat` 带 `tools`（`{ type:'function', function:{...} }`）、
 *      `message.tool_calls`（arguments 对象/字符串）归一化、tool 角色/assistant.tool_calls 回填；
 *    - OpenAI 兼容：`POST /chat/completions` 带 `tools` + `tool_choice:'auto'`、
 *      `choices[0].message.tool_calls`（arguments 字符串）、`content:null` 兼容；
 *    - 服务不支持 tools（HTTP 400 + 响应含 tool 关键词）→ `AI_TOOLS_UNSUPPORTED`；
 *    - 空内容且无 tool_calls → AI_EMPTY_RESPONSE；鉴权失败 → AI_AUTH_ERROR；
 * 2. 归一化工具函数：isAiToolsUnsupportedError / normalizeAiToolCalls / normalizeToolCallArguments；
 * 3. IPC `aiChatWithTools`：未启用/模型不存在/成功（10 个只读工具描述 + 只读工具名）/
 *    不支持 tools → supportsTools=false / 非法载荷（空 messages、未知工具名）；
 * 4. IPC `aiExecuteTool`：成功（临时工作区 + 审计 spy）/ 未知工具 / 非法载荷 /
 *    失败也写审计（ok=false + code）/ 审计写入异常不影响工具结果；
 * 5. 注册：新通道经 withSenderCheck 注册且非受信 sender 被拒绝。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const mocks = vi.hoisted(() => ({
    registerHandleOnce: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('electron', () => ({
    app: {
        getPath: () => os.tmpdir(),
        getVersion: () => '1.0.0-test',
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

vi.mock('../../../src/main/ipc/ipc-listener-manager', () => ({
    ipcListenerManager: { registerHandleOnce: mocks.registerHandleOnce }
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: mocks.logger }))

import { IPC } from '../../../src/shared/ipc-channels'
import type { AiConfigSnapshot, AiModelConfig } from '../../../src/shared/types/ai'
import { AI_TOOL_DEFINITIONS } from '../../../src/shared/constants/ai/ai-tools'
import {
    aiChatWithTools,
    aiExecuteTool,
    aiQueryAgentHistory,
    aiRollbackAgentAction,
    AI_IPC_COMPONENT_ID,
    registerAiIpc
} from '../../../src/main/ipc/llm/ai-ipc'
import type { AiConfigStore } from '../../../src/main/ai/config-store'
import type { AiFetchLike, AiHttpResponseLike } from '../../../src/main/ai/providers/types'
import {
    isAiToolsUnsupportedError,
    normalizeAiToolCalls,
    normalizeToolCallArguments
} from '../../../src/main/ai/providers/types'
import { createOllamaProvider } from '../../../src/main/ai/providers/ollama'
import { createOpenAiCompatibleProvider } from '../../../src/main/ai/providers/openai-compatible'
import { AiProviderError } from '../../../src/main/ai/errors'
import type { AiAgentAuditEntry } from '../../../src/main/ai/agent-audit'
import { appState } from '../../../src/main/utils/app/app-state'
import {
    isUntrustedSenderResult,
    resetTrustedSenderRegistry,
    setTrustedMainWindow
} from '../../../src/main/utils/ipc/ipc-security'

/* ============================ 通用替身 ============================ */

/** 构造模型配置（本地 Ollama） */
function makeModel(overrides: Partial<AiModelConfig> = {}): AiModelConfig {
    return {
        id: 'local-qwen',
        name: '本地 Qwen',
        provider: 'local',
        localProvider: 'ollama',
        baseUrl: '',
        model: 'qwen2.5',
        ...overrides
    }
}

/** 构造配置存储替身 */
function makeStore(enabled = true): AiConfigStore {
    const models = [makeModel()]
    const snapshot = (): AiConfigSnapshot => ({
        enabled,
        models: models.map((model) => ({ ...model, apiKeyConfigured: false })),
        defaultModelId: models[0].id,
        apiKeyStorage: 'memory'
    })
    return {
        getSnapshot: vi.fn(async () => snapshot()),
        save: vi.fn(async () => snapshot()),
        getRuntimeApiKey: vi.fn(async () => null)
    }
}

/** 构造 fetch 响应替身 */
function response(status: number, body: unknown): AiHttpResponseLike {
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return { ok: status >= 200 && status < 300, status, statusText: '', text: async () => text }
}

/** 构造 fetch 替身（记录 URL/请求体） */
function makeFetch(
    status: number,
    body: unknown
): {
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
        return response(status, body)
    }
    return { fetchImpl, calls }
}

/** 断言抛出的 AiProviderError code */
async function expectProviderErrorCode(
    action: () => Promise<unknown>,
    code: string
): Promise<AiProviderError> {
    try {
        await action()
    } catch (error) {
        expect(error).toBeInstanceOf(AiProviderError)
        expect((error as AiProviderError).code).toBe(code)
        return error as AiProviderError
    }
    throw new Error(`期望抛出 AiProviderError(${code})，但调用成功返回`)
}

const TOOL_DEFINITIONS = [
    {
        name: 'read_file',
        description: '读取工作区文本文件',
        parameters: {
            type: 'object' as const,
            properties: { path: { type: 'string', description: '路径', maxLength: 4096 } },
            required: ['path']
        }
    }
]

/* ============================ 一、Provider tool-calling ============================ */

describe('Ollama Provider chatWithTools', () => {
    it('请求体：tools 采用 { type:function, function:{ name, description, parameters } } + stream=false', async () => {
        const { fetchImpl, calls } = makeFetch(200, {
            message: { role: 'assistant', content: '完成' }
        })
        const provider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl
        })
        const result = await provider.chatWithTools!(
            [{ role: 'user', content: '读取 a.md' }],
            TOOL_DEFINITIONS
        )
        expect(result).toMatchObject({ content: '完成', toolCalls: [], model: 'qwen2.5' })
        const request = calls[0]
        expect(request.url).toContain('/api/chat')
        expect(request.body).toMatchObject({
            model: 'qwen2.5',
            stream: false,
            tools: [
                {
                    type: 'function',
                    function: {
                        name: 'read_file',
                        description: '读取工作区文本文件',
                        parameters: { type: 'object', required: ['path'] }
                    }
                }
            ]
        })
    })

    it('返回 tool_calls（arguments 为对象或字符串）→ 归一化为 JSON 字符串 + 生成稳定 id', async () => {
        const { fetchImpl } = makeFetch(200, {
            message: {
                role: 'assistant',
                content: '',
                tool_calls: [
                    { function: { name: 'read_file', arguments: { path: 'notes/a.md' } } },
                    { function: { name: 'list_dir', arguments: '{"path":"notes"}' } }
                ]
            }
        })
        const provider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl
        })
        const result = await provider.chatWithTools!(
            [{ role: 'user', content: 'hi' }],
            TOOL_DEFINITIONS
        )
        expect(result.toolCalls).toHaveLength(2)
        expect(result.toolCalls[0]).toMatchObject({
            id: 'tool-call-1',
            name: 'read_file',
            arguments: '{"path":"notes/a.md"}'
        })
        expect(result.toolCalls[1]).toMatchObject({
            id: 'tool-call-2',
            name: 'list_dir',
            arguments: '{"path":"notes"}'
        })
    })

    it('tool 角色结果/assistant.tool_calls 回填为 Ollama 线上格式（arguments 为对象）', async () => {
        const { fetchImpl, calls } = makeFetch(200, {
            message: { role: 'assistant', content: '最终回答' }
        })
        const provider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl
        })
        await provider.chatWithTools!(
            [
                { role: 'user', content: '问题' },
                {
                    role: 'assistant',
                    content: '',
                    toolCalls: [{ id: 'call-1', name: 'read_file', arguments: '{"path":"a.md"}' }]
                },
                {
                    role: 'tool',
                    content: '{"ok":true}',
                    toolCallId: 'call-1',
                    toolName: 'read_file'
                }
            ],
            TOOL_DEFINITIONS
        )
        const messages = calls[0].body.messages as Array<Record<string, unknown>>
        expect(messages[1]).toMatchObject({
            role: 'assistant',
            tool_calls: [{ function: { name: 'read_file', arguments: { path: 'a.md' } } }]
        })
        expect(messages[2]).toMatchObject({
            role: 'tool',
            content: '{"ok":true}',
            tool_name: 'read_file'
        })
    })

    it('服务不支持 tools（HTTP 400 + 响应含 tool/not support）→ AI_TOOLS_UNSUPPORTED', async () => {
        const { fetchImpl } = makeFetch(400, {
            error: 'model "qwen2.5" does not support tools'
        })
        const provider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl
        })
        const error = await expectProviderErrorCode(
            () => provider.chatWithTools!([{ role: 'user', content: 'hi' }], TOOL_DEFINITIONS),
            'AI_TOOLS_UNSUPPORTED'
        )
        expect(error.message).toContain('不支持工具调用')
    })

    it('空内容且无 tool_calls → AI_EMPTY_RESPONSE；401 → AI_AUTH_ERROR', async () => {
        const emptyFetch = makeFetch(200, { message: { role: 'assistant', content: '' } })
        const emptyProvider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl: emptyFetch.fetchImpl
        })
        await expectProviderErrorCode(
            () => emptyProvider.chatWithTools!([{ role: 'user', content: 'hi' }], TOOL_DEFINITIONS),
            'AI_EMPTY_RESPONSE'
        )
        const authFetch = makeFetch(401, { error: 'unauthorized' })
        const authProvider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl: authFetch.fetchImpl
        })
        await expectProviderErrorCode(
            () => authProvider.chatWithTools!([{ role: 'user', content: 'hi' }], TOOL_DEFINITIONS),
            'AI_AUTH_ERROR'
        )
    })

    it('未实现 chatWithTools 的 Provider 由 IPC 层返回 supportsTools=false（接口为可选方法）', () => {
        // 接口契约：chatWithTools 为可选方法（兼容既有单测替身），IPC 层做能力探测
        const provider = createOllamaProvider({
            baseUrl: 'http://127.0.0.1:11434',
            model: 'qwen2.5',
            fetchImpl: makeFetch(200, {}).fetchImpl
        })
        expect(typeof provider.chatWithTools).toBe('function')
    })
})

describe('OpenAI 兼容 Provider chatWithTools', () => {
    it('请求体：tools + tool_choice=auto，带 Bearer 密钥', async () => {
        const { fetchImpl, calls } = makeFetch(200, {
            choices: [{ message: { role: 'assistant', content: '完成' } }]
        })
        const provider = createOpenAiCompatibleProvider({
            baseUrl: 'https://api.example.com/v1',
            model: 'deepseek-chat',
            apiKey: 'sk-test',
            serviceName: '远程 OpenAI 兼容接口',
            fetchImpl
        })
        const result = await provider.chatWithTools!(
            [{ role: 'user', content: 'hi' }],
            TOOL_DEFINITIONS
        )
        expect(result).toMatchObject({ content: '完成', toolCalls: [] })
        const request = calls[0]
        expect(request.url).toContain('/chat/completions')
        expect(request.body).toMatchObject({
            model: 'deepseek-chat',
            stream: false,
            tool_choice: 'auto',
            tools: [{ type: 'function', function: { name: 'read_file' } }]
        })
    })

    it('解析 choices[0].message.tool_calls（content 为 null 也合法）', async () => {
        const { fetchImpl } = makeFetch(200, {
            choices: [
                {
                    message: {
                        role: 'assistant',
                        content: null,
                        tool_calls: [
                            {
                                id: 'call_abc',
                                type: 'function',
                                function: { name: 'read_file', arguments: '{"path":"a.md"}' }
                            }
                        ]
                    }
                }
            ]
        })
        const provider = createOpenAiCompatibleProvider({
            baseUrl: 'https://api.example.com/v1',
            model: 'deepseek-chat',
            apiKey: 'sk-test',
            serviceName: '远程 OpenAI 兼容接口',
            fetchImpl
        })
        const result = await provider.chatWithTools!(
            [{ role: 'user', content: 'hi' }],
            TOOL_DEFINITIONS
        )
        expect(result.content).toBe('')
        expect(result.toolCalls).toEqual([
            { id: 'call_abc', name: 'read_file', arguments: '{"path":"a.md"}' }
        ])
    })

    it('tool 角色回填为 { role:tool, tool_call_id, content }', async () => {
        const { fetchImpl, calls } = makeFetch(200, {
            choices: [{ message: { role: 'assistant', content: 'ok' } }]
        })
        const provider = createOpenAiCompatibleProvider({
            baseUrl: 'https://api.example.com/v1',
            model: 'deepseek-chat',
            apiKey: 'sk-test',
            serviceName: '远程 OpenAI 兼容接口',
            fetchImpl
        })
        await provider.chatWithTools!(
            [
                { role: 'user', content: '问题' },
                { role: 'tool', content: '结果', toolCallId: 'call_abc', toolName: 'read_file' }
            ],
            TOOL_DEFINITIONS
        )
        const messages = calls[0].body.messages as Array<Record<string, unknown>>
        expect(messages[1]).toEqual({ role: 'tool', tool_call_id: 'call_abc', content: '结果' })
    })

    it('HTTP 400 + 响应提示 tools 不支持 → AI_TOOLS_UNSUPPORTED（消息不含密钥）', async () => {
        const { fetchImpl } = makeFetch(400, {
            error: { message: 'this model does not support tools' }
        })
        const provider = createOpenAiCompatibleProvider({
            baseUrl: 'https://api.example.com/v1',
            model: 'deepseek-chat',
            apiKey: 'sk-top-secret',
            serviceName: '远程 OpenAI 兼容接口',
            fetchImpl
        })
        const error = await expectProviderErrorCode(
            () => provider.chatWithTools!([{ role: 'user', content: 'hi' }], TOOL_DEFINITIONS),
            'AI_TOOLS_UNSUPPORTED'
        )
        expect(error.message).not.toContain('sk-top-secret')
    })
})

describe('tool-calling 归一化工具函数', () => {
    it('isAiToolsUnsupportedError：tool+unsupported 命中；无关 400 不误判', () => {
        expect(isAiToolsUnsupportedError(400, 'model does not support tools')).toBe(true)
        expect(isAiToolsUnsupportedError(400, 'unknown tool: foo')).toBe(true)
        expect(isAiToolsUnsupportedError(400, 'invalid request: bad temperature')).toBe(false)
        expect(isAiToolsUnsupportedError(500, '')).toBe(false)
    })

    it('normalizeToolCallArguments：字符串 trim / 对象 JSON / 空值空串', () => {
        expect(normalizeToolCallArguments('  {"a":1} ')).toBe('{"a":1}')
        expect(normalizeToolCallArguments({ a: 1 })).toBe('{"a":1}')
        expect(normalizeToolCallArguments(undefined)).toBe('')
        expect(normalizeToolCallArguments(123)).toBe('123')
    })

    it('normalizeAiToolCalls：过滤畸形项、生成缺省 id、上限截断', () => {
        const calls = normalizeAiToolCalls([
            'bad',
            { function: {} },
            { function: { name: 'read_file', arguments: '{}' } },
            { id: 'x', function: { name: 'list_dir', arguments: {} } }
        ])
        expect(calls).toHaveLength(2)
        expect(calls[0].id).toBe('tool-call-3')
        expect(calls[1]).toMatchObject({ id: 'x', name: 'list_dir', arguments: '{}' })
        expect(normalizeAiToolCalls('not-array')).toEqual([])
        expect(normalizeAiToolCalls(new Array(20).fill({ function: { name: 'x' } }))).toHaveLength(
            8
        )
    })
})

/* ============================ 二、IPC 业务入口 ============================ */

/** 构造 Ollama tool_calls 响应替身 */
function makeOllamaToolFetch(body: unknown, status = 200): AiFetchLike {
    return async () => response(status, body)
}

describe('aiChatWithTools（IPC 业务入口）', () => {
    it('未启用 → AI_NOT_CONFIGURED 结构化失败', async () => {
        const result = await aiChatWithTools(
            { messages: [{ role: 'user', content: 'hi' }] },
            { store: makeStore(false) }
        )
        expect(result).toMatchObject({ ok: false, code: 'AI_NOT_CONFIGURED' })
    })

    it('成功：注入 15 个工具描述（只读 + 写 + 执行）+ 系统安全提示（工具结果不可信）', async () => {
        const captured: Array<Record<string, unknown>> = []
        const fetchImpl: AiFetchLike = async (_url, init) => {
            captured.push(JSON.parse(String(init.body)) as Record<string, unknown>)
            return response(200, {
                message: {
                    role: 'assistant',
                    content: '',
                    tool_calls: [{ function: { name: 'read_file', arguments: { path: 'a.md' } } }]
                }
            })
        }
        const result = await aiChatWithTools(
            { messages: [{ role: 'user', content: '读取 a.md' }] },
            { store: makeStore(true), fetchImpl }
        )
        expect(result).toMatchObject({ ok: true, supportsTools: true, model: 'qwen2.5' })
        if (result.ok) {
            expect(result.toolCalls).toHaveLength(1)
            expect(result.content).toBeUndefined()
        }
        const request = captured[0]
        const tools = request.tools as Array<{ function: { name: string } }>
        expect(tools).toHaveLength(AI_TOOL_DEFINITIONS.length)
        expect(tools.map((tool) => tool.function.name)).toEqual(
            AI_TOOL_DEFINITIONS.map((tool) => tool.id)
        )
        // Wave 2：写工具/执行类工具也随注册表下发给模型（审批/确认由渲染层负责）
        const toolNames = tools.map((tool) => tool.function.name)
        expect(toolNames).toContain('write_file')
        expect(toolNames).toContain('run_terminal_command')
        const messages = request.messages as Array<{ role: string; content: string }>
        expect(messages[0].role).toBe('system')
        expect(messages[0].content).toContain('不可信')
        expect(messages[0].content).toContain('审批')
    })

    it('Agent 上下文（当前文档路径/选区）→ 系统提示附加上下文提示行（不泄漏绝对路径）', async () => {
        const captured: Array<Record<string, unknown>> = []
        const fetchImpl: AiFetchLike = async (_url, init) => {
            captured.push(JSON.parse(String(init.body)) as Record<string, unknown>)
            return response(200, { message: { role: 'assistant', content: 'ok' } })
        }
        const result = await aiChatWithTools(
            {
                messages: [{ role: 'user', content: 'hi' }],
                context: {
                    documentPath: 'C:\\workspace\\wiki\\topic.md',
                    documentContent: '当前正文',
                    selection: '选中片段',
                    workspaceMode: 'llm-wiki'
                }
            },
            { store: makeStore(true), fetchImpl }
        )
        expect(result).toMatchObject({ ok: true, content: 'ok' })
        const messages = captured[0].messages as Array<{ role: string; content: string }>
        expect(messages[0].role).toBe('system')
        expect(messages[0].content).toContain('topic.md')
        expect(messages[0].content).toContain('选中了部分文本')
        // 系统提示不包含用户主目录绝对路径（只提示文件名）
        expect(messages[0].content).not.toContain('C:\\workspace')
    })

    it('渲染层传入 tools 子集时只使用子集（仍按注册表重建 schema）', async () => {
        const captured: Array<Record<string, unknown>> = []
        const fetchImpl: AiFetchLike = async (_url, init) => {
            captured.push(JSON.parse(String(init.body)) as Record<string, unknown>)
            return response(200, { message: { role: 'assistant', content: 'ok' } })
        }
        const result = await aiChatWithTools(
            {
                messages: [{ role: 'user', content: 'hi' }],
                tools: [
                    {
                        name: 'read_file',
                        description: '读文件',
                        parameters: { type: 'object', properties: {}, required: [] }
                    }
                ]
            },
            { store: makeStore(true), fetchImpl }
        )
        expect(result).toMatchObject({ ok: true, content: 'ok' })
        const tools = captured[0].tools as Array<{
            function: { name: string; parameters: unknown }
        }>
        expect(tools).toHaveLength(1)
        expect(tools[0].function.name).toBe('read_file')
        expect(tools[0].function.parameters).toMatchObject({ type: 'object', required: ['path'] })
    })

    it('Provider 失败（非 tools 不支持）→ AI_HTTP_ERROR；非 Provider 异常也结构化兜底', async () => {
        const providerFailure = await aiChatWithTools(
            { messages: [{ role: 'user', content: 'hi' }] },
            {
                store: makeStore(true),
                fetchImpl: async () => response(500, { error: 'boom' })
            }
        )
        expect(providerFailure).toMatchObject({ ok: false, code: 'AI_HTTP_ERROR' })
        const throwingStore: AiConfigStore = {
            ...makeStore(true),
            getSnapshot: vi.fn(async () => {
                throw new Error('config boom')
            })
        }
        const unexpected = await aiChatWithTools(
            { messages: [{ role: 'user', content: 'hi' }] },
            { store: throwingStore }
        )
        expect(unexpected.ok).toBe(false)
    })

    it('服务不支持 tools → supportsTools=false（渲染层据此降级普通对话）', async () => {
        const result = await aiChatWithTools(
            { messages: [{ role: 'user', content: 'hi' }] },
            {
                store: makeStore(true),
                fetchImpl: makeOllamaToolFetch({ error: 'qwen2.5 does not support tools' }, 400)
            }
        )
        expect(result).toMatchObject({
            ok: false,
            supportsTools: false,
            code: 'AI_TOOLS_UNSUPPORTED'
        })
    })

    it('非法载荷：messages 为空 / 工具名未知 → AI_INVALID_PAYLOAD', async () => {
        await expect(
            aiChatWithTools({ messages: [] }, { store: makeStore(true) })
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
        await expect(
            aiChatWithTools(
                {
                    messages: [{ role: 'user', content: 'hi' }],
                    tools: [{ name: 'not_a_real_tool', description: 'x', parameters: {} }]
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
        await expect(
            aiChatWithTools(
                { messages: [{ role: 'tool', content: 'x' }] },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
    })
})

describe('aiExecuteTool（IPC 业务入口，只读工具 + 审计）', () => {
    let workspaceRoot = ''
    let auditEntries: AiAgentAuditEntry[] = []

    beforeEach(() => {
        appState._resetForTesting()
        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-agent-ipc-'))
        fs.mkdirSync(path.join(workspaceRoot, 'notes'), { recursive: true })
        fs.writeFileSync(path.join(workspaceRoot, 'notes', 'a.md'), '# A\n正文')
        appState.rootPath = workspaceRoot
        auditEntries = []
    })

    afterEach(() => {
        appState._resetForTesting()
        fs.rmSync(workspaceRoot, { recursive: true, force: true })
    })

    /** 采集审计日志的注入实现 */
    const auditWriter = (entry: AiAgentAuditEntry): boolean => {
        auditEntries.push(entry)
        return true
    }

    it('成功：返回工具结果并写审计（相对路径摘要，不含正文）', async () => {
        const result = await aiExecuteTool(
            { toolId: 'read_file', input: { path: 'notes/a.md' } },
            { rootPath: workspaceRoot, auditWriter }
        )
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.toolId).toBe('read_file')
            expect(result.result).toContain('正文')
        }
        expect(auditEntries).toHaveLength(1)
        expect(auditEntries[0]).toMatchObject({
            toolId: 'read_file',
            ok: true,
            args: { path: 'notes/a.md' }
        })
        expect(auditEntries[0].resultBytes).toBeGreaterThan(0)
        expect(JSON.stringify(auditEntries[0])).not.toContain('正文')
    })

    it('未知工具/写工具 → 失败结果仍写审计（ok=false + code）', async () => {
        const result = await aiExecuteTool(
            { toolId: 'delete_everything', input: {} },
            { rootPath: workspaceRoot, auditWriter }
        )
        expect(result).toMatchObject({ ok: false, code: 'UNKNOWN_TOOL' })
        expect(auditEntries).toHaveLength(1)
        expect(auditEntries[0]).toMatchObject({ ok: false, code: 'UNKNOWN_TOOL', resultBytes: 0 })
    })

    it('非法载荷 → INVALID_INPUT（不写审计、不抛异常）', async () => {
        const result = await aiExecuteTool({ toolId: 42 } as unknown, {
            rootPath: workspaceRoot,
            auditWriter
        })
        expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT' })
        expect(auditEntries).toHaveLength(0)
    })

    it('审计写入异常不影响工具结果（失败安全）', async () => {
        const result = await aiExecuteTool(
            { toolId: 'list_dir', input: {} },
            {
                rootPath: workspaceRoot,
                auditWriter: () => {
                    throw new Error('disk full')
                }
            }
        )
        expect(result.ok).toBe(true)
        expect(mocks.logger.warn).toHaveBeenCalled()
    })

    it('窗口/目录工具超长结果按 8 KiB 截断（truncated=true）', async () => {
        const longContent = 'x'.repeat(20_000)
        fs.writeFileSync(path.join(workspaceRoot, 'notes', 'long.txt'), longContent)
        const result = await aiExecuteTool(
            { toolId: 'read_file', input: { path: 'notes/long.txt', maxBytes: 20_000 } },
            { rootPath: workspaceRoot, auditWriter }
        )
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.truncated).toBe(true)
            expect(Buffer.byteLength(result.result, 'utf8')).toBeLessThanOrEqual(8 * 1024)
        }
    })
})

describe('aiExecuteTool（Wave 2 写工具 + 审计 meta + 历史回滚）', () => {
    let workspaceRoot = ''
    let backupDir = ''
    let logDir = ''
    let auditEntries: AiAgentAuditEntry[] = []

    beforeEach(() => {
        appState._resetForTesting()
        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-agent-write-'))
        fs.mkdirSync(path.join(workspaceRoot, 'wiki'), { recursive: true })
        fs.writeFileSync(path.join(workspaceRoot, 'wiki', 'existing.md'), '# 旧版本\n')
        appState.rootPath = workspaceRoot
        backupDir = path.join(workspaceRoot, '..', `baize-ai-backup-${Date.now()}`)
        backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-write-backup-'))
        logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-write-logs-'))
        auditEntries = []
    })

    afterEach(() => {
        appState._resetForTesting()
        fs.rmSync(workspaceRoot, { recursive: true, force: true })
        fs.rmSync(backupDir, { recursive: true, force: true })
        fs.rmSync(logDir, { recursive: true, force: true })
    })

    /** 采集审计日志的注入实现 */
    const auditWriter = (entry: AiAgentAuditEntry): boolean => {
        auditEntries.push(entry)
        return true
    }

    it('未审批 → APPROVAL_REQUIRED（不写盘，审计记录失败）', async () => {
        const result = await aiExecuteTool(
            {
                toolId: 'write_file',
                input: { path: 'wiki/new.md', content: '# 新页面' }
            },
            { rootPath: workspaceRoot, auditWriter, agentBackupDir: backupDir }
        )
        expect(result).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' })
        expect(fs.existsSync(path.join(workspaceRoot, 'wiki', 'new.md'))).toBe(false)
        expect(auditEntries).toHaveLength(1)
        expect(auditEntries[0]).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' })
    })

    it('审批通过 write_file 新建页面：写盘 + 审计 actionId/target/bytes/created（不记正文）', async () => {
        const result = await aiExecuteTool(
            {
                toolId: 'write_file',
                input: { path: 'wiki/new.md', content: '# 新页面正文' },
                approved: true
            },
            { rootPath: workspaceRoot, auditWriter, agentBackupDir: backupDir }
        )
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.meta?.target).toBe('wiki/new.md')
            expect(result.meta?.created).toBe(true)
            expect(typeof result.meta?.actionId).toBe('string')
            // 结果文本（回填模型）不含绝对路径
            expect(result.result).not.toContain(workspaceRoot)
        }
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki', 'new.md'), 'utf8')).toBe(
            '# 新页面正文'
        )
        expect(auditEntries).toHaveLength(1)
        expect(auditEntries[0]).toMatchObject({
            toolId: 'write_file',
            ok: true,
            target: 'wiki/new.md',
            created: true,
            args: { path: 'wiki/new.md' }
        })
        expect(typeof auditEntries[0].actionId).toBe('string')
        expect(typeof auditEntries[0].bytes).toBe('number')
        // 审计不记录写入正文 / 绝对路径
        expect(JSON.stringify(auditEntries[0])).not.toContain('新页面正文')
        expect(JSON.stringify(auditEntries[0])).not.toContain(workspaceRoot)
    })

    it('审批通过覆盖已有页面：写前快照写入审计 snapshotPath 且内容为旧正文', async () => {
        const result = await aiExecuteTool(
            {
                toolId: 'write_file',
                input: { path: 'wiki/existing.md', content: '# 新版本' },
                approved: true
            },
            { rootPath: workspaceRoot, auditWriter, agentBackupDir: backupDir }
        )
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.meta?.created).toBe(false)
        }
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki', 'existing.md'), 'utf8')).toBe(
            '# 新版本'
        )
        const snapshotPath = auditEntries[0].snapshotPath
        expect(typeof snapshotPath).toBe('string')
        expect(fs.existsSync(snapshotPath as string)).toBe(true)
        expect(fs.readFileSync(snapshotPath as string, 'utf8')).toBe('# 旧版本\n')
    })

    it('QUERY_AGENT_HISTORY / ROLLBACK_AGENT_ACTION 业务入口：查询 → 撤销覆盖写 → 再次查询已撤销', async () => {
        // 真实审计写文件（不用 auditWriter 替身），供历史查询解析
        const writeResult = await aiExecuteTool(
            {
                toolId: 'write_file',
                input: { path: 'wiki/existing.md', content: '# AI 写入版本' },
                approved: true
            },
            {
                rootPath: workspaceRoot,
                auditLogDir: logDir,
                agentBackupDir: backupDir,
                now: () => new Date(2026, 10, 29, 12, 0, 0)
            }
        )
        expect(writeResult.ok).toBe(true)
        const history = await aiQueryAgentHistory(
            {},
            { rootPath: workspaceRoot, auditLogDir: logDir, agentBackupDir: backupDir }
        )
        expect(history.ok).toBe(true)
        if (!history.ok) {
            throw new Error('历史查询失败')
        }
        expect(history.actions).toHaveLength(1)
        expect(history.actions[0]).toMatchObject({
            toolId: 'write_file',
            target: 'wiki/existing.md',
            rollbackable: true,
            rolledBack: false,
            kind: 'updated'
        })
        const actionId = history.actions[0].actionId
        const rollback = await aiRollbackAgentAction(
            { actionId },
            {
                rootPath: workspaceRoot,
                auditLogDir: logDir,
                agentBackupDir: backupDir,
                now: () => new Date(2026, 10, 29, 12, 1, 0)
            }
        )
        expect(rollback).toMatchObject({
            ok: true,
            actionId,
            target: 'wiki/existing.md',
            kind: 'updated'
        })
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki', 'existing.md'), 'utf8')).toBe(
            '# 旧版本\n'
        )
        const after = await aiQueryAgentHistory(
            {},
            { rootPath: workspaceRoot, auditLogDir: logDir, agentBackupDir: backupDir }
        )
        expect(after.ok).toBe(true)
        if (after.ok) {
            expect(after.actions[0]).toMatchObject({ rolledBack: true, rollbackable: false })
        }
        // 二次撤销 → 结构化失败（不抛异常）
        await expect(
            aiRollbackAgentAction(
                { actionId },
                { rootPath: workspaceRoot, auditLogDir: logDir, agentBackupDir: backupDir }
            )
        ).resolves.toMatchObject({ ok: false, code: 'ACTION_NOT_ROLLBACKABLE' })
    })

    it('执行类工具经 AI.EXECUTE_TOOL 只返回 EXEC_UNSUPPORTED_BY_MAIN（主进程不执行命令）', async () => {
        const result = await aiExecuteTool(
            { toolId: 'run_terminal_command', input: { command: 'echo hi' }, approved: true },
            { rootPath: workspaceRoot, auditWriter, agentBackupDir: backupDir }
        )
        expect(result).toMatchObject({ ok: false, code: 'EXEC_UNSUPPORTED_BY_MAIN' })
        expect(auditEntries).toHaveLength(1)
        expect(auditEntries[0].args).toMatchObject({ command: 'echo hi' })
    })
})

describe('agent-validation：CHAT_WITH_TOOLS / EXECUTE_TOOL 载荷校验', () => {
    it('CHAT_WITH_TOOLS：上下文/工具描述/消息结构非法 → 抛 AI_INVALID_PAYLOAD', async () => {
        const baseMessages = [{ role: 'user', content: 'hi' }]
        await expect(
            aiChatWithTools(
                {
                    messages: baseMessages,
                    context: { workspaceMode: 'invalid-mode' }
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
        await expect(
            aiChatWithTools(
                {
                    messages: baseMessages,
                    context: { documentContent: 'x'.repeat(40_000) }
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
        await expect(
            aiChatWithTools(
                {
                    messages: baseMessages,
                    tools: [
                        { name: 'read_file', description: 'a', parameters: {} },
                        { name: 'read_file', description: 'b', parameters: {} }
                    ]
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
        await expect(
            aiChatWithTools(
                {
                    messages: baseMessages,
                    tools: [{ name: 'read_file', description: 'x'.repeat(2_000) }]
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
    })

    it('CHAT_WITH_TOOLS：tool 角色消息（toolCallId/toolName）与 assistant.toolCalls 合法', async () => {
        const captured: Array<Record<string, unknown>> = []
        const fetchImpl: AiFetchLike = async (_url, init) => {
            captured.push(JSON.parse(String(init.body)) as Record<string, unknown>)
            return response(200, { message: { role: 'assistant', content: 'ok' } })
        }
        const result = await aiChatWithTools(
            {
                messages: [
                    { role: 'user', content: 'hi' },
                    {
                        role: 'assistant',
                        content: '',
                        toolCalls: [
                            { id: 'call-1', name: 'read_file', arguments: '{"path":"a.md"}' }
                        ]
                    },
                    {
                        role: 'tool',
                        content: '{"ok":true}',
                        toolCallId: 'call-1',
                        toolName: 'read_file'
                    }
                ]
            },
            { store: makeStore(true), fetchImpl }
        )
        expect(result).toMatchObject({ ok: true, content: 'ok' })
        const messages = captured[0].messages as Array<Record<string, unknown>>
        expect(messages.some((message) => message.role === 'tool')).toBe(true)
    })

    it('CHAT_WITH_TOOLS：assistant.toolCalls 参数超过上限 / 非 JSON 字符串 → 拒绝', async () => {
        await expect(
            aiChatWithTools(
                {
                    messages: [
                        { role: 'user', content: 'hi' },
                        {
                            role: 'assistant',
                            content: '',
                            toolCalls: [
                                {
                                    id: 'call-1',
                                    // Wave 2：工具调用参数上限上调到 48 KiB（写工具正文 32 KiB），
                                    // 超过该上限才拒绝
                                    name: 'read_file',
                                    arguments: 'x'.repeat(50_000)
                                }
                            ]
                        }
                    ]
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
        await expect(
            aiChatWithTools(
                {
                    messages: [
                        { role: 'user', content: 'hi' },
                        {
                            role: 'assistant',
                            content: '',
                            toolCalls: [
                                { id: 'call-1', name: 'read_file', arguments: { path: 'a' } }
                            ]
                        }
                    ]
                },
                { store: makeStore(true) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
    })

    it('EXECUTE_TOOL：input 非对象 / 空 toolId → INVALID_INPUT', async () => {
        await expect(
            aiExecuteTool({ toolId: 'read_file', input: [1, 2] } as unknown, {
                rootPath: ''
            })
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
        await expect(
            aiExecuteTool({ toolId: '   ', input: {} } as unknown, { rootPath: '' })
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
    })
})

describe('registerAiIpc：1.5.8 新通道接线', () => {
    let registered: Array<{
        channel: string
        listener: (...args: unknown[]) => unknown
        componentId?: string
    }> = []
    const mainWindow = {
        webContents: { id: 1, send: vi.fn(), isDestroyed: () => false },
        isDestroyed: () => false
    }

    beforeEach(() => {
        registered = []
        resetTrustedSenderRegistry()
        setTrustedMainWindow(mainWindow as never)
        mocks.registerHandleOnce.mockImplementation(
            (channel: string, listener: (...args: unknown[]) => unknown, componentId?: string) => {
                registered.push({ channel, listener, componentId })
                return `${channel}:handle`
            }
        )
    })

    afterEach(() => {
        resetTrustedSenderRegistry()
    })

    it('CHAT_WITH_TOOLS / EXECUTE_TOOL / 历史回滚通道经 withSenderCheck 注册；非受信 sender 被拒绝', async () => {
        registerAiIpc()
        const chatWithTools = registered.find((item) => item.channel === IPC.AI.CHAT_WITH_TOOLS)
        const executeTool = registered.find((item) => item.channel === IPC.AI.EXECUTE_TOOL)
        const queryHistory = registered.find((item) => item.channel === IPC.AI.QUERY_AGENT_HISTORY)
        const rollback = registered.find((item) => item.channel === IPC.AI.ROLLBACK_AGENT_ACTION)
        expect(chatWithTools).toBeDefined()
        expect(executeTool).toBeDefined()
        expect(queryHistory).toBeDefined()
        expect(rollback).toBeDefined()
        expect(chatWithTools!.componentId).toBe(AI_IPC_COMPONENT_ID)
        expect(queryHistory!.componentId).toBe(AI_IPC_COMPONENT_ID)
        const untrusted = { sender: { id: 999 } }
        expect(isUntrustedSenderResult(await chatWithTools!.listener(untrusted, {}))).toBe(true)
        expect(isUntrustedSenderResult(await executeTool!.listener(untrusted, {}))).toBe(true)
        expect(isUntrustedSenderResult(await queryHistory!.listener(untrusted, {}))).toBe(true)
        expect(isUntrustedSenderResult(await rollback!.listener(untrusted, {}))).toBe(true)
    })

    it('受信 sender 可调用 AI.QUERY_AGENT_HISTORY（只读，返回动作列表）', async () => {
        registerAiIpc()
        const queryHistory = registered.find((item) => item.channel === IPC.AI.QUERY_AGENT_HISTORY)!
        const trusted = { sender: mainWindow.webContents }
        const result = (await queryHistory.listener(trusted, { limit: 5 })) as {
            ok: boolean
            actions?: unknown[]
        }
        expect(result.ok).toBe(true)
        expect(Array.isArray(result.actions)).toBe(true)
    })

    it('受信 sender 可调用 AI.EXECUTE_TOOL（handler 闭包接线到只读工具执行）', async () => {
        const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-agent-handler-'))
        fs.writeFileSync(path.join(workspaceRoot, 'notes.md'), 'handler 内容')
        // 注意：不能在此调用 appState._resetForTesting()——它会清空受信主窗口登记
        appState.rootPath = workspaceRoot
        try {
            registerAiIpc()
            const executeTool = registered.find((item) => item.channel === IPC.AI.EXECUTE_TOOL)!
            const trusted = { sender: mainWindow.webContents }
            const result = (await executeTool.listener(trusted, {
                toolId: 'read_file',
                input: { path: 'notes.md' }
            })) as { ok: boolean; result?: string }
            expect(result.ok).toBe(true)
            expect(result.result).toContain('handler 内容')
        } finally {
            appState.rootPath = ''
            fs.rmSync(workspaceRoot, { recursive: true, force: true })
        }
    })
})

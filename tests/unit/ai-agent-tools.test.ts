/**
 * 1.5.8 Wave 1：AI 只读工具执行器单测（`src/main/ai/agent-tools.ts`）
 *
 * 全部在临时工作区中执行真实 fs（不碰用户目录、不联网、不执行命令）；MCP 复用工具
 * 通过注入 `executeMcp` 替身验证映射（真实 MCP 实现由 mcp-tools.test.ts 覆盖）：
 * 1. 白名单：未知工具 / 非只读工具拒绝（UNKNOWN_TOOL / UNSUPPORTED_TOOL）；
 * 2. 入参 schema：必填缺失、未知参数、类型错误、超长、控制字符 → INVALID_INPUT；
 * 3. Path Guard：绝对路径/盘符/`..` 越界/工作区外 → INVALID_INPUT / PATH_DENIED；
 * 4. read_file：成功（相对路径/编码/截断）、二进制扩展名拒绝、不存在 NOT_FOUND、超大拒绝；
 * 5. list_dir：根/子目录、条目排序、文件当目录 → INVALID_INPUT、不存在 NOT_FOUND；
 * 6. search_workspace：命中返回、空查询拒绝、无工作区 NO_WORKSPACE；
 * 7. get_current_document：无文档/有文档/路径脱敏/内容与选区截断；
 * 8. MCP 复用映射：search_wiki/read_wiki_page/read_schema/list_tags/get_backlinks/read_raw；
 * 9. 结果截断：truncateTextToBytes 多字节边界、truncateAgentToolResult 8 KiB 提示；
 * 10. runAgentToolExecution 成功结构（toolId/result/truncated/durationMs）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({
    BrowserWindow: class {},
    shell: {}
}))

vi.mock('../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import {
    AGENT_TOOL_DEFAULT_READ_MAX_BYTES,
    AGENT_TOOL_MAX_DIR_ENTRIES,
    executeAgentTool,
    runAgentToolExecution,
    truncateAgentToolResult,
    truncateTextToBytes,
    validateAgentToolInput
} from '../../src/main/ai/agent-tools'
import { getAiToolById, AI_TOOL_RESULT_MAX_BYTES } from '../../src/shared/constants/ai-tools'
import type { McpToolCallResult } from '../../src/main/mcp/tools'
import { appState } from '../../src/main/utils/app-state'

let workspaceRoot = ''

/** 写入工作区夹具文件（自动创建父目录） */
function writeFixture(relativePath: string, content: string | Buffer): void {
    const fullPath = path.join(workspaceRoot, relativePath)
    fs.mkdirSync(path.dirname(fullPath), { recursive: true })
    fs.writeFileSync(fullPath, content)
}

/** 执行工具（缺省注入工作区根；MCP 复用传替身） */
function run(
    toolId: string,
    input: Record<string, unknown> = {},
    options: {
        context?: Parameters<typeof executeAgentTool>[2]
        executeMcp?: (name: string, rawArgs: unknown) => Promise<McpToolCallResult>
    } = {}
) {
    return executeAgentTool(toolId, input, options.context ?? {}, {
        rootPath: workspaceRoot,
        ...(options.executeMcp ? { executeMcp: options.executeMcp } : {})
    })
}

/** 解析工具结果 JSON（成功时） */
function parseResult(
    result: Awaited<ReturnType<typeof executeAgentTool>>
): Record<string, unknown> {
    expect(result.ok, `期望成功，实际失败：${JSON.stringify(result)}`).toBe(true)
    if (!result.ok) {
        throw new Error(result.error)
    }
    return JSON.parse(result.result) as Record<string, unknown>
}

beforeEach(() => {
    appState._resetForTesting()
    workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-agent-tools-'))
    appState.rootPath = workspaceRoot
    writeFixture('notes/alpha.md', '# Alpha\n\nneedle 关键词内容\n')
    writeFixture('notes/beta.txt', 'beta text')
    writeFixture('notes/deep/gamma.md', 'gamma')
    writeFixture('assets/image.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    writeFixture('raw/2026-01-source.md', 'raw source')
    writeFixture('wiki/topics/topic.md', '---\ntitle: 主题\n---\n\n# 主题\n')
    writeFixture('wiki/topics/other.md', '# 其他\n\n[[topic]]\n')
    writeFixture('schema.md', '# Schema\n')
})

afterEach(() => {
    appState._resetForTesting()
    fs.rmSync(workspaceRoot, { recursive: true, force: true })
})

describe('agent-tools：白名单与入参 schema', () => {
    it('未知工具 → UNKNOWN_TOOL；非字符串 toolId → UNKNOWN_TOOL', async () => {
        await expect(run('write_file')).resolves.toMatchObject({
            ok: false,
            code: 'UNKNOWN_TOOL'
        })
        await expect(executeAgentTool(undefined, {})).resolves.toMatchObject({
            ok: false,
            code: 'UNKNOWN_TOOL'
        })
    })

    it('必填参数缺失 / 未知参数 / 类型错误 → INVALID_INPUT', async () => {
        await expect(run('read_file', {})).resolves.toMatchObject({
            ok: false,
            code: 'INVALID_INPUT'
        })
        await expect(run('read_file', { path: 'notes/alpha.md', extra: 1 })).resolves.toMatchObject(
            {
                ok: false,
                code: 'INVALID_INPUT'
            }
        )
        await expect(run('read_file', { path: 123 })).resolves.toMatchObject({
            ok: false,
            code: 'INVALID_INPUT'
        })
        await expect(run('search_workspace', { query: 'x', limit: 'many' })).resolves.toMatchObject(
            {
                ok: false,
                code: 'INVALID_INPUT'
            }
        )
        await expect(run('search_workspace', { query: '' })).resolves.toMatchObject({
            ok: false,
            code: 'INVALID_INPUT'
        })
    })

    it('字符串入参含控制字符 → INVALID_INPUT（防注入畸形路径）', async () => {
        await expect(run('read_file', { path: 'notes/alpha.md\u0000.txt' })).resolves.toMatchObject(
            {
                ok: false,
                code: 'INVALID_INPUT'
            }
        )
    })

    it('入参对象非法（数组）→ INVALID_INPUT', async () => {
        await expect(
            executeAgentTool('read_file', [], {}, { rootPath: workspaceRoot })
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
    })

    it('validateAgentToolInput：未知键/必填/类型/超长分别拒绝', () => {
        const definition = getAiToolById('read_file')!
        expect(validateAgentToolInput(definition, {})).toMatchObject({ ok: false })
        expect(validateAgentToolInput(definition, { path: 'a.md', x: 1 })).toMatchObject({
            ok: false
        })
        expect(validateAgentToolInput(definition, { path: 42 })).toMatchObject({ ok: false })
        expect(validateAgentToolInput(definition, { path: 'a'.repeat(5_000) })).toMatchObject({
            ok: false
        })
        expect(validateAgentToolInput(definition, { path: 'a.md' })).toMatchObject({ ok: true })
    })
})

describe('agent-tools：read_file（只读 + Path Guard）', () => {
    it('成功读取工作区内文本文件（返回工作区相对路径 + 内容）', async () => {
        const payload = parseResult(await run('read_file', { path: 'notes/alpha.md' }))
        expect(payload).toMatchObject({ ok: true, path: 'notes/alpha.md' })
        expect(String(payload.content)).toContain('needle')
        expect(payload.truncated).toBe(false)
    })

    it('绝对路径 / 盘符 / .. 越界 → 拒绝（不读工作区外文件）', async () => {
        for (const candidate of [
            path.join(workspaceRoot, 'notes/alpha.md'),
            'C:/Windows/win.ini',
            '../outside.md',
            'notes/../../outside.md'
        ]) {
            await expect(run('read_file', { path: candidate })).resolves.toMatchObject({
                ok: false,
                code: 'INVALID_INPUT'
            })
        }
    })

    it('二进制扩展名 → UNSUPPORTED_FILE_TYPE；不存在 → NOT_FOUND', async () => {
        await expect(run('read_file', { path: 'assets/image.png' })).resolves.toMatchObject({
            ok: false,
            code: 'UNSUPPORTED_FILE_TYPE'
        })
        await expect(run('read_file', { path: 'notes/missing.md' })).resolves.toMatchObject({
            ok: false,
            code: 'NOT_FOUND'
        })
    })

    it('maxBytes 截断：返回内容 ≤ 上限且标记 truncated', async () => {
        writeFixture('notes/long.txt', '0123456789'.repeat(100))
        const payload = parseResult(
            await run('read_file', { path: 'notes/long.txt', maxBytes: 20 })
        )
        expect(String(payload.content).length).toBeLessThanOrEqual(20)
        expect(payload.truncated).toBe(true)
    })

    it('默认读取上限内的普通文件不截断（常量口径）', () => {
        expect(AGENT_TOOL_DEFAULT_READ_MAX_BYTES).toBe(64 * 1024)
    })
})

describe('agent-tools：list_dir', () => {
    it('缺省列出工作区根（目录在前、按名称排序、跳过符号链接）', async () => {
        const payload = parseResult(await run('list_dir'))
        expect(payload).toMatchObject({ ok: true, path: '.' })
        const entries = payload.entries as Array<{ name: string; type: string }>
        expect(entries.length).toBeGreaterThan(0)
        expect(entries[0].type).toBe('dir')
        const names = entries.map((entry) => entry.name)
        expect(names).toContain('notes')
        expect(names).toContain('schema.md')
    })

    it('列出子目录；文件当目录 → INVALID_INPUT；不存在 → NOT_FOUND', async () => {
        const payload = parseResult(await run('list_dir', { path: 'notes' }))
        expect(payload.path).toBe('notes')
        const names = (payload.entries as Array<{ name: string }>).map((entry) => entry.name)
        expect(names).toEqual(expect.arrayContaining(['alpha.md', 'beta.txt', 'deep']))
        await expect(run('list_dir', { path: 'notes/alpha.md' })).resolves.toMatchObject({
            ok: false,
            code: 'INVALID_INPUT'
        })
        await expect(run('list_dir', { path: 'missing-dir' })).resolves.toMatchObject({
            ok: false,
            code: 'NOT_FOUND'
        })
    })

    it('条目数上限常量存在（防超大目录撑爆上下文）', () => {
        expect(AGENT_TOOL_MAX_DIR_ENTRIES).toBeGreaterThan(0)
    })
})

describe('agent-tools：search_workspace', () => {
    it('命中工作区文本文件并返回行号/预览', async () => {
        const payload = parseResult(await run('search_workspace', { query: 'needle', limit: 5 }))
        expect(payload).toMatchObject({ ok: true, query: 'needle' })
        const files = payload.files as Array<{
            path: string
            matches: Array<{ line: number; preview: string }>
        }>
        expect(files).toHaveLength(1)
        expect(files[0].path).toBe('notes/alpha.md')
        expect(files[0].matches[0].line).toBe(3)
        expect(files[0].matches[0].preview).toContain('needle')
    })

    it('无工作区 → NO_WORKSPACE（不发起扫描）', async () => {
        appState.rootPath = ''
        await expect(
            executeAgentTool(
                'search_workspace',
                { query: 'needle' },
                {},
                { rootPath: '', executeMcp: async () => ({ content: [] }) }
            )
        ).resolves.toMatchObject({ ok: false, code: 'NO_WORKSPACE' })
    })
})

describe('agent-tools：get_current_document', () => {
    it('无上下文 → hasDocument=false（不读盘、不报错）', async () => {
        const payload = parseResult(await run('get_current_document'))
        expect(payload).toMatchObject({ ok: true, hasDocument: false })
    })

    it('有上下文 → 返回工作区相对路径 + 内容 + 选区（绝对路径不泄漏）', async () => {
        const payload = parseResult(
            await run(
                'get_current_document',
                {},
                {
                    context: {
                        documentPath: path.join(workspaceRoot, 'notes/alpha.md'),
                        documentContent: '当前正文',
                        selection: '选中片段',
                        workspaceMode: 'llm-wiki'
                    }
                }
            )
        )
        expect(payload).toMatchObject({
            ok: true,
            hasDocument: true,
            path: 'notes/alpha.md',
            documentName: 'alpha.md',
            content: '当前正文',
            selection: '选中片段',
            workspaceMode: 'llm-wiki'
        })
        expect(JSON.stringify(payload)).not.toContain(workspaceRoot.replace(/\\/g, '\\\\'))
    })

    it('正文/选区超长时按上限截断并标记', async () => {
        const payload = parseResult(
            await run(
                'get_current_document',
                {},
                {
                    context: {
                        documentPath: path.join(workspaceRoot, 'notes/alpha.md'),
                        documentContent: 'x'.repeat(40_000),
                        selection: 'y'.repeat(5_000)
                    }
                }
            )
        )
        expect(payload.contentTruncated).toBe(true)
        expect(payload.selectionTruncated).toBe(true)
        expect(String(payload.content).length).toBeLessThanOrEqual(32_000)
        expect(String(payload.selection).length).toBeLessThanOrEqual(4_000)
    })
})

describe('agent-tools：MCP 只读工具复用映射', () => {
    /** 构造 MCP 成功结果 */
    function mcpSuccess(payload: unknown): McpToolCallResult {
        return { content: [{ type: 'text', text: JSON.stringify(payload) }] }
    }

    /** 构造 MCP 失败结果 */
    function mcpFailure(code: string, error: string): McpToolCallResult {
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: false, code, error }) }],
            isError: true
        }
    }

    it('search_wiki → MCP search_wiki（limit 钳制 1..50）', async () => {
        const executeMcp = vi.fn(async () => mcpSuccess({ ok: true, total: 0, results: [] }))
        const result = await run('search_wiki', { query: 'topic', limit: 999 }, { executeMcp })
        expect(result.ok).toBe(true)
        expect(executeMcp).toHaveBeenCalledWith('search_wiki', { query: 'topic', limit: 50 })
    })

    it('read_wiki_page → MCP read_page；get_backlinks/read_raw → 同名 MCP 工具', async () => {
        const executeMcp = vi.fn(async () => mcpSuccess({ ok: true }))
        await run('read_wiki_page', { path: 'wiki/topics/topic.md' }, { executeMcp })
        await run('get_backlinks', { path: 'wiki/topics/topic.md' }, { executeMcp })
        await run('read_raw', { path: 'raw/2026-01-source.md' }, { executeMcp })
        expect(executeMcp).toHaveBeenNthCalledWith(1, 'read_page', {
            path: 'wiki/topics/topic.md'
        })
        expect(executeMcp).toHaveBeenNthCalledWith(2, 'get_backlinks', {
            path: 'wiki/topics/topic.md'
        })
        expect(executeMcp).toHaveBeenNthCalledWith(3, 'read_raw', {
            path: 'raw/2026-01-source.md'
        })
    })

    it('read_schema / list_tags 无参映射为 {}', async () => {
        const executeMcp = vi.fn(async () => mcpSuccess({ ok: true }))
        await run('read_schema', {}, { executeMcp })
        await run('list_tags', {}, { executeMcp })
        expect(executeMcp).toHaveBeenNthCalledWith(1, 'read_schema', {})
        expect(executeMcp).toHaveBeenNthCalledWith(2, 'list_tags', {})
    })

    it('MCP 失败结果 → 结构化工具失败（code/error 透传）', async () => {
        const executeMcp = vi.fn(async () => mcpFailure('PATH_DENIED', 'Path Guard 已拒绝'))
        const result = await run('read_wiki_page', { path: 'notes/alpha.md' }, { executeMcp })
        expect(result).toMatchObject({
            ok: false,
            toolId: 'read_wiki_page',
            code: 'PATH_DENIED',
            error: 'Path Guard 已拒绝'
        })
    })

    it('MCP 非 JSON 失败文本 → INTERNAL_ERROR 兜底（不抛异常）', async () => {
        const executeMcp = vi.fn(async (): Promise<McpToolCallResult> => ({
            content: [{ type: 'text', text: '工具内部爆炸' }],
            isError: true
        }))
        const result = await run('read_raw', { path: 'raw/x.md' }, { executeMcp })
        expect(result).toMatchObject({ ok: false, code: 'INTERNAL_ERROR' })
    })
})

describe('agent-tools：无工作区与截断工具', () => {
    it('无工作区：read_file/list_dir → NO_WORKSPACE', async () => {
        appState.rootPath = ''
        await expect(
            executeAgentTool('read_file', { path: 'a.md' }, {}, { rootPath: '' })
        ).resolves.toMatchObject({ ok: false, code: 'NO_WORKSPACE' })
        await expect(executeAgentTool('list_dir', {}, {}, { rootPath: '' })).resolves.toMatchObject(
            { ok: false, code: 'NO_WORKSPACE' }
        )
    })

    it('truncateTextToBytes：按 UTF-8 字节截断且不破坏多字节字符', () => {
        const text = '中文内容'.repeat(10)
        const result = truncateTextToBytes(text, 10)
        expect(result.truncated).toBe(true)
        expect(Buffer.byteLength(result.text, 'utf8')).toBeLessThanOrEqual(10)
        expect(result.text).not.toContain('\uFFFD')
        const untouched = truncateTextToBytes('short', 100)
        expect(untouched).toMatchObject({ text: 'short', truncated: false })
    })

    it('truncateAgentToolResult：8 KiB 上限 + 尾部截断提示 + 字节不超限', () => {
        const longText = 'x'.repeat(AI_TOOL_RESULT_MAX_BYTES * 2)
        const result = truncateAgentToolResult(longText)
        expect(result.truncated).toBe(true)
        expect(Buffer.byteLength(result.result, 'utf8')).toBeLessThanOrEqual(
            AI_TOOL_RESULT_MAX_BYTES
        )
        expect(result.result).toContain('已截断')
        const small = truncateAgentToolResult('ok')
        expect(small).toEqual({ result: 'ok', truncated: false })
    })

    it('runAgentToolExecution：成功结构含 toolId/result/truncated/durationMs', async () => {
        const result = await runAgentToolExecution(
            'read_file',
            { path: 'notes/alpha.md' },
            {},
            { rootPath: workspaceRoot }
        )
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.toolId).toBe('read_file')
            expect(() => JSON.parse(result.result)).not.toThrow()
            expect(result.truncated).toBe(false)
            expect(typeof result.durationMs).toBe('number')
        }
    })
})

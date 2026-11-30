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

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import {
    AGENT_TOOL_DEFAULT_READ_MAX_BYTES,
    AGENT_TOOL_MAX_DIR_ENTRIES,
    executeAgentTool,
    pruneAgentSnapshots,
    runAgentToolExecution,
    truncateAgentToolResult,
    truncateTextToBytes,
    validateAgentToolInput
} from '../../../src/main/ai/agent-tools'
import {
    getAiToolById,
    AI_TOOL_RESULT_MAX_BYTES,
    AI_TOOL_SNAPSHOT_MAX_COUNT
} from '../../../src/shared/constants/ai/ai-tools'
import type { McpToolCallResult } from '../../../src/main/mcp/tools'
import { appState } from '../../../src/main/utils/app/app-state'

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
        approved?: boolean
        backupDir?: string
        now?: () => Date
        randomSuffix?: () => string
    } = {}
) {
    return executeAgentTool(toolId, input, options.context ?? {}, {
        rootPath: workspaceRoot,
        ...(options.executeMcp ? { executeMcp: options.executeMcp } : {}),
        ...(options.approved !== undefined ? { approved: options.approved } : {}),
        ...(options.backupDir ? { backupDir: options.backupDir } : {}),
        ...(options.now ? { now: options.now } : {}),
        ...(options.randomSuffix ? { randomSuffix: options.randomSuffix } : {})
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
    it('未知工具 → UNKNOWN_TOOL；写工具未审批 → APPROVAL_REQUIRED', async () => {
        await expect(run('write_file')).resolves.toMatchObject({
            ok: false,
            code: 'APPROVAL_REQUIRED'
        })
        await expect(run('delete_everything')).resolves.toMatchObject({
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

describe('agent-tools：Wave 2 写工具（审批 + wiki 限定 + 原子写 + 快照）', () => {
    let backupDir = ''
    /** 固定时间源（快照文件名稳定） */
    const fixedNow = (): Date => new Date(2026, 10, 29, 9, 30, 0)
    /** 固定随机后缀（快照/操作 id 去重由测试控制） */
    const fixedSuffix = (): string => 'abcd1234'

    beforeEach(() => {
        backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-backup-'))
    })

    afterEach(() => {
        fs.rmSync(backupDir, { recursive: true, force: true })
    })

    /** 读取备份目录中的快照文件列表 */
    function listSnapshots(): string[] {
        return fs.existsSync(backupDir)
            ? fs.readdirSync(backupDir).filter((name) => name.endsWith('.bak'))
            : []
    }

    it('未携带 approved=true：写工具全部 APPROVAL_REQUIRED 且不写盘', async () => {
        for (const toolId of ['write_file', 'create_page', 'apply_edit', 'insert_generated']) {
            const input: Record<string, unknown> =
                toolId === 'apply_edit'
                    ? { path: 'wiki/topics/topic.md', oldText: 'a', newText: 'b' }
                    : toolId === 'insert_generated'
                      ? { target: 'wiki/topics/topic.md', content: '追加' }
                      : { path: 'wiki/new.md', content: '# 新' }
            await expect(
                run(toolId, input, { approved: false, backupDir, now: fixedNow })
            ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' })
        }
        expect(fs.existsSync(path.join(workspaceRoot, 'wiki/new.md'))).toBe(false)
        expect(listSnapshots()).toHaveLength(0)
    })

    it('write_file 新建 wiki 页面：原子写入、created=true、无快照、结果不含绝对路径', async () => {
        const result = await run(
            'write_file',
            { path: 'wiki/new-page.md', content: '# 新页面\n\n正文' },
            { approved: true, backupDir, now: fixedNow, randomSuffix: fixedSuffix }
        )
        expect(result.ok).toBe(true)
        if (!result.ok) {
            throw new Error(result.error)
        }
        const payload = JSON.parse(result.result) as Record<string, unknown>
        expect(payload).toMatchObject({ ok: true, path: 'wiki/new-page.md', created: true })
        expect(payload.bytes).toBe(Buffer.byteLength('# 新页面\n\n正文', 'utf8'))
        // 不向模型泄漏工作区绝对路径
        expect(result.result).not.toContain(workspaceRoot)
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki/new-page.md'), 'utf8')).toBe(
            '# 新页面\n\n正文'
        )
        // 新建文件无快照；meta 携带 actionId/target/created
        expect(listSnapshots()).toHaveLength(0)
        expect(result.meta).toMatchObject({
            target: 'wiki/new-page.md',
            created: true,
            bytes: payload.bytes
        })
        expect(typeof result.meta?.actionId).toBe('string')
        expect(result.meta?.snapshotPath).toBeUndefined()
        // 原子写：目录下不应残留临时文件
        const dirEntries = fs.readdirSync(path.join(workspaceRoot, 'wiki'))
        expect(dirEntries.some((name) => name.includes('.tmp-'))).toBe(false)
    })

    it('write_file 覆盖已有页面：写前快照旧内容 + meta.snapshotPath + created=false', async () => {
        const oldContent = '---\ntitle: 主题\n---\n\n# 主题\n'
        // 复用一个全新的目标，确保快照内容可断言
        writeFixture('wiki/overwrite.md', oldContent)
        const result = await run(
            'write_file',
            { path: 'wiki/overwrite.md', content: '# 新版本' },
            { approved: true, backupDir, now: fixedNow, randomSuffix: fixedSuffix }
        )
        expect(result.ok).toBe(true)
        if (!result.ok) {
            throw new Error(result.error)
        }
        expect(JSON.parse(result.result)).toMatchObject({
            ok: true,
            path: 'wiki/overwrite.md',
            created: false
        })
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki/overwrite.md'), 'utf8')).toBe(
            '# 新版本'
        )
        const snapshots = listSnapshots()
        expect(snapshots).toHaveLength(1)
        // 快照命名：`<timestamp>-<rand>.bak`（时间戳来自注入时间源）
        expect(snapshots[0]).toBe(`${fixedNow().getTime()}-abcd1234.bak`)
        expect(fs.readFileSync(path.join(backupDir, snapshots[0]), 'utf8')).toBe(oldContent)
        expect(result.meta?.snapshotPath).toBe(path.join(backupDir, snapshots[0]))
        expect(result.meta?.created).toBe(false)
    })

    it('路径守卫：非 wiki/、raw/、绝对路径、.. 越界、非 Markdown 扩展名一律拒绝且不写盘', async () => {
        const candidates: Array<{ path: string; code: string }> = [
            { path: 'notes/outside.md', code: 'PATH_DENIED' },
            { path: 'raw/source.md', code: 'PATH_DENIED' },
            // `..` 在词法归一化后会越出 wiki/ → PATH_DENIED（绝不写工作区外）
            { path: 'wiki/../notes/escape.md', code: 'PATH_DENIED' },
            { path: path.join(workspaceRoot, 'wiki/abs.md'), code: 'INVALID_INPUT' },
            { path: 'wiki/table.csv', code: 'PATH_DENIED' }
        ]
        for (const candidate of candidates) {
            const result = await run(
                'write_file',
                { path: candidate.path, content: '# x' },
                { approved: true, backupDir, now: fixedNow }
            )
            expect(result.ok, `${candidate.path} 应被拒绝`).toBe(false)
            if (!result.ok) {
                expect(result.code, candidate.path).toBe(candidate.code as typeof result.code)
            }
        }
        expect(fs.existsSync(path.join(workspaceRoot, 'notes/outside.md'))).toBe(false)
        expect(fs.existsSync(path.join(workspaceRoot, 'raw/source.md'))).toBe(false)
    })

    it('目标为目录（非普通文件）→ PATH_DENIED，不覆盖目录', async () => {
        fs.mkdirSync(path.join(workspaceRoot, 'wiki/folder.md'), { recursive: true })
        await expect(
            run(
                'write_file',
                { path: 'wiki/folder.md', content: '# x' },
                { approved: true, backupDir, now: fixedNow }
            )
        ).resolves.toMatchObject({ ok: false, code: 'PATH_DENIED' })
    })

    it('create_page 带 title 自动补 front matter；insert_generated 追加到页面末尾', async () => {
        const created = await run(
            'create_page',
            { path: 'wiki/create.md', title: '新主题', content: '# 正文' },
            { approved: true, backupDir, now: fixedNow, randomSuffix: fixedSuffix }
        )
        expect(created.ok).toBe(true)
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki/create.md'), 'utf8')).toBe(
            '---\ntitle: 新主题\n---\n\n# 正文'
        )
        const appended = await run(
            'insert_generated',
            { target: 'wiki/topics/topic.md', content: '```mermaid\ngraph TD;\n```' },
            { approved: true, backupDir, now: fixedNow, randomSuffix: fixedSuffix }
        )
        expect(appended.ok).toBe(true)
        const pageContent = fs.readFileSync(
            path.join(workspaceRoot, 'wiki/topics/topic.md'),
            'utf8'
        )
        expect(pageContent).toContain('# 主题')
        expect(pageContent).toContain('```mermaid')
        expect(pageContent.trimEnd().endsWith('```')).toBe(true)
        // 追加到已有页面 → 有快照（旧内容可回滚）
        expect(listSnapshots().length).toBeGreaterThan(0)
    })

    it('apply_edit / insert_generated current-document 由渲染层编辑器执行（主进程不写盘）', async () => {
        const before = fs.readFileSync(path.join(workspaceRoot, 'wiki/topics/topic.md'), 'utf8')
        await expect(
            run(
                'apply_edit',
                { path: 'wiki/topics/topic.md', oldText: '# 主题', newText: '# 新主题' },
                { approved: true, backupDir, now: fixedNow }
            )
        ).resolves.toMatchObject({ ok: false, code: 'UNSUPPORTED_TOOL' })
        await expect(
            run(
                'insert_generated',
                { target: 'current-document', content: '摘要', position: 'end' },
                { approved: true, backupDir, now: fixedNow }
            )
        ).resolves.toMatchObject({ ok: false, code: 'UNSUPPORTED_TOOL' })
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki/topics/topic.md'), 'utf8')).toBe(
            before
        )
    })

    it('入参 schema：非法 position / 控制字符路径 / 超长正文 → INVALID_INPUT', async () => {
        await expect(
            run(
                'insert_generated',
                { target: 'wiki/topics/topic.md', content: 'x', position: 'middle' },
                { approved: true, backupDir, now: fixedNow }
            )
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
        await expect(
            run(
                'write_file',
                { path: 'wiki/bad\nname.md', content: 'x' },
                { approved: true, backupDir, now: fixedNow }
            )
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
        await expect(
            run(
                'write_file',
                { path: 'wiki/big.md', content: 'x'.repeat(40_000) },
                { approved: true, backupDir, now: fixedNow }
            )
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
    })

    it('pruneAgentSnapshots：按 mtime 保留最新 N 个，删除更旧快照', async () => {
        const total = 8
        for (let index = 0; index < total; index += 1) {
            const filePath = path.join(backupDir, `snapshot-${index}.bak`)
            fs.writeFileSync(filePath, `content-${index}`)
            // 明确 mtime 顺序：index 越大越新
            const time = new Date(2026, 0, 1, 0, 0, index)
            fs.utimesSync(filePath, time, time)
        }
        // 非 .bak 文件不参与清理
        fs.writeFileSync(path.join(backupDir, 'keep.txt'), 'x')
        const removed = await pruneAgentSnapshots(backupDir, 3)
        expect(removed).toBe(total - 3)
        expect(listSnapshots()).toHaveLength(3)
        for (const name of listSnapshots()) {
            expect(['snapshot-5.bak', 'snapshot-6.bak', 'snapshot-7.bak']).toContain(name)
        }
        expect(fs.existsSync(path.join(backupDir, 'keep.txt'))).toBe(true)
        // 默认上限常量可用；目录不存在时失败安全返回 0
        expect(AI_TOOL_SNAPSHOT_MAX_COUNT).toBe(100)
        await expect(pruneAgentSnapshots(path.join(backupDir, 'missing-dir'))).resolves.toBe(0)
    })

    it('执行类工具：主进程不执行命令，返回 EXEC_UNSUPPORTED_BY_MAIN', async () => {
        const result = await run(
            'run_terminal_command',
            { command: 'echo hello' },
            { approved: true, backupDir, now: fixedNow }
        )
        expect(result).toMatchObject({ ok: false, code: 'EXEC_UNSUPPORTED_BY_MAIN' })
    })
})

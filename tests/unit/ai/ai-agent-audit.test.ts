/**
 * 1.5.8 Wave 1：AI 工具调用审计日志单测（`src/main/ai/agent-audit.ts`）
 *
 * 覆盖：
 * 1. 文件名口径 `ai-agent-audit-YYYYMMDD.jsonl`（本地日期）；
 * 2. 参数摘要白名单：只记录 toolId 允许的可读字段，自由文本截断、路径仅保留工作区相对
 *    路径（绝对路径降级为文件名），不记录正文/选区/未知字段；
 * 3. 追加写入：JSONL 单行、多次追加不覆盖、目录自动创建；
 * 4. 失败安全：日志目录不可用（被文件占用）时返回 false 且不抛异常（不影响工具执行）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({
    app: {
        getPath: () => os.tmpdir(),
        getVersion: () => '1.0.0-test',
        getAppPath: () => os.tmpdir(),
        isPackaged: false
    },
    BrowserWindow: class {},
    shell: {}
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import {
    appendAiAgentAuditLog,
    buildAiAgentAuditFileName,
    summarizeAiToolArguments,
    type AiAgentAuditEntry
} from '../../../src/main/ai/agent-audit'

let tempDir = ''

/** 构造审计条目 */
function makeEntry(overrides: Partial<AiAgentAuditEntry> = {}): AiAgentAuditEntry {
    return {
        ts: '2026-11-29T06:30:00.000Z',
        toolId: 'read_file',
        ok: true,
        resultBytes: 12,
        durationMs: 3,
        args: { path: 'notes/a.md' },
        ...overrides
    }
}

beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-audit-'))
})

afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('agent-audit：文件名与参数摘要', () => {
    it('文件名按本地日期生成 ai-agent-audit-YYYYMMDD.jsonl', () => {
        const date = new Date(2026, 10, 29, 8, 5, 6)
        expect(buildAiAgentAuditFileName(date)).toBe('ai-agent-audit-20261129.jsonl')
    })

    it('summarizeAiToolArguments：只保留白名单字段（query/path/limit/maxBytes）', () => {
        expect(
            summarizeAiToolArguments('read_file', {
                path: 'wiki/topics/topic.md',
                maxBytes: 1024,
                content: '不应进入审计的正文',
                secret: 'sk-test'
            })
        ).toEqual({ path: 'wiki/topics/topic.md', maxBytes: 1024 })

        expect(
            summarizeAiToolArguments('search_workspace', {
                query: '关键词'.repeat(100),
                limit: 10,
                documentContent: '正文'
            })
        ).toEqual({ query: `${'关键词'.repeat(32).slice(0, 64)}…`, limit: 10 })
    })

    it('get_current_document 不记录任何参数（正文/选区绝不进审计日志）', () => {
        expect(
            summarizeAiToolArguments('get_current_document', {
                documentPath: 'C:/Users/me/notes/a.md',
                documentContent: '正文'
            })
        ).toEqual({})
    })

    it('Wave 2 写工具参数摘要：只记录路径/标题/位置，正文与替换片段绝不进审计', () => {
        expect(
            summarizeAiToolArguments('write_file', {
                path: 'wiki/topics/topic.md',
                content: '不应进入审计的完整正文'
            })
        ).toEqual({ path: 'wiki/topics/topic.md' })
        expect(
            summarizeAiToolArguments('create_page', {
                path: 'wiki/new.md',
                title: '新主题',
                content: '正文'
            })
        ).toEqual({ path: 'wiki/new.md', title: '新主题' })
        expect(
            summarizeAiToolArguments('apply_edit', {
                path: 'wiki/topics/topic.md',
                oldText: '旧片段正文',
                newText: '新片段正文'
            })
        ).toEqual({ path: 'wiki/topics/topic.md' })
        expect(
            summarizeAiToolArguments('insert_generated', {
                target: 'wiki/topics/topic.md',
                content: '表格正文',
                position: 'end'
            })
        ).toEqual({ target: 'wiki/topics/topic.md', position: 'end' })
        // 执行类工具：命令摘要截断记录（D2 可审计），不记录输出
        const commandSummary = summarizeAiToolArguments('run_terminal_command', {
            command: 'npm run build'
        })
        expect(commandSummary).toEqual({ command: 'npm run build' })
    })

    it('路径摘要：绝对路径只保留文件名，相对路径原样保留', () => {
        const summary = summarizeAiToolArguments('read_file', {
            path: 'C:\\Users\\me\\secret\\notes.md'
        })
        expect(summary.path).toBe('notes.md')
        expect(JSON.stringify(summary)).not.toContain('Users')
        expect(
            summarizeAiToolArguments('get_backlinks', { path: 'wiki/topics/topic.md' }).path
        ).toBe('wiki/topics/topic.md')
    })

    it('非对象/缺字段入参返回空摘要（不抛异常）', () => {
        expect(summarizeAiToolArguments('read_file', null)).toEqual({})
        expect(summarizeAiToolArguments('read_file', 'oops')).toEqual({})
        expect(summarizeAiToolArguments('unknown_tool', { path: 'a.md' })).toEqual({})
    })
})

describe('agent-audit：追加写入与失败安全', () => {
    it('追加写入 JSONL：目录自动创建、每行一条、字段完整', async () => {
        const logDir = path.join(tempDir, 'logs')
        const now = new Date(2026, 10, 29, 8, 0, 0)
        const nowSource = (): Date => now
        expect(await appendAiAgentAuditLog(makeEntry(), { logDir, now: nowSource })).toBe(true)
        expect(
            await appendAiAgentAuditLog(
                makeEntry({ toolId: 'list_dir', ok: false, code: 'NO_WORKSPACE', resultBytes: 0 }),
                { logDir, now: nowSource }
            )
        ).toBe(true)
        const filePath = path.join(logDir, 'ai-agent-audit-20261129.jsonl')
        const lines = fs.readFileSync(filePath, 'utf8').trim().split('\n')
        expect(lines).toHaveLength(2)
        expect(JSON.parse(lines[0])).toMatchObject({
            toolId: 'read_file',
            ok: true,
            resultBytes: 12,
            durationMs: 3,
            args: { path: 'notes/a.md' }
        })
        expect(JSON.parse(lines[1])).toMatchObject({
            toolId: 'list_dir',
            ok: false,
            code: 'NO_WORKSPACE'
        })
    })

    it('Wave 2 写操作/回滚字段（actionId/target/bytes/snapshotPath/created/rollbackOf）原样落盘', async () => {
        const logDir = path.join(tempDir, 'logs-write')
        const nowSource = (): Date => new Date(2026, 10, 29, 8, 0, 0)
        const entry = makeEntry({
            toolId: 'write_file',
            args: { path: 'wiki/a.md' },
            actionId: 'action-1',
            target: 'wiki/a.md',
            bytes: 32,
            snapshotPath: 'C:/Users/me/.baizenotes/backups/ai-agent/1-abcd.bak',
            created: false
        })
        expect(await appendAiAgentAuditLog(entry, { logDir, now: nowSource })).toBe(true)
        expect(
            await appendAiAgentAuditLog(
                makeEntry({
                    toolId: 'rollback_action',
                    args: { actionId: 'action-1' },
                    rollbackOf: 'action-1'
                }),
                { logDir, now: nowSource }
            )
        ).toBe(true)
        const lines = fs
            .readFileSync(path.join(logDir, 'ai-agent-audit-20261129.jsonl'), 'utf8')
            .trim()
            .split('\n')
        expect(JSON.parse(lines[0])).toMatchObject({
            actionId: 'action-1',
            target: 'wiki/a.md',
            bytes: 32,
            created: false
        })
        expect(JSON.parse(lines[0]).snapshotPath).toContain('backups')
        expect(JSON.parse(lines[1])).toMatchObject({ rollbackOf: 'action-1' })
    })

    it('日志目录不可用（路径被文件占用）→ 返回 false 且不抛异常', async () => {
        const blockingFile = path.join(tempDir, 'blocked')
        fs.writeFileSync(blockingFile, 'x')
        await expect(
            appendAiAgentAuditLog(makeEntry(), { logDir: path.join(blockingFile, 'logs') })
        ).resolves.toBe(false)
    })
})

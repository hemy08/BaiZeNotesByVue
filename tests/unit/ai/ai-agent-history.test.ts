/**
 * 1.5.8 Wave 2：AI 操作历史与回滚单测（`src/main/ai/agent-history.ts`）
 *
 * 全部在临时目录中执行真实 fs（不碰用户目录）：
 * 1. 历史查询：审计日志解析（只取成功写操作）、时间倒序、limit 钳制、已撤销标记、
 *    rollbackable（快照存在 / 新建文件）；
 * 2. 回滚覆盖写：恢复写前快照 + 原子写 + 追加回滚审计 → 再次查询显示已撤销；
 * 3. 回滚新建文件：删除目标（文件已不存在时幂等成功 removed=false）；
 * 4. 结构化失败：ACTION_NOT_FOUND / ACTION_NOT_ROLLBACKABLE / SNAPSHOT_MISSING /
 *    TARGET_NOT_ALLOWED（日志中的目标越界，不可信输入重新守卫）/ NO_WORKSPACE；
 * 5. 失败安全：审计目录不存在返回空数组、非法载荷结构化失败；
 * 6. 快照目录/文件名口径导出常量。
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
    AI_AGENT_AUDIT_FILE_PATTERN,
    getDefaultAiAgentBackupDir,
    isPathWithinBackupDir,
    queryAgentHistory,
    rollbackAgentAction
} from '../../../src/main/ai/agent-history'
import { AI_AGENT_ROLLBACK_TOOL_ID } from '../../../src/shared/constants/ai/ai-tools'
import type { AiAgentAuditEntry } from '../../../src/main/ai/agent-audit'

let workspaceRoot = ''
let logDir = ''
let backupDir = ''
let tempRoot = ''

/** 固定时间源（回滚审计时间戳稳定） */
const fixedNow = (): Date => new Date(2026, 10, 29, 10, 0, 0)

/** 写入工作区夹具文件（自动创建父目录） */
function writeWorkspaceFile(relativePath: string, content: string): void {
    const fullPath = path.join(workspaceRoot, relativePath)
    fs.mkdirSync(path.dirname(fullPath), { recursive: true })
    fs.writeFileSync(fullPath, content)
}

/** 追加审计日志（默认写到最新日期的文件） */
function appendAudit(
    entries: AiAgentAuditEntry[],
    fileName = 'ai-agent-audit-20261129.jsonl'
): void {
    fs.mkdirSync(logDir, { recursive: true })
    fs.appendFileSync(
        path.join(logDir, fileName),
        entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')
    )
}

/** 写入快照文件并返回绝对路径 */
function writeSnapshot(name: string, content: string): string {
    fs.mkdirSync(backupDir, { recursive: true })
    const snapshotPath = path.join(backupDir, name)
    fs.writeFileSync(snapshotPath, content)
    return snapshotPath
}

/** 构造写操作审计条目 */
function writeActionEntry(overrides: Partial<AiAgentAuditEntry> = {}): AiAgentAuditEntry {
    return {
        ts: '2026-11-29T01:30:00.000Z',
        toolId: 'write_file',
        ok: true,
        resultBytes: 10,
        durationMs: 5,
        args: { path: 'wiki/a.md' },
        actionId: 'action-1',
        target: 'wiki/a.md',
        bytes: 10,
        created: false,
        ...overrides
    }
}

/** 查询历史（注入临时目录与固定工作区根） */
function query(limit?: number) {
    return queryAgentHistory(limit === undefined ? {} : { limit }, {
        rootPath: workspaceRoot,
        logDir,
        backupDir,
        now: fixedNow
    })
}

/** 回滚操作（注入临时目录与固定工作区根） */
function rollback(actionId: unknown, overrides: { rootPath?: string } = {}) {
    return rollbackAgentAction(
        { actionId },
        {
            rootPath: overrides.rootPath !== undefined ? overrides.rootPath : workspaceRoot,
            logDir,
            backupDir,
            now: fixedNow
        }
    )
}

beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-ai-history-'))
    workspaceRoot = path.join(tempRoot, 'workspace')
    logDir = path.join(tempRoot, 'logs')
    backupDir = path.join(tempRoot, 'backups', 'ai-agent')
    fs.mkdirSync(workspaceRoot, { recursive: true })
    writeWorkspaceFile('wiki/a.md', '# A（新版本）')
    writeWorkspaceFile('notes/user.md', 'notes 内容')
})

afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true })
})

describe('agent-history：历史查询', () => {
    it('解析成功写操作（时间倒序），忽略只读/失败/回滚类条目', async () => {
        const snapshotPath = writeSnapshot('old-1.bak', '# A（旧版本）')
        appendAudit([
            writeActionEntry({
                actionId: 'action-1',
                ts: '2026-11-29T01:00:00.000Z',
                snapshotPath,
                bytes: 12
            }),
            // 只读条目（无 actionId）不进入历史
            {
                ts: '2026-11-29T01:10:00.000Z',
                toolId: 'read_file',
                ok: true,
                resultBytes: 10,
                durationMs: 1,
                args: { path: 'wiki/a.md' }
            },
            // 失败写操作不进入历史
            writeActionEntry({
                actionId: 'action-failed',
                ok: false,
                code: 'WRITE_FAILED',
                ts: '2026-11-29T01:20:00.000Z'
            }),
            // 新建文件操作（无快照，回滚 = 删除）
            writeActionEntry({
                actionId: 'action-2',
                ts: '2026-11-29T02:00:00.000Z',
                toolId: 'create_page',
                target: 'wiki/new.md',
                created: true,
                bytes: 20
            })
        ])
        const result = await query()
        expect(result.ok).toBe(true)
        if (!result.ok) {
            return
        }
        expect(result.actions.map((action) => action.actionId)).toEqual(['action-2', 'action-1'])
        expect(result.actions[0]).toMatchObject({
            toolId: 'create_page',
            target: 'wiki/new.md',
            kind: 'created',
            rollbackable: true,
            rolledBack: false,
            bytes: 20
        })
        expect(result.actions[1]).toMatchObject({
            toolId: 'write_file',
            target: 'wiki/a.md',
            kind: 'updated',
            rollbackable: true,
            rolledBack: false,
            bytes: 12
        })
    })

    it('快照缺失时 updated 操作不可回滚（rollbackable=false）', async () => {
        appendAudit([
            writeActionEntry({
                actionId: 'action-missing',
                snapshotPath: path.join(backupDir, 'not-exist.bak')
            })
        ])
        const result = await query()
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.actions[0]).toMatchObject({ rollbackable: false, rolledBack: false })
        }
    })

    it('已回滚的操作标记 rolledBack=true 且不可再次回滚', async () => {
        const snapshotPath = writeSnapshot('old-2.bak', '# 旧')
        appendAudit([
            writeActionEntry({ actionId: 'action-3', snapshotPath }),
            {
                ts: '2026-11-29T01:40:00.000Z',
                toolId: AI_AGENT_ROLLBACK_TOOL_ID,
                ok: true,
                resultBytes: 0,
                durationMs: 0,
                args: { actionId: 'action-3' },
                rollbackOf: 'action-3'
            }
        ])
        const result = await query()
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.actions[0]).toMatchObject({ rolledBack: true, rollbackable: false })
        }
    })

    it('limit 生效并钳制到 1..100；缺省 20', async () => {
        const entries: AiAgentAuditEntry[] = []
        for (let index = 0; index < 5; index += 1) {
            entries.push(
                writeActionEntry({
                    actionId: `action-${index}`,
                    target: `wiki/page-${index}.md`,
                    ts: `2026-11-29T0${index}:00:00.000Z`,
                    created: true
                })
            )
        }
        appendAudit(entries)
        const limited = await query(2)
        expect(limited.ok).toBe(true)
        if (limited.ok) {
            expect(limited.actions).toHaveLength(2)
            expect(limited.actions.map((action) => action.actionId)).toEqual([
                'action-4',
                'action-3'
            ])
        }
        const clamped = await query(999)
        expect(clamped.ok).toBe(true)
        if (clamped.ok) {
            expect(clamped.actions).toHaveLength(5)
        }
    })

    it('审计目录不存在 → 空数组（失败安全）；非法载荷 → AI_INVALID_PAYLOAD', async () => {
        const empty = await queryAgentHistory(
            {},
            {
                rootPath: workspaceRoot,
                logDir: path.join(tempRoot, 'no-logs'),
                backupDir,
                now: fixedNow
            }
        )
        expect(empty).toEqual({ ok: true, actions: [] })
        const invalid = await queryAgentHistory('not-an-object', {
            rootPath: workspaceRoot,
            logDir,
            backupDir
        })
        expect(invalid).toMatchObject({ ok: false, code: 'AI_INVALID_PAYLOAD' })
    })

    it('损坏的 JSONL 行被跳过（不影响其余历史）', async () => {
        fs.mkdirSync(logDir, { recursive: true })
        fs.writeFileSync(
            path.join(logDir, 'ai-agent-audit-20261129.jsonl'),
            `${JSON.stringify(writeActionEntry({ actionId: 'action-ok', created: true }))}\n` +
                'not-json-line\n'
        )
        const result = await query()
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.actions.map((action) => action.actionId)).toEqual(['action-ok'])
        }
    })
})

describe('agent-history：回滚（覆盖写 / 新建文件）', () => {
    it('覆盖写：恢复写前快照内容 + 追加回滚审计 + 再次查询已撤销', async () => {
        const oldContent = '# A（旧版本）'
        const snapshotPath = writeSnapshot('old-3.bak', oldContent)
        appendAudit([
            writeActionEntry({
                actionId: 'action-update',
                target: 'wiki/a.md',
                snapshotPath,
                bytes: 10
            })
        ])
        const result = await rollback('action-update')
        expect(result).toMatchObject({
            ok: true,
            actionId: 'action-update',
            target: 'wiki/a.md',
            kind: 'updated',
            bytes: Buffer.byteLength(oldContent, 'utf8')
        })
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki/a.md'), 'utf8')).toBe(oldContent)
        // 回滚审计已追加：查询显示已撤销
        const after = await query()
        expect(after.ok).toBe(true)
        if (after.ok) {
            expect(after.actions[0]).toMatchObject({ rolledBack: true, rollbackable: false })
        }
        // 再次回滚 → ACTION_NOT_ROLLBACKABLE
        await expect(rollback('action-update')).resolves.toMatchObject({
            ok: false,
            code: 'ACTION_NOT_ROLLBACKABLE'
        })
    })

    it('新建文件：删除目标（removed=true），目标已不存在时幂等成功（removed=false）', async () => {
        writeWorkspaceFile('wiki/created.md', '# 新建')
        appendAudit([
            writeActionEntry({
                actionId: 'action-created',
                toolId: 'create_page',
                target: 'wiki/created.md',
                created: true
            })
        ])
        const result = await rollback('action-created')
        expect(result).toMatchObject({
            ok: true,
            kind: 'created',
            target: 'wiki/created.md',
            removed: true
        })
        expect(fs.existsSync(path.join(workspaceRoot, 'wiki/created.md'))).toBe(false)
        // 第二次回滚：已撤销 → 不允许
        await expect(rollback('action-created')).resolves.toMatchObject({
            ok: false,
            code: 'ACTION_NOT_ROLLBACKABLE'
        })
    })

    it('找不到操作 / actionId 非法 / 载荷非法 → ACTION_NOT_FOUND', async () => {
        await expect(rollback('missing-action')).resolves.toMatchObject({
            ok: false,
            code: 'ACTION_NOT_FOUND'
        })
        await expect(rollback('../evil')).resolves.toMatchObject({
            ok: false,
            code: 'ACTION_NOT_FOUND'
        })
        await expect(
            rollbackAgentAction(null, { rootPath: workspaceRoot, logDir, backupDir })
        ).resolves.toMatchObject({ ok: false, code: 'ACTION_NOT_FOUND' })
    })

    it('快照缺失 / 快照越出快照目录 → SNAPSHOT_MISSING，不覆盖目标', async () => {
        const outsideSnapshot = path.join(tempRoot, 'outside.bak')
        fs.writeFileSync(outsideSnapshot, '外部内容')
        appendAudit([
            writeActionEntry({
                actionId: 'action-no-snapshot',
                target: 'wiki/a.md',
                snapshotPath: path.join(backupDir, 'missing.bak')
            }),
            writeActionEntry({
                actionId: 'action-outside-snapshot',
                target: 'wiki/a.md',
                snapshotPath: outsideSnapshot
            })
        ])
        const before = fs.readFileSync(path.join(workspaceRoot, 'wiki/a.md'), 'utf8')
        await expect(rollback('action-no-snapshot')).resolves.toMatchObject({
            ok: false,
            code: 'SNAPSHOT_MISSING'
        })
        await expect(rollback('action-outside-snapshot')).resolves.toMatchObject({
            ok: false,
            code: 'SNAPSHOT_MISSING'
        })
        expect(fs.readFileSync(path.join(workspaceRoot, 'wiki/a.md'), 'utf8')).toBe(before)
    })

    it('日志中的目标路径越界（不可信输入）→ TARGET_NOT_ALLOWED，不写盘', async () => {
        const snapshotPath = writeSnapshot('old-evil.bak', '恶意内容')
        appendAudit([
            writeActionEntry({
                actionId: 'action-evil',
                target: 'notes/user.md',
                snapshotPath
            }),
            writeActionEntry({
                actionId: 'action-evil-raw',
                target: 'raw/source.md',
                snapshotPath
            })
        ])
        await expect(rollback('action-evil')).resolves.toMatchObject({
            ok: false,
            code: 'TARGET_NOT_ALLOWED'
        })
        await expect(rollback('action-evil-raw')).resolves.toMatchObject({
            ok: false,
            code: 'TARGET_NOT_ALLOWED'
        })
        expect(fs.readFileSync(path.join(workspaceRoot, 'notes/user.md'), 'utf8')).toBe(
            'notes 内容'
        )
    })

    it('未打开工作区 → NO_WORKSPACE', async () => {
        const snapshotPath = writeSnapshot('old-4.bak', '# 旧')
        appendAudit([
            writeActionEntry({ actionId: 'action-no-ws', snapshotPath, target: 'wiki/a.md' })
        ])
        await expect(rollback('action-no-ws', { rootPath: '' })).resolves.toMatchObject({
            ok: false,
            code: 'NO_WORKSPACE'
        })
    })
})

describe('agent-history：目录/文件名口径导出', () => {
    it('默认快照目录位于 ~/.baizenotes/backups/ai-agent（测试环境 home=tmpdir）', () => {
        const defaultDir = getDefaultAiAgentBackupDir()
        expect(defaultDir.endsWith(path.join('backups', 'ai-agent'))).toBe(true)
        expect(defaultDir).toContain('.baizenotes')
    })

    it('isPathWithinBackupDir 只接受快照目录内的绝对路径', () => {
        expect(isPathWithinBackupDir(path.join(backupDir, 'a.bak'), backupDir)).toBe(true)
        expect(isPathWithinBackupDir(path.join(tempRoot, 'a.bak'), backupDir)).toBe(false)
        expect(isPathWithinBackupDir('relative.bak', backupDir)).toBe(false)
        expect(isPathWithinBackupDir(null, backupDir)).toBe(false)
    })

    it('审计日志文件名模式限定 ai-agent-audit-YYYYMMDD.jsonl', () => {
        expect(AI_AGENT_AUDIT_FILE_PATTERN.test('ai-agent-audit-20261129.jsonl')).toBe(true)
        expect(AI_AGENT_AUDIT_FILE_PATTERN.test('ai-agent-audit-x.jsonl')).toBe(false)
        expect(AI_AGENT_AUDIT_FILE_PATTERN.test('other.jsonl')).toBe(false)
    })
})

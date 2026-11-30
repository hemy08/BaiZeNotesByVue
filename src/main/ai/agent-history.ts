/**
 * 1.5.8 Wave 2：AI 操作历史与回滚（主进程，D1 差异化「可信 AI 工作台」）
 *
 * ## 职责
 * 从 Wave 1/2 的脱敏审计日志（`~/.baizenotes/logs/ai-agent-audit-YYYYMMDD.jsonl`）解析
 * 最近的可回滚写操作，并提供「撤销」能力：
 * - `queryAgentHistory`：返回 `{ actionId, ts, toolId, target, bytes, rollbackable }` 列表；
 * - `rollbackAgentAction`：按 actionId 恢复写前快照（覆盖）或删除新建文件（created），
 *   并追加一条回滚审计记录（`toolId = rollback_action`，供后续查询标记「已撤销」）。
 *
 * ## 数据来源与格式（只增不改）
 * - 审计条目由 `agent-audit.ts` 写入：写操作成功条目包含
 *   `actionId / target / bytes / snapshotPath? / created?`；
 * - 回滚条目：`toolId = rollback_action` + `rollbackOf = 原 actionId` + `ok`。
 *
 * ## 安全边界（硬约束，测试守护）
 * 1. 只读审计日志 + 本模块内写盘；审计日志中的目标路径视为**不可信输入**（文件可能被手工
 *    编辑），回滚前重新走 `resolveWikiWriteTarget`（wiki/ 限定 + Path Guard + raw 只读守卫 +
 *    符号链接/realpath 校验），绝不按日志直接写任意路径；
 * 2. 快照文件必须位于快照目录内（`isSameOrWithin` + 普通文件 + 非符号链接），内容按 UTF-8
 *    读取；快照缺失返回 `SNAPSHOT_MISSING`，不做「无快照覆盖写」的危险回退；
 * 3. 回滚本身写盘走原子写（临时文件 + rename）；「新建文件」回滚只删除普通文件；
 * 4. 失败一律结构化返回（不抛堆栈）；`actionId` 只接受 `[A-Za-z0-9-]` 且长度受限；
 * 5. 历史条数默认 20 / 最大 100；审计文件按日期倒序扫描，最多扫描
 *    {@link MAX_AUDIT_FILES_SCANNED} 个文件，防止超大日志目录拖慢主进程。
 *
 * ## 快照清理
 * 写操作成功后由 `agent-tools.ts` 调用 `pruneAgentSnapshots`（保留最新 100 个）；
 * 本模块只读快照，不清理（否则历史列表中的 snapshotPath 会失效）。
 */
import { promises as fs } from 'fs'
import * as path from 'path'
import type {
    AiAgentHistoryAction,
    AiAgentHistoryActionKind,
    AiAgentRollbackErrorCode,
    AiQueryAgentHistoryRequest,
    AiQueryAgentHistoryResult,
    AiRollbackAgentActionRequest,
    AiRollbackAgentActionResult
} from '../../shared/types/ai'
import {
    AI_AGENT_HISTORY_DEFAULT_LIMIT,
    AI_AGENT_HISTORY_MAX_LIMIT,
    AI_AGENT_ROLLBACK_TOOL_ID,
    AI_TOOL_SNAPSHOT_DIR_SEGMENTS
} from '../../shared/constants/ai/ai-tools'
import { isSameOrWithin, normalizeLocalPath } from '../utils/security/security'
import { getUserDataPath } from '../utils/app/app-paths'
import { logger } from '../utils/logger'
import {
    appendAiAgentAuditLog,
    getDefaultAiAgentLogDir,
    type AiAgentAuditEntry
} from './agent-audit'
import { resolveWikiWriteTarget } from './agent-tools'

/* ============================ 常量 ============================ */

/** 审计日志文件名模式（按本地日期分文件） */
const AUDIT_FILE_PATTERN = /^ai-agent-audit-\d{8}\.jsonl$/

/** 单次历史查询最多扫描的审计文件数（日期倒序；个人应用日志量很小） */
const MAX_AUDIT_FILES_SCANNED = 30

/** 单个审计文件最多解析行数（防止异常大文件拖慢主进程） */
const MAX_LINES_PER_AUDIT_FILE = 20_000

/** actionId 合法字符模式（历史撤销键；防日志被篡改后注入任意字符串） */
const ACTION_ID_PATTERN = /^[A-Za-z0-9-]{1,128}$/

/* ============================ 依赖注入 ============================ */

/** 历史/回滚可注入依赖（单测注入临时目录；生产缺省走用户数据目录） */
export interface AiAgentHistoryDeps {
    /** 工作区根（缺省 `appState.rootPath`；由 IPC 层传入） */
    rootPath?: string
    /** 审计日志目录（缺省 `~/.baizenotes/logs`） */
    logDir?: string
    /** 写操作快照目录（缺省 `~/.baizenotes/backups/ai-agent`） */
    backupDir?: string
    /** 时间源（回滚审计时间戳；单测固定） */
    now?: () => Date
}

/** 取工作区根（缺省空串 = 未打开工作区） */
function resolveRootPath(deps: AiAgentHistoryDeps): string {
    return typeof deps.rootPath === 'string' ? deps.rootPath.trim() : ''
}

/** 取审计日志目录（生产 `~/.baizenotes/logs`） */
function resolveLogDir(deps: AiAgentHistoryDeps): string {
    const injected = typeof deps.logDir === 'string' ? deps.logDir.trim() : ''
    if (injected.length > 0) {
        return injected
    }
    return getDefaultAiAgentLogDir()
}

/** 取快照目录（生产 `~/.baizenotes/backups/ai-agent`） */
function resolveBackupDir(deps: AiAgentHistoryDeps): string {
    const injected = typeof deps.backupDir === 'string' ? deps.backupDir.trim() : ''
    if (injected.length > 0) {
        return injected
    }
    return path.join(getUserDataPath(), ...AI_TOOL_SNAPSHOT_DIR_SEGMENTS)
}

/** 归一化历史条数上限（默认 20，钳制到 1..100） */
function normalizeHistoryLimit(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return AI_AGENT_HISTORY_DEFAULT_LIMIT
    }
    const floored = Math.floor(value)
    return Math.min(AI_AGENT_HISTORY_MAX_LIMIT, Math.max(1, floored))
}

/* ============================ 审计日志读取 ============================ */

/** 单条审计记录（解析失败的文件行整体跳过） */
interface ParsedAuditLine {
    entry: AiAgentAuditEntry
    /** 所在文件（诊断用；不返回渲染层） */
    file: string
}

/**
 * 读取审计日志目录下的全部条目（日期倒序、单文件行数/文件数受限）。
 *
 * 失败安全：目录不存在/文件不可读返回空数组（历史面板显示空态，不影响应用）。
 *
 * @param logDir 审计日志目录
 */
async function readAuditEntries(logDir: string): Promise<ParsedAuditLine[]> {
    let fileNames: string[]
    try {
        const dirents = await fs.readdir(logDir, { withFileTypes: true })
        fileNames = dirents
            .filter((dirent) => dirent.isFile() && AUDIT_FILE_PATTERN.test(dirent.name))
            .map((dirent) => dirent.name)
            .sort()
            .reverse()
            .slice(0, MAX_AUDIT_FILES_SCANNED)
    } catch {
        return []
    }
    const parsed: ParsedAuditLine[] = []
    for (const fileName of fileNames) {
        const file = path.join(logDir, fileName)
        let source: string
        try {
            source = await fs.readFile(file, 'utf-8')
        } catch {
            continue
        }
        const lines = source.split('\n')
        const limit = Math.min(lines.length, MAX_LINES_PER_AUDIT_FILE)
        for (let index = 0; index < limit; index += 1) {
            const line = lines[index].trim()
            if (line.length === 0) {
                continue
            }
            try {
                const candidate = JSON.parse(line) as unknown
                if (
                    candidate !== null &&
                    typeof candidate === 'object' &&
                    !Array.isArray(candidate)
                ) {
                    parsed.push({ entry: candidate as AiAgentAuditEntry, file })
                }
            } catch {
                // 单行损坏跳过（日志是追加写入，损坏行不应影响其余历史）
            }
        }
    }
    return parsed
}

/**
 * 判断快照文件是否可用（存在 + 普通文件 + 非符号链接）。
 *
 * @param snapshotPath 快照绝对路径（来自审计日志）
 * @param backupDir 快照目录（必须位于其内）
 */
async function isSnapshotUsable(snapshotPath: unknown, backupDir: string): Promise<boolean> {
    if (typeof snapshotPath !== 'string' || snapshotPath.trim().length === 0) {
        return false
    }
    if (!path.isAbsolute(snapshotPath)) {
        return false
    }
    if (!isSameOrWithin(snapshotPath, backupDir)) {
        return false
    }
    try {
        const stats = await fs.lstat(snapshotPath)
        return stats.isFile() && !stats.isSymbolicLink()
    } catch {
        return false
    }
}

/** 回滚记录集合：被撤销过的 actionId 集合 */
function collectRolledBackActionIds(entries: readonly ParsedAuditLine[]): Set<string> {
    const rolledBack = new Set<string>()
    for (const { entry } of entries) {
        if (entry.toolId !== AI_AGENT_ROLLBACK_TOOL_ID || entry.ok !== true) {
            continue
        }
        if (typeof entry.rollbackOf === 'string' && ACTION_ID_PATTERN.test(entry.rollbackOf)) {
            rolledBack.add(entry.rollbackOf)
        }
    }
    return rolledBack
}

/**
 * 从审计条目中挑选写操作候选（成功、含 actionId/target、非回滚条目），按时间倒序去重。
 *
 * @param entries 全部审计条目
 */
function collectWriteActionEntries(
    entries: readonly ParsedAuditLine[]
): Array<{ entry: AiAgentAuditEntry; actionId: string; target: string }> {
    const candidates: Array<{ entry: AiAgentAuditEntry; actionId: string; target: string }> = []
    const seen = new Set<string>()
    for (const { entry } of entries) {
        if (entry.toolId === AI_AGENT_ROLLBACK_TOOL_ID) {
            continue
        }
        if (entry.ok !== true) {
            continue
        }
        if (typeof entry.actionId !== 'string' || !ACTION_ID_PATTERN.test(entry.actionId)) {
            continue
        }
        if (typeof entry.target !== 'string' || entry.target.trim().length === 0) {
            continue
        }
        if (seen.has(entry.actionId)) {
            continue
        }
        seen.add(entry.actionId)
        candidates.push({ entry, actionId: entry.actionId, target: entry.target })
    }
    // 时间倒序（同时间戳按 actionId 倒序，保证稳定）
    candidates.sort((left, right) => {
        const leftTs = typeof left.entry.ts === 'string' ? left.entry.ts : ''
        const rightTs = typeof right.entry.ts === 'string' ? right.entry.ts : ''
        if (leftTs !== rightTs) {
            return rightTs.localeCompare(leftTs)
        }
        return right.actionId.localeCompare(left.actionId)
    })
    return candidates
}

/** 审计条目 → 历史动作（补齐 rollbackable / rolledBack / kind / bytes） */
async function toHistoryAction(
    entry: AiAgentAuditEntry,
    actionId: string,
    target: string,
    rolledBackIds: Set<string>,
    backupDir: string
): Promise<AiAgentHistoryAction> {
    const rolledBack = rolledBackIds.has(actionId)
    const created = entry.created === true
    const kind: AiAgentHistoryActionKind = created ? 'created' : 'updated'
    const bytes = typeof entry.bytes === 'number' && Number.isFinite(entry.bytes) ? entry.bytes : 0
    let rollbackable = false
    if (!rolledBack) {
        if (created) {
            // 新建文件回滚 = 删除；文件已被手工删除时仍可撤销（幂等无操作）
            rollbackable = true
        } else {
            rollbackable = await isSnapshotUsable(entry.snapshotPath, backupDir)
        }
    }
    return {
        actionId,
        ts: typeof entry.ts === 'string' ? entry.ts : '',
        toolId: entry.toolId,
        target,
        bytes,
        kind,
        rollbackable,
        rolledBack
    }
}

/* ============================ 查询历史 ============================ */

/**
 * 查询最近 AI 写操作历史（供 `AI.QUERY_AGENT_HISTORY` 消费）。
 *
 * @param payload 载荷（`limit?`，主进程钳制 1..100）
 * @param deps 可注入依赖（工作区根 / 日志目录 / 快照目录）
 */
export async function queryAgentHistory(
    payload: unknown,
    deps: AiAgentHistoryDeps = {}
): Promise<AiQueryAgentHistoryResult> {
    if (payload !== undefined && payload !== null && typeof payload !== 'object') {
        return { ok: false, code: 'AI_INVALID_PAYLOAD', message: '历史查询载荷必须是对象。' }
    }
    const record = (payload ?? {}) as AiQueryAgentHistoryRequest
    const limit = normalizeHistoryLimit(record.limit)
    const logDir = resolveLogDir(deps)
    const backupDir = resolveBackupDir(deps)
    try {
        const entries = await readAuditEntries(logDir)
        const rolledBackIds = collectRolledBackActionIds(entries)
        const candidates = collectWriteActionEntries(entries).slice(0, limit)
        const actions: AiAgentHistoryAction[] = []
        for (const candidate of candidates) {
            actions.push(
                await toHistoryAction(
                    candidate.entry,
                    candidate.actionId,
                    candidate.target,
                    rolledBackIds,
                    backupDir
                )
            )
        }
        return { ok: true, actions }
    } catch (error) {
        logger.warn('[AI 历史] 查询 AI 操作历史失败：', error)
        return { ok: true, actions: [] }
    }
}

/* ============================ 回滚操作 ============================ */

/** 构造回滚失败（结构化，不抛堆栈） */
function rollbackFailure(
    code: AiAgentRollbackErrorCode,
    error: string
): { ok: false; code: AiAgentRollbackErrorCode; error: string } {
    return { ok: false, code, error }
}

/** 校验 actionId 入参 */
function normalizeActionId(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    return ACTION_ID_PATTERN.test(trimmed) ? trimmed : null
}

/**
 * 原子写回快照内容（回滚覆盖场景；与写工具同一「临时文件 + rename」语义）。
 *
 * @param absoluteTarget 目标绝对路径（已过 resolver）
 * @param content 快照内容
 */
async function atomicRestoreFile(absoluteTarget: string, content: string): Promise<void> {
    const tempPath = `${absoluteTarget}.rollback-${process.pid}-${Date.now()}`
    try {
        await fs.writeFile(tempPath, content, { encoding: 'utf-8' })
        await fs.rename(tempPath, absoluteTarget)
    } catch (error) {
        try {
            await fs.rm(tempPath, { force: true })
        } catch {
            // 清理失败不覆盖原始错误
        }
        throw error
    }
}

/** 写入回滚审计记录（失败只记 WARN，不影响回滚结果） */
async function writeRollbackAudit(
    entry: AiAgentAuditEntry,
    deps: AiAgentHistoryDeps
): Promise<void> {
    try {
        await appendAiAgentAuditLog(entry, {
            logDir: resolveLogDir(deps),
            ...(deps.now ? { now: deps.now } : {})
        })
    } catch (error) {
        logger.warn('[AI 历史] 写入回滚审计日志失败（不影响回滚结果）：', error)
    }
}

/**
 * 撤销一次 AI 写操作（供 `AI.ROLLBACK_AGENT_ACTION` 消费）。
 *
 * 行为：
 * - `created=true`（新建文件）→ 删除目标文件（已不存在视为成功 no-op，`removed=false`）；
 * - 覆盖写 → 读取写前快照内容，原子写回目标（快照缺失返回 SNAPSHOT_MISSING）；
 * - 成功后追加回滚审计记录，后续历史查询显示「已撤销」且不可再次撤销。
 *
 * @param payload `{ actionId }`
 * @param deps 可注入依赖
 */
export async function rollbackAgentAction(
    payload: unknown,
    deps: AiAgentHistoryDeps = {}
): Promise<AiRollbackAgentActionResult> {
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        return rollbackFailure('ACTION_NOT_FOUND', '回滚载荷必须是对象（含 actionId）。')
    }
    const actionId = normalizeActionId((payload as AiRollbackAgentActionRequest).actionId)
    if (actionId === null) {
        return rollbackFailure('ACTION_NOT_FOUND', 'actionId 非法或缺失，无法定位 AI 操作。')
    }
    const logDir = resolveLogDir(deps)
    const backupDir = resolveBackupDir(deps)
    const rootPath = resolveRootPath(deps)
    const entries = await readAuditEntries(logDir)
    const rolledBackIds = collectRolledBackActionIds(entries)
    const candidate = collectWriteActionEntries(entries).find((item) => item.actionId === actionId)
    if (candidate === undefined) {
        return rollbackFailure('ACTION_NOT_FOUND', '审计日志中不存在该 AI 操作（可能已被清理）。')
    }
    if (rolledBackIds.has(actionId)) {
        return rollbackFailure('ACTION_NOT_ROLLBACKABLE', '该操作此前已撤销过。')
    }
    if (rootPath.length === 0) {
        return rollbackFailure('NO_WORKSPACE', '当前未打开工作区，无法撤销 AI 操作。')
    }
    // 目标路径来自日志（不可信输入）：重新走写工具同一守卫链
    const resolved = await resolveWikiWriteTarget(rootPath, candidate.target, {
        prepareParent: candidate.entry.created !== true
    })
    if (!resolved.ok) {
        return rollbackFailure('TARGET_NOT_ALLOWED', resolved.error)
    }
    const { target } = resolved
    const created = candidate.entry.created === true
    const now = deps.now ? deps.now() : new Date()
    try {
        if (created) {
            let removed = false
            if (target.existed) {
                await fs.rm(target.absolutePath, { force: true })
                removed = true
            }
            await writeRollbackAudit(
                {
                    ts: now.toISOString(),
                    toolId: AI_AGENT_ROLLBACK_TOOL_ID,
                    ok: true,
                    resultBytes: 0,
                    durationMs: 0,
                    args: { actionId },
                    rollbackOf: actionId
                },
                deps
            )
            logger.info(`[AI 历史] 已撤销 AI 新建文件：${target.relativePath}`)
            return {
                ok: true,
                actionId,
                target: target.relativePath,
                kind: 'created',
                bytes: 0,
                removed
            }
        }
        if (!(await isSnapshotUsable(candidate.entry.snapshotPath, backupDir))) {
            return rollbackFailure(
                'SNAPSHOT_MISSING',
                '写前快照文件不存在或不可用（可能已按保留上限清理），无法恢复原内容。'
            )
        }
        let snapshotContent = ''
        try {
            snapshotContent = await fs.readFile(candidate.entry.snapshotPath as string, 'utf-8')
        } catch (error) {
            logger.warn('[AI 历史] 读取写前快照失败：', error)
            return rollbackFailure('SNAPSHOT_MISSING', '读取写前快照失败，无法恢复原内容。')
        }
        try {
            await atomicRestoreFile(target.absolutePath, snapshotContent)
        } catch (error) {
            logger.warn('[AI 历史] 恢复写前快照失败：', error)
            return rollbackFailure(
                'ROLLBACK_FAILED',
                '恢复写前内容失败（IO/权限），目标文件未被修改。'
            )
        }
        const bytes = Buffer.byteLength(snapshotContent, 'utf8')
        await writeRollbackAudit(
            {
                ts: now.toISOString(),
                toolId: AI_AGENT_ROLLBACK_TOOL_ID,
                ok: true,
                resultBytes: 0,
                durationMs: 0,
                args: { actionId },
                bytes,
                target: target.relativePath,
                rollbackOf: actionId
            },
            deps
        )
        logger.info(`[AI 历史] 已撤销 AI 写入并恢复快照：${target.relativePath}（${bytes} 字节）`)
        return { ok: true, actionId, target: target.relativePath, kind: 'updated', bytes }
    } catch (error) {
        logger.warn('[AI 历史] 撤销 AI 操作失败：', error)
        return rollbackFailure('ROLLBACK_FAILED', '撤销 AI 操作失败（IO/权限），未完成写入。')
    }
}

/** 导出给测试/诊断：默认快照目录（生产路径） */
export function getDefaultAiAgentBackupDir(): string {
    return path.join(getUserDataPath(), ...AI_TOOL_SNAPSHOT_DIR_SEGMENTS)
}

/** 导出给测试/诊断：快照文件是否位于快照目录内（纯词法判断，不做 Path Guard——快照目录在用户数据目录，非工作区受信根） */
export function isPathWithinBackupDir(snapshotPath: unknown, backupDir: unknown): boolean {
    if (typeof snapshotPath !== 'string' || typeof backupDir !== 'string') {
        return false
    }
    if (!path.isAbsolute(snapshotPath) || !path.isAbsolute(backupDir)) {
        return false
    }
    const normalizedSnapshot = normalizeLocalPath(snapshotPath)
    const normalizedBackup = normalizeLocalPath(backupDir)
    if (normalizedSnapshot === null || normalizedBackup === null) {
        return false
    }
    return isSameOrWithin(normalizedSnapshot, normalizedBackup)
}

/** 导出审计文件模式（测试守护文件名口径） */
export const AI_AGENT_AUDIT_FILE_PATTERN = AUDIT_FILE_PATTERN

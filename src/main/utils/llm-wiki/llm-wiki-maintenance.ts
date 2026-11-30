/**
 * 1.5.8 Wave 4b：LLM Wiki 孤儿页面清理 + raw 受控管理服务（主进程，REQ-WIKI-03/04）
 *
 * ## 孤儿页面清理（REQ-WIKI-03）
 * - `scanLlmWikiOrphans()`：只读扫描 `<root>/wiki/` 下 Markdown 页面，解析 front matter
 *   `source`（AI 编译写入的 raw 来源工作区相对路径），检查该 raw 文件是否仍存在；不存在
 *   的页面列为孤儿（页面 → 来源已删除），**不移动任何文件**；
 * - `cleanLlmWikiOrphans()`：按用户选择把孤儿页面**归档**到 `wiki/.archive/<ts>/` 或
 *   **删除**到 `wiki/.trash/<ts>/`（工作区内独立目录，可回滚），逐项结果 + 操作日志
 *   `userData/orphan-cleanups/<timestamp>.json`；
 * - `rollbackLlmWikiOrphanCleanup()`：按日志把页面移回原位置（原路径被占用/快照缺失逐项跳过）。
 *
 * ## raw 受控管理（REQ-WIKI-04）
 * - `listLlmWikiRawFiles()`：只读列出 `raw/` 内文件（大小/修改时间；排除 `.trash`/`.archive`），
 *   同时作为增量编译的源指纹来源（`LLM_WIKI.RAW_LIST`）；
 * - `manageLlmWikiRawFile()`：**raw 的唯一受控写入口**——同目录重命名 / 删除到
 *   `raw/.trash/<ts>/` / 归档到 `raw/.archive/<ts>/` / 回滚最近一次操作；二次确认与操作
 *   日志（`userData/raw-management/<timestamp>.json`）由本服务 + UI 共同保证；
 * - 普通编辑通道的 raw 只读语义**不变**：本服务不复用/不放开 `assertWorkspaceWritable`
 *   等守卫，仅在此专用授权流程内对 raw/ 做受控移动（不改写文件内容）。
 *
 * ## 安全边界（测试守护）
 * - 工作区根只取主进程 `appState.rootPath`；所有路径 realpath 复核 + 符号链接拒绝；
 * - 只移动普通文件，绝不覆盖既有目标（`moveLlmWikiFileExclusive`）；
 * - 页面只在 `wiki/` 内移动、raw 文件只在 `raw/` 内移动（回收/归档目录固定在工作区内）；
 * - 日志不含文件内容；所有可预期失败返回结构化结果，不抛异常。
 */
import { promises as fs } from 'fs'
import * as path from 'path'
import { logger } from '../logger'
import {
    collectLlmWikiFiles,
    createLlmWikiLog,
    findLatestLlmWikiLog,
    formatLlmWikiLogTimestamp,
    LLM_WIKI_ARCHIVE_DIR_NAME,
    LLM_WIKI_FS_ERROR,
    LLM_WIKI_TRASH_DIR_NAME,
    moveLlmWikiFileExclusive,
    pathExistsLlmWiki,
    readLlmWikiLogRaw,
    resolveLlmWikiDepsRoot,
    resolveLlmWikiLogDir,
    resolveLlmWikiLogFilePath,
    resolveLlmWikiNow,
    safeLlmWikiRealpath,
    toPosixRelativePath,
    updateLlmWikiLog,
    type LlmWikiFsDeps
} from './llm-wiki-fs'
import { isSameOrWithin } from '../security/security'
import { parseFrontMatter } from '../../../shared/utils/front-matter'
import {
    LLM_WIKI_RAW_DIR_NAME,
    LLM_WIKI_WIKI_DIR_NAME
} from '../../../shared/constants/app/workspace-mode'
import type {
    LlmWikiCleanOrphansMode,
    LlmWikiCleanOrphansRequest,
    LlmWikiCleanOrphansResult,
    LlmWikiManageRawMode,
    LlmWikiManageRawRequest,
    LlmWikiManageRawResult,
    LlmWikiOrphanFileResult,
    LlmWikiOrphanPage,
    LlmWikiRawFile,
    LlmWikiRawListResult,
    LlmWikiScanOrphansResult
} from '../../../shared/types/ipc'

/* ============================================================================
 * 一、常量
 * ========================================================================== */

/** 孤儿扫描页面数上限 */
export const LLM_WIKI_ORPHAN_SCAN_MAX_FILES = 2_000

/** 孤儿页面判定读取的最大字节数（超限跳过） */
export const LLM_WIKI_ORPHAN_MAX_FILE_BYTES = 1024 * 1024

/** 孤儿清单最大条数（total 为完整计数） */
export const LLM_WIKI_ORPHAN_MAX_ITEMS = 500

/** 单次清理最多处理的孤儿页面数 */
export const LLM_WIKI_ORPHAN_CLEAN_MAX_FILES = 200

/** 孤儿清理日志目录（相对 userData） */
export const LLM_WIKI_ORPHAN_LOG_DIR_SEGMENT = 'orphan-cleanups'

/** 孤儿清理日志类型标记 */
export const LLM_WIKI_ORPHAN_LOG_KIND = 'orphan-cleanup'

/** raw 管理日志目录（相对 userData） */
export const LLM_WIKI_RAW_LOG_DIR_SEGMENT = 'raw-management'

/** raw 管理日志类型标记 */
export const LLM_WIKI_RAW_LOG_KIND = 'raw-management'

/** raw 列表文件数上限 */
export const LLM_WIKI_RAW_LIST_MAX_FILES = 2_000

/** 重命名新文件名最大字符数 */
export const LLM_WIKI_RAW_MAX_NAME_CHARS = 200

/** 文件名字符白名单外禁止的字符（Windows 非法字符 + 路径分隔符） */
const RAW_FILE_NAME_FORBIDDEN_CHARS: ReadonlySet<string> = new Set([
    '<',
    '>',
    ':',
    '"',
    '/',
    '\\',
    '|',
    '?',
    '*'
])

/** 新文件名是否包含非法字符（逐字符判断，避免 ESLint no-control-regex 告警） */
function hasForbiddenRawFileNameChars(name: string): boolean {
    for (const char of name) {
        if (RAW_FILE_NAME_FORBIDDEN_CHARS.has(char)) {
            return true
        }
        if (char.charCodeAt(0) <= 0x1f) {
            return true
        }
    }
    return false
}

/** 非法文件名原因 */
export const LLM_WIKI_RAW_NAME_ERROR = {
    empty: '新文件名不能为空。',
    tooLong: `新文件名过长（最多 ${LLM_WIKI_RAW_MAX_NAME_CHARS} 个字符）。`,
    invalidChars: '新文件名包含非法字符（不能包含 \\ / : * ? " < > | 或控制字符）。',
    reserved: '新文件名不能为「.」或「..」。',
    trailing: '新文件名不能以点或空格结尾。',
    unchanged: '新文件名与原名相同，无需重命名。'
} as const

/* ============================================================================
 * 二、日志记录类型
 * ========================================================================== */

/** 孤儿清理日志中的单条映射 */
export interface LlmWikiOrphanLogEntry {
    /** 原页面工作区相对路径（`wiki/...`） */
    page: string
    /** 移动后工作区相对路径（`wiki/.trash/<ts>/...` 或 `wiki/.archive/<ts>/...`） */
    target: string
    /** 字节数 */
    bytes: number
}

/** 孤儿清理日志记录 */
export interface LlmWikiOrphanLogRecord {
    version: number
    kind: typeof LLM_WIKI_ORPHAN_LOG_KIND
    id: string
    createdAt: string
    updatedAt?: string
    rootPath: string
    mode: Exclude<LlmWikiCleanOrphansMode, 'rollback'>
    status: 'applied' | 'rolled-back'
    rolledBackAt?: string
    /** 目标目录（工作区相对路径） */
    destination: string
    entries: LlmWikiOrphanLogEntry[]
}

/** raw 管理日志中的单条映射 */
export interface LlmWikiRawLogEntry {
    /** 原文件工作区相对路径（`raw/...`） */
    from: string
    /** 操作后工作区相对路径（rename 新路径 / .trash / .archive 内路径） */
    to: string
    bytes: number
}

/** raw 管理日志记录 */
export interface LlmWikiRawLogRecord {
    version: number
    kind: typeof LLM_WIKI_RAW_LOG_KIND
    id: string
    createdAt: string
    updatedAt?: string
    rootPath: string
    mode: Exclude<LlmWikiManageRawMode, 'rollback'>
    status: 'applied' | 'rolled-back'
    rolledBackAt?: string
    entry: LlmWikiRawLogEntry
}

/* ============================================================================
 * 三、通用路径语义
 * ========================================================================== */

/**
 * 归一化「工作区相对路径」（POSIX 分隔符）：
 * 反斜杠 → `/`、去 `./` 前缀与首尾斜杠；空串/含 `..` 段返回 null。
 */
export function normalizeWorkspaceRelativePath(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null
    }
    const normalized = value.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
    if (normalized.length === 0) {
        return null
    }
    const segments = normalized.split('/')
    if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
        return null
    }
    return normalized
}

/** 相对路径是否位于指定顶层目录（`raw/` / `wiki/`；大小写不敏感，Windows 友好） */
export function isWithinWorkspaceDir(relativePath: string, directoryName: string): boolean {
    const lower = relativePath.toLowerCase()
    const prefix = `${directoryName.toLowerCase()}/`
    return lower.startsWith(prefix) && lower.length > prefix.length
}

/** 时间戳目录（`YYYYMMDD-HHmmss-SSS`，复用统一日志时间戳格式） */
function formatRecycleDirectoryName(now: Date): string {
    return formatLlmWikiLogTimestamp(now)
}

/* ============================================================================
 * 四、孤儿页面：扫描
 * ========================================================================== */

/** 从页面内容读取 front matter `source`（取首个合法工作区相对路径；无则 null） */
export function readLlmWikiPageSource(content: string): string | null {
    let parsed
    try {
        parsed = parseFrontMatter(content)
    } catch {
        return null
    }
    if (!parsed.present) {
        return null
    }
    const source = parsed.data.source
    if (Array.isArray(source)) {
        for (const item of source) {
            const normalized = normalizeWorkspaceRelativePath(item)
            if (normalized !== null) {
                return normalized
            }
        }
        return null
    }
    return normalizeWorkspaceRelativePath(source)
}

/** raw 来源是否仍存在（仅普通文件；调用方已限定 `raw/` 子树来源） */
async function rawSourceExists(root: string, source: string): Promise<boolean> {
    const absolute = path.resolve(root, ...source.split('/'))
    try {
        const stats = await fs.lstat(absolute)
        return stats.isFile() && !stats.isSymbolicLink()
    } catch {
        return false
    }
}

/** 是否为本服务管理的 raw 来源（`raw/` 子树；非 raw 来源不参与孤儿判定） */
function isManagedRawSource(source: string): boolean {
    return isWithinWorkspaceDir(source, LLM_WIKI_RAW_DIR_NAME)
}

/**
 * 扫描孤儿页面（`LLM_WIKI.SCAN_ORPHANS`）。
 */
export async function scanLlmWikiOrphans(
    deps: LlmWikiFsDeps = {}
): Promise<LlmWikiScanOrphansResult> {
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return { ok: false, items: [], total: 0, error: resolution.error }
    }
    const items: LlmWikiOrphanPage[] = []
    let total = 0
    const collected = await collectLlmWikiFiles(resolution.root, {
        topDirectoryName: LLM_WIKI_WIKI_DIR_NAME,
        extensions: ['.md', '.markdown'],
        maxFiles: LLM_WIKI_ORPHAN_SCAN_MAX_FILES
    })
    for (const file of collected.files) {
        if (file.bytes > LLM_WIKI_ORPHAN_MAX_FILE_BYTES) {
            continue
        }
        let content: string
        try {
            content = await fs.readFile(file.absolutePath, 'utf-8')
        } catch (error) {
            logger.warn('[LLM Wiki 孤儿] 读取 wiki 页面失败，已跳过：', file.absolutePath, error)
            continue
        }
        const source = readLlmWikiPageSource(content)
        if (source === null || !isManagedRawSource(source)) {
            continue
        }
        if (await rawSourceExists(resolution.root, source)) {
            continue
        }
        total += 1
        if (items.length < LLM_WIKI_ORPHAN_MAX_ITEMS) {
            items.push({ page: file.relativePath, source, bytes: file.bytes })
        }
    }
    return { ok: true, items, total }
}

/** 归一化孤儿清理请求（非法返回 null） */
export function normalizeLlmWikiCleanOrphansRequest(
    payload: unknown
): LlmWikiCleanOrphansRequest | null {
    if (payload === undefined || payload === null || typeof payload !== 'object') {
        return null
    }
    const record = payload as { mode?: unknown; pages?: unknown; logId?: unknown }
    const mode = record.mode
    if (mode !== 'archive' && mode !== 'delete' && mode !== 'rollback') {
        return null
    }
    const request: LlmWikiCleanOrphansRequest = { mode }
    if (record.logId !== undefined && record.logId !== null) {
        if (typeof record.logId !== 'string' || record.logId.trim().length === 0) {
            return null
        }
        request.logId = record.logId.trim()
    }
    if (record.pages !== undefined && record.pages !== null) {
        if (!Array.isArray(record.pages) || record.pages.length > LLM_WIKI_ORPHAN_CLEAN_MAX_FILES) {
            return null
        }
        const pages: string[] = []
        for (const page of record.pages) {
            const normalized = normalizeWorkspaceRelativePath(page)
            if (normalized === null) {
                return null
            }
            pages.push(normalized)
        }
        request.pages = pages
    }
    return request
}

/* ============================================================================
 * 五、孤儿页面：清理 + 回滚
 * ========================================================================== */

/** 判断页面是否为本服务可移动的 wiki Markdown 页面（普通文件 + 非符号链接） */
async function assertMovableWikiPage(
    root: string,
    relativePage: string
): Promise<{ ok: true; absolutePath: string; bytes: number } | { ok: false; error: string }> {
    if (!isWithinWorkspaceDir(relativePage, LLM_WIKI_WIKI_DIR_NAME)) {
        return { ok: false, error: '页面不在 wiki/ 目录内，已拒绝' }
    }
    const absolutePath = path.resolve(root, ...relativePage.split('/'))
    const wikiDirectory = path.join(root, LLM_WIKI_WIKI_DIR_NAME)
    const realWikiDirectory = await safeLlmWikiRealpath(wikiDirectory)
    if (realWikiDirectory === null) {
        return { ok: false, error: 'wiki/ 目录不可用' }
    }
    let stats: Awaited<ReturnType<typeof fs.lstat>>
    try {
        stats = await fs.lstat(absolutePath)
    } catch {
        return { ok: false, error: '页面不存在或已被移动' }
    }
    if (stats.isSymbolicLink() || !stats.isFile()) {
        return { ok: false, error: '页面不是普通文件（符号链接/目录），已拒绝' }
    }
    const realPage = await safeLlmWikiRealpath(absolutePath)
    if (realPage === null || !isSameOrWithin(realPage, realWikiDirectory)) {
        return { ok: false, error: '页面真实路径越界，已拒绝' }
    }
    return { ok: true, absolutePath, bytes: stats.size }
}

/** 生成不与既有文件冲突的目标路径（存在时追加 `-1`~`-99` 后缀） */
async function resolveUniqueDestination(
    root: string,
    targetAbsolute: string
): Promise<{ absolutePath: string; relativePath: string } | null> {
    if (!isSameOrWithin(targetAbsolute, root)) {
        return null
    }
    const base = path.basename(targetAbsolute)
    const extension = path.extname(base)
    const stem = extension.length > 0 ? base.slice(0, base.length - extension.length) : base
    for (let attempt = 0; attempt < 100; attempt += 1) {
        const candidate =
            attempt === 0
                ? targetAbsolute
                : path.join(path.dirname(targetAbsolute), `${stem}-${attempt}${extension}`)
        if (!(await pathExistsLlmWiki(candidate))) {
            return {
                absolutePath: candidate,
                relativePath: toPosixRelativePath(root, candidate)
            }
        }
    }
    return null
}

/**
 * 清理孤儿页面（`LLM_WIKI.CLEAN_ORPHANS`，mode=archive|delete）。
 */
export async function cleanLlmWikiOrphans(
    payload: unknown,
    deps: LlmWikiFsDeps = {}
): Promise<LlmWikiCleanOrphansResult> {
    const normalized = normalizeLlmWikiCleanOrphansRequest(payload)
    if (normalized === null || normalized.mode === 'rollback') {
        return {
            ok: false,
            mode: normalized?.mode ?? null,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: '清理参数不合法（需要 mode=archive|delete 与可选 pages）。'
        }
    }
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return {
            ok: false,
            mode: normalized.mode,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: resolution.error
        }
    }
    const logDir = resolveLlmWikiLogDir(deps, LLM_WIKI_ORPHAN_LOG_DIR_SEGMENT)
    const scan = await scanLlmWikiOrphans(deps)
    if (!scan.ok) {
        return {
            ok: false,
            mode: normalized.mode,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: scan.error
        }
    }
    const selected =
        normalized.pages !== undefined
            ? scan.items.filter((item) =>
                  normalized.pages!.some((page) => page.toLowerCase() === item.page.toLowerCase())
              )
            : scan.items
    if (selected.length === 0) {
        return {
            ok: true,
            mode: normalized.mode,
            files: [],
            moved: 0,
            restored: 0,
            logId: null
        }
    }
    if (selected.length > LLM_WIKI_ORPHAN_CLEAN_MAX_FILES) {
        return {
            ok: false,
            mode: normalized.mode,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: `单次最多清理 ${LLM_WIKI_ORPHAN_CLEAN_MAX_FILES} 个孤儿页面，请分次处理。`
        }
    }
    if (logDir === null) {
        return {
            ok: false,
            mode: normalized.mode,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: LLM_WIKI_FS_ERROR.logUnavailable
        }
    }
    const now = resolveLlmWikiNow(deps)
    const nowDate = now()
    const recycleRootName =
        normalized.mode === 'archive' ? LLM_WIKI_ARCHIVE_DIR_NAME : LLM_WIKI_TRASH_DIR_NAME
    const destinationRelative = `${LLM_WIKI_WIKI_DIR_NAME}/${recycleRootName}/${formatRecycleDirectoryName(nowDate)}`
    const destinationAbsolute = path.resolve(resolution.root, ...destinationRelative.split('/'))
    const handle = await createLlmWikiLog(
        logDir,
        {
            version: 1,
            kind: LLM_WIKI_ORPHAN_LOG_KIND,
            createdAt: nowDate.toISOString(),
            rootPath: resolution.root,
            mode: normalized.mode,
            status: 'applied',
            destination: destinationRelative,
            entries: []
        },
        nowDate
    )
    if (handle === null) {
        return {
            ok: false,
            mode: normalized.mode,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: LLM_WIKI_FS_ERROR.logUnavailable
        }
    }
    const files: LlmWikiOrphanFileResult[] = []
    const entries: LlmWikiOrphanLogEntry[] = []
    for (const orphan of selected) {
        const movable = await assertMovableWikiPage(resolution.root, orphan.page)
        if (!movable.ok) {
            files.push({ page: orphan.page, ok: false, error: movable.error })
            continue
        }
        const relativeWithinWiki = orphan.page.slice(`${LLM_WIKI_WIKI_DIR_NAME}/`.length)
        const targetAbsolute = path.join(destinationAbsolute, ...relativeWithinWiki.split('/'))
        const unique = await resolveUniqueDestination(resolution.root, targetAbsolute)
        if (unique === null) {
            files.push({ page: orphan.page, ok: false, error: '无法生成可用的归档/回收目标路径' })
            continue
        }
        const moveResult = await moveLlmWikiFileExclusive(movable.absolutePath, unique.absolutePath)
        if (!moveResult.ok) {
            files.push({ page: orphan.page, ok: false, error: moveResult.error })
            continue
        }
        entries.push({ page: orphan.page, target: unique.relativePath, bytes: movable.bytes })
        files.push({ page: orphan.page, ok: true })
    }
    const record: LlmWikiOrphanLogRecord = {
        version: 1,
        kind: LLM_WIKI_ORPHAN_LOG_KIND,
        id: handle.id,
        createdAt: nowDate.toISOString(),
        updatedAt: now().toISOString(),
        rootPath: resolution.root,
        mode: normalized.mode,
        status: 'applied',
        destination: destinationRelative,
        entries
    }
    await updateLlmWikiLog(handle, record as unknown as Record<string, unknown>)
    const failed = files.filter((file) => !file.ok).length
    return {
        ok: failed === 0,
        mode: normalized.mode,
        files,
        moved: entries.length,
        restored: 0,
        logId: handle.id,
        destination: `${destinationRelative}/`,
        ...(failed > 0 ? { error: `${failed} 个页面未能清理（已跳过）。` } : {})
    }
}

/** 读取孤儿清理日志（校验类型/根/状态） */
async function readOrphanCleanupLog(
    logDir: string,
    logId: string,
    root: string
): Promise<LlmWikiOrphanLogRecord | null> {
    const filePath = resolveLlmWikiLogFilePath(logDir, logId)
    if (filePath === null) {
        return null
    }
    const raw = await readLlmWikiLogRaw(logDir, logId)
    if (raw === null) {
        return null
    }
    if (
        raw.kind !== LLM_WIKI_ORPHAN_LOG_KIND ||
        !Array.isArray(raw.entries) ||
        typeof raw.rootPath !== 'string' ||
        raw.rootPath !== root
    ) {
        return null
    }
    return raw as unknown as LlmWikiOrphanLogRecord
}

/**
 * 回滚孤儿页面清理（`LLM_WIKI.CLEAN_ORPHANS`，mode=rollback）。
 */
export async function rollbackLlmWikiOrphanCleanup(
    payload: unknown,
    deps: LlmWikiFsDeps = {}
): Promise<LlmWikiCleanOrphansResult> {
    const normalized = normalizeLlmWikiCleanOrphansRequest(payload)
    if (normalized === null || normalized.mode !== 'rollback') {
        return {
            ok: false,
            mode: 'rollback',
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: '回滚参数不合法（需要 mode=rollback 与可选 logId）。'
        }
    }
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return {
            ok: false,
            mode: 'rollback',
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: resolution.error
        }
    }
    const logDir = resolveLlmWikiLogDir(deps, LLM_WIKI_ORPHAN_LOG_DIR_SEGMENT)
    if (logDir === null) {
        return {
            ok: false,
            mode: 'rollback',
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: LLM_WIKI_FS_ERROR.logUnavailable
        }
    }
    let logId = normalized.logId ?? null
    let record: LlmWikiOrphanLogRecord
    if (logId === null) {
        const latest = await findLatestLlmWikiLog(
            logDir,
            (item) =>
                item.kind === LLM_WIKI_ORPHAN_LOG_KIND &&
                item.status === 'applied' &&
                item.rootPath === resolution.root
        )
        if (latest === null) {
            return {
                ok: false,
                mode: 'rollback',
                files: [],
                moved: 0,
                restored: 0,
                logId: null,
                error: LLM_WIKI_FS_ERROR.noLog
            }
        }
        logId = latest.id
        record = latest.record as unknown as LlmWikiOrphanLogRecord
    } else {
        const loaded = await readOrphanCleanupLog(logDir, logId, resolution.root)
        if (loaded === null) {
            return {
                ok: false,
                mode: 'rollback',
                files: [],
                moved: 0,
                restored: 0,
                logId,
                error: LLM_WIKI_FS_ERROR.logNotFound
            }
        }
        if (loaded.status !== 'applied') {
            return {
                ok: false,
                mode: 'rollback',
                files: [],
                moved: 0,
                restored: 0,
                logId,
                error: '该操作记录已回滚过，或状态不可回滚。'
            }
        }
        record = loaded
    }
    const wikiDirectory = path.join(resolution.root, LLM_WIKI_WIKI_DIR_NAME)
    const destinationDirectory = path.resolve(resolution.root, ...record.destination.split('/'))
    const files: LlmWikiOrphanFileResult[] = []
    let restored = 0
    for (const entry of record.entries) {
        const pageRelative = normalizeWorkspaceRelativePath(entry.page)
        const targetRelative = normalizeWorkspaceRelativePath(entry.target)
        if (
            pageRelative === null ||
            targetRelative === null ||
            !isWithinWorkspaceDir(pageRelative, LLM_WIKI_WIKI_DIR_NAME) ||
            !isSameOrWithin(
                path.resolve(resolution.root, ...targetRelative.split('/')),
                destinationDirectory
            )
        ) {
            files.push({ page: String(entry.page ?? ''), ok: false, error: '操作记录路径不合法' })
            continue
        }
        const pageAbsolute = path.resolve(resolution.root, ...pageRelative.split('/'))
        if (!isSameOrWithin(pageAbsolute, wikiDirectory)) {
            files.push({ page: pageRelative, ok: false, error: '页面不在 wiki/ 内，已拒绝' })
            continue
        }
        if (await pathExistsLlmWiki(pageAbsolute)) {
            files.push({ page: pageRelative, ok: false, error: '原位置已存在同名页面（不覆盖）' })
            continue
        }
        const targetAbsolute = path.resolve(resolution.root, ...targetRelative.split('/'))
        const moveResult = await moveLlmWikiFileExclusive(targetAbsolute, pageAbsolute)
        if (!moveResult.ok) {
            files.push({ page: pageRelative, ok: false, error: moveResult.error })
            continue
        }
        restored += 1
        files.push({ page: pageRelative, ok: true })
    }
    const updated: LlmWikiOrphanLogRecord = {
        ...record,
        status: 'rolled-back',
        rolledBackAt: resolveLlmWikiNow(deps)().toISOString()
    }
    const logFilePath = resolveLlmWikiLogFilePath(logDir, logId)
    if (logFilePath !== null) {
        await updateLlmWikiLog(
            { id: logId, filePath: logFilePath },
            updated as unknown as Record<string, unknown>
        )
    }
    const failed = files.filter((file) => !file.ok).length
    return {
        ok: failed === 0,
        mode: 'rollback',
        files,
        moved: 0,
        restored,
        logId,
        ...(failed > 0 ? { error: `${failed} 个页面恢复失败（已跳过）。` } : {})
    }
}

/* ============================================================================
 * 六、raw 受控管理：列表
 * ========================================================================== */

/**
 * 列出 raw/ 文件（`LLM_WIKI.RAW_LIST`，只读）。
 *
 * 排除 `raw/.trash` 与 `raw/.archive`（回收/归档目录）；返回大小与修改时间供 raw 管理
 * 面板展示、并作为增量编译的源指纹来源（见渲染层批量编译队列）。
 */
export async function listLlmWikiRawFiles(deps: LlmWikiFsDeps = {}): Promise<LlmWikiRawListResult> {
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return { ok: false, files: [], error: resolution.error }
    }
    const collected = await collectLlmWikiFiles(resolution.root, {
        topDirectoryName: LLM_WIKI_RAW_DIR_NAME,
        extensions: [],
        maxFiles: LLM_WIKI_RAW_LIST_MAX_FILES
    })
    const files: LlmWikiRawFile[] = collected.files
        .map((file) => ({
            path: file.relativePath,
            name: file.name,
            size: file.bytes,
            mtimeMs: file.mtimeMs
        }))
        .sort((left, right) => left.path.localeCompare(right.path))
    return { ok: true, files, ...(collected.truncated ? { truncated: true } : {}) }
}

/* ============================================================================
 * 七、raw 受控管理：重命名 / 删除 / 归档 / 回滚
 * ========================================================================== */

/** 校验重命名新文件名（返回 null = 合法；否则可读原因） */
export function validateLlmWikiRawFileName(newName: unknown, currentName: string): string | null {
    if (typeof newName !== 'string' || newName.trim().length === 0) {
        return LLM_WIKI_RAW_NAME_ERROR.empty
    }
    const name = newName.trim()
    if (name.length > LLM_WIKI_RAW_MAX_NAME_CHARS) {
        return LLM_WIKI_RAW_NAME_ERROR.tooLong
    }
    if (name === '.' || name === '..') {
        return LLM_WIKI_RAW_NAME_ERROR.reserved
    }
    if (hasForbiddenRawFileNameChars(name)) {
        return LLM_WIKI_RAW_NAME_ERROR.invalidChars
    }
    if (/[. ]$/.test(name)) {
        return LLM_WIKI_RAW_NAME_ERROR.trailing
    }
    if (name === currentName) {
        return LLM_WIKI_RAW_NAME_ERROR.unchanged
    }
    return null
}

/** 归一化 raw 管理请求（非法返回 null） */
export function normalizeLlmWikiManageRawRequest(payload: unknown): LlmWikiManageRawRequest | null {
    if (payload === undefined || payload === null || typeof payload !== 'object') {
        return null
    }
    const record = payload as { mode?: unknown; path?: unknown; newName?: unknown; logId?: unknown }
    const mode = record.mode
    if (mode !== 'rename' && mode !== 'delete' && mode !== 'archive' && mode !== 'rollback') {
        return null
    }
    const request: LlmWikiManageRawRequest = { mode }
    if (mode === 'rollback') {
        if (record.logId !== undefined && record.logId !== null) {
            if (typeof record.logId !== 'string' || record.logId.trim().length === 0) {
                return null
            }
            request.logId = record.logId.trim()
        }
        return request
    }
    const normalizedPath = normalizeWorkspaceRelativePath(record.path)
    if (normalizedPath === null || !isWithinWorkspaceDir(normalizedPath, LLM_WIKI_RAW_DIR_NAME)) {
        return null
    }
    request.path = normalizedPath
    if (mode === 'rename') {
        if (typeof record.newName !== 'string' || record.newName.trim().length === 0) {
            return null
        }
        request.newName = record.newName
    }
    return request
}

/** 解析 raw 内可操作文件（普通文件 + 非符号链接 + realpath 在 raw/ 内） */
async function resolveRawFile(
    root: string,
    relativePath: string
): Promise<
    { ok: true; absolutePath: string; name: string; bytes: number } | { ok: false; error: string }
> {
    if (!isWithinWorkspaceDir(relativePath, LLM_WIKI_RAW_DIR_NAME)) {
        return { ok: false, error: '目标不在 raw/ 目录内，已拒绝' }
    }
    const rawDirectory = path.join(root, LLM_WIKI_RAW_DIR_NAME)
    const realRawDirectory = await safeLlmWikiRealpath(rawDirectory)
    if (realRawDirectory === null) {
        return { ok: false, error: 'raw/ 目录不可用' }
    }
    const absolutePath = path.resolve(root, ...relativePath.split('/'))
    let stats: Awaited<ReturnType<typeof fs.lstat>>
    try {
        stats = await fs.lstat(absolutePath)
    } catch {
        return { ok: false, error: '目标文件不存在或已被移动' }
    }
    if (stats.isSymbolicLink() || !stats.isFile()) {
        return { ok: false, error: '目标不是普通文件（符号链接/目录），已拒绝' }
    }
    const realFile = await safeLlmWikiRealpath(absolutePath)
    if (realFile === null || !isSameOrWithin(realFile, realRawDirectory)) {
        return { ok: false, error: '目标真实路径越界，已拒绝' }
    }
    return { ok: true, absolutePath, name: path.basename(absolutePath), bytes: stats.size }
}

/** 构造 raw 回收/归档目标路径（保留相对目录结构；存在重名时由调用方去重） */
function buildRawRecycleTarget(
    rawRelativePath: string,
    recycleDirectoryName: string,
    now: Date
): string {
    const withinRaw = rawRelativePath.slice(`${LLM_WIKI_RAW_DIR_NAME}/`.length)
    return [
        LLM_WIKI_RAW_DIR_NAME,
        recycleDirectoryName,
        formatRecycleDirectoryName(now),
        ...withinRaw.split('/')
    ].join('/')
}

/** 失败结果构造 */
function failManageRawResult(
    mode: LlmWikiManageRawMode | null,
    error: string,
    logId: string | null = null
): LlmWikiManageRawResult {
    return { ok: false, mode, logId, error }
}

/** raw 管理日志记录校验读取 */
async function readRawLog(
    logDir: string,
    logId: string,
    root: string
): Promise<LlmWikiRawLogRecord | null> {
    if (resolveLlmWikiLogFilePath(logDir, logId) === null) {
        return null
    }
    const raw = await readLlmWikiLogRaw(logDir, logId)
    if (raw === null) {
        return null
    }
    if (
        raw.kind !== LLM_WIKI_RAW_LOG_KIND ||
        typeof raw.rootPath !== 'string' ||
        raw.rootPath !== root ||
        raw.entry === null ||
        typeof raw.entry !== 'object'
    ) {
        return null
    }
    return raw as unknown as LlmWikiRawLogRecord
}

/** 回滚 raw 管理操作（最近一次或指定 logId） */
async function rollbackRawManageOperation(
    payload: LlmWikiManageRawRequest,
    root: string,
    realRoot: string,
    logDir: string,
    deps: LlmWikiFsDeps
): Promise<LlmWikiManageRawResult> {
    let logId = payload.logId ?? null
    let record: LlmWikiRawLogRecord
    if (logId === null) {
        const latest = await findLatestLlmWikiLog(
            logDir,
            (item) =>
                item.kind === LLM_WIKI_RAW_LOG_KIND &&
                item.status === 'applied' &&
                item.rootPath === root
        )
        if (latest === null) {
            return failManageRawResult('rollback', LLM_WIKI_FS_ERROR.noLog)
        }
        logId = latest.id
        record = latest.record as unknown as LlmWikiRawLogRecord
    } else {
        const loaded = await readRawLog(logDir, logId, root)
        if (loaded === null) {
            return failManageRawResult('rollback', LLM_WIKI_FS_ERROR.logNotFound, logId)
        }
        if (loaded.status !== 'applied') {
            return failManageRawResult('rollback', '该操作记录已回滚过，或状态不可回滚。', logId)
        }
        record = loaded
    }
    const from = normalizeWorkspaceRelativePath(record.entry.from)
    const to = normalizeWorkspaceRelativePath(record.entry.to)
    if (from === null || to === null) {
        return failManageRawResult('rollback', LLM_WIKI_FS_ERROR.logInvalid, logId)
    }
    const rawDirectory = path.join(root, LLM_WIKI_RAW_DIR_NAME)
    const fromAbsolute = path.resolve(root, ...from.split('/'))
    const toAbsolute = path.resolve(root, ...to.split('/'))
    const isRename = record.mode === 'rename'
    if (
        !isWithinWorkspaceDir(from, LLM_WIKI_RAW_DIR_NAME) ||
        !isSameOrWithin(fromAbsolute, rawDirectory) ||
        !isSameOrWithin(toAbsolute, rawDirectory) ||
        (isRename && !isWithinWorkspaceDir(to, LLM_WIKI_RAW_DIR_NAME))
    ) {
        return failManageRawResult('rollback', LLM_WIKI_FS_ERROR.logInvalid, logId)
    }
    const realRawDirectory = await safeLlmWikiRealpath(rawDirectory)
    const realTarget = await safeLlmWikiRealpath(toAbsolute)
    if (
        realRawDirectory === null ||
        realTarget === null ||
        !isSameOrWithin(realRawDirectory, realRoot) ||
        !isSameOrWithin(realTarget, realRawDirectory)
    ) {
        return failManageRawResult('rollback', '目标真实路径越界或已不存在，已拒绝', logId)
    }
    const moveResult = await moveLlmWikiFileExclusive(toAbsolute, fromAbsolute)
    if (!moveResult.ok) {
        return failManageRawResult('rollback', moveResult.error, logId)
    }
    const updated: LlmWikiRawLogRecord = {
        ...record,
        status: 'rolled-back',
        rolledBackAt: resolveLlmWikiNow(deps)().toISOString()
    }
    const logFilePath = resolveLlmWikiLogFilePath(logDir, logId)
    if (logFilePath !== null) {
        await updateLlmWikiLog(
            { id: logId, filePath: logFilePath },
            updated as unknown as Record<string, unknown>
        )
    }
    return { ok: true, mode: 'rollback', logId, restoredPath: from }
}

/**
 * raw 受控管理（`LLM_WIKI.MANAGE_RAW`）。
 *
 * - rename：同目录改名（不动内容；引用可能失效由 UI 提示）；
 * - delete：移动到 `raw/.trash/<ts>/`；archive：移动到 `raw/.archive/<ts>/`；
 * - rollback：把最近一次（或指定日志）操作移回原位置（原位置被占用则整体失败）。
 */
export async function manageLlmWikiRawFile(
    payload: unknown,
    deps: LlmWikiFsDeps = {}
): Promise<LlmWikiManageRawResult> {
    const normalized = normalizeLlmWikiManageRawRequest(payload)
    if (normalized === null) {
        return failManageRawResult(null, 'raw 管理参数不合法。')
    }
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return failManageRawResult(normalized.mode, resolution.error)
    }
    const logDir = resolveLlmWikiLogDir(deps, LLM_WIKI_RAW_LOG_DIR_SEGMENT)
    if (logDir === null) {
        return failManageRawResult(normalized.mode, LLM_WIKI_FS_ERROR.logUnavailable)
    }
    if (normalized.mode === 'rollback') {
        return rollbackRawManageOperation(
            normalized,
            resolution.root,
            resolution.realRoot,
            logDir,
            deps
        )
    }
    const relativePath = normalized.path
    if (relativePath === undefined) {
        return failManageRawResult(normalized.mode, 'raw 管理参数不合法（缺少文件路径）。')
    }
    const resolvedFile = await resolveRawFile(resolution.root, relativePath)
    if (!resolvedFile.ok) {
        return failManageRawResult(normalized.mode, resolvedFile.error)
    }
    const now = resolveLlmWikiNow(deps)
    const nowDate = now()
    const mode = normalized.mode
    let targetRelative: string
    if (mode === 'rename') {
        const nameError = validateLlmWikiRawFileName(normalized.newName, resolvedFile.name)
        if (nameError !== null) {
            return failManageRawResult(mode, nameError)
        }
        targetRelative = [
            ...relativePath.split('/').slice(0, -1),
            (normalized.newName as string).trim()
        ].join('/')
    } else if (mode === 'delete') {
        targetRelative = buildRawRecycleTarget(relativePath, LLM_WIKI_TRASH_DIR_NAME, nowDate)
    } else {
        targetRelative = buildRawRecycleTarget(relativePath, LLM_WIKI_ARCHIVE_DIR_NAME, nowDate)
    }
    const unique =
        mode === 'rename'
            ? {
                  absolutePath: path.resolve(resolution.root, ...targetRelative.split('/')),
                  relativePath: targetRelative
              }
            : await resolveUniqueDestination(
                  resolution.root,
                  path.resolve(resolution.root, ...targetRelative.split('/'))
              )
    if (unique === null) {
        return failManageRawResult(mode, '无法生成可用的目标路径（同名文件过多）。')
    }
    const moveResult = await moveLlmWikiFileExclusive(
        resolvedFile.absolutePath,
        unique.absolutePath
    )
    if (!moveResult.ok) {
        return failManageRawResult(mode, moveResult.error)
    }
    const handle = await createLlmWikiLog(
        logDir,
        {
            version: 1,
            kind: LLM_WIKI_RAW_LOG_KIND,
            createdAt: nowDate.toISOString(),
            rootPath: resolution.root,
            mode,
            status: 'applied',
            entry: { from: relativePath, to: unique.relativePath, bytes: resolvedFile.bytes }
        },
        nowDate
    )
    if (handle === null) {
        // 日志不可用：操作已完成但不可回滚（与迁移批次同口径：不阻断主流程，返回 logId=null）
        return { ok: true, mode, path: unique.relativePath, logId: null }
    }
    const record: LlmWikiRawLogRecord = {
        version: 1,
        kind: LLM_WIKI_RAW_LOG_KIND,
        id: handle.id,
        createdAt: nowDate.toISOString(),
        updatedAt: now().toISOString(),
        rootPath: resolution.root,
        mode,
        status: 'applied',
        entry: { from: relativePath, to: unique.relativePath, bytes: resolvedFile.bytes }
    }
    await updateLlmWikiLog(handle, record as unknown as Record<string, unknown>)
    return { ok: true, mode, path: unique.relativePath, logId: handle.id }
}

/**
 * 1.5.8 Wave 4b：LLM Wiki 收尾公共文件系统工具（主进程）
 *
 * 供 `llm-wiki-links.ts`（断链修复）与 `llm-wiki-maintenance.ts`（孤儿页面清理 + raw 受控
 * 管理）复用，避免三份服务各自实现路径校验 / 操作日志 / 原子写 / 目录遍历：
 * - **工作区根解析**：只信任主进程 `appState.rootPath`（渲染层不传根），词法根 + realpath
 *   双校验，目录不可访问返回结构化错误；
 * - **目录遍历**：只收集普通文件（符号链接一律跳过，防逃逸/目录环），跳过隐藏目录与
 *   指定回收目录（`.trash` / `.archive`），有文件数与深度上限；
 * - **操作日志**：`userData/<segment>/<timestamp>.json`（**不写工作区**），日志 id 安全
 *   字符白名单 + 越界校验，原子更新（tmp + rename），读取时做根路径与状态校验；
 * - **原子写**：tmp + rename；**独占移动**：rename 优先，跨盘（EXDEV）回退「独占复制 +
 *   删除源文件」，任何情况下不覆盖已存在目标。
 *
 * 所有函数不抛异常（除内部明确标注的原子写/移动结果对象），失败由调用方转成结构化结果。
 */
import { promises as fs, constants as fsConstants } from 'fs'
import type { Dirent } from 'fs'
import * as path from 'path'
import { app } from 'electron'
import { appState } from '../app/app-state'
import { logger } from '../logger'
import { isSameOrWithin, normalizeLocalPath } from '../security/security'

/* ============================================================================
 * 一、常量
 * ========================================================================== */

/** 回收（删除）目录名：raw/.trash 与 wiki/.trash（按时间戳子目录隔离，可回滚） */
export const LLM_WIKI_TRASH_DIR_NAME = '.trash'

/** 归档目录名：raw/.archive 与 wiki/.archive（保留但不再参与扫描） */
export const LLM_WIKI_ARCHIVE_DIR_NAME = '.archive'

/** 单次目录遍历收集的文件数上限（防超大工作区拖死主进程） */
export const LLM_WIKI_WALK_MAX_FILES = 2_000

/** 单次目录遍历的最大递归深度 */
export const LLM_WIKI_WALK_MAX_DEPTH = 32

/** 公共错误文案（IPC 与 UI 直接展示；均不含内部路径细节以外的敏感信息） */
export const LLM_WIKI_FS_ERROR = {
    /** 未打开工作区 */
    noWorkspace: '尚未打开工作区，无法执行该操作。',
    /** 工作区根路径非法（空值/非绝对路径/含非法字符） */
    invalidRoot: '当前工作区路径不合法，无法执行该操作。',
    /** 工作区根不存在或不是目录 */
    rootUnavailable: '当前工作区目录不可访问，无法执行该操作。',
    /** 操作日志目录不可用（userData 不可写等） */
    logUnavailable: '操作日志目录不可用，无法记录或回滚本次操作。',
    /** 没有可回滚的日志 */
    noLog: '未找到可回滚的操作记录。',
    /** 指定的日志不存在 */
    logNotFound: '未找到指定的操作记录。',
    /** 日志结构损坏 */
    logInvalid: '操作记录已损坏，无法回滚。',
    /** 日志与当前工作区不匹配 */
    logRootMismatch: '操作记录与当前工作区不匹配，已拒绝回滚。'
} as const

/* ============================================================================
 * 二、类型
 * ========================================================================== */

/** 收尾服务可注入依赖（生产缺省取 appState / userData；单测注入临时目录与固定时间） */
export interface LlmWikiFsDeps {
    /** 工作区根（缺省 `appState.rootPath`；生产不传，单测可注入） */
    rootPath?: string
    /** 操作日志目录（缺省 `app.getPath('userData')/<segment>`；null = 不可用） */
    logDir?: string | null
    /** 时间源（日志 id / createdAt；单测固定） */
    now?: () => Date
}

/** 工作区根解析结果（成功 = 词法根 + 真实根均可用） */
export type LlmWikiRootResolution =
    { ok: true; root: string; realRoot: string } | { ok: false; error: string }

/** 目录遍历收集到的单个普通文件 */
export interface LlmWikiWalkFile {
    /** 绝对路径 */
    absolutePath: string
    /** 相对收集起点（工作区根）的 POSIX 路径 */
    relativePath: string
    /** 文件名 */
    name: string
    /** 字节数 */
    bytes: number
    /** 修改时间（毫秒时间戳） */
    mtimeMs: number
}

/** 目录遍历选项 */
export interface LlmWikiWalkOptions {
    /** 相对工作区根的起始目录名（如 `wiki` / `raw`） */
    topDirectoryName: string
    /** 扩展名白名单（小写含点；空数组 = 全部文件） */
    extensions: readonly string[]
    /** 文件数上限（缺省 {@link LLM_WIKI_WALK_MAX_FILES}） */
    maxFiles?: number
    /** 递归深度上限（缺省 {@link LLM_WIKI_WALK_MAX_DEPTH}） */
    maxDepth?: number
}

/** 目录遍历结果 */
export interface LlmWikiWalkResult {
    files: LlmWikiWalkFile[]
    truncated: boolean
}

/** 操作日志句柄（创建成功后用于增量更新） */
export interface LlmWikiLogHandle {
    id: string
    filePath: string
}

/** 独占移动结果（绝不覆盖既有目标） */
export type LlmWikiMoveResult =
    { ok: true } | { ok: false; code: 'exists' | 'failed'; error: string }

/* ============================================================================
 * 三、通用工具
 * ========================================================================== */

/** 从底层异常中提取可读原因（Error.message / 字符串化） */
export function describeLlmWikiError(error: unknown): string {
    if (error instanceof Error && error.message.length > 0) {
        return error.message
    }
    return String(error)
}

/** 真实路径解析（失败返回 null，调用方按不可用处理） */
export async function safeLlmWikiRealpath(target: string): Promise<string | null> {
    try {
        return await fs.realpath(target)
    } catch {
        return null
    }
}

/** 相对路径统一为 POSIX 分隔符（跨平台展示/日志一致） */
export function toPosixRelativePath(root: string, target: string): string {
    return path.relative(root, target).split(path.sep).join('/')
}

/** 路径比较键（Windows 大小写不敏感，与 Path Guard 同口径） */
export function llmWikiPathKey(target: string): string {
    return process.platform === 'win32' ? target.toLowerCase() : target
}

/** 路径是否位于根内（含根本身；大小写口径与 Path Guard 一致） */
export function isLlmWikiPathWithin(root: string, target: string): boolean {
    return isSameOrWithin(target, root)
}

/** 隐藏项判定（`.` 开头；`..` 不会出现在 readdir 结果中） */
export function isHiddenLlmWikiName(name: string): boolean {
    return name.startsWith('.')
}

/** 规范化扩展名（小写含点；无扩展名返回空串） */
export function toLowerFileExtension(fileName: string): string {
    const index = fileName.lastIndexOf('.')
    if (index <= 0 || index === fileName.length - 1) {
        return ''
    }
    return fileName.slice(index).toLowerCase()
}

/** 获取 userData 下的默认日志目录（app 不可用/异常返回 null） */
export function resolveDefaultLlmWikiLogDir(segment: string): string | null {
    try {
        const base = app.getPath('userData')
        return base && base.length > 0 ? path.join(base, segment) : null
    } catch (error) {
        logger.warn('[LLM Wiki 收尾] 解析 userData 日志目录失败：', error)
        return null
    }
}

/** 取生效的日志目录（显式注入优先；undefined = 缺省 userData，null = 不可用） */
export function resolveLlmWikiLogDir(deps: LlmWikiFsDeps, segment: string): string | null {
    if (deps.logDir === null) {
        return null
    }
    if (typeof deps.logDir === 'string' && deps.logDir.trim().length > 0) {
        return deps.logDir
    }
    return resolveDefaultLlmWikiLogDir(segment)
}

/** 取生效的时间源 */
export function resolveLlmWikiNow(deps: LlmWikiFsDeps): () => Date {
    return deps.now ?? (() => new Date())
}

/* ============================================================================
 * 四、工作区根解析
 * ========================================================================== */

/**
 * 解析工作区根（词法根 + realpath）。
 *
 * @param rawRoot 原始根（生产 = `appState.rootPath`；单测可注入）
 * @returns 成功返回可写根与真实根；失败返回可读错误（不抛异常）
 */
export async function resolveLlmWikiRoot(rawRoot: unknown): Promise<LlmWikiRootResolution> {
    if (typeof rawRoot !== 'string' || rawRoot.trim().length === 0) {
        return { ok: false, error: LLM_WIKI_FS_ERROR.noWorkspace }
    }
    const root = normalizeLocalPath(rawRoot)
    if (root === null) {
        return { ok: false, error: LLM_WIKI_FS_ERROR.invalidRoot }
    }
    try {
        const stats = await fs.stat(root)
        if (!stats.isDirectory()) {
            return { ok: false, error: LLM_WIKI_FS_ERROR.rootUnavailable }
        }
    } catch (error) {
        logger.warn('[LLM Wiki 收尾] 工作区根不可访问：', root, error)
        return { ok: false, error: LLM_WIKI_FS_ERROR.rootUnavailable }
    }
    const realRoot = await safeLlmWikiRealpath(root)
    if (realRoot === null) {
        logger.warn('[LLM Wiki 收尾] 工作区根真实路径不可解析：', root)
        return { ok: false, error: LLM_WIKI_FS_ERROR.rootUnavailable }
    }
    return { ok: true, root, realRoot }
}

/** 取生效的工作区根（缺省 `appState.rootPath`；返回解析结果） */
export async function resolveLlmWikiDepsRoot(deps: LlmWikiFsDeps): Promise<LlmWikiRootResolution> {
    const rawRoot = deps.rootPath !== undefined ? deps.rootPath : appState.rootPath
    return resolveLlmWikiRoot(rawRoot)
}

/* ============================================================================
 * 五、目录遍历
 * ========================================================================== */

/** 判断目录项是否普通文件（非符号链接/目录；忽略其它类型） */
function isRegularFileEntry(entry: Dirent): boolean {
    return entry.isFile() && !entry.isSymbolicLink()
}

/**
 * 遍历工作区内的指定顶层目录（如 `wiki` / `raw`），收集普通文件。
 *
 * - 缺失目录 / 顶层不是目录 → 空结果（由调用方决定是否报错）；
 * - 跳过隐藏目录/文件、符号链接、`.trash` / `.archive`（skipRecycleDirs 缺省 true）；
 * - 文件数与深度有上限，超出置 `truncated=true`；读取失败项跳过并告警。
 */
export async function collectLlmWikiFiles(
    root: string,
    options: LlmWikiWalkOptions
): Promise<LlmWikiWalkResult> {
    const top = path.join(root, options.topDirectoryName)
    let topStats: Awaited<ReturnType<typeof fs.lstat>>
    try {
        topStats = await fs.lstat(top)
    } catch {
        return { files: [], truncated: false }
    }
    if (topStats.isSymbolicLink() || !topStats.isDirectory()) {
        return { files: [], truncated: false }
    }
    const realTop = await safeLlmWikiRealpath(top)
    const realRoot = await safeLlmWikiRealpath(root)
    if (realTop === null || realRoot === null || !isLlmWikiPathWithin(realRoot, realTop)) {
        return { files: [], truncated: false }
    }
    const maxFiles = options.maxFiles ?? LLM_WIKI_WALK_MAX_FILES
    const maxDepth = options.maxDepth ?? LLM_WIKI_WALK_MAX_DEPTH
    const extensions = options.extensions
    const files: LlmWikiWalkFile[] = []
    let truncated = false
    const stack: Array<{ directory: string; depth: number }> = [{ directory: top, depth: 0 }]
    while (stack.length > 0) {
        if (files.length >= maxFiles) {
            truncated = true
            break
        }
        const current = stack.pop()!
        let entries: Dirent[]
        try {
            entries = await fs.readdir(current.directory, { withFileTypes: true })
        } catch (error) {
            logger.warn('[LLM Wiki 收尾] 读取目录失败（已跳过）：', current.directory, error)
            continue
        }
        // 目录名排序保证遍历顺序稳定（单测/日志可复现）
        entries.sort((left, right) => left.name.localeCompare(right.name))
        for (const entry of entries) {
            if (files.length >= maxFiles) {
                truncated = true
                break
            }
            if (isHiddenLlmWikiName(entry.name)) {
                // 隐藏目录/文件一律跳过（含 `.trash` / `.archive` 回收目录）
                continue
            }
            const entryPath = path.join(current.directory, entry.name)
            if (entry.isDirectory()) {
                if (current.depth + 1 <= maxDepth) {
                    stack.push({ directory: entryPath, depth: current.depth + 1 })
                } else {
                    truncated = true
                }
                continue
            }
            if (!isRegularFileEntry(entry)) {
                continue
            }
            if (extensions.length > 0 && !extensions.includes(toLowerFileExtension(entry.name))) {
                continue
            }
            let stats: Awaited<ReturnType<typeof fs.lstat>>
            try {
                stats = await fs.lstat(entryPath)
            } catch {
                continue
            }
            if (!stats.isFile() || stats.isSymbolicLink()) {
                continue
            }
            files.push({
                absolutePath: entryPath,
                relativePath: toPosixRelativePath(root, entryPath),
                name: entry.name,
                bytes: stats.size,
                mtimeMs: stats.mtimeMs
            })
        }
    }
    return { files, truncated }
}

/* ============================================================================
 * 六、原子写 / 独占移动 / 存在性
 * ========================================================================== */

/** 目标是否存在（任意类型；stat 失败按不存在处理） */
export async function pathExistsLlmWiki(target: string): Promise<boolean> {
    try {
        await fs.lstat(target)
        return true
    } catch {
        return false
    }
}

/**
 * 原子写文本文件（tmp + rename）。
 *
 * @throws 写入/替换失败时抛出原始异常（调用方转结构化结果）
 */
export async function atomicWriteLlmWikiText(filePath: string, content: string): Promise<void> {
    const tempPath = `${filePath}.tmp`
    try {
        await fs.writeFile(tempPath, content, 'utf-8')
        await fs.rename(tempPath, filePath)
    } catch (error) {
        try {
            await fs.unlink(tempPath)
        } catch {
            // 临时文件清理失败不影响主流程
        }
        throw error
    }
}

/**
 * 独占移动文件（**绝不覆盖**已存在目标）。
 *
 * rename 优先（同盘原子）；跨盘（EXDEV）回退「独占复制 + 删除源文件」，删除失败时清理
 * 复制体保持「要么都成功、要么不动」。目标父目录自动创建。
 */
export async function moveLlmWikiFileExclusive(
    source: string,
    target: string
): Promise<LlmWikiMoveResult> {
    try {
        await fs.mkdir(path.dirname(target), { recursive: true })
    } catch (error) {
        return {
            ok: false,
            code: 'failed',
            error: `创建目标目录失败：${describeLlmWikiError(error)}`
        }
    }
    if (await pathExistsLlmWiki(target)) {
        return { ok: false, code: 'exists', error: '目标已存在同名文件（不覆盖）' }
    }
    try {
        await fs.rename(source, target)
        return { ok: true }
    } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code
        if (code === 'EEXIST' || code === 'EPERM') {
            return { ok: false, code: 'exists', error: '目标已存在同名文件（不覆盖）' }
        }
        if (code !== 'EXDEV') {
            return { ok: false, code: 'failed', error: `移动失败：${describeLlmWikiError(error)}` }
        }
    }
    // 跨盘：独占复制 + 删除源文件
    try {
        await fs.copyFile(source, target, fsConstants.COPYFILE_EXCL)
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') {
            return { ok: false, code: 'exists', error: '目标已存在同名文件（不覆盖）' }
        }
        return {
            ok: false,
            code: 'failed',
            error: `跨盘移动复制失败：${describeLlmWikiError(error)}`
        }
    }
    try {
        await fs.unlink(source)
    } catch (error) {
        try {
            await fs.unlink(target)
        } catch {
            logger.warn('[LLM Wiki 收尾] 跨盘移动清理复制体失败：', target)
        }
        return {
            ok: false,
            code: 'failed',
            error: `跨盘移动删除源文件失败：${describeLlmWikiError(error)}`
        }
    }
    return { ok: true }
}

/* ============================================================================
 * 七、操作日志（userData/<segment>/<timestamp>.json）
 * ========================================================================== */

/** 生成日志文件名时间戳（`YYYYMMDD-HHmmss-SSS`；Windows 文件名安全） */
export function formatLlmWikiLogTimestamp(date: Date): string {
    const pad = (value: number, length = 2): string => String(value).padStart(length, '0')
    return (
        `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
        `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}` +
        `-${pad(date.getMilliseconds(), 3)}`
    )
}

/** 日志 id 只允许安全字符（防路径穿越；同时兼容显式指定日志） */
export const LLM_WIKI_LOG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** 解析日志文件绝对路径（越界/非法形态返回 null） */
export function resolveLlmWikiLogFilePath(logDir: string, logId: string): string | null {
    if (!LLM_WIKI_LOG_ID_PATTERN.test(logId)) {
        return null
    }
    const filePath = path.join(logDir, `${logId}.json`)
    return isLlmWikiPathWithin(logDir, filePath) ? filePath : null
}

/**
 * 创建操作日志（独占创建，避免覆盖同名日志）。
 *
 * @returns 成功返回句柄；目录不可用/写入失败返回 null（调用方按「日志不可用」降级）
 */
export async function createLlmWikiLog(
    logDir: string | null,
    base: Record<string, unknown>,
    now: Date
): Promise<LlmWikiLogHandle | null> {
    if (logDir === null) {
        return null
    }
    try {
        await fs.mkdir(logDir, { recursive: true })
    } catch (error) {
        logger.warn('[LLM Wiki 收尾] 创建日志目录失败：', logDir, error)
        return null
    }
    const timestamp = formatLlmWikiLogTimestamp(now)
    for (let index = 0; index < 100; index += 1) {
        const id = index === 0 ? timestamp : `${timestamp}-${index}`
        const filePath = path.join(logDir, `${id}.json`)
        try {
            await fs.writeFile(filePath, JSON.stringify({ ...base, id }, null, 2), {
                encoding: 'utf-8',
                flag: 'wx'
            })
            return { id, filePath }
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') {
                continue
            }
            logger.warn('[LLM Wiki 收尾] 写入操作日志失败：', filePath, error)
            return null
        }
    }
    logger.warn('[LLM Wiki 收尾] 操作日志同名过多，已放弃写入：', logDir)
    return null
}

/** 原子更新操作日志（tmp + rename；失败只告警，不影响主结果） */
export async function updateLlmWikiLog(
    handle: LlmWikiLogHandle,
    payload: Record<string, unknown>
): Promise<void> {
    try {
        await atomicWriteLlmWikiText(handle.filePath, JSON.stringify(payload, null, 2))
    } catch (error) {
        logger.warn('[LLM Wiki 收尾] 更新操作日志失败：', handle.filePath, error)
    }
}

/** 读取并解析操作日志（缺失/损坏/非法 id 返回 null） */
export async function readLlmWikiLogRaw(
    logDir: string,
    logId: string
): Promise<Record<string, unknown> | null> {
    const filePath = resolveLlmWikiLogFilePath(logDir, logId)
    if (filePath === null) {
        return null
    }
    let raw: string
    try {
        raw = await fs.readFile(filePath, 'utf-8')
    } catch {
        return null
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        return null
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null
    }
    return parsed as Record<string, unknown>
}

/** 列出日志 id（按文件名倒序 = 最新在前；日志目录不可用返回空数组） */
export async function listLlmWikiLogIds(logDir: string): Promise<string[]> {
    let names: string[]
    try {
        names = await fs.readdir(logDir)
    } catch {
        return []
    }
    return names
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .sort((left, right) => right.localeCompare(left))
}

/**
 * 查找最近一条满足条件的操作日志。
 *
 * @param logDir 日志目录
 * @param predicate 记录筛选（如 `record.kind === 'raw-management' && record.status === 'applied'`）
 * @returns `{ id, record }`；无匹配返回 null
 */
export async function findLatestLlmWikiLog(
    logDir: string | null,
    predicate: (record: Record<string, unknown>) => boolean
): Promise<{ id: string; record: Record<string, unknown> } | null> {
    if (logDir === null) {
        return null
    }
    const ids = await listLlmWikiLogIds(logDir)
    for (const id of ids) {
        const record = await readLlmWikiLogRaw(logDir, id)
        if (record !== null && typeof record.id === 'string' && predicate(record)) {
            return { id, record }
        }
    }
    return null
}

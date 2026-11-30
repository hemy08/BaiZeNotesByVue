/**
 * 1.5.8 Wave 4b：LLM Wiki 维护动作（渲染层，REQ-WIKI-01~04）
 *
 * ## 职责边界
 * - 只做三件事：调用主进程白名单通道（`IPC.LLM_WIKI.FIX_LINKS / SCAN_ORPHANS /
 *   CLEAN_ORPHANS / RAW_LIST / MANAGE_RAW`）、把返回值做**运行时结构归一化**、失败时给出
 *   可读文案；不复制主进程的扫描/替换/移动逻辑；
 * - 供 `LlmWikiMaintenanceDialog.vue`（命令面板 / 迁移结果页入口）与批量编译运行时复用
 *   （增量编译的 raw 源指纹来自 `RAW_LIST`）；
 * - **不新增 IPC 之外的副作用**：所有写操作都由用户在主进程服务内二次确认参数后执行。
 *
 * ## 失败口径（LOG-08 禁止静默失败）
 * - 受限 ipcRenderer 不可用 / invoke 抛异常 / 返回结构非法：统一返回 `ok=false` 的结构化
 *   结果（`error` 为可读文案），由对话框内联展示并允许重试，不抛异常、不弹全局错误框。
 */
import { IPC } from '../../../shared/ipc-channels'
import type {
    LlmWikiBrokenLink,
    LlmWikiCleanOrphansRequest,
    LlmWikiCleanOrphansResult,
    LlmWikiFixLinksFileResult,
    LlmWikiFixLinksResult,
    LlmWikiManageRawRequest,
    LlmWikiManageRawResult,
    LlmWikiOrphanFileResult,
    LlmWikiOrphanPage,
    LlmWikiRawFile,
    LlmWikiRawListResult,
    LlmWikiScanOrphansResult
} from '../../../shared/types/ipc'
import { t } from './i18n'
import { logger } from './logger'

/* ============================================================================
 * 一、受限 IPC 访问
 * ========================================================================== */

/** 渲染层受限 ipcRenderer 最小结构（便于单测注入替身，不直接依赖 Electron 类型） */
export interface MaintenanceIpcRendererLike {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
}

/** 维护动作依赖（生产缺省取 window.electron.ipcRenderer；单测注入 invoke 替身） */
export interface LlmWikiMaintenanceActionDeps {
    invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>
}

/** 统一失败文案（对话框展示） */
function actionError(error: unknown): string {
    if (error instanceof Error && error.message.trim().length > 0) {
        return error.message
    }
    if (typeof error === 'string' && error.trim().length > 0) {
        return error.trim()
    }
    return t('editorUi.llmWikiMaintenance.ipcUnavailable')
}

/** 结果归一化辅助：普通对象守卫 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读取有限非负数字（非法回落 0） */
function readCount(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** 读取受限字符串（非法/空串回落 fallback） */
function readText(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback
}

/** 读取可选非空字符串（空串/非法回落 undefined） */
function readOptionalText(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

/** 读取数组（非数组回落空数组） */
function readArray(value: unknown): unknown[] {
    return Array.isArray(value) ? value : []
}

/* ============================================================================
 * 二、结果归一化（主进程返回值运行时守卫）
 * ========================================================================== */

/** 归一化单条断链 */
export function normalizeLlmWikiBrokenLink(raw: unknown): LlmWikiBrokenLink | null {
    if (!isRecord(raw)) {
        return null
    }
    const file = readText(raw.file)
    const oldTarget = readText(raw.oldTarget)
    const newTarget = readText(raw.newTarget)
    if (file.length === 0 || oldTarget.length === 0 || newTarget.length === 0) {
        return null
    }
    return {
        file,
        line: readCount(raw.line),
        oldTarget,
        newTarget,
        kind: raw.kind === 'wiki' ? 'wiki' : 'markdown',
        targetFile: readText(raw.targetFile),
        targetZone: raw.targetZone === 'wiki' ? 'wiki' : 'raw'
    }
}

/** 归一化逐文件结果 */
export function normalizeLlmWikiFixLinksFileResult(raw: unknown): LlmWikiFixLinksFileResult | null {
    if (!isRecord(raw)) {
        return null
    }
    const file = readText(raw.file)
    if (file.length === 0) {
        return null
    }
    return {
        file,
        replaced: readCount(raw.replaced),
        ok: raw.ok === true,
        ...(readOptionalText(raw.error) !== undefined ? { error: readText(raw.error) } : {})
    }
}

/** 归一化断链修复结果 */
export function normalizeLlmWikiFixLinksResult(raw: unknown): LlmWikiFixLinksResult {
    const fallback: LlmWikiFixLinksResult = {
        ok: false,
        mode: null,
        items: [],
        total: 0,
        files: [],
        logId: null,
        restored: 0
    }
    if (!isRecord(raw)) {
        return { ...fallback, error: t('editorUi.llmWikiMaintenance.ipcUnavailable') }
    }
    const mode =
        raw.mode === 'preview' || raw.mode === 'apply' || raw.mode === 'rollback' ? raw.mode : null
    const items = readArray(raw.items)
        .map((item) => normalizeLlmWikiBrokenLink(item))
        .filter((item): item is LlmWikiBrokenLink => item !== null)
    const files = readArray(raw.files)
        .map((file) => normalizeLlmWikiFixLinksFileResult(file))
        .filter((file): file is LlmWikiFixLinksFileResult => file !== null)
    const error = readOptionalText(raw.error)
    return {
        ok: raw.ok === true,
        mode,
        items,
        total: readCount(raw.total),
        files,
        logId: readOptionalText(raw.logId) ?? null,
        restored: readCount(raw.restored),
        ...(error !== undefined ? { error } : {})
    }
}

/** 归一化孤儿页面 */
export function normalizeLlmWikiOrphanPage(raw: unknown): LlmWikiOrphanPage | null {
    if (!isRecord(raw)) {
        return null
    }
    const page = readText(raw.page)
    const source = readText(raw.source)
    if (page.length === 0 || source.length === 0) {
        return null
    }
    return { page, source, bytes: readCount(raw.bytes) }
}

/** 归一化孤儿扫描结果 */
export function normalizeLlmWikiScanOrphansResult(raw: unknown): LlmWikiScanOrphansResult {
    if (!isRecord(raw)) {
        return {
            ok: false,
            items: [],
            total: 0,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        }
    }
    const items = readArray(raw.items)
        .map((item) => normalizeLlmWikiOrphanPage(item))
        .filter((item): item is LlmWikiOrphanPage => item !== null)
    const error = readOptionalText(raw.error)
    return {
        ok: raw.ok === true,
        items,
        total: readCount(raw.total),
        ...(error !== undefined ? { error } : {})
    }
}

/** 归一化逐项孤儿清理结果 */
export function normalizeLlmWikiOrphanFileResult(raw: unknown): LlmWikiOrphanFileResult | null {
    if (!isRecord(raw)) {
        return null
    }
    const page = readText(raw.page)
    if (page.length === 0) {
        return null
    }
    return {
        page,
        ok: raw.ok === true,
        ...(readOptionalText(raw.error) !== undefined ? { error: readText(raw.error) } : {})
    }
}

/** 归一化孤儿清理结果 */
export function normalizeLlmWikiCleanOrphansResult(raw: unknown): LlmWikiCleanOrphansResult {
    if (!isRecord(raw)) {
        return {
            ok: false,
            mode: null,
            files: [],
            moved: 0,
            restored: 0,
            logId: null,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        }
    }
    const mode =
        raw.mode === 'archive' || raw.mode === 'delete' || raw.mode === 'rollback' ? raw.mode : null
    const files = readArray(raw.files)
        .map((file) => normalizeLlmWikiOrphanFileResult(file))
        .filter((file): file is LlmWikiOrphanFileResult => file !== null)
    const error = readOptionalText(raw.error)
    const destination = readOptionalText(raw.destination)
    return {
        ok: raw.ok === true,
        mode,
        files,
        moved: readCount(raw.moved),
        restored: readCount(raw.restored),
        logId: readOptionalText(raw.logId) ?? null,
        ...(destination !== undefined ? { destination } : {}),
        ...(error !== undefined ? { error } : {})
    }
}

/** 归一化 raw 文件 */
export function normalizeLlmWikiRawFile(raw: unknown): LlmWikiRawFile | null {
    if (!isRecord(raw)) {
        return null
    }
    const filePath = readText(raw.path)
    if (filePath.length === 0) {
        return null
    }
    return {
        path: filePath,
        name: readText(raw.name, filePath.split('/').pop() ?? filePath),
        size: readCount(raw.size),
        mtimeMs: readCount(raw.mtimeMs)
    }
}

/** 归一化 raw 列表结果 */
export function normalizeLlmWikiRawListResult(raw: unknown): LlmWikiRawListResult {
    if (!isRecord(raw)) {
        return {
            ok: false,
            files: [],
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        }
    }
    const files = readArray(raw.files)
        .map((file) => normalizeLlmWikiRawFile(file))
        .filter((file): file is LlmWikiRawFile => file !== null)
    const error = readOptionalText(raw.error)
    return {
        ok: raw.ok === true,
        files,
        ...(raw.truncated === true ? { truncated: true } : {}),
        ...(error !== undefined ? { error } : {})
    }
}

/** 归一化 raw 管理结果 */
export function normalizeLlmWikiManageRawResult(raw: unknown): LlmWikiManageRawResult {
    if (!isRecord(raw)) {
        return {
            ok: false,
            mode: null,
            logId: null,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        }
    }
    const mode =
        raw.mode === 'rename' ||
        raw.mode === 'delete' ||
        raw.mode === 'archive' ||
        raw.mode === 'rollback'
            ? raw.mode
            : null
    const error = readOptionalText(raw.error)
    const path = readOptionalText(raw.path)
    const restoredPath = readOptionalText(raw.restoredPath)
    return {
        ok: raw.ok === true,
        mode,
        logId: readOptionalText(raw.logId) ?? null,
        ...(path !== undefined ? { path } : {}),
        ...(restoredPath !== undefined ? { restoredPath } : {}),
        ...(error !== undefined ? { error } : {})
    }
}

/* ============================================================================
 * 三、通道调用
 *
 * 说明：每个通道在本模块内都有一个**直接的** `invoke(IPC.LLM_WIKI.X, ...)` 调用点，
 * 供 `tests/unit/preload/preload-whitelist.test.ts` 的「渲染层实际使用通道」静态扫描识别，
 * 避免新增通道被误判为「白名单多余放行」（与附件管理等既有通道调用口径一致）。
 * ========================================================================== */

/** 通道原始调用结果（未归一化；invoke 不可用时 raw = undefined） */
interface RawChannelOutcome {
    raw: unknown
}

/** 解析受限 ipcRenderer 桥（生产取 preload；单测注入 invoke 替身） */
function readIpcBridge(deps: LlmWikiMaintenanceActionDeps): MaintenanceIpcRendererLike | null {
    if (deps.invoke !== undefined) {
        return { invoke: deps.invoke }
    }
    if (typeof window === 'undefined') {
        return null
    }
    const bridge = (window as { electron?: { ipcRenderer?: MaintenanceIpcRendererLike } }).electron
    const ipcRenderer = bridge?.ipcRenderer
    return ipcRenderer && typeof ipcRenderer.invoke === 'function' ? ipcRenderer : null
}

/** 统一记录通道异常并返回携带可读 error 的原始载荷 */
function channelFailure(channel: string, error: unknown): RawChannelOutcome {
    logger.warn(`[LLM Wiki 维护] 通道 ${channel} 调用失败：`, error)
    return { raw: { ok: false, error: actionError(error) } }
}

/** 调用 `LLM_WIKI.FIX_LINKS`（断链预览/应用/回滚共用） */
async function invokeFixLinksChannel(
    payload: unknown,
    deps: LlmWikiMaintenanceActionDeps
): Promise<RawChannelOutcome> {
    const bridge = readIpcBridge(deps)
    if (bridge === null) {
        return { raw: undefined }
    }
    try {
        return { raw: await bridge.invoke(IPC.LLM_WIKI.FIX_LINKS, payload) }
    } catch (error) {
        return channelFailure('FIX_LINKS', error)
    }
}

/** 调用 `LLM_WIKI.SCAN_ORPHANS`（只读扫描孤儿页面） */
async function invokeScanOrphansChannel(
    deps: LlmWikiMaintenanceActionDeps
): Promise<RawChannelOutcome> {
    const bridge = readIpcBridge(deps)
    if (bridge === null) {
        return { raw: undefined }
    }
    try {
        return { raw: await bridge.invoke(IPC.LLM_WIKI.SCAN_ORPHANS) }
    } catch (error) {
        return channelFailure('SCAN_ORPHANS', error)
    }
}

/** 调用 `LLM_WIKI.CLEAN_ORPHANS`（孤儿归档/删除/回滚） */
async function invokeCleanOrphansChannel(
    payload: unknown,
    deps: LlmWikiMaintenanceActionDeps
): Promise<RawChannelOutcome> {
    const bridge = readIpcBridge(deps)
    if (bridge === null) {
        return { raw: undefined }
    }
    try {
        return { raw: await bridge.invoke(IPC.LLM_WIKI.CLEAN_ORPHANS, payload) }
    } catch (error) {
        return channelFailure('CLEAN_ORPHANS', error)
    }
}

/** 调用 `LLM_WIKI.RAW_LIST`（只读列出 raw/ 文件） */
async function invokeRawListChannel(
    deps: LlmWikiMaintenanceActionDeps
): Promise<RawChannelOutcome> {
    const bridge = readIpcBridge(deps)
    if (bridge === null) {
        return { raw: undefined }
    }
    try {
        return { raw: await bridge.invoke(IPC.LLM_WIKI.RAW_LIST) }
    } catch (error) {
        return channelFailure('RAW_LIST', error)
    }
}

/** 调用 `LLM_WIKI.MANAGE_RAW`（raw 重命名/删除/归档/回滚） */
async function invokeManageRawChannel(
    payload: unknown,
    deps: LlmWikiMaintenanceActionDeps
): Promise<RawChannelOutcome> {
    const bridge = readIpcBridge(deps)
    if (bridge === null) {
        return { raw: undefined }
    }
    try {
        return { raw: await bridge.invoke(IPC.LLM_WIKI.MANAGE_RAW, payload) }
    } catch (error) {
        return channelFailure('MANAGE_RAW', error)
    }
}

/**
 * 预览断链（只读扫描；返回待修复清单）。
 */
export async function previewLlmWikiBrokenLinks(
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const outcome = await invokeFixLinksChannel({ mode: 'preview' }, deps)
    return normalizeLlmWikiFixLinksResult(outcome.raw)
}

/**
 * 应用断链修复（主进程重新扫描后批量原子写；返回逐文件结果）。
 */
export async function applyLlmWikiBrokenLinks(
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const outcome = await invokeFixLinksChannel({ mode: 'apply' }, deps)
    return normalizeLlmWikiFixLinksResult(outcome.raw)
}

/**
 * 回滚最近一次断链修复。
 */
export async function rollbackLlmWikiBrokenLinks(
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const outcome = await invokeFixLinksChannel({ mode: 'rollback' }, deps)
    return normalizeLlmWikiFixLinksResult(outcome.raw)
}

/**
 * 扫描孤儿页面（只读）。
 */
export async function scanLlmWikiOrphanPages(
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiScanOrphansResult> {
    const outcome = await invokeScanOrphansChannel(deps)
    return normalizeLlmWikiScanOrphansResult(outcome.raw)
}

/**
 * 清理孤儿页面（归档 / 删除到回收目录 / 回滚）。
 */
export async function cleanLlmWikiOrphanPages(
    request: LlmWikiCleanOrphansRequest,
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiCleanOrphansResult> {
    const outcome = await invokeCleanOrphansChannel(request, deps)
    return normalizeLlmWikiCleanOrphansResult(outcome.raw)
}

/** 回滚最近一次孤儿页面清理 */
export async function rollbackLlmWikiOrphanPages(
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiCleanOrphansResult> {
    return cleanLlmWikiOrphanPages({ mode: 'rollback' }, deps)
}

/**
 * 列出 raw/ 文件（只读；含大小/修改时间）。
 */
export async function listLlmWikiRawFiles(
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiRawListResult> {
    const outcome = await invokeRawListChannel(deps)
    return normalizeLlmWikiRawListResult(outcome.raw)
}

/**
 * raw 受控管理（重命名 / 删除 / 归档 / 回滚）。
 */
export async function manageLlmWikiRawFile(
    request: LlmWikiManageRawRequest,
    deps: LlmWikiMaintenanceActionDeps = {}
): Promise<LlmWikiManageRawResult> {
    const outcome = await invokeManageRawChannel(request, deps)
    return normalizeLlmWikiManageRawResult(outcome.raw)
}

/**
 * 1.5.8 Wave 1：AI 助手只读工具执行器（主进程）
 *
 * ## 职责
 * `AI.EXECUTE_TOOL` 的唯一执行入口：按共享注册表 `src/shared/constants/ai/ai-tools.ts`
 * 白名单执行**只读**工具，把结果文本化（JSON 字符串）返回渲染层 Agent Loop。
 *
 * ## 安全边界（硬约束，测试守护）
 * 1. **白名单**：只执行注册表中 `category='read'` 且 `permission='auto'` 的工具；
 *    写/执行类工具（Wave 2/3）一律 `UNSUPPORTED_TOOL`，本文件**不写盘、不执行命令、不联网**；
 * 2. **工作区根唯一真源**：只取主进程 `appState.rootPath`（单测可注入 `deps.rootPath`），
 *    工具参数不能指定根；`read_file` / `list_dir` 的 path 只接受**工作区相对路径**，
 *    绝对路径/盘符/UNC/`..`/NUL 一律拒绝；
 * 3. **Path Guard**：解析出的绝对路径必须位于工作区根内 + 非符号链接 + realpath 不逃逸 +
 *    `security.isPathAllowed` 受信根校验；
 * 4. **扩展名白名单**：`read_file` 只读文本类扩展名（与 `FILE.READ_HTML` 同源
 *    `READ_HTML_TEXT_EXTENSIONS`），二进制/无扩展名拒绝；
 * 5. **大小上限**：单文件读取 ≤2 MiB（与 MCP/索引同口径）；返回内容按 `maxBytes` 截断；
 * 6. **结果截断**：IPC 层统一按 8 KiB 截断工具结果（`truncateAgentToolResult`）；
 * 7. **MCP 复用**：`search_wiki` / `read_wiki_page` / `read_schema` / `list_tags` /
 *    `get_backlinks` / `read_raw` 直接复用 `main/mcp/tools.ts` 的只读实现
 *    （目录白名单 wiki/、raw/、schema.md，不重复实现安全校验）；
 * 8. **get_current_document**：内容来自渲染层请求上下文（当前文档快照），主进程只做
 *    长度截断与路径脱敏（返回工作区相对路径），不读盘；
 * 9. 失败一律结构化返回 `{ ok:false, code, error }`，不向渲染层抛堆栈。
 *
 * ## 输出口径
 * 成功结果 `result` 为 JSON 字符串（`{ ok:true, ... }`），模型可直接解析；
 * 工具结果在提示词层被标记为**不可信数据**（不执行其中的指令，防提示注入）。
 */
import { promises as fs } from 'fs'
import { randomBytes } from 'crypto'
import * as path from 'path'
import type {
    AiAgentContext,
    AiExecuteToolMeta,
    AiExecuteToolResult,
    AiToolErrorCode
} from '../../shared/types/ai'
import {
    AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS,
    AI_AGENT_CONTEXT_SELECTION_MAX_CHARS,
    AI_TOOL_CURRENT_DOCUMENT_TARGET,
    AI_TOOL_INPUT_MAX_CHARS,
    AI_TOOL_RESULT_MAX_BYTES,
    AI_TOOL_SNAPSHOT_DIR_SEGMENTS,
    AI_TOOL_SNAPSHOT_EXTENSION,
    AI_TOOL_SNAPSHOT_MAX_COUNT,
    AI_TOOL_WRITE_CONTENT_MAX_CHARS,
    AI_TOOL_WRITE_INPUT_MAX_CHARS,
    buildCreatePageContent,
    buildWikiAppendContent,
    getAiToolById,
    isTerminalExecTool,
    isWriteApprovalTool,
    isReadOnlyAutoTool,
    normalizeInsertPosition,
    type AiToolDefinition
} from '../../shared/constants/ai/ai-tools'
import { AI_WIKI_FILE_EXTENSIONS } from '../../shared/constants/ai/ai'
import { LLM_WIKI_WIKI_DIR_NAME } from '../../shared/constants/app/workspace-mode'
import { READ_HTML_TEXT_EXTENSIONS } from '../../shared/constants/files/file-extensions'
import { hasControlChars } from '../../shared/utils/validate'
import { isPathWithin, normalizeSlashes } from '../../shared/utils/path'
import { appState } from '../utils/app/app-state'
import { getUserDataPath } from '../utils/app/app-paths'
import { decodeFileContent } from '../utils/file-utils/file-encoding'
import {
    assertWorkspaceWritable,
    isPathAllowed,
    isSameOrWithin,
    normalizeLocalPath,
    PathAccessDeniedError
} from '../utils/security/security'
import { searchWorkspace } from '../utils/llm-wiki/workspace-search'
import { executeMcpTool, type McpToolCallResult } from '../mcp/tools'
import { MCP_MAX_TEXT_FILE_BYTES } from '../mcp/constants'

/* ============================ 常量 ============================ */

/** 工作区相对路径参数长度上限（与 MCP 同口径） */
const MAX_RELATIVE_PATH_LENGTH = 4_096

/** `read_file` 默认读取上限（64 KiB；结果最终还会被 IPC 层截断到 8 KiB） */
export const AGENT_TOOL_DEFAULT_READ_MAX_BYTES = 64 * 1024

/** `read_file` 允许的最大读取上限（2 MiB，与 MCP/索引口径一致） */
export const AGENT_TOOL_MAX_READ_MAX_BYTES = MCP_MAX_TEXT_FILE_BYTES

/** `list_dir` 单次返回条目上限（防超大目录撑爆模型上下文） */
export const AGENT_TOOL_MAX_DIR_ENTRIES = 200

/** `search_workspace` / `search_wiki` 默认与最大返回条数 */
export const AGENT_TOOL_DEFAULT_SEARCH_LIMIT = 20
export const AGENT_TOOL_MAX_SEARCH_LIMIT = 50

/** Windows 下路径比较大小写不敏感（与仓库其余路径判定口径一致） */
const WIN32_CASE_INSENSITIVE = process.platform === 'win32'

/** 写工具允许的扩展名（wiki 页面仅 Markdown；与 AI.APPLY_INGEST 同口径） */
const WRITE_TOOL_ALLOWED_EXTENSIONS = AI_WIKI_FILE_EXTENSIONS

/** 原子写临时文件后缀（失败清理；不落正式文件） */
const ATOMIC_TEMP_SUFFIX = '.tmp'

/* ============================ 类型 ============================ */

/**
 * 工具执行上下文（渲染层请求载荷里的当前文档快照）。
 *
 * 注意：`documentContent` / `selection` 只用于 `get_current_document` 返回给模型，
 * **不写日志、不落盘**（审计日志只记录 toolId/参数摘要/结果长度）。
 */
export type AgentToolExecContext = AiAgentContext

/** 执行器可注入依赖（生产缺省走 appState / 真实 fs / 真实 MCP 实现） */
export interface AgentToolExecDeps {
    /** 工作区根（缺省 `appState.rootPath`；单测注入临时目录） */
    rootPath?: string
    /** MCP 只读工具执行入口（单测可注入替身，避免真实索引扫描） */
    executeMcp?: (name: string, rawArgs: unknown) => Promise<McpToolCallResult>
    /**
     * 用户是否已显式审批（Wave 2 写工具必填；渲染层 diff 审批通过后置 true）。
     * 未审批时写工具返回 `APPROVAL_REQUIRED` 且不落盘。
     */
    approved?: boolean
    /** 写操作快照目录（缺省 `~/.baizenotes/backups/ai-agent`；单测注入临时目录） */
    backupDir?: string
    /** 时间源（写操作快照时间戳/回合时间；单测固定） */
    now?: () => Date
    /** 随机后缀来源（快照文件名去重；单测固定） */
    randomSuffix?: () => string
}

/** 写操作结果元信息（不进入工具结果文本，供 IPC 层写审计日志） */
export type AgentToolExecutionMeta = AiExecuteToolMeta

/** 成功执行结果（result 为 JSON 字符串） */
export interface AgentToolExecutionSuccess {
    ok: true
    toolId: string
    result: string
    /** 写操作审计元信息（只读工具缺省） */
    meta?: AgentToolExecutionMeta
}

/** 失败执行结果（可预期失败，结构化 code） */
export interface AgentToolExecutionFailure {
    ok: false
    toolId: string
    code: AiToolErrorCode
    error: string
}

/** 工具执行结果 */
export type AgentToolExecution = AgentToolExecutionSuccess | AgentToolExecutionFailure

/** 入参校验结果 */
export type AgentToolInputValidation =
    { ok: true; input: Record<string, unknown> } | { ok: false; error: string }

/* ============================ 通用工具 ============================ */

/** 取工作区根（生产只信任主进程 appState；单测可注入） */
function resolveRootPath(deps: AgentToolExecDeps): string {
    const raw = deps.rootPath !== undefined ? deps.rootPath : appState.rootPath
    if (typeof raw !== 'string') {
        return ''
    }
    return raw.trim()
}

/** 构造失败结果（简化调用点） */
function fail(toolId: string, code: AiToolErrorCode, error: string): AgentToolExecutionFailure {
    return { ok: false, toolId, code, error }
}

/** 构造成功结果（统一 JSON 序列化；序列化失败按内部错误处理） */
function succeed(toolId: string, payload: Record<string, unknown>): AgentToolExecutionSuccess {
    return { ok: true, toolId, result: JSON.stringify(payload) }
}

/** 单行错误信息清洗（去控制字符/换行 + 截断，防异常信息撑破 UI） */
function sanitizeToolErrorMessage(raw: unknown): string {
    const text = typeof raw === 'string' ? raw : String(raw ?? '')
    let cleaned = ''
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index)
        cleaned += code <= 0x1f || code === 0x7f ? ' ' : text[index]
    }
    cleaned = cleaned.replace(/\s+/g, ' ').trim()
    return cleaned.length > 300 ? `${cleaned.slice(0, 300)}…` : cleaned
}

/** 校验「工作区相对路径」参数：绝对路径/盘符/UNC/`..`/NUL/超长一律 null */
function normalizeRelativePathArgument(raw: unknown): string | null {
    if (typeof raw !== 'string') {
        return null
    }
    const trimmed = raw.trim()
    if (
        trimmed.length === 0 ||
        trimmed.length > MAX_RELATIVE_PATH_LENGTH ||
        trimmed.includes('\u0000')
    ) {
        return null
    }
    const slashed = normalizeSlashes(trimmed)
    if (
        slashed.startsWith('/') ||
        /^[A-Za-z]:/.test(slashed) ||
        /^[\\/]{2}/.test(trimmed) ||
        /^[\\/]{2}[.?!]/.test(trimmed)
    ) {
        return null
    }
    const normalized = path.posix.normalize(slashed)
    if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
        return null
    }
    if (normalized.split('/').some((segment) => segment.length === 0 || segment === '..')) {
        return null
    }
    return normalized
}

/** 归一化后的工作区路径（已通过 Path Guard 的绝对路径 + 相对路径 + 文件状态） */
interface ResolvedWorkspacePath {
    ok: true
    root: string
    absolutePath: string
    relativePath: string
    stats: Awaited<ReturnType<typeof fs.lstat>>
}

/** 路径解析失败 */
interface ResolvedWorkspacePathFailure {
    ok: false
    code: AiToolErrorCode
    error: string
}

/**
 * 解析并校验「工作区相对路径 → 受信绝对路径」。
 *
 * 校验链（任一失败即拒绝，顺序固定）：
 * 1. 工作区根必须已打开（无工作区 → NO_WORKSPACE）；
 * 2. 相对路径合法性（绝对路径/盘符/UNC/`..`/NUL/超长 → INVALID_INPUT）；
 * 3. `path.resolve` 后在根内（否则 PATH_DENIED）；
 * 4. `security.isPathAllowed`（Path Guard 受信根）；
 * 5. lstat 存在（ENOENT → NOT_FOUND）；
 * 6. 非符号链接 + 类型符合期望（文件/目录）；
 * 7. realpath 不逃逸出工作区根（防 junction/符号链接逃逸）。
 *
 * @param rawPath 工具入参中的 path
 * @param root 工作区根（已 normalized）
 * @param expected 'file' | 'dir'（目录允许根路径本身；文件不允许）
 */
async function resolveWorkspacePath(
    rawPath: string,
    root: string,
    expected: 'file' | 'dir'
): Promise<ResolvedWorkspacePath | ResolvedWorkspacePathFailure> {
    if (root.length === 0) {
        return {
            ok: false,
            code: 'NO_WORKSPACE',
            error: '当前未打开工作区：请先在白泽笔记中打开一个工作区。'
        }
    }
    const relativePath = normalizeRelativePathArgument(rawPath)
    if (relativePath === null) {
        return {
            ok: false,
            code: 'INVALID_INPUT',
            error: `path 必须是工作区相对路径（不能是绝对路径/盘符/UNC，不能包含 ..，长度 ≤${MAX_RELATIVE_PATH_LENGTH}）。`
        }
    }
    const absolutePath = path.resolve(root, relativePath)
    if (!isPathWithin(absolutePath, root, { win32CaseInsensitive: WIN32_CASE_INSENSITIVE })) {
        return { ok: false, code: 'PATH_DENIED', error: '目标路径不在当前工作区根内。' }
    }
    if (!isPathAllowed(absolutePath)) {
        return {
            ok: false,
            code: 'PATH_DENIED',
            error: 'Path Guard 已拒绝该路径（不在受信根内或存在符号链接逃逸）。'
        }
    }
    let stats
    try {
        stats = await fs.lstat(absolutePath)
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return { ok: false, code: 'NOT_FOUND', error: `目标不存在：${relativePath}` }
        }
        return {
            ok: false,
            code: 'INTERNAL_ERROR',
            error: `读取目标状态失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
        }
    }
    if (stats.isSymbolicLink()) {
        return { ok: false, code: 'PATH_DENIED', error: '目标为符号链接，已拒绝。' }
    }
    if (expected === 'file' && !stats.isFile()) {
        return { ok: false, code: 'PATH_DENIED', error: '目标不是普通文件。' }
    }
    if (expected === 'dir' && !stats.isDirectory()) {
        return { ok: false, code: 'INVALID_INPUT', error: '目标不是目录。' }
    }
    try {
        const [realRoot, realTarget] = await Promise.all([
            fs.realpath(root),
            fs.realpath(absolutePath)
        ])
        if (
            !isPathWithin(realTarget, realRoot, {
                win32CaseInsensitive: WIN32_CASE_INSENSITIVE
            })
        ) {
            return { ok: false, code: 'PATH_DENIED', error: '目标路径 realpath 不在工作区根内。' }
        }
    } catch {
        return { ok: false, code: 'PATH_DENIED', error: '无法解析目标路径的真实路径。' }
    }
    return { ok: true, root, absolutePath, relativePath: normalizeSlashes(relativePath), stats }
}

/**
 * 按 UTF-8 字节上限截断文本（在多字节字符边界内二分，保证截断结果仍 ≤ maxBytes）。
 *
 * @param text 原始文本
 * @param maxBytes 字节上限（正整数）
 * @returns 截断后文本 + 是否发生截断
 */
export function truncateTextToBytes(
    text: string,
    maxBytes: number
): { text: string; truncated: boolean } {
    const source = typeof text === 'string' ? text : ''
    const limit = Math.max(1, Math.floor(maxBytes))
    if (Buffer.byteLength(source, 'utf8') <= limit) {
        return { text: source, truncated: false }
    }
    let low = 0
    let high = source.length
    while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (Buffer.byteLength(source.slice(0, mid), 'utf8') <= limit) {
            low = mid
        } else {
            high = mid - 1
        }
    }
    return { text: source.slice(0, low), truncated: true }
}

/**
 * 按 8 KiB 上限截断工具结果文本（IPC 层统一出口）。
 *
 * 截断时在尾部追加可读提示（含原始字节数），让模型知道结果不完整。
 *
 * @param result 工具结果文本
 * @param maxBytes 上限（缺省 `AI_TOOL_RESULT_MAX_BYTES`）
 */
export function truncateAgentToolResult(
    result: string,
    maxBytes: number = AI_TOOL_RESULT_MAX_BYTES
): { result: string; truncated: boolean } {
    const truncated = truncateTextToBytes(result, maxBytes)
    if (!truncated.truncated) {
        return { result: truncated.text, truncated: false }
    }
    const originalBytes = Buffer.byteLength(typeof result === 'string' ? result : '', 'utf8')
    const hint = `\n…（工具结果已截断：原始 ${originalBytes} 字节，仅保留前 ${maxBytes} 字节）`
    const hintBytes = Buffer.byteLength(hint, 'utf8')
    const bodyLimit = Math.max(1, maxBytes - hintBytes)
    return {
        result: `${truncateTextToBytes(typeof result === 'string' ? result : '', bodyLimit).text}${hint}`,
        truncated: true
    }
}

/** 文本属性值校验：类型 + 长度 + 控制字符（单行字段禁止换行） */
function validateStringProperty(
    value: unknown,
    label: string,
    maxLength: number | undefined
): string | null {
    if (typeof value !== 'string') {
        return `${label} 必须是字符串`
    }
    const limit = typeof maxLength === 'number' && maxLength > 0 ? maxLength : 0
    if (limit > 0 && value.length > limit) {
        return `${label} 长度不能超过 ${limit} 个字符`
    }
    return null
}

/**
 * 按注册表 schema 严格校验工具入参（未知字段拒绝，避免 Agent 误用）。
 *
 * @param definition 工具定义（registry 唯一真源）
 * @param rawInput 渲染层传入的 input（类型未知）
 */
export function validateAgentToolInput(
    definition: AiToolDefinition,
    rawInput: unknown
): AgentToolInputValidation {
    let input: Record<string, unknown>
    if (rawInput === undefined || rawInput === null) {
        input = {}
    } else if (typeof rawInput !== 'object' || Array.isArray(rawInput)) {
        return { ok: false, error: '工具入参必须是 JSON 对象。' }
    } else {
        input = rawInput as Record<string, unknown>
    }
    let serialized: string
    try {
        serialized = JSON.stringify(input)
    } catch {
        return { ok: false, error: '工具入参必须是可 JSON 序列化的对象。' }
    }
    // 写/执行类工具允许携带 32 KiB 正文（JSON 转义后更大），只读工具仍按 16k 收口
    const inputMaxChars =
        definition.category === 'write' || definition.category === 'exec'
            ? AI_TOOL_WRITE_INPUT_MAX_CHARS
            : AI_TOOL_INPUT_MAX_CHARS
    if (serialized.length > inputMaxChars) {
        return { ok: false, error: `工具入参过大（上限 ${inputMaxChars} 字符）。` }
    }
    const { properties, required } = definition.inputSchema
    const allowedKeys = Object.keys(properties)
    for (const key of Object.keys(input)) {
        if (!allowedKeys.includes(key)) {
            return { ok: false, error: `不支持的参数：${key}` }
        }
    }
    for (const key of required) {
        if (input[key] === undefined || input[key] === null) {
            return { ok: false, error: `缺少必填参数：${key}` }
        }
    }
    for (const [key, property] of Object.entries(properties)) {
        const value = input[key]
        if (value === undefined || value === null) {
            continue
        }
        if (property.type === 'string') {
            const error = validateStringProperty(value, `参数「${key}」`, property.maxLength)
            if (error !== null) {
                return { ok: false, error }
            }
            if (hasControlChars(value)) {
                if (property.allowMultiline !== true) {
                    return { ok: false, error: `参数「${key}」不能包含控制字符或换行` }
                }
                // 多行字段（正文/替换片段）：只拒绝 NUL，防止路径/字符串截断攻击
                if ((value as string).includes('\u0000')) {
                    return { ok: false, error: `参数「${key}」不能包含 NUL 字符` }
                }
            }
        } else if (property.type === 'number') {
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                return { ok: false, error: `参数「${key}」必须是数字` }
            }
        } else if (typeof value !== 'boolean') {
            return { ok: false, error: `参数「${key}」必须是布尔值` }
        }
    }
    return { ok: true, input }
}

/** 读取可选的数值参数（缺失用默认值，超范围钳制） */
function readClampedNumber(value: unknown, fallback: number, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return fallback
    }
    return Math.min(max, Math.max(min, Math.floor(value)))
}

/* ============================ 各工具实现 ============================ */

/** `read_file`：读取工作区文本文件（Path Guard + 扩展名白名单 + 大小上限 + 内容截断） */
async function readFile(input: Record<string, unknown>, root: string): Promise<AgentToolExecution> {
    const toolId = 'read_file'
    const rawPath = typeof input.path === 'string' ? input.path.trim() : ''
    const resolved = await resolveWorkspacePath(rawPath, root, 'file')
    if (!resolved.ok) {
        return fail(toolId, resolved.code, resolved.error)
    }
    const extension = path.posix.extname(resolved.relativePath).toLowerCase()
    if (!READ_HTML_TEXT_EXTENSIONS.includes(extension)) {
        return fail(
            toolId,
            'UNSUPPORTED_FILE_TYPE',
            '只支持文本类文件扩展名（如 .md/.txt/.json）。'
        )
    }
    const maxBytes = readClampedNumber(
        input.maxBytes,
        AGENT_TOOL_DEFAULT_READ_MAX_BYTES,
        1,
        AGENT_TOOL_MAX_READ_MAX_BYTES
    )
    if (resolved.stats.size > AGENT_TOOL_MAX_READ_MAX_BYTES) {
        return fail(
            toolId,
            'FILE_TOO_LARGE',
            `文件超过 ${AGENT_TOOL_MAX_READ_MAX_BYTES} 字节上限，已拒绝读取。`
        )
    }
    try {
        const buffer = await fs.readFile(resolved.absolutePath)
        const decoded = decodeFileContent(buffer)
        const limited = truncateTextToBytes(decoded.content, maxBytes)
        return succeed(toolId, {
            ok: true,
            path: resolved.relativePath,
            content: limited.text,
            encoding: decoded.encoding,
            size: resolved.stats.size,
            mtimeMs: resolved.stats.mtimeMs,
            truncated: limited.truncated || buffer.length > maxBytes
        })
    } catch (error) {
        return fail(
            toolId,
            'INTERNAL_ERROR',
            `读取文件失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
        )
    }
}

/** `list_dir`：列出工作区目录（默认根；跳过符号链接；条目上限 200） */
async function listDir(input: Record<string, unknown>, root: string): Promise<AgentToolExecution> {
    const toolId = 'list_dir'
    if (root.length === 0) {
        return fail(toolId, 'NO_WORKSPACE', '当前未打开工作区：请先在白泽笔记中打开一个工作区。')
    }
    const rawPath = typeof input.path === 'string' ? input.path.trim() : ''
    let targetPath = root
    let displayPath = '.'
    if (rawPath.length > 0) {
        const resolved = await resolveWorkspacePath(rawPath, root, 'dir')
        if (!resolved.ok) {
            return fail(toolId, resolved.code, resolved.error)
        }
        targetPath = resolved.absolutePath
        displayPath = resolved.relativePath
    } else {
        // 根目录本身也必须过 Path Guard（防御工作区根异常/被替换）
        if (!isPathAllowed(targetPath)) {
            return fail(toolId, 'PATH_DENIED', '工作区根未通过 Path Guard 校验。')
        }
    }
    try {
        const dirents = await fs.readdir(targetPath, { withFileTypes: true })
        const entries: Array<{ name: string; type: 'file' | 'dir' }> = []
        let truncated = false
        for (const dirent of dirents) {
            // 不跟随符号链接（列目录只暴露类型，不暴露链接目标）
            if (dirent.isSymbolicLink()) {
                continue
            }
            const type = dirent.isDirectory() ? 'dir' : dirent.isFile() ? 'file' : null
            if (type === null) {
                continue
            }
            if (entries.length >= AGENT_TOOL_MAX_DIR_ENTRIES) {
                truncated = true
                break
            }
            entries.push({ name: dirent.name, type })
        }
        entries.sort((left, right) => {
            if (left.type !== right.type) {
                return left.type === 'dir' ? -1 : 1
            }
            return left.name.localeCompare(right.name)
        })
        return succeed(toolId, {
            ok: true,
            path: displayPath,
            total: dirents.length,
            entries,
            truncated
        })
    } catch (error) {
        return fail(
            toolId,
            'INTERNAL_ERROR',
            `读取目录失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
        )
    }
}

/**
 * `search_workspace`：复用主进程工作区全文检索（只读）。
 *
 * 说明：`searchWorkspace` 的根固定取主进程 `appState.rootPath`（安全模型；
 * 单测同样通过设置 appState.rootPath 注入）。依赖 `deps.rootPath` 与本函数的
 * 工作区根判定保持一致：根为空时直接返回 NO_WORKSPACE，不发起扫描。
 */
async function searchWorkspaceTool(
    input: Record<string, unknown>,
    root: string
): Promise<AgentToolExecution> {
    const toolId = 'search_workspace'
    if (root.length === 0) {
        return fail(toolId, 'NO_WORKSPACE', '当前未打开工作区：请先在白泽笔记中打开一个工作区。')
    }
    const query = typeof input.query === 'string' ? input.query.trim() : ''
    if (query.length === 0) {
        return fail(toolId, 'INVALID_INPUT', 'query 不能为空。')
    }
    const limit = readClampedNumber(
        input.limit,
        AGENT_TOOL_DEFAULT_SEARCH_LIMIT,
        1,
        AGENT_TOOL_MAX_SEARCH_LIMIT
    )
    const result = await searchWorkspace({ query, maxResults: limit })
    if (!result.ok) {
        if (result.code === 'NO_WORKSPACE') {
            return fail(
                toolId,
                'NO_WORKSPACE',
                '当前未打开工作区：请先在白泽笔记中打开一个工作区。'
            )
        }
        return fail(toolId, 'INVALID_INPUT', `检索失败：${result.code}`)
    }
    const files = result.files.map((file) => ({
        path: normalizeSlashes(file.relativePath),
        matches: file.matches.map((match) => ({
            line: match.line,
            column: match.column,
            preview: match.preview
        }))
    }))
    return succeed(toolId, {
        ok: true,
        query,
        limit,
        matchCount: result.matchCount,
        scannedFiles: result.scannedFiles,
        truncated: result.truncated === true,
        files
    })
}

/** MCP 错误码 → 工具错误码（未知值按 INTERNAL_ERROR，避免畸形响应越界） */
function toAiToolErrorCode(code: unknown): AiToolErrorCode {
    switch (code) {
        case 'NO_WORKSPACE':
        case 'PATH_DENIED':
        case 'NOT_FOUND':
        case 'FILE_TOO_LARGE':
        case 'UNSUPPORTED_FILE_TYPE':
        case 'INVALID_INPUT':
        case 'INTERNAL_ERROR':
            return code
        default:
            return 'INTERNAL_ERROR'
    }
}

/**
 * 复用 MCP 只读工具结果 → 统一工具执行结果。
 *
 * MCP 结果文本为 JSON（成功 `{ok:true,...}` / 失败 `{ok:false,code,error}`），
 * 成功时原样透传 JSON 文本；失败时解析出 code/error 并结构化返回。
 */
function fromMcpResult(toolId: string, result: McpToolCallResult): AgentToolExecution {
    const text =
        Array.isArray(result.content) && result.content.length > 0 ? result.content[0].text : ''
    if (result.isError !== true) {
        return { ok: true, toolId, result: text }
    }
    let code: AiToolErrorCode = 'INTERNAL_ERROR'
    let error = text
    try {
        const parsed = JSON.parse(text) as { code?: unknown; error?: unknown }
        code = toAiToolErrorCode(parsed.code)
        if (typeof parsed.error === 'string' && parsed.error.length > 0) {
            error = parsed.error
        }
    } catch {
        // 非 JSON 错误文本：保留原文本（已由 MCP 层清洗）
    }
    return fail(toolId, code, sanitizeToolErrorMessage(error))
}

/** 只读 MCP 工具复用映射：AI 工具 id → MCP 工具名 + 入参映射 */
const MCP_TOOL_MAPPING: Readonly<
    Record<string, { mcpName: string; mapInput: (input: Record<string, unknown>) => unknown }>
> = {
    search_wiki: {
        mcpName: 'search_wiki',
        mapInput: (input) => ({
            query: input.query,
            ...(typeof input.limit === 'number'
                ? {
                      limit: readClampedNumber(
                          input.limit,
                          AGENT_TOOL_DEFAULT_SEARCH_LIMIT,
                          1,
                          AGENT_TOOL_MAX_SEARCH_LIMIT
                      )
                  }
                : {})
        })
    },
    read_wiki_page: { mcpName: 'read_page', mapInput: (input) => ({ path: input.path }) },
    read_schema: { mcpName: 'read_schema', mapInput: () => ({}) },
    list_tags: { mcpName: 'list_tags', mapInput: () => ({}) },
    get_backlinks: { mcpName: 'get_backlinks', mapInput: (input) => ({ path: input.path }) },
    read_raw: { mcpName: 'read_raw', mapInput: (input) => ({ path: input.path }) }
}

/** `get_current_document`：把渲染层提供的当前文档快照返回给模型（路径脱敏为相对路径） */
function getCurrentDocument(context: AgentToolExecContext, root: string): AgentToolExecution {
    const toolId = 'get_current_document'
    const rawDocumentPath =
        typeof context.documentPath === 'string' ? context.documentPath.trim() : ''
    if (rawDocumentPath.length === 0) {
        return succeed(toolId, {
            ok: true,
            hasDocument: false,
            hint: '当前没有打开的文档（用户未打开文件）。'
        })
    }
    let displayPath = rawDocumentPath.replace(/\\/g, '/')
    if (path.isAbsolute(rawDocumentPath) && root.length > 0) {
        const within = isPathWithin(rawDocumentPath, root, {
            win32CaseInsensitive: WIN32_CASE_INSENSITIVE
        })
        // 只返回工作区相对路径（不向模型泄漏用户主目录绝对路径）；根外文件只保留文件名
        displayPath = within
            ? normalizeSlashes(path.relative(root, rawDocumentPath))
            : path.basename(rawDocumentPath)
    } else if (path.isAbsolute(rawDocumentPath)) {
        displayPath = path.basename(rawDocumentPath)
    }
    const rawContent = typeof context.documentContent === 'string' ? context.documentContent : ''
    const contentTruncated = rawContent.length > AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS
    const content = contentTruncated
        ? rawContent.slice(0, AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS)
        : rawContent
    const rawSelection = typeof context.selection === 'string' ? context.selection : ''
    const selectionTruncated = rawSelection.length > AI_AGENT_CONTEXT_SELECTION_MAX_CHARS
    const selection = selectionTruncated
        ? rawSelection.slice(0, AI_AGENT_CONTEXT_SELECTION_MAX_CHARS)
        : rawSelection
    return succeed(toolId, {
        ok: true,
        hasDocument: true,
        path: displayPath,
        documentName: path.basename(rawDocumentPath.replace(/\\/g, '/')),
        content,
        contentTruncated,
        selection,
        selectionTruncated,
        workspaceMode: context.workspaceMode
    })
}

/* ============================ Wave 2：写工具执行 ============================ */

/** 写工具目标解析结果 */
export interface ResolvedWikiWriteTarget {
    /** 工作区根（normalize 后） */
    root: string
    /** 目标绝对路径 */
    absolutePath: string
    /** 目标工作区相对路径（posix 分隔符） */
    relativePath: string
    /** 目标是否已存在（false = 新建） */
    existed: boolean
    /** 目标现有内容（不存在时为空串；按文件编码解码） */
    oldContent: string
}

/** 目标解析失败 */
export interface ResolvedWikiWriteTargetFailure {
    ok: false
    code: AiToolErrorCode
    error: string
}

/** 判断文件名是否为允许写入的 wiki 页面扩展名 */
function isSupportedWikiWriteTarget(relativePath: string): boolean {
    const lower = relativePath.toLowerCase()
    return WRITE_TOOL_ALLOWED_EXTENSIONS.some((extension) => lower.endsWith(extension))
}

/** 解析写工具目标时可注入的行为 */
export interface ResolveWikiWriteTargetOptions {
    /** 是否创建父目录并校验父目录 realpath（恢复写盘需要；删除文件时不需要） */
    prepareParent?: boolean
}

/**
 * 解析并校验写工具目标（wiki/ 限定 + 扩展名 + Path Guard + raw 只读守卫 + 符号链接）。
 *
 * 守卫链（任一失败即拒绝，绝不落盘）：
 * 1. 工作区根必须已打开（NO_WORKSPACE）；
 * 2. 目标只接受**工作区相对路径**（绝对路径/盘符/UNC/`..`/NUL/超长 → INVALID_INPUT）；
 * 3. 目标必须位于 `wiki/` 下且扩展名为 `.md/.markdown`（PATH_DENIED）；
 * 4. `path.resolve` 后在根内 + `security.isPathAllowed`（Path Guard）；
 * 5. `assertWorkspaceWritable`（llm-wiki 模式 raw/ 只读，防御深度）；
 * 6. 已存在目标必须是普通文件、非符号链接；父目录 realpath 必须在工作区根内。
 *
 * 该函数同时被 AI 操作回滚（`agent-history.ts`）复用，保证「写」与「回滚」同一套守卫。
 *
 * @param rootPath 工作区根（主进程 appState.rootPath）
 * @param rawPath 工具入参中的目标路径（类型未知）
 * @param options 父目录准备行为（删除场景传 prepareParent=false）
 */
export async function resolveWikiWriteTarget(
    rootPath: unknown,
    rawPath: unknown,
    options: ResolveWikiWriteTargetOptions = {}
): Promise<{ ok: true; target: ResolvedWikiWriteTarget } | ResolvedWikiWriteTargetFailure> {
    const root = normalizeLocalPath(rootPath) ?? ''
    if (root.length === 0) {
        return {
            ok: false,
            code: 'NO_WORKSPACE',
            error: '当前未打开工作区：请先在白泽笔记中打开一个工作区。'
        }
    }
    const relativePath = normalizeRelativePathArgument(rawPath)
    if (relativePath === null) {
        return {
            ok: false,
            code: 'INVALID_INPUT',
            error: `path 必须是工作区相对路径（不能是绝对路径/盘符/UNC，不能包含 ..，长度 ≤${MAX_RELATIVE_PATH_LENGTH}）。`
        }
    }
    const wikiPrefix = `${LLM_WIKI_WIKI_DIR_NAME}/`
    if (!relativePath.startsWith(wikiPrefix) || relativePath.length <= wikiPrefix.length) {
        return {
            ok: false,
            code: 'PATH_DENIED',
            error: `写操作只允许 wiki/ 目录下的页面（收到：${relativePath}）；raw/ 永久只读。`
        }
    }
    if (!isSupportedWikiWriteTarget(relativePath)) {
        return {
            ok: false,
            code: 'PATH_DENIED',
            error: `写操作只支持 ${WRITE_TOOL_ALLOWED_EXTENSIONS.join(' / ')} 文件（收到：${relativePath}）。`
        }
    }
    const absolutePath = path.resolve(root, relativePath)
    if (!isPathWithin(absolutePath, root, { win32CaseInsensitive: WIN32_CASE_INSENSITIVE })) {
        return { ok: false, code: 'PATH_DENIED', error: '目标路径不在当前工作区根内。' }
    }
    if (!isPathAllowed(absolutePath)) {
        return {
            ok: false,
            code: 'PATH_DENIED',
            error: 'Path Guard 已拒绝该路径（不在受信根内或存在符号链接逃逸）。'
        }
    }
    try {
        assertWorkspaceWritable(root, absolutePath)
    } catch (error) {
        if (error instanceof PathAccessDeniedError) {
            return { ok: false, code: 'PATH_DENIED', error: '目标位于 raw/ 只读目录，已拒绝写入。' }
        }
        return {
            ok: false,
            code: 'WRITE_FAILED',
            error: `写入守卫校验失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
        }
    }
    let existed = false
    let oldContent = ''
    try {
        const stats = await fs.lstat(absolutePath)
        if (stats.isSymbolicLink()) {
            return { ok: false, code: 'PATH_DENIED', error: '目标为符号链接，已拒绝写入。' }
        }
        if (!stats.isFile()) {
            return { ok: false, code: 'PATH_DENIED', error: '目标不是普通文件，已拒绝写入。' }
        }
        const buffer = await fs.readFile(absolutePath)
        oldContent = decodeFileContent(buffer).content
        existed = true
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
            return {
                ok: false,
                code: 'WRITE_FAILED',
                error: `检查目标文件失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
            }
        }
    }
    if (options.prepareParent !== false) {
        const parent = path.dirname(absolutePath)
        try {
            await fs.mkdir(parent, { recursive: true })
            const [realRoot, realParent] = await Promise.all([
                fs.realpath(root),
                fs.realpath(parent)
            ])
            if (!isSameOrWithin(realParent, realRoot)) {
                return {
                    ok: false,
                    code: 'PATH_DENIED',
                    error: '目标目录真实路径越出工作区，已拒绝写入。'
                }
            }
        } catch (error) {
            return {
                ok: false,
                code: 'WRITE_FAILED',
                error: `准备目标目录失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
            }
        }
    }
    return {
        ok: true,
        target: {
            root,
            absolutePath,
            relativePath: normalizeSlashes(relativePath),
            existed,
            oldContent
        }
    }
}

/** 默认随机后缀（快照文件名/操作 id 去重） */
function defaultRandomSuffix(): string {
    return randomBytes(4).toString('hex')
}

/** 清洗随机后缀（只保留字母数字与连字符，防注入路径分隔符） */
function sanitizeRandomSuffix(value: unknown): string {
    const raw = typeof value === 'string' ? value : ''
    const cleaned = raw.replace(/[^A-Za-z0-9-]/g, '').slice(0, 32)
    return cleaned.length > 0 ? cleaned : defaultRandomSuffix()
}

/** 取快照目录（生产 `~/.baizenotes/backups/ai-agent`；单测注入 backupDir） */
function resolveSnapshotDir(deps: AgentToolExecDeps): string {
    const injected = typeof deps.backupDir === 'string' ? deps.backupDir.trim() : ''
    if (injected.length > 0) {
        return injected
    }
    return path.join(getUserDataPath(), ...AI_TOOL_SNAPSHOT_DIR_SEGMENTS)
}

/** 取时间源（单测固定） */
function resolveNow(deps: AgentToolExecDeps): Date {
    return deps.now ? deps.now() : new Date()
}

/**
 * 写前快照：把目标旧内容写入 `<timestamp>-<rand>.bak`。
 *
 * 快照失败必须中止写入（否则操作不可回滚），由调用方转 `SNAPSHOT_FAILED`。
 *
 * @param backupDir 快照目录
 * @param content 旧内容
 * @param deps 可注入依赖（时间/随机后缀）
 */
async function createWriteSnapshot(
    backupDir: string,
    content: string,
    deps: AgentToolExecDeps
): Promise<string> {
    await fs.mkdir(backupDir, { recursive: true })
    const suffix = sanitizeRandomSuffix(deps.randomSuffix ? deps.randomSuffix() : undefined)
    const snapshotPath = path.join(
        backupDir,
        `${resolveNow(deps).getTime()}-${suffix}${AI_TOOL_SNAPSHOT_EXTENSION}`
    )
    await fs.writeFile(snapshotPath, content, { encoding: 'utf-8' })
    return snapshotPath
}

/**
 * 原子写：同目录临时文件 + rename 替换（失败清理临时文件，不留半成品）。
 *
 * @param absoluteTarget 目标绝对路径（已过 resolver）
 * @param content UTF-8 文本内容
 */
async function atomicWriteFile(absoluteTarget: string, content: string): Promise<void> {
    const tempPath = `${absoluteTarget}${ATOMIC_TEMP_SUFFIX}-${process.pid}-${Date.now()}`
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

/**
 * 清理过期写操作快照：按 mtime 保留最新 `max` 个 `.bak`，其余删除。
 *
 * 失败安全：目录不存在/权限异常时返回 0（不影响本次写入结果）。
 *
 * @param backupDir 快照目录
 * @param max 保留数量（缺省 {@link AI_TOOL_SNAPSHOT_MAX_COUNT}）
 * @returns 实际删除的文件数
 */
export async function pruneAgentSnapshots(
    backupDir: unknown,
    max: number = AI_TOOL_SNAPSHOT_MAX_COUNT
): Promise<number> {
    const dir = typeof backupDir === 'string' ? backupDir.trim() : ''
    if (dir.length === 0) {
        return 0
    }
    const keep = Math.max(0, Math.floor(max))
    try {
        const dirents = await fs.readdir(dir, { withFileTypes: true })
        const files: Array<{ fullPath: string; name: string; mtimeMs: number }> = []
        for (const dirent of dirents) {
            if (!dirent.isFile() || !dirent.name.endsWith(AI_TOOL_SNAPSHOT_EXTENSION)) {
                continue
            }
            const fullPath = path.join(dir, dirent.name)
            try {
                const stats = await fs.stat(fullPath)
                files.push({ fullPath, name: dirent.name, mtimeMs: stats.mtimeMs })
            } catch {
                // 单个文件 stat 失败跳过（不影响其余清理）
            }
        }
        files.sort(
            (left, right) => right.mtimeMs - left.mtimeMs || right.name.localeCompare(left.name)
        )
        let removed = 0
        for (const file of files.slice(keep)) {
            try {
                await fs.rm(file.fullPath, { force: true })
                removed += 1
            } catch {
                // 删除失败跳过（下次写入时会再次尝试清理）
            }
        }
        return removed
    } catch {
        return 0
    }
}

/** 生成写操作 actionId（历史撤销键：时间戳 36 进制 + 随机后缀） */
function buildActionId(deps: AgentToolExecDeps): string {
    const suffix = sanitizeRandomSuffix(deps.randomSuffix ? deps.randomSuffix() : undefined)
    return `${resolveNow(deps).getTime().toString(36)}-${suffix}`
}

/** 写工具内容构造器：入参现有内容 → 要写入的完整内容 */
type WikiWriteContentBuilder = (oldContent: string) => string

/** 校验写工具正文长度（schema 已限制，这里防御性复核） */
function validateWriteContentLength(content: string): string | null {
    if (content.length > AI_TOOL_WRITE_CONTENT_MAX_CHARS) {
        return `写入内容超过 ${AI_TOOL_WRITE_CONTENT_MAX_CHARS} 字符上限。`
    }
    return null
}

/**
 * `write_file` / `create_page` / `insert_generated`（wiki/ 目标）统一写盘实现。
 *
 * 流程：解析目标 → 构造最终内容 → 快照旧内容（存在时）→ 原子写 → 清理过期快照 → 返回
 * 结果文本（不含绝对路径）+ 审计元信息（actionId/target/bytes/snapshotPath/created）。
 *
 * @param toolId 工具 id
 * @param rawPath 目标路径（工具入参 path/target）
 * @param buildContent 最终内容构造器
 * @param root 工作区根
 * @param deps 可注入依赖（approved 已由调用方校验）
 */
async function executeWikiWrite(
    toolId: string,
    rawPath: unknown,
    buildContent: WikiWriteContentBuilder,
    root: string,
    deps: AgentToolExecDeps
): Promise<AgentToolExecution> {
    const resolved = await resolveWikiWriteTarget(root, rawPath)
    if (!resolved.ok) {
        return fail(toolId, resolved.code, resolved.error)
    }
    const { target } = resolved
    const content = buildContent(target.oldContent)
    const contentError = validateWriteContentLength(content)
    if (contentError !== null) {
        return fail(toolId, 'INVALID_INPUT', contentError)
    }
    const bytes = Buffer.byteLength(content, 'utf8')
    const created = !target.existed
    const actionId = buildActionId(deps)
    let snapshotPath: string | undefined
    if (target.existed) {
        try {
            snapshotPath = await createWriteSnapshot(
                resolveSnapshotDir(deps),
                target.oldContent,
                deps
            )
        } catch (error) {
            return fail(
                toolId,
                'SNAPSHOT_FAILED',
                `写前快照失败，已取消写入：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
            )
        }
    }
    try {
        await atomicWriteFile(target.absolutePath, content)
    } catch (error) {
        return fail(
            toolId,
            'WRITE_FAILED',
            `写入 wiki 页面失败：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
        )
    }
    // 快照保留上限清理：失败不影响本次写入（返回 0 即跳过）
    await pruneAgentSnapshots(resolveSnapshotDir(deps))
    const meta: AgentToolExecutionMeta = {
        actionId,
        target: target.relativePath,
        bytes,
        created,
        ...(snapshotPath ? { snapshotPath } : {})
    }
    return {
        ok: true,
        toolId,
        // 结果文本只含相对路径与大小：绝对路径（含用户主目录）绝不进入模型上下文
        result: JSON.stringify({
            ok: true,
            toolId,
            path: target.relativePath,
            bytes,
            created
        }),
        meta
    }
}

/** `write_file`：写新文件或覆盖已有 wiki 页面（仅 wiki/） */
async function writeFileTool(
    input: Record<string, unknown>,
    root: string,
    deps: AgentToolExecDeps
): Promise<AgentToolExecution> {
    const content = typeof input.content === 'string' ? input.content : ''
    return executeWikiWrite('write_file', input.path, () => content, root, deps)
}

/** `create_page`：新建（或覆盖）wiki 页面；title 非空且正文无 front matter 时自动补 `title` */
async function createPageTool(
    input: Record<string, unknown>,
    root: string,
    deps: AgentToolExecDeps
): Promise<AgentToolExecution> {
    const content = typeof input.content === 'string' ? input.content : ''
    const title = input.title
    return executeWikiWrite(
        'create_page',
        input.path,
        () => buildCreatePageContent(title, content),
        root,
        deps
    )
}

/** `insert_generated`：插入表格/Mermaid/摘要（current-document 由渲染层执行；wiki/ 追加写盘） */
async function insertGeneratedTool(
    input: Record<string, unknown>,
    root: string,
    deps: AgentToolExecDeps
): Promise<AgentToolExecution> {
    const target = typeof input.target === 'string' ? input.target.trim() : ''
    if (target === AI_TOOL_CURRENT_DOCUMENT_TARGET) {
        return fail(
            'insert_generated',
            'UNSUPPORTED_TOOL',
            'insert_generated 的 current-document 目标由渲染层编辑器事务执行，主进程不写盘。'
        )
    }
    if (input.position !== undefined && input.position !== null) {
        const position = normalizeInsertPosition(input.position)
        if (position !== input.position) {
            return fail('insert_generated', 'INVALID_INPUT', 'position 仅支持 end / cursor。')
        }
    }
    const content = typeof input.content === 'string' ? input.content : ''
    return executeWikiWrite(
        'insert_generated',
        target,
        (oldContent) => buildWikiAppendContent(oldContent, content),
        root,
        deps
    )
}

/* ============================ 执行入口 ============================ */

/**
 * 执行 AI 工具（唯一入口，导出便于单测直接断言）。
 *
 * 权限矩阵（与共享注册表 `permission` 字段一致）：
 * - 只读工具（`auto`）：直通执行（工作区根 + Path Guard + MCP 复用）；
 * - 写工具（`approval`）：`deps.approved === true` 才允许执行；只读之外的写工具目标
 *   必须是 `wiki/` 下 `.md/.markdown`，写前快照 + 原子写；`apply_edit` 与
 *   `insert_generated(current-document)` 由渲染层编辑器事务执行（主进程返回 UNSUPPORTED_TOOL）；
 * - 执行类工具（`confirm`）：主进程**不执行命令**，返回 `EXEC_UNSUPPORTED_BY_MAIN`
 *   （实际执行由渲染层用户可见终端链路完成）。
 *
 * @param toolId 工具 id（必须是注册表内工具）
 * @param rawInput 渲染层传入的入参（类型未知，内部按 schema 严格校验）
 * @param context Agent 上下文（get_current_document 使用；其余工具忽略）
 * @param deps 可注入依赖（工作区根 / MCP 执行替身 / 审批标记 / 快照目录）
 */
export async function executeAgentTool(
    toolId: unknown,
    rawInput: unknown,
    context: AgentToolExecContext = {},
    deps: AgentToolExecDeps = {}
): Promise<AgentToolExecution> {
    if (typeof toolId !== 'string' || toolId.length === 0) {
        return { ok: false, toolId: '', code: 'UNKNOWN_TOOL', error: '缺少工具 id。' }
    }
    const definition = getAiToolById(toolId)
    if (definition === undefined) {
        return { ok: false, toolId, code: 'UNKNOWN_TOOL', error: `未知工具：${toolId}` }
    }
    const root = normalizeLocalPath(resolveRootPath(deps)) ?? ''

    // ---------- 执行类工具（confirm）：主进程不执行命令，仅返回标记 ----------
    if (isTerminalExecTool(toolId)) {
        const validated = validateAgentToolInput(definition, rawInput)
        if (!validated.ok) {
            return fail(toolId, 'INVALID_INPUT', validated.error)
        }
        return fail(
            toolId,
            'EXEC_UNSUPPORTED_BY_MAIN',
            '终端命令由渲染层用户可见终端执行（需用户确认），主进程不执行。'
        )
    }

    // ---------- 写工具（approval）：必须显式审批后才允许执行 ----------
    if (isWriteApprovalTool(toolId)) {
        if (deps.approved !== true) {
            return fail(
                toolId,
                'APPROVAL_REQUIRED',
                '写操作未获得用户审批（approved 必须为 true），已拒绝执行。'
            )
        }
        const validated = validateAgentToolInput(definition, rawInput)
        if (!validated.ok) {
            return fail(toolId, 'INVALID_INPUT', validated.error)
        }
        const input = validated.input
        try {
            switch (definition.id) {
                case 'write_file':
                    return await writeFileTool(input, root, deps)
                case 'create_page':
                    return await createPageTool(input, root, deps)
                case 'insert_generated':
                    return await insertGeneratedTool(input, root, deps)
                case 'apply_edit':
                    return fail(
                        'apply_edit',
                        'UNSUPPORTED_TOOL',
                        'apply_edit 由渲染层 Monaco 编辑器事务执行（可撤销），主进程不写盘。'
                    )
                default:
                    return fail(toolId, 'UNSUPPORTED_TOOL', `工具「${toolId}」缺少执行实现。`)
            }
        } catch (error) {
            return fail(
                toolId,
                'INTERNAL_ERROR',
                `工具执行异常：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
            )
        }
    }

    // ---------- 只读工具（auto）：Wave 1 白名单 ----------
    if (!isReadOnlyAutoTool(toolId)) {
        return {
            ok: false,
            toolId,
            code: 'UNSUPPORTED_TOOL',
            error: `工具「${toolId}」当前版本不可执行。`
        }
    }
    const validated = validateAgentToolInput(definition, rawInput)
    if (!validated.ok) {
        return fail(toolId, 'INVALID_INPUT', validated.error)
    }
    const input = validated.input
    try {
        switch (definition.id) {
            case 'read_file':
                return await readFile(input, root)
            case 'list_dir':
                return await listDir(input, root)
            case 'search_workspace':
                return await searchWorkspaceTool(input, root)
            case 'get_current_document':
                return getCurrentDocument(context, root)
            default: {
                const mapping = MCP_TOOL_MAPPING[definition.id]
                if (mapping === undefined) {
                    return fail(toolId, 'UNSUPPORTED_TOOL', `工具「${toolId}」缺少执行实现。`)
                }
                const executeMcp = deps.executeMcp ?? executeMcpTool
                const mcpResult = await executeMcp(mapping.mcpName, mapping.mapInput(input))
                return fromMcpResult(toolId, mcpResult)
            }
        }
    } catch (error) {
        return fail(
            toolId,
            'INTERNAL_ERROR',
            `工具执行异常：${sanitizeToolErrorMessage((error as Error)?.message ?? error)}`
        )
    }
}

/**
 * `AI.EXECUTE_TOOL` 业务入口（IPC 层使用）：执行 + 8 KiB 结果截断。
 *
 * 写工具成功时把审计元信息（actionId/target/bytes/snapshotPath/created）随返回值带回
 * IPC 层写审计日志；meta **不进入工具结果文本**（不向模型泄漏用户主目录绝对路径）。
 *
 * @param toolId 工具 id
 * @param rawInput 入参
 * @param context Agent 上下文
 * @param deps 可注入依赖
 */
export async function runAgentToolExecution(
    toolId: unknown,
    rawInput: unknown,
    context: AgentToolExecContext = {},
    deps: AgentToolExecDeps = {}
): Promise<AiExecuteToolResult> {
    const startedAt = Date.now()
    const execution = await executeAgentTool(toolId, rawInput, context, deps)
    const durationMs = Date.now() - startedAt
    if (!execution.ok) {
        return { ok: false, toolId: execution.toolId, code: execution.code, error: execution.error }
    }
    const truncated = truncateAgentToolResult(execution.result)
    return {
        ok: true,
        toolId: execution.toolId,
        result: truncated.result,
        truncated: truncated.truncated,
        durationMs,
        ...(execution.meta ? { meta: execution.meta } : {})
    }
}

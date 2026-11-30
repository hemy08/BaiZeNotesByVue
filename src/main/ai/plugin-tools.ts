/**
 * 1.5.8 Wave 3：插件工具执行桥（主进程侧，REQ-AG-07）
 *
 * ## 职责
 * `AI.EXECUTE_TOOL` 对 `plugin.*` / `plugin-file.*` 工具 id 的执行入口：
 * 1. **P0 纯计算工具（15 个）**：`plugin.<runnerId>` → 共享纯函数层
 *    `src/shared/utils/plugin-tool-runner.ts` 的 `runPluginTool()`（无 IO、无网络）；
 * 2. **P1 文件工具（4 个，模型可见）**：`plugin-file.encrypt/decrypt/image-compress/
 *    image-convert` 由**渲染层执行桥**（WebCrypto / canvas）执行，本模块返回
 *    `UNSUPPORTED_TOOL`（附「由渲染层执行」说明）；
 * 3. **P1 渲染层文件桥（2 个，hidden）**：`plugin-file.read` / `plugin-file.write`
 *    供渲染层桥读写工作区文件（Path Guard + 工作区根内 + `raw/` 永久禁止写入 +
 *    扩展名白名单 + 大小上限），结果**不截断**（否则二进制被破坏）；
 * 4. **哈希提供者注册**：模块加载时向 runner 注入 `node:crypto` 的 MD5/SHA-1/SHA-256
 *    实现（浏览器端无同步 WebCrypto → hash 工具执行走主进程）。
 *
 * ## 安全边界（硬约束，测试守护）
 * - 工作区根只取主进程 `appState.rootPath`（单测可注入 deps.rootPath），渲染层不可传；
 * - 文件路径只接受**工作区相对路径**（绝对路径/盘符/UNC/`..`/NUL 拒绝）；
 * - 读取：扩展名白名单 + 非符号链接 + 单文件 ≤8 MiB；
 * - 写入：扩展名白名单 + 禁止 `raw/`（任何工作区模式）+ 已存在目标必须是普通文件
 *   （非符号链接）+ 父目录 realpath 在工作区根内 + 原子写（tmp + rename）；
 * - P0 输出按 8 KiB 截断（模型上下文保护）；hidden 桥结果按上限透传（供渲染层处理）；
 * - 失败一律结构化返回 `{ ok:false, code, error }`，不向渲染层抛堆栈。
 */
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import * as path from 'path'
import {
    AI_TOOL_RESULT_MAX_BYTES,
    getAiToolById,
    isPluginToolId
} from '../../shared/constants/ai/ai-tools'
import type { AiExecuteToolResult, AiToolErrorCode } from '../../shared/types/ai'
import {
    base64ToBytes,
    bytesToBase64,
    decodeUtf8,
    encodeUtf8,
    getPluginToolRunnerDefinition,
    runPluginTool,
    setPluginToolHashProvider,
    type PluginToolHashAlgorithm
} from '../../shared/utils/plugin-tool-runner'
import { isPathWithin } from '../../shared/utils/path'
import { appState } from '../utils/app/app-state'
import { isPathAllowed, isWorkspaceRawTarget, normalizeLocalPath } from '../utils/security/security'

/* ============================================================================
 * 一、哈希提供者注册（node:crypto；P0 hash 工具依赖）
 * ========================================================================== */

/** 主进程哈希提供者（供 runner 的 `plugin.hash` 使用；模块加载即注册） */
setPluginToolHashProvider({
    hash: (algorithm: PluginToolHashAlgorithm, data: Uint8Array): string =>
        createHash(algorithm).update(data).digest('hex')
})

/* ============================================================================
 * 二、文件桥常量
 * ========================================================================== */

/** 文件桥读取单文件大小上限（8 MiB；base64 后约 10.7 MiB，IPC 可承载） */
export const PLUGIN_FILE_READ_MAX_BYTES = 8 * 1024 * 1024

/** 文件桥写入单文件大小上限（8 MiB 原始字节；base64 载荷上限由 AI 工具 schema 限制） */
export const PLUGIN_FILE_WRITE_MAX_BYTES = 8 * 1024 * 1024

/** P0 工具结果给模型前的文本上限（8 KiB，与内置工具同口径） */
const PLUGIN_TOOL_MODEL_RESULT_MAX_BYTES = AI_TOOL_RESULT_MAX_BYTES

/** 文件桥可读取的扩展名（图片 / 文本 / PDF；PDF 供 1.5.8 Wave 4b 文本提取工具只读） */
export const PLUGIN_FILE_READ_EXTENSIONS: readonly string[] = [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.bmp',
    '.md',
    '.markdown',
    '.txt',
    '.json',
    '.csv',
    '.html',
    '.htm',
    '.pdf'
]

/** 文件桥可写入的扩展名（图片 / 文本 / 加密输出） */
export const PLUGIN_FILE_WRITE_EXTENSIONS: readonly string[] = [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.md',
    '.markdown',
    '.txt',
    '.json',
    '.csv',
    '.enc'
]

/** 扩展名 → MIME（读取桥返回给渲染层；未知扩展名回落 octet-stream） */
export const PLUGIN_FILE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.md': 'text/markdown',
    '.markdown': 'text/markdown',
    '.txt': 'text/plain',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.html': 'text/html',
    '.htm': 'text/html',
    '.pdf': 'application/pdf'
}

/** 工作区相对路径长度上限（与内置工具同口径） */
const MAX_RELATIVE_PATH_LENGTH = 4_096

/** Windows 下路径比较大小写不敏感（与仓库其余路径判定口径一致） */
const WIN32_CASE_INSENSITIVE = process.platform === 'win32'

/* ============================================================================
 * 三、依赖与通用工具
 * ========================================================================== */

/** 执行器可注入依赖（生产缺省走 appState/真实 fs；单测注入临时工作区） */
export interface PluginToolExecDeps {
    /** 工作区根（缺省 `appState.rootPath`；渲染层不可传） */
    rootPath?: string
    /** 时间源（耗时统计；单测固定） */
    now?: () => Date
}

/** 取工作区根（生产只信任主进程 appState） */
function resolveRootPath(deps: PluginToolExecDeps): string {
    const raw = deps.rootPath !== undefined ? deps.rootPath : appState.rootPath
    const normalized = normalizeLocalPath(raw)
    return normalized ?? ''
}

/** 构造失败结果 */
function fail(toolId: string, code: AiToolErrorCode, error: string): AiExecuteToolResult {
    return { ok: false, toolId, code, error }
}

/** 构造成功结果（结果文本 + 耗时） */
function succeed(toolId: string, resultText: string, startedAt: number): AiExecuteToolResult {
    return {
        ok: true,
        toolId,
        result: resultText,
        durationMs: Math.max(0, Date.now() - startedAt)
    }
}

/** 截断结果文本到 8 KiB（按 UTF-8 字节；截断处不切断多字节字符） */
export function truncatePluginToolResultText(text: string): {
    text: string
    truncated: boolean
} {
    const encoded = encodeUtf8(text)
    if (encoded.length <= PLUGIN_TOOL_MODEL_RESULT_MAX_BYTES) {
        return { text, truncated: false }
    }
    // 逐步收缩字符数直到 UTF-8 字节数满足上限（避免切断代理对）
    let length = text.length
    while (
        length > 0 &&
        encodeUtf8(text.slice(0, length)).length > PLUGIN_TOOL_MODEL_RESULT_MAX_BYTES
    ) {
        length = Math.floor(length * 0.9)
    }
    return {
        text:
            text.slice(0, length) +
            `\n…（结果已截断：原始 ${encoded.length} 字节，上限 ${PLUGIN_TOOL_MODEL_RESULT_MAX_BYTES} 字节）`,
        truncated: true
    }
}

/**
 * 解析并校验工作区相对路径（文件桥读写共用守卫链）。
 *
 * 守卫链：相对路径形态 → path.resolve 后位于工作区根内 → Path Guard → `raw/` 拒绝写入
 * → 扩展名白名单；所有失败返回结构化 code（不抛异常）。
 */
async function resolveBridgeFilePath(
    rootPath: string,
    rawPath: unknown,
    options: { extensions: readonly string[]; forWrite: boolean }
): Promise<
    | { ok: true; relativePath: string; absolutePath: string; extension: string }
    | { ok: false; code: AiToolErrorCode; error: string }
> {
    if (rootPath.length === 0) {
        return {
            ok: false,
            code: 'NO_WORKSPACE',
            error: '当前未打开工作区：请先在白泽笔记中打开一个工作区。'
        }
    }
    if (typeof rawPath !== 'string') {
        return { ok: false, code: 'INVALID_INPUT', error: 'path 必须是字符串' }
    }
    const trimmed = rawPath.trim()
    if (trimmed.length === 0 || trimmed.length > MAX_RELATIVE_PATH_LENGTH) {
        return {
            ok: false,
            code: 'INVALID_INPUT',
            error: `path 不能为空且长度不能超过 ${MAX_RELATIVE_PATH_LENGTH} 个字符`
        }
    }
    if (trimmed.includes('\u0000')) {
        return { ok: false, code: 'INVALID_INPUT', error: 'path 不能包含 NUL 字符' }
    }
    const normalized = trimmed.replace(/\\/g, '/')
    if (
        normalized.startsWith('/') ||
        /^[A-Za-z]:/.test(normalized) ||
        normalized.startsWith('//')
    ) {
        return {
            ok: false,
            code: 'INVALID_INPUT',
            error: 'path 必须是工作区相对路径（不能是绝对路径/盘符/UNC）'
        }
    }
    const segments = normalized.split('/')
    if (segments.some((segment) => segment === '..' || segment === '.' || segment.length === 0)) {
        return {
            ok: false,
            code: 'INVALID_INPUT',
            error: 'path 不能包含 .. / . / 空路径段'
        }
    }
    const extension = path.extname(normalized).toLowerCase()
    if (!options.extensions.includes(extension)) {
        return {
            ok: false,
            code: 'UNSUPPORTED_FILE_TYPE',
            error: `不支持的文件类型「${extension || '无扩展名'}」，允许：${options.extensions.join(' / ')}`
        }
    }
    const absolutePath = path.resolve(rootPath, normalized)
    if (!isPathWithin(absolutePath, rootPath, { win32CaseInsensitive: WIN32_CASE_INSENSITIVE })) {
        return { ok: false, code: 'PATH_DENIED', error: '目标路径不在当前工作区根内' }
    }
    if (!isPathAllowed(absolutePath)) {
        return {
            ok: false,
            code: 'PATH_DENIED',
            error: 'Path Guard 已拒绝该路径（不在受信根内或存在符号链接逃逸）'
        }
    }
    if (options.forWrite && isWorkspaceRawTarget(rootPath, absolutePath)) {
        return { ok: false, code: 'PATH_DENIED', error: 'raw/ 目录永久只读，禁止写入' }
    }
    return { ok: true, relativePath: normalized, absolutePath, extension }
}

/* ============================================================================
 * 四、文件桥：读 / 写
 * ========================================================================== */

/** `plugin-file.read`：读取工作区文件 → base64 + MIME + 字节数（结果不截断） */
async function readBridgeFile(
    toolId: string,
    rawInput: Record<string, unknown>,
    deps: PluginToolExecDeps
): Promise<AiExecuteToolResult> {
    const startedAt = Date.now()
    const root = resolveRootPath(deps)
    const resolved = await resolveBridgeFilePath(root, rawInput.path, {
        extensions: PLUGIN_FILE_READ_EXTENSIONS,
        forWrite: false
    })
    if (!resolved.ok) {
        return fail(toolId, resolved.code, resolved.error)
    }
    try {
        const stats = await fs.lstat(resolved.absolutePath)
        if (stats.isSymbolicLink()) {
            return fail(toolId, 'PATH_DENIED', '目标为符号链接，已拒绝读取')
        }
        if (!stats.isFile()) {
            return fail(toolId, 'PATH_DENIED', '目标不是普通文件，已拒绝读取')
        }
        if (stats.size > PLUGIN_FILE_READ_MAX_BYTES) {
            return fail(
                toolId,
                'FILE_TOO_LARGE',
                `文件超过 ${PLUGIN_FILE_READ_MAX_BYTES} 字节上限（当前 ${stats.size} 字节）`
            )
        }
        const buffer = await fs.readFile(resolved.absolutePath)
        const mimeType =
            PLUGIN_FILE_MIME_BY_EXTENSION[resolved.extension] ?? 'application/octet-stream'
        const resultText = JSON.stringify({
            ok: true,
            path: resolved.relativePath,
            mimeType,
            bytes: buffer.byteLength,
            dataBase64: bytesToBase64(buffer)
        })
        return succeed(toolId, resultText, startedAt)
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return fail(toolId, 'NOT_FOUND', `文件不存在：${resolved.relativePath}`)
        }
        return fail(
            toolId,
            'PLUGIN_TOOL_FAILED',
            `读取文件失败：${error instanceof Error ? error.message : String(error)}`
        )
    }
}

/** 原子写文件（tmp + rename；失败清理临时文件） */
async function atomicWriteBuffer(absoluteTarget: string, buffer: Uint8Array): Promise<void> {
    const temp = `${absoluteTarget}.tmp`
    try {
        await fs.writeFile(temp, buffer)
        await fs.rename(temp, absoluteTarget)
    } catch (error) {
        try {
            await fs.rm(temp, { force: true })
        } catch {
            // 清理失败忽略
        }
        throw error
    }
}

/** `plugin-file.write`：base64 → 原子写工作区文件（结果不截断） */
async function writeBridgeFile(
    toolId: string,
    rawInput: Record<string, unknown>,
    deps: PluginToolExecDeps,
    options: { approved: boolean }
): Promise<AiExecuteToolResult> {
    const startedAt = Date.now()
    if (options.approved !== true) {
        return fail(
            toolId,
            'APPROVAL_REQUIRED',
            '文件写入未获得用户审批（approved 必须为 true），已拒绝执行。'
        )
    }
    const root = resolveRootPath(deps)
    const resolved = await resolveBridgeFilePath(root, rawInput.path, {
        extensions: PLUGIN_FILE_WRITE_EXTENSIONS,
        forWrite: true
    })
    if (!resolved.ok) {
        return fail(toolId, resolved.code, resolved.error)
    }
    const dataBase64 = rawInput.dataBase64
    if (typeof dataBase64 !== 'string' || dataBase64.trim().length === 0) {
        return fail(toolId, 'INVALID_INPUT', 'dataBase64 必须是非空字符串')
    }
    const bytes = base64ToBytes(dataBase64)
    if (bytes === null) {
        return fail(toolId, 'INVALID_INPUT', 'dataBase64 不是合法的 Base64 字符串')
    }
    if (bytes.byteLength > PLUGIN_FILE_WRITE_MAX_BYTES) {
        return fail(
            toolId,
            'FILE_TOO_LARGE',
            `写入内容超过 ${PLUGIN_FILE_WRITE_MAX_BYTES} 字节上限（当前 ${bytes.byteLength} 字节）`
        )
    }
    let created = true
    try {
        const existing = await fs.lstat(resolved.absolutePath)
        if (existing.isSymbolicLink()) {
            return fail(toolId, 'PATH_DENIED', '目标为符号链接，已拒绝写入')
        }
        if (!existing.isFile()) {
            return fail(toolId, 'PATH_DENIED', '目标不是普通文件，已拒绝写入')
        }
        created = false
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
            return fail(
                toolId,
                'WRITE_FAILED',
                `检查目标文件失败：${error instanceof Error ? error.message : String(error)}`
            )
        }
    }
    try {
        const parentDirectory = path.dirname(resolved.absolutePath)
        await fs.mkdir(parentDirectory, { recursive: true })
        const [realRoot, realParent] = await Promise.all([
            fs.realpath(root),
            fs.realpath(parentDirectory)
        ])
        if (!isPathWithin(realParent, realRoot, { win32CaseInsensitive: WIN32_CASE_INSENSITIVE })) {
            return fail(toolId, 'PATH_DENIED', '目标父目录 realpath 逃逸出工作区根，已拒绝写入')
        }
        await atomicWriteBuffer(resolved.absolutePath, bytes)
        return succeed(
            toolId,
            JSON.stringify({
                ok: true,
                path: resolved.relativePath,
                bytes: bytes.byteLength,
                created
            }),
            startedAt
        )
    } catch (error) {
        return fail(
            toolId,
            'WRITE_FAILED',
            `写入文件失败：${error instanceof Error ? error.message : String(error)}`
        )
    }
}

/* ============================================================================
 * 五、统一执行入口（AI.EXECUTE_TOOL 的 plugin 路由）
 * ========================================================================== */

/** 隐藏的渲染层文件桥工具 id */
const BRIDGE_READ_TOOL_ID = 'plugin-file.read'
const BRIDGE_WRITE_TOOL_ID = 'plugin-file.write'

/**
 * 是否为「渲染层执行桥」的模型可见 P1 文件工具（主进程不执行，返回 UNSUPPORTED_TOOL）。
 */
export function isRendererPluginFileTool(toolId: unknown): boolean {
    if (typeof toolId !== 'string') {
        return false
    }
    const definition = getAiToolById(toolId)
    return (
        definition !== undefined && definition.hidden !== true && toolId.startsWith('plugin-file.')
    )
}

/**
 * 执行插件工具（`AI.EXECUTE_TOOL` 路由入口；不抛异常）。
 *
 * - P0 纯计算：`runPluginTool` → JSON `{ ok, tool, output }`（8 KiB 截断）；
 * - P1 文件桥（hidden）：读取/写入结果不截断（二进制完整性优先；大小上限见常量）；
 * - P1 模型可见文件工具：由渲染层桥执行 → `UNSUPPORTED_TOOL`；
 * - 未知插件 id：`UNKNOWN_TOOL`。
 *
 * @param toolId 工具 id（`plugin.<runnerId>` / `plugin-file.*`）
 * @param rawInput 入参（类型未知，内部严格校验）
 * @param deps 可注入依赖（工作区根；单测临时目录）
 * @param options.approved 用户是否已审批（hidden 写入桥必填 true）
 */
export async function runPluginAgentTool(
    toolId: string,
    rawInput: unknown,
    deps: PluginToolExecDeps = {},
    options: { approved: boolean } = { approved: false }
): Promise<AiExecuteToolResult> {
    if (!isPluginToolId(toolId)) {
        return fail(toolId, 'UNKNOWN_TOOL', `未知的插件工具：${toolId}`)
    }
    const startedAt = Date.now()
    const definition = getAiToolById(toolId)
    if (definition === undefined) {
        return fail(toolId, 'UNKNOWN_TOOL', `未登记的插件工具：${toolId}`)
    }
    if (rawInput !== undefined && rawInput !== null && typeof rawInput !== 'object') {
        return fail(toolId, 'INVALID_INPUT', '工具入参必须是 JSON 对象')
    }
    const input = (rawInput ?? {}) as Record<string, unknown>

    // ---------- hidden 渲染层文件桥 ----------
    if (toolId === BRIDGE_READ_TOOL_ID) {
        return readBridgeFile(toolId, input, deps)
    }
    if (toolId === BRIDGE_WRITE_TOOL_ID) {
        return writeBridgeFile(toolId, input, deps, options)
    }

    // ---------- P1 模型可见文件工具（渲染层执行） ----------
    if (isRendererPluginFileTool(toolId)) {
        return fail(
            toolId,
            'UNSUPPORTED_TOOL',
            `插件文件工具「${toolId}」由渲染层执行桥（WebCrypto/canvas）执行，主进程不执行。`
        )
    }

    // ---------- P0 纯计算工具 ----------
    const runnerDefinition = getPluginToolRunnerDefinition(toolId)
    if (runnerDefinition === undefined) {
        return fail(toolId, 'UNKNOWN_TOOL', `插件工具缺少执行实现：${toolId}`)
    }
    const outcome = runPluginTool(toolId, input)
    if (!outcome.ok) {
        return fail(toolId, 'PLUGIN_TOOL_FAILED', outcome.error)
    }
    const payload = JSON.stringify({
        ok: true,
        tool: toolId,
        output: outcome.output
    })
    const truncated = truncatePluginToolResultText(payload)
    const result: AiExecuteToolResult = {
        ok: true,
        toolId,
        result: truncated.text,
        ...(truncated.truncated ? { truncated: true } : {}),
        durationMs: Math.max(0, Date.now() - startedAt)
    }
    return result
}

/** hidden 文件桥工具 id（供 ai-ipc 路由/测试断言） */
export const PLUGIN_FILE_BRIDGE_TOOL_IDS = [BRIDGE_READ_TOOL_ID, BRIDGE_WRITE_TOOL_ID] as const

/** 是否为 hidden 文件桥工具（结果不截断） */
export function isPluginFileBridgeTool(toolId: unknown): boolean {
    return (
        typeof toolId === 'string' &&
        (PLUGIN_FILE_BRIDGE_TOOL_IDS as readonly string[]).includes(toolId)
    )
}

/** 便于单测断言：P0 工具执行结果解析（失败返回 null） */
export function parsePluginToolOutput(resultText: string): {
    ok: boolean
    tool: string
    output: string
} | null {
    try {
        const parsed = JSON.parse(resultText) as Record<string, unknown>
        if (
            parsed.ok === true &&
            typeof parsed.tool === 'string' &&
            typeof parsed.output === 'string'
        ) {
            return { ok: true, tool: parsed.tool, output: parsed.output }
        }
        return null
    } catch {
        return null
    }
}

/** 便于单测断言：P0 输出文本（非法 JSON 时返回原文） */
export function decodePluginToolTextOutput(resultText: string): string {
    const parsed = parsePluginToolOutput(resultText)
    return parsed === null ? resultText : parsed.output
}

/** 便于单测断言：base64 文本结果 → UTF-8 文本（非法返回 null） */
export function decodeBridgeBase64(text: string): string | null {
    const bytes = base64ToBytes(text)
    return bytes === null ? null : decodeUtf8(bytes)
}

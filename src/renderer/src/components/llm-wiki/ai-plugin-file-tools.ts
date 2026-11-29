/**
 * 1.5.8 Wave 3：插件 P1 文件类工具——渲染层执行桥（REQ-AG-07）
 *
 * ## 为什么在渲染层执行
 * P1 文件工具依赖浏览器能力：
 * - 文本加解密：WebCrypto（AES-GCM + PBKDF2 派生密钥）；
 * - 图片压缩/格式转换：canvas（`drawImage` + `toDataURL`，支持 png/jpeg/webp 质量参数）。
 * 主进程 Node 侧不引入 canvas 原生依赖（体积/编译成本），因此由渲染层执行，
 * 文件 I/O 复用主进程的隐藏桥工具（`AI.EXECUTE_TOOL` + `plugin-file.read/write`）：
 * 读取 → 浏览器处理 → 原子写盘（工作区内 + `raw/` 禁止写入由主进程强制）。
 *
 * ## 安全边界
 * - **审批前置**：调用方（Agent Loop）必须先经用户确认（显示输入/输出路径；
 *   口令等敏感字段只显示掩码），本模块假设已审批；
 * - 输入/输出路径均为**工作区相对路径**，绝对路径/`..`/`raw/` 写入由主进程文件桥再次拒绝；
 * - 单文件上限由主进程文件桥限制（读 8 MiB / 写 8 MiB）；超限返回可读错误；
 * - 不访问网络（图片以 data URL 处理，不加载远程资源）；加解密结果只写本地；
 * - 失败返回结构化 `{ ok:false, code, error }`，不抛异常。
 *
 * ## 可测性
 * WebCrypto / canvas / IPC invoke 均可注入（单测不依赖真实 DOM/加密实现）。
 */
import { IPC } from '../../../../shared/ipc-channels'
import type { AiToolErrorCode } from '../../../../shared/types/ai'
import {
    base64ToBytes,
    bytesToBase64,
    decodeUtf8,
    encodeUtf8
} from '../../../../shared/utils/plugin-tool-runner'

/* ============================================================================
 * 一、类型
 * ========================================================================== */

/** P1 文件工具执行结果（失败 code 复用 AI 工具错误码 + 渲染层专属码） */
export type PluginFileToolErrorCode =
    | AiToolErrorCode
    | 'CRYPTO_UNAVAILABLE'
    | 'CANVAS_UNAVAILABLE'
    | 'INVALID_FILE_CONTENT'
    | 'READ_FAILED'
    | 'WRITE_FAILED'

/** P1 文件工具执行结果 */
export interface PluginFileToolExecutionResult {
    ok: boolean
    /** 成功结果文本（JSON 字符串；回填模型） */
    result?: string
    /** 失败错误码 */
    code?: PluginFileToolErrorCode
    /** 失败可读原因 */
    error?: string
}

/** 不可信 IPC invoke 签名（默认取 preload 受限 invoke；单测注入替身） */
export type PluginFileInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>

/** WebCrypto 最小结构（避免渲染层直接依赖 DOM lib 类型细节；单测注入替身） */
export interface PluginFileCryptoLike {
    subtle: {
        importKey: (
            format: 'raw',
            keyData: Uint8Array,
            algorithm: 'PBKDF2',
            extractable: boolean,
            keyUsages: readonly string[]
        ) => Promise<unknown>
        deriveKey: (
            algorithm: {
                name: 'PBKDF2'
                salt: Uint8Array
                iterations: number
                hash: 'SHA-256'
            },
            baseKey: unknown,
            derivedKeyType: { name: 'AES-GCM'; length: number },
            extractable: boolean,
            keyUsages: readonly string[]
        ) => Promise<unknown>
        encrypt: (
            algorithm: { name: 'AES-GCM'; iv: Uint8Array },
            key: unknown,
            data: Uint8Array
        ) => Promise<ArrayBuffer>
        decrypt: (
            algorithm: { name: 'AES-GCM'; iv: Uint8Array },
            key: unknown,
            data: Uint8Array
        ) => Promise<ArrayBuffer>
    }
    getRandomValues: (array: Uint8Array) => Uint8Array
}

/** 图片对象最小结构（`HTMLImageElement` 子集） */
export interface PluginFileImageLike {
    width: number
    height: number
    onload: (() => void) | null
    onerror: (() => void) | null
    src: string
}

/** canvas 2D 上下文最小结构 */
export interface PluginFileCanvasContextLike {
    drawImage: (image: PluginFileImageLike, dx: number, dy: number, dw: number, dh: number) => void
}

/** canvas 元素最小结构（`HTMLCanvasElement` 子集） */
export interface PluginFileCanvasLike {
    width: number
    height: number
    getContext: (contextId: '2d') => PluginFileCanvasContextLike | null
    toDataURL: (type?: string, quality?: number) => string
}

/** DOM 工厂（缺省用 document；单测注入替身） */
export interface PluginFileDomFactory {
    createImage: () => PluginFileImageLike
    createCanvas: () => PluginFileCanvasLike
}

/** 执行桥依赖（全部可注入；生产缺省走 window/document/WebCrypto） */
export interface PluginFileToolDeps {
    /** 受限 IPC invoke（缺省 `window.electron.ipcRenderer.invoke`） */
    invoke?: PluginFileInvoke
    /** WebCrypto 实现（缺省 `globalThis.crypto`） */
    cryptoImpl?: PluginFileCryptoLike
    /** DOM 工厂（缺省 document；单测注入替身） */
    domFactory?: PluginFileDomFactory
}

/* ============================================================================
 * 二、常量
 * ========================================================================== */

/** 加密文件格式标记（写入 JSON envelope；版本升级时递增） */
const ENCRYPTION_FORMAT = 'baize-encrypted-v1'

/** PBKDF2 迭代次数（本地文件加密强度；过高会明显拖慢低配机器） */
const PBKDF2_ITERATIONS = 120_000

/** AES-GCM 密钥长度（位） */
const AES_KEY_LENGTH = 256

/** 加盐长度（字节） */
const SALT_LENGTH = 16

/** AES-GCM 初始向量长度（字节，NIST 推荐 12） */
const IV_LENGTH = 12

/** 允许的图片输出格式 → MIME */
const IMAGE_MIME_BY_FORMAT: Readonly<Record<string, string>> = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    webp: 'image/webp'
}

/** 图片压缩默认最大宽度（像素；仅当 maxWidth 未提供时使用） */
const DEFAULT_IMAGE_MAX_WIDTH = 1_280

/** 图片默认质量（0~1；jpeg/webp 生效） */
const DEFAULT_IMAGE_QUALITY = 0.82

/** base64 结果最小字符限制（防异常大字符串写入） */
const MAX_BASE64_CHARS = 12 * 1024 * 1024

/* ============================================================================
 * 三、依赖解析
 * ========================================================================== */

/** 构造失败结果 */
function fail(code: PluginFileToolErrorCode, error: string): PluginFileToolExecutionResult {
    return { ok: false, code, error }
}

/** 解析默认 IPC invoke（preload 缺失返回 null） */
function resolveDefaultInvoke(): PluginFileInvoke | null {
    if (typeof window === 'undefined') {
        return null
    }
    const bridge = (
        window as unknown as {
            electron?: { ipcRenderer?: { invoke?: PluginFileInvoke } }
        }
    ).electron
    const invoke = bridge?.ipcRenderer?.invoke
    return typeof invoke === 'function' ? invoke.bind(bridge?.ipcRenderer) : null
}

/** 解析默认 WebCrypto（不可用返回 null） */
function resolveDefaultCrypto(): PluginFileCryptoLike | null {
    const cryptoObject = (globalThis as { crypto?: PluginFileCryptoLike }).crypto
    if (cryptoObject === undefined || cryptoObject.subtle === undefined) {
        return null
    }
    if (typeof cryptoObject.getRandomValues !== 'function') {
        return null
    }
    return cryptoObject
}

/** 解析默认 DOM 工厂（非浏览器环境返回 null） */
function resolveDefaultDomFactory(): PluginFileDomFactory | null {
    if (typeof document === 'undefined') {
        return null
    }
    return {
        createImage: () => new Image() as unknown as PluginFileImageLike,
        createCanvas: () => document.createElement('canvas') as unknown as PluginFileCanvasLike
    }
}

/* ============================================================================
 * 四、主进程文件桥封装（AI.EXECUTE_TOOL → plugin-file.read/write）
 * ========================================================================== */

/** 读取工作区文件（主进程文件桥；返回 base64 + mime + bytes） */
async function readWorkspaceFile(
    invoke: PluginFileInvoke,
    relativePath: string
): Promise<
    | { ok: true; dataBase64: string; mimeType: string; bytes: number }
    | { ok: false; code: PluginFileToolErrorCode; error: string }
> {
    let response: unknown
    try {
        response = await invoke(IPC.AI.EXECUTE_TOOL, {
            toolId: 'plugin-file.read',
            input: { path: relativePath }
        })
    } catch (error) {
        return {
            ok: false,
            code: 'READ_FAILED',
            error: `读取文件失败：${error instanceof Error ? error.message : String(error)}`
        }
    }
    if (!response || typeof response !== 'object' || (response as { ok?: unknown }).ok !== true) {
        const failure = response as { code?: unknown; error?: unknown } | null
        return {
            ok: false,
            code:
                typeof failure?.code === 'string'
                    ? (failure.code as AiToolErrorCode)
                    : 'READ_FAILED',
            error:
                typeof failure?.error === 'string' && failure.error.length > 0
                    ? failure.error
                    : '读取文件失败'
        }
    }
    const resultText = (response as { result?: unknown }).result
    if (typeof resultText !== 'string') {
        return { ok: false, code: 'READ_FAILED', error: '读取文件结果格式非法' }
    }
    try {
        const parsed = JSON.parse(resultText) as Record<string, unknown>
        if (
            parsed.ok !== true ||
            typeof parsed.dataBase64 !== 'string' ||
            typeof parsed.mimeType !== 'string' ||
            typeof parsed.bytes !== 'number'
        ) {
            return { ok: false, code: 'READ_FAILED', error: '读取文件结果结构非法' }
        }
        return {
            ok: true,
            dataBase64: parsed.dataBase64,
            mimeType: parsed.mimeType,
            bytes: parsed.bytes
        }
    } catch {
        return { ok: false, code: 'READ_FAILED', error: '读取文件结果不是合法 JSON' }
    }
}

/** 写入工作区文件（主进程文件桥；hidden 写入桥需 approved: true） */
async function writeWorkspaceFile(
    invoke: PluginFileInvoke,
    relativePath: string,
    dataBase64: string
): Promise<
    | { ok: true; bytes: number; created: boolean }
    | { ok: false; code: PluginFileToolErrorCode; error: string }
> {
    if (dataBase64.length > MAX_BASE64_CHARS) {
        return {
            ok: false,
            code: 'FILE_TOO_LARGE',
            error: '输出内容过大（超过 12 MiB base64 上限）'
        }
    }
    let response: unknown
    try {
        response = await invoke(IPC.AI.EXECUTE_TOOL, {
            toolId: 'plugin-file.write',
            input: { path: relativePath, dataBase64 },
            approved: true
        })
    } catch (error) {
        return {
            ok: false,
            code: 'WRITE_FAILED',
            error: `写入文件失败：${error instanceof Error ? error.message : String(error)}`
        }
    }
    if (!response || typeof response !== 'object' || (response as { ok?: unknown }).ok !== true) {
        const failure = response as { code?: unknown; error?: unknown } | null
        return {
            ok: false,
            code:
                typeof failure?.code === 'string'
                    ? (failure.code as AiToolErrorCode)
                    : 'WRITE_FAILED',
            error:
                typeof failure?.error === 'string' && failure.error.length > 0
                    ? failure.error
                    : '写入文件失败'
        }
    }
    const resultText = (response as { result?: unknown }).result
    if (typeof resultText === 'string') {
        try {
            const parsed = JSON.parse(resultText) as Record<string, unknown>
            return {
                ok: true,
                bytes:
                    typeof parsed.bytes === 'number'
                        ? parsed.bytes
                        : (base64ToBytes(dataBase64)?.byteLength ?? 0),
                created: parsed.created === true
            }
        } catch {
            // 结果不是 JSON：仍视为写入成功（主进程已返回 ok=true）
        }
    }
    return { ok: true, bytes: base64ToBytes(dataBase64)?.byteLength ?? 0, created: false }
}

/* ============================================================================
 * 五、加解密（WebCrypto AES-GCM + PBKDF2）
 * ========================================================================== */

/** 加密 envelope（写入输出文件的 JSON 文本） */
interface EncryptionEnvelope {
    format: typeof ENCRYPTION_FORMAT
    algorithm: 'AES-GCM'
    iterations: number
    salt: string
    iv: string
    data: string
}

/** 读取字符串入参（非字符串返回 ''） */
function readStringInput(input: Record<string, unknown>, key: string): string {
    const value = input[key]
    return typeof value === 'string' ? value.trim() : ''
}

/** 派生 AES-GCM 密钥（PBKDF2-SHA256） */
async function deriveAesKey(
    cryptoImpl: PluginFileCryptoLike,
    passphrase: string,
    salt: Uint8Array
): Promise<unknown> {
    const baseKey = await cryptoImpl.subtle.importKey(
        'raw',
        encodeUtf8(passphrase),
        'PBKDF2',
        false,
        ['deriveKey']
    )
    return cryptoImpl.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: AES_KEY_LENGTH },
        false,
        ['encrypt', 'decrypt']
    )
}

/** 加密文本 → envelope JSON 文本 */
async function encryptText(
    cryptoImpl: PluginFileCryptoLike,
    plainText: string,
    passphrase: string
): Promise<string> {
    const salt = new Uint8Array(SALT_LENGTH)
    const iv = new Uint8Array(IV_LENGTH)
    cryptoImpl.getRandomValues(salt)
    cryptoImpl.getRandomValues(iv)
    const key = await deriveAesKey(cryptoImpl, passphrase, salt)
    const cipherBuffer = await cryptoImpl.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        encodeUtf8(plainText)
    )
    const envelope: EncryptionEnvelope = {
        format: ENCRYPTION_FORMAT,
        algorithm: 'AES-GCM',
        iterations: PBKDF2_ITERATIONS,
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv),
        data: bytesToBase64(new Uint8Array(cipherBuffer))
    }
    return JSON.stringify(envelope)
}

/** envelope JSON 文本 → 解密文本 */
async function decryptText(
    cryptoImpl: PluginFileCryptoLike,
    envelopeText: string,
    passphrase: string
): Promise<{ ok: true; plainText: string } | { ok: false; error: string }> {
    let parsed: unknown
    try {
        parsed = JSON.parse(envelopeText)
    } catch {
        return { ok: false, error: '文件不是合法的加密格式（JSON 解析失败）' }
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return { ok: false, error: '文件不是合法的加密格式（结构错误）' }
    }
    const envelope = parsed as Record<string, unknown>
    if (
        envelope.format !== ENCRYPTION_FORMAT ||
        envelope.algorithm !== 'AES-GCM' ||
        typeof envelope.salt !== 'string' ||
        typeof envelope.iv !== 'string' ||
        typeof envelope.data !== 'string'
    ) {
        return { ok: false, error: '文件不是白泽加密文件（格式标记不匹配）' }
    }
    const salt = base64ToBytes(envelope.salt)
    const iv = base64ToBytes(envelope.iv)
    const data = base64ToBytes(envelope.data)
    if (salt === null || iv === null || data === null) {
        return { ok: false, error: '加密文件内容损坏（base64 非法）' }
    }
    try {
        const key = await deriveAesKey(cryptoImpl, passphrase, salt)
        const plainBuffer = await cryptoImpl.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
        return { ok: true, plainText: decodeUtf8(new Uint8Array(plainBuffer)) }
    } catch {
        return { ok: false, error: '解密失败：口令错误或文件已损坏' }
    }
}

/* ============================================================================
 * 六、图片处理（canvas：压缩 / 格式转换）
 * ========================================================================== */

/** 从 data URL 取 base64（非法返回 null） */
function extractBase64FromDataUrl(dataUrl: string): string | null {
    const commaIndex = dataUrl.indexOf(',')
    if (commaIndex < 0) {
        return null
    }
    const header = dataUrl.slice(0, commaIndex)
    if (!header.includes(';base64')) {
        return null
    }
    const payload = dataUrl.slice(commaIndex + 1)
    return payload.length > 0 ? payload : null
}

/** 按 data URL 创建图片（onload/onerror Promise；测试可注入同步触发的替身） */
function loadImage(factory: PluginFileDomFactory, dataUrl: string): Promise<PluginFileImageLike> {
    return new Promise<PluginFileImageLike>((resolve, reject) => {
        const image = factory.createImage()
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('图片解码失败（不支持的图片格式或文件损坏）'))
        image.src = dataUrl
    })
}

/** 读取数值入参（有限数字；缺省 fallback） */
function readNumericInput(input: Record<string, unknown>, key: string, fallback: number): number {
    const value = input[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** 规范化图片质量（0.05~1；非法回落默认值） */
function normalizeQuality(input: Record<string, unknown>): number {
    const quality = readNumericInput(input, 'quality', DEFAULT_IMAGE_QUALITY)
    return Math.min(1, Math.max(0.05, quality))
}

/** 输出格式 → MIME（未知返回 null） */
function resolveImageMime(format: string): string | null {
    return IMAGE_MIME_BY_FORMAT[format.toLowerCase()] ?? null
}

/** 根据输出路径推断图片格式（取扩展名；无有效扩展名回落 png） */
function inferImageFormatFromPath(relativePath: string, fallback: string): string {
    const match = /\.([A-Za-z0-9]+)$/.exec(relativePath)
    const extension = match?.[1]?.toLowerCase() ?? ''
    return IMAGE_MIME_BY_FORMAT[extension] !== undefined ? extension : fallback
}

/** 图片处理参数（压缩 / 格式转换共用） */
interface ImageProcessOptions {
    /** 输出 MIME（png/jpeg/webp） */
    outputMime: string
    /** 质量（0.05~1；png 忽略） */
    quality: number
    /** 最大宽度（像素；0 或负数 = 不缩放） */
    maxWidth: number
}

/** 使用 canvas 处理图片（解码 → 可选缩放 → 重新编码为 data URL） */
async function processImage(
    factory: PluginFileDomFactory,
    imageBase64: string,
    inputMime: string,
    options: ImageProcessOptions
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
    const dataUrl = `data:${inputMime};base64,${imageBase64}`
    let image: PluginFileImageLike
    try {
        image = await loadImage(factory, dataUrl)
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    const sourceWidth = Math.max(1, image.width || 1)
    const sourceHeight = Math.max(1, image.height || 1)
    const targetWidth =
        options.maxWidth > 0 ? Math.min(sourceWidth, Math.round(options.maxWidth)) : sourceWidth
    const targetHeight = Math.max(1, Math.round((sourceHeight * targetWidth) / sourceWidth))
    const canvas = factory.createCanvas()
    canvas.width = targetWidth
    canvas.height = targetHeight
    const context = canvas.getContext('2d')
    if (context === null) {
        return { ok: false, error: '浏览器不支持 canvas 2D 上下文，无法处理图片' }
    }
    context.drawImage(image, 0, 0, targetWidth, targetHeight)
    const processed = canvas.toDataURL(
        options.outputMime,
        options.outputMime === 'image/png' ? undefined : options.quality
    )
    if (typeof processed !== 'string' || !processed.startsWith('data:')) {
        return { ok: false, error: 'canvas 导出图片失败' }
    }
    return { ok: true, dataUrl: processed }
}

/* ============================================================================
 * 七、统一执行入口
 * ========================================================================== */

/** 文本加解密（encrypt / decrypt 共用的 I/O 流程） */
async function runEncryptionTool(
    toolId: 'plugin-file.encrypt' | 'plugin-file.decrypt',
    input: Record<string, unknown>,
    deps: {
        invoke: PluginFileInvoke
        cryptoImpl: PluginFileCryptoLike
    }
): Promise<PluginFileToolExecutionResult> {
    const path = readStringInput(input, 'path')
    const outputPath = readStringInput(input, 'outputPath')
    const passphrase = readStringInput(input, 'passphrase')
    if (path.length === 0 || outputPath.length === 0 || passphrase.length === 0) {
        return fail('INVALID_INPUT', 'path / outputPath / passphrase 均不能为空')
    }
    const read = await readWorkspaceFile(deps.invoke, path)
    if (!read.ok) {
        return fail(read.code, read.error)
    }
    const bytes = base64ToBytes(read.dataBase64)
    if (bytes === null) {
        return fail('INVALID_FILE_CONTENT', '读取到的文件内容不是合法 Base64')
    }
    if (toolId === 'plugin-file.encrypt') {
        let envelopeText: string
        try {
            envelopeText = await encryptText(deps.cryptoImpl, decodeUtf8(bytes), passphrase)
        } catch (error) {
            return fail(
                'CRYPTO_UNAVAILABLE',
                `加密失败：${error instanceof Error ? error.message : String(error)}`
            )
        }
        const write = await writeWorkspaceFile(
            deps.invoke,
            outputPath,
            bytesToBase64(encodeUtf8(envelopeText))
        )
        if (!write.ok) {
            return fail(write.code, write.error)
        }
        return {
            ok: true,
            result: JSON.stringify({
                ok: true,
                toolId,
                inputPath: path,
                outputPath,
                bytes: write.bytes
            })
        }
    }
    // ---------- 解密 ----------
    const decrypted = await decryptText(deps.cryptoImpl, decodeUtf8(bytes), passphrase)
    if (!decrypted.ok) {
        return fail('INVALID_FILE_CONTENT', decrypted.error)
    }
    const write = await writeWorkspaceFile(
        deps.invoke,
        outputPath,
        bytesToBase64(encodeUtf8(decrypted.plainText))
    )
    if (!write.ok) {
        return fail(write.code, write.error)
    }
    return {
        ok: true,
        result: JSON.stringify({
            ok: true,
            toolId,
            inputPath: path,
            outputPath,
            bytes: write.bytes
        })
    }
}

/** 图片压缩 / 格式转换（读取 → canvas → 写盘） */
async function runImageTool(
    toolId: 'plugin-file.image-compress' | 'plugin-file.image-convert',
    input: Record<string, unknown>,
    deps: {
        invoke: PluginFileInvoke
        domFactory: PluginFileDomFactory
    }
): Promise<PluginFileToolExecutionResult> {
    const path = readStringInput(input, 'path')
    const outputPath = readStringInput(input, 'outputPath')
    if (path.length === 0 || outputPath.length === 0) {
        return fail('INVALID_INPUT', 'path / outputPath 不能为空')
    }
    const read = await readWorkspaceFile(deps.invoke, path)
    if (!read.ok) {
        return fail(read.code, read.error)
    }
    if (!read.mimeType.startsWith('image/')) {
        return fail('INVALID_FILE_CONTENT', `输入文件不是图片（MIME：${read.mimeType}）`)
    }
    let outputFormat: string
    if (toolId === 'plugin-file.image-convert') {
        const formatInput = readStringInput(input, 'format').toLowerCase()
        outputFormat =
            formatInput.length > 0 ? formatInput : inferImageFormatFromPath(outputPath, 'png')
    } else {
        outputFormat = inferImageFormatFromPath(outputPath, 'jpeg')
    }
    const outputMime = resolveImageMime(outputFormat)
    if (outputMime === null) {
        return fail('INVALID_INPUT', `不支持的图片输出格式：${outputFormat}（仅 png/jpeg/webp）`)
    }
    const quality = normalizeQuality(input)
    const maxWidth = Math.max(
        0,
        Math.trunc(readNumericInput(input, 'maxWidth', DEFAULT_IMAGE_MAX_WIDTH))
    )
    const processed = await processImage(deps.domFactory, read.dataBase64, read.mimeType, {
        outputMime,
        quality,
        maxWidth
    })
    if (!processed.ok) {
        return fail('CANVAS_UNAVAILABLE', processed.error)
    }
    const processedBase64 = extractBase64FromDataUrl(processed.dataUrl)
    if (processedBase64 === null) {
        return fail('CANVAS_UNAVAILABLE', 'canvas 导出结果不是合法 data URL')
    }
    const write = await writeWorkspaceFile(deps.invoke, outputPath, processedBase64)
    if (!write.ok) {
        return fail(write.code, write.error)
    }
    return {
        ok: true,
        result: JSON.stringify({
            ok: true,
            toolId,
            inputPath: path,
            outputPath,
            outputMime,
            quality,
            bytes: write.bytes
        })
    }
}

/**
 * 执行 P1 文件工具（渲染层桥；调用方必须先完成用户审批）。
 *
 * @param toolId `plugin-file.encrypt` / `decrypt` / `image-compress` / `image-convert`
 * @param input 工具入参（path / outputPath / passphrase / quality / maxWidth / format）
 * @param deps 可注入依赖（生产缺省 window/document/WebCrypto）
 */
export async function executePluginFileTool(
    toolId: string,
    input: Record<string, unknown>,
    deps: PluginFileToolDeps = {}
): Promise<PluginFileToolExecutionResult> {
    const invoke = deps.invoke ?? resolveDefaultInvoke()
    if (invoke === null) {
        return fail('READ_FAILED', '当前环境不可用：受限 IPC invoke 不存在')
    }
    if (toolId === 'plugin-file.encrypt' || toolId === 'plugin-file.decrypt') {
        const cryptoImpl = deps.cryptoImpl ?? resolveDefaultCrypto()
        if (cryptoImpl === null) {
            return fail(
                'CRYPTO_UNAVAILABLE',
                '当前环境不支持 WebCrypto（AES-GCM），无法执行文件加解密'
            )
        }
        return runEncryptionTool(toolId, input, { invoke, cryptoImpl })
    }
    if (toolId === 'plugin-file.image-compress' || toolId === 'plugin-file.image-convert') {
        const domFactory = deps.domFactory ?? resolveDefaultDomFactory()
        if (domFactory === null) {
            return fail('CANVAS_UNAVAILABLE', '当前环境不支持 canvas（非浏览器环境），无法处理图片')
        }
        return runImageTool(toolId, input, { invoke, domFactory })
    }
    return fail('UNSUPPORTED_TOOL', `未知的插件文件工具：${toolId}`)
}

/* ============================================================================
 * 八、审批展示数据（面板确认框使用；口令只显示掩码）
 * ========================================================================== */

/** P1 文件工具审批展示数据（面板拼装确认框；不含口令明文） */
export interface PluginFileToolApprovalPreview {
    /** 操作说明（输入/输出路径） */
    inputPath: string
    outputPath: string
    /** 是否包含口令（展示「口令：******」掩码） */
    hasPassphrase: boolean
    /** 图片参数摘要（quality/maxWidth/format；非图片工具缺省） */
    imageOptions?: Record<string, string>
}

/**
 * 构造 P1 文件工具审批展示数据（口令永不回显明文）。
 *
 * @param input 工具入参
 */
export function buildPluginFileToolApprovalPreview(
    input: Record<string, unknown>
): PluginFileToolApprovalPreview {
    const preview: PluginFileToolApprovalPreview = {
        inputPath: readStringInput(input, 'path'),
        outputPath: readStringInput(input, 'outputPath'),
        hasPassphrase: readStringInput(input, 'passphrase').length > 0
    }
    const imageOptions: Record<string, string> = {}
    if (typeof input.format === 'string' && input.format.trim().length > 0) {
        imageOptions.format = input.format.trim()
    }
    if (typeof input.quality === 'number' && Number.isFinite(input.quality)) {
        imageOptions.quality = String(input.quality)
    }
    if (typeof input.maxWidth === 'number' && Number.isFinite(input.maxWidth)) {
        imageOptions.maxWidth = String(input.maxWidth)
    }
    if (Object.keys(imageOptions).length > 0) {
        preview.imageOptions = imageOptions
    }
    return preview
}

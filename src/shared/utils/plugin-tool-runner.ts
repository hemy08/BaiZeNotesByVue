/**
 * 1.5.8 Wave 3：插件工具通用执行桥 P0 纯函数层（REQ-AG-07）
 *
 * ## 定位
 * 把插件工具（`src/shared/constants/app/plugin-tools-manifest.ts` 中的 38 项浏览器端 Vue 工具）
 * 中**无副作用纯计算**的 15 项实现为跨进程纯函数，供：
 * 1. 主进程 AI 工具执行器（`src/main/ai/plugin-tools.ts`）注册为 `plugin.<runnerId>` 工具；
 * 2. 渲染层降级模式/轨迹 UI 复用同一套工具元数据（名称/描述 i18n key、入参 schema）；
 * 3. 单测直接覆盖（正常/边界/非法输入）。
 *
 * ## 与渲染层 `PluginTools/**\/*-lib.ts` 的关系
 * 渲染层现有 lib 位于 `src/renderer/**`，shared 是**叶子层**（架构测试
 * `tests/architecture/shared-boundary.test.ts` 禁止 shared → renderer 依赖），
 * 因此本文件按「等价语义」重写纯函数（算法口径与 `json-tool-lib.ts` / `base64-lib.ts` /
 * `timestamp-lib.ts` / `word-count-lib.ts` 等一致），不直接 import 渲染层实现。
 *
 * ## 环境依赖注入（保持 shared 无 Node/Electron/DOM 依赖）
 * - 哈希（MD5/SHA-1/SHA-256）：浏览器端无同步 WebCrypto → 由调用方注入
 *   {@link PluginToolHashProvider}。主进程在模块加载时注册 `node:crypto` 实现
 *   （`plugin-tools.ts`）；渲染层不注册，`plugin.hash` 会返回可读失败原因（执行走主进程）。
 * - UUID v4：优先 `globalThis.crypto.getRandomValues`，不可用时退化为 `Math.random`
 *   （UUID 工具仅做标识符生成，不用于安全用途）。
 *
 * ## 统一契约
 * `runPluginTool(toolId, input) => { ok: true; output: string } | { ok: false; error: string }`
 * - `toolId` 为完整 AI 工具 id（`plugin.<runnerId>`，与注册表一致）；
 * - 入参按 {@link PLUGIN_TOOL_RUNNER_DEFINITIONS} 的 schema 严格校验（未知字段/类型/
 *   长度非法一律结构化失败）；
 * - 任何实现异常都收敛为 `{ ok:false, error }`（不抛堆栈，错误文案可读、不含敏感信息）；
 * - 输出为文本（格式化类返回原文，统计/匹配类返回 JSON 字符串）。
 */

/* ============================================================================
 * 一、类型
 * ========================================================================== */

/** 插件工具执行结果（失败为可读原因，不抛异常） */
export type PluginToolRunResult = { ok: true; output: string } | { ok: false; error: string }

/** 入参属性类型（与 AI 工具注册表的 JSON Schema 基础标量一致） */
export type PluginToolInputValueType = 'string' | 'number' | 'boolean'

/** 单个入参属性定义（`descriptionKey` 指向 i18n 描述，模型工具描述与 UI 共用） */
export interface PluginToolInputPropertyDefinition {
    type: PluginToolInputValueType
    /** 入参描述 i18n key（`editorUi.aiAgent.pluginTools.*`） */
    descriptionKey: string
    /** 是否必填 */
    required?: boolean
    /** 字符串长度上限（字符数） */
    maxLength?: number
}

/** 插件工具入参 schema（严格 object；未知字段由 runner 拒绝） */
export interface PluginToolInputSchema {
    type: 'object'
    properties: Record<string, PluginToolInputPropertyDefinition>
    required: string[]
}

/** 单个插件工具的 runner 元数据（AI 工具注册表据此生成 AiToolDefinition） */
export interface PluginToolRunnerDefinition {
    /** 完整 AI 工具 id（`plugin.<runnerId>`，模型 function name 稳定不变） */
    id: string
    /** 短 id（`json-format`；用于轨迹 UI/文档展示） */
    runnerId: string
    /** 工具显示名 i18n key */
    nameKey: string
    /** 工具描述 i18n key（轨迹 UI + 模型工具描述共用） */
    descriptionKey: string
    /** 入参 schema */
    inputSchema: PluginToolInputSchema
}

/** 哈希提供者（主进程注入 `node:crypto`；渲染层不注入 → 执行走主进程） */
export interface PluginToolHashProvider {
    /**
     * 计算哈希（返回十六进制小写字符串）。
     *
     * @param algorithm 算法（'md5' | 'sha1' | 'sha256'）
     * @param data UTF-8 字节
     */
    hash: (algorithm: PluginToolHashAlgorithm, data: Uint8Array) => string
}

/** 支持的哈希算法 */
export type PluginToolHashAlgorithm = 'md5' | 'sha1' | 'sha256'

/* ============================================================================
 * 二、工具元数据（唯一真源：AI 注册表 / i18n / 单测共同消费）
 * ========================================================================== */

/** i18n key 前缀（`editorUi.aiAgent.pluginTools`） */
const PLUGIN_TOOL_I18N_PREFIX = 'editorUi.aiAgent.pluginTools'

/** 入参类型简写构造器 */
function prop(
    type: PluginToolInputValueType,
    descriptionKey: string,
    options: { required?: boolean; maxLength?: number } = {}
): PluginToolInputPropertyDefinition {
    return {
        type,
        descriptionKey,
        ...(options.required === true ? { required: true } : {}),
        ...(typeof options.maxLength === 'number' ? { maxLength: options.maxLength } : {})
    }
}

/** 构造 runner 元数据（统一填充 i18n key 前缀，减少手写重复） */
function buildRunnerDefinition(
    runnerId: string,
    properties: Record<string, PluginToolInputPropertyDefinition>,
    required: string[]
): PluginToolRunnerDefinition {
    const camelKey = runnerId.replace(/-([a-z])/g, (_match, char: string) => char.toUpperCase())
    return {
        id: `plugin.${runnerId}`,
        runnerId,
        nameKey: `${PLUGIN_TOOL_I18N_PREFIX}.${camelKey}.name`,
        descriptionKey: `${PLUGIN_TOOL_I18N_PREFIX}.${camelKey}.description`,
        inputSchema: { type: 'object', properties, required }
    }
}

/** 公共入参描述 key（多个工具复用，减少词典重复） */
const COMMON_DESCRIPTION_KEYS = {
    text: `${PLUGIN_TOOL_I18N_PREFIX}.common.textDescription`,
    delimiter: `${PLUGIN_TOOL_I18N_PREFIX}.common.delimiterDescription`,
    hasHeader: `${PLUGIN_TOOL_I18N_PREFIX}.common.hasHeaderDescription`,
    order: `${PLUGIN_TOOL_I18N_PREFIX}.common.orderDescription`,
    unique: `${PLUGIN_TOOL_I18N_PREFIX}.common.uniqueDescription`,
    caseSensitive: `${PLUGIN_TOOL_I18N_PREFIX}.common.caseSensitiveDescription`,
    trim: `${PLUGIN_TOOL_I18N_PREFIX}.common.trimDescription`,
    urlSafe: `${PLUGIN_TOOL_I18N_PREFIX}.common.urlSafeDescription`,
    separator: `${PLUGIN_TOOL_I18N_PREFIX}.common.separatorDescription`,
    value: `${PLUGIN_TOOL_I18N_PREFIX}.common.valueDescription`,
    unitOptional: `${PLUGIN_TOOL_I18N_PREFIX}.common.unitOptionalDescription`,
    format: `${PLUGIN_TOOL_I18N_PREFIX}.common.formatDescription`,
    count: `${PLUGIN_TOOL_I18N_PREFIX}.common.countDescription`,
    uppercase: `${PLUGIN_TOOL_I18N_PREFIX}.common.uppercaseDescription`,
    braces: `${PLUGIN_TOOL_I18N_PREFIX}.common.bracesDescription`,
    numericValue: `${PLUGIN_TOOL_I18N_PREFIX}.common.numericValueDescription`,
    fromBase: `${PLUGIN_TOOL_I18N_PREFIX}.common.fromBaseDescription`,
    toBase: `${PLUGIN_TOOL_I18N_PREFIX}.common.toBaseDescription`,
    pattern: `${PLUGIN_TOOL_I18N_PREFIX}.common.patternDescription`,
    regexInput: `${PLUGIN_TOOL_I18N_PREFIX}.common.regexInputDescription`,
    flags: `${PLUGIN_TOOL_I18N_PREFIX}.common.flagsDescription`,
    replacement: `${PLUGIN_TOOL_I18N_PREFIX}.common.replacementDescription`
} as const

/** 单行文本入参长度上限（一般文本字段；大文本字段单独放宽） */
const SINGLE_LINE_MAX_CHARS = 512

/** 大文本入参长度上限（格式化/转换类；约 200k 字符，执行后仍会被 8 KiB 截断） */
const LARGE_TEXT_MAX_CHARS = 200_000

/** 工具输出字符上限（防单次工具输出撑爆主进程内存；超出截断并提示） */
export const PLUGIN_TOOL_OUTPUT_MAX_CHARS = 256 * 1024

/** 15 项 P0 纯计算工具元数据（顺序即模型工具列表顺序 / 单测断言顺序） */
export const PLUGIN_TOOL_RUNNER_DEFINITIONS: readonly PluginToolRunnerDefinition[] = [
    buildRunnerDefinition(
        'json-format',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.jsonFormat.modeDescription`, {
                maxLength: 16
            })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'sql-format',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.sqlFormat.modeDescription`, {
                maxLength: 16
            })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'csv-to-html',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            delimiter: prop('string', COMMON_DESCRIPTION_KEYS.delimiter, { maxLength: 2 }),
            hasHeader: prop('boolean', COMMON_DESCRIPTION_KEYS.hasHeader)
        },
        ['text']
    ),
    buildRunnerDefinition(
        'text-fullwidth',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.textFullwidth.modeDescription`, {
                maxLength: 24
            })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'text-case',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.textCase.modeDescription`, {
                maxLength: 24
            })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'line-sort',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            order: prop('string', COMMON_DESCRIPTION_KEYS.order, { maxLength: 8 }),
            unique: prop('boolean', COMMON_DESCRIPTION_KEYS.unique),
            caseSensitive: prop('boolean', COMMON_DESCRIPTION_KEYS.caseSensitive),
            trim: prop('boolean', COMMON_DESCRIPTION_KEYS.trim)
        },
        ['text']
    ),
    buildRunnerDefinition(
        'url-encode',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.urlEncode.modeDescription`, {
                maxLength: 16
            }),
            component: prop('boolean', `${PLUGIN_TOOL_I18N_PREFIX}.urlEncode.componentDescription`)
        },
        ['text']
    ),
    buildRunnerDefinition(
        'base64',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.base64.modeDescription`, {
                maxLength: 16
            }),
            urlSafe: prop('boolean', COMMON_DESCRIPTION_KEYS.urlSafe)
        },
        ['text']
    ),
    buildRunnerDefinition(
        'hex',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.hex.modeDescription`, {
                maxLength: 16
            }),
            separator: prop('string', COMMON_DESCRIPTION_KEYS.separator, { maxLength: 16 })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'timestamp',
        {
            value: prop('string', COMMON_DESCRIPTION_KEYS.value, {
                required: true,
                maxLength: 64
            }),
            direction: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.timestamp.directionDescription`, {
                maxLength: 24
            }),
            unit: prop('string', COMMON_DESCRIPTION_KEYS.unitOptional, { maxLength: 8 }),
            format: prop('string', COMMON_DESCRIPTION_KEYS.format, { maxLength: 16 })
        },
        ['value']
    ),
    buildRunnerDefinition(
        'hash',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            algorithm: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.hash.algorithmDescription`, {
                maxLength: 16
            }),
            encoding: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.hash.encodingDescription`, {
                maxLength: 16
            })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'uuid',
        {
            count: prop('number', COMMON_DESCRIPTION_KEYS.count),
            uppercase: prop('boolean', COMMON_DESCRIPTION_KEYS.uppercase),
            braces: prop('boolean', COMMON_DESCRIPTION_KEYS.braces)
        },
        []
    ),
    buildRunnerDefinition(
        'radix',
        {
            value: prop('string', COMMON_DESCRIPTION_KEYS.numericValue, {
                required: true,
                maxLength: 1_024
            }),
            fromBase: prop('number', COMMON_DESCRIPTION_KEYS.fromBase),
            toBase: prop('number', COMMON_DESCRIPTION_KEYS.toBase)
        },
        ['value']
    ),
    buildRunnerDefinition(
        'text-stats',
        {
            text: prop('string', COMMON_DESCRIPTION_KEYS.text, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            })
        },
        ['text']
    ),
    buildRunnerDefinition(
        'regex-test',
        {
            pattern: prop('string', COMMON_DESCRIPTION_KEYS.pattern, {
                required: true,
                maxLength: SINGLE_LINE_MAX_CHARS
            }),
            input: prop('string', COMMON_DESCRIPTION_KEYS.regexInput, {
                required: true,
                maxLength: LARGE_TEXT_MAX_CHARS
            }),
            flags: prop('string', COMMON_DESCRIPTION_KEYS.flags, { maxLength: 16 }),
            mode: prop('string', `${PLUGIN_TOOL_I18N_PREFIX}.regexTest.modeDescription`, {
                maxLength: 16
            }),
            replacement: prop('string', COMMON_DESCRIPTION_KEYS.replacement, {
                maxLength: LARGE_TEXT_MAX_CHARS
            })
        },
        ['pattern', 'input']
    )
]

/** 全部 P0 runner 工具 id（`plugin.<runnerId>`；注册表/测试断言共用） */
export const PLUGIN_TOOL_RUNNER_IDS: readonly string[] = PLUGIN_TOOL_RUNNER_DEFINITIONS.map(
    (definition) => definition.id
)

/** 按完整 AI 工具 id 查 runner 元数据（未登记返回 undefined） */
export function getPluginToolRunnerDefinition(
    toolId: unknown
): PluginToolRunnerDefinition | undefined {
    if (typeof toolId !== 'string' || toolId.length === 0) {
        return undefined
    }
    return PLUGIN_TOOL_RUNNER_DEFINITIONS.find((definition) => definition.id === toolId)
}

/** 是否为已登记的 P0 插件工具 id */
export function isPluginToolRunnerId(toolId: unknown): boolean {
    return getPluginToolRunnerDefinition(toolId) !== undefined
}

/* ============================================================================
 * 三、环境能力注入（哈希提供者）
 * ========================================================================== */

/** 当前哈希提供者（null = 未注册；主进程在模块加载时注册） */
let hashProvider: PluginToolHashProvider | null = null

/**
 * 注册/清除哈希提供者（主进程注册 `node:crypto` 实现；渲染层不注册）。
 *
 * @param provider 提供者（传 null 清除，供单测隔离）
 */
export function setPluginToolHashProvider(provider: PluginToolHashProvider | null): void {
    hashProvider = provider
}

/** 读取当前哈希提供者（null = 未注册；单测断言用） */
export function getPluginToolHashProvider(): PluginToolHashProvider | null {
    return hashProvider
}

/* ============================================================================
 * 四、编码工具（UTF-8 / Base64 / Hex；不依赖 Buffer/btoa，浏览器/Node 通用）
 * ========================================================================== */

/** Base64 标准字母表 */
const BASE64_STANDARD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Base64 URL 安全字母表（`-` / `_` 替代 `+` / `/`） */
const BASE64_URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** 文本 → UTF-8 字节（TextEncoder 在浏览器/Node 均可用；缺失时手工编码） */
export function encodeUtf8(text: string): Uint8Array {
    if (typeof TextEncoder === 'function') {
        return new TextEncoder().encode(text)
    }
    // 兜底（理论上 TextEncoder 恒可用）：手工 UTF-8 编码
    const bytes: number[] = []
    for (let index = 0; index < text.length; index += 1) {
        const codePoint = text.codePointAt(index) ?? 0
        if (codePoint > 0xffff) {
            index += 1
        }
        if (codePoint < 0x80) {
            bytes.push(codePoint)
        } else if (codePoint < 0x800) {
            bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f))
        } else if (codePoint < 0x10000) {
            bytes.push(
                0xe0 | (codePoint >> 12),
                0x80 | ((codePoint >> 6) & 0x3f),
                0x80 | (codePoint & 0x3f)
            )
        } else {
            bytes.push(
                0xf0 | (codePoint >> 18),
                0x80 | ((codePoint >> 12) & 0x3f),
                0x80 | ((codePoint >> 6) & 0x3f),
                0x80 | (codePoint & 0x3f)
            )
        }
    }
    return new Uint8Array(bytes)
}

/** UTF-8 字节 → 文本（`fatal=false`：非法字节替换为 U+FFFD，不抛异常） */
export function decodeUtf8(bytes: Uint8Array): string {
    if (typeof TextDecoder === 'function') {
        try {
            return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
        } catch {
            // 极端环境（TextDecoder 参数不支持）回退手工解码
        }
    }
    let result = ''
    for (let index = 0; index < bytes.length;) {
        const first = bytes[index]
        if (first < 0x80) {
            result += String.fromCharCode(first)
            index += 1
            continue
        }
        let codePoint = 0xfffd
        let length = 1
        if ((first & 0xe0) === 0xc0 && index + 1 < bytes.length) {
            codePoint = ((first & 0x1f) << 6) | (bytes[index + 1] & 0x3f)
            length = 2
        } else if ((first & 0xf0) === 0xe0 && index + 2 < bytes.length) {
            codePoint =
                ((first & 0x0f) << 12) |
                ((bytes[index + 1] & 0x3f) << 6) |
                (bytes[index + 2] & 0x3f)
            length = 3
        } else if ((first & 0xf8) === 0xf0 && index + 3 < bytes.length) {
            codePoint =
                ((first & 0x07) << 18) |
                ((bytes[index + 1] & 0x3f) << 12) |
                ((bytes[index + 2] & 0x3f) << 6) |
                (bytes[index + 3] & 0x3f)
            length = 4
        }
        result += String.fromCodePoint(codePoint)
        index += length
    }
    return result
}

/** UTF-8 字节 → Base64（标准/URL 安全；无填充差异：URL 安全仍保留 `=` 由调用方决定） */
export function bytesToBase64(bytes: Uint8Array, urlSafe = false): string {
    const alphabet = urlSafe ? BASE64_URL_ALPHABET : BASE64_STANDARD_ALPHABET
    let result = ''
    for (let index = 0; index < bytes.length; index += 3) {
        const byte1 = bytes[index]
        const byte2 = index + 1 < bytes.length ? bytes[index + 1] : 0
        const byte3 = index + 2 < bytes.length ? bytes[index + 2] : 0
        const chunk = (byte1 << 16) | (byte2 << 8) | byte3
        result += alphabet[(chunk >> 18) & 0x3f]
        result += alphabet[(chunk >> 12) & 0x3f]
        result += index + 1 < bytes.length ? alphabet[(chunk >> 6) & 0x3f] : '='
        result += index + 2 < bytes.length ? alphabet[chunk & 0x3f] : '='
    }
    return result
}

/**
 * Base64 → 字节（兼容标准/URL 安全字母表，忽略空白与 `=` 填充）。
 *
 * @returns 成功返回字节；非法字符/非法长度返回 null（调用方转可读错误）
 */
export function base64ToBytes(text: string): Uint8Array | null {
    const normalized = text.replace(/[\s=]+/g, '')
    if (normalized.length === 0) {
        return new Uint8Array(0)
    }
    if (/[^A-Za-z0-9+/\-_]/.test(normalized)) {
        return null
    }
    const lookup = new Map<string, number>()
    for (let index = 0; index < BASE64_STANDARD_ALPHABET.length; index += 1) {
        lookup.set(BASE64_STANDARD_ALPHABET[index], index)
        lookup.set(BASE64_URL_ALPHABET[index], index)
    }
    // 4 字符 → 3 字节；长度 1 或模 4 为 1 的输入非法
    if (normalized.length % 4 === 1) {
        return null
    }
    const out: number[] = []
    for (let index = 0; index < normalized.length; index += 4) {
        const char1 = lookup.get(normalized[index])
        const char2 = index + 1 < normalized.length ? lookup.get(normalized[index + 1]) : 0
        const char3 = index + 2 < normalized.length ? lookup.get(normalized[index + 2]) : undefined
        const char4 = index + 3 < normalized.length ? lookup.get(normalized[index + 3]) : undefined
        if (char1 === undefined || char2 === undefined) {
            return null
        }
        const chunk = (char1 << 18) | (char2 << 12) | ((char3 ?? 0) << 6) | (char4 ?? 0)
        out.push((chunk >> 16) & 0xff)
        if (char3 !== undefined) {
            out.push((chunk >> 8) & 0xff)
        }
        if (char4 !== undefined) {
            out.push(chunk & 0xff)
        }
    }
    return new Uint8Array(out)
}

/** UTF-8 文本 → Base64 */
export function encodeBase64Text(text: string, urlSafe = false): string {
    return bytesToBase64(encodeUtf8(text), urlSafe)
}

/**
 * Base64 → UTF-8 文本。
 *
 * @returns 成功返回文本；Base64 非法返回 null
 */
export function decodeBase64Text(text: string): string | null {
    const bytes = base64ToBytes(text)
    return bytes === null ? null : decodeUtf8(bytes)
}

/** 字节 → 十六进制（小写；可选空格分隔） */
export function bytesToHex(bytes: Uint8Array, separator = ''): string {
    const parts: string[] = []
    for (const byte of bytes) {
        parts.push(byte.toString(16).padStart(2, '0'))
    }
    return parts.join(separator)
}

/**
 * 十六进制 → 字节（忽略空白/分隔符）。
 *
 * @returns 成功返回字节；非法字符/奇数长度返回 null
 */
export function hexToBytes(text: string): Uint8Array | null {
    const normalized = text.replace(/[\s:,-]+/g, '')
    if (normalized.length % 2 !== 0) {
        return null
    }
    if (/[^0-9a-fA-F]/.test(normalized)) {
        return null
    }
    const bytes = new Uint8Array(normalized.length / 2)
    for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Number.parseInt(normalized.slice(index * 2, index * 2 + 2), 16)
    }
    return bytes
}

/* ============================================================================
 * 五、入参校验（严格 schema：未知字段/类型/长度/必填）
 * ========================================================================== */

/** 是否为普通对象（排除 null/数组） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 按 runner 元数据校验入参。
 *
 * @param definition runner 元数据
 * @param rawInput 原始入参
 * @returns 成功返回规范化入参（仅 schema 内字段）；失败返回可读原因
 */
export function validatePluginToolInput(
    definition: PluginToolRunnerDefinition,
    rawInput: unknown
): { ok: true; input: Record<string, unknown> } | { ok: false; error: string } {
    if (rawInput === undefined || rawInput === null) {
        rawInput = {}
    }
    if (!isPlainObject(rawInput)) {
        return { ok: false, error: `工具「${definition.id}」入参必须是 JSON 对象` }
    }
    const properties = definition.inputSchema.properties
    const unknownKeys = Object.keys(rawInput).filter((key) => properties[key] === undefined)
    if (unknownKeys.length > 0) {
        return { ok: false, error: `不支持的工具入参字段：${unknownKeys.join('、')}` }
    }
    const input: Record<string, unknown> = {}
    for (const [name, property] of Object.entries(properties)) {
        const value = rawInput[name]
        const required =
            property.required === true || definition.inputSchema.required.includes(name)
        if (value === undefined || value === null) {
            if (required) {
                return { ok: false, error: `缺少必填入参：${name}` }
            }
            continue
        }
        if (property.type === 'string') {
            if (typeof value !== 'string') {
                return { ok: false, error: `入参 ${name} 必须是字符串` }
            }
            if (value.includes('\u0000')) {
                return { ok: false, error: `入参 ${name} 不能包含 NUL 字符` }
            }
            if (typeof property.maxLength === 'number' && value.length > property.maxLength) {
                return {
                    ok: false,
                    error: `入参 ${name} 长度不能超过 ${property.maxLength} 个字符（当前 ${value.length}）`
                }
            }
            input[name] = value
            continue
        }
        if (property.type === 'number') {
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                return { ok: false, error: `入参 ${name} 必须是有限数字` }
            }
            input[name] = value
            continue
        }
        if (typeof value !== 'boolean') {
            return { ok: false, error: `入参 ${name} 必须是布尔值` }
        }
        input[name] = value
    }
    return { ok: true, input }
}

/* ============================================================================
 * 六、通用小工具（结果上限 / 枚举读取）
 * ========================================================================== */

/** 截断工具输出（超过上限追加提示，防超大文本进入 IPC/日志） */
export function clampPluginToolOutput(output: string): string {
    if (output.length <= PLUGIN_TOOL_OUTPUT_MAX_CHARS) {
        return output
    }
    return (
        output.slice(0, PLUGIN_TOOL_OUTPUT_MAX_CHARS) +
        `\n…（输出已截断：原始 ${output.length} 字符，仅保留前 ${PLUGIN_TOOL_OUTPUT_MAX_CHARS} 字符）`
    )
}

/** 读取字符串枚举入参（缺省 fallback；非法值返回 null 由调用方报错） */
function readEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T | null {
    if (value === undefined || value === null || value === '') {
        return fallback
    }
    if (typeof value !== 'string' || !allowed.includes(value as T)) {
        return null
    }
    return value as T
}

/** 读取布尔入参（缺省 false） */
function readBoolean(value: unknown, fallback = false): boolean {
    return typeof value === 'boolean' ? value : fallback
}

/** 读取整数入参并钳制到 [min, max]（非法/缺省取 fallback） */
function readClampedInteger(value: unknown, fallback: number, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return fallback
    }
    return Math.min(max, Math.max(min, Math.trunc(value)))
}

/* ============================================================================
 * 七、15 项工具实现
 * ========================================================================== */

/** JSON 解析错误 → 含行列的可读信息 */
function describeJsonParseError(input: string, error: unknown): string {
    const message = error instanceof Error ? error.message : String(error)
    const positionMatch = /at position (\d+)/.exec(message)
    if (positionMatch) {
        const index = Number(positionMatch[1])
        const before = input.slice(0, index)
        const line = before.split('\n').length
        const column = index - (before.lastIndexOf('\n') + 1) + 1
        return `${message}（第 ${line} 行，第 ${column} 列）`
    }
    return message
}

/** `plugin.json-format`：格式化 / 压缩 / 校验 */
function runJsonFormat(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['format', 'minify', 'validate'] as const, 'format')
    if (mode === null) {
        throw new Error('mode 仅支持 format / minify / validate')
    }
    if (mode === 'validate') {
        try {
            const parsed = JSON.parse(text) as unknown
            const kind =
                parsed === null
                    ? 'null'
                    : Array.isArray(parsed)
                      ? `数组（${parsed.length} 项）`
                      : typeof parsed === 'object'
                        ? `对象（${Object.keys(parsed as Record<string, unknown>).length} 个键）`
                        : typeof parsed
            return `JSON 有效：${kind}`
        } catch (error) {
            return `JSON 无效：${describeJsonParseError(text, error)}`
        }
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch (error) {
        throw new Error(`JSON 解析失败：${describeJsonParseError(text, error)}`, { cause: error })
    }
    return mode === 'minify' ? JSON.stringify(parsed) : JSON.stringify(parsed, null, 2)
}

/** SQL 主要子句关键字（格式化时换行 + 左对齐） */
const SQL_MAJOR_KEYWORDS = [
    'SELECT',
    'FROM',
    'WHERE',
    'GROUP BY',
    'ORDER BY',
    'HAVING',
    'LIMIT',
    'OFFSET',
    'INSERT INTO',
    'VALUES',
    'UPDATE',
    'SET',
    'DELETE FROM',
    'CREATE TABLE',
    'ALTER TABLE',
    'DROP TABLE',
    'LEFT JOIN',
    'RIGHT JOIN',
    'INNER JOIN',
    'OUTER JOIN',
    'FULL JOIN',
    'JOIN',
    'UNION',
    'UNION ALL'
] as const

/** SQL 关键字全集（用于关键字大写；包含子句关键字与常用谓词） */
const SQL_KEYWORDS = new Set<string>([
    ...SQL_MAJOR_KEYWORDS,
    'AND',
    'OR',
    'NOT',
    'NULL',
    'IS',
    'IN',
    'LIKE',
    'BETWEEN',
    'AS',
    'ON',
    'ASC',
    'DESC',
    'DISTINCT',
    'COUNT',
    'SUM',
    'AVG',
    'MIN',
    'MAX',
    'CASE',
    'WHEN',
    'THEN',
    'ELSE',
    'END',
    'EXISTS',
    'HAVING',
    'PRIMARY KEY',
    'FOREIGN KEY',
    'DEFAULT',
    'INT',
    'INTEGER',
    'VARCHAR',
    'TEXT',
    'BOOLEAN',
    'DATE',
    'DATETIME',
    'TIMESTAMP'
])

/** SQL 词法切分（字符串/反引号/注释保留原文，其余按空白与符号切分） */
function tokenizeSql(text: string): Array<{ text: string; quoted: boolean }> {
    const tokens: Array<{ text: string; quoted: boolean }> = []
    let buffer = ''
    const flush = (): void => {
        if (buffer.length > 0) {
            tokens.push({ text: buffer, quoted: false })
            buffer = ''
        }
    }
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index]
        // 单引号/双引号字符串：整段保留（内部大写转换不生效）
        if (char === "'" || char === '"' || char === '`') {
            flush()
            const quote = char
            let quoted = char
            index += 1
            while (index < text.length) {
                quoted += text[index]
                if (text[index] === quote) {
                    // 连续两个引号视为转义（'' 或 ""）
                    if (text[index + 1] === quote) {
                        quoted += text[index + 1]
                        index += 2
                        continue
                    }
                    break
                }
                index += 1
            }
            tokens.push({ text: quoted, quoted: true })
            continue
        }
        // 行注释：-- 到行尾
        if (char === '-' && text[index + 1] === '-') {
            flush()
            const lineEnd = text.indexOf('\n', index)
            const end = lineEnd === -1 ? text.length : lineEnd
            tokens.push({ text: text.slice(index, end), quoted: true })
            index = end - 1
            continue
        }
        if (char === '\r' || char === '\n') {
            flush()
            continue
        }
        if (/\s/.test(char)) {
            flush()
            continue
        }
        if (/[(),;]/.test(char)) {
            flush()
            tokens.push({ text: char, quoted: false })
            continue
        }
        buffer += char
    }
    flush()
    return tokens
}

/** `plugin.sql-format`：关键字大写 + 主要子句换行 + 简单缩进 */
function runSqlFormat(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['format', 'uppercase'] as const, 'format')
    if (mode === null) {
        throw new Error('mode 仅支持 format / uppercase')
    }
    const tokens = tokenizeSql(text)
    const normalized: string[] = []
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index]
        if (token.quoted) {
            normalized.push(token.text)
            continue
        }
        const keyword = token.text.toUpperCase()
        // 双词子句（GROUP BY / ORDER BY / INSERT INTO ...）：合并识别
        if (index + 1 < tokens.length && !tokens[index + 1].quoted) {
            const nextKeyword = tokens[index + 1].text.toUpperCase()
            const combined = `${keyword} ${nextKeyword}`
            if (
                combined === 'GROUP BY' ||
                combined === 'ORDER BY' ||
                combined === 'UNION ALL' ||
                combined === 'LEFT JOIN' ||
                combined === 'RIGHT JOIN' ||
                combined === 'INNER JOIN' ||
                combined === 'OUTER JOIN' ||
                combined === 'FULL JOIN' ||
                combined === 'INSERT INTO' ||
                combined === 'DELETE FROM' ||
                combined === 'CREATE TABLE' ||
                combined === 'ALTER TABLE' ||
                combined === 'DROP TABLE' ||
                combined === 'PRIMARY KEY' ||
                combined === 'FOREIGN KEY'
            ) {
                normalized.push(combined)
                index += 1
                continue
            }
        }
        normalized.push(SQL_KEYWORDS.has(keyword) ? keyword : token.text)
    }
    if (mode === 'uppercase') {
        return normalized.join(' ')
    }
    // 格式化：主要子句前换行；括号内不换行；AND/OR 缩进两格换行
    const majorSet = new Set<string>(SQL_MAJOR_KEYWORDS)
    let depth = 0
    let result = ''
    for (let index = 0; index < normalized.length; index += 1) {
        const token = normalized[index]
        if (token === '(') {
            depth += 1
            result = `${result.trimEnd()} (`
            continue
        }
        if (token === ')') {
            depth = Math.max(0, depth - 1)
            result = `${result.trimEnd()}) `
            continue
        }
        if (token === ',') {
            result = `${result.trimEnd()}, `
            continue
        }
        if (token === ';') {
            result = `${result.trimEnd()};\n`
            continue
        }
        const isMajor = depth === 0 && majorSet.has(token)
        const isAndOr = depth === 0 && (token === 'AND' || token === 'OR')
        if (result.length === 0) {
            result = token
            continue
        }
        if (isMajor) {
            result = `${result.trimEnd()}\n${token}`
        } else if (isAndOr) {
            result = `${result.trimEnd()}\n  ${token}`
        } else {
            result = `${result.trimEnd()} ${token}`
        }
    }
    return result.replace(/\n{3,}/g, '\n\n').trim()
}

/** CSV 解析（RFC 4180 简化：支持引号包裹与 `""` 转义；行分隔 CRLF/LF） */
export function parseCsvRows(text: string, delimiter = ','): string[][] {
    const rows: string[][] = []
    let row: string[] = []
    let cell = ''
    let inQuotes = false
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index]
        if (inQuotes) {
            if (char === '"') {
                if (text[index + 1] === '"') {
                    cell += '"'
                    index += 1
                } else {
                    inQuotes = false
                }
                continue
            }
            cell += char
            continue
        }
        if (char === '"') {
            inQuotes = true
            continue
        }
        if (char === delimiter) {
            row.push(cell)
            cell = ''
            continue
        }
        if (char === '\n' || char === '\r') {
            if (char === '\r' && text[index + 1] === '\n') {
                index += 1
            }
            row.push(cell)
            rows.push(row)
            row = []
            cell = ''
            continue
        }
        cell += char
    }
    // 最后一行（无结尾换行）
    if (cell.length > 0 || row.length > 0) {
        row.push(cell)
        rows.push(row)
    }
    return rows.filter((cells) => cells.some((value) => value.length > 0))
}

/** HTML 转义（文本节点/属性通用五个实体） */
function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/** `plugin.csv-to-html`：CSV → HTML 表格 */
function runCsvToHtml(input: Record<string, unknown>): string {
    const text = input.text as string
    const delimiter =
        typeof input.delimiter === 'string' && input.delimiter.length > 0 ? input.delimiter[0] : ','
    if (delimiter === '\n' || delimiter === '\r' || delimiter === '"') {
        throw new Error('分隔符不能是换行或双引号')
    }
    const hasHeader = readBoolean(input.hasHeader, true)
    const rows = parseCsvRows(text, delimiter)
    if (rows.length === 0) {
        throw new Error('CSV 内容为空：没有可转换的数据行')
    }
    const columnCount = Math.max(...rows.map((cells) => cells.length))
    const pad = (cells: string[]): string[] => {
        const copy = [...cells]
        while (copy.length < columnCount) {
            copy.push('')
        }
        return copy
    }
    const bodyRows = hasHeader ? rows.slice(1) : rows
    const headRow = hasHeader ? rows[0] : null
    const lines = ['<table>']
    if (headRow !== null) {
        lines.push('  <thead>')
        lines.push(
            `    <tr>${pad(headRow)
                .map((cell) => `<th>${escapeHtml(cell)}</th>`)
                .join('')}</tr>`
        )
        lines.push('  </thead>')
    }
    lines.push('  <tbody>')
    for (const cells of bodyRows) {
        lines.push(
            `    <tr>${pad(cells)
                .map((cell) => `<td>${escapeHtml(cell)}</td>`)
                .join('')}</tr>`
        )
    }
    lines.push('  </tbody>')
    lines.push('</table>')
    return lines.join('\n')
}

/** 全角/半角互转（ASCII 0x21-0x7E ↔ U+FF01-FF5E；空格 ↔ U+3000） */
function runTextFullwidth(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['to-fullwidth', 'to-halfwidth'] as const, 'to-fullwidth')
    if (mode === null) {
        throw new Error('mode 仅支持 to-fullwidth / to-halfwidth')
    }
    let result = ''
    for (const char of text) {
        const code = char.codePointAt(0) ?? 0
        if (mode === 'to-fullwidth') {
            if (code === 0x20) {
                result += '\u3000'
            } else if (code >= 0x21 && code <= 0x7e) {
                result += String.fromCodePoint(code + 0xfee0)
            } else {
                result += char
            }
        } else if (code === 0x3000) {
            result += ' '
        } else if (code >= 0xff01 && code <= 0xff5e) {
            result += String.fromCodePoint(code - 0xfee0)
        } else {
            result += char
        }
    }
    return result
}

/** `plugin.text-case`：大小写/首字母转换 */
function runTextCase(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['upper', 'lower', 'title', 'sentence'] as const, 'upper')
    if (mode === null) {
        throw new Error('mode 仅支持 upper / lower / title / sentence')
    }
    if (mode === 'upper') {
        return text.toUpperCase()
    }
    if (mode === 'lower') {
        return text.toLowerCase()
    }
    if (mode === 'title') {
        return text.replace(/(^|[\s\-_])(\S)/g, (_match, prefix: string, char: string) => {
            return `${prefix}${char.toUpperCase()}`
        })
    }
    // sentence：整体小写后首字母大写（按句号/问号/感叹号/换行分句）
    const lower = text.toLowerCase()
    return lower.replace(/(^|[.!?\n]\s*)([a-z])/g, (_match, prefix: string, char: string) => {
        return `${prefix}${char.toUpperCase()}`
    })
}

/** `plugin.line-sort`：行排序 / 去重 */
function runLineSort(input: Record<string, unknown>): string {
    const text = input.text as string
    const order = readEnum(input.order, ['asc', 'desc'] as const, 'asc')
    if (order === null) {
        throw new Error('order 仅支持 asc / desc')
    }
    const unique = readBoolean(input.unique, false)
    const caseSensitive = readBoolean(input.caseSensitive, true)
    const shouldTrim = readBoolean(input.trim, false)
    const hadTrailingNewline = /\r?\n$/.test(text)
    let lines = text.split(/\r?\n/)
    if (hadTrailingNewline) {
        lines = lines.slice(0, -1)
    }
    if (shouldTrim) {
        lines = lines.map((line) => line.trim())
    }
    if (unique) {
        const seen = new Set<string>()
        lines = lines.filter((line) => {
            const key = caseSensitive ? line : line.toLowerCase()
            if (seen.has(key)) {
                return false
            }
            seen.add(key)
            return true
        })
    }
    lines.sort((left, right) => {
        const a = caseSensitive ? left : left.toLowerCase()
        const b = caseSensitive ? right : right.toLowerCase()
        const compared = a < b ? -1 : a > b ? 1 : 0
        return order === 'desc' ? -compared : compared
    })
    const joined = lines.join('\n')
    return hadTrailingNewline ? `${joined}\n` : joined
}

/** `plugin.url-encode`：URL 编码/解码 */
function runUrlEncode(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['encode', 'decode'] as const, 'encode')
    if (mode === null) {
        throw new Error('mode 仅支持 encode / decode')
    }
    const useComponent = readBoolean(input.component, true)
    try {
        if (mode === 'encode') {
            return useComponent ? encodeURIComponent(text) : encodeURI(text)
        }
        return useComponent ? decodeURIComponent(text) : decodeURI(text)
    } catch (error) {
        throw new Error(
            `${mode === 'encode' ? '编码' : '解码'}失败：${
                error instanceof Error ? error.message : String(error)
            }`,
            { cause: error }
        )
    }
}

/** `plugin.base64`：文本 ↔ Base64（UTF-8；支持 URL 安全） */
function runBase64(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['encode', 'decode'] as const, 'encode')
    if (mode === null) {
        throw new Error('mode 仅支持 encode / decode')
    }
    const urlSafe = readBoolean(input.urlSafe, false)
    if (mode === 'encode') {
        return encodeBase64Text(text, urlSafe)
    }
    const decoded = decodeBase64Text(text)
    if (decoded === null) {
        throw new Error('Base64 解码失败：输入包含非法字符或填充长度不合法')
    }
    return decoded
}

/** `plugin.hex`：文本 ↔ Hex（UTF-8） */
function runHex(input: Record<string, unknown>): string {
    const text = input.text as string
    const mode = readEnum(input.mode, ['encode', 'decode'] as const, 'encode')
    if (mode === null) {
        throw new Error('mode 仅支持 encode / decode')
    }
    const separatorMode = readEnum(input.separator, ['none', 'space'] as const, 'none')
    if (separatorMode === null) {
        throw new Error('separator 仅支持 none / space')
    }
    if (mode === 'encode') {
        return bytesToHex(encodeUtf8(text), separatorMode === 'space' ? ' ' : '')
    }
    const bytes = hexToBytes(text)
    if (bytes === null) {
        throw new Error('Hex 解码失败：输入必须是偶数长度的十六进制字符串')
    }
    return decodeUtf8(bytes)
}

/** 时间戳单位归一化（'s' 秒 / 'ms' 毫秒） */
function readTimestampUnit(value: unknown, numericValue: number): 's' | 'ms' {
    if (value === 's' || value === 'ms') {
        return value
    }
    // 缺省自动判断：10 位及以下按秒（Unix 秒），更长按毫秒
    return String(Math.trunc(Math.abs(numericValue))).length <= 10 ? 's' : 'ms'
}

/** 本地时间格式化（`YYYY-MM-DD HH:mm:ss`，零填充） */
function formatLocalDateTime(date: Date): string {
    const pad = (value: number): string => String(value).padStart(2, '0')
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    )
}

/** `plugin.timestamp`：时间戳 ↔ 日期 */
function runTimestamp(input: Record<string, unknown>): string {
    const rawValue = String(input.value)
    const direction = readEnum(input.direction, ['to-date', 'to-timestamp'] as const, 'to-date')
    if (direction === null) {
        throw new Error('direction 仅支持 to-date / to-timestamp')
    }
    const format = readEnum(input.format, ['iso', 'local'] as const, 'iso')
    if (format === null) {
        throw new Error('format 仅支持 iso / local')
    }
    if (direction === 'to-date') {
        if (!/^-?\d+$/.test(rawValue.trim())) {
            throw new Error('时间戳必须是整数（Unix 秒或毫秒）')
        }
        const numeric = Number(rawValue.trim())
        const unit = readTimestampUnit(input.unit, numeric)
        const date = new Date(unit === 's' ? numeric * 1000 : numeric)
        if (Number.isNaN(date.getTime())) {
            throw new Error('时间戳超出可表示范围')
        }
        return format === 'iso' ? date.toISOString() : formatLocalDateTime(date)
    }
    const trimmed = rawValue.trim()
    if (trimmed.length === 0) {
        throw new Error('日期文本不能为空')
    }
    const parsed = /^-?\d+$/.test(trimmed) ? Number(trimmed) : Date.parse(trimmed)
    if (!Number.isFinite(parsed)) {
        throw new Error('无法解析日期：请使用 ISO 日期（如 2026-11-29T10:00:00Z）或纯数字时间戳')
    }
    const unit = input.unit === 's' || input.unit === 'ms' ? input.unit : 'ms'
    return String(unit === 's' ? Math.floor(parsed / 1000) : parsed)
}

/** `plugin.hash`：MD5 / SHA-1 / SHA-256（需注入哈希提供者） */
function runHash(input: Record<string, unknown>): string {
    const text = input.text as string
    const algorithm = readEnum(input.algorithm, ['md5', 'sha1', 'sha256'] as const, 'sha256')
    if (algorithm === null) {
        throw new Error('algorithm 仅支持 md5 / sha1 / sha256')
    }
    const encoding = readEnum(input.encoding, ['hex', 'base64'] as const, 'hex')
    if (encoding === null) {
        throw new Error('encoding 仅支持 hex / base64')
    }
    if (hashProvider === null) {
        throw new Error(
            '哈希算法不可用：当前运行环境未注册哈希提供者（浏览器端无同步 WebCrypto，该工具执行走主进程）'
        )
    }
    const hexDigest = hashProvider.hash(algorithm, encodeUtf8(text))
    if (!/^[0-9a-fA-F]+$/.test(hexDigest)) {
        throw new Error('哈希提供者返回了非法结果（期望十六进制字符串）')
    }
    if (encoding === 'hex') {
        return hexDigest.toLowerCase()
    }
    const bytes = hexToBytes(hexDigest)
    if (bytes === null) {
        throw new Error('哈希提供者返回了非法结果（期望偶数长度十六进制字符串）')
    }
    return bytesToBase64(bytes)
}

/** UUID v4 随机字节（优先 WebCrypto；不可用时退化为 Math.random） */
function randomUuidBytes(): Uint8Array {
    const bytes = new Uint8Array(16)
    const cryptoObject = (
        globalThis as {
            crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array }
        }
    ).crypto
    if (typeof cryptoObject?.getRandomValues === 'function') {
        cryptoObject.getRandomValues(bytes)
        return bytes
    }
    for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = Math.floor(Math.random() * 256)
    }
    return bytes
}

/** 生成一个 UUID v4（RFC 4122 变体） */
export function generateUuidV4(): string {
    const bytes = randomUuidBytes()
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = bytesToHex(bytes)
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** `plugin.uuid`：生成 UUID v4（1~50 个） */
function runUuid(input: Record<string, unknown>): string {
    const count = readClampedInteger(input.count, 1, 1, 50)
    const uppercase = readBoolean(input.uppercase, false)
    const braces = readBoolean(input.braces, false)
    const values: string[] = []
    for (let index = 0; index < count; index += 1) {
        let value = generateUuidV4()
        if (uppercase) {
            value = value.toUpperCase()
        }
        values.push(braces ? `{${value}}` : value)
    }
    return values.join('\n')
}

/** 数字字符 → 数值（0-9 a-z；非法返回 -1） */
function digitValue(char: string): number {
    const code = char.charCodeAt(0)
    if (code >= 48 && code <= 57) {
        return code - 48
    }
    if (code >= 97 && code <= 122) {
        return code - 87
    }
    if (code >= 65 && code <= 90) {
        return code - 55
    }
    return -1
}

/** `plugin.radix`：任意进制（2~36）转换；支持大整数（BigInt 语义） */
function runRadix(input: Record<string, unknown>): string {
    const rawValue = String(input.value).trim()
    const fromBase = readClampedInteger(input.fromBase, 10, 2, 36)
    const toBase = readClampedInteger(input.toBase, 16, 2, 36)
    if (!/^-?[0-9a-zA-Z]*$/.test(rawValue)) {
        throw new Error('待转换数值只能包含数字与字母（可带负号）')
    }
    const negative = rawValue.startsWith('-')
    const digits = negative ? rawValue.slice(1) : rawValue
    if (digits.length === 0) {
        throw new Error('待转换数值不能为空')
    }
    let value = BigInt(0)
    const bigBase = BigInt(fromBase)
    for (const char of digits) {
        const digit = digitValue(char)
        if (digit < 0 || digit >= fromBase) {
            throw new Error(`字符「${char}」不是合法的 ${fromBase} 进制数字`)
        }
        value = value * bigBase + BigInt(digit)
    }
    const converted = value.toString(toBase)
    return negative ? `-${converted}` : converted
}

/** `plugin.text-stats`：字符/行/词/中文/字节统计（JSON 输出） */
function runTextStats(input: Record<string, unknown>): string {
    const text = input.text as string
    const characters = [...text].length
    const lines = text.length === 0 ? 0 : text.split(/\r?\n/).length
    const nonEmptyLines = text.split(/\r?\n/).filter((line) => line.trim().length > 0).length
    const words = text.trim().length === 0 ? 0 : text.trim().split(/\s+/).length
    const cjkCharacters = [...text].filter((char) => /[\u4e00-\u9fff]/.test(char)).length
    const bytes = encodeUtf8(text).length
    const maxLineLength = text
        .split(/\r?\n/)
        .reduce((max, line) => Math.max(max, [...line].length), 0)
    return JSON.stringify(
        {
            characters,
            charactersWithoutWhitespace: [...text.replace(/\s/g, '')].length,
            lines,
            nonEmptyLines,
            words,
            cjkCharacters,
            bytes,
            maxLineLength
        },
        null,
        2
    )
}

/** 允许的 RegExp 标志（g/i/m/s/u/y；不允许重复） */
const REGEX_ALLOWED_FLAGS = 'gimsuy'

/** `plugin.regex-test`：正则匹配/替换 */
function runRegexTest(input: Record<string, unknown>): string {
    const pattern = input.pattern as string
    const inputText = input.input as string
    const mode = readEnum(input.mode, ['test', 'match', 'replace'] as const, 'test')
    if (mode === null) {
        throw new Error('mode 仅支持 test / match / replace')
    }
    const rawFlags = typeof input.flags === 'string' ? input.flags : 'g'
    const flags: string[] = []
    for (const flag of rawFlags) {
        if (!REGEX_ALLOWED_FLAGS.includes(flag)) {
            throw new Error(`不支持的正则标志：${flag}（仅支持 ${REGEX_ALLOWED_FLAGS}）`)
        }
        if (!flags.includes(flag)) {
            flags.push(flag)
        }
    }
    const flagText = flags.join('')
    try {
        // 只用于校验 pattern/flags 合法性（具体执行用下方各分支的独立 RegExp 实例）
        void new RegExp(pattern, flagText)
    } catch (error) {
        throw new Error(
            `正则表达式非法：${error instanceof Error ? error.message : String(error)}`,
            { cause: error }
        )
    }
    if (mode === 'test') {
        // 去掉 g/y 避免 lastIndex 状态影响重复 test
        const testRegex = new RegExp(pattern, flagText.replace(/[gy]/g, ''))
        const matched = testRegex.test(inputText)
        const allMatches = matched
            ? inputText.match(new RegExp(pattern, `${flagText.replace(/[gy]/g, '')}g`))
            : null
        return JSON.stringify(
            {
                matched,
                matchCount: allMatches === null ? 0 : allMatches.length,
                firstMatch: allMatches !== null && allMatches.length > 0 ? allMatches[0] : null
            },
            null,
            2
        )
    }
    if (mode === 'match') {
        const globalRegex = new RegExp(pattern, flagText.includes('g') ? flagText : `${flagText}g`)
        const matches: Array<{ value: string; index: number; groups: string[] }> = []
        let match: RegExpExecArray | null
        while ((match = globalRegex.exec(inputText)) !== null && matches.length < 100) {
            matches.push({
                value: match[0],
                index: match.index,
                groups: match.slice(1).map((group) => group ?? '')
            })
            // 零宽匹配防死循环
            if (match[0].length === 0) {
                globalRegex.lastIndex += 1
            }
        }
        return JSON.stringify({ matchCount: matches.length, matches }, null, 2)
    }
    const replacement = typeof input.replacement === 'string' ? input.replacement : ''
    const replaceRegex = new RegExp(pattern, flagText)
    return inputText.replace(replaceRegex, replacement)
}

/* ============================================================================
 * 八、统一执行入口
 * ========================================================================== */

/** runner 实现分发表（runnerId → 实现；顺序与元数据一致，测试守护） */
const RUNNER_IMPLEMENTATIONS: Readonly<Record<string, (input: Record<string, unknown>) => string>> =
    {
        'json-format': runJsonFormat,
        'sql-format': runSqlFormat,
        'csv-to-html': runCsvToHtml,
        'text-fullwidth': runTextFullwidth,
        'text-case': runTextCase,
        'line-sort': runLineSort,
        'url-encode': runUrlEncode,
        base64: runBase64,
        hex: runHex,
        timestamp: runTimestamp,
        hash: runHash,
        uuid: runUuid,
        radix: runRadix,
        'text-stats': runTextStats,
        'regex-test': runRegexTest
    }

/** 全部已实现的 runner 短 id（架构守卫：元数据与实现分发表必须一一对应） */
export const PLUGIN_TOOL_RUNNER_IDS_IMPLEMENTED: readonly string[] =
    Object.keys(RUNNER_IMPLEMENTATIONS)

/**
 * 执行插件工具（统一契约：不抛异常，失败返回可读原因）。
 *
 * @param toolId 完整 AI 工具 id（`plugin.<runnerId>`）
 * @param rawInput 原始入参（类型未知，内部严格校验）
 */
export function runPluginTool(toolId: string, rawInput: unknown): PluginToolRunResult {
    const definition = getPluginToolRunnerDefinition(toolId)
    if (definition === undefined) {
        return { ok: false, error: `未知的插件工具：${String(toolId)}` }
    }
    const validated = validatePluginToolInput(definition, rawInput)
    if (!validated.ok) {
        return { ok: false, error: validated.error }
    }
    const implementation = RUNNER_IMPLEMENTATIONS[definition.runnerId]
    if (implementation === undefined) {
        return { ok: false, error: `插件工具「${definition.runnerId}」缺少执行实现` }
    }
    try {
        const output = implementation(validated.input)
        return { ok: true, output: clampPluginToolOutput(output) }
    } catch (error) {
        return {
            ok: false,
            error: `插件工具执行失败：${error instanceof Error ? error.message : String(error)}`
        }
    }
}

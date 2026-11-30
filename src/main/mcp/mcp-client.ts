/**
 * 1.5.8 Wave 3：MCP Client —— 外部 MCP 服务器接入（REQ-AG-05，HTTP + stdio 双开关）
 *
 * ## 职责
 * 主进程唯一实现：读取用户显式配置的 MCP 服务器（`~/.baizenotes/config/mcp-clients.json`），
 * 建立 HTTP / stdio 两种 JSON-RPC 2.0 会话，缓存 `tools/list` 结果并把工具注入 Agent
 * 工具列表（`mcp:<serverId>:<toolName>`），以及按 `tools/call` 执行工具。
 *
 * ## 协议流程
 * `initialize` → `notifications/initialized`（通知，无响应）→ `tools/list` →（可选）`tools/call`；
 * HTTP 单次请求超时 15s（工具调用 60s），stdio 同口径，错误统一归一化为可读文案。
 *
 * ## 安全边界（硬约束，测试守护）
 * 1. **只连接用户显式添加的服务器**：配置项必须经 `MCP.CLIENT_SAVE` 保存并通过结构/上限校验；
 * 2. **HTTP URL 仅 http/https**（拒绝 file:/javascript:/data: 等），长度 ≤2048；
 * 3. **stdio 默认关闭**：`command` 不做可执行白名单（用户显式配置 = 授权），但**spawn 前
 *    必须二次确认**——`saveServer(enabled=true)` / `testConnect` / 重新建立连接的
 *    `refreshTools` 均要求 `confirmedStdio === true`，否则返回 `STDIO_CONFIRM_REQUIRED`；
 *    spawn 使用 `windowsHide + stdio pipe`，输出累计上限 {@link AI_MCP_CLIENT_LIMITS.stdioMaxBufferBytes}，
 *    超限拒绝该请求；进程退出/管理器 shutdown（应用 `will-quit` 注册）全部 kill；
 * 4. **环境变量值不落日志、不回传渲染层**（列表只返回键名）；配置结构损坏回退空列表；
 * 5. **工具结果不可信**：文本按 8 KiB 截断（尾部标注），仅作为数据回填模型；
 * 6. 工具调用默认需审批（渲染层 `approved: true`），`trustReadonly=true` 的服务器工具为 auto；
 * 7. 全部失败返回结构化 `{ ok:false, code, error }`（不向渲染层抛堆栈）。
 *
 * ## 可测性
 * `fetch` / `spawn` / 配置文件路径 / 时钟均可注入（单测不触网、不 spawn 真实进程）。
 */
import { spawn as nodeSpawn } from 'child_process'
import { randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'
import { app } from 'electron'
import {
    AI_AGENT_MCP_TOOLS_MAX,
    AI_MCP_CLIENT_LIMITS,
    AI_MCP_SERVER_ID_PATTERN,
    AI_MCP_TOOL_NAME_PATTERN,
    AI_TOOL_DESCRIPTION_MAX_CHARS,
    buildMcpAgentToolId,
    parseMcpAgentToolId
} from '../../shared/constants/ai/ai-tools'
import type { AiToolErrorCode } from '../../shared/types/ai'
import type {
    McpClientConnectionStatus,
    McpClientDeleteResult,
    McpClientErrorCode,
    McpClientListResult,
    McpClientRefreshToolsRequest,
    McpClientRefreshToolsResult,
    McpClientSaveRequest,
    McpClientSaveResult,
    McpClientServerConfig,
    McpClientServerInfo,
    McpClientTestConnectRequest,
    McpClientTestConnectResult,
    McpClientToolInfo,
    McpClientTransport
} from '../../shared/types/ipc'
import type { AiFetchLike, AiProviderToolDefinition } from '../ai/providers/types'
import { getConfigPath } from '../utils/app/app-paths'
import { logger } from '../utils/logger'

/* ============================================================================
 * 一、常量与类型
 * ========================================================================== */

/** 配置文件名（`~/.baizenotes/config/mcp-clients.json`） */
export const MCP_CLIENT_CONFIG_FILE_NAME = 'mcp-clients.json'

/** 配置结构版本（结构变更时递增；未知版本按空配置回退并记 WARN） */
export const MCP_CLIENT_CONFIG_VERSION = 1

/** initialize 协议版本（与主进程 MCP Server 同口径，兼容主流客户端） */
const MCP_PROTOCOL_VERSION = '2024-11-05'

/** MCP Client 实现标识（initialize clientInfo.name，审计日志可见） */
const MCP_CLIENT_NAME = 'baize-notes'

/** 单条工具调用的请求 id 起始值（JSON-RPC id 只需进程内唯一） */
const REQUEST_ID_BASE = 1

/** JSON-RPC 错误对象 */
interface JsonRpcErrorObject {
    code?: unknown
    message?: unknown
}

/** JSON-RPC 响应 */
interface JsonRpcResponse {
    jsonrpc?: unknown
    id?: unknown
    result?: unknown
    error?: JsonRpcErrorObject
}

/** MCP 会话（HTTP / stdio 统一接口；隐藏传输差异） */
export interface McpClientSession {
    /** 读取工具列表（原始值；由调用方归一化） */
    listTools: () => Promise<unknown>
    /** 调用工具（原始结果；由调用方提取 content 文本） */
    callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>
    /** 关闭会话（HTTP 无状态实现为空操作；stdio 杀子进程） */
    close: () => Promise<void>
}

/** stdio 子进程最小结构（单测替身友好；不依赖完整 ChildProcess 类型） */
export interface McpStdioChildLike {
    stdout: { on: (event: 'data', listener: (chunk: unknown) => void) => void } | null
    stderr: { on: (event: 'data', listener: (chunk: unknown) => void) => void } | null
    stdin: { write: (data: string) => boolean; end?: () => void } | null
    on: (event: 'error' | 'exit' | 'close', listener: (...args: unknown[]) => void) => void
    kill: (signal?: string) => boolean
    killed?: boolean
}

/** stdio spawn 签名（缺省 `child_process.spawn`；单测注入替身） */
export type McpSpawnLike = (
    command: string,
    args: readonly string[],
    options: {
        windowsHide: boolean
        stdio: ['pipe', 'pipe', 'pipe']
        env: Record<string, string | undefined>
    }
) => McpStdioChildLike

/** MCP Client 可注入依赖（单测注入替身，不触网/不 spawn） */
export interface McpClientDeps {
    /** 配置文件绝对路径（缺省 `~/.baizenotes/config/mcp-clients.json`） */
    configFilePath?: string
    /** fetch 实现（缺省 globalThis.fetch 包装；单测注入 HTTP 替身） */
    fetchImpl?: AiFetchLike
    /** stdio spawn 实现（缺省 child_process.spawn；单测注入替身） */
    spawnImpl?: McpSpawnLike
    /** 时间源（超时/耗时/审计；单测固定） */
    now?: () => number
    /** HTTP/stdio 握手超时（缺省 15s；单测调小） */
    initTimeoutMs?: number
    /** 工具调用超时（缺省 60s；单测调小） */
    toolCallTimeoutMs?: number
}

/** MCP Client 结构化错误（code 为契约错误码；message 可读、不含敏感信息） */
export class McpClientError extends Error {
    readonly code: McpClientErrorCode

    constructor(code: McpClientErrorCode, message: string) {
        super(message)
        this.name = 'McpClientError'
        this.code = code
    }
}

/** 单个服务器的运行时状态（不持久化） */
interface McpServerRuntimeState {
    status: McpClientConnectionStatus
    tools: McpClientToolInfo[]
    session: McpClientSession | null
    lastError?: string
}

/** 配置文件结构 */
interface McpClientsFile {
    version: number
    servers: McpClientServerConfig[]
}

/* ============================================================================
 * 二、通用小工具
 * ========================================================================== */

/** 是否为普通对象（排除 null/数组） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 清洗单行文本：去首尾空白 + 拒绝控制字符（不含制表符/换行） */
function readSingleLine(
    value: unknown,
    label: string,
    maxChars: number,
    required: boolean
): string {
    if (value === undefined || value === null) {
        if (required) {
            throw new McpClientError('INVALID_PAYLOAD', `${label}不能为空`)
        }
        return ''
    }
    if (typeof value !== 'string') {
        throw new McpClientError('INVALID_PAYLOAD', `${label}必须是字符串`)
    }
    const trimmed = value.trim()
    if (required && trimmed.length === 0) {
        throw new McpClientError('INVALID_PAYLOAD', `${label}不能为空`)
    }
    if (trimmed.length > maxChars) {
        throw new McpClientError('INVALID_PAYLOAD', `${label}长度不能超过 ${maxChars} 个字符`)
    }
    if (trimmed.includes('\r') || trimmed.includes('\n') || trimmed.includes('\u0000')) {
        throw new McpClientError('INVALID_PAYLOAD', `${label}不能包含换行或 NUL 字符`)
    }
    return trimmed
}

/** 生成服务器 id（`srv-<base36 时间>-<hex>`；满足 {@link AI_MCP_SERVER_ID_PATTERN}） */
export function generateMcpServerId(now: () => number = Date.now): string {
    const timePart = Math.max(0, Math.trunc(now())).toString(36)
    const randomPart = randomBytes(4).toString('hex')
    return `srv-${timePart}-${randomPart}`
}

/** 读取布尔字段（缺省 false；非布尔拒绝） */
function readBooleanField(value: unknown, label: string): boolean {
    if (value === undefined || value === null) {
        return false
    }
    if (typeof value !== 'boolean') {
        throw new McpClientError('INVALID_PAYLOAD', `${label}必须是布尔值`)
    }
    return value
}

/**
 * 校验并归一化单个服务器配置（保存/加载共用）。
 *
 * @param raw 原始配置（渲染层载荷或磁盘 JSON）
 * @param options 已有 id（更新时保留）/ 已有环境变量（未提供 env 时保留，避免编辑清空密钥）
 */
export function normalizeMcpServerConfig(
    raw: unknown,
    options: {
        existingId?: string
        existingEnv?: Record<string, string>
        now?: () => number
    } = {}
): McpClientServerConfig {
    if (!isPlainObject(raw)) {
        throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器配置必须是对象')
    }
    const name = readSingleLine(raw.name, 'MCP 服务器名称', AI_MCP_CLIENT_LIMITS.maxNameChars, true)
    const transportRaw = raw.transport
    if (transportRaw !== 'http' && transportRaw !== 'stdio') {
        throw new McpClientError('INVALID_PAYLOAD', 'MCP 传输方式必须是 http 或 stdio')
    }
    const transport = transportRaw as McpClientTransport
    const enabled = readBooleanField(raw.enabled, '启用开关（enabled）')
    const trustReadonly = readBooleanField(raw.trustReadonly, '信任只读开关（trustReadonly）')
    const candidateId =
        options.existingId ??
        (typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id.trim() : undefined)
    const id = candidateId ?? generateMcpServerId(options.now)

    if (!AI_MCP_SERVER_ID_PATTERN.test(id)) {
        throw new McpClientError(
            'INVALID_PAYLOAD',
            'MCP 服务器 id 非法（仅允许小写字母/数字/下划线/连字符，1~64 字符）'
        )
    }

    if (transport === 'http') {
        const url = readSingleLine(
            raw.url,
            'MCP 服务器 URL',
            AI_MCP_CLIENT_LIMITS.maxUrlChars,
            true
        )
        let parsed: URL
        try {
            parsed = new URL(url)
        } catch {
            throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器 URL 格式非法')
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器 URL 仅支持 http/https 协议')
        }
        return {
            id,
            name,
            transport,
            url,
            command: '',
            args: [],
            env: {},
            enabled,
            trustReadonly
        }
    }

    // ---------- stdio ----------
    const command = readSingleLine(
        raw.command,
        'stdio 命令',
        AI_MCP_CLIENT_LIMITS.maxCommandChars,
        true
    )
    const rawArgs = raw.args
    let args: string[] = []
    if (rawArgs !== undefined && rawArgs !== null) {
        if (!Array.isArray(rawArgs)) {
            throw new McpClientError('INVALID_PAYLOAD', 'stdio 参数（args）必须是字符串数组')
        }
        if (rawArgs.length > AI_MCP_CLIENT_LIMITS.maxArgs) {
            throw new McpClientError(
                'LIMIT_EXCEEDED',
                `stdio 参数最多 ${AI_MCP_CLIENT_LIMITS.maxArgs} 个`
            )
        }
        args = rawArgs.map((item, index) =>
            readSingleLine(
                item,
                `第 ${index + 1} 个 stdio 参数`,
                AI_MCP_CLIENT_LIMITS.maxArgChars,
                false
            )
        )
    }
    let env: Record<string, string> = options.existingEnv ?? {}
    if (raw.env !== undefined && raw.env !== null) {
        if (!isPlainObject(raw.env)) {
            throw new McpClientError('INVALID_PAYLOAD', 'stdio 环境变量（env）必须是对象')
        }
        const entries = Object.entries(raw.env)
        if (entries.length > AI_MCP_CLIENT_LIMITS.maxEnvItems) {
            throw new McpClientError(
                'LIMIT_EXCEEDED',
                `stdio 环境变量最多 ${AI_MCP_CLIENT_LIMITS.maxEnvItems} 项`
            )
        }
        env = {}
        for (const [key, value] of entries) {
            if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key)) {
                throw new McpClientError(
                    'INVALID_PAYLOAD',
                    `环境变量名「${key}」非法（仅允许字母/数字/下划线且不以数字开头）`
                )
            }
            if (key.length > AI_MCP_CLIENT_LIMITS.maxEnvKeyChars) {
                throw new McpClientError('INVALID_PAYLOAD', `环境变量名「${key}」过长`)
            }
            if (typeof value !== 'string') {
                throw new McpClientError('INVALID_PAYLOAD', `环境变量「${key}」的值必须是字符串`)
            }
            if (value.length > AI_MCP_CLIENT_LIMITS.maxEnvValueChars) {
                throw new McpClientError(
                    'LIMIT_EXCEEDED',
                    `环境变量「${key}」的值不能超过 ${AI_MCP_CLIENT_LIMITS.maxEnvValueChars} 个字符`
                )
            }
            if (value.includes('\u0000')) {
                throw new McpClientError('INVALID_PAYLOAD', `环境变量「${key}」的值包含非法字符`)
            }
            env[key] = value
        }
    }
    return { id, name, transport, url: '', command, args, env, enabled, trustReadonly }
}

/** 服务器配置 → 对外信息（环境变量只暴露键名） */
export function toMcpServerInfo(
    server: McpClientServerConfig,
    runtime: { status: McpClientConnectionStatus; tools: McpClientToolInfo[]; lastError?: string }
): McpClientServerInfo {
    return {
        id: server.id,
        name: server.name,
        transport: server.transport,
        url: server.url,
        command: server.command,
        args: [...server.args],
        envKeys: Object.keys(server.env),
        enabled: server.enabled,
        trustReadonly: server.trustReadonly,
        status: runtime.status,
        toolCount: runtime.tools.length,
        tools: runtime.tools.map((tool) => ({
            ...tool,
            inputSchema: {
                type: 'object' as const,
                properties: { ...tool.inputSchema.properties },
                required: [...tool.inputSchema.required]
            }
        })),
        ...(runtime.lastError ? { lastError: runtime.lastError } : {})
    }
}

/* ============================================================================
 * 三、JSON-RPC 工具函数
 * ========================================================================== */

/** 组装 JSON-RPC 请求对象 */
function buildJsonRpcRequest(
    id: number | null,
    method: string,
    params?: Record<string, unknown>
): Record<string, unknown> {
    return {
        jsonrpc: '2.0',
        ...(id === null ? {} : { id }),
        method,
        ...(params ? { params } : {})
    }
}

/** 从 JSON-RPC 响应中取 result；带 error 时抛可读错误 */
function readJsonRpcResult(payload: unknown): unknown {
    if (!isPlainObject(payload)) {
        throw new McpClientError('CONNECT_FAILED', 'MCP 服务器响应不是 JSON 对象')
    }
    const response = payload as JsonRpcResponse
    if (response.error !== undefined && response.error !== null) {
        const message =
            typeof response.error.message === 'string' && response.error.message.length > 0
                ? response.error.message
                : '未知错误'
        throw new McpClientError('CONNECT_FAILED', `MCP 服务器返回 JSON-RPC 错误：${message}`)
    }
    return response.result
}

/** 从 `tools/list` 结果归一化工具元数据（非法项丢弃，不抛异常） */
export function normalizeMcpToolList(raw: unknown): McpClientToolInfo[] {
    if (!isPlainObject(raw) || !Array.isArray(raw.tools)) {
        return []
    }
    const tools: McpClientToolInfo[] = []
    for (const item of raw.tools) {
        if (!isPlainObject(item)) {
            continue
        }
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        if (!AI_MCP_TOOL_NAME_PATTERN.test(name)) {
            continue
        }
        const description =
            typeof item.description === 'string'
                ? item.description.slice(0, AI_TOOL_DESCRIPTION_MAX_CHARS)
                : ''
        const properties: Record<string, { type: string; description?: string }> = {}
        const required: string[] = []
        const inputSchema = item.inputSchema
        if (isPlainObject(inputSchema) && isPlainObject(inputSchema.properties)) {
            for (const [propertyName, propertyValue] of Object.entries(inputSchema.properties)) {
                if (!isPlainObject(propertyValue)) {
                    continue
                }
                const propertyType =
                    typeof propertyValue.type === 'string' ? propertyValue.type : 'string'
                properties[propertyName] = {
                    type: propertyType,
                    ...(typeof propertyValue.description === 'string'
                        ? {
                              description: propertyValue.description.slice(
                                  0,
                                  AI_TOOL_DESCRIPTION_MAX_CHARS
                              )
                          }
                        : {})
                }
            }
        }
        if (isPlainObject(inputSchema) && Array.isArray(inputSchema.required)) {
            for (const requiredName of inputSchema.required) {
                if (typeof requiredName === 'string' && properties[requiredName] !== undefined) {
                    required.push(requiredName)
                }
            }
        }
        tools.push({
            name,
            description,
            inputSchema: { type: 'object', properties, required },
            // 权限由服务器 trustReadonly 决定，归一化阶段给默认 approval（调用方覆盖）
            permission: 'approval'
        })
        if (tools.length >= AI_MCP_CLIENT_LIMITS.maxToolsPerServer) {
            break
        }
    }
    return tools
}

/**
 * 从 `tools/call` 结果提取文本（content blocks 拼接；非文本块用 JSON 兜底）。
 *
 * 工具结果为**不可信数据**：这里只做文本提取与 8 KiB 截断，不做任何指令解析。
 */
export function extractMcpToolResultText(raw: unknown): { text: string; truncated: boolean } {
    const blocks: string[] = []
    if (isPlainObject(raw) && Array.isArray(raw.content)) {
        for (const block of raw.content) {
            if (isPlainObject(block) && block.type === 'text' && typeof block.text === 'string') {
                blocks.push(block.text)
            } else {
                try {
                    blocks.push(JSON.stringify(block))
                } catch {
                    blocks.push(String(block))
                }
            }
        }
    } else if (raw !== undefined) {
        try {
            blocks.push(typeof raw === 'string' ? raw : JSON.stringify(raw))
        } catch {
            blocks.push(String(raw))
        }
    }
    const text = blocks.join('\n')
    if (text.length <= AI_MCP_CLIENT_LIMITS.toolResultMaxBytes) {
        return { text, truncated: false }
    }
    return {
        text:
            text.slice(0, AI_MCP_CLIENT_LIMITS.toolResultMaxBytes) +
            `\n…（MCP 工具结果已截断：原始 ${text.length} 字符，仅保留前 ${AI_MCP_CLIENT_LIMITS.toolResultMaxBytes} 字符）`,
        truncated: true
    }
}

/* ============================================================================
 * 四、HTTP 会话（JSON-RPC 2.0 over HTTP POST）
 * ========================================================================== */

/** 默认 fetch 包装（globalThis.fetch → AiFetchLike；不可用时抛可读错误） */
function createDefaultFetch(): AiFetchLike {
    return async (url, init) => {
        const globalFetch = (globalThis as { fetch?: typeof fetch }).fetch
        if (typeof globalFetch !== 'function') {
            throw new McpClientError(
                'CONNECT_FAILED',
                '当前运行环境不支持 fetch，无法连接 MCP 服务器'
            )
        }
        const response = await globalFetch(url, {
            method: init.method,
            headers: init.headers,
            ...(init.body !== undefined ? { body: init.body } : {}),
            signal: init.signal,
            redirect: 'error'
        })
        return {
            ok: response.ok,
            status: response.status,
            statusText: response.statusText,
            text: () => response.text()
        }
    }
}

/** 输出 SSE（text/event-stream）响应中的 data 行合并为 JSON 文本 */
function extractSseJsonPayload(bodyText: string): string | null {
    const dataLines: string[] = []
    for (const line of bodyText.split(/\r?\n/)) {
        if (line.startsWith('data:')) {
            dataLines.push(line.slice('data:'.length).trim())
        }
    }
    return dataLines.length > 0 ? dataLines.join('\n') : null
}

/** HTTP 传输：无状态会话（每次请求一次 POST，均带 Bearer 之外不设额外头） */
interface HttpMcpSession extends McpClientSession {
    /** 完成 MCP 握手（initialize → notifications/initialized） */
    initialize: () => Promise<void>
}

/** HTTP 传输：无状态会话（每次请求一次 POST；不保存连接状态） */
export function createHttpMcpSession(
    server: McpClientServerConfig,
    deps: {
        fetchImpl: AiFetchLike
        timeoutMs: number
        toolTimeoutMs: number
        now: () => number
    }
): HttpMcpSession {
    if (server.transport !== 'http' || server.url.trim().length === 0) {
        throw new McpClientError('CONNECT_FAILED', 'HTTP MCP 会话缺少 URL')
    }
    const endpoint = server.url.trim()
    let requestId = REQUEST_ID_BASE
    const nextId = (): number => {
        requestId += 1
        return requestId
    }
    /**
     * 单次 JSON-RPC POST。
     *
     * @param payload 完整 JSON-RPC 消息
     * @param timeoutMs 超时（AbortController 中止）
     * @param expectResponse true = 解析 JSON/SSE 响应体；false = 通知（202/204/空体视为成功）
     */
    const post = async (
        payload: Record<string, unknown>,
        timeoutMs: number,
        expectResponse: boolean
    ): Promise<unknown> => {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs))
        const startedAt = deps.now()
        try {
            let response
            try {
                response = await deps.fetchImpl(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json, text/event-stream'
                    },
                    body: JSON.stringify(payload),
                    signal: controller.signal,
                    redirect: 'error'
                })
            } catch (error) {
                if (controller.signal.aborted) {
                    throw new McpClientError('TIMEOUT', `MCP 服务器请求超时（${timeoutMs}ms）`)
                }
                throw new McpClientError(
                    'CONNECT_FAILED',
                    `无法连接 MCP 服务器：${error instanceof Error ? error.message : String(error)}`
                )
            }
            if (!expectResponse && (response.status === 202 || response.status === 204)) {
                return undefined
            }
            const bodyText = await response.text()
            const elapsedMs = deps.now() - startedAt
            if (!response.ok) {
                throw new McpClientError(
                    'CONNECT_FAILED',
                    `MCP 服务器返回 HTTP ${response.status}${
                        response.statusText ? ` ${response.statusText}` : ''
                    }（${elapsedMs}ms）`
                )
            }
            const trimmed = bodyText.trim()
            if (trimmed.length === 0) {
                if (!expectResponse) {
                    return undefined
                }
                throw new McpClientError('CONNECT_FAILED', 'MCP 服务器返回空响应')
            }
            let parsed: unknown
            try {
                parsed = JSON.parse(trimmed)
            } catch {
                const ssePayload = extractSseJsonPayload(bodyText)
                if (ssePayload === null) {
                    throw new McpClientError('CONNECT_FAILED', 'MCP 服务器响应不是合法 JSON')
                }
                try {
                    parsed = JSON.parse(ssePayload)
                } catch {
                    throw new McpClientError('CONNECT_FAILED', 'MCP 服务器 SSE 响应不是合法 JSON')
                }
            }
            return readJsonRpcResult(parsed)
        } finally {
            clearTimeout(timer)
        }
    }
    const call = async (
        method: string,
        params: Record<string, unknown> | undefined,
        timeoutMs: number
    ): Promise<unknown> => post(buildJsonRpcRequest(nextId(), method, params), timeoutMs, true)
    return {
        async initialize(): Promise<void> {
            await call(
                'initialize',
                {
                    protocolVersion: MCP_PROTOCOL_VERSION,
                    capabilities: {},
                    clientInfo: { name: MCP_CLIENT_NAME, version: '1.5.8' }
                },
                deps.timeoutMs
            )
            try {
                await post(
                    buildJsonRpcRequest(null, 'notifications/initialized'),
                    deps.timeoutMs,
                    false
                )
            } catch (error) {
                // 通知失败不阻断握手（部分无状态服务器直接关闭连接）
                logger.warn(
                    '[MCP Client] notifications/initialized 发送失败（忽略）：',
                    error instanceof Error ? error.message : String(error)
                )
            }
        },
        async listTools(): Promise<unknown> {
            return call('tools/list', {}, deps.timeoutMs)
        },
        async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
            return call('tools/call', { name, arguments: args }, deps.toolTimeoutMs)
        },
        async close(): Promise<void> {
            // 无状态 HTTP 会话：不保存连接，无需关闭
        }
    }
}

/**
 * 建立 HTTP 会话并完成 MCP 握手（initialize → notifications/initialized）。
 *
 * @returns 已握手会话（未执行 tools/list）
 */
export async function openHttpMcpSession(
    server: McpClientServerConfig,
    deps: {
        fetchImpl: AiFetchLike
        timeoutMs: number
        toolTimeoutMs: number
        now: () => number
    }
): Promise<McpClientSession> {
    const session = createHttpMcpSession(server, deps)
    await session.initialize()
    return session
}

/* ============================================================================
 * 五、stdio 会话（JSON-RPC 2.0 newline-delimited）
 * ========================================================================== */

/** 默认 spawn（windowsHide + 三路 pipe；env 合并父进程环境） */
function createDefaultSpawn(): McpSpawnLike {
    return (command, args, options) =>
        nodeSpawn(command, [...args], {
            windowsHide: options.windowsHide,
            stdio: options.stdio,
            env: options.env as NodeJS.ProcessEnv
        }) as unknown as McpStdioChildLike
}

/** 缓冲块 → 字符串（兼容 Buffer / string / 其他） */
function chunkToString(chunk: unknown): string {
    if (typeof chunk === 'string') {
        return chunk
    }
    if (chunk instanceof Uint8Array) {
        return new TextDecoder('utf-8', { fatal: false }).decode(chunk)
    }
    return String(chunk)
}

/**
 * 建立 stdio 会话（spawn 前由调用方确认 `confirmedStdio`；此处不再二次校验）。
 *
 * 生命周期：
 * - 握手 `initialize` → `notifications/initialized` → `tools/list`（由 manager 调用）；
 * - 每行一个 JSON-RPC 消息；累计缓冲超过 {@link AI_MCP_CLIENT_LIMITS.stdioMaxBufferBytes}
 *   时丢弃并拒绝所有挂起请求（防恶意服务器刷屏）；
 * - 子进程 exit/close/error 时拒绝全部挂起请求，状态由 manager 标记 error；
 * - `close()` kill 子进程并拒绝挂起请求。
 */
export async function openStdioMcpSession(
    server: McpClientServerConfig,
    deps: {
        spawnImpl: McpSpawnLike
        timeoutMs: number
        toolTimeoutMs: number
        now: () => number
        onProcessExit?: (reason: string) => void
    }
): Promise<McpClientSession> {
    if (server.transport !== 'stdio' || server.command.trim().length === 0) {
        throw new McpClientError('CONNECT_FAILED', 'stdio MCP 会话缺少命令')
    }
    const env: Record<string, string | undefined> = { ...process.env }
    for (const [key, value] of Object.entries(server.env)) {
        env[key] = value
    }
    let child: McpStdioChildLike
    try {
        child = deps.spawnImpl(server.command, server.args, {
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
            env
        })
    } catch (error) {
        throw new McpClientError(
            'CONNECT_FAILED',
            `无法启动 stdio MCP 进程：${error instanceof Error ? error.message : String(error)}`
        )
    }
    let closed = false
    let stdoutBuffer = ''
    let requestId = REQUEST_ID_BASE
    let hugeOutput = false
    interface PendingRequest {
        resolve: (value: unknown) => void
        reject: (error: Error) => void
        timer: ReturnType<typeof setTimeout>
    }
    const pending = new Map<number, PendingRequest>()

    /** 拒绝全部挂起请求 */
    const rejectAll = (error: Error): void => {
        for (const [id, request] of pending) {
            clearTimeout(request.timer)
            request.reject(error)
            pending.delete(id)
        }
    }
    /** 关闭子进程（幂等） */
    const closeChild = (): void => {
        if (closed) {
            return
        }
        closed = true
        try {
            child.stdin?.end?.()
        } catch {
            // 忽略 stdin 关闭异常
        }
        try {
            if (child.killed !== true) {
                child.kill()
            }
        } catch {
            // 忽略 kill 异常（进程可能已退出）
        }
    }

    child.stdout?.on('data', (chunk) => {
        stdoutBuffer += chunkToString(chunk)
        // 防御：单条消息超过上限视为异常服务器（丢弃并拒绝请求）
        if (stdoutBuffer.length > AI_MCP_CLIENT_LIMITS.stdioMaxBufferBytes) {
            hugeOutput = true
            stdoutBuffer = ''
            rejectAll(
                new McpClientError(
                    'TOOL_CALL_FAILED',
                    `stdio MCP 服务器输出超过 ${AI_MCP_CLIENT_LIMITS.stdioMaxBufferBytes} 字节上限`
                )
            )
            return
        }
        let newlineIndex = stdoutBuffer.indexOf('\n')
        while (newlineIndex >= 0) {
            const line = stdoutBuffer.slice(0, newlineIndex).trim()
            stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1)
            if (line.length > 0) {
                handleLine(line)
            }
            newlineIndex = stdoutBuffer.indexOf('\n')
        }
    })
    child.stderr?.on('data', (chunk) => {
        // 只记录长度，绝不记录 stderr 内容（可能包含密钥/路径）
        const bytes = chunkToString(chunk).length
        logger.warn(`[MCP Client] stdio stderr 输出 ${bytes} 字符（内容不记录）`)
    })
    child.on('exit', (...args: unknown[]) => {
        const code = typeof args[0] === 'number' ? args[0] : null
        closeChild()
        rejectAll(
            new McpClientError('MCP_UNAVAILABLE', `stdio MCP 进程已退出（code=${String(code)}）`)
        )
        deps.onProcessExit?.(`exit code=${String(code)}`)
    })
    child.on('error', (error: unknown) => {
        closeChild()
        const message = error instanceof Error ? error.message : String(error)
        rejectAll(new McpClientError('CONNECT_FAILED', `stdio MCP 进程错误：${message}`))
        deps.onProcessExit?.(`error: ${message}`)
    })

    /** 处理一行 JSON-RPC 响应（按 id 匹配挂起请求） */
    function handleLine(line: string): void {
        if (hugeOutput) {
            return
        }
        let parsed: unknown
        try {
            parsed = JSON.parse(line)
        } catch {
            logger.warn('[MCP Client] 忽略 stdio 非 JSON 输出行（内容不记录）')
            return
        }
        if (!isPlainObject(parsed)) {
            return
        }
        const response = parsed as JsonRpcResponse
        const id = typeof response.id === 'number' ? response.id : null
        if (id === null || !pending.has(id)) {
            return
        }
        const request = pending.get(id)
        if (request === undefined) {
            return
        }
        pending.delete(id)
        clearTimeout(request.timer)
        try {
            request.resolve(readJsonRpcResult(response))
        } catch (error) {
            request.reject(error instanceof Error ? error : new Error(String(error)))
        }
    }

    /** 发送 JSON-RPC 请求并等待响应（超时/进程退出拒绝） */
    const request = (
        method: string,
        params: Record<string, unknown> | undefined,
        timeoutMs: number
    ): Promise<unknown> =>
        new Promise<unknown>((resolve, reject) => {
            if (closed) {
                reject(new McpClientError('MCP_UNAVAILABLE', 'stdio MCP 进程已退出'))
                return
            }
            const stdin = child.stdin
            if (stdin === null || typeof stdin.write !== 'function') {
                reject(new McpClientError('CONNECT_FAILED', 'stdio MCP 进程 stdin 不可用'))
                return
            }
            requestId += 1
            const id = requestId
            const timer = setTimeout(
                () => {
                    pending.delete(id)
                    reject(new McpClientError('TIMEOUT', `stdio MCP 请求超时（${timeoutMs}ms）`))
                },
                Math.max(1, timeoutMs)
            )
            pending.set(id, { resolve, reject, timer })
            try {
                stdin.write(`${JSON.stringify(buildJsonRpcRequest(id, method, params))}\n`)
            } catch (error) {
                clearTimeout(timer)
                pending.delete(id)
                reject(
                    new McpClientError(
                        'CONNECT_FAILED',
                        `写入 stdio MCP 进程失败：${error instanceof Error ? error.message : String(error)}`
                    )
                )
            }
        })

    // ---------- 握手：initialize → notifications/initialized ----------
    try {
        await request(
            'initialize',
            {
                protocolVersion: MCP_PROTOCOL_VERSION,
                capabilities: {},
                clientInfo: { name: MCP_CLIENT_NAME, version: '1.5.8' }
            },
            deps.timeoutMs
        )
    } catch (error) {
        // 握手失败必须清理子进程（否则会残留孤儿进程/句柄）
        closeChild()
        throw error
    }
    try {
        child.stdin?.write(
            `${JSON.stringify(buildJsonRpcRequest(null, 'notifications/initialized'))}\n`
        )
    } catch {
        // 通知写入失败不阻断（部分服务器不要求通知）
    }

    return {
        async listTools(): Promise<unknown> {
            return request('tools/list', {}, deps.timeoutMs)
        },
        async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
            return request('tools/call', { name, arguments: args }, deps.toolTimeoutMs)
        },
        async close(): Promise<void> {
            closeChild()
            rejectAll(new McpClientError('MCP_UNAVAILABLE', 'stdio MCP 会话已关闭'))
        }
    }
}

/* ============================================================================
 * 六、McpClientManager
 * ========================================================================== */

/** 管理器默认依赖解析 */
function resolveDeps(deps: McpClientDeps): {
    /** 显式配置文件路径（缺省 = 延迟解析 `~/.baizenotes/config/mcp-clients.json`） */
    configFilePath?: string
    fetchImpl: AiFetchLike
    spawnImpl: McpSpawnLike
    now: () => number
    initTimeoutMs: number
    toolCallTimeoutMs: number
} {
    return {
        ...(deps.configFilePath ? { configFilePath: deps.configFilePath } : {}),
        fetchImpl: deps.fetchImpl ?? createDefaultFetch(),
        spawnImpl: deps.spawnImpl ?? createDefaultSpawn(),
        now: deps.now ?? Date.now,
        initTimeoutMs: deps.initTimeoutMs ?? AI_MCP_CLIENT_LIMITS.initTimeoutMs,
        toolCallTimeoutMs: deps.toolCallTimeoutMs ?? AI_MCP_CLIENT_LIMITS.toolCallTimeoutMs
    }
}

/**
 * MCP Client 管理器（单测可独立实例化；生产用进程级单例 {@link mcpClientManager}）。
 *
 * 状态：配置（磁盘 JSON）+ 每服务器运行时（连接状态/会话/工具缓存）。
 * 并发：`saveServer`/`refreshTools` 等写操作串行化（内部 `enqueue`），避免设置页连点竞态。
 */
export class McpClientManager {
    private readonly resolved: ReturnType<typeof resolveDeps>
    private config: McpClientsFile | null = null
    private readonly runtime = new Map<string, McpServerRuntimeState>()
    private pending: Promise<unknown> = Promise.resolve()
    private shuttingDown = false

    constructor(deps: McpClientDeps = {}) {
        this.resolved = resolveDeps(deps)
    }

    /** 串行化异步操作（失败不影响后续任务） */
    private enqueue<T>(task: () => Promise<T>): Promise<T> {
        const next = this.pending.then(task, task)
        this.pending = next.then(
            () => undefined,
            () => undefined
        )
        return next
    }

    /**
     * 解析配置文件绝对路径（延迟到首次使用；非 Electron 环境回退临时目录，避免模块
     * 加载即依赖 `app.getPath` —— 架构/注册门禁测试会 import 本模块但不初始化 Electron）。
     */
    private resolveConfigFilePath(): string {
        if (this.resolved.configFilePath !== undefined) {
            return this.resolved.configFilePath
        }
        try {
            return path.join(getConfigPath(), MCP_CLIENT_CONFIG_FILE_NAME)
        } catch (error) {
            logger.warn('[MCP Client] 解析用户配置目录失败，回退临时目录：', error)
            return path.join(os.tmpdir(), 'baizenotes', 'config', MCP_CLIENT_CONFIG_FILE_NAME)
        }
    }

    /** 读取/初始化配置文件（缺失/损坏回退空配置；非法项跳过并记 WARN） */
    private async ensureConfig(): Promise<McpClientsFile> {
        if (this.config !== null) {
            return this.config
        }
        const fallback: McpClientsFile = { version: MCP_CLIENT_CONFIG_VERSION, servers: [] }
        try {
            const raw = await fs.readFile(this.resolveConfigFilePath(), 'utf8')
            const parsed: unknown = JSON.parse(raw)
            if (!isPlainObject(parsed) || !Array.isArray(parsed.servers)) {
                logger.warn('[MCP Client] 配置文件结构非法，按空配置处理')
                this.config = fallback
                return this.config
            }
            if (parsed.version !== MCP_CLIENT_CONFIG_VERSION) {
                logger.warn(
                    `[MCP Client] 配置文件版本未知（${String(parsed.version)}），按当前版本读取`
                )
            }
            const servers: McpClientServerConfig[] = []
            for (const item of parsed.servers) {
                try {
                    const server = normalizeMcpServerConfig(item)
                    if (servers.length >= AI_MCP_CLIENT_LIMITS.maxServers) {
                        logger.warn('[MCP Client] 配置服务器数量超过上限，忽略多余项')
                        break
                    }
                    servers.push(server)
                } catch (error) {
                    logger.warn(
                        '[MCP Client] 跳过非法服务器配置：',
                        error instanceof Error ? error.message : String(error)
                    )
                }
            }
            this.config = { version: MCP_CLIENT_CONFIG_VERSION, servers }
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
                logger.warn('[MCP Client] 读取配置文件失败，按空配置处理：', error)
            }
            this.config = fallback
        }
        return this.config
    }

    /** 原子写配置文件（tmp + rename；失败抛 CONFIG_WRITE_FAILED） */
    private async persistConfig(config: McpClientsFile): Promise<void> {
        const target = this.resolveConfigFilePath()
        const temp = `${target}.tmp`
        try {
            await fs.mkdir(path.dirname(target), { recursive: true })
            await fs.writeFile(temp, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
            await fs.rename(temp, target)
        } catch (error) {
            try {
                await fs.rm(temp, { force: true })
            } catch {
                // 清理失败忽略
            }
            throw new McpClientError(
                'CONFIG_WRITE_FAILED',
                `写入 MCP 客户端配置失败：${error instanceof Error ? error.message : String(error)}`
            )
        }
    }

    /** 读取运行时状态（缺省 idle：enabled=false → disabled） */
    private getRuntime(server: McpClientServerConfig): McpServerRuntimeState {
        const existing = this.runtime.get(server.id)
        if (existing !== undefined) {
            return existing
        }
        return {
            status: server.enabled ? 'error' : 'disabled',
            tools: [],
            session: null,
            ...(server.enabled
                ? {
                      lastError:
                          server.transport === 'stdio'
                              ? '尚未连接（stdio 服务器需在设置页确认命令后启动）'
                              : '尚未连接（请刷新工具列表）'
                  }
                : {})
        }
    }

    /** 关闭并移除服务器运行时 */
    private async disposeRuntime(serverId: string): Promise<void> {
        const existing = this.runtime.get(serverId)
        this.runtime.delete(serverId)
        if (existing?.session) {
            try {
                await existing.session.close()
            } catch (error) {
                logger.warn('[MCP Client] 关闭 MCP 会话失败：', error)
            }
        }
    }

    /**
     * 建立（或复用）单个服务器连接并刷新工具缓存。
     *
     * @param server 服务器配置
     * @param options.confirmedStdio stdio 服务器 spawn 前必须为 true
     * @param options.forceReconnect true = 先关闭已有会话再重建
     */
    private async connectServer(
        server: McpClientServerConfig,
        options: { confirmedStdio: boolean; forceReconnect?: boolean }
    ): Promise<McpServerRuntimeState> {
        if (!server.enabled) {
            await this.disposeRuntime(server.id)
            const disabled: McpServerRuntimeState = {
                status: 'disabled',
                tools: [],
                session: null
            }
            this.runtime.set(server.id, disabled)
            return disabled
        }
        const existing = this.runtime.get(server.id)
        if (!options.forceReconnect && existing?.status === 'connected' && existing.session) {
            return existing
        }
        if (existing?.session) {
            await this.disposeRuntime(server.id)
        }
        if (server.transport === 'stdio' && !options.confirmedStdio) {
            const state: McpServerRuntimeState = {
                status: 'error',
                tools: [],
                session: null,
                lastError: 'stdio 服务器需要用户确认命令后才能启动（未确认不 spawn）'
            }
            this.runtime.set(server.id, state)
            throw new McpClientError(
                'STDIO_CONFIRM_REQUIRED',
                'stdio 服务器需要用户确认命令与风险后才能启动'
            )
        }
        const startedAt = this.resolved.now()
        let session: McpClientSession | null = null
        try {
            session =
                server.transport === 'http'
                    ? await openHttpMcpSession(server, {
                          fetchImpl: this.resolved.fetchImpl,
                          timeoutMs: this.resolved.initTimeoutMs,
                          toolTimeoutMs: this.resolved.toolCallTimeoutMs,
                          now: this.resolved.now
                      })
                    : await openStdioMcpSession(server, {
                          spawnImpl: this.resolved.spawnImpl,
                          timeoutMs: this.resolved.initTimeoutMs,
                          toolTimeoutMs: this.resolved.toolCallTimeoutMs,
                          now: this.resolved.now,
                          onProcessExit: (reason) => {
                              const current = this.runtime.get(server.id)
                              if (current !== undefined && this.shuttingDown !== true) {
                                  this.runtime.set(server.id, {
                                      status: 'error',
                                      tools: current.tools,
                                      session: null,
                                      lastError: `MCP 进程退出：${reason}`
                                  })
                              }
                          }
                      })
            const rawTools = await session.listTools()
            const tools = normalizeMcpToolList(rawTools).map((tool) => ({
                ...tool,
                permission: server.trustReadonly ? ('auto' as const) : ('approval' as const)
            }))
            const state: McpServerRuntimeState = {
                status: 'connected',
                tools,
                session
            }
            this.runtime.set(server.id, state)
            logger.info(
                `[MCP Client] 已连接：id=${server.id} transport=${server.transport} ` +
                    `tools=${tools.length} 耗时=${this.resolved.now() - startedAt}ms`
            )
            return state
        } catch (error) {
            if (session !== null) {
                try {
                    await session.close()
                } catch {
                    // 关闭失败忽略
                }
            }
            const message = error instanceof Error ? error.message : String(error)
            const current = this.runtime.get(server.id)
            this.runtime.set(server.id, {
                status: 'error',
                tools: current?.tools ?? [],
                session: null,
                lastError: message
            })
            logger.warn(
                `[MCP Client] 连接失败：id=${server.id} transport=${server.transport} ` +
                    `原因=${message}`
            )
            throw error instanceof McpClientError
                ? error
                : new McpClientError('CONNECT_FAILED', message)
        }
    }

    /** 读取服务器列表（不主动连接；返回当前运行时缓存状态） */
    async listServers(): Promise<McpClientListResult> {
        try {
            const config = await this.ensureConfig()
            return {
                ok: true,
                servers: config.servers.map((server) =>
                    toMcpServerInfo(server, this.getRuntime(server))
                )
            }
        } catch (error) {
            logger.warn('[MCP Client] 读取服务器列表失败：', error)
            return { ok: false, servers: [], error: '读取 MCP 客户端配置失败' }
        }
    }

    /**
     * 保存服务器（新增/更新）。
     *
     * - stdio 且 enabled=true 时必须 `confirmedStdio=true`（不落盘、不 spawn）；
     * - 新增后 id 由主进程生成；更新时 id 以配置为准（载荷 id 仅用于定位）；
     * - `env` 缺省 = 保留已保存的环境变量；
     * - 保存成功后：enabled=true 则尝试连接（HTTP 直连；stdio 已确认则 spawn），
     *   连接失败不回滚配置（返回 ok=true + status=error + lastError，供 UI 展示重试）。
     */
    async saveServer(
        payload: McpClientSaveRequest,
        options: { confirmedStdio: boolean }
    ): Promise<McpClientSaveResult> {
        return this.enqueue(async () => {
            try {
                const config = await this.ensureConfig()
                const rawServer = isPlainObject(payload) ? payload.server : undefined
                if (!isPlainObject(rawServer)) {
                    throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器配置必须是对象')
                }
                const rawId = typeof rawServer.id === 'string' ? rawServer.id.trim() : ''
                const existingIndex =
                    rawId.length > 0
                        ? config.servers.findIndex((server) => server.id === rawId)
                        : -1
                if (rawId.length > 0 && existingIndex < 0) {
                    throw new McpClientError('SERVER_NOT_FOUND', `MCP 服务器不存在：${rawId}`)
                }
                const existing = existingIndex >= 0 ? config.servers[existingIndex] : undefined
                if (
                    existing === undefined &&
                    config.servers.length >= AI_MCP_CLIENT_LIMITS.maxServers
                ) {
                    throw new McpClientError(
                        'LIMIT_EXCEEDED',
                        `MCP 服务器数量已达上限（最多 ${AI_MCP_CLIENT_LIMITS.maxServers} 个）`
                    )
                }
                const server = normalizeMcpServerConfig(rawServer, {
                    ...(existing !== undefined ? { existingId: existing.id } : {}),
                    ...(existing !== undefined && existing.transport === 'stdio'
                        ? { existingEnv: existing.env }
                        : {}),
                    now: this.resolved.now
                })
                const needsStdioConfirm = server.transport === 'stdio' && server.enabled
                if (needsStdioConfirm && options.confirmedStdio !== true) {
                    throw new McpClientError(
                        'STDIO_CONFIRM_REQUIRED',
                        '启用 stdio 服务器前必须确认完整命令、参数与环境变量键名'
                    )
                }
                const nextServers = [...config.servers]
                if (existingIndex >= 0) {
                    nextServers[existingIndex] = server
                } else {
                    nextServers.push(server)
                }
                await this.persistConfig({
                    version: MCP_CLIENT_CONFIG_VERSION,
                    servers: nextServers
                })
                this.config = { version: MCP_CLIENT_CONFIG_VERSION, servers: nextServers }
                // 连接状态处理：停用/transport 变化先断开
                if (!server.enabled) {
                    await this.disposeRuntime(server.id)
                    this.runtime.set(server.id, {
                        status: 'disabled',
                        tools: [],
                        session: null
                    })
                } else {
                    try {
                        await this.connectServer(server, {
                            confirmedStdio: options.confirmedStdio,
                            forceReconnect: existing !== undefined
                        })
                    } catch (error) {
                        if (
                            error instanceof McpClientError &&
                            error.code === 'STDIO_CONFIRM_REQUIRED'
                        ) {
                            throw error
                        }
                        // 连接失败不回滚配置：保留 error 状态供 UI 展示/重试
                    }
                }
                return { ok: true, servers: await this.snapshotServers() }
            } catch (error) {
                if (error instanceof McpClientError) {
                    return { ok: false, code: error.code, error: error.message }
                }
                logger.warn('[MCP Client] 保存服务器失败：', error)
                return { ok: false, code: 'INTERNAL_ERROR', error: '保存 MCP 服务器失败' }
            }
        })
    }

    /** 删除服务器（断开连接 + 删除配置项 + 原子写） */
    async deleteServer(payload: unknown): Promise<McpClientDeleteResult> {
        return this.enqueue(async () => {
            try {
                const serverId =
                    isPlainObject(payload) && typeof payload.serverId === 'string'
                        ? payload.serverId.trim()
                        : ''
                if (!AI_MCP_SERVER_ID_PATTERN.test(serverId)) {
                    throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器 id 非法')
                }
                const config = await this.ensureConfig()
                const nextServers = config.servers.filter((server) => server.id !== serverId)
                if (nextServers.length === config.servers.length) {
                    throw new McpClientError('SERVER_NOT_FOUND', `MCP 服务器不存在：${serverId}`)
                }
                await this.disposeRuntime(serverId)
                await this.persistConfig({
                    version: MCP_CLIENT_CONFIG_VERSION,
                    servers: nextServers
                })
                this.config = { version: MCP_CLIENT_CONFIG_VERSION, servers: nextServers }
                logger.info(`[MCP Client] 已删除服务器：id=${serverId}`)
                return { ok: true, servers: await this.snapshotServers() }
            } catch (error) {
                if (error instanceof McpClientError) {
                    return { ok: false, code: error.code, error: error.message }
                }
                logger.warn('[MCP Client] 删除服务器失败：', error)
                return { ok: false, code: 'INTERNAL_ERROR', error: '删除 MCP 服务器失败' }
            }
        })
    }

    /** 测试连接（stdio 每次都会真实 spawn，必须 confirmedStdio） */
    async testConnect(payload: McpClientTestConnectRequest): Promise<McpClientTestConnectResult> {
        return this.enqueue(async () => {
            const startedAt = this.resolved.now()
            try {
                const serverId =
                    isPlainObject(payload) && typeof payload.serverId === 'string'
                        ? payload.serverId.trim()
                        : ''
                if (!AI_MCP_SERVER_ID_PATTERN.test(serverId)) {
                    throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器 id 非法')
                }
                const config = await this.ensureConfig()
                const server = config.servers.find((item) => item.id === serverId)
                if (server === undefined) {
                    throw new McpClientError('SERVER_NOT_FOUND', `MCP 服务器不存在：${serverId}`)
                }
                const confirmedStdio = isPlainObject(payload) && payload.confirmedStdio === true
                const state = await this.connectServer(server, {
                    confirmedStdio,
                    forceReconnect: true
                })
                return {
                    ok: true,
                    toolCount: state.tools.length,
                    tools: state.tools,
                    latencyMs: this.resolved.now() - startedAt
                }
            } catch (error) {
                if (error instanceof McpClientError) {
                    return { ok: false, code: error.code, error: error.message }
                }
                logger.warn('[MCP Client] 测试连接失败：', error)
                return { ok: false, code: 'CONNECT_FAILED', error: '测试 MCP 连接失败' }
            }
        })
    }

    /**
     * 刷新工具列表。
     *
     * - 指定 serverId：刷新该服务器（未启用/已停止 → 跳过）；
     * - 缺省：刷新全部启用服务器（HTTP 直接连接；stdio 仅复用已连接会话，
     *   未确认 `confirmedStdio` 时不 spawn——由设置页显式「测试连接/保存」触发）。
     */
    async refreshTools(
        payload: McpClientRefreshToolsRequest = {}
    ): Promise<McpClientRefreshToolsResult> {
        return this.enqueue(async () => {
            try {
                const config = await this.ensureConfig()
                const requestedId =
                    isPlainObject(payload) && typeof payload.serverId === 'string'
                        ? payload.serverId.trim()
                        : ''
                const confirmedStdio = isPlainObject(payload) && payload.confirmedStdio === true
                let targets = config.servers.filter((server) => server.enabled)
                if (requestedId.length > 0) {
                    if (!AI_MCP_SERVER_ID_PATTERN.test(requestedId)) {
                        throw new McpClientError('INVALID_PAYLOAD', 'MCP 服务器 id 非法')
                    }
                    const server = config.servers.find((item) => item.id === requestedId)
                    if (server === undefined) {
                        throw new McpClientError(
                            'SERVER_NOT_FOUND',
                            `MCP 服务器不存在：${requestedId}`
                        )
                    }
                    targets = server.enabled ? [server] : []
                }
                const failures: string[] = []
                for (const server of targets) {
                    try {
                        const alreadyConnected = this.runtime.get(server.id)?.status === 'connected'
                        if (server.transport === 'stdio' && !alreadyConnected && !confirmedStdio) {
                            failures.push(`${server.name}：需要确认命令后才能启动`)
                            continue
                        }
                        await this.connectServer(server, {
                            confirmedStdio,
                            forceReconnect: requestedId.length > 0
                        })
                    } catch (error) {
                        failures.push(
                            `${server.name}：${error instanceof Error ? error.message : String(error)}`
                        )
                    }
                }
                const result: McpClientRefreshToolsResult = {
                    ok: failures.length === 0,
                    servers: await this.snapshotServers()
                }
                if (failures.length > 0) {
                    result.error = failures.join('；')
                }
                return result
            } catch (error) {
                if (error instanceof McpClientError) {
                    return { ok: false, code: error.code, error: error.message }
                }
                logger.warn('[MCP Client] 刷新工具失败：', error)
                return { ok: false, code: 'INTERNAL_ERROR', error: '刷新 MCP 工具列表失败' }
            }
        })
    }

    /** 当前服务器快照（含运行时状态；用于 IPC 返回/内部复用） */
    private async snapshotServers(): Promise<McpClientServerInfo[]> {
        const config = await this.ensureConfig()
        return config.servers.map((server) => toMcpServerInfo(server, this.getRuntime(server)))
    }

    /** 已连接服务器的 MCP 工具目录（供 AI 面板装配模型工具描述；不触发连接） */
    async listConnectedAgentTools(): Promise<McpClientToolInfo[]> {
        const config = await this.ensureConfig()
        const tools: McpClientToolInfo[] = []
        for (const server of config.servers) {
            const runtime = this.runtime.get(server.id)
            if (runtime?.status !== 'connected') {
                continue
            }
            for (const tool of runtime.tools) {
                tools.push(tool)
                if (tools.length >= AI_AGENT_MCP_TOOLS_MAX) {
                    return tools
                }
            }
        }
        return tools
    }

    /**
     * 生成模型可用的 MCP 动态工具描述（`AiProviderToolDefinition`）。
     *
     * - 只包含**已连接**服务器缓存的工具（不隐式 spawn/联网）；
     * - 单轮上限 {@link AI_AGENT_MCP_TOOLS_MAX}，名称 `mcp:<serverId>:<toolName>`；
     * - 描述来自服务器（截断 1000 字符），入参 schema 按抓取时归一化结果重建。
     */
    async getAgentToolDefinitions(): Promise<AiProviderToolDefinition[]> {
        const config = await this.ensureConfig()
        const definitions: AiProviderToolDefinition[] = []
        for (const server of config.servers) {
            const runtime = this.runtime.get(server.id)
            if (runtime?.status !== 'connected') {
                continue
            }
            for (const tool of runtime.tools) {
                if (definitions.length >= AI_AGENT_MCP_TOOLS_MAX) {
                    return definitions
                }
                definitions.push({
                    name: buildMcpAgentToolId(server.id, tool.name),
                    description:
                        tool.description.length > 0
                            ? tool.description
                            : `MCP 工具 ${tool.name}（服务器：${server.name}）`,
                    parameters: {
                        type: 'object',
                        properties: { ...tool.inputSchema.properties },
                        required: [...tool.inputSchema.required]
                    }
                })
            }
        }
        return definitions
    }

    /**
     * 执行 MCP 工具（`AI.EXECUTE_TOOL` 路由入口）。
     *
     * @param toolId `mcp:<serverId>:<toolName>`
     * @param rawInput 入参对象
     * @param options.approved 用户是否已审批（`trustReadonly=true` 时无需审批）
     * @returns 成功结果文本（8 KiB 截断）/ 失败错误码与可读原因
     */
    async executeTool(
        toolId: string,
        rawInput: unknown,
        options: { approved: boolean } = { approved: false }
    ): Promise<{
        ok: boolean
        result?: string
        code?: AiToolErrorCode
        error?: string
        truncated?: boolean
    }> {
        const parsed = parseMcpAgentToolId(toolId)
        if (parsed === null) {
            return { ok: false, code: 'INVALID_INPUT', error: `MCP 工具 id 非法：${toolId}` }
        }
        const config = await this.ensureConfig()
        const server = config.servers.find((item) => item.id === parsed.serverId)
        if (server === undefined) {
            return {
                ok: false,
                code: 'UNKNOWN_TOOL',
                error: `MCP 服务器不存在：${parsed.serverId}`
            }
        }
        const runtime = this.runtime.get(server.id)
        if (runtime?.status !== 'connected' || runtime.session === null) {
            return {
                ok: false,
                code: 'MCP_UNAVAILABLE',
                error: runtime?.lastError ?? `MCP 服务器未连接：${server.name}`
            }
        }
        const tool = runtime.tools.find((item) => item.name === parsed.toolName)
        if (tool === undefined) {
            return {
                ok: false,
                code: 'UNKNOWN_TOOL',
                error: `MCP 服务器「${server.name}」不存在工具：${parsed.toolName}`
            }
        }
        const permission = server.trustReadonly ? 'auto' : 'approval'
        if (permission === 'approval' && options.approved !== true) {
            return {
                ok: false,
                code: 'APPROVAL_REQUIRED',
                error: 'MCP 工具调用未获得用户审批（approved 必须为 true），已拒绝执行。'
            }
        }
        if (rawInput !== undefined && rawInput !== null && !isPlainObject(rawInput)) {
            return { ok: false, code: 'INVALID_INPUT', error: 'MCP 工具入参必须是 JSON 对象' }
        }
        const args = isPlainObject(rawInput) ? rawInput : {}
        const startedAt = this.resolved.now()
        try {
            const rawResult = await runtime.session.callTool(tool.name, args)
            const extracted = extractMcpToolResultText(rawResult)
            logger.info(
                `[MCP Client] 工具调用完成：server=${server.id} tool=${tool.name} ` +
                    `ok=true chars=${extracted.text.length} 耗时=${this.resolved.now() - startedAt}ms`
            )
            return {
                ok: true,
                result: extracted.text,
                ...(extracted.truncated ? { truncated: true } : {})
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            logger.warn(
                `[MCP Client] 工具调用失败：server=${server.id} tool=${tool.name} 原因=${message}`
            )
            return {
                ok: false,
                code: 'MCP_TOOL_FAILED',
                error: `MCP 工具调用失败：${message}`
            }
        }
    }

    /** 关闭全部连接（应用退出/单测清理；stdout 子进程全部 kill） */
    async shutdown(): Promise<void> {
        this.shuttingDown = true
        const ids = [...this.runtime.keys()]
        for (const serverId of ids) {
            await this.disposeRuntime(serverId)
        }
        this.runtime.clear()
    }
}

/* ============================================================================
 * 七、进程级单例 + 应用退出清理
 * ========================================================================== */

/** 进程级唯一 MCP Client 管理器（IPC 层使用） */
export const mcpClientManager = new McpClientManager()

/** 是否已注册退出清理（幂等） */
let cleanupRegistered = false

/**
 * 注册应用退出清理（`will-quit` → 全部 stdio 子进程 kill）。
 *
 * 放在模块加载时注册一次：应用退出时 Electron 触发 will-quit，异步关闭在进程结束前
 * 尽力完成；`process.once('exit')` 兜底同步触发（子进程 kill 为同步调用）。
 */
export function registerMcpClientAppCleanup(): void {
    if (cleanupRegistered) {
        return
    }
    cleanupRegistered = true
    try {
        app?.once?.('will-quit', () => {
            void mcpClientManager.shutdown()
        })
    } catch (error) {
        logger.warn('[MCP Client] 注册应用退出清理失败：', error)
    }
    try {
        process.once('exit', () => {
            void mcpClientManager.shutdown()
        })
    } catch {
        // 非 Node 环境（理论上不存在）忽略
    }
}

// 模块加载即注册（IPC 注册由 registry 编排；清理注册无需额外步骤）
registerMcpClientAppCleanup()

/** 供测试重置单例状态（关闭所有会话；应用运行期不调用） */
export async function resetMcpClientManagerForTesting(): Promise<void> {
    await mcpClientManager.shutdown()
}

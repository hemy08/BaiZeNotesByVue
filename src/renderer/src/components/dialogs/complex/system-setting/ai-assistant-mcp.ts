/**
 * AI 助手 MCP 页 —— 只读工具清单、本地代理检测状态与客户端配置纯函数
 * （1.5.7 体验调整：MCP 页新增「本地代理」区；1.5.7 新功能：真实自动检测；
 *   1.5.8 Wave 3：新增「MCP 客户端」区——外部 MCP 服务器配置/表单/stdio 确认纯函数）
 *
 * 本文件只放纯数据 / 纯函数（不依赖 Vue / DOM / Electron），便于单测：
 * - `MCP_READONLY_TOOLS`：主进程 `src/main/mcp/tools.ts` 的 7 个只读工具名（仅展示）；
 * - 本地代理卡片清单（Claude Code / Codex / GitHub Copilot / OpenCode / Pi /
 *   Antigravity CLI / Kiro / Hermes Agent）：id 与显示名的**渲染层真源**，id 必须与
 *   `src/shared/types/ai.ts` 的 `LocalAgentId` 联合、主进程检测表
 *   `src/main/ai/local-agents.ts#LOCAL_AGENT_DEFINITIONS` 完全一致
 *   （`tests/unit/ai/local-agents.test.ts` 做三处对齐校验）；
 * - 检测状态纯函数：把 `AI.DETECT_LOCAL_AGENTS` 返回的检测结果映射为卡片状态
 *   （installed / missing / error / undetected + 版本/失败原因）；运行期对主进程返回值
 *   做结构归一化（非法项丢弃、未知 id 忽略，不因脏数据抛异常）；
 * - MCP 客户端配置 JSON 生成：从现有 `MCP.GET_STATUS` 状态数据（url / port / token）生成
 *   可粘贴到本地代理的 `mcpServers` 配置；不新增数据源；
 * - 1.5.8 Wave 3 MCP Client（REQ-AG-05）：服务器列表结构归一化、表单草稿 ⇄ 载荷转换、
 *   参数/环境变量文本解析、上限校验与 stdio 二次确认展示行生成（纯函数，可单测）。
 *
 * 检测命令/路径等敏感细节只在主进程维护：渲染层只消费 `{ id, name, installed, version }`
 * 与可选错误文案，不持有任何可执行命令。
 */
import type { LocalAgentDetection, LocalAgentId } from '../../../../../../shared/types/ai'
import { AI_MCP_CLIENT_LIMITS } from '../../../../../../shared/constants/ai/ai-tools'
import type {
    McpClientServerConfig,
    McpClientServerInfo,
    McpClientToolInfo,
    McpClientTransport
} from '../../../../../../shared/types/ipc'

/**
 * MCP 只读工具名（主进程 `src/main/mcp/tools.ts` 的 7 个工具；本页仅用于展示，
 * 不参与任何调用，工具增删以主进程实现与契约为准）。
 */
export const MCP_READONLY_TOOLS = [
    'search_wiki',
    'read_page',
    'list_pages',
    'read_schema',
    'list_tags',
    'get_backlinks',
    'read_raw'
] as const

/** 本地代理标识（与主进程检测表共用 shared `LocalAgentId`，新增代理须两端同步） */
export type McpLocalAgentId = LocalAgentId

/**
 * 本地代理卡片状态：
 * - `undetected`：尚未检测（首次进入 MCP 节点的初始态，不自动扫描）；
 * - `installed`：已安装（有版本时显示「已安装 · 版本 x.y.z」，无版本显示「已安装 · 版本未知」）；
 * - `missing`：未安装（`where`/`which` 未命中）；
 * - `error`：检测失败（安装检测命令超时/异常；可重试）。
 */
export type McpLocalAgentStatus = 'installed' | 'missing' | 'undetected' | 'error'

/** 单个本地代理静态定义（名称是品牌名，按 I18N-15 不翻译，中英词典均显示原文） */
export interface McpLocalAgentDefinition {
    id: McpLocalAgentId
    /** 品牌 / 产品名（不翻译；与主进程检测表同名） */
    name: string
}

/** 单个本地代理卡片状态（静态定义 + 检测结果；组件用 reactive 数组渲染） */
export interface McpLocalAgentState extends McpLocalAgentDefinition {
    status: McpLocalAgentStatus
    /** 检测到的版本（installed 且主进程解析到版本时存在；缺失时显示「版本未知」） */
    version?: string
    /** 检测失败的可读原因（status=error 时展示；installed 但版本未知时作提示） */
    error?: string
}

/** 本地代理清单（顺序即界面顺序；与主进程检测表同序，新增代理两端同步） */
export const MCP_LOCAL_AGENTS: readonly McpLocalAgentDefinition[] = [
    { id: 'claude-code', name: 'Claude Code' },
    { id: 'codex', name: 'Codex' },
    { id: 'github-copilot', name: 'GitHub Copilot' },
    { id: 'opencode', name: 'OpenCode' },
    { id: 'pi', name: 'Pi' },
    { id: 'antigravity-cli', name: 'Antigravity CLI' },
    { id: 'kiro', name: 'Kiro' },
    { id: 'hermes-agent', name: 'Hermes Agent' }
] as const

/**
 * 检测状态 → i18n 文案键（静态常量表；渲染层 t(KEY[status]) 动态解析，
 * 由 i18n 词典门禁与组件测试共同守护）。
 *
 * 说明：`installed` 的徽标文案由组件按「有版本 / 无版本」二选一渲染
 * （`mcpLocalAgentStatusInstalledVersion` / `mcpLocalAgentStatusInstalledUnknown`），
 * 本表保留 installed 基础键供无障碍名称与测试读取。
 */
export const MCP_LOCAL_AGENT_STATUS_LABEL_KEYS: Record<McpLocalAgentStatus, string> = {
    installed: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusInstalled',
    missing: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusMissing',
    undetected: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusUndetected',
    error: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusError'
}

/** 创建初始卡片状态（全部「未检测」；首次进入 MCP 节点不自动检测） */
export function createMcpLocalAgentStates(): McpLocalAgentState[] {
    return MCP_LOCAL_AGENTS.map((agent) => ({ ...agent, status: 'undetected' }))
}

/**
 * 运行期结构归一化：把 `AI.DETECT_LOCAL_AGENTS` 的返回值收敛为 `LocalAgentDetection[]`。
 *
 * 防御口径（主进程异常/旧 preload/伪造返回）：
 * - 非数组 → 返回 null（调用方按「检测失败」提示，保留原卡片状态）；
 * - 非法项（非对象/未知 id/installed 非布尔）→ 丢弃，不抛异常；
 * - 版本/路径/错误文本只接受非空字符串并 trim，其余字段忽略。
 */
export function normalizeMcpLocalAgentDetections(raw: unknown): LocalAgentDetection[] | null {
    if (!Array.isArray(raw)) {
        return null
    }
    const knownIds = new Set<string>(MCP_LOCAL_AGENTS.map((agent) => agent.id))
    const nameById = new Map<string, string>(
        MCP_LOCAL_AGENTS.map((agent) => [agent.id, agent.name])
    )
    const result: LocalAgentDetection[] = []
    for (const item of raw) {
        if (!item || typeof item !== 'object') {
            continue
        }
        const record = item as Record<string, unknown>
        const id = record.id
        if (typeof id !== 'string' || !knownIds.has(id)) {
            continue
        }
        if (typeof record.installed !== 'boolean') {
            continue
        }
        const version = typeof record.version === 'string' ? record.version.trim() : ''
        const name = typeof record.name === 'string' ? record.name.trim() : ''
        const errorText = typeof record.error === 'string' ? record.error.trim() : ''
        result.push({
            id: id as LocalAgentId,
            name: name.length > 0 ? name : (nameById.get(id) ?? id),
            installed: record.installed,
            ...(version.length > 0 ? { version } : {}),
            ...(errorText.length > 0 ? { error: errorText } : {})
        })
    }
    return result
}

/**
 * 把一次检测结果合并进卡片状态（纯函数，返回新数组；不改入参）。
 *
 * 语义：
 * - 检测结果里缺少的代理保持原状态（如旧主进程只返回部分项，不清空已有结果）；
 * - installed=true → status=installed + version（可能缺省）/ error（版本检测失败的提示）；
 * - installed=false 且有 error → status=error（检测失败，可重试）；
 * - installed=false 且无 error → status=missing（确认未安装）。
 */
export function applyMcpLocalAgentDetections(
    states: readonly McpLocalAgentState[],
    detections: readonly LocalAgentDetection[]
): McpLocalAgentState[] {
    const detectionById = new Map<string, LocalAgentDetection>()
    for (const detection of detections) {
        detectionById.set(detection.id, detection)
    }
    return states.map((state) => {
        const detection = detectionById.get(state.id)
        if (!detection) {
            return { ...state }
        }
        const error = detection.error !== undefined && detection.error.trim().length > 0
        const version = detection.version !== undefined ? detection.version.trim() : ''
        if (detection.installed) {
            return {
                id: state.id,
                name: state.name,
                status: 'installed',
                ...(version.length > 0 ? { version } : {}),
                ...(error ? { error: detection.error } : {})
            }
        }
        return {
            id: state.id,
            name: state.name,
            status: error ? 'error' : 'missing',
            ...(error ? { error: detection.error } : {})
        }
    })
}

/** 各检测状态的卡片数量（供检测完成汇总文案与测试断言） */
export interface McpLocalAgentStatusCounts {
    installed: number
    missing: number
    undetected: number
    error: number
}

/** 统计各状态卡片数量（纯函数；汇总文案使用） */
export function countMcpLocalAgentStatuses(
    states: readonly McpLocalAgentState[]
): McpLocalAgentStatusCounts {
    const counts: McpLocalAgentStatusCounts = {
        installed: 0,
        missing: 0,
        undetected: 0,
        error: 0
    }
    for (const state of states) {
        counts[state.status] += 1
    }
    return counts
}

/** 生成 MCP 客户端配置所需的状态字段（来自 `MCP.GET_STATUS`，不新增数据源） */
export interface McpClientConfigSource {
    /** 服务是否正在监听（未运行时无法生成可连接配置） */
    running: boolean
    /** 实际监听端口（用于报告；URL 已包含端口） */
    port: number
    /** 实际 MCP 地址（服务运行时由主进程返回） */
    url: string
    /** 访问令牌（服务运行时由主进程返回；空串 = 当前状态不含令牌） */
    token: string
}

/**
 * 生成 MCP 客户端配置对象（可直接粘贴到支持 `mcpServers` 的客户端配置）。
 *
 * - 未运行 / 无 URL → 返回 null（渲染层禁用复制按钮并提示先启用服务）；
 * - 有令牌 → `headers.Authorization = Bearer <token>`；
 * - 无令牌 → 不加 headers，并写入 `_note`（非标准字段，仅提示用户去 MCP 页复制令牌），
 *   避免生成一个看似可用但实际 401 的配置。
 *
 * @param source MCP 实时状态（`MCP.GET_STATUS`）
 * @param tokenMissingNote 无令牌时写入配置的提示文案（由调用方注入 i18n 文本，纯函数不做翻译）
 */
export function buildMcpClientConfig(
    source: McpClientConfigSource,
    tokenMissingNote: string
): Record<string, unknown> | null {
    if (!source.running) {
        return null
    }
    const url = source.url.trim()
    if (url.length === 0) {
        return null
    }
    const token = source.token.trim()
    const server: Record<string, unknown> = { type: 'http', url }
    if (token.length > 0) {
        server.headers = { Authorization: `Bearer ${token}` }
    }
    const config: Record<string, unknown> = { mcpServers: { 'baize-notes': server } }
    const note = tokenMissingNote.trim()
    if (token.length === 0 && note.length > 0) {
        config._note = note
    }
    return config
}

/** 生成 MCP 客户端配置 JSON 文本（null = 服务未运行，无法生成） */
export function serializeMcpClientConfig(
    source: McpClientConfigSource,
    tokenMissingNote: string
): string | null {
    const config = buildMcpClientConfig(source, tokenMissingNote)
    return config === null ? null : JSON.stringify(config, null, 2)
}

/* ============================================================================
 * 1.5.8 Wave 3：MCP 客户端（外部 MCP 服务器）纯函数
 * ========================================================================== */

/** MCP 客户端服务器数量上限（与主进程 shared 常量同源） */
export const MCP_CLIENT_MAX_SERVERS = AI_MCP_CLIENT_LIMITS.maxServers

/** 传输方式下拉选项（顺序即界面顺序） */
export const MCP_CLIENT_TRANSPORT_OPTIONS: readonly McpClientTransport[] = ['http', 'stdio']

/** 新服务器名称缺省值（transport 区分，便于用户识别） */
export function defaultMcpClientServerName(transport: McpClientTransport): string {
    return transport === 'http' ? 'MCP HTTP Server' : 'MCP stdio Server'
}

/**
 * MCP 客户端编辑表单草稿（渲染层状态；提交前经 {@link buildMcpClientSavePayload} 转载荷）。
 *
 * 环境变量在编辑表单中以文本行展示（`KEY=VALUE`）；列表接口不返回环境变量值，
 * 编辑已有服务器时只回填键名、值留空（提交时留空项会被忽略 → 主进程保留原值）。
 */
export interface McpClientServerDraft {
    /** 服务器 id（空 = 新增） */
    id: string
    name: string
    transport: McpClientTransport
    url: string
    command: string
    /** 参数文本（每行一个） */
    argsText: string
    /** 环境变量文本（每行 `KEY=VALUE`；值为空表示沿用已保存值） */
    envText: string
    enabled: boolean
    trustReadonly: boolean
}

/** 创建空草稿（指定传输方式） */
export function createMcpClientServerDraft(
    transport: McpClientTransport = 'http'
): McpClientServerDraft {
    return {
        id: '',
        name: defaultMcpClientServerName(transport),
        transport,
        url: '',
        command: '',
        argsText: '',
        envText: '',
        enabled: false,
        trustReadonly: false
    }
}

/** 服务器信息 → 编辑草稿（环境变量只回填键名，值留空） */
export function draftFromMcpClientServer(server: McpClientServerInfo): McpClientServerDraft {
    return {
        id: server.id,
        name: server.name,
        transport: server.transport,
        url: server.url,
        command: server.command,
        argsText: server.args.join('\n'),
        envText: server.envKeys.map((key) => `${key}=`).join('\n'),
        enabled: server.enabled,
        trustReadonly: server.trustReadonly
    }
}

/** 参数文本解析结果 */
export type McpClientArgsParseResult =
    | { ok: true; args: string[] }
    | { ok: false; errorKey: string; errorParams?: Record<string, string | number> }

/**
 * 解析 stdio 参数文本（每行一个参数；忽略空行；上限 20 个、每个 ≤256 字符）。
 */
export function parseMcpClientArgsText(text: string): McpClientArgsParseResult {
    const lines = String(text ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    if (lines.length > AI_MCP_CLIENT_LIMITS.maxArgs) {
        return {
            ok: false,
            errorKey: 'dialogRenderer.aiAssistant.mcpClientArgsTooMany',
            errorParams: { max: AI_MCP_CLIENT_LIMITS.maxArgs }
        }
    }
    for (const line of lines) {
        if (line.length > AI_MCP_CLIENT_LIMITS.maxArgChars) {
            return {
                ok: false,
                errorKey: 'dialogRenderer.aiAssistant.mcpClientArgTooLong',
                errorParams: { max: AI_MCP_CLIENT_LIMITS.maxArgChars }
            }
        }
    }
    return { ok: true, args: lines }
}

/** 环境变量文本解析结果（`values` 只包含值为非空的行） */
export type McpClientEnvParseResult =
    | {
          ok: true
          env: Record<string, string>
          /** 只写了键名（值为空）的行：提交时忽略，主进程保留已保存值 */
          emptyValueKeys: string[]
      }
    | { ok: false; errorKey: string; errorParams?: Record<string, string | number> }

/**
 * 解析 stdio 环境变量文本（每行 `KEY=VALUE`；忽略空行；上限 20 项、键 ≤128、值 ≤1024）。
 */
export function parseMcpClientEnvText(text: string): McpClientEnvParseResult {
    const lines = String(text ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    if (lines.length > AI_MCP_CLIENT_LIMITS.maxEnvItems) {
        return {
            ok: false,
            errorKey: 'dialogRenderer.aiAssistant.mcpClientEnvTooMany',
            errorParams: { max: AI_MCP_CLIENT_LIMITS.maxEnvItems }
        }
    }
    const env: Record<string, string> = {}
    const emptyValueKeys: string[] = []
    for (const line of lines) {
        const separatorIndex = line.indexOf('=')
        const key = (separatorIndex >= 0 ? line.slice(0, separatorIndex) : line).trim()
        const value = separatorIndex >= 0 ? line.slice(separatorIndex + 1) : ''
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
            return {
                ok: false,
                errorKey: 'dialogRenderer.aiAssistant.mcpClientEnvKeyInvalid',
                errorParams: { key }
            }
        }
        if (key.length > AI_MCP_CLIENT_LIMITS.maxEnvKeyChars) {
            return {
                ok: false,
                errorKey: 'dialogRenderer.aiAssistant.mcpClientEnvKeyTooLong',
                errorParams: { max: AI_MCP_CLIENT_LIMITS.maxEnvKeyChars }
            }
        }
        if (value.length > AI_MCP_CLIENT_LIMITS.maxEnvValueChars) {
            return {
                ok: false,
                errorKey: 'dialogRenderer.aiAssistant.mcpClientEnvValueTooLong',
                errorParams: { key, max: AI_MCP_CLIENT_LIMITS.maxEnvValueChars }
            }
        }
        if (value.length === 0) {
            emptyValueKeys.push(key)
            continue
        }
        env[key] = value
    }
    return { ok: true, env, emptyValueKeys }
}

/** 表单校验结果 */
export type McpClientDraftValidation =
    | {
          ok: true
          request: {
              id?: string
              name: string
              transport: McpClientTransport
              url?: string
              command?: string
              args?: string[]
              env?: Record<string, string>
              enabled: boolean
              trustReadonly: boolean
          }
          /** 服务端需要保留的环境变量键（值为空的行；提交时省略 env 以保留） */
          keepExistingEnv: boolean
      }
    | { ok: false; errorKey: string; errorParams?: Record<string, string | number> }

/**
 * 校验表单草稿并构造 `MCP.CLIENT_SAVE` 载荷（纯函数；错误返回 i18n key + 参数）。
 *
 * 规则（与主进程校验同口径，提前在 UI 提示）：
 * - 名称 1~80 字符；HTTP：URL 必填、≤2048、仅 http/https；stdio：命令必填、≤512；
 * - 参数/环境变量经文本解析；有值环境变量 → 提交 env；全部为空 → 省略 env（保留原值）；
 * - 新增（id 为空）不传 id（主进程生成）。
 */
export function validateMcpClientServerDraft(
    draft: McpClientServerDraft
): McpClientDraftValidation {
    const name = String(draft.name ?? '').trim()
    if (name.length === 0) {
        return { ok: false, errorKey: 'dialogRenderer.aiAssistant.mcpClientNameRequired' }
    }
    if (name.length > AI_MCP_CLIENT_LIMITS.maxNameChars) {
        return {
            ok: false,
            errorKey: 'dialogRenderer.aiAssistant.mcpClientNameTooLong',
            errorParams: { max: AI_MCP_CLIENT_LIMITS.maxNameChars }
        }
    }
    if (draft.transport === 'http') {
        const url = String(draft.url ?? '').trim()
        if (url.length === 0) {
            return { ok: false, errorKey: 'dialogRenderer.aiAssistant.mcpClientUrlRequired' }
        }
        if (url.length > AI_MCP_CLIENT_LIMITS.maxUrlChars) {
            return {
                ok: false,
                errorKey: 'dialogRenderer.aiAssistant.mcpClientUrlTooLong',
                errorParams: { max: AI_MCP_CLIENT_LIMITS.maxUrlChars }
            }
        }
        if (!/^https?:\/\//i.test(url)) {
            return { ok: false, errorKey: 'dialogRenderer.aiAssistant.mcpClientUrlInvalid' }
        }
        return {
            ok: true,
            request: {
                ...(draft.id.length > 0 ? { id: draft.id } : {}),
                name,
                transport: 'http',
                url,
                enabled: draft.enabled,
                trustReadonly: draft.trustReadonly
            },
            keepExistingEnv: false
        }
    }
    // ---------- stdio ----------
    const command = String(draft.command ?? '').trim()
    if (command.length === 0) {
        return { ok: false, errorKey: 'dialogRenderer.aiAssistant.mcpClientCommandRequired' }
    }
    if (command.length > AI_MCP_CLIENT_LIMITS.maxCommandChars) {
        return {
            ok: false,
            errorKey: 'dialogRenderer.aiAssistant.mcpClientCommandTooLong',
            errorParams: { max: AI_MCP_CLIENT_LIMITS.maxCommandChars }
        }
    }
    const argsResult = parseMcpClientArgsText(draft.argsText)
    if (!argsResult.ok) {
        return argsResult
    }
    const envResult = parseMcpClientEnvText(draft.envText)
    if (!envResult.ok) {
        return envResult
    }
    const hasEnvValues = Object.keys(envResult.env).length > 0
    return {
        ok: true,
        request: {
            ...(draft.id.length > 0 ? { id: draft.id } : {}),
            name,
            transport: 'stdio',
            command,
            args: argsResult.args,
            ...(hasEnvValues ? { env: envResult.env } : {}),
            enabled: draft.enabled,
            trustReadonly: draft.trustReadonly
        },
        // 已有服务器且用户只回填了键名（值留空）：省略 env 让主进程保留原值
        keepExistingEnv: draft.id.length > 0
    }
}

/**
 * 构造 stdio 启用二次确认展示数据（完整命令 + 参数 + 环境变量**键名**，不含值明文）。
 */
export interface McpStdioConfirmPreview {
    /** 完整命令行（命令 + 参数，单行） */
    commandLine: string
    /** 参数逐行（便于等宽展示） */
    args: string[]
    /** 环境变量键名（值不展示） */
    envKeys: string[]
}

/**
 * 生成 stdio 二次确认展示数据（spawn 前必须展示给用户确认）。
 *
 * @param request 待保存载荷中的 stdio 配置（或已保存服务器信息）
 */
export function buildMcpStdioConfirmPreview(request: {
    command: string
    args: string[]
    env?: Record<string, string>
    envKeys?: readonly string[]
}): McpStdioConfirmPreview {
    const args = [...request.args]
    return {
        commandLine: [request.command, ...args].join(' '),
        args,
        envKeys:
            request.envKeys !== undefined ? [...request.envKeys] : Object.keys(request.env ?? {})
    }
}

/** 服务器状态 → i18n 键（设置页状态徽标/测试结果共用） */
export const MCP_CLIENT_STATUS_LABEL_KEYS: Readonly<Record<string, string>> = {
    disabled: 'dialogRenderer.aiAssistant.mcpClientStatusDisabled',
    connected: 'dialogRenderer.aiAssistant.mcpClientStatusConnected',
    error: 'dialogRenderer.aiAssistant.mcpClientStatusError'
}

/** 传输方式 → i18n 键 */
export const MCP_CLIENT_TRANSPORT_LABEL_KEYS: Readonly<Record<McpClientTransport, string>> = {
    http: 'dialogRenderer.aiAssistant.mcpClientTransportHttp',
    stdio: 'dialogRenderer.aiAssistant.mcpClientTransportStdio'
}

/** 运行期结构归一化：MCP.CLIENT_LIST 返回值 → 服务器信息数组（非法项丢弃，不抛异常） */
export function normalizeMcpClientServers(raw: unknown): McpClientServerInfo[] | null {
    if (raw === null || raw === undefined || typeof raw !== 'object') {
        return null
    }
    const record = raw as { ok?: unknown; servers?: unknown }
    if (record.ok !== true || !Array.isArray(record.servers)) {
        return null
    }
    const servers: McpClientServerInfo[] = []
    for (const item of record.servers) {
        if (!item || typeof item !== 'object') {
            continue
        }
        const server = item as Record<string, unknown>
        if (typeof server.id !== 'string' || server.id.length === 0) {
            continue
        }
        if (server.transport !== 'http' && server.transport !== 'stdio') {
            continue
        }
        const tools: McpClientToolInfo[] = []
        if (Array.isArray(server.tools)) {
            for (const tool of server.tools) {
                if (!tool || typeof tool !== 'object') {
                    continue
                }
                const toolRecord = tool as Record<string, unknown>
                if (typeof toolRecord.name !== 'string' || toolRecord.name.length === 0) {
                    continue
                }
                const schema =
                    toolRecord.inputSchema !== null && typeof toolRecord.inputSchema === 'object'
                        ? (toolRecord.inputSchema as Record<string, unknown>)
                        : {}
                const properties: Record<string, { type: string; description?: string }> = {}
                if (
                    schema.properties !== null &&
                    typeof schema.properties === 'object' &&
                    !Array.isArray(schema.properties)
                ) {
                    for (const [propertyName, propertyValue] of Object.entries(
                        schema.properties as Record<string, unknown>
                    )) {
                        if (propertyValue && typeof propertyValue === 'object') {
                            const value = propertyValue as Record<string, unknown>
                            properties[propertyName] = {
                                type: typeof value.type === 'string' ? value.type : 'string',
                                ...(typeof value.description === 'string'
                                    ? { description: value.description }
                                    : {})
                            }
                        }
                    }
                }
                tools.push({
                    name: toolRecord.name,
                    description:
                        typeof toolRecord.description === 'string' ? toolRecord.description : '',
                    inputSchema: {
                        type: 'object',
                        properties,
                        required: Array.isArray(schema.required)
                            ? schema.required.filter(
                                  (name): name is string => typeof name === 'string'
                              )
                            : []
                    },
                    permission: toolRecord.permission === 'auto' ? 'auto' : 'approval'
                })
            }
        }
        servers.push({
            id: server.id,
            name: typeof server.name === 'string' ? server.name : server.id,
            transport: server.transport,
            url: typeof server.url === 'string' ? server.url : '',
            command: typeof server.command === 'string' ? server.command : '',
            args: Array.isArray(server.args)
                ? server.args.filter((arg): arg is string => typeof arg === 'string')
                : [],
            envKeys: Array.isArray(server.envKeys)
                ? server.envKeys.filter((key): key is string => typeof key === 'string')
                : [],
            enabled: server.enabled === true,
            trustReadonly: server.trustReadonly === true,
            status:
                server.status === 'connected' || server.status === 'error'
                    ? server.status
                    : 'disabled',
            toolCount: typeof server.toolCount === 'number' ? server.toolCount : tools.length,
            tools,
            ...(typeof server.lastError === 'string' && server.lastError.length > 0
                ? { lastError: server.lastError }
                : {})
        })
    }
    return servers
}

/** 便于单测：草稿 → 主进程配置结构（不校验；仅形状转换） */
export function draftToServerConfigShape(
    draft: McpClientServerDraft
): Partial<McpClientServerConfig> {
    return {
        ...(draft.id.length > 0 ? { id: draft.id } : {}),
        name: draft.name,
        transport: draft.transport,
        url: draft.transport === 'http' ? draft.url : '',
        command: draft.transport === 'stdio' ? draft.command : '',
        enabled: draft.enabled,
        trustReadonly: draft.trustReadonly
    }
}

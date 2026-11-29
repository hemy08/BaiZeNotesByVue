/**
 * AI 助手 MCP 页 —— 只读工具清单、本地代理检测状态与客户端配置纯函数
 * （1.5.7 体验调整：MCP 页新增「本地代理」区；1.5.7 新功能：真实自动检测）
 *
 * 本文件只放纯数据 / 纯函数（不依赖 Vue / DOM / Electron），便于单测：
 * - `MCP_READONLY_TOOLS`：主进程 `src/main/mcp/tools.ts` 的 7 个只读工具名（仅展示）；
 * - 本地代理卡片清单（Claude Code / Codex / GitHub Copilot / OpenCode / Pi /
 *   Antigravity CLI / Kiro / Hermes Agent）：id 与显示名的**渲染层真源**，id 必须与
 *   `src/shared/types/ai.ts` 的 `LocalAgentId` 联合、主进程检测表
 *   `src/main/ai/local-agents.ts#LOCAL_AGENT_DEFINITIONS` 完全一致
 *   （`tests/unit/local-agents.test.ts` 做三处对齐校验）；
 * - 检测状态纯函数：把 `AI.DETECT_LOCAL_AGENTS` 返回的检测结果映射为卡片状态
 *   （installed / missing / error / undetected + 版本/失败原因）；运行期对主进程返回值
 *   做结构归一化（非法项丢弃、未知 id 忽略，不因脏数据抛异常）；
 * - MCP 客户端配置 JSON 生成：从现有 `MCP.GET_STATUS` 状态数据（url / port / token）生成
 *   可粘贴到本地代理的 `mcpServers` 配置；不新增数据源。
 *
 * 检测命令/路径等敏感细节只在主进程维护：渲染层只消费 `{ id, name, installed, version }`
 * 与可选错误文案，不持有任何可执行命令。
 */
import type { LocalAgentDetection, LocalAgentId } from '../../../../../../shared/types/ai'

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

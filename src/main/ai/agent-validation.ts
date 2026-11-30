/**
 * 1.5.8 Wave 1：Agent 工具调用 IPC 载荷校验（主进程侧）
 *
 * 复用既有 `main/ai/validation.ts` 的校验风格（结构 → 枚举 → 长度 → 控制字符），
 * 但把 Agent 专属的「tool 角色消息 / 工具描述 / Agent 上下文 / 工具执行载荷」
 * 校验独立到本文件，避免改动 1.5.7 已稳定的 AI.CHAT 校验链路。
 *
 * 失败统一抛 `AiProviderError(AI_INVALID_PAYLOAD)`（IPC 层 catch 后转结构化失败，
 * 不向渲染层抛堆栈）；EXECUTE_TOOL 的业务入口另行转换为 `{ ok:false, error }` 形态。
 */
import { AI_CHAT_MESSAGE_MAX_CHARS } from '../../shared/constants/ai/ai'
import {
    AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS,
    AI_AGENT_CONTEXT_PATH_MAX_CHARS,
    AI_AGENT_CONTEXT_SELECTION_MAX_CHARS,
    AI_AGENT_MAX_TOOL_CALLS_PER_STEP,
    AI_AGENT_MESSAGES_MAX,
    AI_AGENT_MESSAGES_TOTAL_MAX_CHARS,
    AI_AGENT_TOOL_DEFINITIONS_MAX,
    AI_TOOL_CALL_ARGUMENTS_MAX_CHARS,
    AI_TOOL_DESCRIPTION_MAX_CHARS,
    getAiToolById,
    isMcpAgentToolId
} from '../../shared/constants/ai/ai-tools'
import type {
    AiAgentContext,
    AiChatMessage,
    AiChatWithToolsRequest,
    AiExecuteToolRequest,
    AiToolCall,
    AiToolDefinitionLite
} from '../../shared/types/ai'
import { hasControlChars, isPlainObject } from '../../shared/utils/validate'
import { AiProviderError } from './errors'
import { sanitizeAiModelId } from './validation'

/** 合法对话角色白名单（CHAT_WITH_TOOLS 允许 tool 角色回填） */
const AGENT_CHAT_ROLES: readonly string[] = ['system', 'user', 'assistant', 'tool']

/** 工具/消息 id 类字段长度上限（工具调用 id / 工具名） */
const TOOL_IDENTIFIER_MAX_CHARS = 128

/** 非法载荷统一抛出（消息可读、无敏感信息） */
function invalid(message: string): never {
    throw new AiProviderError('AI_INVALID_PAYLOAD', message)
}

/** 读取单行标识符字段（toolId / toolCallId / toolName / modelId） */
function readIdentifier(
    value: unknown,
    label: string,
    maxChars: number = TOOL_IDENTIFIER_MAX_CHARS
): string {
    if (typeof value !== 'string') {
        invalid(`${label}必须是字符串`)
    }
    const trimmed = value.trim()
    if (trimmed.length === 0) {
        invalid(`${label}不能为空`)
    }
    if (trimmed.length > maxChars) {
        invalid(`${label}长度不能超过 ${maxChars} 个字符`)
    }
    if (hasControlChars(trimmed)) {
        invalid(`${label}不能包含控制字符或换行`)
    }
    return trimmed
}

/** 读取多行文本（文档正文/选区允许换行；仅拒绝 NUL 控制符与超长） */
function readMultilineText(value: unknown, label: string, maxChars: number): string {
    if (typeof value !== 'string') {
        invalid(`${label}必须是字符串`)
    }
    if (value.includes('\u0000')) {
        invalid(`${label}不能包含 NUL 字符`)
    }
    if (value.length > maxChars) {
        invalid(`${label}长度不能超过 ${maxChars} 个字符`)
    }
    return value
}

/**
 * 校验 Agent 上下文（当前文档快照）。
 *
 * - 全部字段可选；出现时必须合法；
 * - `documentContent` / `selection` 允许换行（正文），只拒绝 NUL 与超长；
 * - 主进程只把它传给 `get_current_document`，**不写日志、不落盘**。
 */
function normalizeAiAgentContext(value: unknown): AiAgentContext | undefined {
    if (value === undefined || value === null) {
        return undefined
    }
    if (!isPlainObject(value)) {
        invalid('Agent 上下文（context）必须是对象')
    }
    const context: AiAgentContext = {}
    const rawPath = value.documentPath
    if (rawPath !== undefined && rawPath !== null) {
        context.documentPath = readMultilineText(
            rawPath,
            '上下文文档路径（documentPath）',
            AI_AGENT_CONTEXT_PATH_MAX_CHARS
        )
    }
    const rawContent = value.documentContent
    if (rawContent !== undefined && rawContent !== null) {
        context.documentContent = readMultilineText(
            rawContent,
            '上下文文档正文（documentContent）',
            AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS
        )
    }
    const rawSelection = value.selection
    if (rawSelection !== undefined && rawSelection !== null) {
        context.selection = readMultilineText(
            rawSelection,
            '上下文选中文本（selection）',
            AI_AGENT_CONTEXT_SELECTION_MAX_CHARS
        )
    }
    const rawMode = value.workspaceMode
    if (rawMode !== undefined && rawMode !== null) {
        if (rawMode !== 'traditional' && rawMode !== 'llm-wiki') {
            invalid('上下文工作区模式（workspaceMode）非法（仅支持 traditional / llm-wiki）')
        }
        context.workspaceMode = rawMode
    }
    return Object.keys(context).length > 0 ? context : undefined
}

/** 校验 assistant 消息携带的工具调用（多步回填时原样带回模型服务） */
function normalizeAssistantToolCalls(
    value: unknown,
    messageIndex: number
): AiToolCall[] | undefined {
    if (value === undefined || value === null) {
        return undefined
    }
    if (!Array.isArray(value)) {
        invalid(`第 ${messageIndex + 1} 条消息的 toolCalls 必须是数组`)
    }
    if (value.length > AI_AGENT_MAX_TOOL_CALLS_PER_STEP) {
        invalid(
            `第 ${messageIndex + 1} 条消息的 toolCalls 最多 ${AI_AGENT_MAX_TOOL_CALLS_PER_STEP} 个`
        )
    }
    const calls: AiToolCall[] = []
    value.forEach((item, index) => {
        if (!isPlainObject(item)) {
            invalid(`第 ${messageIndex + 1} 条消息的第 ${index + 1} 个工具调用必须是对象`)
        }
        const id = readIdentifier(item.id, '工具调用 id（toolCalls[].id）')
        const name = readIdentifier(item.name, '工具名（toolCalls[].name）')
        const rawArguments = item.arguments
        if (typeof rawArguments !== 'string') {
            invalid('工具调用参数（toolCalls[].arguments）必须是 JSON 字符串')
        }
        if (rawArguments.length > AI_TOOL_CALL_ARGUMENTS_MAX_CHARS) {
            invalid(`工具调用参数长度不能超过 ${AI_TOOL_CALL_ARGUMENTS_MAX_CHARS} 个字符`)
        }
        calls.push({ id, name, arguments: rawArguments })
    })
    return calls.length > 0 ? calls : undefined
}

/** 校验单条对话消息（CHAT_WITH_TOOLS 版本：允许 tool 角色与 toolCalls 字段） */
function normalizeAgentChatMessage(value: unknown, index: number): AiChatMessage {
    if (!isPlainObject(value)) {
        invalid(`第 ${index + 1} 条对话消息必须是对象`)
    }
    const role = value.role
    if (typeof role !== 'string' || !AGENT_CHAT_ROLES.includes(role)) {
        invalid(`第 ${index + 1} 条对话消息的 role 非法（仅支持 system/user/assistant/tool）`)
    }
    const content = value.content
    if (typeof content !== 'string') {
        invalid(`第 ${index + 1} 条对话消息的 content 必须是字符串`)
    }
    if (content.length > AI_CHAT_MESSAGE_MAX_CHARS) {
        invalid(`第 ${index + 1} 条对话消息内容超过 ${AI_CHAT_MESSAGE_MAX_CHARS} 个字符上限`)
    }
    const message: AiChatMessage = {
        role: role as AiChatMessage['role'],
        content
    }
    if (role === 'tool') {
        const rawCallId = value.toolCallId
        const rawToolName = value.toolName
        const hasCallId = rawCallId !== undefined && rawCallId !== null
        const hasToolName = rawToolName !== undefined && rawToolName !== null
        // 工具结果回填必须能对应到某个工具调用（OpenAI 用 tool_call_id，Ollama 用 tool_name）
        if (!hasCallId && !hasToolName) {
            invalid(`第 ${index + 1} 条 tool 消息必须提供 toolCallId 或 toolName`)
        }
        if (hasCallId) {
            message.toolCallId = readIdentifier(rawCallId, '工具调用 id（toolCallId）')
        }
        if (hasToolName) {
            message.toolName = readIdentifier(rawToolName, '工具名（toolName）')
        }
    }
    if (role === 'assistant') {
        const toolCalls = normalizeAssistantToolCalls(value.toolCalls, index)
        if (toolCalls !== undefined) {
            message.toolCalls = toolCalls
        }
    }
    return message
}

/** 校验工具描述数组（工具名必须在共享注册表内；Wave 3 起允许 MCP 动态工具 id） */
function normalizeToolDefinitions(value: unknown): AiToolDefinitionLite[] | undefined {
    if (value === undefined || value === null) {
        return undefined
    }
    if (!Array.isArray(value)) {
        invalid('工具描述（tools）必须是数组')
    }
    if (value.length === 0) {
        return undefined
    }
    if (value.length > AI_AGENT_TOOL_DEFINITIONS_MAX) {
        invalid(`工具描述最多 ${AI_AGENT_TOOL_DEFINITIONS_MAX} 个`)
    }
    const tools: AiToolDefinitionLite[] = []
    const seen = new Set<string>()
    value.forEach((item, index) => {
        if (!isPlainObject(item)) {
            invalid(`第 ${index + 1} 个工具描述必须是对象`)
        }
        const name = readIdentifier(item.name, '工具名（tools[].name）')
        // 1.5.8 Wave 3：静态注册表工具（含插件工具）或 MCP 动态工具 id（mcp:<server>:<tool>）；
        // MCP 工具的真实元数据由主进程按已连接服务器的 tools/list 缓存重建（不信任渲染层）。
        if (getAiToolById(name) === undefined && !isMcpAgentToolId(name)) {
            invalid(`第 ${index + 1} 个工具不在允许列表内：${name}`)
        }
        if (seen.has(name)) {
            invalid(`工具描述重复：${name}`)
        }
        seen.add(name)
        const rawDescription = item.description
        let description = ''
        if (rawDescription !== undefined && rawDescription !== null) {
            if (typeof rawDescription !== 'string') {
                invalid('工具描述（tools[].description）必须是字符串')
            }
            if (rawDescription.length > AI_TOOL_DESCRIPTION_MAX_CHARS) {
                invalid(`工具描述长度不能超过 ${AI_TOOL_DESCRIPTION_MAX_CHARS} 个字符`)
            }
            description = rawDescription
        }
        if (
            item.parameters !== undefined &&
            item.parameters !== null &&
            !isPlainObject(item.parameters)
        ) {
            invalid('工具参数 schema（tools[].parameters）必须是对象')
        }
        tools.push({
            name,
            description,
            // 主进程会按共享注册表重建 schema（不信任渲染层结构），这里只做占位校验
            parameters: {
                type: 'object',
                properties: {},
                required: []
            }
        })
    })
    return tools.length > 0 ? tools : undefined
}

/**
 * 校验 `AI.CHAT_WITH_TOOLS` 载荷。
 *
 * - `messages`：最多 {@link AI_AGENT_MESSAGES_MAX} 条、总字符 ≤
 *   {@link AI_AGENT_MESSAGES_TOTAL_MAX_CHARS}；支持 tool 角色与 assistant.toolCalls；
 * - `tools`：可选；出现时每个 name 必须在注册表内（Wave 2 起含只读/写/执行类工具）；
 * - `context`：可选 Agent 上下文（当前文档快照，长度受限）；
 * - `modelId`：可选合法模型 id（不存在由 Provider 层返回 AI_MODEL_NOT_FOUND）。
 */
export function normalizeAiChatWithToolsRequest(payload: unknown): AiChatWithToolsRequest {
    if (!isPlainObject(payload)) {
        invalid('AI.CHAT_WITH_TOOLS 载荷必须是对象')
    }
    const rawMessages = payload.messages
    if (!Array.isArray(rawMessages)) {
        invalid('AI.CHAT_WITH_TOOLS 的 messages 必须是数组')
    }
    if (rawMessages.length === 0) {
        invalid('AI.CHAT_WITH_TOOLS 的 messages 不能为空')
    }
    if (rawMessages.length > AI_AGENT_MESSAGES_MAX) {
        invalid(`AI.CHAT_WITH_TOOLS 的 messages 最多 ${AI_AGENT_MESSAGES_MAX} 条`)
    }
    const messages = rawMessages.map((item, index) => normalizeAgentChatMessage(item, index))
    const totalChars = messages.reduce(
        (sum, message) =>
            sum +
            message.content.length +
            (message.toolCalls ?? []).reduce((acc, call) => acc + call.arguments.length, 0),
        0
    )
    if (totalChars > AI_AGENT_MESSAGES_TOTAL_MAX_CHARS) {
        invalid(
            `AI.CHAT_WITH_TOOLS 消息内容总长度不能超过 ${AI_AGENT_MESSAGES_TOTAL_MAX_CHARS} 个字符`
        )
    }
    const tools = normalizeToolDefinitions(payload.tools)
    const context = normalizeAiAgentContext(payload.context)
    const modelIdRaw = payload.modelId
    const modelId =
        modelIdRaw === undefined || modelIdRaw === null ? undefined : sanitizeAiModelId(modelIdRaw)
    return {
        messages,
        ...(tools ? { tools } : {}),
        ...(context ? { context } : {}),
        ...(modelId ? { modelId } : {})
    }
}

/**
 * 校验 `AI.EXECUTE_TOOL` 载荷。
 *
 * 只校验结构/长度；工具白名单与入参 schema 由 `agent-tools.ts` 执行器按注册表复核
 * （未知工具返回 UNKNOWN_TOOL，写工具未审批返回 APPROVAL_REQUIRED，不在此处抛错，
 * 便于结构化返回）。`approved` 可选，仅接受布尔值（写工具必须为 true 才允许落盘）。
 */
export function normalizeAiExecuteToolRequest(payload: unknown): AiExecuteToolRequest {
    if (!isPlainObject(payload)) {
        invalid('AI.EXECUTE_TOOL 载荷必须是对象')
    }
    const toolId = readIdentifier(payload.toolId, '工具 id（toolId）')
    const rawInput = payload.input
    let input: Record<string, unknown>
    if (rawInput === undefined || rawInput === null) {
        input = {}
    } else if (isPlainObject(rawInput)) {
        input = rawInput
    } else {
        invalid('工具入参（input）必须是对象')
    }
    const context = normalizeAiAgentContext(payload.context)
    const rawApproved = payload.approved
    if (rawApproved !== undefined && rawApproved !== null && typeof rawApproved !== 'boolean') {
        invalid('审批标记（approved）必须是布尔值')
    }
    return {
        toolId,
        input,
        ...(context ? { context } : {}),
        ...(rawApproved === true ? { approved: true } : {})
    }
}

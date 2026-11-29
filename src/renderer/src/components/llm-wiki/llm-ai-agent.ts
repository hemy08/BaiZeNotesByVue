/**
 * 1.5.8 Wave 1/2：AI 助手 Agent Loop（渲染层，可注入依赖、可单测）
 *
 * ## 职责
 * 在渲染层本地编排「模型 ↔ 工具」多步循环（模型 API 保持无状态，循环不在主进程）：
 * 1. 调 `AI.CHAT_WITH_TOOLS` 带工具描述请求模型；
 * 2. 模型返回 `toolCalls` → 按工具注册表 `permission` 分发：
 *    - `auto`（只读）→ 直接 `AI.EXECUTE_TOOL`；
 *    - `approval`（写）→ 触发审批回调（面板打开 diff 审批框）→ 应用才携带
 *      `approved: true` 调 `AI.EXECUTE_TOOL`（或由渲染层编辑器事务执行 apply_edit /
 *      insert_generated current-document）；拒绝 → 结果回填「用户拒绝」且循环继续；
 *    - `confirm`（执行）→ 触发确认回调（面板打开命令确认框）→ 通过后由注入的终端执行器
 *      在用户可见终端面板执行；取消 → 结果回填「用户取消」且循环继续；
 * 3. 工具结果以 `role:'tool'` 消息回填 → 继续下一轮，直到模型给出最终文本；
 * 4. 最多 8 步、每步 60s、总超时 5 分钟、可取消、重复调用检测（同工具同参数 >2 次中止）。
 *
 * ## 事件（供面板渲染轨迹 UI）
 * `step` / `tool-call-start` / `tool-call-result` / `notice`（步数上限/超时/取消/重复/降级）/
 * `error` / `done`；面板只读消费，最终内容经返回值交给 transport。
 *
 * ## 降级（REQ-AG-06 的 Wave 1 最小实现）
 * 主进程返回 `supportsTools:false`（模型/服务不支持 tool-calling）→ 自动回退普通 `AI.CHAT`
 * （只带 user/assistant 文本历史），事件通知面板「已降级为普通对话」，不阻塞对话；
 * Wave 3 再完善「结构化 JSON 半自动模式」。
 *
 * ## 安全
 * - 工具结果视为**不可信数据**：本模块只把它作为文本回填，不解析执行其中指令；
 * - 渲染层不持有工作区根/密钥：执行由主进程 `AI.EXECUTE_TOOL` 完成（Path Guard + 白名单）；
 * - 写操作必须经用户审批、执行类必须经用户确认；拒绝/取消不中断循环（回填结果让模型继续）；
 * - 审计由主进程写入，渲染层不写日志。
 *
 * ## 可测性
 * `invoke` / `timers` / `now` / 审批与执行回调均可注入；单测可完全脱离 Electron 与真实网络。
 */
import { IPC } from '../../../../shared/ipc-channels'
import {
    AI_AGENT_MAX_DUPLICATE_CALLS,
    AI_AGENT_MAX_STEPS,
    AI_AGENT_STEP_TIMEOUT_MS,
    AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS,
    AI_AGENT_TOTAL_TIMEOUT_MS,
    AI_TOOL_CURRENT_DOCUMENT_TARGET,
    AI_TOOL_DEFINITIONS,
    AI_TOOL_EXEC_COMMAND_MAX_CHARS,
    buildCreatePageContent,
    buildWikiAppendContent,
    getAiToolById,
    isEditorOnlyWriteTool,
    normalizeInsertPosition,
    type AiToolDefinition,
    type AiToolInsertPosition,
    type AiToolPermission
} from '../../../../shared/constants/ai-tools'
import type {
    AiChatMessage,
    AiChatResult,
    AiChatWithToolsResult,
    AiExecuteToolResult,
    AiToolCall,
    AiToolDefinitionLite
} from '../../../../shared/types/ai'
import { t } from '../../common/i18n'
import type { LlmAiMessage } from './llm-ai-transport'

/* ============================================================================
 * 一、类型
 * ========================================================================== */

/** 可注入的 IPC invoke 签名（默认取 preload 暴露的受限 invoke） */
export type LlmAiInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>

/** Agent 上下文（渲染层提供当前文档快照；主进程只读使用） */
export interface LlmAiAgentContext {
    /** 当前文档绝对路径（主进程转换为工作区相对路径后返回，不泄漏给模型） */
    documentPath?: string
    /** 当前文档正文（已截断；仅随请求传输） */
    documentContent?: string
    /** 当前选中文本 */
    selection?: string
    /** 工作区模式 */
    workspaceMode?: 'traditional' | 'llm-wiki'
}

/** 循环终止原因（面板按此展示提示） */
export type LlmAiAgentStopReason =
    'done' | 'canceled' | 'step-limit' | 'timeout' | 'duplicate' | 'fallback' | 'error'

/** 循环终止提示码（notice 事件） */
export type LlmAiAgentNoticeCode = 'step-limit' | 'timeout' | 'canceled' | 'duplicate' | 'fallback'

/** 一步开始 */
export interface LlmAiAgentStepEvent {
    type: 'step'
    step: number
}

/** 工具调用开始 */
export interface LlmAiAgentToolCallStartEvent {
    type: 'tool-call-start'
    step: number
    toolCallId: string
    /** 工具 id（注册表 AiToolId） */
    toolId: string
    /** 工具显示名（i18n 已解析） */
    toolName: string
    /** 参数摘要（单行、截断，供轨迹卡片展示） */
    argumentSummary: string
    /** 原始参数文本（折叠详情用） */
    argumentsText: string
    /** 权限级别（auto/approval/confirm；供轨迹 UI 展示审批标记） */
    permission?: AiToolPermission
}

/** 工具调用结果 */
export interface LlmAiAgentToolCallResultEvent {
    type: 'tool-call-result'
    step: number
    toolCallId: string
    toolId: string
    toolName: string
    ok: boolean
    /** 结果摘要（单行、截断） */
    resultSummary: string
    /** 完整结果文本（折叠详情用；已由主进程截断到 8 KiB） */
    resultDetail: string
    /** 失败错误码（失败时） */
    code?: string
    /** 失败原因（失败时） */
    error?: string
    durationMs: number
    /** 权限级别（auto/approval/confirm） */
    permission?: AiToolPermission
    /** 是否被用户拒绝/取消（轨迹状态「已拒绝」） */
    rejected?: boolean
}

/** 循环提示（步数上限/超时/取消/重复调用/降级） */
export interface LlmAiAgentNoticeEvent {
    type: 'notice'
    code: LlmAiAgentNoticeCode
    /** 已解析的可读文案 */
    message: string
}

/** 循环错误（可读、已脱敏） */
export interface LlmAiAgentErrorEvent {
    type: 'error'
    message: string
}

/** 循环结束 */
export interface LlmAiAgentDoneEvent {
    type: 'done'
    stoppedReason: LlmAiAgentStopReason
    /** 已获得的最终文本（取消/超时时可能为空串） */
    content: string
    step: number
    toolsCalled: number
}

/* ============================================================================
 * 1.5.8 Wave 2：审批矩阵回调类型（写工具 diff 审批 / 执行类命令确认）
 * ========================================================================== */

/**
 * 写工具审批请求（渲染层 `AiToolApprovalDialog` 消费）。
 *
 * 由 Agent Loop 在模型调用写工具后构造：包含目标路径、现有内容、写入后内容或
 * apply_edit 的替换片段；面板据此计算 diff 并展示。**不发起写盘**。
 */
export interface LlmAiToolApprovalRequest {
    /** 工具 id（write_file/create_page/apply_edit/insert_generated） */
    toolId: string
    /** 工具显示名（i18n 已解析） */
    toolName: string
    /** 权限级别（恒为 approval；显式携带便于 UI 分支） */
    permission: 'approval'
    /** 目标路径（工作区相对路径；insert_generated current-document 时为 current-document） */
    targetPath?: string
    /** 目标是否不存在（新建；审批框显示「新建」徽标） */
    isNew?: boolean
    /**
     * 目标现有内容（write_file/create_page/insert_generated wiki 目标；新建时为空串）。
     * 读取失败/超长截断时可能不完整（面板 diff 会提示截断）。
     */
    oldContent?: string
    /** 写入后的完整内容（write_file/create_page/insert_generated wiki 目标） */
    newContent?: string
    /** apply_edit：要被替换的原文精确片段 */
    oldText?: string
    /** apply_edit：替换后的新文本 */
    newText?: string
    /** insert_generated：插入位置 */
    position?: AiToolInsertPosition
    /** 原始工具入参（渲染层编辑器执行时使用；已通过 schema 校验） */
    input: Record<string, unknown>
    /** 内容大小（字符数，用于审批框「大小提示」） */
    contentChars: number
}

/** 审批结果：应用 / 拒绝（拒绝不中断循环，结果回填模型） */
export type LlmAiToolApprovalDecision = 'approved' | 'rejected'

/** 执行类命令确认请求（渲染层 `AiToolApprovalDialog` exec 模式消费） */
export interface LlmAiExecConfirmRequest {
    toolId: string
    toolName: string
    /** 命令原文（等宽展示；仅单行，长度已由主进程 schema 限制） */
    command: string
}

/** 编辑器执行结果（apply_edit / insert_generated current-document） */
export interface LlmAiEditorExecutionResult {
    ok: boolean
    /** 成功结果 JSON 文本（回填模型） */
    result?: string
    /** 失败错误码（EDITOR_UNAVAILABLE / OLD_TEXT_NOT_FOUND / OLD_TEXT_AMBIGUOUS 等） */
    code?: string
    /** 失败可读原因 */
    error?: string
}

/** 终端执行结果（run_terminal_command；在用户可见终端面板执行） */
export interface LlmAiTerminalExecutionResult {
    ok: boolean
    /** 命令输出（已清洗 ANSI/截断 8 KiB） */
    output?: string
    /** 失败错误码（TERMINAL_UNAVAILABLE / WRITE_FAILED 等） */
    code?: string
    /** 失败可读原因 */
    error?: string
}

/* ============================================================================
 * 事件联合
 * ========================================================================== */

/** Agent Loop 事件联合（面板 onEvent 回调） */
export type LlmAiAgentEvent =
    | LlmAiAgentStepEvent
    | LlmAiAgentToolCallStartEvent
    | LlmAiAgentToolCallResultEvent
    | LlmAiAgentNoticeEvent
    | LlmAiAgentErrorEvent
    | LlmAiAgentDoneEvent

/** 计时器注入接口（单测用假计时器驱动超时分支） */
export interface LlmAiAgentTimers {
    setTimeout: (handler: () => void, ms: number) => unknown
    clearTimeout: (handle: unknown) => void
}

/** `runAgentLoop` 选项 */
export interface LlmAiAgentRunOptions {
    /** 对话历史（含本次刚追加的用户消息；按时间顺序） */
    messages: readonly LlmAiMessage[]
    /** 模型 id（缺省交给主进程 defaultModelId） */
    modelId?: string
    /** Agent 上下文（当前文档快照） */
    context?: LlmAiAgentContext
    /** 取消信号（面板「停止」按钮触发） */
    signal?: AbortSignal
    /** 事件回调（轨迹 UI） */
    onEvent?: (event: LlmAiAgentEvent) => void
    /** IPC invoke 注入（默认 preload 受限 invoke） */
    invoke?: LlmAiInvoke
    /** 工具定义覆写（单测；缺省按共享注册表生成） */
    tools?: AiToolDefinitionLite[]
    /** 最多步数（缺省 8；测试可调小） */
    maxSteps?: number
    /** 单步超时（缺省 60s） */
    stepTimeoutMs?: number
    /** 总超时（缺省 5 分钟） */
    totalTimeoutMs?: number
    /** 计时器注入（单测） */
    timers?: LlmAiAgentTimers
    /** 时间源注入（单测） */
    now?: () => number
    /**
     * 写工具审批回调（Wave 2）：由面板注入，打开 diff 审批框并等待用户决策。
     * 缺省时写工具以 `APPROVAL_UNAVAILABLE` 失败回填（模型可继续、不中断循环）。
     */
    requestToolApproval?: (request: LlmAiToolApprovalRequest) => Promise<LlmAiToolApprovalDecision>
    /**
     * 执行类命令确认回调（Wave 2）：由面板注入，打开命令确认框；返回 false = 用户取消。
     * 缺省时执行类工具以 `EXEC_CONFIRM_UNAVAILABLE` 失败回填。
     */
    requestExecConfirm?: (request: LlmAiExecConfirmRequest) => Promise<boolean>
    /**
     * 编辑器执行器（Wave 2）：apply_edit / insert_generated(current-document) 由渲染层
     * Monaco 编辑事务执行（可撤销），主进程不写盘。缺省时返回 EDITOR_UNAVAILABLE。
     */
    editorExecutor?: (call: {
        toolId: string
        input: Record<string, unknown>
    }) => Promise<LlmAiEditorExecutionResult>
    /**
     * 终端执行器（Wave 2）：用户确认后在**用户可见终端面板**执行命令并返回累积输出。
     * 缺省时返回 EXEC_UNSUPPORTED（主进程不执行命令）。
     */
    terminalExecutor?: (command: string) => Promise<LlmAiTerminalExecutionResult>
}

/** `runAgentLoop` 结果 */
export interface LlmAiAgentRunResult {
    /** 是否成功获得最终回答（fallback 获得回答也算成功） */
    ok: boolean
    /** 最终文本（取消/超时/错误时可能为空串） */
    content: string
    /** 终止原因 */
    stoppedReason: LlmAiAgentStopReason
    /** 已执行的模型步数 */
    steps: number
    /** 已执行的工具调用次数 */
    toolsCalled: number
    /** 终止错误可读原因（error/fallback 失败时） */
    error?: string
}

/** 工具轨迹条目状态：运行中 / 完成 / 失败 / 已停止 / 已拒绝（用户拒绝审批或取消命令） */
export type LlmAiToolTraceStatus = 'running' | 'done' | 'failed' | 'stopped' | 'rejected'

/**
 * 工具调用轨迹条目（面板轨迹 UI 的渲染数据；由 `LlmAiAgentEvent` 累积而来）。
 *
 * 字段只增不改：Wave 2 写工具审批/回滚状态可继续扩展。
 */
export interface LlmAiToolTraceEntry {
    /** 工具调用 id（模型原生 id） */
    id: string
    /** 步数（第几步模型调用产生的工具调用） */
    step: number
    /** 工具 id */
    toolId: string
    /** 工具显示名（i18n 已解析） */
    toolName: string
    /** 状态 */
    status: LlmAiToolTraceStatus
    /** 参数摘要（单行截断） */
    argumentSummary: string
    /** 原始参数文本（详情折叠） */
    argumentsText: string
    /** 结果摘要（单行截断；运行中为空） */
    resultSummary: string
    /** 结果详情（折叠；已由主进程截断 8 KiB） */
    resultDetail: string
    /** 失败原因（失败时） */
    error?: string
    /** 失败错误码（失败时） */
    code?: string
    /** 耗时（毫秒；完成后） */
    durationMs?: number
    /** 权限级别（auto/approval/confirm；Wave 2 轨迹徽标） */
    permission?: AiToolPermission
    /** 是否被用户拒绝/取消（Wave 2：轨迹状态「已拒绝」） */
    rejected?: boolean
}

/* ============================================================================
 * 二、默认依赖与工具描述
 * ========================================================================== */

/** 默认计时器（浏览器/Node 通用） */
function createDefaultTimers(): LlmAiAgentTimers {
    return {
        setTimeout: (handler, ms) => setTimeout(handler, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
    }
}

/** 默认时间源 */
function defaultNow(): number {
    return Date.now()
}

/** preload 桥（最小结构，避免渲染层 import electron 类型） */
interface ElectronBridgeLike {
    ipcRenderer?: {
        invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>
    }
}

/** 解析默认 invoke（preload 缺失/被裁剪时返回 null） */
export function resolveDefaultLlmAiInvoke(): LlmAiInvoke | null {
    if (typeof window === 'undefined') {
        return null
    }
    const bridge = (window as unknown as { electron?: ElectronBridgeLike }).electron
    const invoke = bridge?.ipcRenderer?.invoke
    return typeof invoke === 'function' ? invoke.bind(bridge?.ipcRenderer) : null
}

/**
 * 默认通道调用（生产路径，无注入时使用）。
 *
 * 这两个函数显式使用 `ipcRenderer.invoke(IPC.AI.XXX, ...)` 形态：除保证 preload 受限
 * invoke 的调用面可被静态门禁（preload-whitelist / ipc-payload-contract 测试）识别外，
 * 也让「工具通道只能经受限 ipcRenderer」的链路一目了然。单测通过 `options.invoke` 注入替身。
 */
async function invokeChatWithTools(payload: unknown): Promise<unknown> {
    const bridge = (window as unknown as { electron?: ElectronBridgeLike }).electron
    const ipcRenderer = bridge?.ipcRenderer
    if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') {
        throw new Error(t('editorUi.llmWikiPanel.aiUnavailable'))
    }
    return ipcRenderer.invoke(IPC.AI.CHAT_WITH_TOOLS, payload)
}

/** 默认工具执行调用（生产路径；`AI.EXECUTE_TOOL` 仅主窗口受限 invoke） */
async function invokeExecuteTool(payload: unknown): Promise<unknown> {
    const bridge = (window as unknown as { electron?: ElectronBridgeLike }).electron
    const ipcRenderer = bridge?.ipcRenderer
    if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') {
        throw new Error(t('editorUi.llmWikiPanel.aiUnavailable'))
    }
    return ipcRenderer.invoke(IPC.AI.EXECUTE_TOOL, payload)
}

/**
 * 按共享注册表生成模型工具描述（含当前语言 i18n 名称/描述）。
 *
 * 说明：主进程会按注册表重建 JSON Schema（不信任本结构），本函数负责把
 * `descriptionKey` / 属性描述 key 解析为模型可读文本，并按 `maxLength` 标注长度约束。
 *
 * @param definitions 工具定义集合（缺省 = 全部内置工具：只读 + 写 + 执行）
 */
export function buildToolDefinitions(
    definitions: readonly AiToolDefinition[] = AI_TOOL_DEFINITIONS
): AiToolDefinitionLite[] {
    return definitions.map((tool) => {
        const properties: Record<
            string,
            { type: string; description?: string; maxLength?: number }
        > = {}
        for (const [name, property] of Object.entries(tool.inputSchema.properties)) {
            properties[name] = {
                type: property.type,
                description: t(property.descriptionKey),
                ...(typeof property.maxLength === 'number' ? { maxLength: property.maxLength } : {})
            }
        }
        return {
            name: tool.id,
            description: t(tool.descriptionKey),
            parameters: {
                type: 'object',
                properties,
                required: [...tool.inputSchema.required]
            }
        }
    })
}

/**
 * Wave 1 兼容别名：仅返回只读工具描述（既有单测/调用方使用）。
 *
 * 生产 Agent Loop 使用 {@link buildToolDefinitions}（含写/执行类工具，审批矩阵在
 * 渲染层处理）。
 */
export function buildReadToolDefinitions(): AiToolDefinitionLite[] {
    return buildToolDefinitions(AI_TOOL_DEFINITIONS.filter((tool) => tool.category === 'read'))
}

/* ============================================================================
 * 三、参数处理（解析/摘要/重复检测键）
 * ========================================================================== */

/** 解析模型工具调用参数（JSON 字符串 → 对象；非法/非对象返回 null） */
export function parseToolCallArguments(argumentsText: string): Record<string, unknown> | null {
    const trimmed = typeof argumentsText === 'string' ? argumentsText.trim() : ''
    if (trimmed.length === 0) {
        return {}
    }
    try {
        const parsed: unknown = JSON.parse(trimmed)
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>
        }
        return null
    } catch {
        return null
    }
}

/** 稳定序列化（键排序；用于重复调用检测键） */
function stableStringify(value: unknown): string {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value) ?? 'null'
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => stableStringify(item)).join(',')}]`
    }
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`
}

/** 重复调用检测键：`<toolId>|<稳定参数 JSON>`（参数非法时回退原始文本） */
export function buildToolCallKey(toolId: string, argumentsText: string): string {
    const parsed = parseToolCallArguments(argumentsText)
    const canonical = parsed !== null ? stableStringify(parsed) : argumentsText.trim()
    return `${toolId}|${canonical}`
}

/** 生成单行摘要（压缩空白 + 截断；用于轨迹卡片） */
export function summarizeText(text: string, maxChars = 120): string {
    const normalized = (typeof text === 'string' ? text : '').replace(/\s+/g, ' ').trim()
    if (normalized.length <= maxChars) {
        return normalized
    }
    return `${normalized.slice(0, maxChars)}…`
}

/** 模型工具调用归一化（渲染层防御：过滤畸形项，arguments 恒为字符串） */
function normalizeModelToolCalls(raw: unknown): AiToolCall[] {
    if (!Array.isArray(raw)) {
        return []
    }
    const calls: AiToolCall[] = []
    raw.forEach((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            return
        }
        const record = item as Record<string, unknown>
        const name = typeof record.name === 'string' ? record.name.trim() : ''
        if (name.length === 0) {
            return
        }
        const id =
            typeof record.id === 'string' && record.id.trim().length > 0
                ? record.id.trim()
                : `tool-call-${index + 1}`
        const rawArguments = record.arguments
        const argumentsText =
            typeof rawArguments === 'string'
                ? rawArguments
                : rawArguments === undefined || rawArguments === null
                  ? '{}'
                  : stableStringify(rawArguments)
        calls.push({ id, name, arguments: argumentsText })
    })
    return calls
}

/* ============================================================================
 * 四、超时/取消守卫
 * ========================================================================== */

/** 循环内部控制流错误（超时/取消；不向面板暴露堆栈） */
class LlmAiAgentStopError extends Error {
    readonly reason: 'timeout' | 'canceled'

    constructor(reason: 'timeout' | 'canceled', message: string) {
        super(message)
        this.name = 'LlmAiAgentStopError'
        this.reason = reason
    }
}

/** 等待一个 invoke Promise，同时受「单步超时」与「取消信号」约束（finally 必清理计时器/监听） */
function waitForInvoke<T>(
    invokePromise: Promise<T>,
    timeoutMs: number,
    options: { signal?: AbortSignal; timers: LlmAiAgentTimers }
): Promise<T> {
    const { signal, timers } = options
    return new Promise<T>((resolve, reject) => {
        let settled = false
        const finish = (action: () => void): void => {
            if (settled) {
                return
            }
            settled = true
            timers.clearTimeout(handle)
            signal?.removeEventListener('abort', onAbort)
            action()
        }
        const onAbort = (): void => {
            finish(() => reject(new LlmAiAgentStopError('canceled', 'canceled')))
        }
        const handle = timers.setTimeout(
            () => {
                finish(() =>
                    reject(new LlmAiAgentStopError('timeout', `timeout after ${timeoutMs}ms`))
                )
            },
            Math.max(1, Math.floor(timeoutMs))
        )
        if (signal) {
            if (signal.aborted) {
                onAbort()
                return
            }
            signal.addEventListener('abort', onAbort)
        }
        invokePromise.then(
            (value) => finish(() => resolve(value)),
            (error) => finish(() => reject(error))
        )
    })
}

/**
 * 等待用户决策（审批/确认框），同时受「取消信号」约束（总超时**不**约束用户思考时间）。
 *
 * 与 {@link waitForInvoke} 的差异：不设超时计时器（用户可长时间停留），仅在取消时
 * 抛出 `LlmAiAgentStopError('canceled')` 让循环按取消结束。
 */
function waitForUserDecision<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        let settled = false
        const finish = (action: () => void): void => {
            if (settled) {
                return
            }
            settled = true
            signal?.removeEventListener('abort', onAbort)
            action()
        }
        const onAbort = (): void => {
            finish(() => reject(new LlmAiAgentStopError('canceled', 'canceled')))
        }
        if (signal) {
            if (signal.aborted) {
                onAbort()
                return
            }
            signal.addEventListener('abort', onAbort)
        }
        promise.then(
            (value) => finish(() => resolve(value)),
            (error) => finish(() => reject(error))
        )
    })
}

/* ============================================================================
 * 五、工具执行结果归一化（auto / approval / confirm 三分支共用）
 * ========================================================================== */

/** 归一化后的工具执行结果（循环据此回填轨迹 + 对话） */
interface NormalizedToolExecution {
    /** 是否成功 */
    ok: boolean
    /** 成功结果文本（JSON 字符串） */
    resultText: string
    /** 失败错误码 */
    code?: string
    /** 失败可读原因 */
    error?: string
    /** 用户拒绝/取消（轨迹状态「已拒绝」） */
    rejected?: boolean
}

/** 主进程 `AI.EXECUTE_TOOL` 结果 → 归一化结构 */
function normalizeToolExecution(response: unknown): NormalizedToolExecution {
    if (response && typeof response === 'object' && (response as { ok?: unknown }).ok === true) {
        const rawResult = (response as { result?: unknown }).result
        const resultText =
            typeof rawResult === 'string' ? rawResult : String((rawResult as unknown) ?? '')
        return { ok: true, resultText }
    }
    const errorText =
        response && typeof response === 'object'
            ? (response as { error?: unknown }).error
            : undefined
    const codeText =
        response && typeof response === 'object' ? (response as { code?: unknown }).code : undefined
    const readableError =
        typeof errorText === 'string' && errorText.length > 0
            ? errorText
            : t('editorUi.aiAgent.error.executeFailed', { error: 'unknown' })
    return {
        ok: false,
        resultText: '',
        ...(typeof codeText === 'string' ? { code: codeText } : {}),
        error: readableError
    }
}

/** 渲染层编辑器执行结果 → 归一化结构 */
function normalizeEditorExecution(
    result: LlmAiEditorExecutionResult | undefined
): NormalizedToolExecution {
    if (result !== undefined && result.ok === true) {
        return {
            ok: true,
            resultText:
                typeof result.result === 'string'
                    ? result.result
                    : JSON.stringify({ ok: true, target: 'editor' })
        }
    }
    return {
        ok: false,
        resultText: '',
        ...(typeof result?.code === 'string' ? { code: result.code } : {}),
        error:
            typeof result?.error === 'string' && result.error.length > 0
                ? result.error
                : t('editorUi.aiAgent.approval.editorUnavailable')
    }
}

/** 终端输出截断（8 KiB 上限 + 尾部提示；渲染层无 Node Buffer，按字符数收口） */
function truncateTerminalOutput(output: string): { text: string; truncated: boolean } {
    if (output.length <= AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS) {
        return { text: output, truncated: false }
    }
    return {
        text:
            output.slice(0, AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS) +
            `\n…（终端输出已截断：原始 ${output.length} 字符，仅保留前 ${AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS} 字符）`,
        truncated: true
    }
}

/** 渲染层终端执行结果 → 归一化结构（结果文本为 JSON，含 command/output/truncated） */
function normalizeTerminalExecution(
    command: string,
    result: LlmAiTerminalExecutionResult | undefined
): NormalizedToolExecution {
    if (result !== undefined && result.ok === true) {
        const rawOutput = typeof result.output === 'string' ? result.output : ''
        const truncated = truncateTerminalOutput(rawOutput)
        return {
            ok: true,
            resultText: JSON.stringify({
                ok: true,
                toolId: 'run_terminal_command',
                command,
                output: truncated.text,
                truncated: truncated.truncated
            })
        }
    }
    return {
        ok: false,
        resultText: '',
        ...(typeof result?.code === 'string' ? { code: result.code } : {}),
        error:
            typeof result?.error === 'string' && result.error.length > 0
                ? result.error
                : t('editorUi.aiAgent.approval.terminalUnavailable')
    }
}

/* ============================================================================
 * 六、Agent Loop 主流程
 * ========================================================================== */

/** 历史消息 → 主进程契约消息（只保留文本角色） */
function toAgentMessages(messages: readonly LlmAiMessage[]): AiChatMessage[] {
    return messages.map((message) => ({ role: message.role, content: message.content }))
}

/** 从回填后的对话中提取「普通对话」可用的消息（降级 fallback 用：只保留 user/assistant 文本） */
function toPlainChatMessages(conversation: readonly AiChatMessage[]): AiChatMessage[] {
    const messages: AiChatMessage[] = []
    for (const message of conversation) {
        if (message.role === 'user') {
            messages.push({ role: 'user', content: message.content })
            continue
        }
        if (message.role === 'assistant') {
            const content = message.content.trim()
            if (content.length > 0) {
                messages.push({ role: 'assistant', content })
            }
            continue
        }
        if (message.role === 'tool') {
            // 工具结果属于不可信数据：降级对话只保留用户/助手文本，不把工具内容当用户输入
            continue
        }
    }
    return messages
}

/** 判断「服务不支持 tools」失败结构 */
function isToolsUnsupported(response: unknown): boolean {
    if (!response || typeof response !== 'object') {
        return false
    }
    const record = response as { ok?: unknown; supportsTools?: unknown }
    return record.ok === false && record.supportsTools === false
}

/** 读取失败结构中的可读原因（缺省通用错误文案） */
function readFailureMessage(response: unknown): string {
    if (response && typeof response === 'object') {
        const record = response as { message?: unknown; error?: unknown }
        if (typeof record.message === 'string' && record.message.trim().length > 0) {
            return record.message.trim()
        }
        if (typeof record.error === 'string' && record.error.trim().length > 0) {
            return record.error.trim()
        }
    }
    return t('editorUi.aiAgent.error.requestFailed')
}

/** 从路径提取文件名（降级对话的上下文标题不暴露绝对路径） */
function basenameOfPath(filePath: string): string {
    const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '')
    const segments = normalized.split('/')
    return segments[segments.length - 1] ?? normalized
}

/**
 * 运行 AI 助手 Agent Loop（1.5.8 Wave 1）。
 *
 * @param options 对话历史/模型/上下文/取消信号/事件回调/可注入依赖
 * @returns 最终文本 + 终止原因（不抛异常；取消/超时/上限均以 stoppedReason 表达）
 */
export async function runAgentLoop(options: LlmAiAgentRunOptions): Promise<LlmAiAgentRunResult> {
    const timers = options.timers ?? createDefaultTimers()
    const now = options.now ?? defaultNow
    const injectedInvoke = options.invoke ?? null
    const invoke = injectedInvoke ?? resolveDefaultLlmAiInvoke()
    /** 工具通道调用（无注入时走显式 `ipcRenderer.invoke(IPC.AI.XXX)` 静态可识别形态） */
    const callChatWithTools = (payload: unknown): Promise<unknown> =>
        injectedInvoke
            ? injectedInvoke(IPC.AI.CHAT_WITH_TOOLS, payload)
            : invokeChatWithTools(payload)
    /** 工具执行通道调用 */
    const callExecuteTool = (payload: unknown): Promise<unknown> =>
        injectedInvoke ? injectedInvoke(IPC.AI.EXECUTE_TOOL, payload) : invokeExecuteTool(payload)
    const emit = (event: LlmAiAgentEvent): void => {
        options.onEvent?.(event)
    }
    const failResult = (error: string): LlmAiAgentRunResult => {
        emit({ type: 'error', message: error })
        emit({ type: 'done', stoppedReason: 'error', content: '', step: steps, toolsCalled })
        return { ok: false, content: '', stoppedReason: 'error', steps, toolsCalled, error }
    }
    const finish = (stoppedReason: LlmAiAgentStopReason, content: string): LlmAiAgentRunResult => {
        emit({ type: 'done', stoppedReason, content, step: steps, toolsCalled })
        return {
            ok: stoppedReason === 'done' || stoppedReason === 'fallback',
            content,
            stoppedReason,
            steps,
            toolsCalled
        }
    }
    const notice = (code: LlmAiAgentNoticeCode, message: string): void => {
        emit({ type: 'notice', code, message })
    }

    let steps = 0
    let toolsCalled = 0

    if (!invoke) {
        return failResult(t('editorUi.llmWikiPanel.aiUnavailable'))
    }
    const signal = options.signal
    if (signal?.aborted) {
        notice('canceled', t('editorUi.aiAgent.notice.canceled'))
        return finish('canceled', '')
    }

    const timersConfig = {
        maxSteps: Math.max(1, options.maxSteps ?? AI_AGENT_MAX_STEPS),
        stepTimeoutMs: Math.max(1, options.stepTimeoutMs ?? AI_AGENT_STEP_TIMEOUT_MS),
        totalTimeoutMs: Math.max(1, options.totalTimeoutMs ?? AI_AGENT_TOTAL_TIMEOUT_MS)
    }
    const tools = options.tools ?? buildToolDefinitions()
    const conversation: AiChatMessage[] = toAgentMessages(options.messages)
    // 总超时截止时间（可被「用户审批/确认等待时间」顺延：思考时间不计入任务预算）
    let deadline = now() + timersConfig.totalTimeoutMs
    /** 重复调用计数（工具 id + 稳定参数 → 次数） */
    const callCounts = new Map<string, number>()

    /**
     * 读取写工具目标现有内容（审批 diff 预览用；读失败/超限时按「新建」处理）。
     *
     * 说明：复用只读工具 `read_file`（工作区相对路径 + Path Guard + 8 KiB 截断），
     * 不新增 IPC；超过 8 KiB 的页面 diff 会带截断标记（审批仍基于完整新内容）。
     */
    const readExistingContent = async (
        relativePath: string
    ): Promise<{ content: string; isNew: boolean }> => {
        try {
            const response = (await waitForInvoke(
                callExecuteTool({
                    toolId: 'read_file',
                    input: { path: relativePath },
                    ...(options.context ? { context: options.context } : {})
                }),
                Math.min(timersConfig.stepTimeoutMs, Math.max(1, deadline - now())),
                { signal, timers }
            )) as AiExecuteToolResult
            if (
                response &&
                typeof response === 'object' &&
                response.ok === true &&
                typeof response.result === 'string'
            ) {
                try {
                    const parsed = JSON.parse(response.result) as {
                        ok?: unknown
                        content?: unknown
                    }
                    if (parsed?.ok === true && typeof parsed.content === 'string') {
                        return { content: parsed.content, isNew: false }
                    }
                } catch {
                    // 结果不是预期 JSON：按新建处理（审批仍会展示完整新内容）
                }
            }
            return { content: '', isNew: true }
        } catch (error) {
            // 取消/超时向上抛（由循环统一终止）；其余读取失败按新建处理
            if (error instanceof LlmAiAgentStopError) {
                throw error
            }
            return { content: '', isNew: true }
        }
    }

    /**
     * 构造写工具审批请求（含目标路径/现有内容/写入后内容/替换片段）。
     *
     * @param call 模型工具调用
     * @param definition 工具定义（permission=approval）
     * @param input 已解析入参
     */
    const buildApprovalRequest = async (
        call: AiToolCall,
        definition: AiToolDefinition,
        input: Record<string, unknown>
    ): Promise<LlmAiToolApprovalRequest> => {
        const base = {
            toolId: call.name,
            toolName: t(definition.nameKey),
            permission: 'approval' as const,
            input
        }
        if (call.name === 'apply_edit') {
            const targetPath = typeof input.path === 'string' ? input.path.trim() : ''
            const oldText = typeof input.oldText === 'string' ? input.oldText : ''
            const newText = typeof input.newText === 'string' ? input.newText : ''
            return {
                ...base,
                targetPath,
                oldText,
                newText,
                contentChars: newText.length
            }
        }
        const content = typeof input.content === 'string' ? input.content : ''
        if (call.name === 'insert_generated') {
            const target = typeof input.target === 'string' ? input.target.trim() : ''
            const position = normalizeInsertPosition(input.position)
            if (target === AI_TOOL_CURRENT_DOCUMENT_TARGET) {
                return {
                    ...base,
                    targetPath: target,
                    newContent: content,
                    position,
                    contentChars: content.length,
                    isNew: false
                }
            }
            const existing = await readExistingContent(target)
            return {
                ...base,
                targetPath: target,
                isNew: existing.isNew,
                oldContent: existing.content,
                newContent: buildWikiAppendContent(existing.content, content),
                position,
                contentChars: content.length
            }
        }
        // write_file / create_page
        const targetPath = typeof input.path === 'string' ? input.path.trim() : ''
        const finalContent =
            call.name === 'create_page' ? buildCreatePageContent(input.title, content) : content
        const existing = await readExistingContent(targetPath)
        return {
            ...base,
            targetPath,
            isNew: existing.isNew,
            oldContent: existing.content,
            newContent: finalContent,
            contentChars: finalContent.length
        }
    }

    /**
     * 单次工具调用派发（按注册表 permission 分支）。
     *
     * - auto：主进程 `AI.EXECUTE_TOOL` 直通；
     * - approval：审批回调 → 应用后主进程写盘（或渲染层编辑器事务）→ 拒绝回填；
     * - confirm：确认回调 → 用户可见终端执行 → 取消回填。
     *
     * 取消信号会以 `LlmAiAgentStopError` 向上抛，由循环统一结束（不吞取消）。
     */
    const executeToolCall = async (
        call: AiToolCall,
        definition: AiToolDefinition | undefined,
        input: Record<string, unknown>
    ): Promise<NormalizedToolExecution> => {
        const buildExecutePayload = (approved: boolean): Record<string, unknown> => ({
            toolId: call.name,
            input,
            ...(approved ? { approved: true } : {}),
            ...(options.context ? { context: options.context } : {})
        })
        const executeViaMain = async (approved: boolean): Promise<NormalizedToolExecution> => {
            const response = await waitForInvoke(
                callExecuteTool(buildExecutePayload(approved)),
                Math.min(timersConfig.stepTimeoutMs, Math.max(1, deadline - now())),
                { signal, timers }
            )
            return normalizeToolExecution(response)
        }
        // 未登记工具 / 只读工具：直通主进程（未知工具会得到结构化 UNKNOWN_TOOL）
        if (definition === undefined || definition.permission === 'auto') {
            return executeViaMain(false)
        }
        // ---------- 写工具（approval）----------
        if (definition.permission === 'approval') {
            const approvalRequest = await buildApprovalRequest(call, definition, input)
            const requestToolApproval = options.requestToolApproval
            if (requestToolApproval === undefined) {
                return {
                    ok: false,
                    resultText: '',
                    code: 'APPROVAL_UNAVAILABLE',
                    error: t('editorUi.aiAgent.approval.unavailable')
                }
            }
            const waitStartedAt = now()
            let decision: LlmAiToolApprovalDecision
            try {
                decision = await waitForUserDecision(requestToolApproval(approvalRequest), signal)
            } finally {
                // 用户思考时间不计入总超时预算（顺延截止时间）
                deadline += Math.max(0, now() - waitStartedAt)
            }
            if (decision !== 'approved') {
                return {
                    ok: false,
                    resultText: '',
                    code: 'USER_REJECTED',
                    error: t('editorUi.aiAgent.approval.rejectedResult'),
                    rejected: true
                }
            }
            // 编辑器内操作（apply_edit / insert_generated current-document）：渲染层事务执行
            if (isEditorOnlyWriteTool(call.name, input)) {
                const editorExecutor = options.editorExecutor
                if (editorExecutor === undefined) {
                    return {
                        ok: false,
                        resultText: '',
                        code: 'EDITOR_UNAVAILABLE',
                        error: t('editorUi.aiAgent.approval.editorUnavailable')
                    }
                }
                let editorResult: LlmAiEditorExecutionResult
                try {
                    editorResult = await waitForInvoke(
                        editorExecutor({ toolId: call.name, input }),
                        Math.min(timersConfig.stepTimeoutMs, Math.max(1, deadline - now())),
                        { signal, timers }
                    )
                } catch (error) {
                    if (error instanceof LlmAiAgentStopError) {
                        throw error
                    }
                    return {
                        ok: false,
                        resultText: '',
                        code: 'EDITOR_UNAVAILABLE',
                        error: t('editorUi.aiAgent.approval.editorUnavailable')
                    }
                }
                return normalizeEditorExecution(editorResult)
            }
            return executeViaMain(true)
        }
        // ---------- 执行类工具（confirm）----------
        const command = typeof input.command === 'string' ? input.command.trim() : ''
        if (command.length === 0 || command.length > AI_TOOL_EXEC_COMMAND_MAX_CHARS) {
            return {
                ok: false,
                resultText: '',
                code: 'INVALID_INPUT',
                error: t('editorUi.aiAgent.approval.invalidCommand', {
                    max: AI_TOOL_EXEC_COMMAND_MAX_CHARS
                })
            }
        }
        const requestExecConfirm = options.requestExecConfirm
        if (requestExecConfirm === undefined) {
            return {
                ok: false,
                resultText: '',
                code: 'EXEC_CONFIRM_UNAVAILABLE',
                error: t('editorUi.aiAgent.approval.execUnavailable')
            }
        }
        const waitStartedAt = now()
        let confirmed: boolean
        try {
            confirmed = await waitForUserDecision(
                requestExecConfirm({
                    toolId: call.name,
                    toolName: t(definition.nameKey),
                    command
                }),
                signal
            )
        } finally {
            deadline += Math.max(0, now() - waitStartedAt)
        }
        if (!confirmed) {
            return {
                ok: false,
                resultText: '',
                code: 'USER_CANCELED',
                error: t('editorUi.aiAgent.approval.execCanceled'),
                rejected: true
            }
        }
        const terminalExecutor = options.terminalExecutor
        if (terminalExecutor === undefined) {
            return {
                ok: false,
                resultText: '',
                code: 'EXEC_UNSUPPORTED',
                error: t('editorUi.aiAgent.approval.terminalUnavailable')
            }
        }
        let terminalResult: LlmAiTerminalExecutionResult
        try {
            terminalResult = await waitForInvoke(
                terminalExecutor(command),
                Math.min(timersConfig.stepTimeoutMs, Math.max(1, deadline - now())),
                { signal, timers }
            )
        } catch (error) {
            if (error instanceof LlmAiAgentStopError) {
                throw error
            }
            return {
                ok: false,
                resultText: '',
                code: 'TERMINAL_EXEC_FAILED',
                error: t('editorUi.aiAgent.approval.terminalUnavailable')
            }
        }
        return normalizeTerminalExecution(command, terminalResult)
    }

    const runPlainChatFallback = async (reason: string): Promise<LlmAiAgentRunResult> => {
        notice('fallback', reason)
        const remaining = deadline - now()
        if (remaining <= 0) {
            notice(
                'timeout',
                t('editorUi.aiAgent.notice.timeout', {
                    seconds: Math.round(timersConfig.totalTimeoutMs / 1000)
                })
            )
            return finish('timeout', '')
        }
        try {
            const response = (await waitForInvoke(
                invoke(IPC.AI.CHAT, {
                    messages: toPlainChatMessages(conversation),
                    ...(options.context?.documentPath
                        ? { context: { title: basenameOfPath(options.context.documentPath) } }
                        : {})
                }),
                Math.min(timersConfig.stepTimeoutMs, remaining),
                { signal, timers }
            )) as AiChatResult
            if (!response || typeof response !== 'object' || response.ok !== true) {
                return failResult(readFailureMessage(response))
            }
            const content = typeof response.content === 'string' ? response.content.trim() : ''
            if (content.length === 0) {
                return failResult(t('editorUi.aiAgent.error.noContent'))
            }
            return finish('fallback', content)
        } catch (error) {
            if (error instanceof LlmAiAgentStopError) {
                if (error.reason === 'canceled') {
                    notice('canceled', t('editorUi.aiAgent.notice.canceled'))
                    return finish('canceled', '')
                }
                notice(
                    'timeout',
                    t('editorUi.aiAgent.notice.timeout', {
                        seconds: Math.round(timersConfig.stepTimeoutMs / 1000)
                    })
                )
                return finish('timeout', '')
            }
            return failResult(
                error instanceof Error && error.message.length > 0
                    ? error.message
                    : t('editorUi.aiAgent.error.requestFailed')
            )
        }
    }

    while (true) {
        // 取消检查（步与步之间）
        if (signal?.aborted) {
            notice('canceled', t('editorUi.aiAgent.notice.canceled'))
            return finish('canceled', '')
        }
        // 总超时检查
        const remaining = deadline - now()
        if (remaining <= 0) {
            notice(
                'timeout',
                t('editorUi.aiAgent.notice.timeout', {
                    seconds: Math.round(timersConfig.totalTimeoutMs / 1000)
                })
            )
            return finish('timeout', '')
        }
        // 步数上限（本步开始前判断：已达上限即停止）
        if (steps >= timersConfig.maxSteps) {
            notice(
                'step-limit',
                t('editorUi.aiAgent.notice.stepLimit', { max: timersConfig.maxSteps })
            )
            return finish('step-limit', '')
        }
        steps += 1
        emit({ type: 'step', step: steps })

        let response: AiChatWithToolsResult
        try {
            response = (await waitForInvoke(
                callChatWithTools({
                    messages: conversation,
                    tools,
                    ...(typeof options.modelId === 'string' && options.modelId.length > 0
                        ? { modelId: options.modelId }
                        : {}),
                    ...(options.context ? { context: options.context } : {})
                }),
                Math.min(timersConfig.stepTimeoutMs, remaining),
                { signal, timers }
            )) as AiChatWithToolsResult
        } catch (error) {
            if (error instanceof LlmAiAgentStopError) {
                if (error.reason === 'canceled') {
                    notice('canceled', t('editorUi.aiAgent.notice.canceled'))
                    return finish('canceled', '')
                }
                notice(
                    'timeout',
                    t('editorUi.aiAgent.notice.timeout', {
                        seconds: Math.round(timersConfig.stepTimeoutMs / 1000)
                    })
                )
                return finish('timeout', '')
            }
            return failResult(
                error instanceof Error && error.message.length > 0
                    ? error.message
                    : t('editorUi.aiAgent.error.requestFailed')
            )
        }

        if (!response || typeof response !== 'object') {
            return failResult(t('editorUi.aiAgent.error.requestFailed'))
        }
        if (response.ok !== true) {
            // 服务/模型不支持 tool-calling → 降级普通对话（REQ-AG-06 Wave 1 最小实现）
            if (isToolsUnsupported(response)) {
                return await runPlainChatFallback(t('editorUi.aiAgent.notice.fallback'))
            }
            return failResult(readFailureMessage(response))
        }

        const content = typeof response.content === 'string' ? response.content.trim() : ''
        const toolCalls = normalizeModelToolCalls(response.toolCalls)
        if (toolCalls.length === 0) {
            if (content.length === 0) {
                return failResult(t('editorUi.aiAgent.error.noContent'))
            }
            return finish('done', content)
        }

        // 把 assistant 的工具调用消息原样加入对话（后续回填 tool 结果时服务需要）
        conversation.push({
            role: 'assistant',
            content: typeof response.content === 'string' ? response.content : '',
            toolCalls
        })

        for (const call of toolCalls) {
            if (signal?.aborted) {
                notice('canceled', t('editorUi.aiAgent.notice.canceled'))
                return finish('canceled', '')
            }
            const callKey = buildToolCallKey(call.name, call.arguments)
            const callCount = (callCounts.get(callKey) ?? 0) + 1
            callCounts.set(callKey, callCount)
            if (callCount > AI_AGENT_MAX_DUPLICATE_CALLS) {
                notice(
                    'duplicate',
                    t('editorUi.aiAgent.notice.duplicate', { max: AI_AGENT_MAX_DUPLICATE_CALLS })
                )
                return finish('duplicate', '')
            }

            const definition = getAiToolById(call.name)
            const toolNameLabel = definition !== undefined ? t(definition.nameKey) : call.name
            const permission = definition?.permission ?? 'auto'
            emit({
                type: 'tool-call-start',
                step: steps,
                toolCallId: call.id,
                toolId: call.name,
                toolName: toolNameLabel,
                argumentSummary: summarizeText(call.arguments),
                argumentsText: call.arguments,
                permission
            })
            const parsedArguments = parseToolCallArguments(call.arguments) ?? {}
            const startedAt = now()
            let execution: NormalizedToolExecution
            try {
                execution = await executeToolCall(call, definition, parsedArguments)
            } catch (error) {
                if (error instanceof LlmAiAgentStopError) {
                    if (error.reason === 'canceled') {
                        notice('canceled', t('editorUi.aiAgent.notice.canceled'))
                        return finish('canceled', '')
                    }
                    notice(
                        'timeout',
                        t('editorUi.aiAgent.notice.timeout', {
                            seconds: Math.round(timersConfig.stepTimeoutMs / 1000)
                        })
                    )
                    return finish('timeout', '')
                }
                return failResult(
                    error instanceof Error && error.message.length > 0
                        ? error.message
                        : t('editorUi.aiAgent.error.requestFailed')
                )
            }
            const durationMs = Math.max(0, now() - startedAt)
            toolsCalled += 1
            if (execution.ok) {
                emit({
                    type: 'tool-call-result',
                    step: steps,
                    toolCallId: call.id,
                    toolId: call.name,
                    toolName: toolNameLabel,
                    ok: true,
                    resultSummary: summarizeText(execution.resultText),
                    resultDetail: execution.resultText,
                    durationMs,
                    permission
                })
                conversation.push({
                    role: 'tool',
                    content: execution.resultText,
                    toolCallId: call.id,
                    toolName: call.name
                })
                continue
            }
            const readableError =
                typeof execution.error === 'string' && execution.error.length > 0
                    ? execution.error
                    : t('editorUi.aiAgent.error.executeFailed', { error: 'unknown' })
            emit({
                type: 'tool-call-result',
                step: steps,
                toolCallId: call.id,
                toolId: call.name,
                toolName: toolNameLabel,
                ok: false,
                resultSummary: summarizeText(readableError),
                resultDetail: readableError,
                ...(execution.code !== undefined ? { code: execution.code } : {}),
                error: readableError,
                durationMs,
                permission,
                ...(execution.rejected === true ? { rejected: true } : {})
            })
            // 工具失败/用户拒绝以「错误结果」回填模型，让模型有机会换参数/换工具/换方案
            // （不直接中止循环；用户拒绝的结果让模型知道不该重试同一操作）。
            conversation.push({
                role: 'tool',
                content: JSON.stringify({
                    ok: false,
                    ...(execution.code !== undefined ? { code: execution.code } : {}),
                    error: readableError
                }),
                toolCallId: call.id,
                toolName: call.name
            })
        }
    }
}

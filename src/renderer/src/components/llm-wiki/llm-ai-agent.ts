/**
 * 1.5.8 Wave 1：AI 助手 Agent Loop（渲染层，可注入依赖、可单测）
 *
 * ## 职责
 * 在渲染层本地编排「模型 ↔ 工具」多步循环（模型 API 保持无状态，循环不在主进程）：
 * 1. 调 `AI.CHAT_WITH_TOOLS` 带只读工具描述请求模型；
 * 2. 模型返回 `toolCalls` → 逐个调 `AI.EXECUTE_TOOL` 执行（Wave 1 只读工具直通）；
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
 * - 审计由主进程写入，渲染层不写日志。
 *
 * ## 可测性
 * `invoke` / `timers` / `now` 均可注入；单测可完全脱离 Electron 与真实网络。
 */
import { IPC } from '../../../../shared/ipc-channels'
import {
    AI_AGENT_MAX_DUPLICATE_CALLS,
    AI_AGENT_MAX_STEPS,
    AI_AGENT_STEP_TIMEOUT_MS,
    AI_AGENT_TOTAL_TIMEOUT_MS,
    AI_READ_TOOLS,
    getAiToolById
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

/** 工具轨迹条目状态：运行中 / 完成 / 失败 / 已停止 */
export type LlmAiToolTraceStatus = 'running' | 'done' | 'failed' | 'stopped'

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
 * 按共享注册表 `AI_READ_TOOLS` 生成模型工具描述（含当前语言 i18n 名称/描述）。
 *
 * 说明：主进程会按注册表重建 JSON Schema（不信任本结构），本函数负责把
 * `descriptionKey` / 属性描述 key 解析为模型可读文本，并按 `maxLength` 标注长度约束。
 */
export function buildReadToolDefinitions(): AiToolDefinitionLite[] {
    return AI_READ_TOOLS.map((tool) => {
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

/* ============================================================================
 * 五、Agent Loop 主流程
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
    const tools = options.tools ?? buildReadToolDefinitions()
    const conversation: AiChatMessage[] = toAgentMessages(options.messages)
    const deadline = now() + timersConfig.totalTimeoutMs
    /** 重复调用计数（工具 id + 稳定参数 → 次数） */
    const callCounts = new Map<string, number>()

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
            emit({
                type: 'tool-call-start',
                step: steps,
                toolCallId: call.id,
                toolId: call.name,
                toolName: toolNameLabel,
                argumentSummary: summarizeText(call.arguments),
                argumentsText: call.arguments
            })
            const parsedArguments = parseToolCallArguments(call.arguments)
            const startedAt = now()
            let execution: AiExecuteToolResult
            try {
                execution = (await waitForInvoke(
                    callExecuteTool({
                        toolId: call.name,
                        input: parsedArguments ?? {},
                        ...(options.context ? { context: options.context } : {})
                    }),
                    Math.min(timersConfig.stepTimeoutMs, Math.max(1, deadline - now())),
                    { signal, timers }
                )) as AiExecuteToolResult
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
            if (execution && typeof execution === 'object' && execution.ok === true) {
                const resultText =
                    typeof execution.result === 'string'
                        ? execution.result
                        : String(execution.result ?? '')
                emit({
                    type: 'tool-call-result',
                    step: steps,
                    toolCallId: call.id,
                    toolId: call.name,
                    toolName: toolNameLabel,
                    ok: true,
                    resultSummary: summarizeText(resultText),
                    resultDetail: resultText,
                    durationMs
                })
                conversation.push({
                    role: 'tool',
                    content: resultText,
                    toolCallId: call.id,
                    toolName: call.name
                })
                continue
            }
            const errorText =
                execution && typeof execution === 'object'
                    ? (execution as { error?: unknown }).error
                    : undefined
            const codeText =
                execution && typeof execution === 'object'
                    ? (execution as { code?: unknown }).code
                    : undefined
            const readableError =
                typeof errorText === 'string' && errorText.length > 0
                    ? errorText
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
                ...(typeof codeText === 'string' ? { code: codeText } : {}),
                error: readableError,
                durationMs
            })
            // 工具失败以「错误结果」回填模型，让模型有机会换参数/换工具重试（不直接中止）
            conversation.push({
                role: 'tool',
                content: JSON.stringify({
                    ok: false,
                    ...(typeof codeText === 'string' ? { code: codeText } : {}),
                    error: readableError
                }),
                toolCallId: call.id,
                toolName: call.name
            })
        }
    }
}

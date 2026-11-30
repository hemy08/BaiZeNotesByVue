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
import { IPC } from '../../../../../shared/ipc-channels'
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
    isMcpAgentToolId,
    normalizeInsertPosition,
    parseMcpAgentToolId,
    type AiToolDefinition,
    type AiToolInsertPosition,
    type AiToolPermission
} from '../../../../../shared/constants/ai/ai-tools'
import type {
    AiChatMessage,
    AiChatResult,
    AiChatWithToolsResult,
    AiExecuteToolResult,
    AiToolCall,
    AiToolDefinitionLite
} from '../../../../../shared/types/ai'
import { t } from '../../../common/i18n'
import type { LlmAiMessage } from './llm-ai-transport'
import {
    AI_AGENT_FALLBACK_MAX_ROUNDS,
    buildFallbackRejectionMessage,
    buildFallbackSystemPrompt,
    buildFallbackToolResultMessage,
    parseFallbackToolCall,
    stripFallbackToolCallBlocks
} from './ai-agent-fallback'
import {
    buildPluginFileToolApprovalPreview,
    type PluginFileToolExecutionResult
} from './ai-plugin-file-tools'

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
 * 1.5.8 Wave 3：MCP 工具审批 / P1 文件工具 / 建议模式确认
 * ========================================================================== */

/**
 * 外部工具确认种类：
 * - `mcp`：MCP 服务器工具调用审批（默认审批；trustReadonly 服务器为 auto 不弹）；
 * - `plugin-file`：插件 P1 文件工具审批（展示输入/输出路径；口令只显示掩码）；
 * - `suggestion`：降级模式「建议-确认」单次工具调用确认。
 */
export type LlmAiExternalToolConfirmKind = 'mcp' | 'plugin-file' | 'suggestion'

/**
 * 外部工具确认请求（面板用确认框展示；由 Agent Loop 构造、面板 resolve 布尔决策）。
 *
 * 全部字段为已本地化文本（Agent Loop 内 t() 解析），面板只负责渲染，避免 UI 层重复判断工具类型。
 */
export interface LlmAiExternalToolConfirmRequest {
    /** 确认种类（面板标题/风险提示文案按此分支） */
    kind: LlmAiExternalToolConfirmKind
    /** 工具 id（`mcp:<server>:<tool>` / `plugin-file.*` / 内置工具 id） */
    toolId: string
    /** 工具显示名（已本地化） */
    toolName: string
    /** 详情行（已本地化；如「服务器：xxx」「输入文件：a.md」） */
    detailLines: string[]
    /** 风险提示（已本地化） */
    warning: string
}

/** P1 文件工具执行结果（渲染层桥返回；成功结果文本回填模型） */
export type LlmAiFileToolExecutionResult = PluginFileToolExecutionResult

/**
 * Agent Loop 运行期钩子（Wave 3）：由 AI 面板在发送前注入（MCP 工具目录 / 审批回调 /
 * 文件执行器）。
 *
 * 为什么放在模块级而不是 transport 载荷：transport（`llm-ai-ipc-transport.ts`）属于
 * 1.5.7 稳定契约，Wave 3 不扩展其载荷字段；面板与 Agent Loop 同进程，用钩子注入可在
 * 不破坏既有 transport 注入/单测的前提下把 Wave 3 能力送达循环。
 */
export interface LlmAiAgentRuntimeHooks {
    /** MCP 动态工具描述（`MCP.CLIENT_LIST` 目录装配） */
    mcpTools?: AiToolDefinitionLite[]
    /** MCP 工具权限表（`mcp:<server>:<tool>` → auto/approval；缺省 approval） */
    mcpToolPermissions?: Record<string, AiToolPermission>
    /** 外部工具确认回调（MCP/文件工具/建议模式共用） */
    requestExternalToolConfirm?: (request: LlmAiExternalToolConfirmRequest) => Promise<boolean>
    /** P1 插件文件工具执行器（渲染层执行桥） */
    pluginFileExecutor?: (call: {
        toolId: string
        input: Record<string, unknown>
    }) => Promise<LlmAiFileToolExecutionResult>
}

/** 当前运行期钩子（空 = 无 MCP 工具/无外部审批；面板发送前注入） */
let llmAiAgentRuntimeHooks: LlmAiAgentRuntimeHooks = {}

/**
 * 注入 Agent Loop 运行期钩子（面板发送前调用；传 `{}` 清除）。
 *
 * 说明：钩子只在本进程生效，不持久化、不落盘；每次发送覆盖一次，避免陈旧工具目录。
 */
export function setLlmAiAgentRuntimeHooks(hooks: LlmAiAgentRuntimeHooks): void {
    llmAiAgentRuntimeHooks = { ...hooks }
}

/** 读取当前运行期钩子（单测/面板自检） */
export function getLlmAiAgentRuntimeHooks(): LlmAiAgentRuntimeHooks {
    return llmAiAgentRuntimeHooks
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
    /* ---------- 1.5.8 Wave 3：MCP 动态工具 / P1 文件工具 / 降级建议模式 ---------- */
    /**
     * MCP 动态工具描述（来自 `MCP.CLIENT_LIST` 的已连接服务器工具目录）。
     *
     * 与内置工具描述合并后发给模型；主进程会按自身缓存的 `tools/list` 重建 schema，
     * 本字段只影响模型可见列表与渲染层权限/展示。
     */
    mcpTools?: AiToolDefinitionLite[]
    /**
     * MCP 工具权限表（`mcp:<server>:<tool>` → auto/approval）。
     *
     * 缺省视为 approval（安全默认：未显式信任只读的服务器工具必须审批）。
     */
    mcpToolPermissions?: Record<string, AiToolPermission>
    /**
     * 外部工具确认回调（Wave 3）：MCP 工具审批 / P1 文件工具审批 / 降级建议确认共用。
     *
     * 返回 true = 用户同意执行；false = 拒绝/取消（结果回填模型，不中断循环）。
     * 缺省时对应工具以 `EXTERNAL_CONFIRM_UNAVAILABLE` 失败回填。
     */
    requestExternalToolConfirm?: (request: LlmAiExternalToolConfirmRequest) => Promise<boolean>
    /**
     * 插件 P1 文件工具执行器（Wave 3）：审批通过后由渲染层执行桥执行
     * （WebCrypto 加解密 / canvas 图片处理），文件 I/O 经主进程隐藏桥工具完成。
     */
    pluginFileExecutor?: (call: {
        toolId: string
        input: Record<string, unknown>
    }) => Promise<LlmAiFileToolExecutionResult>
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

/** 渲染层 P1 文件工具执行结果 → 归一化结构 */
function normalizePluginFileExecution(
    result: LlmAiFileToolExecutionResult | undefined
): NormalizedToolExecution {
    if (result !== undefined && result.ok === true) {
        return {
            ok: true,
            resultText:
                typeof result.result === 'string' && result.result.length > 0
                    ? result.result
                    : JSON.stringify({ ok: true, target: 'plugin-file' })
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

/**
 * 组装发给模型的工具描述（内置/插件工具 + 可选 MCP 动态工具）。
 *
 * @param options 调用选项（`tools` 覆写优先；`mcpTools` 追加）
 */
function buildRunToolDefinitions(options: LlmAiAgentRunOptions): AiToolDefinitionLite[] {
    if (options.tools !== undefined) {
        return options.tools
    }
    const base = buildToolDefinitions()
    // 1.5.8 Wave 3：MCP 动态工具（显式注入或面板钩子注入）
    const mcpTools = options.mcpTools ?? llmAiAgentRuntimeHooks.mcpTools ?? []
    return mcpTools.length > 0 ? [...base, ...mcpTools] : base
}

/** 读取工具权限（内置/插件工具按注册表；MCP 工具按权限表，缺省 approval 安全默认） */
function resolveToolPermission(toolId: string, options: LlmAiAgentRunOptions): AiToolPermission {
    const definition = getAiToolById(toolId)
    if (definition !== undefined) {
        return definition.permission
    }
    if (isMcpAgentToolId(toolId)) {
        const permissions = options.mcpToolPermissions ?? llmAiAgentRuntimeHooks.mcpToolPermissions
        return permissions?.[toolId] ?? 'approval'
    }
    return 'auto'
}

/** 读取工具显示名（内置/插件工具按 i18n；MCP 工具用 `mcp:<server>:<tool>` 原始 id） */
function resolveToolLabel(toolId: string): string {
    const definition = getAiToolById(toolId)
    return definition !== undefined ? t(definition.nameKey) : toolId
}

/**
 * 是否为插件 P1 文件工具（模型可见；由渲染层执行桥执行）。
 *
 * 说明：hidden 读写桥（`plugin-file.read/write`）不在模型工具列表中，不会进入本分支。
 */
function isRendererPluginFileTool(toolId: string): boolean {
    return toolId.startsWith('plugin-file.') && getAiToolById(toolId)?.hidden !== true
}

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
    const tools = buildRunToolDefinitions(options)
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
     * 请求用户确认外部工具（MCP 工具审批 / P1 文件工具审批 / 降级建议确认；Wave 3）。
     *
     * - 缺省回调：按「拒绝」处理（安全默认，不静默执行）；
     * - 用户思考时间不计入总超时预算（与写审批同口径顺延）。
     */
    const requestExternalConfirm = async (
        request: LlmAiExternalToolConfirmRequest
    ): Promise<boolean> => {
        const callback =
            options.requestExternalToolConfirm ?? llmAiAgentRuntimeHooks.requestExternalToolConfirm
        if (callback === undefined) {
            return false
        }
        const waitStartedAt = now()
        try {
            return await waitForUserDecision(callback(request), signal)
        } finally {
            deadline += Math.max(0, now() - waitStartedAt)
        }
    }

    /** 外部确认回调缺失时的统一失败结果（回填模型，不中断循环） */
    const externalConfirmUnavailable = (): NormalizedToolExecution => ({
        ok: false,
        resultText: '',
        code: 'EXTERNAL_CONFIRM_UNAVAILABLE',
        error: t('editorUi.aiAgent.externalConfirm.unavailable')
    })

    /** 是否配置了外部确认回调（缺省时 MCP/文件工具拒绝执行，安全默认） */
    const hasExternalConfirmCallback = (): boolean =>
        (options.requestExternalToolConfirm ??
            llmAiAgentRuntimeHooks.requestExternalToolConfirm) !== undefined

    /**
     * 单次工具调用派发（按注册表 permission 分支）。
     *
     * - auto：主进程 `AI.EXECUTE_TOOL` 直通；
     * - approval：审批回调 → 应用后主进程写盘（或渲染层编辑器事务）→ 拒绝回填；
     * - confirm：确认回调 → 用户可见终端执行 → 取消回填；
     * - Wave 3：MCP 动态工具（approval/auto）与 P1 文件工具（渲染层执行桥 + 审批）。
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
        // ---------- Wave 3：MCP 动态工具（默认需审批；trustReadonly 服务器直通） ----------
        if (isMcpAgentToolId(call.name)) {
            const permission = resolveToolPermission(call.name, options)
            if (permission === 'approval') {
                if (!hasExternalConfirmCallback()) {
                    return externalConfirmUnavailable()
                }
                const parsedId = parseMcpAgentToolId(call.name)
                const serverLabel = parsedId?.serverId ?? 'unknown'
                const confirmed = await requestExternalConfirm({
                    kind: 'mcp',
                    toolId: call.name,
                    toolName: resolveToolLabel(call.name),
                    detailLines: [
                        t('editorUi.aiAgent.externalConfirm.serverLabel', { server: serverLabel }),
                        t('editorUi.aiAgent.externalConfirm.paramsLabel', {
                            params: summarizeText(call.arguments, 200)
                        })
                    ],
                    warning: t('editorUi.aiAgent.externalConfirm.mcpWarning')
                })
                if (!confirmed) {
                    return {
                        ok: false,
                        resultText: '',
                        code: 'USER_REJECTED',
                        error: t('editorUi.aiAgent.approval.rejectedResult'),
                        rejected: true
                    }
                }
                return executeViaMain(true)
            }
            return executeViaMain(false)
        }
        // ---------- Wave 3：P1 插件文件工具（渲染层执行桥；审批展示输入/输出路径） ----------
        if (isRendererPluginFileTool(call.name)) {
            if (!hasExternalConfirmCallback()) {
                return externalConfirmUnavailable()
            }
            const toolName = definition !== undefined ? t(definition.nameKey) : call.name
            const preview = buildPluginFileToolApprovalPreview(input)
            const detailLines: string[] = [
                t('editorUi.aiAgent.externalConfirm.inputFileLabel', { path: preview.inputPath })
            ]
            // 1.5.8 Wave 4b：PDF 文本提取为只读工具（无输出路径），审批只展示输入文件
            const isPdfExtract = call.name === 'plugin-file.pdf-extract'
            if (!isPdfExtract) {
                detailLines.push(
                    t('editorUi.aiAgent.externalConfirm.outputFileLabel', {
                        path: preview.outputPath
                    })
                )
            }
            if (preview.hasPassphrase) {
                detailLines.push(t('editorUi.aiAgent.externalConfirm.passphraseMasked'))
            }
            if (preview.imageOptions !== undefined) {
                const optionText = Object.entries(preview.imageOptions)
                    .map(([key, value]) => `${key}=${value}`)
                    .join(', ')
                if (optionText.length > 0) {
                    detailLines.push(
                        t('editorUi.aiAgent.externalConfirm.imageOptionsLabel', {
                            options: optionText
                        })
                    )
                }
            }
            const confirmed = await requestExternalConfirm({
                kind: 'plugin-file',
                toolId: call.name,
                toolName,
                detailLines,
                warning: isPdfExtract
                    ? t('editorUi.aiAgent.externalConfirm.pdfWarning')
                    : t('editorUi.aiAgent.externalConfirm.fileWarning')
            })
            if (!confirmed) {
                return {
                    ok: false,
                    resultText: '',
                    code: 'USER_REJECTED',
                    error: t('editorUi.aiAgent.approval.rejectedResult'),
                    rejected: true
                }
            }
            const executor = options.pluginFileExecutor ?? llmAiAgentRuntimeHooks.pluginFileExecutor
            if (executor === undefined) {
                return {
                    ok: false,
                    resultText: '',
                    code: 'FILE_EXECUTOR_UNAVAILABLE',
                    error: t('editorUi.aiAgent.externalConfirm.fileExecutorUnavailable')
                }
            }
            let fileResult: LlmAiFileToolExecutionResult
            try {
                fileResult = await waitForInvoke(
                    executor({ toolId: call.name, input }),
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
                    code: 'FILE_EXECUTOR_FAILED',
                    error: t('editorUi.aiAgent.externalConfirm.fileExecutorUnavailable')
                }
            }
            return normalizePluginFileExecution(fileResult)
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

    /**
     * 工具调用降级模式（REQ-AG-06 Wave 3）：建议-确认单次模式。
     *
     * 当模型/服务不支持原生 tool-calling 时启用：
     * 1. 系统提示注入工具清单 + `{"tool":"...","input":{...}}` JSON 代码块约定；
     * 2. 解析模型输出中的工具调用（每轮最多 1 个）→ 用户确认 → 按权限矩阵执行 → 回填；
     * 3. 最多 {@link AI_AGENT_FALLBACK_MAX_ROUNDS} 轮；解析失败/无调用 = 普通回复；
     * 4. 全程 notice 提示「已使用建议模式」。
     *
     * @param reason 触发降级的可读原因（主进程失败结构文案）
     */
    const runSuggestionFallback = async (reason: string): Promise<LlmAiAgentRunResult> => {
        notice('fallback', `${reason} ${t('editorUi.aiAgent.notice.fallbackMode')}`)
        let rounds = 0
        while (rounds < AI_AGENT_FALLBACK_MAX_ROUNDS) {
            if (signal?.aborted) {
                notice('canceled', t('editorUi.aiAgent.notice.canceled'))
                return finish('canceled', '')
            }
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
            rounds += 1
            // 注入建议模式系统提示（仅首次对话消息，不影响对话历史本身）
            const systemPrompt = buildFallbackSystemPrompt(tools)
            const plainMessages = toPlainChatMessages(conversation)
            let response: AiChatResult
            try {
                response = (await waitForInvoke(
                    invoke(IPC.AI.CHAT, {
                        messages: [
                            { role: 'system' as const, content: systemPrompt },
                            ...plainMessages
                        ],
                        ...(typeof options.modelId === 'string' && options.modelId.length > 0
                            ? { modelId: options.modelId }
                            : {}),
                        ...(options.context?.documentPath
                            ? { context: { title: basenameOfPath(options.context.documentPath) } }
                            : {})
                    }),
                    Math.min(timersConfig.stepTimeoutMs, remaining),
                    { signal, timers }
                )) as AiChatResult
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
            if (!response || typeof response !== 'object' || response.ok !== true) {
                return failResult(readFailureMessage(response))
            }
            const content = typeof response.content === 'string' ? response.content.trim() : ''
            const suggestedCall = parseFallbackToolCall(content)
            if (suggestedCall === null) {
                // 解析失败/无工具建议 → 作为普通回复展示
                const visibleContent = stripFallbackToolCallBlocks(content)
                if (visibleContent.length === 0 && content.length === 0) {
                    return failResult(t('editorUi.aiAgent.error.noContent'))
                }
                return finish('fallback', visibleContent.length > 0 ? visibleContent : content)
            }
            // 保留模型原始输出（含 JSON 建议），让下一轮知道已建议过什么
            conversation.push({ role: 'assistant', content })
            const definition = getAiToolById(suggestedCall.tool)
            const mcpAllowed = isMcpAgentToolId(suggestedCall.tool)
            if (definition === undefined && !mcpAllowed) {
                conversation.push({
                    role: 'user',
                    content: t('editorUi.aiAgent.error.fallbackToolMissing', {
                        tool: suggestedCall.tool
                    })
                })
                continue
            }
            const toolName = resolveToolLabel(suggestedCall.tool)
            const permission = resolveToolPermission(suggestedCall.tool, options)
            const toolCall: AiToolCall = {
                id: `fallback-tool-call-${rounds}`,
                name: suggestedCall.tool,
                arguments: JSON.stringify(suggestedCall.input)
            }
            emit({
                type: 'tool-call-start',
                step: rounds,
                toolCallId: toolCall.id,
                toolId: toolCall.name,
                toolName,
                argumentSummary: summarizeText(toolCall.arguments),
                argumentsText: toolCall.arguments,
                permission
            })
            const confirmed = await requestExternalConfirm({
                kind: 'suggestion',
                toolId: toolCall.name,
                toolName,
                detailLines: [
                    t('editorUi.aiAgent.externalConfirm.paramsLabel', {
                        params: summarizeText(toolCall.arguments, 200)
                    })
                ],
                warning: t('editorUi.aiAgent.externalConfirm.suggestionWarning')
            })
            if (!confirmed) {
                emit({
                    type: 'tool-call-result',
                    step: rounds,
                    toolCallId: toolCall.id,
                    toolId: toolCall.name,
                    toolName,
                    ok: false,
                    resultSummary: t('editorUi.aiAgent.approval.rejectedResult'),
                    resultDetail: t('editorUi.aiAgent.approval.rejectedResult'),
                    durationMs: 0,
                    permission,
                    rejected: true
                })
                conversation.push({
                    role: 'user',
                    content: buildFallbackRejectionMessage(toolName)
                })
                continue
            }
            const startedAt = now()
            let execution: NormalizedToolExecution
            try {
                execution = await executeToolCall(toolCall, definition, suggestedCall.input)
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
            emit({
                type: 'tool-call-result',
                step: rounds,
                toolCallId: toolCall.id,
                toolId: toolCall.name,
                toolName,
                ok: execution.ok,
                resultSummary: summarizeText(
                    execution.ok ? execution.resultText : (execution.error ?? '')
                ),
                resultDetail: execution.ok ? execution.resultText : (execution.error ?? ''),
                ...(execution.code !== undefined ? { code: execution.code } : {}),
                ...(execution.ok ? {} : { error: execution.error }),
                durationMs,
                permission,
                ...(execution.rejected === true ? { rejected: true } : {})
            })
            conversation.push({
                role: 'user',
                content: buildFallbackToolResultMessage(
                    toolName,
                    execution.ok,
                    execution.ok ? execution.resultText : (execution.error ?? '')
                )
            })
        }
        notice(
            'step-limit',
            t('editorUi.aiAgent.notice.fallbackRoundsLimit', {
                max: AI_AGENT_FALLBACK_MAX_ROUNDS
            })
        )
        return finish('step-limit', '')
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
            // 服务/模型不支持 tool-calling → 降级「建议-确认」模式（REQ-AG-06 Wave 3）
            if (isToolsUnsupported(response)) {
                return await runSuggestionFallback(t('editorUi.aiAgent.notice.fallback'))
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
            const toolNameLabel = resolveToolLabel(call.name)
            const permission = resolveToolPermission(call.name, options)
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

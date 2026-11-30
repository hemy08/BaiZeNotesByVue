/**
 * 1.5.8 Wave 4a：AI 编辑动作执行链路（composable / 可注入依赖）
 *
 * ## 链路（REQ-AI-EDIT-01/02/03）
 * ```
 * runAction(actionId)
 *  ① 读取当前选区 / 全文（编辑器实时内容优先，未保存内容可用）；
 *  ② raw/ 只读守卫（llm-wiki 模式；菜单已禁用，命令面板/快捷键入口在此兜底）；
 *  ③ 输入范围解析（选区必填 / 全文；超长截断并提示）；
 *  ④ 模型配置检查（无模型 → 提示前往「设置 → AI 助手」）；
 *  ⑤ 调用 `AI.CHAT`（system 提示 + user 提示；无 tools）+ 超时 / 取消；
 *  ⑥ 通用校验器校验并归一化输出 → 失败给出「重试 / 取消」；
 *  ⑦ 生成 diff 预览（`ai-edit-apply.ts`）→ 等待用户「应用 / 重试 / 取消」；
 *  ⑧ 应用 → Monaco 编辑事务（可 Ctrl+Z 撤销）→ 成功提示；取消 → 不修改文档。
 * ```
 *
 * ## 设计要点
 * - **不动主进程契约**：复用既有 `AI.CHAT`（不新增 IPC、不新增 tools 参数）；
 * - **依赖可注入**：模型调用 / 配置读取 / 编辑器 / 对话框决策全部经 `AiEditDeps` 注入，
 *   单测可完整覆盖成功、校验失败重试、超时、取消、无模型、raw 禁用、选区/全文范围；
 * - **全局单例状态**：`aiEditState.running` 防止重复触发（右键菜单/命令面板同时触发只跑一个）；
 * - **取消语义**：生成中取消 → AbortController 中断（迟到响应丢弃）；决策阶段取消 →
 *   Promise resolve cancel，不修改文档。
 */
import { reactive } from 'vue'
import type { AiChatMessage, AiChatRequest } from '../../../../../shared/types/ai'
import { IPC } from '../../../../../shared/ipc-channels'
import {
    AI_EDIT_MAX_ATTEMPTS,
    AI_EDIT_OUTPUT_MAX_CHARS,
    AI_EDIT_REQUEST_TIMEOUT_MS,
    AI_EDIT_SYSTEM_PROMPT,
    buildAiEditUserPrompt,
    getAiEditActionById,
    resolveAiEditInput,
    type AiEditActionDefinition
} from '../../../../../shared/constants/ai/ai-edit-actions'
import { validateAiEditOutput } from '../../../../../shared/utils/ai-edit-validator'
import { t } from '../../../common/i18n'
import { logger } from '../../../common/logger'
import { showToast } from '../../../common/toast'
import { getActiveEditor } from '../../../common/active-editor'
import { readActiveMarkdownContent } from '../../../composables/useDocumentHistory'
import { readLlmAiModelCatalog, type LlmAiConfigReadResult } from '../ai/llm-ai-config'
import { llmWikiEditorContext } from '../wiki/llm-wiki-context'
import {
    applyAiEditPlan,
    buildAiEditPreview,
    type AiEditApplyPlan,
    type AiEditApplyResult,
    type AiEditEditorLike,
    type AiEditEditorModelLike,
    type AiEditPreview
} from './ai-edit-apply'
import { isAiEditRawReadonly } from './ai-edit-raw-guard'
import * as dialogState from './ai-edit-dialog-state'

/* ============================================================================
 * 一、错误类型（区分超时 / 取消 / 请求失败）
 * ========================================================================== */

/** 用户取消（AbortController 中断） */
export class AiEditCanceledError extends Error {
    constructor() {
        super('AI edit canceled')
        this.name = 'AiEditCanceledError'
    }
}

/** 单次模型请求超时 */
export class AiEditTimeoutError extends Error {
    constructor() {
        super('AI edit request timeout')
        this.name = 'AiEditTimeoutError'
    }
}

/** 模型请求失败（`AI.CHAT` 结构化失败 / IPC 异常） */
export class AiEditRequestError extends Error {
    /** 主进程返回的错误码（可空） */
    readonly code: string

    constructor(message: string, code = 'AI_CHAT_FAILED') {
        super(message)
        this.name = 'AiEditRequestError'
        this.code = code
    }
}

/* ============================================================================
 * 二、状态与状态码
 * ========================================================================== */

/** 执行结果码（UI/测试断言共用） */
export type AiEditRunCode =
    | 'OK'
    | 'CANCELED'
    | 'BUSY'
    | 'UNKNOWN_ACTION'
    | 'RAW_READONLY'
    | 'NOT_CONFIGURED'
    | 'NO_SELECTION'
    | 'INPUT_EMPTY'
    | 'TIMEOUT'
    | 'REQUEST_FAILED'
    | 'VALIDATION_FAILED'
    | 'APPLY_FAILED'
    | 'HOST_UNAVAILABLE'

/** 执行结果 */
export interface AiEditRunResult {
    ok: boolean
    code: AiEditRunCode
    /** 动作 id（未知动作时为空串） */
    actionId: string
    /** 可读提示 i18n key（`editorUi.aiEdit.*`；可空） */
    messageKey?: string
}

/** 全局执行状态（防重复触发；菜单/命令面板只读消费） */
export const aiEditState = reactive<{
    /** 是否有动作进行中（含等待用户确认） */
    running: boolean
    /** 当前动作 id（空 = 无） */
    actionId: string
}>({
    running: false,
    actionId: ''
})

/** 状态提示 i18n key（中英词典同键） */
export const AI_EDIT_STATUS_KEYS = {
    busy: 'editorUi.aiEdit.status.busy',
    rawReadonly: 'editorUi.aiEdit.status.rawReadonly',
    noModel: 'editorUi.aiEdit.status.noModel',
    openAiSettings: 'editorUi.aiEdit.status.openAiSettings',
    noSelection: 'editorUi.aiEdit.status.noSelection',
    inputEmpty: 'editorUi.aiEdit.status.inputEmpty',
    editorUnavailable: 'editorUi.aiEdit.status.editorUnavailable',
    timeout: 'editorUi.aiEdit.status.timeout',
    canceled: 'editorUi.aiEdit.status.canceled',
    requestFailed: 'editorUi.aiEdit.status.requestFailed',
    unknownAction: 'editorUi.aiEdit.status.unknownAction',
    retryLimit: 'editorUi.aiEdit.status.retryLimit',
    invalidInput: 'editorUi.aiEdit.status.invalidInput',
    oldTextNotFound: 'editorUi.aiEdit.status.oldTextNotFound',
    oldTextAmbiguous: 'editorUi.aiEdit.status.oldTextAmbiguous'
} as const

/* ============================================================================
 * 三、依赖注入契约
 * ========================================================================== */

/** 动作上下文输入（测试/调用方可直接给定快照，缺省从编辑器实时读取） */
export interface AiEditSessionInput {
    /** 选中文本（undefined = 读取编辑器选区） */
    selection?: string
    /** 整篇文档内容（undefined = 读取编辑器实时内容） */
    documentContent?: string
    /** 当前文档绝对路径（undefined = 读取编辑器上下文） */
    documentPath?: string
}

/** 单次模型请求 */
export interface AiEditCompletionRequest {
    action: AiEditActionDefinition
    /** 待处理内容（已按动作输入上限截断） */
    input: string
    /** 使用的模型 id（null = 主进程 defaultModelId） */
    modelId: string | null
    /** 取消信号（用户取消 / 组件卸载） */
    signal: AbortSignal
    /** 超时毫秒 */
    timeoutMs: number
}

/** 用户决策请求（对话框按阶段展示；执行链路等待 decision） */
export interface AiEditDecisionRequest {
    /** 阶段：diff 预览 / 校验失败 / 可重试错误 */
    phase: 'diff' | 'invalid' | 'error'
    /** 是否允许重试（尝试次数未达上限 / 错误可重试） */
    canRetry: boolean
    /** 对话框状态补丁（含错误 key / diff / 尝试次数等） */
    patch: dialogState.AiEditDialogPatch
}

/** 执行链路依赖（生产默认见 {@link createDefaultAiEditDeps}；单测整体注入） */
export interface AiEditDeps {
    /** 读取当前文档内容与路径 */
    resolveDocument: () => Promise<{ content: string; path: string }>
    /** 读取当前选区文本（空 = 无选区） */
    readSelection: () => string
    /** 当前活动编辑器（未挂载为 null） */
    getEditor: () => AiEditEditorLike | null
    /** 读取 AI 模型目录（配置快照） */
    readModelCatalog: () => Promise<LlmAiConfigReadResult>
    /** raw/ 只读判定（缺省使用 `ai-edit-raw-guard.ts`；测试/调用方可注入工作区根快照） */
    isRawReadonly: (documentPath: string) => boolean
    /** 调用模型（超时/取消应抛对应错误类型） */
    complete: (request: AiEditCompletionRequest) => Promise<string>
    /** 应用编辑事务（Monaco 可撤销） */
    applyEdit: (plan: AiEditApplyPlan, editor: AiEditEditorLike | null) => AiEditApplyResult
    /** 等待用户决策（对话框按钮） */
    requestDecision: (request: AiEditDecisionRequest) => Promise<dialogState.AiEditDialogDecision>
    /** 推进对话框状态 */
    updateDialog: (patch: dialogState.AiEditDialogPatch) => void
    /** 打开对话框 */
    openDialog: () => void
    /** 关闭对话框 */
    closeDialog: () => void
    /** 成功提示（轻量 Toast） */
    showSuccessToast: (message: string) => void
    /** 最大生成尝试次数（缺省 {@link AI_EDIT_MAX_ATTEMPTS}） */
    maxAttempts?: number
    /** 单次请求超时（缺省 {@link AI_EDIT_REQUEST_TIMEOUT_MS}） */
    timeoutMs?: number
}

/* ============================================================================
 * 四、AI.CHAT 调用（默认实现，可注入 invoke 单测）
 * ========================================================================== */

/** 可注入的 IPC invoke 签名 */
export type AiEditInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>

interface ElectronBridgeLike {
    ipcRenderer?: {
        invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>
    }
}

/** 解析 preload 暴露的受限 invoke（缺失返回 null，由调用方给出可读错误） */
function resolveDefaultInvoke(): AiEditInvoke | null {
    if (typeof window === 'undefined') {
        return null
    }
    const bridge = (window as unknown as { electron?: ElectronBridgeLike }).electron
    const invoke = bridge?.ipcRenderer?.invoke
    return typeof invoke === 'function' ? invoke.bind(bridge?.ipcRenderer) : null
}

/**
 * 构造 `AI.CHAT` 请求：system 提示（中文输出约束）+ user 提示（动作模板 + 输出约束）。
 *
 * @param action 动作定义
 * @param input 待处理内容
 * @param modelId 指定模型 id（null = 主进程 defaultModelId）
 */
export function buildAiEditChatRequest(
    action: AiEditActionDefinition,
    input: string,
    modelId: string | null
): AiChatRequest {
    const messages: AiChatMessage[] = [
        { role: 'system', content: AI_EDIT_SYSTEM_PROMPT },
        { role: 'user', content: buildAiEditUserPrompt(action, input) }
    ]
    return {
        messages,
        ...(modelId ? { modelId } : {})
    }
}

/** 解析 `AI.CHAT` 返回值：成功返回文本；失败抛 {@link AiEditRequestError} */
function parseAiChatResult(result: unknown): string {
    if (result && typeof result === 'object') {
        const record = result as {
            ok?: unknown
            content?: unknown
            code?: unknown
            message?: unknown
        }
        if (record.ok === true && typeof record.content === 'string' && record.content.trim()) {
            return record.content
        }
        const code = typeof record.code === 'string' ? record.code : 'AI_CHAT_FAILED'
        const message =
            typeof record.message === 'string' && record.message.trim().length > 0
                ? record.message
                : t(AI_EDIT_STATUS_KEYS.requestFailed, { error: code })
        throw new AiEditRequestError(message, code)
    }
    throw new AiEditRequestError(t(AI_EDIT_STATUS_KEYS.requestFailed, { error: 'AI_CHAT_EMPTY' }))
}

/**
 * 调用 `AI.CHAT` 完成一次动作生成（默认 `deps.complete` 实现）。
 *
 * 超时 / 取消语义：超时与外部 signal 取消都通过 Promise.race 提前结束；迟到的 IPC 响应
 * 被丢弃（不影响状态），计时器与 signal 监听在 finally 中释放。
 *
 * @param request 请求参数
 * @param invokeOverride 测试注入的 invoke（缺省取 preload 受限 invoke）
 */
export async function requestAiEditCompletion(
    request: AiEditCompletionRequest,
    invokeOverride?: AiEditInvoke
): Promise<string> {
    const invoke = invokeOverride ?? resolveDefaultInvoke()
    if (!invoke) {
        throw new AiEditRequestError(
            t(AI_EDIT_STATUS_KEYS.requestFailed, { error: 'AI_IPC_UNAVAILABLE' })
        )
    }
    const chatRequest = buildAiEditChatRequest(request.action, request.input, request.modelId)
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    let abortListener: (() => void) | null = null
    try {
        const invokePromise = invoke(IPC.AI.CHAT, chatRequest)
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
            timeoutId = setTimeout(() => reject(new AiEditTimeoutError()), request.timeoutMs)
        })
        const cancelPromise = new Promise<never>((_resolve, reject) => {
            if (request.signal.aborted) {
                reject(new AiEditCanceledError())
                return
            }
            abortListener = () => reject(new AiEditCanceledError())
            request.signal.addEventListener('abort', abortListener, { once: true })
        })
        const result = await Promise.race([invokePromise, timeoutPromise, cancelPromise])
        return parseAiChatResult(result)
    } catch (error) {
        if (error instanceof AiEditTimeoutError || error instanceof AiEditCanceledError) {
            throw error
        }
        if (error instanceof AiEditRequestError) {
            throw error
        }
        const message = error instanceof Error ? error.message : String(error)
        throw new AiEditRequestError(
            message || t(AI_EDIT_STATUS_KEYS.requestFailed, { error: 'AI_CHAT_ERROR' })
        )
    } finally {
        if (timeoutId !== null) {
            clearTimeout(timeoutId)
        }
        if (abortListener !== null) {
            request.signal.removeEventListener('abort', abortListener)
        }
    }
}

/* ============================================================================
 * 五、默认依赖（编辑器 / 配置 / 对话框 / Toast）
 * ========================================================================== */

/** 判断编辑器选区是否为空（折叠选区） */
function isCollapsedSelection(selection: {
    startLineNumber: number
    startColumn: number
    endLineNumber: number
    endColumn: number
}): boolean {
    return (
        selection.startLineNumber === selection.endLineNumber &&
        selection.startColumn === selection.endColumn
    )
}

/** 读取编辑器实时选区文本（模型/编辑器不支持时返回空串） */
function readEditorSelection(): string {
    try {
        const editor = getActiveEditor() as unknown as AiEditEditorLike | null
        const model = (editor?.getModel() ?? null) as AiEditEditorModelLike | null
        const selection = editor?.getSelection?.() ?? null
        if (!editor || !model || !selection || isCollapsedSelection(selection)) {
            return ''
        }
        if (typeof model.getValueInRange !== 'function') {
            return ''
        }
        return model.getValueInRange(selection)
    } catch (error) {
        logger.warn('[AI 编辑] 读取编辑器选区失败，按无选区处理：', error)
        return ''
    }
}

/** 读取当前活动编辑器（统一转换为本模块最小接口） */
function readActiveAiEditEditor(): AiEditEditorLike | null {
    try {
        return (getActiveEditor() as unknown as AiEditEditorLike | null) ?? null
    } catch {
        return null
    }
}

/** 应用编辑事务（默认实现：`ai-edit-apply.ts` 的 Monaco 事务） */
function applyEditInEditor(
    plan: AiEditApplyPlan,
    editor: AiEditEditorLike | null
): AiEditApplyResult {
    return applyAiEditPlan(plan, editor)
}

/** 默认对话框决策实现：打开/推进对话框并等待用户按钮 */
async function requestDialogDecision(
    request: AiEditDecisionRequest
): Promise<dialogState.AiEditDialogDecision> {
    dialogState.openAiEditDialogState()
    dialogState.applyAiEditDialogSession({
        ...request.patch,
        visible: true,
        canRetry: request.canRetry
    })
    return dialogState.waitAiEditDialogDecision()
}

/**
 * 构造生产默认依赖（渲染层各真实实现；单测用 `useAiEditActions(overrides)` 覆盖）。
 */
export function createDefaultAiEditDeps(): AiEditDeps {
    return {
        resolveDocument: async () => {
            const snapshot = await readActiveMarkdownContent()
            return { content: snapshot.content, path: llmWikiEditorContext.documentPath }
        },
        readSelection: readEditorSelection,
        getEditor: readActiveAiEditEditor,
        readModelCatalog: () => readLlmAiModelCatalog(),
        isRawReadonly: (documentPath) => isAiEditRawReadonly(documentPath),
        complete: (request) => requestAiEditCompletion(request),
        applyEdit: applyEditInEditor,
        requestDecision: requestDialogDecision,
        updateDialog: (patch) => dialogState.applyAiEditDialogSession(patch),
        openDialog: () => dialogState.openAiEditDialogState(),
        closeDialog: () => dialogState.closeAiEditDialogState(),
        showSuccessToast: (message) => {
            showToast(message)
        }
    }
}

/* ============================================================================
 * 六、执行链路实现
 * ========================================================================== */

/** 模型目录「已就绪」形态（类型收窄用） */
type LlmAiConfigReady = Extract<LlmAiConfigReadResult, { status: 'ready' }>

/** 模型是否可用（AI 已启用且至少配置 1 个模型） */
function isModelConfigured(result: LlmAiConfigReadResult): result is LlmAiConfigReady {
    return result.status === 'ready' && result.catalog.enabled && result.catalog.models.length > 0
}

/** 失败结果快捷构造 */
function failureResult(
    code: AiEditRunCode,
    actionId: string,
    messageKey?: string
): AiEditRunResult {
    return { ok: false, code, actionId, ...(messageKey ? { messageKey } : {}) }
}

/** 截断模型输出（超出上限时截断并标记） */
function truncateOutput(text: string): { text: string; truncated: boolean } {
    if (text.length <= AI_EDIT_OUTPUT_MAX_CHARS) {
        return { text, truncated: false }
    }
    return { text: text.slice(0, AI_EDIT_OUTPUT_MAX_CHARS), truncated: true }
}

/** 构造应用计划（替换选区 / 插入文档） */
function buildApplyPlan(
    action: AiEditActionDefinition,
    resolvedText: string,
    outputText: string,
    editor: AiEditEditorLike | null
): AiEditApplyPlan {
    if (action.inputScope === 'selection') {
        let selectionRange:
            | {
                  startLineNumber: number
                  startColumn: number
                  endLineNumber: number
                  endColumn: number
              }
            | undefined
        try {
            const selection = editor?.getSelection?.() ?? null
            if (selection && !isCollapsedSelection(selection)) {
                selectionRange = { ...selection }
            }
        } catch {
            selectionRange = undefined
        }
        return {
            kind: 'replace-selection',
            oldText: resolvedText,
            newText: outputText,
            ...(selectionRange ? { selectionRange } : {})
        }
    }
    return { kind: 'insert', position: action.insertPosition, text: outputText }
}

/** 打开错误对话框（阶段 error；可带「前往 AI 设置」按钮） */
function showErrorDialog(
    deps: AiEditDeps,
    action: AiEditActionDefinition,
    errorKey: string,
    options: {
        canRetry?: boolean
        showSettings?: boolean
        detail?: string
        attempt?: number
        maxAttempts?: number
    } = {}
): void {
    deps.openDialog()
    deps.updateDialog({
        visible: true,
        phase: 'error',
        actionId: action.id,
        errorKey,
        errorDetail: options.detail ?? '',
        canRetry: options.canRetry === true,
        showSettings: options.showSettings === true,
        attempt: options.attempt ?? 0,
        maxAttempts: options.maxAttempts ?? 0
    })
}

/** 可重试错误决策：返回 true = 重试 */
async function decideRetry(
    deps: AiEditDeps,
    action: AiEditActionDefinition,
    errorKey: string,
    attempt: number,
    maxAttempts: number,
    detail: string
): Promise<boolean> {
    const canRetry = attempt < maxAttempts
    const decision = await deps.requestDecision({
        phase: 'error',
        canRetry,
        patch: {
            phase: 'error',
            actionId: action.id,
            errorKey,
            errorDetail: detail,
            canRetry,
            showSettings: false,
            attempt,
            maxAttempts
        }
    })
    return decision === 'retry' && canRetry
}

/** 执行一次动作（完整链路；内部函数供 composable 复用） */
async function executeAction(
    actionId: string,
    input: AiEditSessionInput | undefined,
    deps: AiEditDeps
): Promise<AiEditRunResult> {
    if (aiEditState.running) {
        return failureResult('BUSY', actionId, AI_EDIT_STATUS_KEYS.busy)
    }
    const action = getAiEditActionById(actionId)
    if (!action) {
        aiEditState.running = false
        return failureResult('UNKNOWN_ACTION', actionId, AI_EDIT_STATUS_KEYS.unknownAction)
    }
    aiEditState.running = true
    aiEditState.actionId = action.id
    const maxAttempts = Math.max(1, deps.maxAttempts ?? AI_EDIT_MAX_ATTEMPTS)
    const timeoutMs = Math.max(1_000, deps.timeoutMs ?? AI_EDIT_REQUEST_TIMEOUT_MS)
    let dialogOpened = false
    try {
        // ① 读取选区 / 全文（调用方给定快照优先，便于命令面板与单测）
        let documentContent: string
        let documentPath: string
        if (input?.documentContent !== undefined || input?.documentPath !== undefined) {
            const snapshot =
                input.documentContent === undefined || input.documentPath === undefined
                    ? await deps.resolveDocument()
                    : null
            documentContent = input.documentContent ?? snapshot?.content ?? ''
            documentPath = input.documentPath ?? snapshot?.path ?? ''
        } else {
            const snapshot = await deps.resolveDocument()
            documentContent = snapshot.content
            documentPath = snapshot.path
        }
        const selection = input?.selection ?? deps.readSelection()
        // ② raw/ 只读守卫
        if (deps.isRawReadonly(documentPath)) {
            showErrorDialog(deps, action, AI_EDIT_STATUS_KEYS.rawReadonly)
            dialogOpened = true
            return failureResult('RAW_READONLY', action.id, AI_EDIT_STATUS_KEYS.rawReadonly)
        }
        // ③ 输入范围解析
        const resolved = resolveAiEditInput(action, { selection, documentContent })
        if (!resolved.ok) {
            const messageKey =
                resolved.code === 'NO_SELECTION'
                    ? AI_EDIT_STATUS_KEYS.noSelection
                    : AI_EDIT_STATUS_KEYS.inputEmpty
            showErrorDialog(deps, action, messageKey)
            dialogOpened = true
            return failureResult(resolved.code, action.id, messageKey)
        }
        // ④ 模型配置检查
        let catalog: LlmAiConfigReadResult
        try {
            catalog = await deps.readModelCatalog()
        } catch {
            catalog = { status: 'error' }
        }
        if (!isModelConfigured(catalog)) {
            showErrorDialog(deps, action, AI_EDIT_STATUS_KEYS.noModel, { showSettings: true })
            dialogOpened = true
            return failureResult('NOT_CONFIGURED', action.id, AI_EDIT_STATUS_KEYS.noModel)
        }
        const modelId = catalog.catalog.defaultModelId
        // ⑤~⑧ 生成 → 校验 → diff → 应用（最多 maxAttempts 次尝试）
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            deps.openDialog()
            dialogOpened = true
            deps.updateDialog({
                visible: true,
                phase: 'generating',
                actionId: action.id,
                resolvedScope: resolved.scope,
                inputChars: resolved.totalChars,
                inputTruncated: resolved.truncated,
                attempt,
                maxAttempts,
                canRetry: false,
                showSettings: false,
                errorKey: '',
                errorDetail: '',
                rawOutput: ''
            })
            const abortController = new AbortController()
            dialogState.setAiEditGenerationCancelHandler(() => abortController.abort())
            let rawOutput: string
            try {
                rawOutput = await deps.complete({
                    action,
                    input: resolved.text,
                    modelId,
                    signal: abortController.signal,
                    timeoutMs
                })
            } catch (error) {
                if (error instanceof AiEditCanceledError || abortController.signal.aborted) {
                    deps.closeDialog()
                    return failureResult('CANCELED', action.id, AI_EDIT_STATUS_KEYS.canceled)
                }
                if (error instanceof AiEditTimeoutError) {
                    const retry = await decideRetry(
                        deps,
                        action,
                        AI_EDIT_STATUS_KEYS.timeout,
                        attempt,
                        maxAttempts,
                        ''
                    )
                    if (retry) {
                        continue
                    }
                    deps.closeDialog()
                    return failureResult('TIMEOUT', action.id, AI_EDIT_STATUS_KEYS.timeout)
                }
                const detail = error instanceof Error ? error.message : String(error)
                logger.warn('[AI 编辑] 模型请求失败：', detail)
                const retry = await decideRetry(
                    deps,
                    action,
                    AI_EDIT_STATUS_KEYS.requestFailed,
                    attempt,
                    maxAttempts,
                    detail
                )
                if (retry) {
                    continue
                }
                deps.closeDialog()
                return failureResult('REQUEST_FAILED', action.id, AI_EDIT_STATUS_KEYS.requestFailed)
            } finally {
                dialogState.setAiEditGenerationCancelHandler(null)
            }
            // ⑥ 校验（失败 → 重试 / 取消；不透传非法格式到 diff/应用）
            const validation = validateAiEditOutput(action.validator, rawOutput)
            if (!validation.ok) {
                const canRetry = attempt < maxAttempts
                const decision = await deps.requestDecision({
                    phase: 'invalid',
                    canRetry,
                    patch: {
                        phase: 'invalid',
                        actionId: action.id,
                        errorKey: validation.messageKey,
                        errorDetail: validation.detail ?? '',
                        rawOutput: rawOutput.slice(0, 2_000),
                        canRetry,
                        attempt,
                        maxAttempts
                    }
                })
                if (decision === 'retry' && canRetry) {
                    continue
                }
                deps.closeDialog()
                return failureResult('VALIDATION_FAILED', action.id, validation.messageKey)
            }
            const truncatedOutput = truncateOutput(validation.text)
            // ⑦ diff 预览
            const editor = deps.getEditor()
            const plan = buildApplyPlan(action, resolved.text, truncatedOutput.text, editor)
            const preview: AiEditPreview = buildAiEditPreview(plan, documentContent)
            const canRetryDiff = attempt < maxAttempts
            const decision = await deps.requestDecision({
                phase: 'diff',
                canRetry: canRetryDiff,
                patch: {
                    phase: 'diff',
                    actionId: action.id,
                    outputText: truncatedOutput.text,
                    outputTruncated: truncatedOutput.truncated,
                    diff: preview.diff,
                    diffTruncated: preview.truncated,
                    additions: preview.additions,
                    deletions: preview.deletions,
                    applyMode: preview.applyMode,
                    canRetry: canRetryDiff,
                    attempt,
                    maxAttempts,
                    errorKey: '',
                    errorDetail: '',
                    rawOutput: ''
                }
            })
            if (decision === 'retry') {
                if (canRetryDiff) {
                    continue
                }
                deps.closeDialog()
                return failureResult('CANCELED', action.id, AI_EDIT_STATUS_KEYS.canceled)
            }
            if (decision !== 'apply') {
                deps.closeDialog()
                return failureResult('CANCELED', action.id, AI_EDIT_STATUS_KEYS.canceled)
            }
            // ⑧ 应用（Monaco 编辑事务，可撤销）
            deps.updateDialog({ phase: 'applying' })
            let applied: AiEditApplyResult
            try {
                applied = deps.applyEdit(plan, editor)
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error)
                logger.error('[AI 编辑] 应用编辑事务失败：', detail)
                applied = {
                    ok: false,
                    code: 'EDITOR_UNAVAILABLE',
                    messageKey: AI_EDIT_STATUS_KEYS.editorUnavailable
                }
            }
            if (!applied.ok) {
                showErrorDialog(deps, action, applied.messageKey, {
                    canRetry: false,
                    attempt,
                    maxAttempts
                })
                return failureResult('APPLY_FAILED', action.id, applied.messageKey)
            }
            deps.closeDialog()
            deps.showSuccessToast(t('editorUi.aiEdit.dialog.success'))
            return { ok: true, code: 'OK', actionId: action.id }
        }
        return failureResult('VALIDATION_FAILED', action.id, AI_EDIT_STATUS_KEYS.retryLimit)
    } finally {
        aiEditState.running = false
        aiEditState.actionId = ''
        if (!dialogOpened) {
            deps.closeDialog()
        }
    }
}

/* ============================================================================
 * 七、composable 入口
 * ========================================================================== */

/** 控制器（组件/命令面板消费） */
export interface AiEditActionsController {
    /** 执行一个 AI 编辑动作（含确认/取消流程） */
    runAction: (actionId: string, input?: AiEditSessionInput) => Promise<AiEditRunResult>
    /** 取消当前动作（等价于对话框「取消」） */
    cancel: () => void
}

/**
 * AI 编辑动作 composable（可注入依赖，默认使用生产实现）。
 *
 * @param overrides 覆盖任意依赖（单测注入；生产不传）
 */
export function useAiEditActions(overrides: Partial<AiEditDeps> = {}): AiEditActionsController {
    const deps: AiEditDeps = { ...createDefaultAiEditDeps(), ...overrides }
    return {
        runAction: (actionId, input) => executeAction(actionId, input, deps),
        cancel: () => {
            dialogState.submitAiEditDialogCancel()
        }
    }
}

/** 仅供单元测试：重置全局执行状态与对话框决策通道 */
export function resetAiEditActionsForTesting(): void {
    aiEditState.running = false
    aiEditState.actionId = ''
    dialogState.resetAiEditDialogState()
}

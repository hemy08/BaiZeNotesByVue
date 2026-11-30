/**
 * L5 AI 面板 ↔ L3 AI Provider 联调 transport（1.5.7 LLM Wiki；1.5.8 Wave 1 升级为 Agent Loop）。
 *
 * ## 两条路径（按载荷是否携带 Agent 事件回调自动选择）
 * 1. **Agent 路径**（`payload.onAgentEvent` 存在，生产默认）：调用
 *    `runAgentLoop()`（`llm-ai-agent.ts`）→ 多步 `AI.CHAT_WITH_TOOLS` + `AI.EXECUTE_TOOL`，
 *    工具调用轨迹经事件回调回传面板；返回最终文本；
 * 2. **单次对话路径**（无 `onAgentEvent`，兼容既有注入/旧测试）：原样调用 `AI.CHAT`：
 *    - `history`（含刚追加的用户消息）→ `AiChatMessage[]`；
 *    - 上下文（文档名/选中文本）→ `AiChatContext { title?, selection? }`；
 *    - 多模型选择：`payload.modelId` → `AiChatRequest.modelId`（缺省交给 defaultModelId）；
 *    - 返回成功 `content`；`AI_NOT_CONFIGURED` 等结构化失败 → 可读中文错误（经 t() 动态解析）。
 *
 * 默认调用 `window.electron.ipcRenderer.invoke`（受限 ipcRenderer + 主进程白名单）；
 * 测试可注入 `invokeOverride` 或直接注入 transport。
 */
import type { AiChatMessage, AiChatRequest } from '../../../../../shared/types/ai'
import { IPC } from '../../../../../shared/ipc-channels'
import { t } from '../../../common/i18n'
import type { LlmAiSendPayload, LlmAiTransport } from './llm-ai-transport'
import { runAgentLoop } from './llm-ai-agent'

/** 可注入的 IPC 调用签名（默认取 preload 暴露的受限 invoke） */
export type LlmAiInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>

interface ElectronBridgeLike {
    ipcRenderer?: {
        invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>
    }
}

function resolveDefaultInvoke(): LlmAiInvoke | null {
    const bridge = (window as unknown as { electron?: ElectronBridgeLike }).electron
    const invoke = bridge?.ipcRenderer?.invoke
    return typeof invoke === 'function' ? invoke.bind(bridge?.ipcRenderer) : null
}

interface AiFailureShape {
    ok: false
    code?: string
    message?: string
}

function isAiFailureShape(value: unknown): value is AiFailureShape {
    return !!value && typeof value === 'object' && (value as { ok?: unknown }).ok === false
}

function extractChatContent(value: unknown): string | null {
    if (!value || typeof value !== 'object') return null
    const result = value as { ok?: unknown; content?: unknown }
    if (result.ok === true && typeof result.content === 'string' && result.content.trim() !== '') {
        return result.content
    }
    return null
}

/**
 * 单次 `AI.CHAT` 路径（向后兼容；`payload.onAgentEvent` 缺省时使用）。
 *
 * @param invoke 受限 IPC invoke
 * @param payload 面板发送载荷
 */
async function sendSingleChat(invoke: LlmAiInvoke, payload: LlmAiSendPayload): Promise<string> {
    const messages: AiChatMessage[] = payload.history.map((message) => ({
        role: message.role,
        content: message.content
    }))
    const request: AiChatRequest = {
        messages,
        context: {
            title: payload.context.documentName || undefined,
            selection: payload.context.selectionText || undefined
        }
    }
    // 多模型：仅在选择器给出真实模型 id 时下发；缺省（配置读取失败降级）交给主进程
    // 使用 defaultModelId，不在渲染层猜测模型。
    const modelId = typeof payload.modelId === 'string' ? payload.modelId.trim() : ''
    if (modelId.length > 0) {
        request.modelId = modelId
    }

    let result: unknown
    try {
        result = await invoke(IPC.AI.CHAT, request)
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(message || t('editorUi.llmWikiPanel.aiError'), { cause: error })
    }

    const content = extractChatContent(result)
    if (content !== null) return content

    if (isAiFailureShape(result)) {
        if (result.code === 'AI_NOT_CONFIGURED') {
            throw new Error(t('editorUi.llmWikiPanel.aiNotConfigured'))
        }
        throw new Error(result.message || t('editorUi.llmWikiPanel.aiError'))
    }

    throw new Error(t('editorUi.llmWikiPanel.aiError'))
}

/**
 * Agent 路径（1.5.8 Wave 1）：`llm-ai-agent.ts` 多步循环 + 事件回传。
 *
 * 失败映射：失败/错误 → 可读 Error（面板 catch 后展示通用错误提示，具体原因已在
 * notice/error 事件中展示）；取消 → 取消提示（面板停止后丢弃迟到响应）。
 */
async function sendWithAgentLoop(invoke: LlmAiInvoke, payload: LlmAiSendPayload): Promise<string> {
    const agentContext = payload.agentContext
    const result = await runAgentLoop({
        messages: payload.history,
        ...(typeof payload.modelId === 'string' && payload.modelId.trim().length > 0
            ? { modelId: payload.modelId.trim() }
            : {}),
        context: {
            ...(agentContext?.documentPath ? { documentPath: agentContext.documentPath } : {}),
            ...(agentContext?.documentContent
                ? { documentContent: agentContext.documentContent }
                : {}),
            ...(agentContext?.workspaceMode ? { workspaceMode: agentContext.workspaceMode } : {}),
            ...(payload.context.selectionText ? { selection: payload.context.selectionText } : {})
        },
        ...(payload.signal ? { signal: payload.signal } : {}),
        ...(payload.onAgentEvent ? { onEvent: payload.onAgentEvent } : {}),
        // 1.5.8 Wave 2：审批矩阵回调与渲染层执行器（写工具 diff 审批 / 命令确认 /
        // 编辑器事务 / 用户可见终端），由面板注入后原样转发给 Agent Loop
        ...(payload.requestToolApproval
            ? { requestToolApproval: payload.requestToolApproval }
            : {}),
        ...(payload.requestExecConfirm ? { requestExecConfirm: payload.requestExecConfirm } : {}),
        ...(payload.editorExecutor ? { editorExecutor: payload.editorExecutor } : {}),
        ...(payload.terminalExecutor ? { terminalExecutor: payload.terminalExecutor } : {}),
        invoke
    })
    if (result.ok && result.content.trim().length > 0) {
        return result.content
    }
    // 非错误终止（步数上限/超时/重复调用/取消）：面板已通过 notice 事件展示可读提示，
    // 这里返回空串让面板避免再追加一条「AI 请求失败」气泡；纯错误才抛错。
    if (result.stoppedReason === 'error') {
        throw new Error(result.error ?? t('editorUi.llmWikiPanel.aiError'))
    }
    return ''
}

/** 创建 AI 面板 transport：payload →（Agent Loop 或单次 AI.CHAT）→ 回复文本 */
export function createLlmAiIpcTransport(invokeOverride?: LlmAiInvoke): LlmAiTransport {
    return async (payload: LlmAiSendPayload): Promise<string> => {
        const invoke = invokeOverride ?? resolveDefaultInvoke()
        if (!invoke) throw new Error(t('editorUi.llmWikiPanel.aiUnavailable'))
        if (typeof payload.onAgentEvent === 'function') {
            try {
                return await sendWithAgentLoop(invoke, payload)
            } catch (error) {
                if (error instanceof Error) {
                    throw error
                }
                throw new Error(t('editorUi.llmWikiPanel.aiError'), { cause: error })
            }
        }
        return sendSingleChat(invoke, payload)
    }
}

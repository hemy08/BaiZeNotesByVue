<template>
    <section
        class="llm-ai-panel"
        :data-collapsed="collapsed ? 'true' : 'false'"
        :aria-label="t('editorUi.llmWikiPanel.ariaLabel')"
    >
        <!-- 展开态内容。收起态（体验调整）：由 WorkSpace 把面板容器 v-show=false（完全不占
             编辑区宽度），展开入口渲染在工作区右侧边栏；面板自身不再渲染 48px 折叠侧栏。 -->
        <template v-if="!collapsed">
            <header class="llm-ai-panel-header">
                <h2 class="llm-ai-panel-title">{{ t('editorUi.llmWikiPanel.title') }}</h2>
                <label class="llm-ai-panel-model">
                    <span class="llm-ai-panel-model-label">
                        {{ t('editorUi.llmWikiPanel.modelLabel') }}
                    </span>
                    <select
                        v-model="selectedModelId"
                        class="llm-ai-panel-model-select"
                        :data-model-state="modelState"
                        :aria-label="t('editorUi.llmWikiPanel.modelLabel')"
                        :title="modelSelectTitle"
                        :disabled="modelSelectDisabled"
                    >
                        <option v-if="modelPlaceholderText" value="" disabled>
                            {{ modelPlaceholderText }}
                        </option>
                        <option v-for="option in modelOptions" :key="option.id" :value="option.id">
                            {{ option.name }}
                        </option>
                    </select>
                </label>
                <UiIconButton
                    class="llm-ai-panel-icon-btn llm-ai-panel-history"
                    :label="t('editorUi.aiAgent.history.entryAria')"
                    data-testid="llm-ai-panel-history-open"
                    @click="openHistory"
                >
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                        focusable="false"
                    >
                        <circle cx="12" cy="12" r="8" />
                        <path d="M12 7v5l3 2" />
                    </svg>
                </UiIconButton>
                <UiIconButton
                    class="llm-ai-panel-icon-btn llm-ai-panel-reset-width"
                    :label="t('editorUi.llmWikiPanel.resetWidth')"
                    @click="emit('reset-width')"
                >
                    ↺
                </UiIconButton>
                <UiIconButton
                    class="llm-ai-panel-icon-btn llm-ai-panel-clear"
                    :label="t('editorUi.llmWikiPanel.clear')"
                    :disabled="messages.length === 0"
                    @click="handleClear"
                >
                    ×
                </UiIconButton>
                <UiIconButton
                    class="llm-ai-panel-icon-btn llm-ai-panel-collapse"
                    :label="t('editorUi.llmWikiPanel.collapse')"
                    @click="emit('toggle-collapse')"
                >
                    »
                </UiIconButton>
            </header>

            <!-- 模型未配置/读取中/读取失败时的可见提示（aria-live 让读屏用户也能感知配置变化） -->
            <p
                v-if="modelNoteText"
                class="llm-ai-panel-model-note"
                role="status"
                aria-live="polite"
            >
                {{ modelNoteText }}
            </p>

            <!-- 上下文引用 chips：当前文档 / 选中文本；均为空时展示空态引导 -->
            <div
                class="llm-ai-panel-context"
                role="group"
                :aria-label="t('editorUi.llmWikiPanel.contextTitle')"
            >
                <span class="llm-ai-panel-context-title">
                    {{ t('editorUi.llmWikiPanel.contextTitle') }}
                </span>
                <span
                    v-if="documentNameText"
                    class="llm-ai-context-chip llm-ai-context-chip--document"
                    data-context="document"
                    :title="documentNameText"
                >
                    <span class="llm-ai-context-chip-kind">
                        {{ t('editorUi.llmWikiPanel.contextDocument') }}
                    </span>
                    <span class="llm-ai-context-chip-value">{{ documentNameText }}</span>
                </span>
                <span
                    v-if="selectionPreview"
                    class="llm-ai-context-chip llm-ai-context-chip--selection"
                    data-context="selection"
                    :title="selectionText"
                >
                    <span class="llm-ai-context-chip-kind">
                        {{ t('editorUi.llmWikiPanel.contextSelection') }}
                    </span>
                    <span class="llm-ai-context-chip-value">{{ selectionPreview }}</span>
                </span>
                <span v-if="!hasContext" class="llm-ai-panel-context-empty">
                    {{ t('editorUi.llmWikiPanel.contextEmpty') }}
                </span>
            </div>

            <LlmAiMessageList
                class="llm-ai-panel-messages"
                :messages="messages"
                :pending="isStreaming"
                @copy="handleCopy"
            />

            <!-- 1.5.8 Wave 1：Agent 工具调用轨迹（每次调用一行卡片：名称/状态/耗时/可折叠详情） -->
            <LlmAiToolTrace :entries="toolTrace" />

            <!-- Agent 循环提示（步数上限/超时/取消/重复调用/降级为普通对话）；可读、非模态 -->
            <p
                v-if="agentNotice"
                class="llm-ai-panel-agent-note"
                data-testid="llm-ai-agent-note"
                role="status"
                aria-live="polite"
            >
                {{ agentNotice }}
            </p>

            <div class="llm-ai-panel-composer">
                <textarea
                    v-model="inputValue"
                    class="llm-ai-panel-input"
                    :aria-label="t('editorUi.llmWikiPanel.inputLabel')"
                    :placeholder="t('editorUi.llmWikiPanel.inputPlaceholder')"
                    :rows="3"
                    @keydown="handleComposerKeydown"
                ></textarea>
                <div class="llm-ai-panel-composer-footer">
                    <span class="llm-ai-panel-status" role="status" aria-live="polite">
                        {{ statusText }}
                    </span>
                    <button
                        v-if="isStreaming"
                        type="button"
                        class="llm-ai-panel-btn llm-ai-panel-btn--stop llm-ai-stop"
                        :title="t('editorUi.llmWikiPanel.stop')"
                        @click="handleStop"
                    >
                        {{ t('editorUi.llmWikiPanel.stop') }}
                    </button>
                    <button
                        v-else
                        type="button"
                        class="llm-ai-panel-btn llm-ai-panel-btn--primary llm-ai-send"
                        :disabled="!canSend"
                        :title="t('editorUi.llmWikiPanel.send')"
                        @click="handleSend"
                    >
                        {{ t('editorUi.llmWikiPanel.send') }}
                    </button>
                </div>
            </div>
        </template>

        <!-- 1.5.8 Wave 2：写工具 diff 审批 / 执行类命令确认（BaseDialog 内部 Teleport） -->
        <AiToolApprovalDialog
            :visible="approvalVisible"
            :kind="approvalKind"
            :mode="approvalMode"
            :tool-name="approvalToolName"
            :target-path="approvalTargetPath"
            :is-new="approvalIsNew"
            :diff="approvalDiff.lines"
            :diff-truncated="approvalDiff.truncated"
            :content-chars="approvalContentChars"
            :preview-content="approvalPreviewContent"
            :position="approvalPosition"
            :command="execCommand"
            :editor-apply="approvalEditorApply"
            @confirm="handleApprovalDialogConfirm"
            @cancel="handleApprovalDialogCancel"
        />

        <!-- 1.5.8 Wave 2：AI 操作历史与回滚（D1 差异化） -->
        <AiAgentHistoryPanel :visible="historyVisible" @close="historyVisible = false" />

        <!-- 1.5.8 Wave 3：外部工具确认（MCP 工具 / 插件文件工具 / 降级建议模式） -->
        <BaseDialog
            :visible="externalConfirmVisible"
            :title="externalConfirmTitle"
            width-size="medium"
            @close="finishExternalConfirm(false)"
        >
            <div v-if="externalConfirmRequest" class="ai-external-confirm">
                <p class="ai-external-confirm-tool">
                    <span class="ai-external-confirm-label">
                        {{ t('editorUi.aiAgent.externalConfirm.toolLabel') }}
                    </span>
                    <span class="ai-external-confirm-name">
                        {{ externalConfirmRequest.toolName }}
                    </span>
                </p>
                <pre
                    v-if="externalConfirmRequest.detailLines.length > 0"
                    class="ai-external-confirm-details"
                    data-testid="ai-external-confirm-details"
                    >{{ externalConfirmRequest.detailLines.join('\n') }}</pre>
                <p
                    class="ai-external-confirm-warning"
                    role="alert"
                    data-testid="ai-external-confirm-warning"
                >
                    {{ externalConfirmRequest.warning }}
                </p>
            </div>
            <template #footer>
                <button
                    type="button"
                    class="dialog-btn dialog-btn--secondary"
                    data-testid="ai-external-confirm-cancel"
                    @click="finishExternalConfirm(false)"
                >
                    {{ t('editorUi.aiAgent.externalConfirm.cancel') }}
                </button>
                <button
                    type="button"
                    class="dialog-btn dialog-btn--primary"
                    data-testid="ai-external-confirm-apply"
                    @click="finishExternalConfirm(true)"
                >
                    {{ t('editorUi.aiAgent.externalConfirm.confirm') }}
                </button>
            </template>
        </BaseDialog>
    </section>
</template>

<script setup lang="ts">
/**
 * LLM Wiki 工作台 · AI 输入面板（1.5.7 L5 / T5.2，UI 骨架批次；体验升级批次 A 接入多模型）。
 *
 * ## 范围
 * - 消息列表（用户/助手气泡 + 空态）、多行输入（Enter 发送 / Shift+Enter 换行）、
 *   发送/停止、上下文引用 chips（当前文档 / 选中文本）、结果操作（复制可用）、清空对话；
 * - **多模型选择**（体验升级批次 A）：经既有 `AI.GET_CONFIG` 读取配置快照，下拉展示
 *   `models[].name`（按配置顺序），默认选中 `defaultModelId`，发送时把真实模型 id
 *   经 `LlmAiSendPayload.modelId` 传给 transport（→ `AiChatRequest.modelId`）；
 *   AI 未启用/无模型时展示「未配置模型」占位并禁用发送；配置读取失败时降级为
 *   「默认模型」（不传 modelId，由主进程回退 defaultModelId），不阻断对话；
 * - 请求经可注入 transport 发出（`llm-ai-ipc-transport.ts`）：
 *   * 1.5.8 Wave 1 起默认携带 `onAgentEvent` + `agentContext`，transport 走 Agent Loop
 *     （`llm-ai-agent.ts`：`AI.CHAT_WITH_TOOLS` + `AI.EXECUTE_TOOL` 多步循环）；
 *   * 未携带事件回调时保持 1.5.7 单次 `AI.CHAT` 行为（向后兼容）。
 *
 * ## 1.5.8 Wave 1：工具调用轨迹与循环提示
 * - `LlmAiToolTrace` 展示每次工具调用（工具名/步数/状态/耗时/可折叠详情，纯文本渲染）；
 * - Agent 循环提示（步数上限/超时/取消/重复调用/降级普通对话）以非模态提示行展示；
 * - 停止按钮同时中止本地循环（AbortSignal）并把运行中轨迹标记为「已停止」；
 *   停止/清空后迟到的 Agent 事件与回复按请求序号丢弃。
 *
 * ## 交互与状态
 * - 消息为纯文本渲染（不做 HTML 解析）；发送请求带递增序号，停止/清空后迟到的响应被丢弃；
 * - 收起态由父组件（WorkSpace）驱动：props `collapsed` + emit `toggle-collapse`。
 *   收起后父组件把面板容器整体隐藏（`v-show=false`，不占编辑区宽度），展开入口在
 *   工作区右侧边栏（`#llm-ai-sidebar-entry`）；面板自身不持久化收起状态
 *   （状态真源见 `llm-wiki-workbench.ts`）；
 * - 面板宽度由父组件（WorkSpace）的分隔条拖拽控制（编辑区不设最小宽度），
 *   `reset-width` 事件请求恢复默认宽度。
 *
 * ## 模型配置刷新时机（设置页保存后无需重启）
 * 1. 面板挂载时读取一次；
 * 2. 收到 `SYSTEM_SETTING_UPDATE` 广播时（设置保存的通用广播）重新读取；
 * 3. 系统设置对话框关闭时（AI 配置页经 `AI.SAVE_CONFIG` 保存，关闭时无 IPC 广播，
 *    以对话框可见性变化作为「用户可能改过 AI 配置」的刷新信号）；
 * 4. 面板从折叠恢复展开时重新读取；
 * 5. 每次发送前**静默**读取（失败保留当前列表），保证设置页新增/切换模型后下一次发送生效。
 */
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PropType } from 'vue'
import { t } from '../../../common/i18n'
import UiIconButton from '../../common/ui/action/UiIconButton.vue'
import { logger } from '../../../common/logger'
import { getConfigStore } from '../../../common/useConfigStore'
import { getActiveEditor } from '../../../common/active-editor'
import { IPC } from '../../../../../shared/ipc-channels'
import {
    AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS,
    AI_TOOL_CURRENT_DOCUMENT_TARGET
} from '../../../../../shared/constants/ai/ai-tools'
import type { AiToolDefinitionLite } from '../../../../../shared/types/ai'
import type { AiToolPermission } from '../../../../../shared/constants/ai/ai-tools'
import LlmAiMessageList from './LlmAiMessageList.vue'
import LlmAiToolTrace from './LlmAiToolTrace.vue'
import AiToolApprovalDialog from './AiToolApprovalDialog.vue'
import type { AiToolApprovalKind, AiToolApprovalMode } from './AiToolApprovalDialog.vue'
import AiAgentHistoryPanel from './AiAgentHistoryPanel.vue'
import BaseDialog from '../../dialogs/BaseDialog.vue'
import { buildLineDiff, type AiToolDiffResult } from './ai-tool-diff'
import { executeEditorTool } from './ai-editor-tools'
import { runTerminalCommand } from '../../terminal/ai-terminal-exec'
import { executePluginFileTool } from './ai-plugin-file-tools'
import {
    LLM_AI_TRANSPORT_INJECTION_KEY,
    placeholderLlmAiTransport,
    type LlmAiAgentRequestContext,
    type LlmAiMessage,
    type LlmAiTransport
} from './llm-ai-transport'
import {
    setLlmAiAgentRuntimeHooks,
    type LlmAiAgentEvent,
    type LlmAiEditorExecutionResult,
    type LlmAiExecConfirmRequest,
    type LlmAiExternalToolConfirmRequest,
    type LlmAiFileToolExecutionResult,
    type LlmAiTerminalExecutionResult,
    type LlmAiToolApprovalDecision,
    type LlmAiToolApprovalRequest,
    type LlmAiToolTraceEntry
} from './llm-ai-agent'
import { llmWikiEditorContext } from '../wiki/llm-wiki-context'
import { readActiveMarkdownContent } from '../../../composables/useDocumentHistory'
import { useWorkspaceMode } from '../../../composables/useWorkspaceMode'
import {
    readLlmAiModelCatalog,
    type LlmAiModelCatalog,
    type LlmAiModelOption
} from './llm-ai-config'

const props = defineProps({
    /**
     * 是否处于收起态（由 WorkSpace 控制；收起时本组件不渲染面板内容，整个容器由父组件隐藏，
     * 展开入口渲染在工作区右侧边栏）。
     */
    collapsed: {
        type: Boolean,
        default: false
    },
    /** 当前文档文件名（上下文 chips；空 = 未打开文档） */
    documentName: {
        type: String,
        default: ''
    },
    /** 当前选中文本（上下文 chips；空 = 无选区） */
    selectionText: {
        type: String,
        default: ''
    },
    /**
     * AI transport（优先级最高；L3/测试注入真实或 mock 实现）。
     * 未提供时依次尝试 provide 注入与占位默认实现。
     */
    transport: {
        type: Function as PropType<LlmAiTransport>,
        default: undefined
    }
})

const emit = defineEmits<{
    (e: 'toggle-collapse'): void
    /** 请求父组件把 AI 面板宽度恢复默认（分隔条双击的等价按钮入口） */
    (e: 'reset-width'): void
}>()

/** 通过 provide 注入的 transport（L3 或集成方可选注入方式） */
const injectedTransport = inject<LlmAiTransport | null>(LLM_AI_TRANSPORT_INJECTION_KEY, null)

// ================================ 对话状态 ================================

const inputValue = ref('')
const messages = ref<LlmAiMessage[]>([])
const isStreaming = ref(false)
/** 1.5.8 Wave 1：工具调用轨迹（当前/最近一轮对话；发送时重置） */
const toolTrace = ref<LlmAiToolTraceEntry[]>([])
/** Agent 循环提示（步数上限/超时/取消/重复调用/降级）；空 = 不展示 */
const agentNotice = ref('')
/** 当前选中的真实模型 id（空 = 未选择/降级为默认模型，发送时不传 modelId） */
const selectedModelId = ref<string>('')

// ================================ Wave 2：审批矩阵状态 ================================

/** 写工具审批请求（null = 无待审批） */
const approvalRequest = ref<LlmAiToolApprovalRequest | null>(null)
/** 审批 Promise 的 resolve（面板停止/卸载/重复请求时按「拒绝」处理，避免循环悬挂） */
let pendingApprovalResolve: ((decision: LlmAiToolApprovalDecision) => void) | null = null
/** 执行类命令确认请求（null = 无待确认） */
const execConfirmRequest = ref<LlmAiExecConfirmRequest | null>(null)
/** 确认 Promise 的 resolve（面板停止/卸载时按「取消」处理） */
let pendingExecConfirmResolve: ((confirmed: boolean) => void) | null = null
/** AI 操作历史对话框显隐 */
const historyVisible = ref(false)

// ================================ Wave 3：外部工具确认 / MCP 工具目录 ================================

/**
 * 外部工具确认请求（MCP 工具审批 / 插件文件工具审批 / 降级建议确认）。
 *
 * 三类共用同一个 BaseDialog：标题与风险提示由 `request.kind` 决定，详情行由 Agent Loop
 * 预先本地化（口令只显示掩码），面板不做工具类型判断。
 */
const externalConfirmRequest = ref<LlmAiExternalToolConfirmRequest | null>(null)
/** 外部确认 Promise 的 resolve（面板停止/卸载/重复请求时按「拒绝」处理） */
let pendingExternalConfirmResolve: ((confirmed: boolean) => void) | null = null
/** 外部确认对话框是否可见 */
const externalConfirmVisible = computed(() => externalConfirmRequest.value !== null)
/** 外部确认标题（按 kind 分支） */
const externalConfirmTitle = computed(() => {
    const kind = externalConfirmRequest.value?.kind
    if (kind === 'plugin-file') {
        return t('editorUi.aiAgent.externalConfirm.fileTitle')
    }
    if (kind === 'suggestion') {
        return t('editorUi.aiAgent.externalConfirm.suggestionTitle')
    }
    return t('editorUi.aiAgent.externalConfirm.mcpTitle')
})

/** MCP 工具目录（`MCP.CLIENT_LIST` 装配；发送前刷新） */
interface McpToolCatalogState {
    tools: AiToolDefinitionLite[]
    permissions: Record<string, AiToolPermission>
}
const mcpToolCatalog = ref<McpToolCatalogState>({ tools: [], permissions: {} })

/** 受限 IPC invoke（仅生产窗口存在；测试/占位环境返回 null） */
function resolvePanelInvoke(): ((channel: string, ...args: unknown[]) => Promise<unknown>) | null {
    if (typeof window === 'undefined') {
        return null
    }
    const bridge = (
        window as unknown as {
            electron?: {
                ipcRenderer?: {
                    invoke?: (channel: string, ...args: unknown[]) => Promise<unknown>
                }
            }
        }
    ).electron
    const invoke = bridge?.ipcRenderer?.invoke
    return typeof invoke === 'function' ? invoke.bind(bridge?.ipcRenderer) : null
}

/**
 * 刷新 MCP 工具目录（发送前调用）：
 * 1. `MCP.CLIENT_REFRESH_TOOLS`（无参 = 刷新全部启用服务器；stdio 未确认不 spawn）；
 * 2. `MCP.CLIENT_LIST` 读取已连接服务器的工具 → 转为模型工具描述 + 权限表。
 *
 * 失败只记日志并保留空目录（不影响普通对话）。
 */
async function refreshMcpToolCatalog(): Promise<void> {
    const invoke = resolvePanelInvoke()
    if (invoke === null) {
        mcpToolCatalog.value = { tools: [], permissions: {} }
        return
    }
    try {
        await invoke(IPC.MCP.CLIENT_REFRESH_TOOLS, {})
    } catch (error) {
        logger.warn('[LLM AI] 刷新 MCP 工具失败（本轮仅使用内置工具）：', error)
    }
    try {
        const raw: unknown = await invoke(IPC.MCP.CLIENT_LIST)
        const record = raw as { ok?: unknown; servers?: unknown } | null
        if (!record || record.ok !== true || !Array.isArray(record.servers)) {
            mcpToolCatalog.value = { tools: [], permissions: {} }
            return
        }
        const tools: AiToolDefinitionLite[] = []
        const permissions: Record<string, AiToolPermission> = {}
        for (const server of record.servers) {
            if (!server || typeof server !== 'object') {
                continue
            }
            const serverRecord = server as Record<string, unknown>
            const serverId = typeof serverRecord.id === 'string' ? serverRecord.id : ''
            const serverTools = Array.isArray(serverRecord.tools) ? serverRecord.tools : []
            if (serverRecord.enabled !== true || serverRecord.status !== 'connected') {
                continue
            }
            for (const tool of serverTools) {
                if (!tool || typeof tool !== 'object') {
                    continue
                }
                const toolRecord = tool as Record<string, unknown>
                const toolName = typeof toolRecord.name === 'string' ? toolRecord.name : ''
                if (serverId.length === 0 || toolName.length === 0) {
                    continue
                }
                const fullName = `mcp:${serverId}:${toolName}`
                const inputSchema = toolRecord.inputSchema as
                    | { properties?: Record<string, { type?: string; description?: string }> }
                    | undefined
                const properties: Record<string, { type: string; description?: string }> = {}
                for (const [propertyName, propertyValue] of Object.entries(
                    inputSchema?.properties ?? {}
                )) {
                    if (propertyValue && typeof propertyValue === 'object') {
                        properties[propertyName] = {
                            type:
                                typeof propertyValue.type === 'string'
                                    ? propertyValue.type
                                    : 'string',
                            ...(typeof propertyValue.description === 'string'
                                ? { description: propertyValue.description }
                                : {})
                        }
                    }
                }
                tools.push({
                    name: fullName,
                    description:
                        typeof toolRecord.description === 'string' &&
                        toolRecord.description.length > 0
                            ? toolRecord.description
                            : fullName,
                    parameters: {
                        type: 'object',
                        properties,
                        required: []
                    }
                })
                permissions[fullName] = toolRecord.permission === 'auto' ? 'auto' : 'approval'
            }
        }
        mcpToolCatalog.value = { tools, permissions }
    } catch (error) {
        logger.warn('[LLM AI] 读取 MCP 工具目录失败（本轮仅使用内置工具）：', error)
        mcpToolCatalog.value = { tools: [], permissions: {} }
    }
}

/** 外部工具确认请求（Agent Loop 调用）：打开确认框并等待用户决策 */
function handleExternalToolConfirm(request: LlmAiExternalToolConfirmRequest): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        if (pendingExternalConfirmResolve !== null) {
            // 同时只处理一个外部确认；重复请求按拒绝（防御模型同轮多次调用）
            resolve(false)
            return
        }
        pendingExternalConfirmResolve = resolve
        externalConfirmRequest.value = request
    })
}

/** 关闭外部确认框并 resolve（true = 同意执行；false = 拒绝/取消） */
function finishExternalConfirm(confirmed: boolean): void {
    const resolve = pendingExternalConfirmResolve
    pendingExternalConfirmResolve = null
    externalConfirmRequest.value = null
    resolve?.(confirmed)
}

/**
 * P1 插件文件工具执行器（审批通过后由 Agent Loop 调用）：渲染层执行桥
 * （WebCrypto 加解密 / canvas 图片处理），文件 I/O 经主进程隐藏桥工具。
 */
async function handlePluginFileExecution(call: {
    toolId: string
    input: Record<string, unknown>
}): Promise<LlmAiFileToolExecutionResult> {
    try {
        return await executePluginFileTool(call.toolId, call.input)
    } catch (error) {
        logger.warn('[LLM AI] 插件文件工具执行失败：', error)
        return {
            ok: false,
            code: 'WRITE_FAILED',
            error: t('editorUi.aiAgent.externalConfirm.fileExecutorUnavailable')
        }
    }
}

/**
 * 注入 Wave 3 运行期钩子（MCP 工具目录 + 外部确认 + 文件执行器）。
 *
 * 说明：transport 载荷契约保持 1.5.7 不变，钩子经模块级注入送达 Agent Loop。
 */
function applyAgentRuntimeHooks(): void {
    setLlmAiAgentRuntimeHooks({
        mcpTools: mcpToolCatalog.value.tools,
        mcpToolPermissions: mcpToolCatalog.value.permissions,
        requestExternalToolConfirm: handleExternalToolConfirm,
        pluginFileExecutor: handlePluginFileExecution
    })
}

/** 审批对话框是否可见（写审批或执行确认任一） */
const approvalVisible = computed(
    () => approvalRequest.value !== null || execConfirmRequest.value !== null
)

/** 审批模式（执行确认 / 写审批） */
const approvalKind = computed<AiToolApprovalKind>(() =>
    execConfirmRequest.value !== null ? 'exec' : 'write'
)

/** 写审批展示形态：apply_edit=片段替换；insert_generated current-document=插入预览；其余=文件 diff */
const approvalMode = computed<AiToolApprovalMode>(() => {
    const request = approvalRequest.value
    if (request === null) {
        return 'file'
    }
    if (request.toolId === 'apply_edit') {
        return 'snippet'
    }
    if (request.toolId === 'insert_generated') {
        return request.targetPath === AI_TOOL_CURRENT_DOCUMENT_TARGET ? 'insert' : 'file'
    }
    return 'file'
})

/** 审批框工具名（执行确认优先） */
const approvalToolName = computed(
    () => execConfirmRequest.value?.toolName ?? approvalRequest.value?.toolName ?? ''
)

/** 审批框目标路径（current-document 显示为可读文案） */
const approvalTargetPath = computed(() => {
    const target = approvalRequest.value?.targetPath ?? ''
    if (target === AI_TOOL_CURRENT_DOCUMENT_TARGET) {
        return t('editorUi.aiAgent.approval.currentDocument')
    }
    return target
})

/** 是否新建文件（无现有内容） */
const approvalIsNew = computed(() => approvalRequest.value?.isNew === true)

/** 审批内容字符数（大小提示） */
const approvalContentChars = computed(() => approvalRequest.value?.contentChars ?? 0)

/** 插入位置（insert 模式） */
const approvalPosition = computed(() => approvalRequest.value?.position ?? '')

/** 插入预览内容（insert 模式） */
const approvalPreviewContent = computed(() => approvalRequest.value?.newContent ?? '')

/** 是否由渲染层编辑器事务执行（apply_edit / insert_generated current-document） */
const approvalEditorApply = computed(() => {
    const request = approvalRequest.value
    if (request === null) {
        return false
    }
    return (
        request.toolId === 'apply_edit' ||
        (request.toolId === 'insert_generated' &&
            request.targetPath === AI_TOOL_CURRENT_DOCUMENT_TARGET)
    )
})

/** 空 diff 结果（执行确认 / 插入模式） */
const EMPTY_DIFF: AiToolDiffResult = { lines: [], truncated: false, additions: 0, deletions: 0 }

/** 审批 diff（文件 diff / 片段替换 diff；插入模式为空） */
const approvalDiff = computed<AiToolDiffResult>(() => {
    const request = approvalRequest.value
    if (request === null) {
        return EMPTY_DIFF
    }
    if (request.toolId === 'apply_edit') {
        return buildLineDiff(request.oldText ?? '', request.newText ?? '')
    }
    if (approvalMode.value !== 'file') {
        return EMPTY_DIFF
    }
    return buildLineDiff(request.oldContent ?? '', request.newContent ?? '')
})

/** 执行确认命令原文 */
const execCommand = computed(() => execConfirmRequest.value?.command ?? '')

/** 消息 id 序号（仅渲染层 key，不发往主进程） */
let messageSeq = 0
/** 请求序号：停止/清空后递增，迟到的 transport 响应被丢弃 */
let requestSeq = 0
/** 当前请求的取消控制器（L3 流式实现可消费 signal；“停止”同时做本地取消） */
let activeController: AbortController | null = null
/** 发送前置配置刷新进行中（防止连点/Enter 重复发送） */
let preparingSend = false

/** 复制结果反馈状态 */
type CopyStatus = 'idle' | 'copied' | 'failed'
const copyStatus = ref<CopyStatus>('idle')
let copyStatusTimer: ReturnType<typeof setTimeout> | null = null

// ================================ 模型目录（AI.GET_CONFIG） ================================

/** 模型配置读取状态：loading 初次读取 / ready 已读取 / error 读取失败（降级默认模型） */
type ModelConfigStatus = 'loading' | 'ready' | 'error'
const modelConfigStatus = ref<ModelConfigStatus>('loading')
/** 归一化后的模型目录（读取失败时为 null） */
const modelCatalog = ref<LlmAiModelCatalog | null>(null)

/** 可发送所需的模型状态（unconfigured / loading 时禁用发送；error 降级允许发送） */
type ModelState = 'loading' | 'ready' | 'unconfigured' | 'error'

/** 当前模型状态（下拉占位、提示与发送禁用统一口径） */
const modelState = computed<ModelState>(() => {
    if (modelConfigStatus.value === 'loading') {
        return 'loading'
    }
    if (modelConfigStatus.value === 'error') {
        return 'error'
    }
    const catalog = modelCatalog.value
    return catalog && catalog.enabled && catalog.models.length > 0 ? 'ready' : 'unconfigured'
})

/** 下拉选项：已配置时按配置顺序展示真实模型；其余状态无真实选项（仅占位项） */
const modelOptions = computed<LlmAiModelOption[]>(() =>
    modelState.value === 'ready' ? (modelCatalog.value?.models ?? []) : []
)

/** 无真实选项时的占位文案（不可选） */
const modelPlaceholderText = computed(() => {
    if (modelState.value === 'loading') {
        return t('editorUi.llmWikiPanel.modelLoading')
    }
    if (modelState.value === 'unconfigured') {
        return t('editorUi.llmWikiPanel.modelUnconfigured')
    }
    if (modelState.value === 'error') {
        return t('editorUi.llmWikiPanel.modelFallback')
    }
    return ''
})

/** 下拉是否禁用（只有拿到真实模型列表才可切换） */
const modelSelectDisabled = computed(() => modelState.value !== 'ready')

/** 下拉标题：正常态提示用途；未配置态提示到设置页配置 */
const modelSelectTitle = computed(() =>
    modelState.value === 'unconfigured'
        ? t('editorUi.llmWikiPanel.modelUnconfiguredHint')
        : t('editorUi.llmWikiPanel.modelSelectHint')
)

/** 头部下方可见提示（仅未配置/读取失败时展示；正常态不占位） */
const modelNoteText = computed(() => {
    if (modelState.value === 'unconfigured') {
        return t('editorUi.llmWikiPanel.modelUnconfiguredHint')
    }
    if (modelState.value === 'error') {
        return t('editorUi.llmWikiPanel.modelLoadFailedHint')
    }
    return ''
})

/** 应用配置目录：保持当前选择（若仍存在），否则回落默认模型/首个模型 */
function applyModelCatalog(catalog: LlmAiModelCatalog): void {
    modelCatalog.value = catalog
    modelConfigStatus.value = 'ready'
    const ids = catalog.models.map((model) => model.id)
    if (ids.length === 0) {
        selectedModelId.value = ''
        return
    }
    if (selectedModelId.value.length > 0 && ids.includes(selectedModelId.value)) {
        return
    }
    selectedModelId.value =
        catalog.defaultModelId && ids.includes(catalog.defaultModelId)
            ? catalog.defaultModelId
            : ids[0]
}

/**
 * 读取/刷新模型目录。
 * @param silent 静默刷新（发送前）：读取失败时保留当前目录/选择，不把已可用面板降级为错误态
 */
async function refreshModelCatalog(options: { silent?: boolean } = {}): Promise<void> {
    if (!options.silent) {
        modelConfigStatus.value = 'loading'
    }
    const result = await readLlmAiModelCatalog()
    if (result.status === 'ready') {
        applyModelCatalog(result.catalog)
        return
    }
    // 静默刷新失败（发送前）：保留当前目录与选中模型，发送由主进程兜底 defaultModelId
    if (options.silent) {
        return
    }
    modelCatalog.value = null
    selectedModelId.value = ''
    modelConfigStatus.value = 'error'
}

/** 主进程系统设置广播（设置保存后通用广播；AI 配置随之可能变化）→ 重新读取模型列表 */
function handleSystemSettingUpdate(): void {
    void refreshModelCatalog()
}

/** 是否已订阅系统设置广播（卸载时成对退订） */
let systemSettingSubscribed = false

/** 订阅系统设置广播（缺 ipcRenderer.on 的测试/裁剪环境静默跳过） */
function subscribeSystemSettingUpdate(): void {
    if (typeof window === 'undefined' || systemSettingSubscribed) {
        return
    }
    const ipcRenderer = window.electron?.ipcRenderer
    if (!ipcRenderer || typeof ipcRenderer.on !== 'function') {
        return
    }
    ipcRenderer.on(IPC.SETTING.SYSTEM_SETTING_UPDATE, handleSystemSettingUpdate)
    systemSettingSubscribed = true
}

/** 退订系统设置广播（幂等） */
function unsubscribeSystemSettingUpdate(): void {
    if (!systemSettingSubscribed) {
        return
    }
    systemSettingSubscribed = false
    if (typeof window === 'undefined') {
        return
    }
    const ipcRenderer = window.electron?.ipcRenderer
    if (!ipcRenderer || typeof ipcRenderer.removeListener !== 'function') {
        return
    }
    ipcRenderer.removeListener(IPC.SETTING.SYSTEM_SETTING_UPDATE, handleSystemSettingUpdate)
}

/** 当前文档名（trim 后展示；空 = 无上下文） */
const documentNameText = computed(() => (props.documentName ?? '').trim())

/** 当前选中文本（trim 后展示） */
const selectionText = computed(() => (props.selectionText ?? '').trim())

/** 选中文本预览：压缩空白并截断，避免长选区撑破 chips */
const selectionPreview = computed(() => {
    const normalized = selectionText.value.replace(/\s+/g, ' ')
    return normalized.length > 40 ? `${normalized.slice(0, 40)}…` : normalized
})

/** 是否存在可展示的上下文引用 */
const hasContext = computed(
    () => documentNameText.value.length > 0 || selectionText.value.length > 0
)

/**
 * 是否可发送：有非空输入、当前没有进行中的请求，且模型配置已就绪。
 * 读取中/未配置（AI 未启用或无模型）时禁用发送，避免发出必然失败的请求。
 */
const canSend = computed(
    () =>
        inputValue.value.trim().length > 0 &&
        !isStreaming.value &&
        modelState.value !== 'loading' &&
        modelState.value !== 'unconfigured'
)

/** 输入区底部状态文案：优先展示复制结果，否则展示快捷键提示 */
const statusText = computed(() => {
    if (copyStatus.value === 'copied') {
        return t('editorUi.llmWikiPanel.copied')
    }
    if (copyStatus.value === 'failed') {
        return t('editorUi.llmWikiPanel.copyFailed')
    }
    return t('editorUi.llmWikiPanel.inputHint')
})

/** 解析本次使用的 transport（props > provide > 占位默认） */
function resolveTransport(): LlmAiTransport {
    return props.transport ?? injectedTransport ?? placeholderLlmAiTransport
}

/** 构造一条消息（id 仅用于列表 key） */
function createMessage(role: LlmAiMessage['role'], content: string): LlmAiMessage {
    messageSeq += 1
    return { id: `llm-ai-message-${messageSeq}`, role, content }
}

/* ================================ Agent（1.5.8 Wave 1） ================================ */

/**
 * 当前工作区模式（真实运行时配置，与布局层共享同一单例真源）。
 *
 * 传统模式下 AI 面板同样可用（右侧边栏入口按需打开），因此 Agent 上下文不能再硬编码
 * `'llm-wiki'`：主进程按真实模式决定 raw/ 只读、写工具可用范围等策略，硬编码会让传统
 * 模式下的请求被误判为 LLM Wiki 模式。`useWorkspaceMode()` 只读取已同步的运行时状态，
 * 不额外触发配置读取 IPC，也不新增状态副本。
 */
const { workspaceMode } = useWorkspaceMode()

/**
 * 收集 Agent 上下文：当前文档路径 + 实时正文（截断）+ 工作区模式。
 *
 * - 文档路径来自 `llmWikiEditorContext`（编辑器侧维护，只读消费）；
 * - 正文经既有内容桥 `readActiveMarkdownContent()` 读取（Monaco 实时内容优先）；
 * - 工作区模式取真实运行时值（`useWorkspaceMode().workspaceMode`，不硬编码）；
 * - 读取失败/编辑器不可用时降级为「仅路径」上下文，**不阻断发送**。
 */
async function collectAgentContext(): Promise<LlmAiAgentRequestContext> {
    const context: LlmAiAgentRequestContext = { workspaceMode: workspaceMode.value }
    const documentPath = llmWikiEditorContext.documentPath
    if (documentPath.length === 0) {
        return context
    }
    context.documentPath = documentPath
    try {
        const snapshot = await readActiveMarkdownContent()
        if (snapshot.content.length > 0) {
            context.documentContent = snapshot.content.slice(0, AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS)
        }
    } catch (error) {
        logger.warn('[LLM AI] 读取当前文档内容失败，Agent 上下文降级为仅路径：', error)
    }
    return context
}

/** 把「运行中」轨迹条目标记为已停止（取消/超时/上限/卸载时） */
function markRunningTraceStopped(): void {
    toolTrace.value = toolTrace.value.map((entry) =>
        entry.status === 'running' ? { ...entry, status: 'stopped' } : entry
    )
}

/**
 * 消费 Agent Loop 事件 → 更新工具轨迹与提示。
 *
 * 所有事件先按请求序号过滤：停止/清空后迟到的 Agent 事件一律丢弃（与回复丢弃同口径）。
 */
function applyAgentEvent(event: LlmAiAgentEvent, seq: number): void {
    if (seq !== requestSeq) {
        return
    }
    switch (event.type) {
        case 'step':
            return
        case 'tool-call-start':
            toolTrace.value = [
                ...toolTrace.value,
                {
                    id: event.toolCallId,
                    step: event.step,
                    toolId: event.toolId,
                    toolName: event.toolName,
                    status: 'running',
                    argumentSummary: event.argumentSummary,
                    argumentsText: event.argumentsText,
                    resultSummary: '',
                    resultDetail: '',
                    ...(event.permission ? { permission: event.permission } : {})
                }
            ]
            return
        case 'tool-call-result':
            toolTrace.value = toolTrace.value.map((entry) =>
                entry.id === event.toolCallId
                    ? {
                          ...entry,
                          toolId: event.toolId,
                          toolName: event.toolName,
                          // Wave 2：用户拒绝/取消显示「已拒绝」，其余按成功/失败
                          status: event.rejected ? 'rejected' : event.ok ? 'done' : 'failed',
                          resultSummary: event.resultSummary,
                          resultDetail: event.resultDetail,
                          durationMs: event.durationMs,
                          ...(event.error ? { error: event.error } : {}),
                          ...(event.code ? { code: event.code } : {}),
                          ...(event.permission ? { permission: event.permission } : {}),
                          ...(event.rejected ? { rejected: true } : {})
                      }
                    : entry
            )
            return
        case 'notice':
            agentNotice.value = event.message
            return
        case 'error':
            logger.warn('[LLM AI] Agent 循环错误：', event.message)
            agentNotice.value = event.message
            return
        case 'done':
            // 非正常结束（步数上限/超时/重复/取消）时把仍在运行的条目标记为已停止
            if (event.stoppedReason !== 'done' && event.stoppedReason !== 'fallback') {
                markRunningTraceStopped()
            }
            return
        default:
            return
    }
}

/* ================================ Wave 2：审批矩阵回调 ================================ */

/**
 * 处理写工具审批请求（Agent Loop 调用）：打开 diff 审批框并等待用户决策。
 *
 * 同一时刻只处理一个审批；重复请求按「拒绝」返回（防御模型同轮多写导致 UI 状态错乱）。
 */
function handleToolApprovalRequest(
    request: LlmAiToolApprovalRequest
): Promise<LlmAiToolApprovalDecision> {
    return new Promise<LlmAiToolApprovalDecision>((resolve) => {
        if (pendingApprovalResolve !== null || pendingExecConfirmResolve !== null) {
            resolve('rejected')
            return
        }
        pendingApprovalResolve = resolve
        approvalRequest.value = request
    })
}

/** 处理执行类命令确认请求（Agent Loop 调用）：打开确认框并等待用户确认 */
function handleExecConfirmRequest(request: LlmAiExecConfirmRequest): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
        if (pendingExecConfirmResolve !== null || pendingApprovalResolve !== null) {
            resolve(false)
            return
        }
        pendingExecConfirmResolve = resolve
        execConfirmRequest.value = request
    })
}

/** 关闭审批框并 resolve（写审批：approved/rejected） */
function finishToolApproval(decision: LlmAiToolApprovalDecision): void {
    const resolve = pendingApprovalResolve
    pendingApprovalResolve = null
    approvalRequest.value = null
    resolve?.(decision)
}

/** 关闭确认框并 resolve（执行确认：true/false） */
function finishExecConfirm(confirmed: boolean): void {
    const resolve = pendingExecConfirmResolve
    pendingExecConfirmResolve = null
    execConfirmRequest.value = null
    resolve?.(confirmed)
}

/** 审批框「应用 / 执行」：按当前模式 resolve */
function handleApprovalDialogConfirm(): void {
    if (execConfirmRequest.value !== null) {
        finishExecConfirm(true)
        return
    }
    finishToolApproval('approved')
}

/** 审批框「拒绝 / 取消」：按当前模式 resolve（关闭 = 不放行） */
function handleApprovalDialogCancel(): void {
    if (execConfirmRequest.value !== null) {
        finishExecConfirm(false)
        return
    }
    finishToolApproval('rejected')
}

/** 停止/卸载时取消所有待审批请求（拒绝/取消，避免 Agent Loop 悬挂） */
function cancelPendingApprovals(): void {
    if (pendingApprovalResolve !== null) {
        finishToolApproval('rejected')
    }
    if (pendingExecConfirmResolve !== null) {
        finishExecConfirm(false)
    }
    // 1.5.8 Wave 3：外部工具确认（MCP/文件工具/建议模式）一并拒绝
    if (pendingExternalConfirmResolve !== null) {
        finishExternalConfirm(false)
    }
}

/** 打开 AI 操作历史对话框 */
function openHistory(): void {
    historyVisible.value = true
}

/**
 * 渲染层编辑器执行器（apply_edit / insert_generated current-document）：
 * 通过 Monaco 编辑事务（可撤销）应用，不写盘、不改主进程状态。
 */
async function handleEditorExecution(call: {
    toolId: string
    input: Record<string, unknown>
}): Promise<LlmAiEditorExecutionResult> {
    try {
        return executeEditorTool(call.toolId, call.input, {
            editor: getActiveEditor(),
            currentDocumentPath: llmWikiEditorContext.documentPath
        })
    } catch (error) {
        logger.warn('[LLM AI] 编辑器写工具执行失败：', error)
        return {
            ok: false,
            code: 'EDITOR_FAILED',
            error: t('editorUi.aiAgent.approval.editorUnavailable')
        }
    }
}

/**
 * 执行类工具执行器（run_terminal_command）：打开用户可见终端面板并在其中执行命令，
 * 累积输出后回填模型。失败返回可读错误（不隐形执行、不抛异常）。
 */
async function handleTerminalExecution(command: string): Promise<LlmAiTerminalExecutionResult> {
    try {
        return await runTerminalCommand(command)
    } catch (error) {
        logger.warn('[LLM AI] 终端命令执行失败：', error)
        return {
            ok: false,
            code: 'TERMINAL_UNAVAILABLE',
            error: t('editorUi.aiAgent.approval.terminalUnavailable')
        }
    }
}

// ================================ 发送 / 停止 ================================

/** 发送当前输入（Enter 或发送按钮触发） */
async function handleSend(): Promise<void> {
    if (!canSend.value || preparingSend) {
        return
    }
    preparingSend = true
    try {
        // 发送前静默刷新模型配置：设置页新增/切换模型后无需重启即可生效。
        // 读取失败保留当前选择（降级由主进程使用 defaultModelId）。
        await refreshModelCatalog({ silent: true })
        // 刷新后若变为「读取中 / 未配置」，本次发送作废（输入保留在输入框，便于配置后重试）
        if (!canSend.value) {
            return
        }
        const message = inputValue.value.trim()
        if (message.length === 0) {
            return
        }
        // 先追加用户消息并清空输入（失败时也保留用户已发送内容，便于重试）
        messages.value = [...messages.value, createMessage('user', message)]
        inputValue.value = ''
        isStreaming.value = true
        copyStatus.value = 'idle'
        // 1.5.8 Wave 1：新一轮对话重置工具轨迹与循环提示
        toolTrace.value = []
        agentNotice.value = ''
        requestSeq += 1
        const seq = requestSeq
        activeController = typeof AbortController === 'function' ? new AbortController() : null
        const controller = activeController
        try {
            const transport = resolveTransport()
            // 1.5.8 Wave 3：刷新 MCP 工具目录并注入运行期钩子（失败不影响普通对话）
            await refreshMcpToolCatalog()
            applyAgentRuntimeHooks()
            // Agent 上下文（当前文档路径/正文快照）：读取失败降级为仅路径，不阻断发送
            const agentContext = await collectAgentContext()
            const reply = await transport({
                message,
                // 仅在拿到真实模型 id 时下发；配置读取失败降级时省略（主进程用 defaultModelId）
                ...(selectedModelId.value.length > 0 ? { modelId: selectedModelId.value } : {}),
                history: messages.value.slice(),
                context: {
                    documentName: documentNameText.value,
                    selectionText: selectionText.value
                },
                ...(controller ? { signal: controller.signal } : {}),
                // 1.5.8 Wave 1：携带事件回调 → transport 走 Agent Loop（AI.CHAT_WITH_TOOLS +
                // AI.EXECUTE_TOOL），工具调用/进度事件实时更新轨迹 UI
                onAgentEvent: (event) => applyAgentEvent(event, seq),
                agentContext,
                // 1.5.8 Wave 2：审批矩阵回调（写工具 diff 审批 / 命令确认）与渲染层执行器
                //（编辑器事务 / 用户可见终端）——由 transport 原样转交 Agent Loop
                requestToolApproval: handleToolApprovalRequest,
                requestExecConfirm: handleExecConfirmRequest,
                editorExecutor: handleEditorExecution,
                terminalExecutor: handleTerminalExecution
            })
            // 已被「停止/清空」作废：丢弃迟到响应
            if (seq !== requestSeq) {
                return
            }
            const replyText = typeof reply === 'string' ? reply.trim() : ''
            if (replyText.length === 0) {
                // Agent 循环以提示结束（步数上限/超时/重复调用/取消）时，提示区已给出可读原因，
                // 不再追加「AI 未返回内容」气泡；普通空回复仍给出空回复提示。
                if (agentNotice.value.length === 0) {
                    messages.value = [
                        ...messages.value,
                        createMessage('assistant', t('editorUi.llmWikiPanel.emptyReply'))
                    ]
                }
            } else {
                messages.value = [...messages.value, createMessage('assistant', replyText)]
            }
        } catch (error) {
            if (seq !== requestSeq) {
                return
            }
            logger.error('[LLM AI] 请求 AI 回复失败：', error)
            messages.value = [
                ...messages.value,
                createMessage('assistant', t('editorUi.llmWikiPanel.transportError'))
            ]
        } finally {
            if (seq === requestSeq) {
                isStreaming.value = false
                activeController = null
            }
        }
    } finally {
        preparingSend = false
    }
}

/** 停止生成：本地作废响应 + 中止信号（transport 是否消费 signal 由实现决定） */
function handleStop(): void {
    if (!isStreaming.value) {
        return
    }
    requestSeq += 1
    isStreaming.value = false
    activeController?.abort()
    activeController = null
    // 1.5.8 Wave 2：取消待审批/待确认请求（Agent Loop 收到拒绝/取消后按取消结束）
    cancelPendingApprovals()
    // 1.5.8 Wave 1：把仍在运行的工具调用标记为已停止，并给出可读提示
    markRunningTraceStopped()
    if (agentNotice.value.length === 0) {
        agentNotice.value = t('editorUi.aiAgent.notice.canceled')
    }
}

/** 清空对话（进行中请求一并作废；工具轨迹与循环提示同步清空） */
function handleClear(): void {
    handleStop()
    messages.value = []
    toolTrace.value = []
    agentNotice.value = ''
    copyStatus.value = 'idle'
    clearCopyStatusTimer()
}

// ================================ 结果操作 ================================

/** 复制指定回复到剪贴板（失败记日志并在状态区可见提示） */
async function handleCopy(content: string): Promise<void> {
    try {
        const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
        if (!clipboard || typeof clipboard.writeText !== 'function') {
            throw new Error('clipboard unavailable')
        }
        await clipboard.writeText(content)
        copyStatus.value = 'copied'
    } catch (error) {
        logger.warn('[LLM AI] 复制 AI 回复失败：', error)
        copyStatus.value = 'failed'
    }
    clearCopyStatusTimer()
    copyStatusTimer = setTimeout(() => {
        copyStatusTimer = null
        copyStatus.value = 'idle'
    }, 1600)
}

function clearCopyStatusTimer(): void {
    if (copyStatusTimer !== null) {
        clearTimeout(copyStatusTimer)
        copyStatusTimer = null
    }
}

// ================================ 键盘交互 ================================

/**
 * 输入框键盘：
 * - Enter 发送、Shift+Enter 换行；组合输入（IME）期间的 Enter 不发送；
 * - 带 Ctrl/Alt/Meta 的 Enter 保留给后续快捷键，不在本批次拦截。
 */
function handleComposerKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) {
        return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
        return
    }
    event.preventDefault()
    void handleSend()
}

/** 面板从折叠恢复展开时重新读取模型配置（设置页保存后用户回到对话入口） */
watch(
    () => props.collapsed,
    (collapsed) => {
        if (!collapsed) {
            void refreshModelCatalog()
        }
    }
)

/**
 * 系统设置对话框关闭时重新读取模型配置。
 * AI 助手配置页的模型增删改经 `AI.SAVE_CONFIG` 保存且不广播系统设置更新，因此把
 * 「设置对话框由打开 → 关闭」作为用户可能改过 AI 配置的刷新信号（无需轮询/新 IPC）。
 */
const configStore = getConfigStore()
watch(
    () => configStore.dialogs.systemSettings.visible,
    (visible) => {
        if (!visible) {
            void refreshModelCatalog()
        }
    }
)

onMounted(() => {
    // 首帧读取模型目录（失败降级为默认模型，不阻断面板使用）
    void refreshModelCatalog()
    subscribeSystemSettingUpdate()
})

onBeforeUnmount(() => {
    clearCopyStatusTimer()
    // 组件卸载（退出 LLM Wiki 模式）时作废进行中的请求并中止
    requestSeq += 1
    activeController?.abort()
    activeController = null
    // 1.5.8 Wave 2：卸载时取消待审批/待确认请求，关闭审批框与历史面板（不残留 Teleport 内容）
    cancelPendingApprovals()
    historyVisible.value = false
    // 1.5.8 Wave 3：清除运行期钩子（MCP 目录/外部确认/文件执行器），避免面板卸载后仍被引用
    setLlmAiAgentRuntimeHooks({})
    unsubscribeSystemSettingUpdate()
})
</script>

<style scoped>
.llm-ai-panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    box-sizing: border-box;
    /* 容器查询：面板宽度由 WorkSpace 分隔条拖拽决定（与窗口宽度无关） */
    container-type: inline-size;
    color: var(--ui-text, var(--theme-text-color));
}

/* ---------------- 头部：标题 / 模型选择 / 清空 / 折叠 ---------------- */
.llm-ai-panel-header {
    display: flex;
    flex: 0 0 auto;
    gap: 8px;
    align-items: center;
    padding: 6px var(--ui-pad, 12px);
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

.llm-ai-panel-title {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: var(--ui-font-size, 13px);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.llm-ai-panel-model {
    display: flex;
    flex: 0 1 auto;
    gap: 4px;
    align-items: center;
    min-width: 0;
}

.llm-ai-panel-model-label {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    white-space: nowrap;
}

.llm-ai-panel-model-select {
    max-width: 132px;
    height: var(--ui-row-height, 28px);
    padding: 0 4px;
    font-family: inherit;
    font-size: 12px;
    color: var(--ui-text, var(--theme-text-color));
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-panel-model-select:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

/* 模型未配置 / 读取中 / 读取失败的可见提示行（正常态不渲染，零占位） */
.llm-ai-panel-model-note {
    flex: 0 0 auto;
    margin: 0;
    padding: 6px var(--ui-pad, 12px);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    background: var(--ui-accent-soft, var(--theme-hover-background));
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

/* 1.5.8 Wave 1：Agent 循环提示行（步数上限/超时/取消/重复调用/降级），非模态可读提示 */
.llm-ai-panel-agent-note {
    flex: 0 0 auto;
    margin: 0;
    padding: 6px var(--ui-pad, 12px);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    background: var(--ui-accent-soft, var(--theme-hover-background));
    border-top: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

/* 窄面板（拖动分隔条把面板拖窄，1.5.7 体验微调后可一直拖到 0）时收起「模型」文字标签，
   给下拉与图标按钮让位 */
@container (max-width: 300px) {
    .llm-ai-panel-model-label {
        display: none;
    }
}

.llm-ai-panel-icon-btn {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    font-family: inherit;
    font-size: 14px;
    line-height: 1;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    cursor: pointer;
    background: transparent;
    border: var(--ui-hairline-width, 1px) solid transparent;
    border-radius: var(--ui-radius-sm, 2px);
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

.llm-ai-panel-icon-btn svg {
    width: 16px;
    height: 16px;
}

.llm-ai-panel-icon-btn:hover:not(:disabled) {
    color: var(--ui-text, var(--theme-text-color));
    background: var(--ui-accent-soft, var(--theme-hover-background));
}

.llm-ai-panel-icon-btn:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.llm-ai-panel-icon-btn:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

/* ---------------- 上下文引用 ---------------- */
.llm-ai-panel-context {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    padding: 8px var(--ui-pad, 12px);
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

.llm-ai-panel-context-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.llm-ai-panel-context-empty {
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-tertiary, var(--theme-secondary-text-color));
}

.llm-ai-context-chip {
    display: inline-flex;
    gap: 4px;
    align-items: center;
    max-width: 100%;
    padding: 4px 8px;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.4;
    background: var(--ui-accent-soft, var(--theme-hover-background));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-context-chip-kind {
    flex: 0 0 auto;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.llm-ai-context-chip-value {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--ui-text, var(--theme-text-color));
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---------------- 输入区 ---------------- */
.llm-ai-panel-composer {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 8px;
    padding: var(--ui-pad, 12px);
    border-top: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

.llm-ai-panel-input {
    box-sizing: border-box;
    width: 100%;
    min-height: 72px;
    padding: 8px 12px;
    font-family: inherit;
    font-size: var(--ui-font-size, 13px);
    line-height: 1.6;
    color: var(--ui-text, var(--theme-text-color));
    resize: vertical;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-panel-input::placeholder {
    color: var(--ui-text-tertiary, var(--theme-secondary-text-color));
}

.llm-ai-panel-input:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.llm-ai-panel-composer-footer {
    display: flex;
    gap: 8px;
    align-items: center;
}

.llm-ai-panel-status {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    text-overflow: ellipsis;
    white-space: nowrap;
}

.llm-ai-panel-btn {
    flex: 0 0 auto;
    min-height: var(--ui-row-height, 28px);
    padding: 4px 16px;
    font-family: inherit;
    font-size: 12px;
    color: var(--ui-text, var(--theme-text-color));
    cursor: pointer;
    background: var(--ui-accent-soft, var(--theme-hover-background));
    border: var(--ui-hairline-width, 1px) solid var(--ui-accent, var(--theme-accent-color));
    border-radius: var(--ui-radius-sm, 2px);
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        opacity var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

.llm-ai-panel-btn:hover:not(:disabled) {
    background: var(--ui-accent-soft, var(--theme-hover-background));
    opacity: 0.85;
}

.llm-ai-panel-btn:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.llm-ai-panel-btn:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

/* 窄面板：头部换行，避免模型选择/按钮溢出 */
@media (max-width: 1100px) {
    .llm-ai-panel-header {
        flex-wrap: wrap;
    }

    .llm-ai-panel-title {
        flex: 1 1 100%;
    }
}

/* ============================================================================
 * 1.5.8 Wave 3：外部工具确认框（MCP 工具 / 插件文件工具 / 降级建议模式）
 * ========================================================================== */
.ai-external-confirm {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--ui-pad, 12px);
    color: var(--ui-text, var(--theme-text-color));
}

.ai-external-confirm-tool {
    display: flex;
    gap: 8px;
    align-items: baseline;
    margin: 0;
    font-size: 13px;
}

.ai-external-confirm-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-external-confirm-name {
    font-weight: 600;
    color: var(--ui-text, var(--theme-text-color));
}

.ai-external-confirm-details {
    max-height: 160px;
    margin: 0;
    padding: 8px;
    overflow: auto;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 11px;
    line-height: 1.5;
    color: var(--ui-text, var(--theme-text-color));
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-external-confirm-warning {
    margin: 0;
    padding: 6px 8px;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.5;
    color: var(--ui-danger, var(--theme-danger-color));
    background: color-mix(in srgb, var(--ui-danger, var(--theme-danger-color)) 12%, transparent);
    border: var(--ui-hairline-width, 1px) solid var(--ui-danger, var(--theme-danger-color));
    border-radius: var(--ui-radius-sm, 2px);
}
</style>

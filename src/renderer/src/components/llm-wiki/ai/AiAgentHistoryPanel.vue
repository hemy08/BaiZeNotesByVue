<template>
    <BaseDialog
        :visible="visible"
        :title="t('editorUi.aiAgent.history.title')"
        width-size="medium"
        @close="emit('close')"
    >
        <div class="ai-agent-history" data-testid="ai-agent-history">
            <div class="ai-agent-history-toolbar">
                <span class="ai-agent-history-count" role="status" aria-live="polite">
                    {{ t('editorUi.aiAgent.history.count', { count: actions.length }) }}
                </span>
                <button
                    type="button"
                    class="dialog-btn dialog-btn--secondary ai-agent-history-refresh"
                    data-testid="ai-agent-history-refresh"
                    :disabled="status === 'loading' || rollingBackId !== ''"
                    @click="load"
                >
                    {{ t('editorUi.aiAgent.history.refresh') }}
                </button>
            </div>

            <p
                v-if="noticeText"
                class="ai-agent-history-notice"
                :data-status="noticeKind"
                role="status"
                aria-live="polite"
                data-testid="ai-agent-history-notice"
            >
                {{ noticeText }}
            </p>

            <p v-if="status === 'loading'" class="ai-agent-history-empty" role="status">
                {{ t('editorUi.aiAgent.history.loading') }}
            </p>
            <p
                v-else-if="status === 'error'"
                class="ai-agent-history-empty ai-agent-history-empty--error"
                role="alert"
                data-testid="ai-agent-history-error"
            >
                {{ t('editorUi.aiAgent.history.loadFailed') }}
            </p>
            <p
                v-else-if="actions.length === 0"
                class="ai-agent-history-empty"
                data-testid="ai-agent-history-empty"
            >
                {{ t('editorUi.aiAgent.history.empty') }}
            </p>

            <ul v-else class="ai-agent-history-list" data-testid="ai-agent-history-list">
                <li
                    v-for="action in actions"
                    :key="action.actionId"
                    class="ai-agent-history-item"
                    :data-tool-id="action.toolId"
                    :data-rolled-back="action.rolledBack ? 'true' : 'false'"
                >
                    <div class="ai-agent-history-item-row">
                        <span class="ai-agent-history-time">{{ formatTime(action.ts) }}</span>
                        <span class="ai-agent-history-tool">{{ toolName(action.toolId) }}</span>
                        <span
                            class="ai-agent-history-kind"
                            :data-kind="action.kind"
                            data-testid="ai-agent-history-kind"
                        >
                            {{
                                action.kind === 'created'
                                    ? t('editorUi.aiAgent.history.kindCreated')
                                    : t('editorUi.aiAgent.history.kindUpdated')
                            }}
                        </span>
                        <span v-if="action.rolledBack" class="ai-agent-history-rolled-back">
                            {{ t('editorUi.aiAgent.history.rolledBack') }}
                        </span>
                    </div>
                    <div class="ai-agent-history-item-row">
                        <code class="ai-agent-history-target">{{ action.target }}</code>
                        <span class="ai-agent-history-bytes">
                            {{ t('editorUi.aiAgent.history.size', { bytes: action.bytes }) }}
                        </span>
                    </div>
                    <div class="ai-agent-history-actions">
                        <template v-if="confirmingActionId === action.actionId">
                            <span class="ai-agent-history-confirm-hint">
                                {{ t('editorUi.aiAgent.history.confirmHint') }}
                            </span>
                            <button
                                type="button"
                                class="dialog-btn dialog-btn--secondary"
                                data-testid="ai-agent-history-confirm-cancel"
                                :disabled="rollingBackId !== ''"
                                @click="cancelRollback"
                            >
                                {{ t('editorUi.aiAgent.history.cancel') }}
                            </button>
                            <button
                                type="button"
                                class="dialog-btn dialog-btn--primary ai-agent-history-confirm"
                                data-testid="ai-agent-history-confirm"
                                :disabled="rollingBackId !== ''"
                                @click="executeRollback(action.actionId)"
                            >
                                {{ t('editorUi.aiAgent.history.confirmRollback') }}
                            </button>
                        </template>
                        <button
                            v-else
                            type="button"
                            class="dialog-btn dialog-btn--secondary ai-agent-history-rollback"
                            data-testid="ai-agent-history-rollback"
                            :disabled="
                                !action.rollbackable || action.rolledBack || rollingBackId !== ''
                            "
                            @click="requestRollback(action.actionId)"
                        >
                            {{ t('editorUi.aiAgent.history.rollback') }}
                        </button>
                    </div>
                </li>
            </ul>
        </div>

        <template #footer>
            <button
                type="button"
                class="dialog-btn dialog-btn--secondary ai-agent-history-close"
                data-testid="ai-agent-history-close"
                @click="emit('close')"
            >
                {{ t('common.close') }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 1.5.8 Wave 2：AI 操作历史与回滚面板（D1 差异化「可信 AI 工作台」）。
 *
 * ## 职责
 * - 打开时经 `AI.QUERY_AGENT_HISTORY` 拉取最近写操作（时间/工具/目标/大小/类型/状态）；
 * - 每项提供「撤销」按钮：点击后先内联二次确认，再经 `AI.ROLLBACK_AGENT_ACTION` 恢复
 *   写前快照 / 删除新建文件；成功后刷新列表并给出可读提示；
 * - 已撤销 / 不可撤销（快照被清理）的条目不提供撤销。
 *
 * ## 边界
 * - 只经两个既有 IPC 通道读写；不直接访问文件系统；
 * - `invoke` 可注入（单测注入替身，不依赖 Electron）；
 * - 失败一律以可读提示展示（不抛异常）；
 * - 关闭/重开时重置内联确认态，避免误操作。
 */
import { ref, watch } from 'vue'
import type { PropType } from 'vue'
import type {
    AiAgentHistoryAction,
    AiQueryAgentHistoryResult,
    AiRollbackAgentActionResult
} from '../../../../../shared/types/ai'
import { AI_AGENT_HISTORY_DEFAULT_LIMIT } from '../../../../../shared/constants/ai/ai-tools'
import { IPC } from '../../../../../shared/ipc-channels'
import { t } from '../../../common/i18n'
import BaseDialog from '../../dialogs/BaseDialog.vue'

/** 可注入的受限 IPC invoke 签名（缺省取 preload 桥） */
type HistoryInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>

const props = defineProps({
    /** 显隐（父组件控制） */
    visible: {
        type: Boolean,
        default: false
    },
    /** 查询条数上限（缺省 20；主进程再钳制 1..100） */
    limit: {
        type: Number,
        default: AI_AGENT_HISTORY_DEFAULT_LIMIT
    },
    /** IPC 调用注入（单测；缺省 window.electron.ipcRenderer.invoke） */
    invoke: {
        type: Function as PropType<HistoryInvoke>,
        default: undefined
    }
})

const emit = defineEmits<{
    (e: 'close'): void
}>()

/** 加载状态 */
type HistoryStatus = 'idle' | 'loading' | 'ready' | 'error'
const status = ref<HistoryStatus>('idle')
const actions = ref<AiAgentHistoryAction[]>([])
/** 内联二次确认中的操作 id（空 = 无） */
const confirmingActionId = ref('')
/** 撤销进行中的操作 id（空 = 无；禁用按钮防连点） */
const rollingBackId = ref('')
/** 操作结果提示（success / error） */
const noticeKind = ref<'success' | 'error'>('success')
const noticeText = ref('')

/** 解析受限 invoke（props 注入优先；缺省 preload 受限桥） */
function resolveBridgeIpc(): {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
} | null {
    if (typeof window === 'undefined') {
        return null
    }
    const ipc = window.electron?.ipcRenderer
    if (!ipc || typeof ipc.invoke !== 'function') {
        return null
    }
    return { invoke: ipc.invoke.bind(ipc) }
}

/**
 * 查询历史通道调用：注入优先；生产路径显式走受限 `ipcRenderer.invoke`
 * （保留字面量通道形态，便于静态白名单/契约门禁识别真实调用点）。
 */
function invokeHistoryQuery(payload: unknown): Promise<unknown> {
    if (props.invoke) {
        return props.invoke(IPC.AI.QUERY_AGENT_HISTORY, payload)
    }
    const ipc = typeof window === 'undefined' ? undefined : window.electron?.ipcRenderer
    if (!ipc || typeof ipc.invoke !== 'function') {
        return Promise.reject(new Error('ipc unavailable'))
    }
    return ipc.invoke(IPC.AI.QUERY_AGENT_HISTORY, payload)
}

/** 撤销通道调用（同上：注入优先，生产路径显式受限 invoke） */
function invokeRollback(payload: unknown): Promise<unknown> {
    if (props.invoke) {
        return props.invoke(IPC.AI.ROLLBACK_AGENT_ACTION, payload)
    }
    const ipc = typeof window === 'undefined' ? undefined : window.electron?.ipcRenderer
    if (!ipc || typeof ipc.invoke !== 'function') {
        return Promise.reject(new Error('ipc unavailable'))
    }
    return ipc.invoke(IPC.AI.ROLLBACK_AGENT_ACTION, payload)
}

/** 工具显示名（i18n；未知工具回退 id） */
function toolName(toolId: string): string {
    const key = `editorUi.aiAgent.tools.${toolId}.name`
    const translated = t(key)
    return translated === key ? toolId : translated
}

/** 时间展示（本地化；空/非法时间回退原始文本） */
function formatTime(ts: string): string {
    if (typeof ts !== 'string' || ts.length === 0) {
        return ''
    }
    const date = new Date(ts)
    if (Number.isNaN(date.getTime())) {
        return ts
    }
    return date.toLocaleString()
}

/** 历史加载：查询 → 列表/空态/错误态 */
async function load(): Promise<void> {
    const bridge = props.invoke !== undefined ? null : resolveBridgeIpc()
    if (props.invoke === undefined && bridge === null) {
        status.value = 'error'
        noticeKind.value = 'error'
        noticeText.value = t('editorUi.aiAgent.history.ipcUnavailable')
        return
    }
    status.value = 'loading'
    noticeText.value = ''
    confirmingActionId.value = ''
    try {
        const result = (await invokeHistoryQuery({
            limit: props.limit
        })) as AiQueryAgentHistoryResult
        if (!result || typeof result !== 'object' || result.ok !== true) {
            status.value = 'error'
            return
        }
        actions.value = Array.isArray(result.actions) ? result.actions : []
        status.value = 'ready'
    } catch {
        status.value = 'error'
    }
}

/** 请求撤销（第一次点击进入内联确认） */
function requestRollback(actionId: string): void {
    if (rollingBackId.value !== '') {
        return
    }
    noticeText.value = ''
    confirmingActionId.value = actionId
}

/** 取消内联确认 */
function cancelRollback(): void {
    confirmingActionId.value = ''
}

/** 撤销失败错误码 → 可读提示 */
function rollbackErrorText(code: string): string {
    switch (code) {
        case 'ACTION_NOT_FOUND':
            return t('editorUi.aiAgent.history.errorActionNotFound')
        case 'ACTION_NOT_ROLLBACKABLE':
            return t('editorUi.aiAgent.history.errorNotRollbackable')
        case 'SNAPSHOT_MISSING':
            return t('editorUi.aiAgent.history.errorSnapshotMissing')
        case 'TARGET_NOT_ALLOWED':
            return t('editorUi.aiAgent.history.errorTargetNotAllowed')
        case 'NO_WORKSPACE':
            return t('editorUi.aiAgent.history.errorNoWorkspace')
        default:
            return t('editorUi.aiAgent.history.errorRollbackFailed')
    }
}

/** 执行撤销（二次确认后）：成功刷新列表并提示 */
async function executeRollback(actionId: string): Promise<void> {
    if (rollingBackId.value !== '') {
        return
    }
    rollingBackId.value = actionId
    confirmingActionId.value = ''
    try {
        const result = (await invokeRollback({
            actionId
        })) as AiRollbackAgentActionResult
        if (result && typeof result === 'object' && result.ok === true) {
            const successText = t('editorUi.aiAgent.history.rollbackSuccess', {
                target: result.target
            })
            // 先刷新列表（load 会清空旧提示），再写入成功提示
            await load()
            noticeKind.value = 'success'
            noticeText.value = successText
            return
        }
        noticeKind.value = 'error'
        noticeText.value = rollbackErrorText(
            result && typeof result === 'object' && typeof result.code === 'string'
                ? result.code
                : 'ROLLBACK_FAILED'
        )
    } catch {
        noticeKind.value = 'error'
        noticeText.value = t('editorUi.aiAgent.history.errorRollbackFailed')
    } finally {
        rollingBackId.value = ''
    }
}

/** 打开时加载；关闭时重置内联确认态（避免下次打开残留） */
watch(
    () => props.visible,
    (visible) => {
        if (visible) {
            void load()
            return
        }
        confirmingActionId.value = ''
        rollingBackId.value = ''
    },
    // immediate：父组件以 v-show/v-if 复用时首帧即打开的场景也要加载
    { immediate: true }
)
</script>

<style scoped>
.ai-agent-history {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--ui-pad, 12px);
    color: var(--ui-text, var(--theme-text-color));
}

.ai-agent-history-toolbar {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
}

.ai-agent-history-count {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-agent-history-notice {
    margin: 0;
    padding: 6px 8px;
    font-size: 12px;
    line-height: 1.5;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-agent-history-notice[data-status='success'] {
    color: var(--ui-success, var(--theme-success-color, var(--theme-accent-color)));
}

.ai-agent-history-notice[data-status='error'] {
    color: var(--ui-danger, var(--theme-danger-color, var(--theme-accent-color)));
}

.ai-agent-history-empty {
    margin: 0;
    padding: 16px 8px;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    text-align: center;
}

.ai-agent-history-empty--error {
    color: var(--ui-danger, var(--theme-danger-color, var(--theme-accent-color)));
}

.ai-agent-history-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 420px;
    padding: 0;
    margin: 0;
    overflow-y: auto;
    list-style: none;
}

.ai-agent-history-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-agent-history-item[data-rolled-back='true'] {
    opacity: 0.65;
}

.ai-agent-history-item-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    font-size: 12px;
}

.ai-agent-history-time {
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-agent-history-tool {
    font-weight: 600;
}

.ai-agent-history-kind {
    padding: 0 6px;
    font-size: 11px;
    line-height: 1.6;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-agent-history-kind[data-kind='created'] {
    color: var(--ui-accent, var(--theme-accent-color));
}

.ai-agent-history-rolled-back {
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-agent-history-target {
    padding: 1px 6px;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 11px;
    color: var(--ui-text, var(--theme-text-color));
    background: var(--ui-surface, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
    overflow-wrap: anywhere;
}

.ai-agent-history-bytes {
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-agent-history-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    justify-content: flex-end;
}

.ai-agent-history-confirm-hint {
    flex: 1 1 auto;
    font-size: 12px;
    color: var(--ui-danger, var(--theme-danger-color, var(--theme-accent-color)));
}
</style>

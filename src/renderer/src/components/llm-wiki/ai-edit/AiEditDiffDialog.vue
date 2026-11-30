<template>
    <BaseDialog
        :visible="state.visible"
        :title="titleText"
        width-size="medium"
        :aria-describedby="descriptionId"
        v-bind="$attrs"
        @close="handleClose"
    >
        <div class="ai-edit-dialog" data-testid="ai-edit-dialog" :data-phase="state.phase">
            <!-- 动作名 + 输入范围（选区/全文）+ 尝试次数 -->
            <p v-if="actionName" class="ai-edit-dialog-action" data-testid="ai-edit-dialog-action">
                <span class="ai-edit-dialog-label">
                    {{ t('editorUi.aiEdit.dialog.actionLabel') }}
                </span>
                <span class="ai-edit-dialog-action-name">{{ actionName }}</span>
            </p>
            <p v-if="scopeText" class="ai-edit-dialog-meta" data-testid="ai-edit-dialog-scope">
                {{ scopeText }}
                <span v-if="attemptHint" class="ai-edit-dialog-attempt">{{ attemptHint }}</span>
            </p>
            <p
                v-if="truncatedHint"
                class="ai-edit-dialog-hint"
                data-testid="ai-edit-dialog-truncated"
            >
                {{ truncatedHint }}
            </p>

            <!-- 生成中（可取消） -->
            <div
                v-if="state.phase === 'generating'"
                class="ai-edit-dialog-generating"
                role="status"
                aria-live="polite"
                data-testid="ai-edit-dialog-generating"
            >
                <span class="ai-edit-dialog-spinner" aria-hidden="true"></span>
                <span>{{ t('editorUi.aiEdit.dialog.generating') }}</span>
            </div>
            <p v-if="state.phase === 'generating'" class="ai-edit-dialog-hint">
                {{ t('editorUi.aiEdit.dialog.generatingHint') }}
            </p>

            <!-- diff 预览（选区替换 / 文档插入） -->
            <template v-else-if="state.phase === 'diff'">
                <p class="ai-edit-dialog-section" data-testid="ai-edit-dialog-position">
                    {{ positionText }}
                </p>
                <AiToolDiffView
                    :lines="state.diff"
                    :truncated="state.diffTruncated"
                    data-testid="ai-edit-dialog-diff"
                />
                <p :id="descriptionId" class="ai-edit-dialog-hint">
                    {{ t('editorUi.aiEdit.dialog.applyHint') }}
                </p>
            </template>

            <!-- 校验失败（重试 / 取消） -->
            <template v-else-if="state.phase === 'invalid'">
                <p
                    :id="descriptionId"
                    class="ai-edit-dialog-error"
                    role="alert"
                    data-testid="ai-edit-dialog-invalid"
                >
                    {{ errorText }}
                </p>
                <p class="ai-edit-dialog-hint">
                    {{ t('editorUi.aiEdit.dialog.invalidHint') }}
                </p>
                <pre
                    v-if="rawPreview"
                    class="ai-edit-dialog-raw"
                    data-testid="ai-edit-dialog-raw"
                    >{{ rawPreview }}</pre>
            </template>

            <!-- 失败 / 阻塞（无模型 / raw 只读 / 请求失败 / 应用失败） -->
            <template v-else-if="state.phase === 'error'">
                <p
                    :id="descriptionId"
                    class="ai-edit-dialog-error"
                    role="alert"
                    data-testid="ai-edit-dialog-error"
                >
                    {{ errorText }}
                </p>
                <p
                    v-if="state.errorDetail"
                    class="ai-edit-dialog-detail"
                    data-testid="ai-edit-dialog-detail"
                >
                    {{ state.errorDetail }}
                </p>
                <button
                    v-if="state.showSettings"
                    type="button"
                    class="dialog-btn dialog-btn--secondary ai-edit-dialog-settings"
                    data-testid="ai-edit-dialog-settings"
                    @click="handleOpenSettings"
                >
                    {{ t('editorUi.aiEdit.status.openAiSettings') }}
                </button>
            </template>

            <!-- 应用中（瞬时阶段） -->
            <p v-else-if="state.phase === 'applying'" class="ai-edit-dialog-hint" role="status">
                {{ t('editorUi.aiEdit.dialog.applying') }}
            </p>
        </div>

        <template #footer>
            <button
                v-if="showCancel"
                type="button"
                class="dialog-btn dialog-btn--secondary"
                data-testid="ai-edit-dialog-cancel"
                @click="handleClose"
            >
                {{ t('editorUi.aiEdit.dialog.cancel') }}
            </button>
            <button
                v-if="showRetry"
                type="button"
                class="dialog-btn dialog-btn--secondary"
                data-testid="ai-edit-dialog-retry"
                @click="handleRetry"
            >
                {{ t('editorUi.aiEdit.dialog.retry') }}
            </button>
            <button
                v-if="showApply"
                type="button"
                class="dialog-btn dialog-btn--primary"
                data-testid="ai-edit-dialog-apply"
                @click="handleApply"
            >
                {{ t('editorUi.aiEdit.dialog.apply') }}
            </button>
            <button
                v-if="showClose"
                type="button"
                class="dialog-btn dialog-btn--secondary"
                data-testid="ai-edit-dialog-close"
                @click="handleClose"
            >
                {{ t('editorUi.aiEdit.dialog.close') }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 1.5.8 Wave 4a：AI 编辑 diff 预览与应用对话框
 *
 * ## 阶段（`ai-edit-dialog-state.ts` 单例驱动）
 * - generating：生成中（可取消，取消经 AbortController 中断模型请求）；
 * - diff：行级 diff 预览（替换选区 / 插入文档），按钮「应用 / 重试 / 取消」；
 * - invalid：输出未通过校验（提示重试/取消，附模型原始输出便于判断）；
 * - error：无模型 / raw 只读 / 请求失败 / 应用失败（无模型时提供「前往 AI 设置」）；
 * - applying：应用编辑事务的瞬时阶段。
 *
 * ## 边界
 * - 纯展示 + 决策：不发起 IPC、不计算 diff、不写编辑器（均由执行链路完成）；
 * - 关闭（× / Esc / 遮罩 / 取消 / 关闭）一律按「取消」处理：不修改任何内容；
 * - 可访问性由 BaseDialog 提供（焦点陷阱 / Esc / aria-modal），本组件补充
 *   aria-describedby、生成中 `role=status` 与错误 `role=alert`。
 */
import { computed, useId } from 'vue'
import { t } from '../../../common/i18n'
import {
    AI_EDIT_INPUT_MAX_CHARS,
    getAiEditActionById
} from '../../../../../shared/constants/ai/ai-edit-actions'
import { openAiAssistantDialogState } from '../../dialogs/complex/ai-assistant-dialog-state'
import BaseDialog from '../../dialogs/BaseDialog.vue'
import AiToolDiffView from '../ai/AiToolDiffView.vue'
import {
    aiEditDialogState,
    closeAiEditDialogState,
    submitAiEditDialogCancel,
    submitAiEditDialogDecision
} from './ai-edit-dialog-state'

/** 状态单例（组件只读渲染） */
const state = aiEditDialogState

/** 描述节点 id（BaseDialog aria-describedby） */
const descriptionId = useId()

/** 当前动作定义（按 id 从共享注册表解析；未知动作时 undefined） */
const currentAction = computed(() => getAiEditActionById(state.actionId))

/** 动作显示名（i18n 解析；空 = 不展示） */
const actionName = computed(() => (currentAction.value ? t(currentAction.value.nameKey) : ''))

/** 标题：「AI 编辑：<动作名>」 */
const titleText = computed(() =>
    actionName.value
        ? t('editorUi.aiEdit.dialog.title', { action: actionName.value })
        : t('editorUi.aiEdit.dialog.genericTitle')
)

/** 输入范围提示（选中文本 / 整篇文档 + 字符数） */
const scopeText = computed(() => {
    if (state.phase === 'idle' || state.inputChars <= 0) {
        return ''
    }
    return state.resolvedScope === 'selection'
        ? t('editorUi.aiEdit.dialog.inputSelection', { chars: state.inputChars })
        : t('editorUi.aiEdit.dialog.inputDocument', { chars: state.inputChars })
})

/** 生成尝试提示（多尝试时展示「第 n / max 次生成」） */
const attemptHint = computed(() => {
    if (state.attempt <= 0 || state.maxAttempts <= 1) {
        return ''
    }
    return t('editorUi.aiEdit.dialog.attempt', {
        attempt: state.attempt,
        max: state.maxAttempts
    })
})

/** 截断提示（输入/输出超长被截断） */
const truncatedHint = computed(() => {
    if (state.inputTruncated) {
        return t('editorUi.aiEdit.dialog.inputTruncated', { chars: AI_EDIT_INPUT_MAX_CHARS })
    }
    if (state.outputTruncated) {
        return t('editorUi.aiEdit.dialog.outputTruncated')
    }
    return ''
})

/** 应用方式标签（替换选区 / 插入到开头 / 插入到末尾） */
const positionText = computed(() => {
    if (state.applyMode === 'insert-start') {
        return t('editorUi.aiEdit.dialog.insertAtStart')
    }
    if (state.applyMode === 'insert-end') {
        return t('editorUi.aiEdit.dialog.insertAtEnd')
    }
    return t('editorUi.aiEdit.dialog.replaceSelection')
})

/** 错误/校验提示文案（errorKey 经 i18n 解析） */
const errorText = computed(() => (state.errorKey ? t(state.errorKey) : ''))

/** 校验失败时的模型原始输出预览（防过长撑破对话框） */
const rawPreview = computed(() => {
    const raw = state.rawOutput.trim()
    if (raw.length === 0) {
        return ''
    }
    return raw.length > 1_200 ? `${raw.slice(0, 1_200)}…` : raw
})

/** 底部按钮：生成中 / diff 预览阶段显示「取消」（不修改文档） */
const showCancel = computed(
    () => state.phase === 'generating' || state.phase === 'diff' || state.phase === 'invalid'
)

/** diff / 校验失败阶段显示「取消」 */
const showRetry = computed(
    () => (state.phase === 'diff' || state.phase === 'invalid') && state.canRetry
)

/** diff 阶段显示「应用」 */
const showApply = computed(() => state.phase === 'diff')

/** error / idle / applying 阶段显示「关闭」 */
const showClose = computed(
    () => state.phase === 'error' || state.phase === 'idle' || state.phase === 'applying'
)

/** 应用修改（编辑器事务由执行链路在 decision 后执行） */
function handleApply(): void {
    submitAiEditDialogDecision('apply')
}

/** 重试（重新调用模型；执行链路受尝试次数上限约束） */
function handleRetry(): void {
    submitAiEditDialogDecision('retry')
}

/** 关闭/取消：生成中中断请求；决策阶段回传 cancel；无等待决策时直接关闭 */
function handleClose(): void {
    const handled = submitAiEditDialogCancel()
    if (!handled) {
        closeAiEditDialogState()
    }
}

/** 前往 AI 设置（关闭本对话框，避免叠层） */
function handleOpenSettings(): void {
    closeAiEditDialogState()
    openAiAssistantDialogState()
}
</script>

<style scoped>
.ai-edit-dialog {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding: var(--ui-pad, 12px);
    color: var(--ui-text, var(--theme-text-color));
}

.ai-edit-dialog-action,
.ai-edit-dialog-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: baseline;
    margin: 0;
    font-size: 13px;
}

.ai-edit-dialog-label,
.ai-edit-dialog-section {
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-edit-dialog-action-name {
    font-weight: 600;
    color: var(--ui-text, var(--theme-text-color));
}

.ai-edit-dialog-meta {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-edit-dialog-attempt {
    margin-left: 4px;
    color: var(--ui-accent, var(--theme-accent-color));
}

.ai-edit-dialog-section {
    margin: 0;
}

.ai-edit-dialog-hint,
.ai-edit-dialog-detail {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    overflow-wrap: anywhere;
}

.ai-edit-dialog-generating {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 13px;
    color: var(--ui-text, var(--theme-text-color));
}

.ai-edit-dialog-spinner {
    width: 10px;
    height: 10px;
    border: 2px solid var(--ui-border, var(--theme-border-color));
    border-top-color: var(--ui-accent, var(--theme-accent-color));
    border-radius: 50%;
    animation: ai-edit-dialog-spin 0.8s linear infinite;
}

@keyframes ai-edit-dialog-spin {
    to {
        transform: rotate(360deg);
    }
}

.ai-edit-dialog-error {
    margin: 0;
    padding: 6px 8px;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.5;
    color: var(--ui-danger, var(--theme-danger-color));
    background: color-mix(in srgb, var(--ui-danger, var(--theme-danger-color)) 12%, transparent);
    border: var(--ui-hairline-width, 1px) solid var(--ui-danger, var(--theme-danger-color));
    border-radius: var(--ui-radius-sm, 2px);
    overflow-wrap: anywhere;
}

.ai-edit-dialog-raw {
    max-height: 200px;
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

.ai-edit-dialog-settings {
    align-self: flex-start;
}

@media (prefers-reduced-motion: reduce) {
    .ai-edit-dialog-spinner {
        animation: none;
    }
}
</style>

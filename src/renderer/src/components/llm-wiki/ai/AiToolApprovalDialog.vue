<template>
    <BaseDialog
        :visible="visible"
        :title="titleText"
        width-size="medium"
        :aria-describedby="descriptionId"
        v-bind="$attrs"
        @close="handleCancel"
    >
        <div class="ai-tool-approval" data-testid="ai-tool-approval" :data-kind="kind">
            <!-- 公共元信息：工具名 + 目标路径（写）/ 命令（执行） -->
            <p class="ai-tool-approval-tool" data-testid="ai-tool-approval-tool">
                <span class="ai-tool-approval-tool-label">
                    {{ t('editorUi.aiAgent.approval.toolLabel') }}
                </span>
                <span class="ai-tool-approval-tool-name">{{ toolName }}</span>
            </p>

            <template v-if="kind === 'write'">
                <p v-if="targetPath" class="ai-tool-approval-target">
                    <span class="ai-tool-approval-target-label">
                        {{ t('editorUi.aiAgent.approval.targetLabel') }}
                    </span>
                    <code
                        class="ai-tool-approval-target-value"
                        data-testid="ai-tool-approval-target"
                    >
                        {{ targetPath }}
                    </code>
                    <span
                        v-if="isNew"
                        class="ai-tool-approval-badge ai-tool-approval-badge--new"
                        data-testid="ai-tool-approval-new"
                    >
                        {{ t('editorUi.aiAgent.approval.newBadge') }}
                    </span>
                    <span
                        v-else-if="mode === 'file'"
                        class="ai-tool-approval-badge ai-tool-approval-badge--update"
                    >
                        {{ t('editorUi.aiAgent.approval.updateBadge') }}
                    </span>
                </p>
                <p
                    v-if="contentChars > 0"
                    class="ai-tool-approval-size"
                    data-testid="ai-tool-approval-size"
                >
                    {{ t('editorUi.aiAgent.approval.sizeHint', { chars: contentChars }) }}
                </p>
                <p v-if="editorHintText" class="ai-tool-approval-hint" role="note">
                    {{ editorHintText }}
                </p>

                <!-- diff 视图（write_file / create_page / apply_edit 片段替换） -->
                <div v-if="mode === 'file' || mode === 'snippet'" class="ai-tool-approval-diff">
                    <div class="ai-tool-approval-diff-header">
                        <span class="ai-tool-approval-section-label">
                            {{ mode === 'snippet' ? replaceLabel : diffLabel }}
                        </span>
                        <button
                            type="button"
                            class="ai-tool-approval-diff-toggle"
                            data-testid="ai-tool-approval-diff-toggle"
                            :aria-expanded="diffExpanded ? 'true' : 'false'"
                            @click="diffExpanded = !diffExpanded"
                        >
                            {{
                                diffExpanded
                                    ? t('editorUi.aiAgent.approval.collapseDiff')
                                    : t('editorUi.aiAgent.approval.expandDiff')
                            }}
                        </button>
                    </div>
                    <AiToolDiffView
                        v-if="diffExpanded"
                        :lines="diff"
                        :truncated="diffTruncated"
                        data-testid="ai-tool-approval-diff-view"
                    />
                </div>

                <!-- 插入预览（insert_generated current-document） -->
                <div v-if="mode === 'insert'" class="ai-tool-approval-insert">
                    <p class="ai-tool-approval-section-label">
                        {{ t('editorUi.aiAgent.approval.insertLabel') }}
                        <span v-if="position" class="ai-tool-approval-position">
                            {{
                                position === 'cursor'
                                    ? t('editorUi.aiAgent.approval.positionCursor')
                                    : t('editorUi.aiAgent.approval.positionEnd')
                            }}
                        </span>
                    </p>
                    <pre class="ai-tool-approval-preview" data-testid="ai-tool-approval-preview">{{
                        previewContent
                    }}</pre>
                </div>
                <p :id="descriptionId" class="ai-tool-approval-note">
                    {{ t('editorUi.aiAgent.approval.writeNote') }}
                </p>
            </template>

            <template v-else>
                <p class="ai-tool-approval-section-label">
                    {{ t('editorUi.aiAgent.approval.commandLabel') }}
                </p>
                <pre
                    class="ai-tool-approval-command"
                    data-testid="ai-tool-approval-command"
                    tabindex="0"
                    >{{ command }}</pre>
                <p
                    :id="descriptionId"
                    class="ai-tool-approval-risk"
                    role="alert"
                    data-testid="ai-tool-approval-risk"
                >
                    {{ t('editorUi.aiAgent.approval.execRisk') }}
                </p>
            </template>
        </div>

        <template #footer>
            <button
                type="button"
                class="dialog-btn dialog-btn--secondary ai-tool-approval-cancel"
                data-testid="ai-tool-approval-cancel"
                @click="handleCancel"
            >
                {{
                    kind === 'exec'
                        ? t('editorUi.aiAgent.approval.cancel')
                        : t('editorUi.aiAgent.approval.reject')
                }}
            </button>
            <button
                type="button"
                class="dialog-btn ai-tool-approval-confirm"
                :class="kind === 'exec' ? 'dialog-btn--danger' : 'dialog-btn--primary'"
                data-testid="ai-tool-approval-confirm"
                @click="handleConfirm"
            >
                {{
                    kind === 'exec'
                        ? t('editorUi.aiAgent.approval.execute')
                        : t('editorUi.aiAgent.approval.apply')
                }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 1.5.8 Wave 2：AI 工具审批对话框（写工具 diff 审批 / 执行类命令确认）。
 *
 * ## 两种模式
 * - `kind='write'`：标题「AI 请求写入」；展示工具名 + 目标路径（新建/覆盖徽标）+
 *   内容大小提示 + 可折叠 diff（write_file/create_page/apply_edit）或插入预览
 *   （insert_generated current-document）；按钮「应用 / 拒绝」。
 * - `kind='exec'`：标题「AI 请求执行命令」；命令原文等宽展示 + 红色风险提示
 *   「命令将在终端执行，请确认可信」；按钮「执行 / 取消」。
 *
 * ## 边界
 * - 纯展示 + 决策：不发起 IPC、不计算 diff（diff 由面板用 `ai-tool-diff.ts` 计算后传入）；
 * - 决策经 `confirm` / `cancel` 事件上抛，由面板 resolve Agent Loop 的审批 Promise；
 * - 关闭（遮罩/Esc/关闭按钮/取消）一律按「拒绝/取消」处理（不允许误放行）；
 * - 可访问性由 `BaseDialog` 提供（焦点陷阱、Esc、aria-modal）；本组件补充
 *   aria-describedby（风险/说明）与 diff 折叠按钮的 aria-expanded。
 */
import { computed, ref, useId, watch } from 'vue'
import type { PropType } from 'vue'
import type { AiDiffLine } from '../../../../../shared/types/ai'
import { t } from '../../../common/i18n'
import BaseDialog from '../../dialogs/BaseDialog.vue'
import AiToolDiffView from './AiToolDiffView.vue'

/** 审批模式：写工具 diff 审批 / 执行类命令确认 */
export type AiToolApprovalKind = 'write' | 'exec'
/** 写审批展示形态：文件 diff / 片段替换 diff / 插入预览 */
export type AiToolApprovalMode = 'file' | 'snippet' | 'insert'

const props = defineProps({
    /** 显隐（由面板状态控制；关闭 = 拒绝/取消） */
    visible: {
        type: Boolean,
        default: false
    },
    /** 审批模式 */
    kind: {
        type: String as PropType<AiToolApprovalKind>,
        default: 'write'
    },
    /** 写审批展示形态 */
    mode: {
        type: String as PropType<AiToolApprovalMode>,
        default: 'file'
    },
    /** 工具显示名（i18n 已解析） */
    toolName: {
        type: String,
        default: ''
    },
    /** 目标路径（写工具；current-document 原样展示） */
    targetPath: {
        type: String,
        default: ''
    },
    /** 是否新建（无现有文件） */
    isNew: {
        type: Boolean,
        default: false
    },
    /** diff 行（文件/片段 diff；插入模式为空） */
    diff: {
        type: Array as PropType<AiDiffLine[]>,
        default: () => []
    },
    /** diff 是否被截断 */
    diffTruncated: {
        type: Boolean,
        default: false
    },
    /** 内容大小（字符数） */
    contentChars: {
        type: Number,
        default: 0
    },
    /** 插入预览内容（insert 模式） */
    previewContent: {
        type: String,
        default: ''
    },
    /** 插入位置（end / cursor） */
    position: {
        type: String,
        default: ''
    },
    /** 命令原文（exec 模式） */
    command: {
        type: String,
        default: ''
    },
    /**
     * 是否为「渲染层编辑器事务执行」（apply_edit / insert_generated current-document）：
     * 为 true 时补充「将在编辑器中应用，可用 Ctrl+Z 撤销」提示。
     */
    editorApply: {
        type: Boolean,
        default: false
    }
})

const emit = defineEmits<{
    (e: 'confirm'): void
    (e: 'cancel'): void
}>()

/** 描述节点 id（BaseDialog aria-describedby） */
const descriptionId = useId()

/** diff 折叠状态（默认展开；大数据量默认收起，避免审批框过高） */
const diffExpanded = ref(true)

/** 面板每次打开时重置折叠状态（大数据量默认收起） */
watch(
    () => props.visible,
    (visible) => {
        if (visible) {
            diffExpanded.value = props.diff.length <= 80
        }
    },
    { immediate: true }
)

/** 标题：写审批 / 执行确认 */
const titleText = computed(() =>
    props.kind === 'exec'
        ? t('editorUi.aiAgent.approval.execTitle')
        : t('editorUi.aiAgent.approval.writeTitle')
)

/** 编辑器应用提示（仅编辑器内写工具显示） */
const editorHintText = computed(() =>
    props.editorApply ? t('editorUi.aiAgent.approval.editorHint') : ''
)

/** 「行级改动」标签（文件 diff） */
const diffLabel = computed(() => t('editorUi.aiAgent.approval.diffLabel'))

/** 「原文片段 → 新文本」标签（apply_edit） */
const replaceLabel = computed(() => t('editorUi.aiAgent.approval.replaceLabel'))

/** 取消/拒绝：上抛 cancel（面板 resolve 为 rejected / false） */
function handleCancel(): void {
    emit('cancel')
}

/** 应用/执行：上抛 confirm（面板 resolve 为 approved / true） */
function handleConfirm(): void {
    if (props.kind === 'exec' && props.command.trim().length === 0) {
        return
    }
    emit('confirm')
}
</script>

<style scoped>
.ai-tool-approval {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--ui-pad, 12px);
    color: var(--ui-text, var(--theme-text-color));
}

.ai-tool-approval-tool {
    display: flex;
    gap: 8px;
    align-items: baseline;
    margin: 0;
    font-size: 13px;
}

.ai-tool-approval-tool-label,
.ai-tool-approval-target-label,
.ai-tool-approval-section-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-tool-approval-tool-name {
    font-weight: 600;
    color: var(--ui-text, var(--theme-text-color));
}

.ai-tool-approval-target {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin: 0;
    font-size: 12px;
}

.ai-tool-approval-target-value {
    padding: 1px 6px;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    color: var(--ui-text, var(--theme-text-color));
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
    overflow-wrap: anywhere;
}

.ai-tool-approval-badge {
    padding: 0 6px;
    font-size: 11px;
    line-height: 1.6;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-tool-approval-badge--new {
    color: var(--ui-accent, var(--theme-accent-color));
    border-color: var(--ui-accent, var(--theme-accent-color));
}

.ai-tool-approval-badge--update {
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-tool-approval-size,
.ai-tool-approval-hint,
.ai-tool-approval-note {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-tool-approval-hint {
    color: var(--ui-accent, var(--theme-accent-color));
}

.ai-tool-approval-diff,
.ai-tool-approval-insert {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.ai-tool-approval-diff-header {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
}

.ai-tool-approval-diff-toggle {
    padding: 0 8px;
    font-family: inherit;
    font-size: 12px;
    color: var(--ui-accent, var(--theme-accent-color));
    cursor: pointer;
    background: transparent;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-tool-approval-diff-toggle:focus-visible,
.ai-tool-approval-cancel:focus-visible,
.ai-tool-approval-confirm:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.ai-tool-approval-position {
    margin-left: 6px;
    font-weight: 400;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-tool-approval-preview,
.ai-tool-approval-command {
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

/* 执行命令：高风险提示（红色，role=alert）；颜色走危险语义令牌（不硬编码色值） */
.ai-tool-approval-risk {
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

<template>
    <div class="ai-tool-diff" data-testid="ai-tool-diff">
        <div class="ai-tool-diff-summary" role="status">
            <span class="ai-tool-diff-count ai-tool-diff-count--add">
                {{ t('editorUi.aiAgent.approval.additions', { count: additions }) }}
            </span>
            <span class="ai-tool-diff-count ai-tool-diff-count--del">
                {{ t('editorUi.aiAgent.approval.deletions', { count: deletions }) }}
            </span>
            <span v-if="hiddenCount > 0" class="ai-tool-diff-truncated">
                {{ t('editorUi.aiAgent.approval.diffTruncated', { count: hiddenCount }) }}
            </span>
        </div>
        <div
            class="ai-tool-diff-lines"
            role="list"
            :aria-label="t('editorUi.aiAgent.approval.diffLabel')"
        >
            <div
                v-for="(line, index) in renderedLines"
                :key="index"
                class="ai-tool-diff-line"
                :class="`is-${line.type}`"
                role="listitem"
            >
                <span class="ai-tool-diff-line-no">{{ line.oldLine ?? '' }}</span>
                <span class="ai-tool-diff-line-no">{{ line.newLine ?? '' }}</span>
                <span class="ai-tool-diff-line-sign" aria-hidden="true">{{ sign(line.type) }}</span>
                <code class="ai-tool-diff-line-content">{{ line.content }}</code>
            </div>
            <p v-if="renderedLines.length === 0" class="ai-tool-diff-empty">
                {{ t('editorUi.aiAgent.approval.diffEmpty') }}
            </p>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 1.5.8 Wave 2：AI 写工具审批 diff 展示（纯展示子组件，从 `LlmIngestDiffView` 抽取口径）。
 *
 * - 只渲染「新增/删除/上下文」行（纯文本，不使用 v-html）；
 * - 行数再收口（默认 600 行），避免审批框一次挂载过多 DOM；
 * - 无副作用、不发 IPC；颜色/边框全部走 `--ui-*` 令牌。
 */
import { computed } from 'vue'
import type { PropType } from 'vue'
import type { AiDiffLine } from '../../../../shared/types/ai'
import { t } from '../../common/i18n'

const props = defineProps({
    /** diff 行（主进程/渲染层计算结果） */
    lines: {
        type: Array as PropType<AiDiffLine[]>,
        default: () => []
    },
    /** 是否因计算上限被截断（补充提示） */
    truncated: {
        type: Boolean,
        default: false
    },
    /** 最多渲染行数（缺省 600） */
    maxLines: {
        type: Number,
        default: 600
    }
})

/** 渲染行（上限内） */
const renderedLines = computed<AiDiffLine[]>(() =>
    props.lines.slice(0, Math.max(1, Math.floor(props.maxLines)))
)

/** 被隐藏的行数（超出渲染上限或上游截断） */
const hiddenCount = computed(() => {
    const hidden = Math.max(0, props.lines.length - renderedLines.value.length)
    if (hidden > 0) {
        return hidden
    }
    return props.truncated ? 1 : 0
})

/** 新增行数（全部行统计） */
const additions = computed(() => props.lines.filter((line) => line.type === 'add').length)

/** 删除行数（全部行统计） */
const deletions = computed(() => props.lines.filter((line) => line.type === 'del').length)

/** 行前缀符号（+ / - / 空格） */
function sign(type: AiDiffLine['type']): string {
    if (type === 'add') {
        return '+'
    }
    if (type === 'del') {
        return '-'
    }
    return ' '
}
</script>

<style scoped>
.ai-tool-diff {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    color: var(--ui-text, var(--theme-text-color));
}

.ai-tool-diff-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    font-size: 12px;
}

.ai-tool-diff-count--add {
    color: var(--ui-success, var(--theme-success-color, var(--theme-accent-color)));
}

.ai-tool-diff-count--del {
    color: var(--ui-danger, var(--theme-danger-color, var(--theme-accent-color)));
}

.ai-tool-diff-truncated {
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.ai-tool-diff-lines {
    max-height: 320px;
    overflow: auto;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 11px;
    line-height: 1.5;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.ai-tool-diff-line {
    display: flex;
    gap: 6px;
    min-width: 0;
    padding: 0 6px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.ai-tool-diff-line.is-add {
    background: color-mix(
        in srgb,
        var(--ui-success, var(--theme-success-color, var(--theme-accent-color))) 14%,
        transparent
    );
}

.ai-tool-diff-line.is-del {
    background: color-mix(
        in srgb,
        var(--ui-danger, var(--theme-danger-color, var(--theme-accent-color))) 14%,
        transparent
    );
}

.ai-tool-diff-line-no {
    flex: 0 0 34px;
    color: var(--ui-text-tertiary, var(--theme-secondary-text-color));
    text-align: right;
    user-select: none;
}

.ai-tool-diff-line-sign {
    flex: 0 0 8px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    user-select: none;
}

.ai-tool-diff-line-content {
    flex: 1 1 auto;
    min-width: 0;
    font: inherit;
    color: inherit;
}

.ai-tool-diff-empty {
    margin: 0;
    padding: 8px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}
</style>

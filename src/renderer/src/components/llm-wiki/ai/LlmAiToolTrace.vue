<template>
    <section
        v-if="entries.length > 0"
        class="llm-ai-tool-trace"
        data-testid="llm-ai-tool-trace"
        :aria-label="t('editorUi.aiAgent.trace.title')"
        role="region"
    >
        <header class="llm-ai-tool-trace-header">
            <span class="llm-ai-tool-trace-title">{{ t('editorUi.aiAgent.trace.title') }}</span>
            <span class="llm-ai-tool-trace-count">{{ entries.length }}</span>
        </header>
        <ul class="llm-ai-tool-trace-list">
            <li
                v-for="entry in entries"
                :key="entry.id"
                class="llm-ai-tool-trace-item"
                :data-tool-id="entry.toolId"
                :data-status="entry.status"
                :data-permission="entry.permission ?? 'auto'"
            >
                <div class="llm-ai-tool-trace-row">
                    <span class="llm-ai-tool-trace-name">{{ entry.toolName }}</span>
                    <span
                        v-if="entry.permission && entry.permission !== 'auto'"
                        class="llm-ai-tool-trace-permission"
                        :data-permission="entry.permission"
                        data-testid="llm-ai-tool-trace-permission"
                    >
                        {{
                            entry.permission === 'approval'
                                ? t('editorUi.aiAgent.trace.approvalBadge')
                                : t('editorUi.aiAgent.trace.confirmBadge')
                        }}
                    </span>
                    <span class="llm-ai-tool-trace-step">
                        {{ t('editorUi.aiAgent.trace.step', { step: entry.step }) }}
                    </span>
                    <span class="llm-ai-tool-trace-status" :data-status="entry.status">
                        {{ statusText(entry.status) }}
                    </span>
                    <span
                        v-if="typeof entry.durationMs === 'number'"
                        class="llm-ai-tool-trace-duration"
                    >
                        {{ t('editorUi.aiAgent.trace.duration', { ms: entry.durationMs }) }}
                    </span>
                    <button
                        type="button"
                        class="llm-ai-tool-trace-toggle"
                        :aria-expanded="isExpanded(entry.id) ? 'true' : 'false'"
                        :title="
                            isExpanded(entry.id)
                                ? t('editorUi.aiAgent.trace.collapse')
                                : t('editorUi.aiAgent.trace.expand')
                        "
                        @click="toggle(entry.id)"
                    >
                        {{ isExpanded(entry.id) ? '▾' : '▸' }}
                    </button>
                </div>
                <p class="llm-ai-tool-trace-summary">
                    {{ entry.error ? entry.error : entry.resultSummary || entry.argumentSummary }}
                </p>
                <div v-if="isExpanded(entry.id)" class="llm-ai-tool-trace-detail">
                    <p class="llm-ai-tool-trace-detail-label">
                        {{ t('editorUi.aiAgent.trace.arguments') }}
                    </p>
                    <pre class="llm-ai-tool-trace-detail-text">{{ entry.argumentsText }}</pre>
                    <template v-if="entry.resultDetail.length > 0">
                        <p class="llm-ai-tool-trace-detail-label">
                            {{ t('editorUi.aiAgent.trace.result') }}
                        </p>
                        <pre class="llm-ai-tool-trace-detail-text">{{ entry.resultDetail }}</pre>
                    </template>
                </div>
            </li>
        </ul>
    </section>
</template>

<script setup lang="ts">
/**
 * AI 助手工具调用轨迹（1.5.8 Wave 1）。
 *
 * ## 职责边界
 * - 纯展示：接收面板累积的 `LlmAiToolTraceEntry[]`，渲染「工具名 + 步数 + 状态 +
 *   耗时 + 结果摘要（可折叠详情）」；不做请求、不写状态真源；
 * - 详情折叠状态为组件内部本地 UI 状态（`expandedIds`），不持久化、不上抛；
 * - 结果文本以**纯文本**渲染（`<pre>`，不使用 v-html），工具输出不会被当 HTML 解析
 *   （工具结果属于不可信数据，UI 层同样不做解析执行）。
 */
import { ref } from 'vue'
import type { PropType } from 'vue'
import { t } from '../../../common/i18n'
import type { LlmAiToolTraceEntry, LlmAiToolTraceStatus } from './llm-ai-agent'

defineProps({
    /** 工具调用轨迹条目（按发生顺序） */
    entries: {
        type: Array as PropType<LlmAiToolTraceEntry[]>,
        default: () => []
    }
})

/** 展开详情的条目 id 集合（组件本地 UI 状态） */
const expandedIds = ref<Set<string>>(new Set())

/** 是否展开某条目的详情 */
function isExpanded(id: string): boolean {
    return expandedIds.value.has(id)
}

/** 切换某条目的详情展开/收起 */
function toggle(id: string): void {
    const next = new Set(expandedIds.value)
    if (next.has(id)) {
        next.delete(id)
    } else {
        next.add(id)
    }
    expandedIds.value = next
}

/** 状态显示文案（t() 在渲染期调用，语言切换后自动更新） */
function statusText(status: LlmAiToolTraceStatus): string {
    switch (status) {
        case 'running':
            return t('editorUi.aiAgent.trace.running')
        case 'done':
            return t('editorUi.aiAgent.trace.done')
        case 'failed':
            return t('editorUi.aiAgent.trace.failed')
        case 'rejected':
            return t('editorUi.aiAgent.trace.rejected')
        default:
            return t('editorUi.aiAgent.trace.stopped')
    }
}
</script>

<style scoped>
.llm-ai-tool-trace {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    gap: 8px;
    max-height: 240px;
    padding: 8px var(--ui-pad, 12px);
    overflow-y: auto;
    border-top: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

.llm-ai-tool-trace-header {
    display: flex;
    gap: 8px;
    align-items: center;
}

.llm-ai-tool-trace-title {
    flex: 1 1 auto;
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.llm-ai-tool-trace-count {
    flex: 0 0 auto;
    padding: 0 6px;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    background: var(--ui-accent-soft, var(--theme-hover-background));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-tool-trace-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0;
    margin: 0;
    list-style: none;
}

.llm-ai-tool-trace-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-tool-trace-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}

.llm-ai-tool-trace-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text, var(--theme-text-color));
}

.llm-ai-tool-trace-step,
.llm-ai-tool-trace-duration {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.llm-ai-tool-trace-status {
    padding: 0 6px;
    font-size: 12px;
    line-height: 1.6;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-tool-trace-status[data-status='running'] {
    color: var(--ui-accent, var(--theme-accent-color));
    border-color: var(--ui-accent, var(--theme-accent-color));
}

.llm-ai-tool-trace-status[data-status='done'] {
    color: var(--ui-success, var(--theme-success-color, var(--theme-accent-color)));
}

.llm-ai-tool-trace-status[data-status='failed'] {
    color: var(--ui-danger, var(--theme-danger-color, var(--theme-accent-color)));
}

.llm-ai-tool-trace-status[data-status='rejected'] {
    color: var(--ui-warning, var(--theme-warning-color, var(--theme-secondary-text-color)));
}

/* 1.5.8 Wave 2：写工具/执行类工具的权限徽标（审批 / 确认） */
.llm-ai-tool-trace-permission {
    padding: 0 6px;
    font-size: 11px;
    line-height: 1.6;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.llm-ai-tool-trace-permission[data-permission='approval'] {
    color: var(--ui-accent, var(--theme-accent-color));
    border-color: var(--ui-accent, var(--theme-accent-color));
}

.llm-ai-tool-trace-permission[data-permission='confirm'] {
    color: var(--ui-warning, var(--theme-warning-color, var(--theme-secondary-text-color)));
    border-color: var(--ui-warning, var(--theme-warning-color, var(--theme-border-color)));
}

.llm-ai-tool-trace-toggle {
    padding: 0 4px;
    margin-left: auto;
    font-family: inherit;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    cursor: pointer;
    background: transparent;
    border: none;
}

.llm-ai-tool-trace-toggle:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.llm-ai-tool-trace-summary {
    margin: 0;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    text-overflow: ellipsis;
    white-space: nowrap;
}

.llm-ai-tool-trace-detail {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 4px;
    border-top: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
}

.llm-ai-tool-trace-detail-label {
    margin: 0;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.llm-ai-tool-trace-detail-text {
    max-height: 120px;
    margin: 0;
    overflow: auto;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 11px;
    line-height: 1.5;
    color: var(--ui-text, var(--theme-text-color));
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
</style>

<script setup lang="ts">
interface DiffLine {
    type: 'add' | 'del' | 'context' | 'equal'
    text: string
    kind?: 'line' | 'gap'
    hiddenLines?: number
    oldLine?: number
    newLine?: number
}

withDefaults(
    defineProps<{
        lines?: DiffLine[]
        added?: number
        removed?: number
        lineClass?: string
        lineNoClass?: string
        markClass?: string
        textClass?: string
        gapClass?: string
        gapTextClass?: string
        typePrefix?: string
        typeClass?: (type: string) => string
        formatGap?: (line: DiffLine) => string
        listClass?: string
        listLabel?: string
        listTestid?: string
        showLineNumbers?: boolean
        hideSummary?: boolean
    }>(),
    {
        lines: () => [],
        added: 0,
        removed: 0,
        showLineNumbers: false,
        hideSummary: false,
        typePrefix: 'is-'
    }
)
</script>

<template>
    <div class="ui-diff">
        <div v-if="!hideSummary && (added || removed)" class="ui-diff__summary">
            <span class="ui-diff__add">+{{ added }}</span>
            <span class="ui-diff__del">−{{ removed }}</span>
        </div>
        <div
            class="ui-diff__body"
            :class="listClass"
            role="list"
            :aria-label="listLabel"
            :data-testid="listTestid"
        >
            <template v-for="(line, i) in lines" :key="i">
                <div v-if="line.kind === 'gap'" :class="[lineClass, gapClass]" role="separator">
                    <span :class="gapTextClass">{{ formatGap ? formatGap(line) : '⋯' }}</span>
                </div>
                <div
                    v-else
                    class="ui-diff__line"
                    :class="[
                        lineClass,
                        `${typePrefix}${line.type}`,
                        typeClass ? typeClass(line.type) : undefined
                    ]"
                    role="listitem"
                >
                    <span v-if="showLineNumbers" class="ui-diff__no" :class="lineNoClass">{{
                        line.oldLine ?? ''
                    }}</span>
                    <span v-if="showLineNumbers" class="ui-diff__no" :class="lineNoClass">{{
                        line.newLine ?? ''
                    }}</span>
                    <span class="ui-diff__sign" :class="markClass" aria-hidden="true">{{
                        line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '
                    }}</span>
                    <span class="ui-diff__text" :class="textClass">{{ line.text }}</span>
                </div>
            </template>
            <slot name="empty" />
        </div>
    </div>
</template>

<style scoped>
.ui-diff {
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-lg, 6px);
    overflow: hidden;
    background: var(--ui-surface);
}
.ui-diff__summary {
    display: flex;
    gap: 10px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);
    font-size: var(--ui-font-size-xs, 11px);
    font-variant-numeric: tabular-nums;
}
.ui-diff__add {
    color: var(--ui-success);
}
.ui-diff__del {
    color: var(--ui-danger);
}
.ui-diff__body {
    max-height: 320px;
    overflow: auto;
    font-family: var(--mono, monospace);
    font-size: 11.5px;
    line-height: 1.7;
}
.ui-diff__line {
    display: flex;
    gap: 8px;
    padding: 1px 10px;
    white-space: pre-wrap;
}
.ui-diff__no {
    flex: 0 0 34px;
    color: var(--ui-text-tertiary);
    text-align: right;
    user-select: none;
}
.ui-diff__sign {
    width: 10px;
    flex: none;
    color: var(--ui-text-tertiary);
}
.ui-diff__text {
    min-width: 0;
    overflow-wrap: anywhere;
}
.ui-diff__line.is-add {
    background: var(--ui-success-soft);
    color: var(--ui-success);
}
.ui-diff__line.is-del {
    background: var(--ui-danger-soft);
    color: var(--ui-danger);
}
.ui-diff__line.is-context {
    color: var(--ui-text-secondary);
}
</style>

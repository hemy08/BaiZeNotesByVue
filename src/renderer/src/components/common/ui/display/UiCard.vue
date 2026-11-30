<script setup lang="ts">
withDefaults(
    defineProps<{
        variant?: 'base' | 'metric' | 'plugin' | 'option' | 'theme'
        selected?: boolean
        title?: string
        value?: string
        desc?: string
    }>(),
    { variant: 'base', selected: false }
)
</script>

<template>
    <div class="ui-card" :class="[`ui-card--${variant}`, { 'is-selected': selected }]">
        <div v-if="value" class="ui-card__value">{{ value }}</div>
        <div v-if="title" class="ui-card__title">{{ title }}</div>
        <div v-if="desc" class="ui-card__desc">{{ desc }}</div>
        <slot />
    </div>
</template>

<style scoped>
.ui-card {
    box-sizing: border-box;
    padding: 12px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-lg, 6px);
    background: var(--ui-surface);
    color: var(--ui-text);
}
.ui-card.is-selected {
    border-color: var(--ui-accent);
    background: var(--ui-accent-soft);
}
.ui-card--metric .ui-card__value {
    font-size: var(--ui-font-size-lg, 14px);
    font-weight: 600;
}
.ui-card--plugin {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 10px;
    text-align: center;
}
.ui-card--option {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 12px;
    cursor: pointer;
}
.ui-card--theme {
    padding: 7px;
    cursor: pointer;
}
.ui-card__title {
    font-size: var(--ui-font-size-sm, 12px);
    font-weight: 500;
}
.ui-card__desc {
    margin-top: 2px;
    color: var(--ui-text-tertiary);
    font-size: var(--ui-font-size-xs, 11px);
}
</style>

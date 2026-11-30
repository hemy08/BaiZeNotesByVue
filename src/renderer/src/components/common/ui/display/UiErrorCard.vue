<script setup lang="ts">
withDefaults(defineProps<{ title?: string; message?: string }>(), { title: '操作失败' })
</script>

<template>
    <div class="ui-error-card" role="alert">
        <div class="ui-error-card__title">
            <slot name="icon" />
            <span>{{ title }}</span>
        </div>
        <div v-if="message" class="ui-error-card__msg">{{ message }}</div>
        <div v-if="$slots.code" class="ui-error-card__code"><slot name="code" /></div>
        <div v-if="$slots.actions" class="ui-error-card__actions"><slot name="actions" /></div>
    </div>
</template>

<style scoped>
.ui-error-card {
    padding: 12px;
    border: 1px solid var(--ui-danger);
    border-radius: var(--ui-radius-lg, 6px);
    background: var(--ui-surface);
    color: var(--ui-text);
    font-size: var(--ui-font-size-sm, 12px);
}
.ui-error-card__title {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ui-danger);
    font-weight: 600;
}
.ui-error-card__msg {
    margin-top: 4px;
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-xs, 11px);
}
.ui-error-card__code {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-sunken);
    font-family: var(--mono, monospace);
    font-size: 11px;
    white-space: pre-wrap;
}
.ui-error-card__actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
}
</style>

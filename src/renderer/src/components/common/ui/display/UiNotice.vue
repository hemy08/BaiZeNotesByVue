<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'info' | 'warning' }>(), { variant: 'info' })
</script>

<template>
    <div class="ui-notice" :class="`ui-notice--${variant}`" role="status">
        <slot name="icon" />
        <div class="ui-notice__body"><slot /></div>
        <span v-if="$slots.action" class="ui-notice__action"><slot name="action" /></span>
    </div>
</template>

<style scoped>
.ui-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    padding: 0 12px;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-info-soft);
    color: var(--ui-info);
    font-size: var(--ui-font-size-xs, 11px);
}
.ui-notice--warning {
    background: var(--ui-warning-soft);
    color: var(--ui-warning);
}
.ui-notice__body {
    flex: 1;
    min-width: 0;
}
.ui-notice__action {
    margin-left: auto;
    text-decoration: underline;
    cursor: pointer;
}
</style>

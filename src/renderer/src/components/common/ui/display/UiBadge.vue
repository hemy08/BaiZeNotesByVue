<script setup lang="ts">
withDefaults(defineProps<{ variant?: 'default' | 'ok' | 'warn' | 'err' | 'info' }>(), {
    variant: 'default'
})
</script>

<template>
    <span class="ui-badge" :class="`ui-badge--${variant}`"><slot /></span>
</template>

<style scoped>
.ui-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--ui-bg-sunken);
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-2xs, 10.5px);
    line-height: 1.4;
    white-space: nowrap;
}
.ui-badge--ok {
    background: var(--ui-success-soft);
    color: var(--ui-success);
}
.ui-badge--warn {
    background: var(--ui-warning-soft);
    color: var(--ui-warning);
}
.ui-badge--err {
    background: var(--ui-danger-soft);
    color: var(--ui-danger);
}
.ui-badge--info {
    background: var(--ui-info-soft);
    color: var(--ui-info);
}
</style>

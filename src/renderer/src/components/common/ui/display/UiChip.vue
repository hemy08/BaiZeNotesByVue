<script setup lang="ts">
withDefaults(defineProps<{ removable?: boolean }>(), { removable: false })
const emit = defineEmits<{ (e: 'remove'): void }>()
</script>

<template>
    <span class="ui-chip">
        <slot />
        <button
            v-if="removable"
            type="button"
            class="ui-chip__x"
            aria-label="移除"
            @click="emit('remove')"
        >
            ×
        </button>
    </span>
</template>

<style scoped>
.ui-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: 999px;
    background: var(--ui-surface);
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-xs, 11px);
    white-space: nowrap;
}
.ui-chip__x {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-text-tertiary);
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
}
.ui-chip__x:hover {
    color: var(--ui-danger);
}
</style>

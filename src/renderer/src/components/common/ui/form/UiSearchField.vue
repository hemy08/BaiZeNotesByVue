<script setup lang="ts">
withDefaults(
    defineProps<{ modelValue: string; placeholder?: string; ariaLabel?: string; kbd?: string }>(),
    { placeholder: '搜索…', ariaLabel: '搜索' }
)
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void; (e: 'clear'): void }>()
function clear(): void {
    emit('update:modelValue', '')
    emit('clear')
}
</script>

<template>
    <div class="ui-search">
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            aria-hidden="true"
        >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
        </svg>
        <input
            :value="modelValue"
            :placeholder="placeholder"
            :aria-label="ariaLabel"
            @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
            @keydown.esc="clear"
        />
        <button
            v-if="modelValue"
            type="button"
            class="ui-search__clear"
            aria-label="清空"
            @click="clear"
        >
            ×
        </button>
        <kbd v-if="kbd" class="ui-search__kbd">{{ kbd }}</kbd>
    </div>
</template>

<style scoped>
.ui-search {
    display: flex;
    align-items: center;
    gap: 6px;
    height: var(--ui-control-height, 32px);
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-sunken);
    color: var(--ui-text-tertiary);
}
.ui-search svg {
    width: 14px;
    height: 14px;
    flex: none;
}
.ui-search input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ui-text);
    font-family: inherit;
    font-size: var(--ui-font-size-sm, 12px);
    outline: none;
}
.ui-search__clear {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-text-tertiary);
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
}
.ui-search__kbd {
    padding: 1px 5px;
    border: 1px solid var(--ui-border);
    border-radius: 2px;
    color: var(--ui-text-tertiary);
    font-size: 10px;
    font-family: var(--mono, monospace);
}
</style>

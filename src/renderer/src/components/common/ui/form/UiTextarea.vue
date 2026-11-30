<script setup lang="ts">
withDefaults(
    defineProps<{ modelValue: string; placeholder?: string; disabled?: boolean; rows?: number }>(),
    { placeholder: '', disabled: false, rows: 4 }
)
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
</script>

<template>
    <textarea
        class="ui-textarea"
        :value="modelValue"
        :placeholder="placeholder"
        :disabled="disabled"
        :rows="rows"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    ></textarea>
</template>

<style scoped>
.ui-textarea {
    box-sizing: border-box;
    width: 100%;
    min-height: 70px;
    padding: 8px 10px;
    border: 1px solid var(--ui-border-strong);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-surface);
    color: var(--ui-text);
    font-family: inherit;
    font-size: var(--ui-font-size-md, 13px);
    line-height: 1.5;
    resize: vertical;
    outline: none;
}
.ui-textarea:focus {
    border-color: var(--ui-accent);
    box-shadow: 0 0 0 3px var(--ui-accent-soft);
}
.ui-textarea:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
</style>

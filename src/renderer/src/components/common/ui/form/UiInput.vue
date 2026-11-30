<script setup lang="ts">
withDefaults(
    defineProps<{
        modelValue: string
        placeholder?: string
        disabled?: boolean
        invalid?: boolean
        type?: string
        ariaLabel?: string
    }>(),
    { placeholder: '', disabled: false, invalid: false, type: 'text' }
)
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
</script>

<template>
    <input
        class="ui-input"
        :class="{ 'is-invalid': invalid }"
        :type="type"
        :value="modelValue"
        :placeholder="placeholder"
        :disabled="disabled"
        :aria-label="ariaLabel"
        :aria-invalid="invalid || undefined"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
</template>

<style scoped>
.ui-input {
    box-sizing: border-box;
    width: 100%;
    height: var(--ui-control-height, 32px);
    padding: 0 10px;
    border: 1px solid var(--ui-border-strong);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-surface);
    color: var(--ui-text);
    font-family: inherit;
    font-size: var(--ui-font-size-md, 13px);
    outline: none;
}
.ui-input::placeholder {
    color: var(--ui-text-tertiary);
}
.ui-input:focus {
    border-color: var(--ui-accent);
    box-shadow: 0 0 0 3px var(--ui-accent-soft);
}
.ui-input.is-invalid {
    border-color: var(--ui-danger);
}
.ui-input:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
</style>

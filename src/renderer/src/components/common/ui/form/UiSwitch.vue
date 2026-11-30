<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(
    defineProps<{
        modelValue: boolean
        disabled?: boolean
        label?: string
        native?: boolean
        checked?: boolean
    }>(),
    { disabled: false, native: false }
)
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()
const nativeChecked = computed(() => props.modelValue)
function toggle(): void {
    if (props.disabled) return
    emit('update:modelValue', !props.modelValue)
}
function onNativeChange(event: Event): void {
    if (props.disabled) return
    emit('update:modelValue', (event.target as HTMLInputElement).checked)
}
</script>

<template>
    <input
        v-if="native"
        type="checkbox"
        class="ui-switch-native"
        :checked="nativeChecked"
        :disabled="disabled"
        :aria-label="label"
        @change="onNativeChange"
    />
    <button
        v-else
        type="button"
        class="ui-switch"
        :class="{ on: modelValue }"
        role="switch"
        :aria-checked="modelValue"
        :aria-label="label"
        :disabled="disabled"
        @click="toggle"
        @keydown.space.prevent="toggle"
        @keydown.enter.prevent="toggle"
    >
        <span class="ui-switch__thumb" aria-hidden="true"></span>
    </button>
</template>

<style scoped>
.ui-switch {
    position: relative;
    width: 34px;
    height: 19px;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: var(--ui-border-strong);
    cursor: pointer;
    transition: background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}
.ui-switch.on {
    background: var(--ui-accent);
}
.ui-switch__thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: var(--ui-bg-elevated);
    transition: transform var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}
.ui-switch.on .ui-switch__thumb {
    transform: translateX(15px);
}
.ui-switch:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
.ui-switch:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
@media (prefers-reduced-motion: reduce) {
    .ui-switch,
    .ui-switch__thumb {
        transition: none;
    }
}
</style>

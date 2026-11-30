<script setup lang="ts">
withDefaults(
    defineProps<{
        label: string
        size?: 'sm' | 'md' | 'lg'
        active?: boolean
        disabled?: boolean
        type?: 'button' | 'submit'
    }>(),
    { size: 'md', active: false, disabled: false, type: 'button' }
)
const emit = defineEmits<{ (e: 'click', ev: MouseEvent): void }>()
</script>

<template>
    <button
        :type="type"
        class="ui-icon-btn"
        :class="[`ui-icon-btn--${size}`, { 'is-active': active }]"
        :title="label"
        :aria-label="label"
        :aria-pressed="active ? 'true' : undefined"
        :disabled="disabled"
        @click="emit('click', $event)"
    >
        <slot />
    </button>
</template>

<style scoped>
.ui-icon-btn {
    display: inline-grid;
    place-items: center;
    box-sizing: border-box;
    border: 1px solid transparent;
    border-radius: var(--ui-radius-md, 4px);
    background: transparent;
    color: var(--ui-text-secondary);
    cursor: pointer;
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}
.ui-icon-btn--sm {
    width: 24px;
    height: 24px;
}
.ui-icon-btn--md {
    width: 28px;
    height: 28px;
}
.ui-icon-btn--lg {
    width: 32px;
    height: 32px;
}
.ui-icon-btn svg {
    width: var(--ui-icon-size-md, 16px);
    height: var(--ui-icon-size-md, 16px);
}
.ui-icon-btn:hover:not(:disabled) {
    background: var(--ui-bg-sunken);
    color: var(--ui-text);
}
.ui-icon-btn.is-active {
    background: var(--ui-accent-soft);
    color: var(--ui-accent);
}
.ui-icon-btn:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
.ui-icon-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
</style>

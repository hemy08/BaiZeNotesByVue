<script setup lang="ts">
const props = withDefaults(
    defineProps<{
        variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'apply'
        size?: 'sm' | 'md' | 'lg'
        loading?: boolean
        block?: boolean
        disabled?: boolean
        type?: 'button' | 'submit'
    }>(),
    {
        variant: 'secondary',
        size: 'md',
        loading: false,
        block: false,
        disabled: false,
        type: 'button'
    }
)
const emit = defineEmits<{ (e: 'click', ev: MouseEvent): void }>()
function onClick(ev: MouseEvent): void {
    if (props.loading || props.disabled) {
        ev.preventDefault()
        return
    }
    emit('click', ev)
}
</script>

<template>
    <button
        :type="type"
        class="ui-btn"
        :class="[
            `ui-btn--${variant}`,
            `ui-btn--${size}`,
            { 'is-loading': loading, 'is-block': block }
        ]"
        :disabled="disabled || loading"
        :aria-busy="loading || undefined"
        @click="onClick"
    >
        <span v-if="loading" class="ui-btn__spinner" aria-hidden="true"></span>
        <slot />
    </button>
</template>

<style scoped>
.ui-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    box-sizing: border-box;
    border: 1px solid var(--ui-border-strong, var(--ui-border));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-surface);
    color: var(--ui-text);
    font-family: inherit;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        border-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}
.ui-btn--sm {
    height: 28px;
    padding: 0 10px;
    font-size: var(--ui-font-size-sm, 12px);
}
.ui-btn--md {
    height: var(--ui-control-height, 32px);
    padding: 0 12px;
    font-size: var(--ui-font-size, 13px);
}
.ui-btn--lg {
    height: 36px;
    padding: 0 16px;
    font-size: var(--ui-font-size-md, 13px);
}
.ui-btn:hover:not(:disabled) {
    border-color: var(--ui-accent);
    color: var(--ui-accent);
}
.ui-btn:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
.ui-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
.ui-btn.is-block {
    width: 100%;
}
.ui-btn--primary {
    border-color: transparent;
    background: var(--ui-accent);
    color: var(--button-text-color);
}
.ui-btn--primary:hover:not(:disabled) {
    background: var(--ui-accent-hover, var(--ui-accent));
    color: var(--button-text-color);
}
.ui-btn--danger {
    border-color: transparent;
    background: var(--ui-danger);
    color: var(--button-text-color);
}
.ui-btn--ghost {
    border-color: transparent;
    background: transparent;
    color: var(--ui-text-secondary);
}
.ui-btn--apply {
    border-color: var(--ui-accent);
    background: transparent;
    color: var(--ui-accent);
}
.ui-btn__spinner {
    width: 12px;
    height: 12px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 999px;
    animation: ui-btn-spin 0.8s linear infinite;
}
@keyframes ui-btn-spin {
    to {
        transform: rotate(360deg);
    }
}
@media (prefers-reduced-motion: reduce) {
    .ui-btn__spinner {
        animation: none;
    }
}
</style>

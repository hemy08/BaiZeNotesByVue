<script setup lang="ts">
interface SegmentedOption {
    value: string
    label: string
}
const props = defineProps<{ modelValue: string; options: SegmentedOption[] }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
function select(value: string): void {
    emit('update:modelValue', value)
}
function onKey(ev: KeyboardEvent, index: number): void {
    const last = props.options.length - 1
    let next: number
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = index === last ? 0 : index + 1
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = index === 0 ? last : index - 1
    else return
    ev.preventDefault()
    select(props.options[next].value)
}
</script>

<template>
    <div class="ui-seg" role="radiogroup">
        <button
            v-for="(opt, i) in options"
            :key="opt.value"
            type="button"
            class="ui-seg__item"
            :class="{ on: modelValue === opt.value }"
            role="radio"
            :aria-checked="modelValue === opt.value"
            :tabindex="modelValue === opt.value ? 0 : -1"
            @click="select(opt.value)"
            @keydown="onKey($event, i)"
        >
            {{ opt.label }}
        </button>
    </div>
</template>

<style scoped>
.ui-seg {
    display: inline-flex;
    padding: 2px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-md, 4px);
}
.ui-seg__item {
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--ui-radius-sm, 2px);
    background: transparent;
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-sm, 12px);
    cursor: pointer;
}
.ui-seg__item.on {
    background: var(--ui-accent-soft);
    color: var(--ui-accent);
    font-weight: 500;
}
.ui-seg__item:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
</style>

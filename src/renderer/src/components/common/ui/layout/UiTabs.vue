<script setup lang="ts">
interface TabItem {
    value: string
    label: string
}
const props = defineProps<{ modelValue: string; tabs: TabItem[] }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
function select(value: string): void {
    emit('update:modelValue', value)
}
function onKey(ev: KeyboardEvent, index: number): void {
    const last = props.tabs.length - 1
    let next: number
    if (ev.key === 'ArrowRight') next = index === last ? 0 : index + 1
    else if (ev.key === 'ArrowLeft') next = index === 0 ? last : index - 1
    else return
    ev.preventDefault()
    select(props.tabs[next].value)
}
</script>

<template>
    <div class="ui-tabs" role="tablist">
        <button
            v-for="(tab, i) in tabs"
            :key="tab.value"
            type="button"
            class="ui-tabs__item"
            :class="{ on: modelValue === tab.value }"
            role="tab"
            :aria-selected="modelValue === tab.value"
            :tabindex="modelValue === tab.value ? 0 : -1"
            @click="select(tab.value)"
            @keydown="onKey($event, i)"
        >
            {{ tab.label }}
        </button>
    </div>
</template>

<style scoped>
.ui-tabs {
    display: flex;
    gap: 2px;
    border-bottom: 1px solid var(--ui-border);
}
.ui-tabs__item {
    height: var(--ui-tab-height, 36px);
    padding: 0 10px;
    border: 0;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--ui-text-tertiary);
    font-size: var(--ui-font-size-sm, 12px);
    cursor: pointer;
}
.ui-tabs__item.on {
    border-bottom-color: var(--ui-accent);
    color: var(--ui-text);
    font-weight: 500;
}
.ui-tabs__item:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
</style>

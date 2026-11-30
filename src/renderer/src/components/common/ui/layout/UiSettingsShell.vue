<script setup lang="ts">
interface SettingsNavItem {
    value: string
    label: string
}
withDefaults(
    defineProps<{ modelValue: string; items: SettingsNavItem[]; navItemClass?: string }>(),
    { navItemClass: '' }
)
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>()
</script>

<template>
    <div class="ui-settings">
        <nav class="ui-settings__nav" role="tablist">
            <button
                v-for="item in items"
                :key="item.value"
                type="button"
                class="ui-settings__nav-item"
                :class="[
                    navItemClass,
                    { on: modelValue === item.value, active: modelValue === item.value }
                ]"
                role="tab"
                :aria-selected="modelValue === item.value"
                @click="emit('update:modelValue', item.value)"
            >
                {{ item.label }}
            </button>
        </nav>
        <div class="ui-settings__body"><slot /></div>
    </div>
</template>

<style scoped>
.ui-settings {
    display: grid;
    grid-template-columns: var(--ui-settings-nav-width, 150px) minmax(0, 1fr);
    min-height: 0;
    height: 100%;
}
.ui-settings__nav {
    padding: 10px 8px;
    border-right: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);
    overflow: auto;
}
.ui-settings__nav-item {
    display: block;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--ui-radius-md, 4px);
    background: transparent;
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-sm, 12px);
    text-align: left;
    cursor: pointer;
}
.ui-settings__nav-item:hover {
    background: var(--ui-bg-sunken);
}
.ui-settings__nav-item.on {
    background: var(--ui-accent-soft);
    color: var(--ui-accent);
    font-weight: 500;
}
.ui-settings__nav-item:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
.ui-settings__body {
    min-width: 0;
    padding: 14px 18px;
    overflow: auto;
}
</style>

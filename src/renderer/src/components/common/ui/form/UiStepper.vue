<script setup lang="ts">
interface StepItem {
    id: string
    label: string
}
withDefaults(defineProps<{ steps: StepItem[]; current?: number }>(), { current: 0 })
</script>

<template>
    <ol class="ui-stepper">
        <li
            v-for="(step, index) in steps"
            :key="step.id"
            class="ui-stepper__item"
            :class="{ done: index < current, current: index === current }"
        >
            <span class="ui-stepper__dot">{{ index + 1 }}</span>
            <span class="ui-stepper__label">{{ step.label }}</span>
            <span
                v-if="index < steps.length - 1"
                class="ui-stepper__line"
                aria-hidden="true"
            ></span>
        </li>
    </ol>
</template>

<style scoped>
.ui-stepper {
    display: flex;
    align-items: center;
    gap: 0;
    margin: 0;
    padding: 0;
    list-style: none;
}
.ui-stepper__item {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--ui-text-tertiary);
    font-size: var(--ui-font-size-xs, 11px);
}
.ui-stepper__dot {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--ui-bg-sunken);
    color: var(--ui-text-secondary);
    font-size: 10.5px;
    font-weight: 600;
}
.ui-stepper__item.done .ui-stepper__dot {
    background: var(--ui-success-soft);
    color: var(--ui-success);
}
.ui-stepper__item.current .ui-stepper__dot {
    background: var(--ui-accent);
    color: var(--button-text-color);
}
.ui-stepper__item.current {
    color: var(--ui-text);
    font-weight: 500;
}
.ui-stepper__line {
    width: 18px;
    height: 1px;
    margin: 0 6px;
    background: var(--ui-border);
}
</style>

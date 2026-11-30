<script setup lang="ts">
withDefaults(defineProps<{ label: string; desc?: string; clickable?: boolean }>(), {
    clickable: false
})
const emit = defineEmits<{ (e: 'click'): void }>()
</script>

<template>
    <div class="ui-setting-row" :class="{ clickable }" @click="clickable && emit('click')">
        <div class="ui-setting-row__label">
            <b>{{ label }}</b>
            <small v-if="desc">{{ desc }}</small>
        </div>
        <div class="ui-setting-row__control" @click.stop><slot /></div>
    </div>
</template>

<style scoped>
.ui-setting-row {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 9px 0;
    border-bottom: 1px solid var(--ui-border);
}
.ui-setting-row:last-child {
    border-bottom: 0;
}
.ui-setting-row.clickable {
    cursor: pointer;
}
.ui-setting-row__label {
    flex: 1;
    min-width: 0;
}
.ui-setting-row__label b {
    display: block;
    font-size: var(--ui-font-size-md, 13px);
    font-weight: 500;
    color: var(--ui-text);
}
.ui-setting-row__label small {
    display: block;
    margin-top: 2px;
    color: var(--ui-text-tertiary);
    font-size: var(--ui-font-size-xs, 11px);
}
.ui-setting-row__control {
    flex: none;
}
</style>

<script setup lang="ts">
/**
 * 可编辑表格外壳（2.0 · B 方案）
 *
 * 只提供语义 <table> 根节点与编辑态基础样式；列/行/单元格内容由调用方通过默认插槽提供，
 * 排序、转置、导入、对齐、选区与键盘逻辑仍由调用方持有（零业务迁移）。
 * 通过 ready 事件把真实 table 元素交给调用方，避免组件 ref 拿到实例而非 DOM。
 */
import { onMounted, ref } from 'vue'

const emit = defineEmits<{ (e: 'ready', el: HTMLElement): void }>()
const tableEl = ref<HTMLElement | null>(null)

onMounted(() => {
    if (tableEl.value) emit('ready', tableEl.value)
})
</script>

<template>
    <table ref="tableEl" class="ui-table ui-table--editable">
        <slot />
    </table>
</template>

<style scoped>
.ui-table--editable {
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--ui-font-size-sm, 12px);
    color: var(--ui-text);
    outline: none;
}
.ui-table--editable :deep(th),
.ui-table--editable :deep(td) {
    border-bottom: 1px solid var(--ui-border);
}
.ui-table--editable:focus-visible {
    box-shadow: var(--ui-focus-shadow);
}
</style>

<script setup lang="ts">
interface TableColumn {
    key: string
    label: string
    width?: number
    align?: 'left' | 'center' | 'right'
}
interface TableRow {
    [key: string]: unknown
}
withDefaults(
    defineProps<{
        columns: TableColumn[]
        rows: TableRow[]
        rowKey?: string
        selectable?: boolean
        selectedKey?: string
        /** 可编辑模式：渲染默认插槽（由调用方提供完整表格结构，如表格编辑器网格） */
        editable?: boolean
    }>(),
    { selectable: false, editable: false }
)
const emit = defineEmits<{ (e: 'row-click', row: TableRow, index: number): void }>()
function valueOf(row: TableRow, key: string): string {
    const value = row[key]
    return value === null || value === undefined ? '' : String(value)
}
</script>

<template>
    <table v-if="editable" class="ui-table ui-table--editable">
        <slot />
    </table>
    <div v-else class="ui-table-wrap">
        <table class="ui-table">
            <thead>
                <tr>
                    <th
                        v-for="col in columns"
                        :key="col.key"
                        :style="{
                            width: col.width ? col.width + 'px' : undefined,
                            textAlign: col.align || 'left'
                        }"
                    >
                        {{ col.label }}
                    </th>
                </tr>
            </thead>
            <tbody>
                <tr
                    v-for="(row, index) in rows"
                    :key="rowKey ? String(row[rowKey]) : index"
                    :class="{
                        selected: selectable && selectedKey === String(row[rowKey ?? index])
                    }"
                    @click="emit('row-click', row, index)"
                >
                    <td
                        v-for="col in columns"
                        :key="col.key"
                        :style="{ textAlign: col.align || 'left' }"
                    >
                        <slot name="cell" :row="row" :column="col" :value="valueOf(row, col.key)">
                            {{ valueOf(row, col.key) }}
                        </slot>
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>

<style scoped>
.ui-table-wrap {
    overflow: auto;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-lg, 6px);
    background: var(--ui-surface);
}
.ui-table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--ui-font-size-sm, 12px);
}
.ui-table th {
    height: 32px;
    padding: 0 10px;
    border-bottom: 1px solid var(--ui-border);
    background: var(--ui-bg-elevated);
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-xs, 11px);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
}
.ui-table td {
    height: var(--ui-row-height, 28px);
    padding: 0 10px;
    border-bottom: 1px solid var(--ui-border);
    color: var(--ui-text);
    font-variant-numeric: tabular-nums;
}
.ui-table tbody tr:last-child td {
    border-bottom: 0;
}
.ui-table tbody tr:hover {
    background: var(--ui-bg-sunken);
}
.ui-table tbody tr.selected {
    background: var(--ui-accent-soft);
}
</style>

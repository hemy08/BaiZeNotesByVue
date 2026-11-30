<script setup lang="ts">
/**
 * 快捷链接图标选择器（2.0 · P3-12）
 *
 * - 80 枚内置图标：字母 / 汉字 / AI / IDE / 办公；
 * - 搜索 key 与中文名，分类页签过滤；
 * - 选中回填 builtin:<key>（不写 SVG 原文到配置）；
 * - 图标 markup 为构建期可信常量，按 key 查表后渲染，未知 key 回落 l-?。
 */
import { computed, ref, watch } from 'vue'
import BaseDialog from '../../BaseDialog.vue'
import UiSearchField from '../../../common/ui/form/UiSearchField.vue'
import UiSegmented from '../../../common/ui/form/UiSegmented.vue'
import {
    QUICK_LINK_ICONS,
    QUICK_LINK_ICON_SECTIONS,
    QUICK_LINK_ICON_FALLBACK_KEY,
    type QuickLinkIcon,
    type QuickLinkIconCategory
} from '../../../../../../shared/constants/ui/quick-link-icon-pack'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'select', key: string): void }>()

const keyword = ref('')
const category = ref<'all' | QuickLinkIconCategory>('all')

watch(
    () => props.visible,
    (visible) => {
        if (visible) {
            keyword.value = ''
            category.value = 'all'
        }
    }
)

const CATEGORY_LABELS: Record<QuickLinkIconCategory, string> = {
    letter: '字母',
    hanzi: '汉字',
    ai: 'AI',
    ide: 'IDE',
    office: '办公',
    tool: '工具'
}

const categoryOptions = [
    { value: 'all', label: '全部' },
    ...QUICK_LINK_ICON_SECTIONS.map((section) => ({
        value: section.category,
        label: CATEGORY_LABELS[section.category]
    }))
]

const groups = computed(() => {
    const query = keyword.value.trim().toLowerCase()
    return QUICK_LINK_ICON_SECTIONS.map((section) => {
        const items = QUICK_LINK_ICONS.filter(
            (icon) =>
                icon.key !== QUICK_LINK_ICON_FALLBACK_KEY &&
                icon.category === section.category &&
                (category.value === 'all' || category.value === section.category) &&
                (!query ||
                    icon.key.toLowerCase().includes(query) ||
                    icon.label.toLowerCase().includes(query))
        )
        return { ...section, items }
    }).filter((group) => group.items.length > 0)
})

function pick(icon: QuickLinkIcon): void {
    emit('select', icon.key)
    emit('close')
}
</script>

<template>
    <BaseDialog :visible="visible" title="从图标库选择" width-size="medium" @close="emit('close')">
        <div class="icon-picker">
            <div class="picker-tools">
                <UiSearchField v-model="keyword" placeholder="搜索名称或 key…" />
                <UiSegmented v-model="category" :options="categoryOptions" />
            </div>

            <div v-if="groups.length === 0" class="picker-empty">没有匹配的图标</div>
            <section v-for="group in groups" :key="group.category" class="picker-section">
                <header>{{ group.title }}</header>
                <div class="picker-grid">
                    <button
                        v-for="icon in group.items"
                        :key="icon.key"
                        type="button"
                        class="picker-cell"
                        :title="`${icon.label}（${icon.key}）`"
                        @click="pick(icon)"
                    >
                        <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.6"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                        >
                            <component
                                :is="el.tag"
                                v-for="(el, index) in icon.elements"
                                :key="index"
                                v-bind="el.attrs"
                            >
                                {{ el.text }}
                            </component>
                        </svg>
                        <span>{{ icon.label }}</span>
                        <code>{{ icon.key }}</code>
                    </button>
                </div>
            </section>
        </div>

        <template #footer>
            <button class="dialog-btn dialog-btn--secondary btn btn-cancel" @click="emit('close')">
                取消
            </button>
        </template>
    </BaseDialog>
</template>

<style scoped>
.icon-picker {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-height: 560px;
    overflow: auto;
}
.picker-tools {
    display: flex;
    gap: 10px;
    align-items: center;
}
.picker-tools :deep(.ui-search) {
    flex: 1;
}
.picker-section header {
    margin-bottom: 6px;
    color: var(--ui-text-tertiary);
    font-size: var(--ui-font-size-xs, 11px);
}
.picker-grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 6px;
}
.picker-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-height: 64px;
    padding: 6px 4px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-surface);
    color: var(--ui-text);
    cursor: pointer;
}
.picker-cell svg {
    width: 22px;
    height: 22px;
}
.picker-cell span {
    max-width: 100%;
    overflow: hidden;
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-2xs, 10.5px);
    text-overflow: ellipsis;
    white-space: nowrap;
}
.picker-cell code {
    color: var(--ui-text-tertiary);
    font-size: 9.5px;
}
.picker-cell:hover,
.picker-cell:focus-visible {
    border-color: var(--ui-accent);
    background: var(--ui-accent-soft);
    outline: none;
}
.picker-empty {
    padding: 24px;
    color: var(--ui-text-tertiary);
    font-size: var(--ui-font-size-sm, 12px);
    text-align: center;
}
</style>

<template>
    <!--
        2026-12-13（用户需求）：并排图片插入对话框。
        - 用途：生成「一行多图」的可编辑 HTML 特殊格式块（容器 class 固定 bz-image-row），
          每张图片可单独设置宽度（% 或 px）与可选图注；预览侧按该 class 做 flex 并排渲染。
        - 外壳复用 BaseDialog（标题栏/遮罩/动画/拖拽/ESC/焦点管理）；底栏按钮视觉见全局
          assets/dialog-buttons.css（模板类 dialog-btn dialog-btn--*）。
        - 显隐真源为 medium/image-row-dialog-state.ts 的模块单例（菜单/斜杠/命令面板动作驱动），
          本组件只读 visible，并在每次打开时重置为默认 2 项。
        - 插入产物交给宿主 BaiZeNotes.vue 的 handleDialogInsert（EventBus MONACO_INSERT_TEXT），
          与其它插入类对话框同一条链路，不在此处直接操作编辑器。
    -->
    <BaseDialog
        :visible="visible"
        :title="t('dialogRenderer.imageRow.title')"
        width-size="medium"
        reset-position-on-open
        @close="handleCancel"
    >
        <div class="content">
            <p class="hint">{{ t('dialogRenderer.imageRow.hint') }}</p>

            <div class="toolbar">
                <button
                    type="button"
                    class="row-tool-btn add-btn"
                    :disabled="items.length >= MAX_IMAGE_ROW_ITEMS"
                    @click="handleAddImage"
                >
                    {{ t('dialogRenderer.imageRow.addImage') }}
                </button>
                <button
                    type="button"
                    class="row-tool-btn distribute-btn"
                    :disabled="items.length === 0"
                    @click="handleDistributeWidths"
                >
                    {{ t('dialogRenderer.imageRow.distributeWidths') }}
                </button>
            </div>

            <div class="item-list">
                <div v-for="(item, index) in items" :key="index" class="item-card">
                    <div class="item-head">
                        <span class="item-index" aria-hidden="true">{{ index + 1 }}</span>
                        <button
                            type="button"
                            class="row-remove-btn remove-btn"
                            @click="handleRemoveImage(index)"
                        >
                            {{ t('dialogRenderer.imageRow.removeImage') }}
                        </button>
                    </div>

                    <div class="field">
                        <label class="field-label">{{
                            t('dialogRenderer.imageRow.sourceLabel')
                        }}</label>
                        <div class="source-row">
                            <input
                                v-model="item.src"
                                type="text"
                                class="text-input source-input"
                                :placeholder="t('dialogRenderer.imageRow.sourcePlaceholder')"
                                :aria-label="t('dialogRenderer.imageRow.sourceLabel')"
                                @input="resetErrors"
                            />
                            <button
                                type="button"
                                class="row-browse-btn browse-btn"
                                @click="handleBrowseImage(index)"
                            >
                                {{ t('dialogRenderer.imageRow.browse') }}
                            </button>
                        </div>
                    </div>

                    <div class="field-row">
                        <div class="field field-width">
                            <label class="field-label">{{
                                t('dialogRenderer.imageRow.widthLabel')
                            }}</label>
                            <div class="width-row">
                                <input
                                    v-model.number="item.width"
                                    type="number"
                                    min="1"
                                    class="text-input width-input"
                                    :aria-label="t('dialogRenderer.imageRow.widthLabel')"
                                    @input="resetErrors"
                                />
                                <select
                                    v-model="item.unit"
                                    class="text-input unit-select"
                                    :aria-label="t('dialogRenderer.imageRow.widthLabel')"
                                    @change="resetErrors"
                                >
                                    <option value="%">%</option>
                                    <option value="px">px</option>
                                </select>
                            </div>
                        </div>
                        <div class="field field-caption">
                            <label class="field-label">{{
                                t('dialogRenderer.imageRow.captionLabel')
                            }}</label>
                            <input
                                v-model="item.caption"
                                type="text"
                                class="text-input caption-input"
                                :placeholder="t('dialogRenderer.imageRow.captionPlaceholder')"
                                :aria-label="t('dialogRenderer.imageRow.captionLabel')"
                                @input="resetErrors"
                            />
                        </div>
                    </div>

                    <p v-if="invalidWidthIndexes.includes(index)" class="width-error">
                        {{ t('dialogRenderer.imageRow.invalidWidth') }}
                    </p>
                </div>
            </div>

            <p v-if="errorText" class="error-tip">{{ errorText }}</p>
        </div>

        <template #footer>
            <button
                type="button"
                class="dialog-btn dialog-btn--secondary btn btn-cancel"
                @click="handleCancel"
            >
                {{ t('common.cancel') }}
            </button>
            <button
                type="button"
                class="dialog-btn dialog-btn--primary btn btn-insert"
                @click="handleInsert"
            >
                {{ t('dialogRenderer.common.insert') }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 并排图片插入对话框（2026-12-13 用户需求：图片支持水平方向并排渲染 + 每张可调宽度）。
 *
 * 交互设计：
 * - 打开时重置为默认 2 项（宽度等分 48%），清空上一次的错误提示；
 * - 每项卡片：图片地址（可手填 URL/相对路径，也可「浏览…」经 IPC.FILE.SELECT_IMAGE 选择本地图片，
 *   结果优先使用复制到 images/ 后的 imageSrc、回退 filePath；取消选择不改动现有地址）、
 *   宽度数字 + 单位（%/px）、可选图注、删除按钮；
 * - 「添加图片」达到 MAX_IMAGE_ROW_ITEMS 时禁用；「均分宽度」按当前项数重算等分宽度；
 * - 插入前校验：至少一项有效图片地址；填写了地址的项宽度必须在 %5~100 / px10~4000 范围，
 *   不合法时显示行内错误且不关闭对话框；
 * - 插入成功 emit('insert', buildImageRowHtml(items)) 后 emit('close')；取消只是 emit('close')。
 *
 * 全属性值转义、宽度夹取与格式契约全部收敛在 ./image-row-html.ts（纯函数，单测覆盖）。
 */
import { ref, watch } from 'vue'
import { IPC } from '../../../../../shared/ipc-channels'
import type { SelectImageResult } from '../../../../../shared/types'
import { t } from '../../../common/i18n'
import { logger } from '../../../common/logger'
import BaseDialog from '../BaseDialog.vue'
import {
    IMAGE_ROW_WIDTH_RANGE,
    MAX_IMAGE_ROW_ITEMS,
    buildImageRowHtml,
    createDefaultImageRowItems,
    distributeImageRowWidths,
    resolveEqualImageRowWidth,
    type ImageRowItem,
    type ImageRowWidthUnit
} from './image-row-html'

interface Props {
    /** 显隐开关（真源为 image-row-dialog-state.ts 的模块单例，本组件只读） */
    visible: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
    (e: 'close'): void
    (e: 'insert', html: string): void
}>()

/** 当前编辑的图片项（打开时重置为默认 2 项） */
const items = ref<ImageRowItem[]>(createDefaultImageRowItems())
/** 全局校验错误（无有效图片 / 宽度越界时的提示文案） */
const errorText = ref('')
/** 宽度非法的项下标（行内错误高亮，随输入清除） */
const invalidWidthIndexes = ref<number[]>([])

/** 取宽度合法范围（单位异常时按 % 处理，与生成器口径一致） */
function widthRange(unit: ImageRowWidthUnit): { readonly min: number; readonly max: number } {
    return IMAGE_ROW_WIDTH_RANGE[unit === 'px' ? 'px' : '%']
}

/**
 * 判断某项宽度是否合法：有限数值且落在该单位范围内（生成时还会取整/夹取，
 * 这里只做「提前拦截明显非法值」的用户校验）。
 */
function isValidItemWidth(item: ImageRowItem): boolean {
    const width = typeof item.width === 'number' ? item.width : Number(item.width)
    if (!Number.isFinite(width)) {
        return false
    }
    const range = widthRange(item.unit)
    return width >= range.min && width <= range.max
}

/** 清空校验提示（任意输入变化后调用，避免旧错误残留） */
function resetErrors(): void {
    errorText.value = ''
    invalidWidthIndexes.value = []
}

/** 打开时重置表单：默认 2 项 + 清空错误；拖拽位置重置由 BaseDialog 的 reset-position-on-open 承担 */
watch(
    () => props.visible,
    (visible) => {
        if (!visible) {
            return
        }
        items.value = createDefaultImageRowItems()
        resetErrors()
    },
    // 首次挂载时 visible 直接为 true，immediate 保证默认项立即生效
    { immediate: true }
)

/** 添加一项（达到上限时不追加；新项宽度按「新总项数」的等分预设初始化） */
function handleAddImage(): void {
    if (items.value.length >= MAX_IMAGE_ROW_ITEMS) {
        return
    }
    items.value.push({
        src: '',
        width: resolveEqualImageRowWidth(items.value.length + 1),
        unit: '%',
        caption: ''
    })
    resetErrors()
}

/** 删除指定项（允许删到 0 项，由插入校验给出「至少一张」提示） */
function handleRemoveImage(index: number): void {
    if (index < 0 || index >= items.value.length) {
        return
    }
    items.value.splice(index, 1)
    resetErrors()
}

/** 均分宽度：按当前项数重算等分宽度（保留图片地址与图注） */
function handleDistributeWidths(): void {
    items.value = distributeImageRowWidths(items.value)
    resetErrors()
}

/**
 * 「浏览…」：经既有 IPC.FILE.SELECT_IMAGE 选择本地图片。
 * 主进程返回 { canceled, filePath, imageSrc }：优先使用 imageSrc（已复制到当前文档
 * images/ 的相对引用，预览可正常显示），回退 filePath；取消/异常不改变现有地址。
 */
async function handleBrowseImage(index: number): Promise<void> {
    const target = items.value[index]
    if (!target) {
        return
    }
    try {
        const result = (await window.electron.ipcRenderer.invoke(
            IPC.FILE.SELECT_IMAGE
        )) as SelectImageResult | null
        if (!result || result.canceled) {
            return
        }
        const filePath = typeof result.filePath === 'string' ? result.filePath : ''
        const imageSrc =
            typeof result.imageSrc === 'string' && result.imageSrc.length > 0
                ? result.imageSrc
                : filePath
        if (imageSrc.length === 0) {
            return
        }
        target.src = imageSrc
        resetErrors()
    } catch (error) {
        // 选择失败不打断编辑：只记录日志（与 InsertImageDialog 的浏览链路一致）
        logger.error('选择本地图片失败:', error)
    }
}

/** 取消 / 标题栏关闭按钮 / ESC：只关闭对话框 */
function handleCancel(): void {
    emit('close')
}

/** 校验并插入：至少一张有效图片 + 已填写项的宽度合法，通过后生成 HTML 并关闭 */
function handleInsert(): void {
    resetErrors()

    const validItems = items.value.filter((item) => item.src.trim().length > 0)
    if (validItems.length === 0) {
        errorText.value = t('dialogRenderer.imageRow.noImage')
        return
    }

    const invalidIndexes: number[] = []
    items.value.forEach((item, index) => {
        // 未填写地址的项会在生成时被过滤，不参与宽度校验
        if (item.src.trim().length === 0) {
            return
        }
        if (!isValidItemWidth(item)) {
            invalidIndexes.push(index)
        }
    })
    if (invalidIndexes.length > 0) {
        invalidWidthIndexes.value = invalidIndexes
        errorText.value = t('dialogRenderer.imageRow.invalidWidth')
        return
    }

    const html = buildImageRowHtml(items.value)
    if (html.length === 0) {
        // 防御：理论上与上面的「至少一张有效图片」等价，避免发出空插入指令
        errorText.value = t('dialogRenderer.imageRow.noImage')
        return
    }
    emit('insert', html)
    emit('close')
}
</script>

<style scoped>
/* 外壳（overlay/container/title-bar/close-btn/footer/过渡动画）已抽到 BaseDialog；
   底栏按钮视觉见全局 assets/dialog-buttons.css（模板类 dialog-btn dialog-btn--*），
   这里只保留正文、图片项卡片与输入区样式；颜色/间距一律走主题与语义令牌。 */
.content {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-height: 60vh;
    overflow-y: auto;
}

.hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--secondary-text-color);
}

.toolbar {
    display: flex;
    gap: 8px;
}

/* 正文局部操作按钮（添加图片 / 均分宽度 / 浏览 / 删除）：不属于底栏统一按钮层 */
.row-tool-btn,
.row-browse-btn,
.row-remove-btn {
    padding: 8px 12px;
    border: 1px solid var(--border-color);
    border-radius: 4px;
    font-size: 12px;
    background: var(--button-bg);
    color: var(--text-color);
    cursor: pointer;
    white-space: nowrap;
    transition:
        border-color var(--ui-duration-fast, 0.12s) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 0.12s) var(--ui-ease-standard, ease);
}

.row-tool-btn:hover:not(:disabled),
.row-browse-btn:hover,
.row-remove-btn:hover {
    border-color: var(--accent-color);
    color: var(--accent-color);
}

.row-tool-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}

.item-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.item-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--card-bg);
}

.item-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.item-index {
    font-size: 12px;
    font-weight: 600;
    color: var(--secondary-text-color);
}

.field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}

.field-row {
    display: flex;
    gap: 12px;
    align-items: flex-end;
}

.field-width {
    width: 160px;
    flex-shrink: 0;
}

.field-caption {
    flex: 1;
    min-width: 0;
}

.field-label {
    font-size: 12px;
    color: var(--text-color);
    font-weight: 500;
}

.text-input {
    width: 100%;
    padding: 8px 12px;
    border: 1px solid var(--border-color);
    border-radius: 4px;
    font-size: 12px;
    color: var(--text-color);
    background: var(--ui-surface, var(--card-bg));
    outline: none;
    box-sizing: border-box;
    transition: border-color var(--ui-duration-fast, 0.12s) var(--ui-ease-standard, ease);
}

.text-input:focus {
    border-color: var(--accent-color);
    box-shadow: var(--ui-focus-shadow);
}

.source-row {
    display: flex;
    gap: 8px;
}

.source-input {
    flex: 1;
    min-width: 0;
}

.width-row {
    display: flex;
    gap: 4px;
}

.width-input {
    flex: 1;
    min-width: 0;
}

.unit-select {
    width: 64px;
    flex-shrink: 0;
}

.width-error,
.error-tip {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    /* UI-01/T15b：--ui-danger 属已定义令牌，不得保留颜色兜底字面量 */
    color: var(--ui-danger);
}

.error-tip {
    padding: 8px 12px;
    border: 1px solid var(--ui-danger);
    border-radius: 4px;
}
</style>

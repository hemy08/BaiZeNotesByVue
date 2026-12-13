/**
 * 2026-12-13（用户需求）：并排图片行「特殊格式」HTML 生成器（纯函数模块）。
 *
 * 用户需求：图片支持水平方向并排渲染（一行展示多张图片），并用「可编辑 HTML 特殊格式块 +
 * 每张图片可调宽度」实现。本模块只负责生成该格式的 HTML 字符串，不依赖 Vue / DOM / electron，
 * 便于单测与复用（对话框、后续命令面板扩展等入口共用同一份格式契约）。
 *
 * ## 格式契约（与预览渲染侧 md-media.css 的 `.bz-image-row` 样式约定一致，禁止改名）
 * ```html
 * <div class="bz-image-row">
 * <figure style="width:48%"><img src="./images/a.png" alt="image"><figcaption>图A</figcaption></figure>
 * <figure style="width:48%"><img src="./images/b.png" alt="image"></figure>
 * </div>
 * ```
 * - 容器 class 固定 `bz-image-row`（预览侧按此 class 启用 flex 并排布局）；
 * - 每张图用 `<figure>` 包裹，宽度内联写在 **figure** 上（`style="width:<n>%"` 或
 *   `style="width:<n>px"`）——img 自身不写内联宽度，由预览 CSS 统一 `width:100%` 撑满 figure，
 *   这样百分比宽度始终相对整行而不是相对图片自然宽度（避免 flex shrink-to-fit 解析歧义）；
 * - `<figcaption>` 可选（无图注时不输出该标签）；
 * - 所有属性值（src / figcaption 文本）一律经 `shared/utils/html.escapeHtml` 转义；
 * - alt 固定缺省为 `image`；
 * - 超过 {@link MAX_IMAGE_ROW_ITEMS} 项时只取前 6 项；无有效图片时返回空串。
 */

import { escapeHtml } from '../../../../../shared/utils/html'

/** 并排图片行容器 class（与预览样式 `.md-typeset .bz-image-row` 的格式契约，禁止改名） */
export const IMAGE_ROW_CONTAINER_CLASS = 'bz-image-row'

/** 单行最多图片数量（对话框「添加图片」按钮的上限，生成器同时按此截断） */
export const MAX_IMAGE_ROW_ITEMS = 6

/** 宽度单位：百分比 / 像素 */
export type ImageRowWidthUnit = '%' | 'px'

/** 并排图片行中的一张图片（对话框编辑与 HTML 生成共用同一数据结构） */
export interface ImageRowItem {
    /** 图片地址（URL 或相对路径；空白串表示未填写，生成时会被过滤） */
    src: string
    /** 宽度数值（生成时取整并夹取到对应单位范围） */
    width: number
    /** 宽度单位：% 或 px */
    unit: ImageRowWidthUnit
    /** 可选图注（空白串/缺省时不输出 figcaption） */
    caption?: string
}

/** 任务卡命名的类型别名（与 {@link ImageRowItem} 同构，便于外部按该名称引用默认项） */
export type DefaultImageRowItem = ImageRowItem

/** 宽度合法范围（与对话框行内错误文案「5%~100% 或 10~4000px」保持一致） */
export const IMAGE_ROW_WIDTH_RANGE: Readonly<
    Record<ImageRowWidthUnit, { readonly min: number; readonly max: number }>
> = {
    '%': { min: 5, max: 100 },
    px: { min: 10, max: 4000 }
}

/**
 * 等分宽度预设（按一行内图片数量 → 百分比宽度）。
 *
 * 数值约定：1→99、2→48、3→31、4→23、5→19、6→15（预留 gap 后仍能排成一行）。
 */
export const IMAGE_ROW_EQUAL_WIDTH_PRESETS: Readonly<Record<number, number>> = {
    1: 99,
    2: 48,
    3: 31,
    4: 23,
    5: 19,
    6: 15
}

/**
 * 取「指定数量图片」的等分宽度预设值。
 *
 * @param count 图片数量（非有限数按 1 处理；超出 1~6 范围按 6/1 夹取）
 * @returns 该数量对应的百分比宽度（百分比单位）
 */
export function resolveEqualImageRowWidth(count: number): number {
    const safeCount = Number.isFinite(count)
        ? Math.min(MAX_IMAGE_ROW_ITEMS, Math.max(1, Math.trunc(count)))
        : 1
    return IMAGE_ROW_EQUAL_WIDTH_PRESETS[safeCount]
}

/**
 * 把宽度数值取整并夹取到对应单位的合法范围。
 *
 * @param width 原始宽度（允许小数；非有限数返回 NaN，由调用方决定回退策略）
 * @param unit  宽度单位（% 或 px）
 * @returns 取整并夹取后的宽度；`width` 非有限数时返回 NaN
 */
export function normalizeImageRowWidth(width: number, unit: ImageRowWidthUnit): number {
    if (!Number.isFinite(width)) {
        return Number.NaN
    }
    const range = IMAGE_ROW_WIDTH_RANGE[unit === 'px' ? 'px' : '%']
    return Math.min(range.max, Math.max(range.min, Math.round(width)))
}

/**
 * 生成默认的并排图片项（图片地址为空、宽度按数量等分）。
 *
 * @param count 项数（缺省 2；0 返回空数组；超过 {@link MAX_IMAGE_ROW_ITEMS} 截断为 6）
 * @returns 新的图片项数组（每次调用返回独立对象，避免多对话框共享同一引用）
 */
export function createDefaultImageRowItems(count = 2): ImageRowItem[] {
    const total = Number.isFinite(count)
        ? Math.min(MAX_IMAGE_ROW_ITEMS, Math.max(0, Math.trunc(count)))
        : 2
    if (total === 0) {
        return []
    }
    const width = resolveEqualImageRowWidth(total)
    return Array.from({ length: total }, () => ({
        src: '',
        width,
        unit: '%' as const,
        caption: ''
    }))
}

/**
 * 按当前图片数量重新均分宽度（保留每项的图片地址与图注，统一改为百分比单位）。
 *
 * @param items 当前图片项（只读入参；返回新数组，不修改入参）
 * @returns 重算宽度后的新数组（数量为 0 时返回空数组）
 */
export function distributeImageRowWidths(items: readonly ImageRowItem[]): ImageRowItem[] {
    if (items.length === 0) {
        return []
    }
    // 数量超过上限时按 6 项的预设均分（与生成器最多输出 6 项保持一致）
    const width = resolveEqualImageRowWidth(items.length)
    return items.map((item) => ({ ...item, width, unit: '%' as const }))
}

/**
 * 生成并排图片行的 HTML 特殊格式块。
 *
 * 处理顺序：过滤空白 src → 截断到最多 6 项 → 宽度取整/夹取（非法宽度按有效项数等分回退）
 * → 逐项转义生成 figure → 拼装容器。所有属性值均经 escapeHtml 转义。
 *
 * @param items 图片项列表（允许传入超过 6 项或含未填写项）
 * @returns 格式契约规定的 HTML 字符串；无有效图片时返回空串
 */
export function buildImageRowHtml(items: readonly ImageRowItem[]): string {
    // 空 src（含纯空白）视为未填写；同时防御调用方传入超过上限的项
    const validItems = items
        .filter((item) => typeof item.src === 'string' && item.src.trim().length > 0)
        .slice(0, MAX_IMAGE_ROW_ITEMS)
    if (validItems.length === 0) {
        return ''
    }

    // 宽度非法（如输入框被清空导致的 NaN）时按当前有效项数回退等分预设，避免输出 width:NaN
    const fallbackWidth = resolveEqualImageRowWidth(validItems.length)
    const figures = validItems.map((item) => {
        const unit: ImageRowWidthUnit = item.unit === 'px' ? 'px' : '%'
        const normalizedWidth = normalizeImageRowWidth(item.width, unit)
        const width = Number.isNaN(normalizedWidth) ? fallbackWidth : normalizedWidth
        const src = escapeHtml(item.src.trim())
        // 宽度写在 figure 上：预览 CSS 让 img 撑满 figure（契约修正 2026-12-13）
        let figure = `<figure style="width:${width}${unit}"><img src="${src}" alt="image">`
        const caption = typeof item.caption === 'string' ? item.caption.trim() : ''
        if (caption.length > 0) {
            figure += `<figcaption>${escapeHtml(caption)}</figcaption>`
        }
        return `${figure}</figure>`
    })

    // 一行一个 figure，便于用户在编辑器中阅读与手动微调
    return [`<div class="${IMAGE_ROW_CONTAINER_CLASS}">`, ...figures, '</div>'].join('\n')
}

/**
 * image-row-html.ts 单测（2026-12-13 用户需求：图片并排渲染——特殊格式生成器）。
 *
 * 覆盖（与 task-8 格式契约一一对应）：
 * 1. 格式契约：容器 class 固定 `bz-image-row`；每图 `<figure>`；宽度内联在 **figure** 上
 *    （契约修正：img 不写内联宽度，由预览 CSS 撑满）；无图注不输出 figcaption；
 * 2. HTML 转义：src / 图注中的 `& < > " '` 一律转义；
 * 3. 宽度取整与夹取：% 5~100、px 10~4000；NaN 按有效项数等分回退；
 * 4. 空 src（含纯空白）过滤；无有效图片返回空串；
 * 5. 默认项与等分宽度预设（1→99、2→48、3→31、4→23、5→19、6→15）；
 * 6. 均分宽度保留 src/caption；最多 6 项上限。
 */
import { describe, it, expect } from 'vitest'

import {
    IMAGE_ROW_CONTAINER_CLASS,
    IMAGE_ROW_EQUAL_WIDTH_PRESETS,
    IMAGE_ROW_WIDTH_RANGE,
    MAX_IMAGE_ROW_ITEMS,
    buildImageRowHtml,
    createDefaultImageRowItems,
    distributeImageRowWidths,
    normalizeImageRowWidth,
    resolveEqualImageRowWidth,
    type ImageRowItem
} from '../../../../../src/renderer/src/components/dialogs/medium/image-row-html'

/** 构造一张图片项（默认 % 48，便于复用） */
function item(overrides: Partial<ImageRowItem> = {}): ImageRowItem {
    return { src: './images/a.png', width: 48, unit: '%', caption: '', ...overrides }
}

describe('并排图片格式契约：容器/结构/宽度位置', () => {
    it('容器 class 固定 bz-image-row（与预览 CSS 契约一致，禁止改名）', () => {
        expect(IMAGE_ROW_CONTAINER_CLASS).toBe('bz-image-row')
    })

    it('按格式契约生成 HTML：宽度写在 figure 上、img 无内联宽度、figcaption 可选', () => {
        const html = buildImageRowHtml([
            item({ src: './images/a.png', caption: '图A' }),
            item({ src: './images/b.png' })
        ])
        expect(html).toBe(
            '<div class="bz-image-row">\n' +
                '<figure style="width:48%"><img src="./images/a.png" alt="image"><figcaption>图A</figcaption></figure>\n' +
                '<figure style="width:48%"><img src="./images/b.png" alt="image"></figure>\n' +
                '</div>'
        )
        // 契约修正：宽度在 figure 上，img 不写 style/width（预览 CSS 统一撑满 figure）
        expect(html).not.toContain('<img src="./images/a.png" alt="image" style=')
        expect(html).not.toContain('width:48%" alt')
    })

    it('一行一个 figure、闭合标签完整（便于用户在编辑器中阅读）', () => {
        const html = buildImageRowHtml([item({ caption: '注' }), item({ src: './b.png' })])
        const lines = html.split('\n')
        expect(lines).toHaveLength(4)
        expect(lines[0]).toBe('<div class="bz-image-row">')
        expect(lines[3]).toBe('</div>')
        expect(lines[1].startsWith('<figure ')).toBe(true)
        expect(lines[1].endsWith('</figure>')).toBe(true)
    })

    it('px 单位宽度写成 style="width:<n>px"', () => {
        const html = buildImageRowHtml([item({ width: 320, unit: 'px' })])
        expect(html).toContain('<figure style="width:320px">')
    })
})

describe('并排图片格式契约：HTML 转义', () => {
    it('src 中的 & < > " 全部转义，不产生可注入标签', () => {
        const html = buildImageRowHtml([item({ src: './images/a&b"c<d>.png' })])
        expect(html).toContain('src="./images/a&amp;b&quot;c&lt;d&gt;.png"')
        expect(html).not.toContain('<d>')
        expect(html).not.toContain('"c<d>')
    })

    it('图注文本转义（含单引号）', () => {
        const html = buildImageRowHtml([item({ caption: '图"A&B\'s <注>' })])
        expect(html).toContain('<figcaption>图&quot;A&amp;B&#39;s &lt;注&gt;</figcaption>')
    })

    it('脚本片段作为 src/caption 时只以文本形式出现', () => {
        const html = buildImageRowHtml([
            item({ src: '"><script>alert(1)</script>', caption: '<img onerror=alert(1)>' })
        ])
        expect(html).not.toContain('<script>')
        expect(html).toContain('&lt;script&gt;')
        expect(html).not.toContain('<img onerror')
    })
})

describe('并排图片格式契约：宽度取整与夹取', () => {
    it('% 单位夹取 5~100 并四舍五入', () => {
        expect(normalizeImageRowWidth(3, '%')).toBe(5)
        expect(normalizeImageRowWidth(48.6, '%')).toBe(49)
        expect(normalizeImageRowWidth(150, '%')).toBe(100)
    })

    it('px 单位夹取 10~4000 并四舍五入', () => {
        expect(normalizeImageRowWidth(5, 'px')).toBe(10)
        expect(normalizeImageRowWidth(319.4, 'px')).toBe(319)
        expect(normalizeImageRowWidth(9999, 'px')).toBe(4000)
    })

    it('非有限宽度返回 NaN（由生成器回退等分预设）', () => {
        expect(normalizeImageRowWidth(Number.NaN, '%')).toBeNaN()
        expect(normalizeImageRowWidth(Number.POSITIVE_INFINITY, 'px')).toBeNaN()
    })

    it('生成时宽度越界同样夹取（防御调用方传入未规范化数据）', () => {
        const html = buildImageRowHtml([
            item({ src: './a.png', width: 1, unit: '%' }),
            item({ src: './b.png', width: 9999, unit: 'px' })
        ])
        expect(html).toContain('style="width:5%"')
        expect(html).toContain('style="width:4000px"')
    })

    it('非法宽度（NaN/被清空的输入框）按当前有效项数等分回退，不输出 NaN', () => {
        const html = buildImageRowHtml([
            item({ src: './a.png', width: Number.NaN }),
            item({ src: './b.png', width: Number.NaN })
        ])
        expect(html).not.toContain('NaN')
        expect(html).toContain('style="width:48%"')
        expect(html.match(/style="width:48%"/g)).toHaveLength(2)
    })

    it('宽度范围常量与提示文案口径一致（% 5~100 / px 10~4000）', () => {
        expect(IMAGE_ROW_WIDTH_RANGE['%']).toEqual({ min: 5, max: 100 })
        expect(IMAGE_ROW_WIDTH_RANGE.px).toEqual({ min: 10, max: 4000 })
    })
})

describe('并排图片格式契约：空项过滤与数量上限', () => {
    it('空 src / 纯空白 src 被过滤（含中间项）', () => {
        const html = buildImageRowHtml([
            item({ src: '' }),
            item({ src: '   ', caption: '无地址' }),
            item({ src: './images/only.png' })
        ])
        expect(html.match(/<figure /g)).toHaveLength(1)
        expect(html).toContain('src="./images/only.png"')
        expect(html).not.toContain('无地址')
    })

    it('无有效图片返回空串', () => {
        expect(buildImageRowHtml([])).toBe('')
        expect(buildImageRowHtml([item({ src: '' }), item({ src: '  ' })])).toBe('')
    })

    it('超过最多 6 项时只输出前 6 项', () => {
        const many = Array.from({ length: 9 }, (_, index) => item({ src: `./images/${index}.png` }))
        const html = buildImageRowHtml(many)
        expect(MAX_IMAGE_ROW_ITEMS).toBe(6)
        expect(html.match(/<figure /g)).toHaveLength(6)
        expect(html).toContain('./images/5.png')
        expect(html).not.toContain('./images/6.png')
    })
})

describe('默认项与等分宽度', () => {
    it('默认创建 2 项，宽度 48%、地址为空、单位为 %', () => {
        expect(createDefaultImageRowItems()).toEqual([
            { src: '', width: 48, unit: '%', caption: '' },
            { src: '', width: 48, unit: '%', caption: '' }
        ])
    })

    it('等分宽度预设：1→99、2→48、3→31、4→23、5→19、6→15（%）', () => {
        expect(IMAGE_ROW_EQUAL_WIDTH_PRESETS).toEqual({
            1: 99,
            2: 48,
            3: 31,
            4: 23,
            5: 19,
            6: 15
        })
        for (const count of [1, 2, 3, 4, 5, 6]) {
            const items = createDefaultImageRowItems(count)
            expect(items).toHaveLength(count)
            expect(
                items.every((entry) => entry.width === IMAGE_ROW_EQUAL_WIDTH_PRESETS[count])
            ).toBe(true)
            expect(items.every((entry) => entry.unit === '%')).toBe(true)
        }
    })

    it('数量超界：0 返回空数组、超过 6 截断为 6；非有限数按默认 2 处理', () => {
        expect(createDefaultImageRowItems(0)).toEqual([])
        expect(createDefaultImageRowItems(9)).toHaveLength(6)
        expect(createDefaultImageRowItems(Number.NaN)).toHaveLength(2)
        expect(resolveEqualImageRowWidth(0)).toBe(99)
        expect(resolveEqualImageRowWidth(99)).toBe(15)
    })

    it('每次创建返回独立对象（多对话框/重复打开不共享引用）', () => {
        const first = createDefaultImageRowItems()
        const second = createDefaultImageRowItems()
        expect(first[0]).not.toBe(second[0])
        first[0].src = './x.png'
        expect(second[0].src).toBe('')
    })
})

describe('均分宽度', () => {
    it('按当前数量重算等分宽度并统一为百分比，保留 src/caption', () => {
        const source: ImageRowItem[] = [
            item({ src: './a.png', width: 80, unit: 'px', caption: 'A' }),
            item({ src: './b.png', width: 20, unit: '%', caption: 'B' }),
            item({ src: './c.png', width: 10, unit: 'px' })
        ]
        const distributed = distributeImageRowWidths(source)
        expect(distributed).toEqual([
            { src: './a.png', width: 31, unit: '%', caption: 'A' },
            { src: './b.png', width: 31, unit: '%', caption: 'B' },
            { src: './c.png', width: 31, unit: '%', caption: '' }
        ])
        // 不修改入参（纯函数：返回新数组/新对象）
        expect(source[0]).toMatchObject({ width: 80, unit: 'px' })
        expect(distributed[0]).not.toBe(source[0])
    })

    it('空数组返回空数组；单项按 1 项预设（99%）', () => {
        expect(distributeImageRowWidths([])).toEqual([])
        expect(distributeImageRowWidths([item({ width: 320, unit: 'px' })])).toEqual([
            { src: './images/a.png', width: 99, unit: '%', caption: '' }
        ])
    })
})

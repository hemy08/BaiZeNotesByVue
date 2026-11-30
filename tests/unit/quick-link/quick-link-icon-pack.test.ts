import { describe, it, expect } from 'vitest'
import {
    QUICK_LINK_ICONS,
    QUICK_LINK_ICON_FALLBACK_KEY,
    QUICK_LINK_ICON_SECTIONS,
    getQuickLinkIcon,
    resolveBuiltinQuickLinkIcon,
    toBuiltinQuickLinkIconValue
} from '../../../src/shared/constants/ui/quick-link-icon-pack'

describe('内置图标包（104 枚）', () => {
    it('104 枚内置 + 1 枚回落，key 唯一', () => {
        expect(QUICK_LINK_ICONS).toHaveLength(105)
        const keys = QUICK_LINK_ICONS.map((icon) => icon.key)
        expect(new Set(keys).size).toBe(keys.length)
    })

    it('分类计数 26 / 20 / 18 / 16 / 18 / 6', () => {
        const count = (category: string) =>
            QUICK_LINK_ICONS.filter((icon) => icon.category === category).length
        expect(count('letter')).toBe(27) // 26 字母 + l-? 回落
        expect(count('hanzi')).toBe(20)
        expect(count('tool')).toBe(6)
        expect(count('ai')).toBe(18)
        expect(count('ide')).toBe(16)
        expect(count('office')).toBe(18)
    })

    it('每枚图标均为结构化 SVG 元素（无 script / 无 v-html）', () => {
        for (const icon of QUICK_LINK_ICONS) {
            expect(icon.elements.length).toBeGreaterThan(0)
            for (const el of icon.elements) {
                expect(['path', 'rect', 'circle', 'text']).toContain(el.tag)
            }
        }
    })

    it('分区标题覆盖全部类别', () => {
        expect(QUICK_LINK_ICON_SECTIONS).toHaveLength(6)
    })

    it('builtin 解析与回落', () => {
        expect(resolveBuiltinQuickLinkIcon('builtin:l-g')?.key).toBe('l-g')
        expect(resolveBuiltinQuickLinkIcon('c-wen')?.key).toBe('c-wen')
        expect(resolveBuiltinQuickLinkIcon('builtin:not-exist')).toBeNull()
        expect(getQuickLinkIcon('not-exist').key).toBe(QUICK_LINK_ICON_FALLBACK_KEY)
        expect(toBuiltinQuickLinkIconValue('l-g')).toBe('builtin:l-g')
    })
})

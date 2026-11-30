// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import QuickLinkIcon from '../../../../src/renderer/src/components/common/ui/action/QuickLinkIcon.vue'

describe('QuickLinkIcon', () => {
    it('builtin 图标渲染结构化 SVG（path/rect/circle/text）', () => {
        const w = mount(QuickLinkIcon, { props: { icon: 'builtin:l-g', size: 18 } })
        expect(w.find('svg').exists()).toBe(true)
        expect(w.findAll('path').length).toBeGreaterThan(0)
        expect(w.find('svg').attributes('width')).toBe('18')
    })

    it('汉字图标用 text 元素渲染', () => {
        const w = mount(QuickLinkIcon, { props: { icon: 'builtin:c-wen' } })
        expect(w.find('text').text()).toBe('文')
    })

    it('未知 key 回落 l-?', () => {
        const w = mount(QuickLinkIcon, { props: { icon: 'builtin:not-exist' } })
        expect(w.find('svg').exists()).toBe(true)
        expect(w.findAll('path').length).toBe(2)
    })

    it('非 builtin 值继续按 emoji 渲染', () => {
        const w = mount(QuickLinkIcon, { props: { icon: '🚀' } })
        expect(w.find('svg').exists()).toBe(false)
        expect(w.text()).toBe('🚀')
    })
})

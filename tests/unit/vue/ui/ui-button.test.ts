// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UiButton from '../../../../src/renderer/src/components/common/ui/action/UiButton.vue'

describe('UiButton', () => {
    it('默认渲染 secondary / md', () => {
        const w = mount(UiButton, { slots: { default: '确定' } })
        expect(w.classes()).toContain('ui-btn--secondary')
        expect(w.classes()).toContain('ui-btn--md')
        expect(w.text()).toBe('确定')
    })

    it.each(['primary', 'secondary', 'ghost', 'danger', 'apply'] as const)(
        '变体 %s 有对应 class',
        (v) => {
            const w = mount(UiButton, { props: { variant: v } })
            expect(w.classes()).toContain(`ui-btn--${v}`)
        }
    )

    it('点击触发 click；disabled 不触发', async () => {
        const w = mount(UiButton)
        await w.trigger('click')
        expect(w.emitted('click')).toHaveLength(1)
        const d = mount(UiButton, { props: { disabled: true } })
        await d.trigger('click')
        expect(d.emitted('click')).toBeUndefined()
    })

    it('loading 时禁用并标记 aria-busy', () => {
        const w = mount(UiButton, { props: { loading: true } })
        expect(w.attributes('aria-busy')).toBe('true')
        expect(w.attributes('disabled')).toBeDefined()
        expect(w.find('.ui-btn__spinner').exists()).toBe(true)
    })

    it('block 占满整行', () => {
        const w = mount(UiButton, { props: { block: true } })
        expect(w.classes()).toContain('is-block')
    })
})

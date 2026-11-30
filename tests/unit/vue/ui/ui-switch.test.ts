// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UiSwitch from '../../../../src/renderer/src/components/common/ui/form/UiSwitch.vue'

describe('UiSwitch', () => {
    it('role=switch + aria-checked 跟随 modelValue', () => {
        const off = mount(UiSwitch, { props: { modelValue: false } })
        expect(off.attributes('role')).toBe('switch')
        expect(off.attributes('aria-checked')).toBe('false')
        const on = mount(UiSwitch, { props: { modelValue: true } })
        expect(on.attributes('aria-checked')).toBe('true')
        expect(on.classes()).toContain('on')
    })

    it('点击发出取反值', async () => {
        const w = mount(UiSwitch, { props: { modelValue: false } })
        await w.trigger('click')
        expect(w.emitted('update:modelValue')?.[0]).toEqual([true])
    })

    it('Space / Enter 可切换', async () => {
        const w = mount(UiSwitch, { props: { modelValue: false } })
        await w.trigger('keydown', { key: ' ' })
        await w.trigger('keydown', { key: 'Enter' })
        expect(w.emitted('update:modelValue')).toHaveLength(2)
    })

    it('disabled 不发出事件', async () => {
        const w = mount(UiSwitch, { props: { modelValue: false, disabled: true } })
        await w.trigger('click')
        expect(w.emitted('update:modelValue')).toBeUndefined()
        expect(w.attributes('disabled')).toBeDefined()
    })
})

// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UiIconButton from '../../../../src/renderer/src/components/common/ui/action/UiIconButton.vue'
import UiBadge from '../../../../src/renderer/src/components/common/ui/display/UiBadge.vue'
import UiChip from '../../../../src/renderer/src/components/common/ui/display/UiChip.vue'

describe('UiIconButton', () => {
    it('必须有可访问名（aria-label + title）', () => {
        const w = mount(UiIconButton, { props: { label: '关闭' } })
        expect(w.attributes('aria-label')).toBe('关闭')
        expect(w.attributes('title')).toBe('关闭')
    })

    it('active 时 aria-pressed=true', () => {
        const w = mount(UiIconButton, { props: { label: 'AI', active: true } })
        expect(w.attributes('aria-pressed')).toBe('true')
        expect(w.classes()).toContain('is-active')
    })
})

describe('UiBadge / UiChip', () => {
    it.each(['default', 'ok', 'warn', 'err', 'info'] as const)('badge 变体 %s', (v) => {
        const w = mount(UiBadge, { props: { variant: v }, slots: { default: '状态' } })
        expect(w.classes()).toContain(`ui-badge--${v}`)
        expect(w.text()).toBe('状态')
    })

    it('chip removable 时触发 remove', async () => {
        const w = mount(UiChip, { props: { removable: true }, slots: { default: '上下文' } })
        await w.find('.ui-chip__x').trigger('click')
        expect(w.emitted('remove')).toHaveLength(1)
    })
})

// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UiDiffView from '../../../../src/renderer/src/components/common/ui/display/UiDiffView.vue'

const lines = [
    { type: 'context' as const, text: 'a', oldLine: 1, newLine: 1 },
    { type: 'del' as const, text: 'b', oldLine: 2 },
    { type: 'add' as const, text: 'c', newLine: 2 }
]

describe('UiDiffView', () => {
    it('渲染三类行与 +/- 汇总', () => {
        const w = mount(UiDiffView, { props: { lines, added: 1, removed: 1 } })
        expect(w.find('.ui-diff__summary').text()).toContain('+1')
        expect(w.find('.ui-diff__summary').text()).toContain('−1')
        expect(w.findAll('.ui-diff__line.is-add')).toHaveLength(1)
        expect(w.findAll('.ui-diff__line.is-del')).toHaveLength(1)
    })

    it('自定义行/文本类名与列表属性（兼容既有 diff 契约）', () => {
        const w = mount(UiDiffView, {
            props: {
                lines,
                lineClass: 'diff-line',
                textClass: 'diff-line-content',
                listClass: 'ingest-diff-lines',
                listTestid: 'ingest-diff-lines',
                listLabel: '差异'
            }
        })
        expect(w.findAll('.diff-line')).toHaveLength(3)
        expect(w.find('.diff-line-content').text()).toBe('a')
        expect(w.find('[data-testid="ingest-diff-lines"]').classes()).toContain('ingest-diff-lines')
        expect(w.find('[role="list"]').attributes('aria-label')).toBe('差异')
    })

    it('showLineNumbers 显示旧/新行号', () => {
        const w = mount(UiDiffView, { props: { lines, showLineNumbers: true } })
        expect(w.findAll('.ui-diff__no').map((n) => n.text())).toEqual(['1', '1', '2', '', '', '2'])
    })

    it('hideSummary 隐藏汇总；empty 插槽渲染空态', () => {
        const w = mount(UiDiffView, {
            props: { lines: [], hideSummary: true },
            slots: { empty: '<p class="empty">无差异</p>' }
        })
        expect(w.find('.ui-diff__summary').exists()).toBe(false)
        expect(w.find('.empty').exists()).toBe(true)
        expect(w.find('.empty').text()).toBe('无差异')
    })
})

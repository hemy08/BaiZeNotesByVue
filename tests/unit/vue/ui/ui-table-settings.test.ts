// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UiTable from '../../../../src/renderer/src/components/common/ui/form/UiTable.vue'
import UiStepper from '../../../../src/renderer/src/components/common/ui/form/UiStepper.vue'
import UiSettingsShell from '../../../../src/renderer/src/components/common/ui/layout/UiSettingsShell.vue'
import UiSettingRow from '../../../../src/renderer/src/components/common/ui/layout/UiSettingRow.vue'

describe('UiTable', () => {
    const columns = [
        { key: 'name', label: '名称' },
        { key: 'count', label: '数量', align: 'right' as const }
    ]
    const rows = [
        { name: '文件', count: 3 },
        { name: '目录', count: 5 }
    ]

    it('渲染表头与单元格', () => {
        const w = mount(UiTable, { props: { columns, rows } })
        expect(w.findAll('th')).toHaveLength(2)
        expect(w.findAll('tbody tr')).toHaveLength(2)
        expect(w.text()).toContain('文件')
    })

    it('cell 插槽可自定义内容', () => {
        const w = mount(UiTable, {
            props: { columns, rows },
            slots: {
                cell: '<template #cell="{ value }"><b class="custom">{{ value }}</b></template>'
            }
        })
        expect(w.findAll('.custom')).toHaveLength(4)
    })

    it('点击行发出 row-click', async () => {
        const w = mount(UiTable, { props: { columns, rows } })
        await w.findAll('tbody tr')[1].trigger('click')
        expect(w.emitted('row-click')?.[0]?.[1]).toBe(1)
    })
})

describe('UiStepper', () => {
    it('done/current 状态与步骤数', () => {
        const w = mount(UiStepper, {
            props: {
                steps: [
                    { id: 'a', label: '准备' },
                    { id: 'b', label: '执行' },
                    { id: 'c', label: '完成' }
                ],
                current: 1
            }
        })
        expect(w.findAll('.ui-stepper__item')).toHaveLength(3)
        expect(w.findAll('.ui-stepper__item')[0].classes()).toContain('done')
        expect(w.findAll('.ui-stepper__item')[1].classes()).toContain('current')
    })
})

describe('UiSettingsShell / UiSettingRow', () => {
    it('导航选中与点击切换', async () => {
        const w = mount(UiSettingsShell, {
            props: {
                modelValue: 'general',
                items: [
                    { value: 'general', label: '常规' },
                    { value: 'file', label: '文件' }
                ]
            }
        })
        expect(w.find('.ui-settings__nav-item.on').text()).toBe('常规')
        await w.findAll('.ui-settings__nav-item')[1].trigger('click')
        expect(w.emitted('update:modelValue')?.[0]).toEqual(['file'])
    })

    it('设置行渲染标签/说明/控件并可点击', async () => {
        const w = mount(UiSettingRow, {
            props: { label: '自动保存', desc: '每 30 秒保存', clickable: true },
            slots: { default: '<button class="ctl">开关</button>' }
        })
        expect(w.text()).toContain('自动保存')
        expect(w.find('.ctl').exists()).toBe(true)
        await w.trigger('click')
        expect(w.emitted('click')).toHaveLength(1)
    })
})

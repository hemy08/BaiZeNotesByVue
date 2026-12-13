// @vitest-environment jsdom
/**
 * ImagePasteNameDialog.vue 组件测试（2026-12-13 用户需求：粘贴图片手动命名）。
 *
 * 覆盖：
 * 1. 打开时回填自动建议名并聚焦输入框（建议名默认全选，输入即整体替换）；
 * 2. 合法文件名：确认 emit('confirm', trim 后值)；回车同样提交；
 * 3. 空名 / 含非法字符（路径分隔符、Windows 非法字符）/ 以点结尾 / 控制字符 → 显示行内错误
 *    且保持打开（不 emit confirm）；
 * 4. 取消按钮 / 标题栏关闭按钮 / ESC → emit('close')（宿主据此以 null 结算请求）；
 * 5. 关闭后再次打开按新的建议名重新回填。
 *
 * 挂载方式与既有对话框测试一致：BaseDialog 的真实外壳 + stub teleport + attachTo body
 *（焦点断言需要真实挂载到 document）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

import ImagePasteNameDialog from '@renderer/components/dialogs/simple/ImagePasteNameDialog.vue'

/** BaseDialog 默认 <Teleport to="body">，测试时 stub 成内联渲染以便断言 */
const dialogMountOptions = {
    global: { stubs: { teleport: true } },
    attachTo: document.body
}

let wrappers: VueWrapper[] = []

function track<T extends VueWrapper>(wrapper: T): T {
    wrappers.push(wrapper)
    return wrapper
}

function mountDialog(props: Record<string, unknown> = {}): VueWrapper {
    return track(
        mount(ImagePasteNameDialog, {
            ...dialogMountOptions,
            props: { visible: true, suggestedName: 'image-20261213-113500', ...props }
        })
    )
}

/** 等待挂载/显隐后的焦点逻辑（BaseDialog + 本组件各一轮 nextTick） */
async function flushFocus(): Promise<void> {
    await nextTick()
    await nextTick()
    await nextTick()
}

/** 读取输入框当前值 */
function inputValue(wrapper: VueWrapper): string {
    return (wrapper.find('.name-input').element as HTMLInputElement).value
}

function pressEscape(): void {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

beforeEach(() => {
    // BaseDialog 运行时读取能力开关（非模态工具窗）→ 需 window.electron 存在才不告警
    vi.stubGlobal('electron', {
        ipcRenderer: { invoke: vi.fn().mockResolvedValue(undefined) }
    })
})

afterEach(async () => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) wrapper.unmount()
    }
    wrappers = []
    await nextTick()
    document.body.innerHTML = ''
    // BaseDialog 打开期间锁定 body 滚动；清理残留避免用例间串扰
    document.body.style.removeProperty('overflow')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('ImagePasteNameDialog 渲染与回填', () => {
    it('visible=false 时不渲染对话框语义节点', () => {
        const wrapper = track(
            mount(ImagePasteNameDialog, {
                ...dialogMountOptions,
                props: { visible: false, suggestedName: '' }
            })
        )
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    })

    it('打开时回填建议名并聚焦输入框（建议名默认全选）', async () => {
        const wrapper = mountDialog()
        await flushFocus()

        const input = wrapper.find('.name-input').element as HTMLInputElement
        expect(input.value).toBe('image-20261213-113500')
        expect(document.activeElement).toBe(input)
        // 建议名为自动生成：默认全选，用户直接输入即整体替换
        expect(input.selectionStart).toBe(0)
        expect(input.selectionEnd).toBe('image-20261213-113500'.length)
    })

    it('渲染标题、提示与确认/取消按钮（文案走词典）', () => {
        const wrapper = mountDialog()
        expect(wrapper.find('.title-text').text()).toBe('粘贴图片命名')
        expect(wrapper.find('.hint').text()).toContain('./images/')
        expect(wrapper.find('.btn-confirm').text()).toBe('确认')
        expect(wrapper.find('.btn-cancel').text()).toBe('取消')
    })

    it('关闭后再次打开按新的建议名重新回填', async () => {
        const wrapper = mountDialog()
        await flushFocus()
        await wrapper.setProps({ visible: false })
        await wrapper.setProps({ visible: true, suggestedName: 'image-20261213-120000' })
        await flushFocus()
        expect(inputValue(wrapper)).toBe('image-20261213-120000')
    })
})

describe('ImagePasteNameDialog 提交与校验', () => {
    it('确认合法文件名：emit confirm 且值为 trim 后内容', async () => {
        const wrapper = mountDialog({ suggestedName: '' })
        await wrapper.find('.name-input').setValue('  my-shot  ')
        await wrapper.find('.btn-confirm').trigger('click')

        const confirmed = wrapper.emitted('confirm')
        expect(confirmed).toHaveLength(1)
        expect(confirmed![0][0]).toBe('my-shot')
        expect(wrapper.emitted('close')).toBeUndefined()
        // 无行内错误
        expect(wrapper.find('.error-tip').exists()).toBe(false)
    })

    it('回车提交合法文件名（与点击确认等价）', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.name-input').setValue('my-shot')
        await wrapper.find('.name-input').trigger('keyup.enter')

        expect(wrapper.emitted('confirm')![0][0]).toBe('my-shot')
    })

    it('空文件名：显示「请输入文件名」错误且保持打开、不提交', async () => {
        const wrapper = mountDialog({ suggestedName: '' })
        await wrapper.find('.name-input').setValue('   ')
        await wrapper.find('.btn-confirm').trigger('click')

        expect(wrapper.emitted('confirm')).toBeUndefined()
        expect(wrapper.find('.error-tip').text()).toBe('请输入文件名')
        expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
        // 焦点回到输入框便于直接修正
        expect(document.activeElement).toBe(wrapper.find('.name-input').element)
    })

    it('含非法字符（路径分隔符 / Windows 非法字符）：显示行内错误且保持打开', async () => {
        const wrapper = mountDialog()
        for (const invalidName of [
            'a/b',
            'a\\b',
            'a:b',
            'a*b',
            'a?b',
            'a"b',
            'a<b',
            'a>b',
            'a|b'
        ]) {
            await wrapper.find('.name-input').setValue(invalidName)
            await wrapper.find('.btn-confirm').trigger('click')
            expect(wrapper.find('.error-tip').text()).toBe(
                '文件名不能为空、不能包含 \\ / : * ? " < > | 或以点/空格结尾'
            )
        }
        expect(wrapper.emitted('confirm')).toBeUndefined()
        expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    })

    it('以点结尾 / 含控制字符 / 超长（>255）：显示行内错误，修正后错误消失', async () => {
        const wrapper = mountDialog()

        await wrapper.find('.name-input').setValue('bad-name.')
        await wrapper.find('.btn-confirm').trigger('click')
        expect(wrapper.find('.error-tip').exists()).toBe(true)

        await wrapper.find('.name-input').setValue('bad\u0000name')
        await wrapper.find('.btn-confirm').trigger('click')
        expect(wrapper.find('.error-tip').exists()).toBe(true)

        await wrapper.find('.name-input').setValue('a'.repeat(256))
        await wrapper.find('.btn-confirm').trigger('click')
        expect(wrapper.find('.error-tip').exists()).toBe(true)
        expect(wrapper.emitted('confirm')).toBeUndefined()

        // 输入变化即清除错误提示（避免旧提示残留）
        await wrapper.find('.name-input').setValue('good-name')
        expect(wrapper.find('.error-tip').exists()).toBe(false)
    })
})

describe('ImagePasteNameDialog 取消语义', () => {
    it('取消按钮 emit close（宿主以 null 结算请求）', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(wrapper.emitted('confirm')).toBeUndefined()
    })

    it('标题栏关闭按钮 emit close', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.close-btn').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('ESC emit close（不提交）', async () => {
        const wrapper = mountDialog()
        await flushFocus()
        pressEscape()
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(wrapper.emitted('confirm')).toBeUndefined()
    })
})

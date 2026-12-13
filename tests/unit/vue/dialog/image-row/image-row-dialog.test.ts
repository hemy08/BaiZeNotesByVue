// @vitest-environment jsdom
/**
 * ImageRowDialog.vue 组件测试（2026-12-13 用户需求：图片并排渲染——插入对话框）。
 *
 * 覆盖：
 * 1. 打开时重置为默认 2 项并渲染标题/提示/默认等分宽度；
 * 2. 添加图片（可达 6 项上限后按钮禁用）/ 删除图片 / 均分宽度；
 * 3. 填写地址与图注后「插入」emit 的 HTML 符合格式契约（容器 bz-image-row、两张 figure、
 *    宽度写在 figure 上、figcaption 正确）；
 * 4. 校验：无有效图片显示错误且不关闭、不 emit insert；宽度越界显示行内错误，修正后可通过；
 * 5. 「浏览…」经 IPC.FILE.SELECT_IMAGE 回填：优先 imageSrc、回退 filePath、取消不改现有值；
 * 6. 取消按钮 emit close；关闭后再次打开重置状态。
 *
 * 挂载方式与既有对话框测试一致：BaseDialog 真实外壳 + stub teleport + attachTo body。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

import ImageRowDialog from '@renderer/components/dialogs/medium/ImageRowDialog.vue'
import { IPC } from '../../../../../src/shared/ipc-channels'

/** BaseDialog 默认 <Teleport to="body">，测试时 stub 成内联渲染以便断言 */
const dialogMountOptions = {
    global: { stubs: { teleport: true } },
    attachTo: document.body
}

const invokeMock = vi.fn()
let wrappers: VueWrapper[] = []

function track<T extends VueWrapper>(wrapper: T): T {
    wrappers.push(wrapper)
    return wrapper
}

function mountDialog(props: Record<string, unknown> = {}): VueWrapper {
    return track(
        mount(ImageRowDialog, {
            ...dialogMountOptions,
            props: { visible: true, ...props }
        })
    )
}

/** 图片项数量 */
function itemCount(wrapper: VueWrapper): number {
    return wrapper.findAll('.item-card').length
}

/** 读取第 index 个地址/宽度/图注输入框的值 */
function inputValue(wrapper: VueWrapper, selector: string, index: number): string {
    return (wrapper.findAll(selector)[index].element as HTMLInputElement).value
}

beforeEach(() => {
    invokeMock.mockReset()
    invokeMock.mockResolvedValue(null)
    // BaseDialog 运行时读取能力开关/主题，组件「浏览…」走受限 ipcRenderer.invoke
    vi.stubGlobal('electron', {
        ipcRenderer: { invoke: (...args: unknown[]) => invokeMock(...args) }
    })
    vi.stubGlobal('api', {
        config: { read: vi.fn().mockResolvedValue(null) }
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

describe('ImageRowDialog 渲染与默认项', () => {
    it('打开时渲染标题、提示与默认 2 项（宽度等分 48%）', () => {
        const wrapper = mountDialog()
        expect(wrapper.find('.title-text').text()).toBe('并排图片')
        expect(wrapper.find('.hint').text()).toContain('特殊格式')
        expect(wrapper.find('.hint').text()).toContain('一行并排渲染')
        expect(itemCount(wrapper)).toBe(2)
        expect(inputValue(wrapper, '.width-input', 0)).toBe('48')
        expect(inputValue(wrapper, '.width-input', 1)).toBe('48')
        expect(wrapper.find('.btn-insert').text()).toBe('插入')
        expect(wrapper.find('.btn-cancel').text()).toBe('取消')
    })

    it('visible=false 时不渲染对话框语义节点', () => {
        const wrapper = track(
            mount(ImageRowDialog, { ...dialogMountOptions, props: { visible: false } })
        )
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    })

    it('关闭后再次打开重置为默认 2 项并清空错误', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.add-btn').trigger('click')
        await wrapper.find('.btn-insert').trigger('click')
        expect(wrapper.find('.error-tip').exists()).toBe(true)

        await wrapper.setProps({ visible: false })
        await wrapper.setProps({ visible: true })
        await nextTick()

        expect(itemCount(wrapper)).toBe(2)
        expect(wrapper.find('.error-tip').exists()).toBe(false)
        expect(inputValue(wrapper, '.width-input', 0)).toBe('48')
    })
})

describe('ImageRowDialog 图片项增删与均分宽度', () => {
    it('添加图片：逐项追加，达到 6 项上限后按钮禁用', async () => {
        const wrapper = mountDialog()
        expect(itemCount(wrapper)).toBe(2)

        for (let index = 0; index < 4; index += 1) {
            await wrapper.find('.add-btn').trigger('click')
        }

        expect(itemCount(wrapper)).toBe(6)
        expect(wrapper.find('.add-btn').attributes('disabled')).toBeDefined()
    })

    it('删除图片：移除指定项', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.add-btn').trigger('click')
        expect(itemCount(wrapper)).toBe(3)

        await wrapper.findAll('.remove-btn')[1].trigger('click')
        expect(itemCount(wrapper)).toBe(2)
    })

    it('均分宽度：按当前项数重算等分宽度（3 项 → 均 31%）', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.add-btn').trigger('click')
        // 先手动改一个宽度，验证「均分」会覆盖
        await wrapper.findAll('.width-input')[0].setValue('90')
        expect(inputValue(wrapper, '.width-input', 0)).toBe('90')

        await wrapper.find('.distribute-btn').trigger('click')

        for (const input of wrapper.findAll('.width-input')) {
            expect((input.element as HTMLInputElement).value).toBe('31')
        }
    })
})

describe('ImageRowDialog 插入产物（格式契约）', () => {
    it('填写两张图片后插入：HTML 含容器类与两张 figure，宽度写在 figure 上', async () => {
        const wrapper = mountDialog()
        const sources = wrapper.findAll('.source-input')
        await sources[0].setValue('./images/a.png')
        await sources[1].setValue('./images/b.png')
        await wrapper.findAll('.caption-input')[0].setValue('图A')

        await wrapper.find('.btn-insert').trigger('click')

        const inserted = wrapper.emitted('insert')
        expect(inserted).toHaveLength(1)
        const html = String(inserted![0][0])
        expect(html).toBe(
            '<div class="bz-image-row">\n' +
                '<figure style="width:48%"><img src="./images/a.png" alt="image"><figcaption>图A</figcaption></figure>\n' +
                '<figure style="width:48%"><img src="./images/b.png" alt="image"></figure>\n' +
                '</div>'
        )
        // 插入后关闭对话框（宿主统一经 handleDialogInsert 写入编辑器）
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('未填写地址的项被忽略，只输出有效图片', async () => {
        const wrapper = mountDialog()
        await wrapper.findAll('.source-input')[1].setValue('./images/only.png')
        await wrapper.find('.btn-insert').trigger('click')

        const html = String(wrapper.emitted('insert')![0][0])
        expect(html.match(/<figure /g)).toHaveLength(1)
        expect(html).toContain('src="./images/only.png"')
        expect(html).toContain('style="width:48%"')
    })

    it('宽度单位改为 px 后按 px 输出', async () => {
        const wrapper = mountDialog()
        await wrapper.findAll('.source-input')[0].setValue('./images/a.png')
        await wrapper.findAll('.width-input')[0].setValue('320')
        await wrapper.findAll('.unit-select')[0].setValue('px')
        await wrapper.find('.btn-insert').trigger('click')

        const html = String(wrapper.emitted('insert')![0][0])
        expect(html).toContain('<figure style="width:320px">')
    })
})

describe('ImageRowDialog 校验', () => {
    it('无有效图片：显示错误提示、不关闭、不 emit insert', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.btn-insert').trigger('click')

        expect(wrapper.find('.error-tip').text()).toBe('请至少填写一张图片地址')
        expect(wrapper.emitted('insert')).toBeUndefined()
        expect(wrapper.emitted('close')).toBeUndefined()
        expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    })

    it('宽度越界（% 500）：显示行内错误，修正为合法值后可插入', async () => {
        const wrapper = mountDialog()
        await wrapper.findAll('.source-input')[0].setValue('./images/a.png')
        await wrapper.findAll('.width-input')[0].setValue('500')
        await wrapper.find('.btn-insert').trigger('click')

        expect(wrapper.emitted('insert')).toBeUndefined()
        expect(wrapper.findAll('.width-error')).toHaveLength(1)
        expect(wrapper.find('.error-tip').text()).toContain('宽度需在 5%~100% 或 10~4000px 之间')
        expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

        // 单位改为 px（500px 合法）→ 行内错误清除，可正常插入
        await wrapper.findAll('.unit-select')[0].setValue('px')
        expect(wrapper.findAll('.width-error')).toHaveLength(0)
        await wrapper.find('.btn-insert').trigger('click')
        expect(String(wrapper.emitted('insert')![0][0])).toContain('style="width:500px"')
    })

    it('宽度被清空（NaN）：显示行内错误且不关闭', async () => {
        const wrapper = mountDialog()
        await wrapper.findAll('.source-input')[0].setValue('./images/a.png')
        await wrapper.findAll('.width-input')[0].setValue('')

        await wrapper.find('.btn-insert').trigger('click')

        expect(wrapper.findAll('.width-error')).toHaveLength(1)
        expect(wrapper.emitted('insert')).toBeUndefined()
    })
})

describe('ImageRowDialog「浏览…」本地图片回填', () => {
    it('优先使用 imageSrc（相对引用）', async () => {
        invokeMock.mockResolvedValueOnce({
            canceled: false,
            filePath: 'C:\\docs\\a.png',
            imageSrc: './images/a.png'
        })
        const wrapper = mountDialog()
        await wrapper.findAll('.browse-btn')[0].trigger('click')
        await flushPromises()

        expect(invokeMock).toHaveBeenCalledWith(IPC.FILE.SELECT_IMAGE)
        expect(inputValue(wrapper, '.source-input', 0)).toBe('./images/a.png')
    })

    it('imageSrc 缺失时回退 filePath', async () => {
        invokeMock.mockResolvedValueOnce({
            canceled: false,
            filePath: 'C:\\docs\\b.png',
            imageSrc: null
        })
        const wrapper = mountDialog()
        await wrapper.findAll('.browse-btn')[1].trigger('click')
        await flushPromises()

        expect(inputValue(wrapper, '.source-input', 1)).toBe('C:\\docs\\b.png')
    })

    it('取消选择不改变现有地址', async () => {
        invokeMock.mockResolvedValueOnce({
            canceled: true,
            filePath: null,
            imageSrc: null
        })
        const wrapper = mountDialog()
        await wrapper.findAll('.source-input')[0].setValue('./images/keep.png')
        await wrapper.findAll('.browse-btn')[0].trigger('click')
        await flushPromises()

        expect(inputValue(wrapper, '.source-input', 0)).toBe('./images/keep.png')
    })

    it('IPC 异常时不打断编辑（地址保持原值）', async () => {
        invokeMock.mockRejectedValueOnce(new Error('ipc down'))
        const wrapper = mountDialog()
        await wrapper.findAll('.source-input')[0].setValue('./images/keep.png')
        await wrapper.findAll('.browse-btn')[0].trigger('click')
        await flushPromises()

        expect(inputValue(wrapper, '.source-input', 0)).toBe('./images/keep.png')
    })
})

describe('ImageRowDialog 取消语义', () => {
    it('取消按钮只 emit close（不插入）', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.btn-cancel').trigger('click')

        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(wrapper.emitted('insert')).toBeUndefined()
    })

    it('标题栏关闭按钮 emit close', async () => {
        const wrapper = mountDialog()
        await wrapper.find('.close-btn').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(wrapper.emitted('insert')).toBeUndefined()
    })
})

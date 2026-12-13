// @vitest-environment jsdom
/**
 * 1.5.7 终端工具（阶段 B）：WorkSpace 右侧边栏终端入口 + 终端面板布局 + 与 AI 面板互斥。
 *
 * 1.5.7 体验调整（用户需求「右侧边栏的 LLM WIKI 和终端按钮要一直在，点击打开工具，再次
 * 点击收起工具」）：终端入口**常驻**——面板显示时入口不隐藏，点击在「打开 / 收起」间
 * toggle（面板展开时按钮高亮、title/aria-label 变为「收起终端」、aria-expanded=true）。
 *
 * 覆盖：
 * 1. 传统模式 / LLM Wiki 模式下右侧边栏终端入口都显示（编辑区可见时），非编辑区容器隐藏；
 * 2. 点击入口打开终端面板（右侧停靠、宽度默认 360、编辑区让位 = 可用宽度 − 面板 − 分隔条）；
 * 3. 入口 toggle：面板显示时再次点击收起（组件仍挂载、会话保留），点击第三次重新展开；
 * 4. 与 AI 面板互斥：打开终端时 AI 面板容器隐藏但收起/宽度持久化状态不变，切回 AI 时
 *    终端容器卸载（回收 pty）、AI 面板恢复；LLM Wiki 模式默认仍展示 AI 面板；
 * 5. 分离条：拖动 / 键盘 ←→±16 / Home 0 / End 最大 / 双击复位 360，宽度持久化；
 * 6. 宽度按可用宽度夹取（持久化超宽值渲染时夹取、偏好不覆盖）；
 * 7. 工作区模式切换成功后右侧交还 AI 面板（watch 接线）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent } from 'vue'
import * as fs from 'fs'
import * as path from 'path'
import EventBus from '@renderer/common/event-bus/event-bus'
import { EVENT_BUS } from '@renderer/common/event-bus/event-bus-events'
import WorkSpace from '@renderer/components/WorkSpaceArea/WorkSpace.vue'
import * as workspaceModeModule from '@renderer/composables/useWorkspaceMode'
import * as workspaceModeSwitchModule from '@renderer/composables/useWorkspaceModeSwitch'
import {
    TERMINAL_PANEL_WIDTH,
    TERMINAL_PANEL_WIDTH_STORAGE_KEY,
    resetTerminalPanelStateForTesting,
    terminalPanelState
} from '../../../../src/renderer/src/components/terminal/terminal-panel-state'
import {
    resetLlmWikiWorkbenchStateForTesting,
    setLlmWikiAiPanelWidth,
    llmWikiWorkbenchState
} from '../../../../src/renderer/src/components/llm-wiki/wiki/llm-wiki-workbench'
import { t } from '../../../../src/renderer/src/common/i18n'

// ============ 工作区模式 mock（测试内可切换 llm-wiki / traditional） ============
vi.mock('@renderer/composables/useWorkspaceMode', async () => {
    const { computed, reactive } = await import('vue')
    const state = reactive({ llmWiki: false })
    return {
        __testWorkspaceModeState: state,
        useWorkspaceMode: () => ({
            workspaceMode: computed(() => (state.llmWiki ? 'llm-wiki' : 'traditional')),
            isLlmWikiMode: computed(() => state.llmWiki)
        }),
        disposeWorkspaceModeListener: () => undefined
    }
})

// ============ 工作区模式切换 mock（断言点击 AI 入口不再触发 requestSwitchToLlmWiki） ============
vi.mock('@renderer/composables/useWorkspaceModeSwitch', async () => {
    const { reactive } = await import('vue')
    const state = reactive({ visible: false, busy: false })
    return {
        workspaceModeSwitchState: state,
        requestSwitchToLlmWiki: vi.fn(),
        switchToTraditional: vi.fn(),
        confirmSwitchToLlmWiki: vi.fn(),
        cancelWorkspaceModeSwitch: vi.fn()
    }
})

// ============ 迁移弹窗桩（异步组件消费，需 __esModule 标记） ============
vi.mock('@renderer/components/dialogs/simple/MigrationWizardDialog.vue', async () => {
    const { defineComponent } = await import('vue')
    return {
        __esModule: true,
        // eslint-disable-next-line vue/one-component-per-file -- 测试桩组件：对话框自身行为由专门用例覆盖
        default: defineComponent({
            name: 'MigrationWizardDialogStub',
            template: '<div class="migration-wizard-dialog-stub" />'
        })
    }
})

// ============ AI 面板桩（只保留收起事件；避免加载真实面板依赖） ============
vi.mock('@renderer/components/llm-wiki/ai/LlmAiPanel.vue', async () => {
    const { defineComponent, h: render } = await import('vue')
    return {
        __esModule: true,
        // eslint-disable-next-line vue/one-component-per-file -- 测试桩组件：仅保留收起事件契约，隔离真实 AI 面板依赖
        default: defineComponent({
            name: 'LlmAiPanelStub',
            props: {
                documentName: { type: String, default: '' },
                selectionText: { type: String, default: '' },
                collapsed: { type: Boolean, default: false }
            },
            emits: ['toggle-collapse', 'reset-width'],
            setup(_props, { emit }) {
                return () =>
                    render('div', { class: 'llm-ai-panel-stub' }, [
                        render('button', {
                            class: 'llm-ai-panel-collapse',
                            onClick: () => emit('toggle-collapse')
                        })
                    ])
            }
        })
    }
})

// ============ 终端面板桩（异步组件消费，需 __esModule 标记） ============
vi.mock('@renderer/components/terminal/TerminalPanel.vue', async () => {
    const { defineComponent, h: render } = await import('vue')
    return {
        __esModule: true,
        // eslint-disable-next-line vue/one-component-per-file -- 测试桩组件：仅保留收起事件契约，避免加载真实 xterm 依赖
        default: defineComponent({
            name: 'TerminalPanelStub',
            emits: ['toggle-collapse'],
            setup(_props, { emit }) {
                return () =>
                    render('div', { class: 'terminal-panel-stub' }, [
                        render('button', {
                            class: 'terminal-panel-stub-collapse',
                            onClick: () => emit('toggle-collapse')
                        })
                    ])
            }
        })
    }
})

// ============ 其余子组件最小桩（只保留宽度 props 契约） ============
// eslint-disable-next-line vue/one-component-per-file -- 测试桩组件：仅保留 mdContainerWidth props 契约
const MdContainerStub = defineComponent({
    name: 'MdContainerStub',
    props: { mdContainerWidth: { type: String, default: '' } },
    template: '<div class="md-container-stub" :data-width="mdContainerWidth" />'
})

const STUBS = {
    NaviTab: true,
    ResManager: true,
    MdContainer: MdContainerStub,
    PluginTools: true,
    HemyTools: true
}

const testWorkspaceModeState = (
    workspaceModeModule as unknown as { __testWorkspaceModeState: { llmWiki: boolean } }
).__testWorkspaceModeState

const workspaceModeSwitchMock = workspaceModeSwitchModule as unknown as {
    requestSwitchToLlmWiki: ReturnType<typeof vi.fn>
}

let wrapper: VueWrapper | null = null
let ipcOnMock: ReturnType<typeof vi.fn>
let ipcRemoveListenerMock: ReturnType<typeof vi.fn>

/** 覆盖 jsdom 只读的 window.innerWidth，模拟真实窗口尺寸 */
function setInnerWidth(width: number): void {
    Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: width
    })
}

/** 派发 window 级鼠标事件（分隔条拖拽监听挂在 window 上） */
function dispatchWindowMouse(type: 'mousemove' | 'mouseup', clientX = 0): void {
    window.dispatchEvent(new MouseEvent(type, { clientX }))
}

async function mountWorkspace(): Promise<VueWrapper> {
    const mounted = mount(WorkSpace, {
        global: { stubs: STUBS },
        attachTo: document.body
    })
    await flushPromises()
    await flushPromises()
    return mounted
}

/** 元素内联宽度（px 字符串） */
function widthOf(mounted: VueWrapper, selector: string): string {
    const element = mounted.find(selector).element as HTMLElement | undefined
    return element ? element.style.width : ''
}

/** 面板宽度（数值 px） */
function terminalPanelWidthPx(mounted: VueWrapper): number {
    return parseInt(widthOf(mounted, '#terminal-panel-container'), 10) || 0
}

/** 执行容器相关测试后回到编辑区，避免影响后续用例 */
async function showMdContainer(): Promise<void> {
    EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'md')
    await flushPromises()
}

/** 打开终端面板（右侧边栏入口） */
async function openTerminalFromSidebar(mounted: VueWrapper): Promise<void> {
    await mounted.find('#terminal-sidebar-entry').trigger('click')
    await flushPromises()
    await flushPromises()
}

beforeEach(() => {
    setInnerWidth(1200)
    testWorkspaceModeState.llmWiki = false
    window.localStorage.clear()
    resetTerminalPanelStateForTesting()
    resetLlmWikiWorkbenchStateForTesting()
    workspaceModeSwitchMock.requestSwitchToLlmWiki.mockClear()
    ipcOnMock = vi.fn()
    ipcRemoveListenerMock = vi.fn()
    vi.stubGlobal('electron', {
        ipcRenderer: { on: ipcOnMock, removeListener: ipcRemoveListenerMock }
    })
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    resetTerminalPanelStateForTesting()
    resetLlmWikiWorkbenchStateForTesting()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

describe('WorkSpace 右侧边栏终端入口：显示条件', () => {
    it('传统模式：编辑区可见时显示终端入口（纯图标按钮 + i18n title/aria-label）', async () => {
        wrapper = await mountWorkspace()

        const entry = wrapper.find('#right-navi #terminal-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.element.tagName).toBe('BUTTON')
        expect(entry.attributes('type')).toBe('button')
        expect(entry.attributes('title')).toBe(t('editorUi.terminalPanel.entryTitle'))
        expect(entry.attributes('aria-label')).toBe(t('editorUi.terminalPanel.entryAriaLabel'))
        expect(entry.attributes('aria-expanded')).toBe('false')
        expect(entry.attributes('data-terminal-entry-expanded')).toBe('false')
        expect(entry.classes()).not.toContain('terminal-sidebar-entry--active')
        // 面板尚未打开（容器不存在）时不关联 aria-controls 目标（与 AI 入口同口径）
        expect(entry.attributes('aria-controls')).toBeUndefined()
        // 图标为 24 网格 stroke 1.5（无 emoji / 无位图资产）
        const svg = entry.find('svg')
        expect(svg.attributes('viewBox')).toBe('0 0 24 24')
        expect(svg.attributes('stroke-width')).toBe('1.5')
        expect(svg.attributes('stroke')).toBe('currentColor')
        // 入口不占编辑区宽度
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        // 未打开面板：容器不渲染
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(false)
    })

    it('LLM Wiki 模式：默认 AI 面板展开时两个入口都常驻（AI=收起语义，终端=打开语义）', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(wrapper.find('#terminal-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#terminal-sidebar-entry').attributes('aria-expanded')).toBe('false')
        // 1.5.7 体验调整：AI 面板展开时 AI 入口同样常驻（点击收起）
        const aiEntry = wrapper.find('#llm-ai-sidebar-entry')
        expect(aiEntry.exists()).toBe(true)
        expect(aiEntry.attributes('aria-expanded')).toBe('true')
        expect(aiEntry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryClose'))
    })

    it('非编辑区容器（插件/工具/HTML/PDF）时两个入口仍常驻，返回编辑区保持', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        for (const container of ['plugins', 'tools']) {
            EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, container)
            await flushPromises()
            expect(wrapper.find('#terminal-sidebar-entry').exists(), container).toBe(true)
            expect(wrapper.find('#llm-ai-sidebar-entry').exists(), container).toBe(true)
        }

        await showMdContainer()
        expect(wrapper.find('#terminal-sidebar-entry').exists()).toBe(true)
    })
})

describe('WorkSpace 终端面板：打开 / 布局 / 分隔条（传统模式）', () => {
    it('点击入口打开：右侧渲染终端面板 360px、编辑区让位、入口常驻且转为收起语义、分隔条无障碍属性', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)

        expect(terminalPanelState.visible).toBe(true)
        expect(terminalPanelState.active).toBe('terminal')
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(true)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
        expect(wrapper.find('.terminal-panel-stub').exists()).toBe(true)
        expect(terminalPanelWidthPx(wrapper)).toBe(TERMINAL_PANEL_WIDTH.DEFAULT)
        // 编辑区 = 818 − 360 − 5 = 453
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
        // 1.5.7 体验调整：面板显示时入口不隐藏（再次点击 = 收起），无障碍状态/文案同步
        const entry = wrapper.find('#terminal-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.attributes('aria-expanded')).toBe('true')
        expect(entry.attributes('data-terminal-entry-expanded')).toBe('true')
        expect(entry.attributes('aria-controls')).toBe('terminal-panel-container')
        expect(entry.attributes('title')).toBe(t('editorUi.terminalPanel.entryCloseTitle'))
        expect(entry.attributes('aria-label')).toBe(t('editorUi.terminalPanel.entryClose'))
        expect(entry.classes()).toContain('terminal-sidebar-entry--active')

        const splitter = wrapper.find('#terminal-splitter')
        expect(splitter.exists()).toBe(true)
        expect(splitter.attributes('role')).toBe('separator')
        expect(splitter.attributes('aria-orientation')).toBe('vertical')
        expect(splitter.attributes('aria-controls')).toBe('terminal-panel-container')
        expect(splitter.attributes('tabindex')).toBe('0')
        expect((splitter.element as HTMLElement).style.width).toBe('4px')
        expect(splitter.attributes('aria-valuenow')).toBe('360')
        expect(splitter.attributes('aria-valuemin')).toBe('0')
        expect(splitter.attributes('aria-valuemax')).toBe('814')
        expect(splitter.attributes('title')).toBe(t('editorUi.terminalPanel.splitterHint'))
    })

    it('面板头部「收起」：容器隐藏且宽度 0（组件仍挂载）、编辑区恢复、入口保持并转为打开语义', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)

        await wrapper.find('.terminal-panel-stub-collapse').trigger('click')
        await flushPromises()

        expect(terminalPanelState.collapsed).toBe(true)
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(true)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(false)
        expect(terminalPanelWidthPx(wrapper)).toBe(0)
        expect(wrapper.find('#terminal-splitter').exists()).toBe(false)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        // 收起后面板组件仍挂载（运行中的终端会话保留）
        expect(wrapper.find('.terminal-panel-stub').exists()).toBe(true)
        const entry = wrapper.find('#right-navi #terminal-sidebar-entry')
        expect(entry.exists()).toBe(true)
        // 收起态容器仍挂载：入口可关联面板并声明 aria-expanded=false，文案回到「打开终端」
        expect(entry.attributes('aria-controls')).toBe('terminal-panel-container')
        expect(entry.attributes('aria-expanded')).toBe('false')
        expect(entry.attributes('title')).toBe(t('editorUi.terminalPanel.entryTitle'))
        expect(entry.attributes('aria-label')).toBe(t('editorUi.terminalPanel.entryAriaLabel'))
        expect(entry.classes()).not.toContain('terminal-sidebar-entry--active')
        expect(
            (wrapper.find('#right-navi').element as HTMLElement).dataset.terminalEntryVisible
        ).toBe('true')

        // 再次点击入口重新展开（恢复上次宽度）
        await openTerminalFromSidebar(wrapper)
        expect(terminalPanelState.collapsed).toBe(false)
        expect(terminalPanelWidthPx(wrapper)).toBe(TERMINAL_PANEL_WIDTH.DEFAULT)
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
        expect(wrapper.find('#terminal-sidebar-entry').attributes('aria-expanded')).toBe('true')
    })

    it('切到插件容器时面板隐藏、会话保留；返回编辑区恢复（与 AI 面板同口径）', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)

        EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'plugins')
        await flushPromises()
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(false)
        expect(wrapper.find('.terminal-panel-stub').exists()).toBe(true)
        expect(wrapper.find('#terminal-sidebar-entry').exists()).toBe(true)

        await showMdContainer()
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
    })

    it('拖动分隔条改变宽度并在 mouseup 持久化；编辑区同步让位', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)

        await wrapper.find('#terminal-splitter').trigger('mousedown', { clientX: 800 })
        dispatchWindowMouse('mousemove', 700)
        await flushPromises()

        // delta = 800 − 700 = 100 → 面板 460；编辑区 818 − 460 − 5 = 353
        expect(terminalPanelWidthPx(wrapper)).toBe(460)
        expect(widthOf(wrapper, '#md-container')).toBe('354px')
        expect(window.localStorage.getItem(TERMINAL_PANEL_WIDTH_STORAGE_KEY)).toBeNull()

        dispatchWindowMouse('mouseup')
        await flushPromises()
        expect(window.localStorage.getItem(TERMINAL_PANEL_WIDTH_STORAGE_KEY)).toBe('460')
        expect(terminalPanelState.width).toBe(460)
    })

    it('拖动边界：向左占满工作区（814、编辑区 0）/ 向右缩到 0（编辑区 814、面板保留）', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)

        await wrapper.find('#terminal-splitter').trigger('mousedown', { clientX: 800 })
        dispatchWindowMouse('mousemove', -2000)
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(814)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')

        await wrapper.find('#terminal-splitter').trigger('mousedown', { clientX: 500 })
        dispatchWindowMouse('mousemove', 5000)
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('814px')
        expect(wrapper.find('#terminal-panel-container').classes()).toContain(
            'terminal-panel-container--zero-width'
        )
        dispatchWindowMouse('mouseup')
        await flushPromises()
        expect(window.localStorage.getItem(TERMINAL_PANEL_WIDTH_STORAGE_KEY)).toBe('0')
    })

    it('键盘：← 变宽 / → 变窄 ±16，Home 0 / End 814，双击复位 360 并持久化', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)
        const splitter = wrapper.find('#terminal-splitter')

        await splitter.trigger('keydown', { key: 'ArrowLeft' })
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(376)

        await splitter.trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(360)

        await splitter.trigger('keydown', { key: 'Home' })
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(0)
        expect(window.localStorage.getItem(TERMINAL_PANEL_WIDTH_STORAGE_KEY)).toBe('0')

        await splitter.trigger('keydown', { key: 'End' })
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(814)
        expect(splitter.attributes('aria-valuenow')).toBe('814')

        await splitter.trigger('dblclick')
        await flushPromises()
        expect(terminalPanelWidthPx(wrapper)).toBe(TERMINAL_PANEL_WIDTH.DEFAULT)
        expect(window.localStorage.getItem(TERMINAL_PANEL_WIDTH_STORAGE_KEY)).toBe('360')
    })

    it('持久化超宽宽度：渲染时按可用宽度夹取（814），用户偏好 9999 不被覆盖', async () => {
        window.localStorage.setItem(TERMINAL_PANEL_WIDTH_STORAGE_KEY, '9999')
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)

        expect(terminalPanelState.width).toBe(9999)
        expect(terminalPanelWidthPx(wrapper)).toBe(814)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
    })
})

describe('WorkSpace 右侧边栏终端入口：常驻 + toggle（1.5.7 体验调整）', () => {
    it('传统模式：面板展开时入口常驻，再次点击收起（组件仍挂载、编辑区恢复），第三次点击重新展开', async () => {
        wrapper = await mountWorkspace()

        await openTerminalFromSidebar(wrapper)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
        expect(terminalPanelState.collapsed).toBe(false)
        const openedEntry = wrapper.find('#terminal-sidebar-entry')
        expect(openedEntry.exists()).toBe(true)
        expect(openedEntry.attributes('aria-expanded')).toBe('true')

        // 第二次点击：收起（不关闭会话——visible 仍为 true、组件仍挂载）
        await openedEntry.trigger('click')
        await flushPromises()
        expect(terminalPanelState.visible).toBe(true)
        expect(terminalPanelState.collapsed).toBe(true)
        expect(terminalPanelState.active).toBe('terminal')
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(false)
        expect(terminalPanelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        expect(wrapper.find('#terminal-splitter').exists()).toBe(false)
        expect(wrapper.find('.terminal-panel-stub').exists()).toBe(true)
        const collapsedEntry = wrapper.find('#terminal-sidebar-entry')
        expect(collapsedEntry.exists()).toBe(true)
        expect(collapsedEntry.attributes('aria-expanded')).toBe('false')
        expect(collapsedEntry.classes()).not.toContain('terminal-sidebar-entry--active')

        // 第三次点击：重新展开（沿用持久化宽度 360）
        await collapsedEntry.trigger('click')
        await flushPromises()
        expect(terminalPanelState.collapsed).toBe(false)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
        expect(terminalPanelWidthPx(wrapper)).toBe(TERMINAL_PANEL_WIDTH.DEFAULT)
        expect(wrapper.find('#terminal-sidebar-entry').attributes('aria-expanded')).toBe('true')
    })

    it('LLM Wiki 模式：终端入口 toggle 只改终端收起态，AI 面板收起/宽度状态零改写', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiAiPanelWidth(420)
        wrapper = await mountWorkspace()

        await openTerminalFromSidebar(wrapper)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
        // 打开终端不改写 AI 面板状态
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(420)

        // 再次点击终端入口：收起终端，active 仍为 terminal，AI 保持隐藏与状态不变
        await wrapper.find('#terminal-sidebar-entry').trigger('click')
        await flushPromises()
        expect(terminalPanelState.collapsed).toBe(true)
        expect(terminalPanelState.active).toBe('terminal')
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(420)
        // 两个入口都常驻：AI 入口仍为「打开 AI 助手」语义（点击可交还右侧）
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('false')
    })

    it('静态契约：终端入口常驻（仅编辑区可见时渲染）、纯图标、两态文案/aria/active 类 + 令牌', () => {
        const workspaceSource = fs.readFileSync(
            path.resolve(
                __dirname,
                '../../../../src/renderer/src/components/WorkSpaceArea/WorkSpace.vue'
            ),
            'utf8'
        )
        const rightNaviStart = workspaceSource.indexOf('id="right-navi"')
        const rightNaviBlock = workspaceSource.slice(
            rightNaviStart,
            workspaceSource.indexOf('</div>', workspaceSource.indexOf('<NaviTab position="right"'))
        )
        // 入口 DOM：纯图标按钮（无文本子节点），title/aria-label 绑定两态文案
        expect(rightNaviBlock).toContain('id="terminal-sidebar-entry"')
        expect(rightNaviBlock).toContain('data-terminal-entry="true"')
        expect(rightNaviBlock).toContain(':title="terminalSidebarEntryTitle"')
        expect(rightNaviBlock).toContain(':aria-label="terminalSidebarEntryLabel"')
        expect(rightNaviBlock).toContain(":aria-expanded=\"showTerminalPanel ? 'true' : 'false'\"")
        expect(rightNaviBlock).toContain(
            ':class="{ \'terminal-sidebar-entry--active\': showTerminalPanel }"'
        )
        expect(rightNaviBlock).toContain('aria-hidden="true"')
        // i18n 两态：打开（既有键）与收起（1.5.7 新增键）
        expect(workspaceSource).toContain("t('editorUi.terminalPanel.entryTitle')")
        expect(workspaceSource).toContain("t('editorUi.terminalPanel.entryAriaLabel')")
        expect(workspaceSource).toContain("t('editorUi.terminalPanel.entryCloseTitle')")
        expect(workspaceSource).toContain("t('editorUi.terminalPanel.entryClose')")
        // 常驻语义：入口可见性只由「编辑区可见」决定，不再依赖面板显示态
        const entryVisibilityBlock = workspaceSource.slice(
            workspaceSource.indexOf('const showTerminalSidebarEntry = computed(')
        )
        expect(entryVisibilityBlock.slice(0, 120)).not.toContain('showTerminalPanel')
        expect(workspaceSource).toContain('const isEditingAreaVisible = computed(')
        // 点击 toggle：显示中 → toggleTerminalCollapsed；否则 openTerminalPanel
        const clickHandlerBlock = workspaceSource
            .slice(workspaceSource.indexOf('function handleTerminalSidebarEntryClick('))
            .slice(0, 400)
        expect(clickHandlerBlock).toContain('if (showTerminalPanel.value)')
        expect(clickHandlerBlock).toContain('toggleTerminalCollapsed()')
        expect(clickHandlerBlock).toContain('openTerminalPanel()')
        // 样式：图标按钮走令牌 + 展开态高亮（--ui-accent-soft / --ui-accent）
        const entryBlock = workspaceSource.slice(
            workspaceSource.indexOf('.terminal-sidebar-entry {')
        )
        expect(entryBlock).toContain('cursor: pointer')
        expect(entryBlock).toContain('var(--ui-accent')
        expect(entryBlock).toContain('background-color: var(--bz-shell-surface')
        const activeBlock = workspaceSource.slice(
            workspaceSource.indexOf('.terminal-sidebar-entry--active')
        )
        expect(activeBlock).toContain('var(--ui-accent-soft')
        expect(activeBlock).toContain('var(--ui-accent, var(--theme-accent-color))')
        // 纯图标：按钮内 svg 为 24 网格 stroke 1.5（无 emoji / 位图资产）
        expect(rightNaviBlock).toContain('viewBox="0 0 24 24"')
        expect(rightNaviBlock).toContain('stroke-width="1.5"')
        expect(rightNaviBlock).not.toContain('<img')
    })
})

describe('WorkSpace 终端面板：与 AI 面板互斥（LLM Wiki 模式）', () => {
    it('打开终端：AI 面板容器隐藏但状态不改写；切回 AI 时终端容器卸载、AI 面板恢复', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiAiPanelWidth(420)
        wrapper = await mountWorkspace()

        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('420px')
        expect(widthOf(wrapper, '#md-container')).toBe('394px')

        await openTerminalFromSidebar(wrapper)

        // 终端占据右侧；AI 面板容器隐藏（v-show），但挂载状态与持久化宽度不变
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(420)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('0px')
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
        // 1.5.7 体验调整：两个入口都常驻——AI 入口可切回（打开语义），终端入口可再次点击收起
        const aiEntry = wrapper.find('#llm-ai-sidebar-entry')
        expect(aiEntry.exists()).toBe(true)
        expect(aiEntry.attributes('aria-expanded')).toBe('false')
        expect(aiEntry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        const terminalEntry = wrapper.find('#terminal-sidebar-entry')
        expect(terminalEntry.exists()).toBe(true)
        expect(terminalEntry.attributes('aria-expanded')).toBe('true')
        expect(terminalEntry.attributes('title')).toBe(t('editorUi.terminalPanel.entryCloseTitle'))

        // 切回 AI：终端容器卸载（组件卸载链路回收 pty），AI 面板恢复原宽度
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        expect(terminalPanelState.active).toBe('ai')
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('420px')
        expect(widthOf(wrapper, '#md-container')).toBe('394px')
        // 两个入口仍常驻；终端入口回到「打开终端」语义
        expect(wrapper.find('#terminal-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
        expect(wrapper.find('#terminal-sidebar-entry').attributes('aria-expanded')).toBe('false')
        expect(wrapper.find('#terminal-sidebar-entry').attributes('title')).toBe(
            t('editorUi.terminalPanel.entryTitle')
        )
    })

    it('AI 面板已收起时点击终端入口：AI 保持收起；切回 AI 时入口展开面板', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        await wrapper.find('.llm-ai-panel-collapse').trigger('click')
        await flushPromises()
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('false')

        await openTerminalFromSidebar(wrapper)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)

        // LLM Wiki 模式 AI 入口点击 = 展开面板（沿用既有收起态展开语义）
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()
        expect(terminalPanelState.active).toBe('ai')
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(false)
    })

    it('右侧被终端占据但 AI 已展开时点击 AI 入口：只交还右侧、不误收起 AI 面板', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)
        expect(terminalPanelState.active).toBe('terminal')
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)

        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        expect(terminalPanelState.active).toBe('ai')
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(false)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        // 此时再次点击 AI 入口才收起（toggle 语义从「已展开」起算）
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
    })

    it('传统模式点击 AI 入口：直接打开 AI 面板并交还右侧（终端容器卸载），不触发模式切换', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)
        expect(wrapper.find('#terminal-panel-container').isVisible()).toBe(true)

        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        // 用户反馈：打开 AI 助手不进行工作区模式切换（模式切换只由右上角切换按钮完成）
        expect(workspaceModeSwitchMock.requestSwitchToLlmWiki).not.toHaveBeenCalled()
        // 右侧互斥真源切回 AI：终端容器卸载（组件卸载链路回收 pty），AI 面板挂载并显示
        expect(terminalPanelState.active).toBe('ai')
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
    })

    it('工作区模式切换到 LLM Wiki 成功后：右侧交还 AI 面板（watch 接线）', async () => {
        wrapper = await mountWorkspace()
        await openTerminalFromSidebar(wrapper)
        expect(terminalPanelState.active).toBe('terminal')

        testWorkspaceModeState.llmWiki = true
        await flushPromises()

        expect(terminalPanelState.active).toBe('ai')
        expect(wrapper.find('#terminal-panel-container').exists()).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
    })
})

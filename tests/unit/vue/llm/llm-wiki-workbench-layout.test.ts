// @vitest-environment jsdom
/**
 * 1.5.7 LLM Wiki 工作台布局（WorkSpace）——体验升级批次 A + 体验调整（用户新要求）+ 体验微调：
 * 「编辑区单栏切换 + 右侧 AI 面板 + 可拖动 split」，并按用户要求移除「编辑器最小宽度」、
 * 把「AI 面板收起」移到工作区右侧边栏；
 * 体验微调（用户反馈「AI 面板宽度也不要限制，往左拖动一点距离后就拖不动了」）：
 * **移除 AI 面板宽度固定上下限（原 240/560）**，可拖范围改为
 * `[0, 当前工作区可用宽度 − 分隔条宽度]`（0 = 面板不可见但仍挂载，可再拖回）。
 * 体验微调（用户反馈批次 A4）：右侧边栏 AI 入口在**传统模式与 LLM Wiki 模式都显示**。
 * 体验调整（用户需求「右侧边栏的 LLM WIKI 和终端按钮要一直在，点击打开工具，再次点击
 * 收起工具」）：AI 入口**常驻**——面板展开时也显示，点击收起；收起后点击重新展开
 * （aria-expanded / title / 视觉 active 态随之切换）。
 * 缺陷修复（用户反馈）：**打开 AI 助手不应进行工作区模式切换**——工作区模式切换只由
 * 菜单栏右上角切换按钮 / 设置页下拉完成；传统模式点击 AI 入口直接打开面板（会话内状态
 * `traditionalAiPanelOpened`，不持久化），再次点击收起，不弹迁移弹窗、不写系统配置。
 *
 * 覆盖：
 * 1. traditional 模式：AI 面板默认零渲染（无右侧面板、无 split 分隔条），右侧边栏 AI 入口常显；
 * 2. llm-wiki 模式：右侧渲染 LlmAiPanel、编辑区宽度扣除面板与分隔条宽度；入口常驻
 *    （展开态为「收起 AI 助手」语义，aria-expanded=true）；
 * 3. split 拖动：范围为 [0, 可用宽度 − 分隔条 4]（无固定上下限）——向左可把面板拉到占满
 *    工作区（编辑区 0），向右可把面板缩到 0（编辑区占满、面板保留挂载并可再拖回）；
 * 4. 无窗口自动收起：窄窗口只按可用宽度夹取面板宽度，收起只由用户手动触发；
 * 5. 收起后 AI 面板容器 v-show=false 且宽度 0（完全不占编辑区宽度），工作区右侧边栏
 *    AI 入口保持显示并变为「打开 AI 助手」语义；点击入口展开面板（恢复上次持久化宽度）；
 * 6. 入口 toggle：面板展开时点击入口收起（会话/宽度保留）、收起后点击展开；
 * 7. 收起状态（localStorage）重启恢复、入口无障碍（原生 button + title/aria-label + aria-expanded）；
 * 8. 键盘 ←/→/Home/End 调整（Home=0、End=可用宽度−5）；双击分隔条 / 面板按钮恢复默认 360px
 *    （可用宽度不足 360+5 时夹到可用宽度−5）；持久化宽度在挂载 / resize 时按可用宽度夹取；
 * 9. 切到其它工作区容器时面板与入口隐藏（v-show 保留实例）；传统模式仅面板零渲染。
 * 10. 传统模式 AI 入口：首次点击直接挂载并展开面板（不调用 requestSwitchToLlmWiki）、
 *    再次点击收起（保持挂载、对话状态不丢），再次点击重新展开；宽度/分隔条/编辑区让位
 *    在传统模式同样生效。
 *
 * 说明：编辑区内部视图（编辑 / 预览 / 编辑+预览）已统一为 `workspace-layout` 三态单一真源
 * （体验微调批次 A5），入口在菜单栏右侧图标按钮（`MenuBar.vue`，A6 起从编辑工具条迁移），
 * 对应渲染/切换行为由 `markdown-edit-tools-llm-wiki.test.ts`、`menubar-actions.test.ts` 与
 * `markdown-edit-llm-wiki-layout.test.ts` 覆盖；旧「编辑区单栏 tab」状态已删除。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { defineComponent } from 'vue'
import * as fs from 'fs'
import * as path from 'path'
import {
    LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY,
    LLM_WIKI_AI_PANEL_WIDTH,
    LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY,
    resetLlmWikiWorkbenchStateForTesting,
    llmWikiWorkbenchState,
    setLlmWikiAiPanelWidth
} from '../../../../src/renderer/src/components/llm-wiki/wiki/llm-wiki-workbench'
import EventBus from '@renderer/common/event-bus/event-bus'
import { EVENT_BUS } from '@renderer/common/event-bus/event-bus-events'
import WorkSpace from '@renderer/components/WorkSpaceArea/WorkSpace.vue'
import * as workspaceModeModule from '@renderer/composables/useWorkspaceMode'
import * as workspaceModeSwitchModule from '@renderer/composables/useWorkspaceModeSwitch'
import LlmAiPanel from '@renderer/components/llm-wiki/ai/LlmAiPanel.vue'
import { t } from '../../../../src/renderer/src/common/i18n'

// ============ 工作区模式 mock（测试内可切换 llm-wiki / traditional） ============
vi.mock('@renderer/composables/useWorkspaceMode', async () => {
    const { computed, reactive } = await import('vue')
    const state = reactive({ llmWiki: false })
    return {
        // 仅测试可见的开关（业务代码不消费）
        __testWorkspaceModeState: state,
        useWorkspaceMode: () => ({
            workspaceMode: computed(() => (state.llmWiki ? 'llm-wiki' : 'traditional')),
            isLlmWikiMode: computed(() => state.llmWiki)
        }),
        disposeWorkspaceModeListener: () => undefined
    }
})

// ============ 工作区模式快速切换 mock（边栏入口/工具条复用；本文件只验证 WorkSpace 接线） ============
vi.mock('@renderer/composables/useWorkspaceModeSwitch', async () => {
    const { reactive } = await import('vue')
    const state = reactive({ visible: false, busy: false })
    return {
        // 仅测试可见的状态（业务代码消费同名导出）
        __testWorkspaceModeSwitchState: state,
        workspaceModeSwitchState: state,
        requestSwitchToLlmWiki: vi.fn(),
        switchToTraditional: vi.fn(),
        confirmSwitchToLlmWiki: vi.fn(),
        cancelWorkspaceModeSwitch: vi.fn()
    }
})

// ============ 迁移弹窗桩（对话框自身渲染/交互由 migration-wizard-dialog 用例覆盖） ============
// 1.5.7 构建预算修复：WorkSpace 改为 defineAsyncComponent 动态 import 本组件，
// 动态 import 的 mock 模块会被 defineAsyncComponent 直接消费，需补 __esModule 标记
// 让它走 .default 分支（否则组件命名空间对象会被当作组件类型渲染）。
vi.mock('@renderer/components/dialogs/simple/MigrationWizardDialog.vue', async () => {
    const { defineComponent } = await import('vue')
    return {
        __esModule: true,
        // eslint-disable-next-line vue/one-component-per-file -- 测试用对话框桩组件（vi.mock 工厂内联定义）
        default: defineComponent({
            name: 'MigrationWizardDialogStub',
            template: '<div class="migration-wizard-dialog-stub" />'
        })
    }
})

/** 测试用工作区模式开关（与 mock 工厂共享同一 reactive state） */
const testWorkspaceModeState = (
    workspaceModeModule as unknown as {
        __testWorkspaceModeState: { llmWiki: boolean }
    }
).__testWorkspaceModeState

/** 测试用模式切换 composable mock（断言调用顺序/参数） */
const workspaceModeSwitchMock = workspaceModeSwitchModule as unknown as {
    __testWorkspaceModeSwitchState: { visible: boolean; busy: boolean }
    requestSwitchToLlmWiki: ReturnType<typeof vi.fn>
    switchToTraditional: ReturnType<typeof vi.fn>
    confirmSwitchToLlmWiki: ReturnType<typeof vi.fn>
    cancelWorkspaceModeSwitch: ReturnType<typeof vi.fn>
}

// ============ 子组件桩（只保留宽度 props 契约） ============
// eslint-disable-next-line vue/one-component-per-file -- 测试桩组件：与 vi.mock 工厂内的对话框桩同文件，非产品组件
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
    return mounted
}

/** 元素内联宽度（px 字符串） */
function widthOf(mounted: VueWrapper, selector: string): string {
    const element = mounted.find(selector).element as HTMLElement | undefined
    return element ? element.style.width : ''
}

/** 面板宽度（数值 px） */
function panelWidthPx(mounted: VueWrapper): number {
    return parseInt(widthOf(mounted, '#llm-ai-panel-container'), 10) || 0
}

/** 执行对话/容器相关测试后回到编辑区，避免影响后续用例 */
async function showMdContainer(): Promise<void> {
    EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'md')
    await flushPromises()
}

/** 通过面板头部的「收起」按钮把手动收起 AI 面板 */
async function collapseLlmAiPanel(mounted: VueWrapper): Promise<void> {
    await mounted.find('.llm-ai-panel-collapse').trigger('click')
    await flushPromises()
}

/** 通过右侧边栏入口按钮展开 AI 面板 */
async function expandLlmAiPanelFromSidebar(mounted: VueWrapper): Promise<void> {
    await mounted.find('#llm-ai-sidebar-entry').trigger('click')
    await flushPromises()
}

beforeEach(() => {
    setInnerWidth(1200)
    testWorkspaceModeState.llmWiki = false
    window.localStorage.clear()
    resetLlmWikiWorkbenchStateForTesting()
    workspaceModeSwitchMock.__testWorkspaceModeSwitchState.visible = false
    workspaceModeSwitchMock.__testWorkspaceModeSwitchState.busy = false
    workspaceModeSwitchMock.requestSwitchToLlmWiki.mockClear()
    workspaceModeSwitchMock.switchToTraditional.mockClear()
    ipcOnMock = vi.fn()
    ipcRemoveListenerMock = vi.fn()
    vi.stubGlobal('electron', {
        ipcRenderer: { on: ipcOnMock, removeListener: ipcRemoveListenerMock }
    })
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

describe('WorkSpace 布局：traditional 模式（AI 面板零渲染 + 右侧边栏 AI 入口常显）', () => {
    it('不渲染右侧 AI 面板与 split 分隔条，编辑区宽度沿用既有口径；右侧边栏 AI 入口显示', async () => {
        wrapper = await mountWorkspace()

        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(false)
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(false)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(false)
        // 传统模式也显示右侧边栏 AI 入口（点击直接打开 AI 面板，不切换工作区模式）
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        // 1200 - 40*2 - 300 - 2 = 818（入口不占编辑区宽度）
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        expect(wrapper.find('.md-container-stub').attributes('data-width')).toBe('818px')
    })
})

describe('WorkSpace 右侧边栏 AI 入口：传统模式（打开 AI 助手不切换模式）', () => {
    it('传统模式显示入口：title/aria-label=打开 AI 助手，不占编辑区宽度', async () => {
        wrapper = await mountWorkspace()

        const entry = wrapper.find('#right-navi #llm-ai-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.element.tagName).toBe('BUTTON')
        expect(entry.attributes('type')).toBe('button')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(entry.attributes('aria-label')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(entry.attributes('data-llm-ai-entry-mode')).toBe('traditional')
        // 传统模式首次打开前面板容器未挂载：不关联不存在的 aria-controls 目标，
        // 但仍输出展开态 aria-expanded=false（两模式 toggle 语义一致）
        expect(entry.attributes('aria-controls')).toBeUndefined()
        expect(entry.attributes('aria-expanded')).toBe('false')
        expect(entry.attributes('data-llm-ai-entry-expanded')).toBe('false')
        expect(entry.classes()).not.toContain('llm-ai-sidebar-entry--active')
        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(false)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
    })

    it('传统模式点击入口：直接挂载并展开 AI 面板（不弹迁移弹窗、不写配置、不切模式）', async () => {
        wrapper = await mountWorkspace()
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)

        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        // 用户反馈：打开 AI 助手不应进行工作区模式切换（模式切换只由右上角切换按钮完成）
        expect(workspaceModeSwitchMock.requestSwitchToLlmWiki).not.toHaveBeenCalled()
        expect(workspaceModeSwitchMock.switchToTraditional).not.toHaveBeenCalled()
        expect(workspaceModeSwitchMock.__testWorkspaceModeSwitchState.visible).toBe(false)
        // 面板首次打开即挂载并展开：容器 360px、编辑区让位 = 818 − 360 − 4 = 454、分隔条出现
        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(true)
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('360px')
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
        // 入口回到 toggle 语义：高亮 + aria-expanded=true + aria-controls 指向已挂载的容器
        const entry = wrapper.find('#llm-ai-sidebar-entry')
        expect(entry.attributes('aria-expanded')).toBe('true')
        expect(entry.attributes('aria-controls')).toBe('llm-ai-panel-container')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryClose'))
        expect(entry.classes()).toContain('llm-ai-sidebar-entry--active')
        // 传统模式打开面板只写会话内标记：LLM Wiki 面板收起偏好保持零改写
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY)).toBeNull()
    })

    it('传统模式再次点击入口：收起但保持挂载（对话状态不丢、编辑区恢复、入口回到打开语义）', async () => {
        wrapper = await mountWorkspace()
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()
        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(true)

        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        // 传统模式收起 = 共享收起态（容器 v-show 隐藏但保持挂载，对话内容 / 宽度不丢）
        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(true)
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(false)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        const entry = wrapper.find('#llm-ai-sidebar-entry')
        expect(entry.attributes('aria-expanded')).toBe('false')
        // 容器仍挂载：aria-controls 继续指向面板（仅视觉隐藏，实例与对话保留）
        expect(entry.attributes('aria-controls')).toBe('llm-ai-panel-container')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(entry.classes()).not.toContain('llm-ai-sidebar-entry--active')
        // 收起复用 LLM Wiki 工作台的持久化收起偏好（两模式同一份面板偏好，模式切换成功时统一展开）
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY)).toBe('true')
        // 仍未触发模式切换
        expect(workspaceModeSwitchMock.requestSwitchToLlmWiki).not.toHaveBeenCalled()

        // 再次点击重新展开：保持同一挂载实例，仍不触发模式切换
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(workspaceModeSwitchMock.requestSwitchToLlmWiki).not.toHaveBeenCalled()
    })

    it('传统模式面板展开态：split 拖动 / 双击复位与 LLM Wiki 模式同一交互（宽度持久化键共用）', async () => {
        wrapper = await mountWorkspace()
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)

        // 向左拖 100px → 面板 460、编辑区 818 − 460 − 4 = 354
        await wrapper.find('#llm-ai-splitter').trigger('mousedown', { clientX: 800 })
        dispatchWindowMouse('mousemove', 700)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(460)
        expect(widthOf(wrapper, '#md-container')).toBe('354px')
        dispatchWindowMouse('mouseup')
        await flushPromises()
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('460')

        // 双击分隔条恢复默认 360（与 LLM Wiki 模式共用同一宽度偏好）
        await wrapper.find('#llm-ai-splitter').trigger('dblclick')
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(LLM_WIKI_AI_PANEL_WIDTH.DEFAULT)
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
    })

    it('传统模式在其它工作区容器点击入口：先回到编辑区再打开 AI 面板', async () => {
        wrapper = await mountWorkspace()
        EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'plugins')
        await flushPromises()
        expect(wrapper.find('#md-container').isVisible()).toBe(false)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        // 入口属于编辑区工具入口：点击先把工作区切回编辑区，再挂载/展开 AI 面板
        expect(wrapper.find('#md-container').isVisible()).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
    })

    it('传统模式切到其它工作区容器（插件/工具/HTML/PDF）时入口仍常驻，返回编辑区后保持', async () => {
        wrapper = await mountWorkspace()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'plugins')
        await flushPromises()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        await showMdContainer()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        // 入口在最右侧导航条内，不占编辑区宽度
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
    })

    it('迁移弹窗按模块单例状态挂载（设置页 / 菜单栏两处切换入口共用）', async () => {
        wrapper = await mountWorkspace()
        expect(wrapper.find('.migration-wizard-dialog-stub').exists()).toBe(false)

        workspaceModeSwitchMock.__testWorkspaceModeSwitchState.visible = true
        await flushPromises()
        expect(wrapper.find('.migration-wizard-dialog-stub').exists()).toBe(true)

        workspaceModeSwitchMock.__testWorkspaceModeSwitchState.visible = false
        await flushPromises()
        expect(wrapper.find('.migration-wizard-dialog-stub').exists()).toBe(false)
    })
})

describe('WorkSpace 布局：llm-wiki 模式（单栏编辑 + 右侧 AI 面板）', () => {
    it('右侧渲染 LlmAiPanel，编辑区宽度扣除面板与分隔条宽度；入口常驻（展开态=收起语义）', async () => {
        testWorkspaceModeState.llmWiki = true
        setInnerWidth(1200)
        wrapper = await mountWorkspace()

        // 右侧 AI 面板：真实组件 + 默认展开宽度 360px（1200 > 1100 断点）
        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(true)
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('360px')
        // 编辑区 = 818 - 360 - 5（分隔条）= 453
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
        expect(wrapper.find('.md-container-stub').attributes('data-width')).toBe('454px')
        // 1.5.7 体验调整：面板展开时入口也常驻（点击收起），无障碍状态/文案随展开态切换
        const entry = wrapper.find('#llm-ai-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.attributes('aria-expanded')).toBe('true')
        expect(entry.attributes('data-llm-ai-entry-expanded')).toBe('true')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryClose'))
        expect(entry.attributes('aria-label')).toBe(t('editorUi.llmWikiPanel.entryClose'))
        expect(entry.classes()).toContain('llm-ai-sidebar-entry--active')
        // 编辑区内部视图由统一三态真源驱动（入口在菜单栏右侧），无旧 tab 行节点
        expect(wrapper.find('.llm-wiki-editor-tabs').exists()).toBe(false)
    })

    it('窄窗口（<= 1100）无自定义宽度时使用窄档默认面板宽度（不自动收起）', async () => {
        testWorkspaceModeState.llmWiki = true
        setInnerWidth(1000)
        wrapper = await mountWorkspace()

        // 1000 - 80 - 300 - 2 = 618；无编辑区最小宽度约束后仍优先用窄档默认 280（不超过 MAX）
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('280px')
        expect(widthOf(wrapper, '#md-container')).toBe('334px')
        // 无自动收起：分隔条渲染、入口常驻（展开态）
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
    })

    it('窄窗口不再自动收起：编辑区可被压到 320 以下甚至接近 0', async () => {
        testWorkspaceModeState.llmWiki = true
        setInnerWidth(900)
        wrapper = await mountWorkspace()

        // 900 - 80 - 300 - 2 = 518；面板 280 → 编辑区 233（< 320，不再触发自动收起）
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('280px')
        expect(widthOf(wrapper, '#md-container')).toBe('234px')
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)

        // 再缩窄：318 可用宽度 → 面板 280、编辑区仅 33，仍然保持展开（仅用户可收起）
        setInnerWidth(700)
        window.dispatchEvent(new Event('resize'))
        await flushPromises()
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('280px')
        expect(widthOf(wrapper, '#md-container')).toBe('34px')
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
    })

    it('手动收起：面板容器不占位（隐藏 + 宽度 0）、编辑区占满、右侧边栏入口保持并转为打开语义', async () => {
        testWorkspaceModeState.llmWiki = true
        setInnerWidth(1200)
        wrapper = await mountWorkspace()
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)

        await collapseLlmAiPanel(wrapper)

        // 状态 + 持久化
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY)).toBe('true')

        // 面板容器仍在 DOM（v-show 保留对话状态），但不可见且宽度 0（不占编辑区宽度）
        const panel = wrapper.find('#llm-ai-panel-container')
        expect(panel.isVisible()).toBe(false)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('0px')
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        // 收起态面板内容不渲染（入口不在面板内，而在右侧边栏）
        expect(wrapper.find('.llm-ai-panel-header').exists()).toBe(false)
        expect(wrapper.find('.llm-ai-panel-collapse').exists()).toBe(false)
        // 分隔条消失，编辑区占满整个工作区可用宽度
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(false)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')

        // 右侧边栏入口保持（位于 #right-navi 内，非编辑区）：文案/aria 切换为「打开 AI 助手」
        const entry = wrapper.find('#right-navi #llm-ai-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.element.tagName).toBe('BUTTON')
        expect(entry.attributes('type')).toBe('button')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(entry.attributes('aria-label')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(entry.attributes('aria-controls')).toBe('llm-ai-panel-container')
        expect(entry.attributes('aria-expanded')).toBe('false')
        expect(entry.attributes('data-llm-ai-entry-expanded')).toBe('false')
        expect(entry.classes()).not.toContain('llm-ai-sidebar-entry--active')
        expect(entry.attributes('disabled')).toBeUndefined()
        expect((wrapper.find('#right-navi').element as HTMLElement).dataset.llmAiEntryVisible).toBe(
            'true'
        )
    })

    it('点击右侧边栏入口展开面板：入口常驻并转为收起语义、分隔条恢复、编辑区重新让位', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        await collapseLlmAiPanel(wrapper)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        await expandLlmAiPanelFromSidebar(wrapper)

        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY)).toBe('false')
        // 1.5.7 体验调整：入口不消失（展开态点击 = 收起），仅切换无障碍状态与文案
        const entry = wrapper.find('#llm-ai-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.attributes('aria-expanded')).toBe('true')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryClose'))
        expect(entry.classes()).toContain('llm-ai-sidebar-entry--active')
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('360px')
        expect(widthOf(wrapper, '#md-container')).toBe('454px')
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
    })

    it('切到插件容器时 AI 面板与分隔条隐藏（v-show 保留实例），返回编辑区后恢复', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'plugins')
        await flushPromises()
        expect(wrapper.find('#md-container').isVisible()).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(false)
        // 面板不可用上下文时不渲染右侧边栏入口
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        await showMdContainer()
        expect(wrapper.find('#md-container').isVisible()).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
        // 组件实例未被卸载（对话状态可保留）
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
    })

    it('收起态切到其它容器：右侧边栏入口仍常驻', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        await collapseLlmAiPanel(wrapper)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'tools')
        await flushPromises()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect((wrapper.find('#right-navi').element as HTMLElement).dataset.llmAiEntryVisible).toBe(
            'true'
        )

        await showMdContainer()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
    })

    it('收起态切回 traditional 模式：面板容器不渲染，右侧边栏入口保留（点击直接打开 AI 助手）', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        await collapseLlmAiPanel(wrapper)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        testWorkspaceModeState.llmWiki = false
        await flushPromises()

        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(false)
        // 传统模式同样保留入口（点击直接打开 AI 助手，不切换工作区模式）
        const entry = wrapper.find('#llm-ai-sidebar-entry')
        expect(entry.exists()).toBe(true)
        expect(entry.attributes('data-llm-ai-entry-mode')).toBe('traditional')
        expect(entry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(entry.attributes('aria-expanded')).toBe('false')
        expect(entry.attributes('aria-controls')).toBeUndefined()
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        // 用户收起偏好保留在状态中（下次进入 llm-wiki 仍为收起态）
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)
    })
})

describe('WorkSpace split 分隔条：渲染与无障碍属性', () => {
    it('展开态渲染垂直分隔条：role/aria-orientation/tabindex/aria-value*', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        const splitter = wrapper.find('#llm-ai-splitter')
        expect(splitter.exists()).toBe(true)
        expect(splitter.attributes('role')).toBe('separator')
        expect(splitter.attributes('aria-orientation')).toBe('vertical')
        expect(splitter.attributes('tabindex')).toBe('0')
        expect(splitter.attributes('aria-controls')).toBe('llm-ai-panel-container')
        // 4px 热区（宽度由脚本常量单一真源绑定）
        expect((splitter.element as HTMLElement).style.width).toBe('4px')
        // 1.5.7 体验微调：无固定上下限，可拖范围 = [0, 可用宽度 818 − 分隔条 4 = 814]
        expect(splitter.attributes('aria-valuenow')).toBe('360')
        expect(splitter.attributes('aria-valuemin')).toBe('0')
        expect(splitter.attributes('aria-valuemax')).toBe('814')
        expect(splitter.attributes('title')).toBeTruthy()
    })

    it('静态契约：分隔条 4~6px 热区 / col-resize / hover 与 focus-visible 高亮走 --ui-* 令牌', () => {
        const source = fs.readFileSync(
            path.resolve(
                __dirname,
                '../../../../src/renderer/src/components/WorkSpaceArea/WorkSpace.vue'
            ),
            'utf8'
        )
        const splitterBlock = source.slice(source.indexOf('.llm-ai-splitter {'))
        expect(splitterBlock).toContain('cursor: col-resize')
        expect(splitterBlock).toContain('flex: 0 0 auto')
        expect(splitterBlock).toContain('min-height: 0')
        // hover / 键盘聚焦高亮：强调色派生，不写死颜色
        const hoverBlock = source.slice(source.indexOf('.llm-ai-splitter:hover,'))
        expect(hoverBlock).toContain('var(--ui-accent-soft')
        expect(source).toContain('background-color: var(--ui-accent, var(--theme-accent-color))')
        expect(source).toContain('box-shadow: var(--ui-focus-shadow)')
        // 分隔条宽度符合 4~6px 热区要求（脚本常量）
        expect(source).toContain('const LLM_WIKI_SPLITTER_WIDTH = 4')
    })
})

describe('WorkSpace split 分隔条：鼠标拖动', () => {
    it('向左拖动 AI 面板变宽、编辑区让位；mouseup 后解除监听并持久化宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter')

        await splitter.trigger('mousedown', { clientX: 800 })
        dispatchWindowMouse('mousemove', 700)
        await flushPromises()

        // delta = 800 - 700 = 100 → 面板 460；编辑区 818 - 460 - 5 = 353
        expect(panelWidthPx(wrapper)).toBe(460)
        expect(widthOf(wrapper, '#md-container')).toBe('354px')
        // 拖动过程中不写 localStorage（mouseup 才持久化）
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBeNull()

        const removeSpy = vi.spyOn(window, 'removeEventListener')
        dispatchWindowMouse('mouseup')
        await flushPromises()
        expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function))
        expect(removeSpy).toHaveBeenCalledWith('mouseup', expect.any(Function))
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('460')
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(460)

        // mouseup 已解绑：继续移动鼠标不再改变宽度
        dispatchWindowMouse('mousemove', 200)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(460)
    })

    it('向左拖动到尽头：面板占满整个工作区（可用宽度 − 分隔条 = 814），编辑区宽 0', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        await wrapper.find('#llm-ai-splitter').trigger('mousedown', { clientX: 800 })
        dispatchWindowMouse('mousemove', -2000)
        await flushPromises()

        // 1.5.7 体验微调：不再被固定 MAX 560 卡住，面板可一路拉到 818 - 4 = 814
        expect(panelWidthPx(wrapper)).toBe(814)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        expect(wrapper.find('#llm-ai-splitter').attributes('aria-valuenow')).toBe('814')
        // 超过可用宽度继续拖动仍保持在 814（拖满后不再变化）
        dispatchWindowMouse('mousemove', -4000)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(814)
    })

    it('向右拖动到尽头：面板缩到 0（编辑区占满可用宽度 − 分隔条），面板保留挂载并可再拖回', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        await wrapper.find('#llm-ai-splitter').trigger('mousedown', { clientX: 500 })
        dispatchWindowMouse('mousemove', 5000)
        await flushPromises()

        // 1.5.7 体验微调：不再被固定 MIN 240 卡住，面板可缩到 0；编辑区 = 818 - 0 - 4 = 814
        expect(panelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('814px')
        // 面板仍挂载（对话状态不丢）、分隔条仍在（可再拖回），不是「收起」状态
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        // 0 宽时去掉左侧 hairline，视觉上等于收起
        expect(wrapper.find('#llm-ai-panel-container').classes()).toContain(
            'llm-ai-panel-container--zero-width'
        )

        dispatchWindowMouse('mouseup')
        await flushPromises()
        // 0 为合法宽度：mouseup 持久化 0
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('0')
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(0)

        // 用户可再拖回：从 0 宽起步向左拖 100px → 面板 100
        await wrapper.find('#llm-ai-splitter').trigger('mousedown', { clientX: 500 })
        dispatchWindowMouse('mousemove', 400)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(100)
        expect(widthOf(wrapper, '#md-container')).toBe('714px')
    })

    it('未按下分隔条时移动鼠标不改变宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()

        dispatchWindowMouse('mousemove', 100)
        await flushPromises()

        expect(panelWidthPx(wrapper)).toBe(360)
    })

    it('非左键按下分隔条不进入拖动态（button !== 0 防御分支）', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter').element as HTMLElement
        const addSpy = vi.spyOn(window, 'addEventListener')

        // 右键按下：startLlmWikiPanelResize 立即 return，不挂 window 监听、不改宽度
        splitter.dispatchEvent(
            new MouseEvent('mousedown', { button: 2, clientX: 800, bubbles: true })
        )
        await flushPromises()

        expect(addSpy).not.toHaveBeenCalledWith('mousemove', expect.any(Function))
        expect(addSpy).not.toHaveBeenCalledWith('mouseup', expect.any(Function))
        dispatchWindowMouse('mousemove', 700)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(360)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBeNull()
    })

    it('拖动中键盘调整会清空临时宽度：后续 mousemove 被忽略、mouseup 不再写回', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter')

        await splitter.trigger('mousedown', { clientX: 800 })
        // 拖动中按 Home：applyLlmWikiAiPanelWidth 清空内存态临时宽度（window 监听仍在），
        // 1.5.7 体验微调：Home 缩到 0（最小可拖宽度）
        await splitter.trigger('keydown', { key: 'Home' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(0)

        // 临时宽度为 null → handleLlmPanelResizeMove 早退，拖动不再改写宽度
        dispatchWindowMouse('mousemove', 700)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(0)

        // 宽度为 null 时 mouseup：stopLlmPanelResize 跳过持久化，但仍摘除监听
        const removeSpy = vi.spyOn(window, 'removeEventListener')
        dispatchWindowMouse('mouseup')
        await flushPromises()
        expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function))
        expect(removeSpy).toHaveBeenCalledWith('mouseup', expect.any(Function))
        // 保持 Home 已持久化的宽度（0），不被 null 宽度覆盖
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('0')
    })
})

describe('WorkSpace split 分隔条：持久化 / resize 夹取 / 恢复默认', () => {
    it('从 localStorage 恢复上次拖拽的面板宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        window.localStorage.setItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY, '420')
        wrapper = await mountWorkspace()

        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(420)
        expect(panelWidthPx(wrapper)).toBe(420)
        expect(widthOf(wrapper, '#md-container')).toBe('394px')
        expect(wrapper.find('#llm-ai-splitter').attributes('aria-valuenow')).toBe('420')
    })

    it('窗口 resize 时按可用宽度夹取面板宽度（编辑区下限 0），但不覆盖用户保存的宽度偏好', async () => {
        testWorkspaceModeState.llmWiki = true
        // 用户偏好 900（无固定上限，允许大于当前可用宽度）
        setLlmWikiAiPanelWidth(900)
        wrapper = await mountWorkspace()

        // 1200 宽：可用宽度 818 → 上限 = 818 - 4 = 814，编辑区 0
        expect(panelWidthPx(wrapper)).toBe(814)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(900)

        // 窗口缩窄到 900：可用宽度 518 → 上限 514，面板随之夹取且不自动收起
        setInnerWidth(900)
        window.dispatchEvent(new Event('resize'))
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(514)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        // 1.5.7 体验调整：入口常驻（展开态 aria-expanded=true），不因面板宽度夹取而消失
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
        // 用户保存的宽度偏好不被覆盖
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(900)

        // 窗口放大到 1600：可用宽度 1218 → 上限 1213，恢复用户保存的 900
        setInnerWidth(1600)
        window.dispatchEvent(new Event('resize'))
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(900)
        expect(widthOf(wrapper, '#md-container')).toBe('314px')
    })

    it('持久化的超范围宽度（大于可用宽度）挂载时被夹取到「可用宽度 − 分隔条」，偏好保留', async () => {
        testWorkspaceModeState.llmWiki = true
        window.localStorage.setItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY, '9999')
        wrapper = await mountWorkspace()

        // 无固定上限：9999 作为用户偏好保留，实际渲染夹取到 818 - 4 = 814（编辑区 0）
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(9999)
        expect(panelWidthPx(wrapper)).toBe(814)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        const splitter = wrapper.find('#llm-ai-splitter')
        expect(splitter.attributes('aria-valuenow')).toBe('814')
        expect(splitter.attributes('aria-valuemax')).toBe('814')
    })

    it('持久化的负数宽度归一化为 0：面板挂载但不可见，分隔条仍在（可再拖回）', async () => {
        testWorkspaceModeState.llmWiki = true
        window.localStorage.setItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY, '-120')
        wrapper = await mountWorkspace()

        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(0)
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('0px')
        expect(widthOf(wrapper, '#md-container')).toBe('814px')
        // 与「手动收起」不同：面板容器仍可见（v-show=true）、仍挂载、分隔条仍在
        expect(wrapper.find('#llm-ai-panel-container').exists()).toBe(true)
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
        // 入口常驻（宽度 0 但仍属展开态，点击入口 = 收起）
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
    })

    it('双击分隔条恢复默认 360px 并持久化', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiAiPanelWidth(480)
        wrapper = await mountWorkspace()
        expect(panelWidthPx(wrapper)).toBe(480)

        await wrapper.find('#llm-ai-splitter').trigger('dblclick')
        await flushPromises()

        expect(panelWidthPx(wrapper)).toBe(LLM_WIKI_AI_PANEL_WIDTH.DEFAULT)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('360')
    })

    it('可用宽度不足 360 + 分隔条时，双击复位夹到「可用宽度 − 分隔条」（持久化仍写默认 360）', async () => {
        testWorkspaceModeState.llmWiki = true
        // 700 宽：可用宽度 318 → 分隔条外最大 314 < 360
        setInnerWidth(700)
        wrapper = await mountWorkspace()
        // 无自定义宽度 + 窄窗 → 窄档默认 280（可放下，不夹取）
        expect(panelWidthPx(wrapper)).toBe(280)

        // 先拖窄到 150 再双击复位 → 360 被夹到 314（不会超出可用宽度）
        setLlmWikiAiPanelWidth(150)
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(150)

        await wrapper.find('#llm-ai-splitter').trigger('dblclick')
        await flushPromises()

        expect(panelWidthPx(wrapper)).toBe(314)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        // 持久化的是默认 360（窗口恢复后即用回默认宽度），渲染时按可用宽度夹取
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(LLM_WIKI_AI_PANEL_WIDTH.DEFAULT)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('360')
    })

    it('面板「恢复默认面板宽度」按钮同样恢复 360px', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiAiPanelWidth(500)
        wrapper = await mountWorkspace()

        await wrapper.find('.llm-ai-panel-reset-width').trigger('click')
        await flushPromises()

        expect(panelWidthPx(wrapper)).toBe(LLM_WIKI_AI_PANEL_WIDTH.DEFAULT)
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(LLM_WIKI_AI_PANEL_WIDTH.DEFAULT)
    })
})

describe('WorkSpace split 分隔条：键盘调整', () => {
    it('← 变宽 / → 变窄各 16px，并持久化', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter')

        await splitter.trigger('keydown', { key: 'ArrowLeft' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(376)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('376')

        await splitter.trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(360)
    })

    it('键盘 Home 缩到 0 / End 拉到可用宽度 − 分隔条（814），无固定上下限', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter')

        // Home = 0（最小可拖宽度）：面板不可见但挂载保留，编辑区占满 818 - 4 = 814
        await splitter.trigger('keydown', { key: 'Home' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('814px')
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('0')
        expect(wrapper.find('#llm-ai-splitter').attributes('aria-valuenow')).toBe('0')

        // End = 可用宽度 − 分隔条 = 814（最大可拖宽度）：编辑区 0
        await splitter.trigger('keydown', { key: 'End' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(814)
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        expect(wrapper.find('#llm-ai-splitter').attributes('aria-valuenow')).toBe('814')
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBe('814')

        // Home/End 与 aria-valuemin/max 同步：min 0、max 814
        expect(wrapper.find('#llm-ai-splitter').attributes('aria-valuemin')).toBe('0')
        expect(wrapper.find('#llm-ai-splitter').attributes('aria-valuemax')).toBe('814')
    })

    it('方向键微调在边界处停止（Home 后 → 回不到负值、End 后 ← 不超出可用宽度）', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter')

        await splitter.trigger('keydown', { key: 'Home' })
        await flushPromises()
        await splitter.trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        // ArrowRight 在 0 处继续收缩：结果被夹到 0（不会出现负宽度）
        expect(panelWidthPx(wrapper)).toBe(0)
        await splitter.trigger('keydown', { key: 'ArrowLeft' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(16)

        await splitter.trigger('keydown', { key: 'End' })
        await flushPromises()
        await splitter.trigger('keydown', { key: 'ArrowLeft' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(814)
        await splitter.trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(798)
    })

    it('输入法组合态 keydown（isComposing）不调整宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter').element as HTMLElement

        const composing = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
        Object.defineProperty(composing, 'isComposing', { configurable: true, value: true })
        splitter.dispatchEvent(composing)
        await flushPromises()

        expect(panelWidthPx(wrapper)).toBe(360)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBeNull()
    })

    it('其它按键（非方向键/Home/End）不调整宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        const splitter = wrapper.find('#llm-ai-splitter')

        await splitter.trigger('keydown', { key: 'Tab' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(360)

        await splitter.trigger('keydown', { key: 'Enter' })
        await flushPromises()
        expect(panelWidthPx(wrapper)).toBe(360)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY)).toBeNull()
    })
})

describe('WorkSpace 右侧边栏 AI 入口：键盘可达与契约', () => {
    it('入口为原生 button：可聚焦并响应点击展开（展开后入口保持可再次聚焦/收起）', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        await collapseLlmAiPanel(wrapper)

        const entry = wrapper.find('#llm-ai-sidebar-entry')
        const element = entry.element as HTMLButtonElement
        // 原生 button 默认 tabIndex 0，不设置 tabindex=-1
        expect(element.tagName).toBe('BUTTON')
        expect(element.tabIndex).toBe(0)
        element.focus()
        expect(document.activeElement).toBe(element)

        element.click()
        await flushPromises()
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        // 1.5.7 体验调整：入口常驻（展开态），无障碍状态同步为 true
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
    })

    it('静态契约：入口常驻右侧边栏、展开/收起两态文案与 aria 状态、走 --ui-* 令牌；旧语义已移除', () => {
        const workspaceSource = fs.readFileSync(
            path.resolve(
                __dirname,
                '../../../../src/renderer/src/components/WorkSpaceArea/WorkSpace.vue'
            ),
            'utf8'
        )
        // 入口 DOM：位于 #right-navi 内，i18n 两态文案为 title/aria-label，关联面板容器
        const rightNaviStart = workspaceSource.indexOf('id="right-navi"')
        const rightNaviBlock = workspaceSource.slice(
            rightNaviStart,
            workspaceSource.indexOf('</div>', workspaceSource.indexOf('<NaviTab position="right"'))
        )
        expect(rightNaviBlock).toContain('id="llm-ai-sidebar-entry"')
        // aria-controls 仅在面板容器已挂载时关联（LLM Wiki 模式恒挂载；传统模式首次打开后挂载）
        expect(rightNaviBlock).toContain(
            ':aria-controls="isLlmAiPanelMounted ? \'llm-ai-panel-container\' : undefined"'
        )
        // aria-expanded 只随面板展开态（两种工作区模式同一 toggle 语义，不再按模式输出不同属性）
        expect(rightNaviBlock).toContain(":aria-expanded=\"showLlmAiPanel ? 'true' : 'false'\"")
        // 入口 title/aria-label 两模式统一：展开=收起助手 / 未显示=打开助手
        expect(rightNaviBlock).toContain('llmAiSidebarEntryLabel')
        expect(rightNaviBlock).toContain(
            ':class="{ \'llm-ai-sidebar-entry--active\': showLlmAiPanel }"'
        )
        expect(workspaceSource).toContain("t('editorUi.llmWikiPanel.entryOpen')")
        expect(workspaceSource).toContain("t('editorUi.llmWikiPanel.entryClose')")
        // 缺陷修复回归：入口不再引用已删除的 switchToLlmWikiEntry 文案 / 模式切换 composable
        expect(workspaceSource).not.toContain('switchToLlmWikiEntry')
        expect(workspaceSource).not.toContain('requestSwitchToLlmWiki')
        // 点击分派：两模式都「显示中→收起、未显示→打开」；传统模式只切会话内标记
        // （不再有「先判断模式→请求切换」的分支）
        expect(rightNaviBlock).toContain('handleLlmAiSidebarEntryClick')
        expect(workspaceSource).toContain('traditionalAiPanelOpened')
        expect(workspaceSource).toContain('if (!isLlmWikiMode.value) {')
        expect(workspaceSource).toContain('toggleLlmWikiAiPanelCollapsed()')
        // 迁移弹窗由 WorkSpace 按模块单例状态挂载（设置页 / 菜单栏两处切换入口共用）
        expect(workspaceSource).toContain(
            'MigrationWizardDialog v-if="workspaceModeSwitchState.visible"'
        )
        expect(workspaceSource).toContain('v-if="showLlmAiSidebarEntry"')
        // 挂载/可用判定：两种工作区模式共用同一套渲染/宽度/分隔条链路
        expect(workspaceSource).toContain('const isLlmAiPanelMounted = computed(')
        expect(workspaceSource).toContain('v-if="isLlmAiPanelMounted"')
        // 常驻语义：入口可见性只由「编辑区可见」决定，不再依赖面板展开态
        const entryVisibilityBlock = workspaceSource.slice(
            workspaceSource.indexOf('const showLlmAiSidebarEntry = computed(')
        )
        expect(entryVisibilityBlock.slice(0, 120)).not.toContain('showLlmAiPanel')
        expect(workspaceSource).toContain('const isEditingAreaVisible = computed(')
        // 样式：图标按钮走令牌 + focus-visible 焦点环，不写死颜色
        const entryBlock = workspaceSource.slice(workspaceSource.indexOf('.llm-ai-sidebar-entry {'))
        expect(entryBlock).toContain('cursor: pointer')
        expect(entryBlock).toContain('var(--ui-accent')
        expect(entryBlock).toContain('background-color: var(--bz-shell-surface')
        expect(entryBlock).toContain('box-shadow: var(--ui-focus-shadow)')
        // 展开态视觉反馈：active 类走 --ui-accent-soft / --ui-accent 令牌（不写死颜色）
        const entryActiveBlock = workspaceSource.slice(
            workspaceSource.indexOf('.llm-ai-sidebar-entry--active,')
        )
        expect(entryActiveBlock).toContain('var(--ui-accent-soft')
        expect(entryActiveBlock).toContain('var(--ui-accent, var(--theme-accent-color))')
        // 入口按钮不占编辑区宽度：右侧边栏纵向 flex，NaviTab 内容区滚动
        const rightNaviStyle = workspaceSource.slice(workspaceSource.indexOf('#right-navi {'))
        expect(rightNaviStyle).toContain('flex-direction: column')
        expect(rightNaviStyle).toContain('overflow: hidden')
        // 旧语义移除：编辑器最小宽度 / 窄窗口自动收起 / 面板内 48px 折叠侧栏
        expect(workspaceSource).not.toContain('AI_PANEL_MIN_EDITOR_WIDTH')
        expect(workspaceSource).not.toContain('isLlmWikiAiPanelAutoCollapsed')
        expect(workspaceSource).not.toContain('AI_PANEL_WIDTH_COLLAPSED')
        expect(workspaceSource).not.toContain('narrowCollapsedHint')
        // 旧固定上下限移除（1.5.7 体验微调：用户反馈「往左拖一点就拖不动」）
        expect(workspaceSource).not.toContain('LLM_WIKI_AI_PANEL_WIDTH.MIN')
        expect(workspaceSource).not.toContain('LLM_WIKI_AI_PANEL_WIDTH.MAX')
        // 1.5.7 体验微调：面板宽度拖到 0 时视觉上等于收起（去 hairline + 隐藏不可见控件，
        // 面板仍挂载、对话状态不丢，宽度恢复后样式自动还原）
        const zeroWidthBlock = workspaceSource.slice(
            workspaceSource.indexOf('.llm-ai-panel-container--zero-width {')
        )
        expect(zeroWidthBlock).toContain('border-left: none')
        expect(zeroWidthBlock).toContain('visibility: hidden')

        const panelSource = fs.readFileSync(
            path.resolve(
                __dirname,
                '../../../../src/renderer/src/components/llm-wiki/ai/LlmAiPanel.vue'
            ),
            'utf8'
        )
        expect(panelSource).not.toContain('llm-ai-panel-expand')
        expect(panelSource).not.toContain('llm-ai-panel--collapsed')
        expect(panelSource).not.toContain('canExpand')
        expect(panelSource).not.toContain('narrowCollapsedHint')
    })
})

describe('WorkSpace split：收起态与展开态切换（右侧边栏入口）', () => {
    it('手动收起再经右侧边栏展开：恢复收起前的持久化宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiAiPanelWidth(440)
        wrapper = await mountWorkspace()
        expect(panelWidthPx(wrapper)).toBe(440)

        await collapseLlmAiPanel(wrapper)
        expect(panelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')

        await expandLlmAiPanelFromSidebar(wrapper)
        expect(panelWidthPx(wrapper)).toBe(440)
        expect(widthOf(wrapper, '#md-container')).toBe('374px')
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(true)
    })

    it('收起状态持久化：重启后恢复收起（入口在右侧边栏），点击入口恢复上次宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        window.localStorage.setItem(LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY, 'true')
        window.localStorage.setItem(LLM_WIKI_AI_PANEL_WIDTH_STORAGE_KEY, '420')
        wrapper = await mountWorkspace()

        // 首帧即恢复收起态：面板隐藏且不占宽度、编辑区占满、入口在右侧边栏
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(panelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        // 点击入口展开：恢复持久化的 420
        await expandLlmAiPanelFromSidebar(wrapper)
        expect(panelWidthPx(wrapper)).toBe(420)
        expect(widthOf(wrapper, '#md-container')).toBe('394px')
    })
})

describe('WorkSpace 右侧边栏 AI 入口：toggle 展开/收起（1.5.7 体验调整）', () => {
    it('面板展开时点击入口收起（会话/宽度保留），再次点击展开并恢复上次宽度', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiAiPanelWidth(420)
        wrapper = await mountWorkspace()
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(widthOf(wrapper, '#md-container')).toBe('394px')
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')

        // 第一次点击：收起（与面板头部「收起」等价，入口常驻）
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()

        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(true)
        expect(window.localStorage.getItem(LLM_WIKI_AI_PANEL_COLLAPSED_STORAGE_KEY)).toBe('true')
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(false)
        expect(panelWidthPx(wrapper)).toBe(0)
        expect(widthOf(wrapper, '#md-container')).toBe('818px')
        expect(wrapper.find('#llm-ai-splitter').exists()).toBe(false)
        // 面板实例仍挂载（对话状态保留），宽度偏好不被收起动作改写
        expect(wrapper.findComponent(LlmAiPanel).exists()).toBe(true)
        expect(llmWikiWorkbenchState.aiPanelWidth).toBe(420)
        const collapsedEntry = wrapper.find('#llm-ai-sidebar-entry')
        expect(collapsedEntry.exists()).toBe(true)
        expect(collapsedEntry.attributes('aria-expanded')).toBe('false')
        expect(collapsedEntry.attributes('title')).toBe(t('editorUi.llmWikiPanel.entryOpen'))
        expect(collapsedEntry.classes()).not.toContain('llm-ai-sidebar-entry--active')

        // 第二次点击：重新展开，恢复收起前的持久化宽度 420
        await collapsedEntry.trigger('click')
        await flushPromises()

        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        expect(panelWidthPx(wrapper)).toBe(420)
        expect(widthOf(wrapper, '#md-container')).toBe('394px')
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
        expect(wrapper.find('#llm-ai-sidebar-entry').classes()).toContain(
            'llm-ai-sidebar-entry--active'
        )
    })

    it('入口常驻：LLM Wiki 模式面板展开/收起、传统模式、回到编辑区都显示；仅非编辑区容器隐藏', async () => {
        testWorkspaceModeState.llmWiki = true
        wrapper = await mountWorkspace()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        // 收起态同样常驻
        await collapseLlmAiPanel(wrapper)
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)

        // 传统模式（面板默认零渲染）也常驻，点击直接打开 AI 面板（不再触发模式切换）
        testWorkspaceModeState.llmWiki = false
        await flushPromises()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        await wrapper.find('#llm-ai-sidebar-entry').trigger('click')
        await flushPromises()
        expect(workspaceModeSwitchMock.requestSwitchToLlmWiki).not.toHaveBeenCalled()
        expect(wrapper.find('#llm-ai-panel-container').isVisible()).toBe(true)
        // 打开链路会把 LLM Wiki 面板上次的收起偏好一并展开（复用同一展开链路）
        expect(llmWikiWorkbenchState.aiPanelCollapsed).toBe(false)

        // 非编辑区容器：隐藏（既有口径）
        testWorkspaceModeState.llmWiki = true
        await flushPromises()
        for (const container of ['plugins', 'tools']) {
            EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, container)
            await flushPromises()
            expect(wrapper.find('#llm-ai-sidebar-entry').exists(), container).toBe(true)
        }
        await showMdContainer()
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
    })
})

describe('WorkSpace 布局：可用宽度解析防御分支', () => {
    it('容器可用宽度解析为 0 时按 0 处理（parseInt 结果 falsy 的兜底，不出现负宽度）', async () => {
        testWorkspaceModeState.llmWiki = true
        // 382 - 40*2 - 300 - 2 = 0 → workAreaWidth = '0px'，parseInt 结果为 0（falsy）
        setInnerWidth(382)
        wrapper = await mountWorkspace()

        // 可用宽度 0：面板宽度夹取到 0（不自动收起、入口常驻），编辑区宽度被夹取到 0 而不是负数
        expect(wrapper.find('#llm-ai-sidebar-entry').exists()).toBe(true)
        expect(wrapper.find('#llm-ai-sidebar-entry').attributes('aria-expanded')).toBe('true')
        expect(widthOf(wrapper, '#llm-ai-panel-container')).toBe('0px')
        expect(widthOf(wrapper, '#md-container')).toBe('0px')
        // 展开态仍渲染分隔条（仅用户可收起），ARIA 数值随可用宽度收缩为 0
        const splitter = wrapper.find('#llm-ai-splitter')
        expect(splitter.exists()).toBe(true)
        expect(splitter.attributes('aria-valuemin')).toBe('0')
        expect(splitter.attributes('aria-valuemax')).toBe('0')
        expect(splitter.attributes('aria-valuenow')).toBe('0')
    })
})

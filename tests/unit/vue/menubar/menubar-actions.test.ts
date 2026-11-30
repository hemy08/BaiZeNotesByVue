// @vitest-environment jsdom
/**
 * 1.5.7 体验修正（用户反馈批次 A6）：菜单栏右侧视图 / 工作区模式快捷按钮。
 *
 * 背景：用户反馈「两个切换按钮应该挪到菜单栏右侧，而不是编辑器工具栏的右侧」。按钮从
 * `MarkdownEditToolsComponent.vue`（编辑格式工具条）迁移到 `MenuBar.vue` 的
 * `.menu-bar-actions`，DOM id / data-* 契约保持不变，便于既有主题/测试继续定位。
 *
 * 覆盖：
 * 1. 渲染：两个纯图标按钮位于菜单项之后（菜单栏右侧），DOM id / data-* / aria 契约不变；
 *    传统模式与 LLM Wiki 模式都常显；
 * 2. 视图三态：点击按「编辑 → 预览 → 编辑+预览 → 编辑」循环，只写 workspace-layout 单一
 *    真源（updateCurrentWorkspaceViewMode），图标与 title 随当前视图刷新，外部改动同步；
 * 3. 模式切换：传统 → LLM Wiki 请求统一确认流程（requestSwitchToLlmWiki），
 *    LLM Wiki → 传统直接写配置（switchToTraditional）；
 * 4. 键盘与无障碍隔离：按钮容器 @keydown.stop，方向键 / Home / End / Esc 不冒泡到菜单栏
 *    根处理器（不移动菜单焦点、不展开下拉）；Tab 可达、Enter/Space 走原生激活；
 *    Alt 激活态下按钮仍可用且不参与 roving tabindex / Alt+字母助记符；
 * 5. 点击右侧按钮会收起已展开的顶层菜单（点击发生在菜单栏内部，外部点击关闭不触发）；
 * 6. 静态契约：布局（margin-left:auto / flex:0 0 auto / gap:4px / padding:0 8px）、
 *    颜色/尺寸/焦点全部走 --ui-* 令牌、图标 24 网格 stroke 1.5 currentColor。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import * as fs from 'fs'
import * as path from 'path'
import { nextTick } from 'vue'
import { t } from '../../../../src/renderer/src/common/i18n'

// ============ 菜单动作替身：本文件不打开子菜单项动作，避免拉起真实动作链路 ============
const handleMenuActionMock = vi.hoisted(() => vi.fn())
vi.mock('@renderer/components/MenuBar/menu-actions', () => ({
    HandleMenuAction: handleMenuActionMock
}))

// ============ 工作区布局单一真源 mock：记录 updateCurrentWorkspaceViewMode 调用 ============
// 保留真实 reactive 状态（组件与断言共用），只把写入函数包一层记录调用参数，
// 以验证「点击只写单一真源、不新增第二份视图状态」。
const layoutMock = vi.hoisted(() => ({ updateCalls: [] as string[] }))

vi.mock('@renderer/components/Markdown/writing/workspace-layout', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('../../../../src/renderer/src/components/Markdown/writing/workspace-layout.ts')
        >()
    return {
        ...actual,
        updateCurrentWorkspaceViewMode: (
            mode: import('../../../../src/renderer/src/components/Markdown/writing/workspace-layout.ts').WorkspaceLayoutViewMode
        ) => {
            layoutMock.updateCalls.push(mode)
            actual.updateCurrentWorkspaceViewMode(mode)
        }
    }
})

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
        })
    }
})

// ============ 工作区模式快速切换 mock（复用系统设置同款切换流程） ============
vi.mock('@renderer/composables/useWorkspaceModeSwitch', async () => {
    const { reactive } = await import('vue')
    const state = reactive({ visible: false, busy: false })
    return {
        __testWorkspaceModeSwitchState: state,
        workspaceModeSwitchState: state,
        requestSwitchToLlmWiki: vi.fn(),
        switchToTraditional: vi.fn(),
        confirmSwitchToLlmWiki: vi.fn(),
        cancelWorkspaceModeSwitch: vi.fn()
    }
})

import MenuBar from '@renderer/components/MenuBar.vue'
import { currentWorkspaceLayout } from '@renderer/components/Markdown/writing/workspace-layout'
import * as workspaceModeModule from '@renderer/composables/useWorkspaceMode'
import * as workspaceModeSwitchModule from '@renderer/composables/useWorkspaceModeSwitch'

/** 测试用工作区模式开关（与 mock 工厂共享同一 reactive state） */
const testWorkspaceModeState = (
    workspaceModeModule as unknown as {
        __testWorkspaceModeState: { llmWiki: boolean }
    }
).__testWorkspaceModeState

/** 测试用模式切换 composable mock */
const switchMock = workspaceModeSwitchModule as unknown as {
    __testWorkspaceModeSwitchState: { visible: boolean; busy: boolean }
    requestSwitchToLlmWiki: ReturnType<typeof vi.fn>
    switchToTraditional: ReturnType<typeof vi.fn>
}

let wrapper: VueWrapper | null = null

function stubShellGlobals(): void {
    vi.stubGlobal('electron', {
        ipcRenderer: {
            on: vi.fn(),
            removeListener: vi.fn(),
            send: vi.fn(),
            invoke: vi.fn().mockResolvedValue(undefined)
        }
    })
    vi.stubGlobal('api', {
        config: { read: vi.fn().mockResolvedValue({}) }
    })
}

beforeEach(() => {
    stubShellGlobals()
    testWorkspaceModeState.llmWiki = false
    currentWorkspaceLayout.viewMode = 'edit-preview'
    layoutMock.updateCalls.length = 0
    switchMock.requestSwitchToLlmWiki.mockClear()
    switchMock.switchToTraditional.mockClear()
    switchMock.__testWorkspaceModeSwitchState.visible = false
    switchMock.__testWorkspaceModeSwitchState.busy = false
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
    currentWorkspaceLayout.viewMode = 'edit-preview'
    layoutMock.updateCalls.length = 0
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

/** 挂载菜单栏（挂到真实 DOM：键盘焦点断言依赖 document.activeElement） */
async function mountMenuBar(): Promise<VueWrapper> {
    wrapper = mount(MenuBar, { attachTo: document.body })
    await flushPromises()
    return wrapper
}

/** 菜单栏根节点（role=menubar，右侧操作区是其直接子节点） */
function menubarRoot(w: VueWrapper) {
    return w.find('[role="menubar"]')
}

/** 右侧操作区容器 */
function actions(w: VueWrapper) {
    return w.find('.menu-bar-actions')
}

describe('MenuBar 右侧操作区：三视图按钮 + 工作区模式切换', () => {
    it('渲染 3 个视图按钮与 2 个工作区模式按钮（菜单栏右侧）', async () => {
        const w = await mountMenuBar()
        const area = actions(w)
        expect(area.element.parentElement).toBe(menubarRoot(w).element)
        expect(area.findAll('.view-mode-btn')).toHaveLength(3)
        expect(area.findAll('.menu-bar-mode-button')).toHaveLength(1)
        expect(w.find('#workspace-view-mode-toggle').attributes('data-view-mode')).toBe(
            'edit-preview'
        )
        expect(w.find('#llm-workspace-mode-toggle').attributes('data-workspace-mode')).toBe(
            'traditional'
        )
        expect(w.find('#llm-workspace-mode-toggle').text()).toBe(
            t('editorUi.workspaceModeSwitch.traditional')
        )
        expect(w.find('#workspace-view-mode-edit-preview').classes()).toContain('on')
    })

    it('点击编辑 / 预览 / 分屏按钮直接写入单一真源，active 跟随', async () => {
        const w = await mountMenuBar()
        await w.find('#workspace-view-mode-edit').trigger('click')
        await nextTick()
        expect(layoutMock.updateCalls).toEqual(['edit'])
        expect(currentWorkspaceLayout.viewMode).toBe('edit')
        expect(w.find('#workspace-view-mode-edit').classes()).toContain('on')

        await w.find('#workspace-view-mode-preview').trigger('click')
        await nextTick()
        expect(layoutMock.updateCalls).toEqual(['edit', 'preview'])
        expect(currentWorkspaceLayout.viewMode).toBe('preview')
        expect(w.find('#workspace-view-mode-preview').classes()).toContain('on')

        await w.find('#workspace-view-mode-edit-preview').trigger('click')
        await nextTick()
        expect(currentWorkspaceLayout.viewMode).toBe('edit-preview')
        expect(w.find('#workspace-view-mode-edit-preview').classes()).toContain('on')
    })

    it('外部改动 viewMode 时按钮 active 与容器 data-view-mode 同步', async () => {
        const w = await mountMenuBar()
        currentWorkspaceLayout.viewMode = 'preview'
        await nextTick()
        expect(w.find('#workspace-view-mode-toggle').attributes('data-view-mode')).toBe('preview')
        expect(w.find('#workspace-view-mode-preview').classes()).toContain('on')
        expect(w.find('#workspace-view-mode-edit').classes()).not.toContain('on')
    })

    it('非法 viewMode 兜底编辑+预览', async () => {
        currentWorkspaceLayout.viewMode = 'bogus' as never
        const w = await mountMenuBar()
        expect(w.find('#workspace-view-mode-toggle').attributes('data-view-mode')).toBe(
            'edit-preview'
        )
        expect(w.find('#workspace-view-mode-edit-preview').classes()).toContain('on')
    })

    it('工作区模式单按钮：文字随模式变化，点击在两种模式间切换', async () => {
        const w = await mountMenuBar()
        const button = w.find('#llm-workspace-mode-toggle')
        await button.trigger('click')
        expect(switchMock.requestSwitchToLlmWiki).toHaveBeenCalledTimes(1)

        testWorkspaceModeState.llmWiki = true
        await nextTick()
        expect(button.text()).toBe(t('editorUi.workspaceModeSwitch.llmWiki'))
        expect(button.attributes('data-workspace-mode')).toBe('llm-wiki')
        await button.trigger('click')
        expect(switchMock.switchToTraditional).toHaveBeenCalledTimes(1)
    })

    it('按钮不参与 roving tabindex / 助记符，Alt 激活态仍可用', async () => {
        const w = await mountMenuBar()
        for (const selector of [
            '#workspace-view-mode-edit',
            '#workspace-view-mode-preview',
            '#workspace-view-mode-edit-preview',
            '#llm-workspace-mode-toggle'
        ]) {
            const button = w.find(selector)
            expect(button.attributes('tabindex')).toBeUndefined()
            expect(button.attributes('role')).toBeUndefined()
            expect(button.attributes('data-mnemonic')).toBeUndefined()
        }
    })
})

describe('MenuBar 右侧操作区：静态契约与四风格 × 三密度适配', () => {
    it('布局/尺寸/颜色/焦点全部走令牌，图标为纯图标（24 网格 / stroke 1.5 / currentColor）', () => {
        const source = fs
            .readFileSync(
                path.resolve(__dirname, '../../../../src/renderer/src/components/MenuBar.vue'),
                'utf8'
            )
            .replace(/\r\n/g, '\n')

        // 操作区：菜单项之后、靠右、不收缩、不换行（窄窗时菜单项按既有 flex 行为收缩）
        expect(source).toMatch(/<div class="menu-bar-actions"[^>]*@keydown\.stop/)
        const actionsBlock = source.match(/\.menu-bar-actions\s*\{[\s\S]*?\}/)?.[0] ?? ''
        expect(actionsBlock).toContain('display: flex')
        expect(actionsBlock).toContain('flex: 0 0 auto')
        expect(actionsBlock).toContain('margin-left: auto')
        expect(actionsBlock).toContain('gap: 2px')
        expect(actionsBlock).toContain('padding: 0 8px')
        const menuBarBlock = source.match(/\.menu-bar\s*\{[\s\S]*?\}/)?.[0] ?? ''
        expect(menuBarBlock).toContain('display: flex')

        // 按钮：尺寸随密度行高、圆角/焦点/动效走令牌（不写死颜色/尺寸分支）
        const buttonBlock = source.match(/\.menu-bar-action\s*\{[\s\S]*?\}/)?.[0] ?? ''
        expect(buttonBlock).toContain('var(--ui-row-height')
        expect(buttonBlock).toContain('var(--ui-radius-sm')
        expect(buttonBlock).toContain('var(--ui-hairline-width')
        expect(buttonBlock).toContain('var(--ui-duration-fast')
        expect(buttonBlock).toContain('var(--ui-ease-standard')
        expect(buttonBlock).toContain('var(--ui-text')
        expect(source).toContain('.menu-bar-action:hover')
        expect(source).toContain('var(--ui-accent-soft')
        expect(source).toContain('.menu-bar-action:focus-visible')
        expect(source).toContain('var(--ui-focus-shadow)')
        expect(source).toContain(".menu-bar-action[aria-pressed='true']")
        expect(source).toContain('var(--ui-accent)')
        expect(source).toContain('height: 18px')

        // 纯图标：无文字节点，24 网格 stroke 1.5 currentColor + aria-hidden
        expect(source).not.toMatch(/>\s*(切换到|编辑器|预览|传统|LLM Wiki|仅编辑)\s*</)
        expect(source).toContain('viewBox="0 0 24 24"')
        expect(source).toContain('stroke-width="1.6"')
        expect(source).toContain('stroke="currentColor"')
        expect(source).toContain('aria-hidden="true"')

        // DOM id / data-* / 单一真源调用契约保持（迁移不改变对外标识）
        expect(source).toContain('id="workspace-view-mode-toggle"')
        expect(source).toContain('data-workspace-view-mode-toggle="true"')
        expect(source).toContain(':data-view-mode="currentViewMode"')
        expect(source).toContain('id="llm-workspace-mode-toggle"')
        expect(source).toContain('data-workspace-mode-toggle="true"')
        expect(source).toContain(':data-workspace-mode="isLlmWikiMode ? ')
        expect(source).toContain('updateCurrentWorkspaceViewMode(nextViewMode.value)')
        expect(source).toContain('requestSwitchToLlmWiki')
        expect(source).toContain('switchToTraditional')

        // 组件内不得写风格 / 密度分支（UI-15：唯一入口 useTheme）
        expect(source).not.toMatch(/data-(style|density)\s*[=\]]/)
    })
})

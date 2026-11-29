// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

import { setLocale, t } from '@renderer/common/i18n'
import { getConfigStore } from '@renderer/common/useConfigStore'
import InfoTip from '@renderer/components/common/InfoTip.vue'
import EditorSettingDialog from '@renderer/components/dialogs/complex/EditorSettingDialog.vue'
import ThemeSettingDialog from '@renderer/components/dialogs/complex/ThemeSettingDialog.vue'
import SystemSettingDialog from '@renderer/components/dialogs/complex/SystemSettingDialog.vue'
import AboutDialog from '@renderer/components/dialogs/complex/AboutDialog.vue'
import FontSelectDialog from '@renderer/components/dialogs/complex/FontSelectDialog.vue'
import MermaidEditDialog from '@renderer/components/dialogs/complex/MermaidEditDialog.vue'
// 1.5.7 设置菜单分类重组：编辑器设置 →「外观与主题 → 编辑器主题」跳转的待页签状态复位
import {
    requestAppearanceThemeTab,
    resetAppearanceThemeTabStateForTesting
} from '@renderer/components/dialogs/complex/theme-setting/appearance-theme-dialog-state'
// 1.5.7 设置菜单分类重组：关于对话框信息常量（版本 / 链接 / 许可）
import {
    ABOUT_LICENSE_NAME,
    ABOUT_LICENSE_URL,
    ABOUT_PROJECT_HOME_URL,
    ABOUT_RELEASES_URL
} from '@renderer/components/dialogs/complex/about-dialog-info'
import { closeAboutDialogState } from '@renderer/components/dialogs/complex/about-dialog-state'
// 1.5.7 外观与主题：外观即时预览复用 useTheme 单例，用例间复位模块状态
import { resetThemeStateForTesting } from '@renderer/composables/useTheme'

const dialogMountOptions = { global: { stubs: { teleport: true } } }

describe('EditorSettingDialog', () => {
    let configWrite: ReturnType<typeof vi.fn>
    let configRead: ReturnType<typeof vi.fn>

    beforeEach(() => {
        configWrite = vi.fn().mockResolvedValue(true)
        configRead = vi
            .fn()
            .mockImplementation((name: string) => Promise.resolve(name === 'editor' ? null : {}))
        vi.stubGlobal('api', { config: { write: configWrite, read: configRead } })
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('does not render the overlay when visible is false', () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: false }
        })
        expect(wrapper.find('.dialog-overlay').exists()).toBe(false)
    })

    it('renders four sidebar items with the basic panel visible by default', () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const items = wrapper.findAll('.sidebar-item')
        expect(items).toHaveLength(4)
        expect(items.map((item) => item.text())).toEqual([
            '⚙️基础设置',
            '🎨外观设置',
            '📝Markdown',
            '🔧高级设置'
        ])
        expect(items[0].classes()).toContain('active')

        const panels = wrapper.findAll('.setting-panel')
        expect(panels[0].isVisible()).toBe(true)
        expect(panels[1].isVisible()).toBe(false)
    })

    it('switches the visible panel when clicking a sidebar item', async () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[2].trigger('click')
        const panels = wrapper.findAll('.setting-panel')
        expect(panels[2].isVisible()).toBe(true)
        expect(panels[0].isVisible()).toBe(false)
        expect(panels[2].text()).toContain('实时预览')
    })

    it('toggles a checkbox and writes the changed settings on apply', async () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 基础面板复选框依次为：自动保存/代码折叠/显示行号/自动补全
        const showLineNumbers = wrapper.findAll('.setting-checkbox')[2]
        expect((showLineNumbers.element as HTMLInputElement).checked).toBe(true)
        await showLineNumbers.setValue(false)

        await wrapper.find('.btn-apply').trigger('click')
        expect(configWrite).toHaveBeenCalledWith(
            'editor',
            expect.objectContaining({ showLineNumbers: false, autoSaveInterval: 30 })
        )
        expect(wrapper.emitted('apply')).toHaveLength(1)
        expect(wrapper.emitted('apply')![0][0]).toEqual(
            expect.objectContaining({ showLineNumbers: false })
        )
    })

    it('reverts settings when clicking cancel', async () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 2026-11-20：首次挂载即 visible=true 时改为立即加载配置，先等加载完成再交互
        await flushPromises()
        await wrapper.findAll('.setting-checkbox')[0].setValue(false)
        expect((wrapper.findAll('.setting-checkbox')[0].element as HTMLInputElement).checked).toBe(
            false
        )

        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect((wrapper.findAll('.setting-checkbox')[0].element as HTMLInputElement).checked).toBe(
            true
        )
    })

    it('applies and closes when clicking confirm', async () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.btn-confirm').trigger('click')
        expect(configWrite).toHaveBeenCalledWith(
            'editor',
            expect.objectContaining({ autoSave: true })
        )
        expect(wrapper.emitted('apply')).toHaveLength(1)
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    // P2 功能错误处理修复：编辑器设置保存失败（主进程返回 false / invoke 异常）不再静默——
    // 弹错误对话框并保持设置对话框打开（不 emit apply/close，草稿不丢）。
    it('reports a save failure and keeps the dialog open (P2)', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        configWrite.mockResolvedValue(false)
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()

        await wrapper.find('.btn-confirm').trigger('click')
        await flushPromises()

        expect(configWrite).toHaveBeenCalledTimes(1)
        expect(wrapper.emitted('apply')).toBeUndefined()
        expect(wrapper.emitted('close')).toBeUndefined()
        const store = getConfigStore()
        expect(store.dialogs.messageDialog.visible).toBe(true)
        expect(store.dialogs.messageDialog.type).toBe('error')
        expect(store.dialogs.messageDialog.title).toBe(
            t('dialogRenderer.editorSetting.saveFailedTitle')
        )
        expect(errorSpy).toHaveBeenCalled()
        store.hideDialog('message')

        // 失败后主进程恢复：再次「确定」可正常保存并关闭（可重试）
        configWrite.mockResolvedValue(true)
        await wrapper.find('.btn-confirm').trigger('click')
        await flushPromises()
        expect(wrapper.emitted('apply')).toHaveLength(1)
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('emits close when clicking the title bar close button', async () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.close-btn').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    // 1.5.7 设置菜单分类重组（方案 B）：编辑器主题入口改为跳转「外观与主题」对话框，
    // 并定位「编辑器主题」页签（待页签经模块单例传递，不新增 IPC / 不改对话框名契约）。
    it('外观设置页签的「编辑器主题」入口：关闭本对话框并打开外观与主题（定位编辑器主题页签）', async () => {
        resetAppearanceThemeTabStateForTesting()
        const store = getConfigStore()
        store.hideDialog('themeSettings')
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()

        // 切到外观设置页签，入口按钮可见
        await wrapper.findAll('.sidebar-item')[1].trigger('click')
        const entry = wrapper.find('[data-testid="open-appearance-theme"]')
        expect(entry.exists()).toBe(true)
        expect(entry.text()).toBe(t('dialogRenderer.editorSetting.labelOpenAppearanceTheme'))

        await entry.trigger('click')
        await flushPromises()

        // 先关闭编辑器设置（避免两个模态叠加），再经既有 configStore 调用链打开主题对话框宿主
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(store.dialogs.themeSettings.visible).toBe(true)
        store.hideDialog('themeSettings')
        wrapper.unmount()
    })

    // P1-FE-05：打开时从主进程回填真实生效值（config:read('editor') 已路由到
    // Monaco 同源 editorSetting 的反算结果；自动保存字段来自 system 配置）
    it('loads persisted values from the main process when opened', async () => {
        configRead.mockImplementation((name: string) =>
            Promise.resolve(
                name === 'editor'
                    ? {
                          fontSize: 18,
                          lineHeight: 1.5,
                          showLineNumbers: false,
                          enableFolding: false,
                          enableAutoComplete: false,
                          cursorStyle: 'block',
                          cursorWidth: 3
                      }
                    : { autoSaveEnabled: false, autoSaveInterval: 120 }
            )
        )
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: false }
        })
        await wrapper.setProps({ visible: true })
        await flushPromises()

        const checkboxes = wrapper.findAll('.setting-checkbox')
        expect((checkboxes[0].element as HTMLInputElement).checked).toBe(false) // autoSave
        expect((checkboxes[1].element as HTMLInputElement).checked).toBe(false) // enableFolding
        expect((checkboxes[2].element as HTMLInputElement).checked).toBe(false) // showLineNumbers
        expect((checkboxes[3].element as HTMLInputElement).checked).toBe(false) // enableAutoComplete
        // 外观面板的字体大小（首个 number 输入是基础面板的自动保存间隔）
        expect(
            (wrapper.find('input[type="number"][max="24"]').element as HTMLInputElement).value
        ).toBe('18')
        expect(configRead).toHaveBeenCalledWith('editor')
        expect(configRead).toHaveBeenCalledWith('system')
    })

    // P1-FE-05：无 Monaco 消费方的遗留字段在 UI 上禁用并标注「暂未实现」，避免假开关
    it('disables legacy options without main-process consumers', async () => {
        const wrapper = mount(EditorSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // Markdown 面板：实时预览/预览延迟/代码高亮/链接高亮
        await wrapper.findAll('.sidebar-item')[2].trigger('click')
        const markdownPanel = wrapper.findAll('.setting-panel')[2]
        const markdownCheckboxes = markdownPanel.findAll('.setting-checkbox:disabled')
        expect(markdownCheckboxes).toHaveLength(3)
        expect(markdownCheckboxes[0].attributes('title')).toContain('暂未')
        expect(markdownPanel.find('input[type="number"]').attributes('disabled')).toBeDefined()
        expect(markdownPanel.find('.panel-hint-warning').exists()).toBe(true)

        // 高级面板：最大文件大小/渲染延迟/实验特性
        await wrapper.findAll('.sidebar-item')[3].trigger('click')
        const advancedPanel = wrapper.findAll('.setting-panel')[3]
        expect(advancedPanel.findAll('input:disabled')).toHaveLength(3)
        expect(advancedPanel.find('.panel-hint-warning').exists()).toBe(true)
    })
})

describe('ThemeSettingDialog（外观与主题）', () => {
    let invoke: ReturnType<typeof vi.fn>
    let configRead: ReturnType<typeof vi.fn>
    let configWrite: ReturnType<typeof vi.fn>

    beforeEach(() => {
        // 按类型返回主题列表（浅色/深色/护眼各一条）
        invoke = vi.fn().mockImplementation((channel: string) => {
            if (channel === 'baize:theme:get-all') {
                return Promise.resolve([
                    {
                        type: 'baize',
                        styles: {
                            name: '白泽',
                            description: '默认浅色主题',
                            backgroundColor: '#ffffff',
                            accentColor: '#00b0ff',
                            textColor: '#333333'
                        }
                    },
                    {
                        type: 'dark',
                        styles: {
                            name: '深色',
                            description: '深色主题',
                            backgroundColor: '#1e1e1e',
                            accentColor: '#007acc',
                            textColor: '#d4d4d4'
                        }
                    },
                    {
                        type: 'eyecare-green',
                        styles: {
                            name: '护眼绿',
                            description: '护眼主题',
                            backgroundColor: '#cce8cf',
                            accentColor: '#2e8b57',
                            textColor: '#333333'
                        }
                    }
                ])
            }
            if (channel === 'baize:theme:get-all-monaco') {
                return Promise.resolve([
                    {
                        type: 'vs',
                        config: {
                            name: 'Light (Visual Studio)',
                            backgroundColor: '#ffffff',
                            foregroundColor: '#333333',
                            isDark: false
                        }
                    },
                    {
                        type: 'vs-dark',
                        config: {
                            name: 'Dark (Visual Studio)',
                            backgroundColor: '#1e1e1e',
                            foregroundColor: '#d4d4d4',
                            isDark: true
                        }
                    }
                ])
            }
            return Promise.resolve(null)
        })
        configRead = vi.fn().mockImplementation((name: string) => {
            if (name === 'system') {
                return Promise.resolve({
                    fontFamily: 'Microsoft YaHei',
                    fontSize: 14,
                    useSystemTheme: false,
                    uiStyle: 'workbench',
                    uiDensity: 'default',
                    uiReduceTransparency: false
                })
            }
            return Promise.resolve({
                currentTheme: 'baize',
                separateEditorTheme: false,
                editorTheme: 'vs'
            })
        })
        // 1.5.7 设置菜单分类重组：应用/确定会额外写 system 外观字段（只提交外观字段）
        configWrite = vi.fn().mockResolvedValue(true)
        vi.stubGlobal('electron', { ipcRenderer: { invoke } })
        vi.stubGlobal('api', { config: { read: configRead, write: configWrite } })
        // 外观即时预览会写主题单例状态与根元素 dataset / 本地字体预览样式：
        // 用例间复位，避免互相污染
        resetThemeStateForTesting()
        resetAppearanceThemeTabStateForTesting()
        document.getElementById('baize-appearance-theme-font-preview')?.remove()
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    async function mountVisible() {
        const wrapper = mount(ThemeSettingDialog, {
            ...dialogMountOptions,
            props: { visible: false }
        })
        // 变为可见时 watch 触发 loadThemes
        await wrapper.setProps({ visible: true })
        await flushPromises()
        return wrapper
    }

    it('loads the theme list on first open when mounted already visible', async () => {
        // 2026-11-20（用户反馈）：父级 v-if 首次挂载时 visible 直接为 true，
        // watch 必须 immediate 才能触发 loadThemes，否则主题列表首次打开为空。
        const wrapper = mount(ThemeSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()
        expect(invoke).toHaveBeenCalledWith('baize:theme:get-all')
        expect(invoke).toHaveBeenCalledWith('baize:theme:get-all-monaco')
        expect(wrapper.findAll('.theme-card')).toHaveLength(3)
        expect(wrapper.findAll('.category-title')).toHaveLength(3)
    })

    it('loads and groups themes into three categories', async () => {
        const wrapper = await mountVisible()
        const titles = wrapper.findAll('.category-title')
        expect(titles).toHaveLength(3)
        expect(titles.map((title) => title.text())).toEqual(['浅色主题', '深色主题', '护眼主题'])
        expect(wrapper.findAll('.theme-card')).toHaveLength(3)
        expect(invoke).toHaveBeenCalledWith('baize:theme:get-all')
        expect(invoke).toHaveBeenCalledWith('baize:theme:get-all-monaco')
    })

    // P2 功能错误处理修复（F-04）：主题列表加载失败不再空白面板——显示错误文案 +
    // 「重试」按钮；重试成功后正常渲染主题列表。
    it('shows a retryable error state when loading themes fails, and recovers after retry', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        invoke.mockRejectedValueOnce(new Error('主题 IPC 失败'))
        const wrapper = mount(ThemeSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()

        const errorState = wrapper.find('.panel-state-error')
        expect(errorState.exists()).toBe(true)
        expect(errorState.text()).toContain('主题列表加载失败')
        expect(wrapper.findAll('.theme-card')).toHaveLength(0)
        expect(errorSpy).toHaveBeenCalled()

        // 点击「重试」：重新加载成功后错误态消失、主题卡片正常渲染
        await wrapper.find('.panel-retry-btn').trigger('click')
        await flushPromises()
        expect(wrapper.find('.panel-state-error').exists()).toBe(false)
        expect(wrapper.findAll('.theme-card')).toHaveLength(3)
        expect(wrapper.findAll('.category-title')).toHaveLength(3)
    })

    it('marks the current app theme as selected', async () => {
        const wrapper = await mountVisible()
        const cards = wrapper.findAll('.theme-card')
        expect(cards[0].classes()).toContain('selected')
        expect(cards[0].text()).toContain('白泽')
    })

    it('emits change when selecting an app theme', async () => {
        const wrapper = await mountVisible()
        const darkCard = wrapper
            .findAll('.theme-card')
            .find((card) => card.text().includes('深色'))!
        await darkCard.trigger('click')
        expect(darkCard.classes()).toContain('selected')
        expect(wrapper.emitted('change')).toHaveLength(1)
        expect(wrapper.emitted('change')![0]).toEqual(['dark', 'vs', false])
    })

    it('renders monaco themes and selects one (P2：update-monaco 死通道发送点已删除)', async () => {
        const wrapper = await mountVisible()
        // 切换到编辑器主题面板
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('编辑器主题'))!
            .trigger('click')

        const cards = wrapper.findAll('.monaco-theme-list .theme-card')
        expect(cards).toHaveLength(2)
        expect(cards[0].classes()).toContain('selected')
        expect(cards[0].text()).toContain('Light (Visual Studio)')

        // 选中编辑器主题仅更新本地状态（实际应用走 apply/confirm → @change 链路）；
        // 原"立即应用"发送的 IPC.THEME.UPDATE_MONACO_THEME 主进程零监听，已删除。
        await cards[1].trigger('click')
        expect(cards[1].classes()).toContain('selected')
        expect(wrapper.find('.monaco-theme-list .theme-card.selected').text()).toContain('Dark')
    })

    // 2026-11-28 用户反馈「编辑器主题设置不生效」修复回归：
    // 默认 separateEditorTheme=false 时编辑器跟随应用主题、所选 Monaco 主题永不生效；
    // 现在点选编辑器主题会自动开启「独立编辑器主题」并在确定时随 change 提交。
    it('selecting an editor theme auto-enables independent editor theme and applies it', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('编辑器主题'))!
            .trigger('click')

        // 初始：跟随应用主题（开关关闭）
        expect(
            (wrapper.find('.editor-theme-toggle-input').element as HTMLInputElement).checked
        ).toBe(false)

        const monacoCards = wrapper.findAll('.monaco-theme-list .theme-card')
        await monacoCards[1].trigger('click')

        // 点选后自动开启独立编辑器主题（仍只是草稿，不写盘）
        expect(
            (wrapper.find('.editor-theme-toggle-input').element as HTMLInputElement).checked
        ).toBe(true)
        expect(wrapper.emitted('change')).toBeUndefined()

        // 确定：change 携带所选编辑器主题 + separate=true（1.5.7 起还需等待外观字段写盘完成才关闭）
        await wrapper.find('.btn-confirm').trigger('click')
        await flushPromises()
        const changes = wrapper.emitted('change')!
        expect(changes).toHaveLength(1)
        expect(changes[0]).toEqual(['baize', 'vs-dark', true])
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('turning the independent editor theme switch off applies follow-app-theme mode', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('编辑器主题'))!
            .trigger('click')

        // 先点选主题（自动开启），再显式关闭开关 → 应用时为「跟随应用主题」
        await wrapper.findAll('.monaco-theme-list .theme-card')[1].trigger('click')
        await wrapper.find('.editor-theme-toggle-input').setValue(false)
        await wrapper.find('.btn-apply').trigger('click')

        expect(wrapper.emitted('change')![0]).toEqual(['baize', 'vs-dark', false])
    })

    // 打开时从配置回填「独立编辑器主题」开关与所选主题（重启后保持的 UI 回归）
    it('restores the saved independent editor theme selection when opening', async () => {
        configRead.mockResolvedValue({
            currentTheme: 'baize',
            separateEditorTheme: true,
            editorTheme: 'vs-dark'
        })
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('编辑器主题'))!
            .trigger('click')

        expect(
            (wrapper.find('.editor-theme-toggle-input').element as HTMLInputElement).checked
        ).toBe(true)
        expect(wrapper.find('.monaco-theme-list .theme-card.selected').text()).toContain('Dark')

        // 未做任何修改直接应用：change 必须携带配置中的编辑器主题与独立开关
        await wrapper.find('.btn-apply').trigger('click')
        expect(wrapper.emitted('change')![0]).toEqual(['baize', 'vs-dark', true])
    })

    // P2 #17 扩展：编辑器主题草稿同样参与取消回滚（此前只覆盖应用主题）
    it('rolls back the editor theme draft (and auto-enabled switch) when cancelling', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('编辑器主题'))!
            .trigger('click')

        await wrapper.findAll('.monaco-theme-list .theme-card')[1].trigger('click')
        await wrapper.find('.btn-cancel').trigger('click')

        // 草稿偏离初始值（vs-dark + separate=true）→ 取消 emit 一次初始值回滚
        const changes = wrapper.emitted('change')!
        expect(changes).toHaveLength(1)
        expect(changes[0]).toEqual(['baize', 'vs', false])
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    // 1.5.7 设置菜单分类重组（方案 B）：原 3 页签扩展为 4 页签
    //（应用主题 / 编辑器主题 / 界面风格与密度 / 字体设置），并合并原系统设置的外观控件。
    it('renders four sidebar items in the merged dialog', async () => {
        const wrapper = await mountVisible()
        const items = wrapper.findAll('.sidebar-item')
        expect(items.map((item) => item.text())).toEqual([
            '🎨应用主题',
            '📝编辑器主题',
            '🧊界面风格与密度',
            '🔤字体设置'
        ])
    })

    it('shows font settings with editable selects (merged system + editor fonts)', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('字体设置'))!
            .trigger('click')

        // 1.5.7 合并后：界面字体 + 编辑器字体 + 预览字体 3 个下拉；2 个数字输入（界面字号/编辑器字号）
        const selects = wrapper.findAll('.setting-select')
        expect(selects).toHaveLength(3)
        // 界面字体下拉：默认项 + 微软雅黑 / 苹方 / Segoe UI / Arial（5 项）
        expect(selects[0].findAll('option')).toHaveLength(5)
        // 编辑器/预览字体下拉沿用拆分前 8 项
        expect(selects[1].findAll('option')).toHaveLength(8)
        expect(selects[2].findAll('option')).toHaveLength(8)
        const numberInputs = wrapper.findAll('input[type="number"]')
        expect(numberInputs).toHaveLength(2)
        expect((numberInputs[0].element as HTMLInputElement).value).toBe('14')

        await selects[1].setValue('Fira Code')
        expect((selects[1].element as HTMLSelectElement).value).toBe('Fira Code')
    })

    // 1.5.7 设置菜单分类重组：界面风格与密度页签（迁移自系统设置外观页签）——
    // 控件渲染 + 即时预览（写根元素 data-*）+ 应用时只提交外观字段到 system 配置。
    it('interface tab: renders style/density/transparency controls and previews them immediately', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('界面风格与密度'))!
            .trigger('click')

        const styleSelect = wrapper.find('[data-testid="ui-style-select"]')
        const densitySelect = wrapper.find('[data-testid="ui-density-select"]')
        const reduceCheckbox = wrapper.find('[data-testid="ui-reduce-transparency"]')
        expect(styleSelect.findAll('option').map((option) => option.attributes('value'))).toEqual([
            'paper',
            'glass',
            'workbench',
            'hybrid'
        ])
        expect(densitySelect.findAll('option').map((option) => option.attributes('value'))).toEqual(
            ['compact', 'default', 'spacious']
        )
        expect((styleSelect.element as HTMLSelectElement).value).toBe('workbench')

        // 即时预览：修改草稿即写根元素 data-*（不写盘）
        await styleSelect.setValue('hybrid')
        await densitySelect.setValue('compact')
        await reduceCheckbox.setValue(true)
        expect(document.documentElement.dataset.style).toBe('hybrid')
        expect(document.documentElement.dataset.density).toBe('compact')
        expect(document.documentElement.dataset.transparency).toBe('reduced')
        expect(configWrite).not.toHaveBeenCalled()

        // 应用：只提交外观字段到 system 配置（主进程浅合并，不覆盖其它设置），不关闭对话框
        await wrapper.find('.btn-apply').trigger('click')
        await flushPromises()
        expect(configWrite).toHaveBeenCalledTimes(1)
        expect(configWrite).toHaveBeenCalledWith('system', {
            fontFamily: 'Microsoft YaHei',
            fontSize: 14,
            useSystemTheme: false,
            uiStyle: 'hybrid',
            uiDensity: 'compact',
            uiReduceTransparency: true
        })
        expect(wrapper.emitted('change')).toBeDefined()
        expect(wrapper.emitted('close')).toBeUndefined()
        wrapper.unmount()
    })

    // 取消回滚：界面风格/密度/透明预览恢复到打开时值；外观字段不写盘。
    it('interface tab: cancel rolls back the appearance preview without writing config', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('界面风格与密度'))!
            .trigger('click')

        await wrapper.find('[data-testid="ui-style-select"]').setValue('glass')
        expect(document.documentElement.dataset.style).not.toBe('workbench')

        await wrapper.find('.btn-cancel').trigger('click')
        await flushPromises()

        expect(configWrite).not.toHaveBeenCalled()
        expect(wrapper.emitted('close')).toHaveLength(1)
        // 回滚到打开时的初始外观（workbench / default / normal）
        expect(document.documentElement.dataset.style).toBe('workbench')
        expect(document.documentElement.dataset.density).toBe('default')
        expect(document.documentElement.dataset.transparency).toBe('normal')
        wrapper.unmount()
    })

    // 字体即时预览：界面字体/字号以本地 <style> 覆盖预览；保存成功由主进程注入接管。
    it('font tab: previews interface font through a local style sheet and saves it to system config', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('字体设置'))!
            .trigger('click')

        const styleElementId = 'baize-appearance-theme-font-preview'
        expect(document.getElementById(styleElementId)).toBeNull()

        const systemFontSelect = wrapper.find('[data-testid="system-font-select"]')
        expect((systemFontSelect.element as HTMLSelectElement).value).toBe('Microsoft YaHei')
        await systemFontSelect.setValue('Arial')
        const systemFontSize = wrapper.find('[data-testid="system-font-size"]')
        await systemFontSize.setValue('16')

        // 即时预览：本地样式覆盖 body 字体与字号（不写盘）
        const preview = document.getElementById(styleElementId) as HTMLStyleElement | null
        expect(preview).not.toBeNull()
        expect(preview!.textContent).toContain('font-family: Arial')
        expect(preview!.textContent).toContain('font-size: 16px')
        expect(configWrite).not.toHaveBeenCalled()

        // 保存：写入 system 外观字段并移除本地预览（主进程按新配置注入字体 CSS）
        await wrapper.find('.btn-confirm').trigger('click')
        await flushPromises()
        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ fontFamily: 'Arial', fontSize: 16 })
        )
        expect(document.getElementById(styleElementId)).toBeNull()
        expect(wrapper.emitted('close')).toHaveLength(1)
        wrapper.unmount()
    })

    // 取消时字体预览样式必须移除（回到主进程已注入的配置字体），避免预览残留。
    it('font tab: cancel removes the local font preview style', async () => {
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('字体设置'))!
            .trigger('click')

        await wrapper.find('[data-testid="system-font-select"]').setValue('Segoe UI')
        expect(document.getElementById('baize-appearance-theme-font-preview')).not.toBeNull()

        await wrapper.find('.btn-cancel').trigger('click')
        await flushPromises()
        expect(document.getElementById('baize-appearance-theme-font-preview')).toBeNull()
        expect(configWrite).not.toHaveBeenCalled()
        wrapper.unmount()
    })

    // 「使用系统主题」开关：迁移到应用主题页签顶部；保存时随 system 配置写入；
    // 手动选择主题会自动关闭该开关（与主进程写 theme 配置的既有互斥逻辑一致）。
    it('app theme tab: use-system-theme toggle is saved and turned off when picking a theme', async () => {
        const wrapper = await mountVisible()
        const toggle = wrapper.find('[data-testid="use-system-theme"]')
        expect(toggle.exists()).toBe(true)
        expect((toggle.element as HTMLInputElement).checked).toBe(false)

        await toggle.setValue(true)
        await wrapper.find('.btn-apply').trigger('click')
        await flushPromises()
        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ useSystemTheme: true })
        )

        // 手动选择应用主题：草稿中的跟随系统开关自动关闭，再次应用写入 false
        const darkCard = wrapper
            .findAll('.theme-card')
            .find((card) => card.text().includes('深色'))!
        await darkCard.trigger('click')
        expect((toggle.element as HTMLInputElement).checked).toBe(false)
        configWrite.mockClear()
        await wrapper.find('.btn-apply').trigger('click')
        await flushPromises()
        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ useSystemTheme: false })
        )
        wrapper.unmount()
    })

    // 保存失败（主进程返回 false）：弹错误提示、不关闭对话框，草稿不丢可重试。
    it('keeps the dialog open and reports an error when the appearance write is rejected', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        configWrite.mockResolvedValue(false)
        const wrapper = await mountVisible()
        await wrapper
            .findAll('.sidebar-item')
            .find((item) => item.text().includes('界面风格与密度'))!
            .trigger('click')
        await wrapper.find('[data-testid="ui-density-select"]').setValue('spacious')

        await wrapper.find('.btn-confirm').trigger('click')
        await flushPromises()

        expect(wrapper.emitted('close')).toBeUndefined()
        const store = getConfigStore()
        expect(store.dialogs.messageDialog.visible).toBe(true)
        expect(store.dialogs.messageDialog.type).toBe('error')
        expect(store.dialogs.messageDialog.title).toBe(
            t('dialogRenderer.systemSetting.saveFailedTitle')
        )
        store.hideDialog('message')
        expect(errorSpy).toHaveBeenCalled()
        wrapper.unmount()
    })

    // 1.5.7：编辑器设置 →「外观与主题」跳转时，通过模块单例登记待打开页签，
    // 对话框打开后直接定位到「编辑器主题」页签。
    it('opens on the requested tab when a pending tab is registered (editor settings jump)', async () => {
        resetAppearanceThemeTabStateForTesting()
        requestAppearanceThemeTab('editor-theme')
        const wrapper = mount(ThemeSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()
        expect(wrapper.find('.editor-theme-toolbar').exists()).toBe(true)
        expect(wrapper.find('.monaco-theme-list').exists()).toBe(true)
        expect(wrapper.findAll('.sidebar-item')[1].classes()).toContain('active')
        wrapper.unmount()
    })

    it('emits change with the current values when applying', async () => {
        const wrapper = await mountVisible()
        await wrapper.find('.btn-apply').trigger('click')
        expect(wrapper.emitted('change')![0]).toEqual(['baize', 'vs', false])
    })

    // P2 #17（F-11）：「取消」必须回滚已即时应用的主题。点选应用主题会立即 emit('change')
    // 经父级 useTheme.changeTheme 应用并写盘，仅恢复本地草稿不够；取消复用既有 change
    // 链路 emit 一次初始值，不新增父层接口。
    it('rolls back the immediately applied theme when cancelling (P2 #17)', async () => {
        const wrapper = await mountVisible()
        const darkCard = wrapper
            .findAll('.theme-card')
            .find((card) => card.text().includes('深色'))!
        await darkCard.trigger('click')
        // 点选即生效：第 1 次 change 是用户选择值
        expect(wrapper.emitted('change')).toHaveLength(1)
        expect(wrapper.emitted('change')![0]).toEqual(['dark', 'vs', false])

        await wrapper.find('.btn-cancel').trigger('click')

        // 取消：先 emit 一次初始值回滚，再关闭
        expect(wrapper.emitted('change')).toHaveLength(2)
        expect(wrapper.emitted('change')![1]).toEqual(['baize', 'vs', false])
        expect(wrapper.emitted('close')).toHaveLength(1)

        // 取消后草稿已回到初始值：再次「应用」发出的仍是初始主题
        await wrapper.find('.btn-apply').trigger('click')
        expect(wrapper.emitted('change')![2]).toEqual(['baize', 'vs', false])
    })

    // P2 #17：未修改主题时取消只关闭，不额外 emit（避免无谓写盘/广播）
    it('does not emit an extra change when cancelling without modifications (P2 #17)', async () => {
        const wrapper = await mountVisible()
        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('change')).toBeUndefined()
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    // P2 #17：标题栏关闭按钮同样走取消语义（BaseDialog close → handleCancel）
    it('rolls back the applied theme when clicking the title bar close button (P2 #17)', async () => {
        const wrapper = await mountVisible()
        const darkCard = wrapper
            .findAll('.theme-card')
            .find((card) => card.text().includes('深色'))!
        await darkCard.trigger('click')

        await wrapper.find('.close-btn').trigger('click')
        expect(wrapper.emitted('change')).toHaveLength(2)
        expect(wrapper.emitted('change')![1]).toEqual(['baize', 'vs', false])
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    // P2 #17：Esc 关闭同样走取消语义（BaseDialog 顶层 Esc → close → handleCancel）
    it('rolls back the applied theme when pressing Escape (P2 #17)', async () => {
        const wrapper = await mountVisible()
        const darkCard = wrapper
            .findAll('.theme-card')
            .find((card) => card.text().includes('深色'))!
        await darkCard.trigger('click')

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        expect(wrapper.emitted('change')).toHaveLength(2)
        expect(wrapper.emitted('change')![1]).toEqual(['baize', 'vs', false])
        expect(wrapper.emitted('close')).toHaveLength(1)
        wrapper.unmount()
    })

    // P2 #17：确认保持现状——应用选择值并关闭，不回滚
    it('applies the selected theme and closes when confirming (P2 #17)', async () => {
        const wrapper = await mountVisible()
        const darkCard = wrapper
            .findAll('.theme-card')
            .find((card) => card.text().includes('深色'))!
        await darkCard.trigger('click')

        await wrapper.find('.btn-confirm').trigger('click')
        await flushPromises()
        const changes = wrapper.emitted('change')!
        // 点选 1 次 + 确认应用 1 次，两次都是用户选择值（没有初始值回滚）
        expect(changes).toHaveLength(2)
        expect(changes[1]).toEqual(['dark', 'vs', false])
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('renders eight resize handles', async () => {
        const wrapper = await mountVisible()
        expect(wrapper.findAll('.resize-handle')).toHaveLength(8)
    })
})

describe('SystemSettingDialog', () => {
    let configWrite: ReturnType<typeof vi.fn>
    let configRead: ReturnType<typeof vi.fn>
    let send: ReturnType<typeof vi.fn>
    let invoke: ReturnType<typeof vi.fn>

    beforeEach(() => {
        configWrite = vi.fn().mockResolvedValue(true)
        configRead = vi
            .fn()
            .mockImplementation((name: string) =>
                Promise.resolve(name === 'backup' ? { backups: [], latest: null } : {})
            )
        send = vi.fn()
        invoke = vi.fn().mockResolvedValue({ ok: true })
        vi.stubGlobal('api', { config: { write: configWrite, read: configRead } })
        vi.stubGlobal('electron', { ipcRenderer: { send, invoke } })
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('renders five sidebar items with the general panel visible (AI/appearance tabs moved out)', () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const items = wrapper.findAll('.sidebar-item')
        expect(items).toHaveLength(5)
        expect(items.map((item) => item.text())).toEqual([
            '⚙️通用设置',
            '📁文件设置',
            '🧩功能',
            '✍️编写体验',
            '💾备份与恢复'
        ])
        // 1.5.7 设置菜单分类重组方案 B：AI 设置与外观与主题均为独立对话框，系统设置收敛为 5 页签
        expect(wrapper.findAll('.setting-panel')).toHaveLength(5)
        expect(wrapper.findAll('.setting-panel')[0].isVisible()).toBe(true)
        expect(wrapper.findAll('.setting-panel')[1].isVisible()).toBe(false)
    })

    // P0-B 回归：主进程该通道用 ipcMain.handle 注册，渲染层必须 invoke；
    // 原实现 send 与 handle 模式不匹配导致自动保存开关静默失效。
    it('invokes the main process when the auto save checkbox changes', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 切到文件设置面板后，取其面板内第一个复选框（启用自动保存）
        await wrapper.findAll('.sidebar-item')[1].trigger('click')
        const filePanel = wrapper.findAll('.setting-panel')[1]
        const autoSave = filePanel.findAll('.setting-checkbox')[0]
        // 2026-11-20：自动保存默认关闭（opt-in），此处操作改为开启
        expect((autoSave.element as HTMLInputElement).checked).toBe(false)
        await autoSave.setValue(true)
        await flushPromises()

        expect(invoke).toHaveBeenCalledWith('baize:setting:auto-save-changed', {
            autoSaveEnabled: true,
            // 2026-11-19：默认值统一到 SYSTEM_SETTING_FALLBACK（主进程真源 60 秒，
            // 此前对话框本地 fallback 为 30 与主进程矛盾）
            autoSaveInterval: 60
        })
        // 防回归：不得再退回单向 send（send 无法触达 ipcMain.handle）
        expect(send).not.toHaveBeenCalled()
    })

    // P2 剩余静默失败提示（本批）：invoke 失败不再只记日志——弹错误对话框并回滚开关。
    it('shows an error dialog and reverts the auto save toggle when the invoke fails', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        // 首开回填修复后，挂载即会经既有 invoke 通道读取应用主题显示名；
        // 这里只让「自动保存同步」通道失败，其余通道照常成功，锁定被测语义。
        invoke.mockImplementation((channel: string) =>
            channel === 'baize:setting:auto-save-changed'
                ? Promise.reject(new Error('主进程不可用'))
                : Promise.resolve(undefined)
        )
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()
        await wrapper.findAll('.sidebar-item')[1].trigger('click')
        const filePanel = wrapper.findAll('.setting-panel')[1]
        await filePanel.findAll('.setting-checkbox')[0].setValue(true)
        await flushPromises()

        expect(errorSpy).toHaveBeenCalledWith('同步自动保存设置失败:', expect.any(Error))
        // 用户可见反馈：错误对话框（标题/正文走 i18n，正文含错误详情）
        const store = getConfigStore()
        expect(store.dialogs.messageDialog.visible).toBe(true)
        expect(store.dialogs.messageDialog.title).toBe(
            t('dialogRenderer.systemSetting.autoSaveSyncFailedTitle')
        )
        expect(store.dialogs.messageDialog.message).toContain('主进程不可用')
        store.hideDialog('message')
        // 失败后组件不抛出、不卸载，开关回滚到操作前状态
        expect(
            (filePanel.findAll('.setting-checkbox')[0].element as HTMLInputElement).checked
        ).toBe(false)
    })

    it('hides the auto save interval row when auto save is disabled', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[1].trigger('click')
        const filePanel = wrapper.findAll('.setting-panel')[1]
        // 2026-11-20：自动保存默认关闭 → 间隔行默认隐藏；开启后出现、再关闭消失
        expect(filePanel.text()).not.toContain('自动保存间隔')

        await filePanel.findAll('.setting-checkbox')[0].setValue(true)
        expect(filePanel.text()).toContain('自动保存间隔（秒）')
        await filePanel.findAll('.setting-checkbox')[0].setValue(false)
        expect(filePanel.text()).not.toContain('自动保存间隔（秒）')
        expect(filePanel.find('input[min="10"]').exists()).toBe(false)
    })

    // P1-FE-06：无消费方的启动/窗口项已禁用，仍随「应用」写入 system 配置（不再可被用户误改）
    it('writes the system config and emits apply', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 通用面板第 1 个复选框（启动时自动打开上次文件）已禁用，改用可用的语言下拉框验证写入
        await wrapper.findAll('.setting-panel')[0].find('select.setting-select').setValue('en-US')
        await wrapper.find('.btn-apply').trigger('click')

        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ language: 'en-US', autoStart: false })
        )
        expect(wrapper.emitted('apply')![0][0]).toEqual(
            expect.objectContaining({ language: 'en-US' })
        )
    })

    it('reverts settings and closes when clicking cancel', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 首开回填修复：挂载即异步加载持久化配置，先等初始加载完成再模拟用户修改
        await flushPromises()
        const languageSelect = wrapper.findAll('.setting-panel')[0].find('select.setting-select')
        await languageSelect.setValue('en-US')
        await wrapper.find('.btn-cancel').trigger('click')

        expect(wrapper.emitted('close')).toHaveLength(1)
        expect((languageSelect.element as HTMLSelectElement).value).toBe('zh-CN')
    })

    it('applies and closes when clicking confirm', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.btn-confirm').trigger('click')
        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ appTheme: 'baize' })
        )
        expect(wrapper.emitted('apply')).toHaveLength(1)
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('renders backup actions in the backup panel', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        expect(wrapper.findAll('.setting-panel')[4].isVisible()).toBe(true)
        const actions = wrapper.findAll('.action-btn')
        expect(actions).toHaveLength(2)
        expect(actions.map((btn) => btn.text())).toEqual(['立即备份', '从备份恢复'])
    })

    it('renders the language selector in the general panel with zh-CN selected', () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const generalPanel = wrapper.findAll('.setting-panel')[0]
        // 通用设置面板内仅语言选择一个下拉框
        const select = generalPanel.find('select.setting-select')
        expect(select.exists()).toBe(true)
        expect(select.findAll('option').map((option) => option.attributes('value'))).toEqual([
            'zh-CN',
            'en-US'
        ])
        expect((select.element as HTMLSelectElement).value).toBe('zh-CN')
        expect(generalPanel.text()).toContain('界面语言')
    })

    it('writes the selected language together with the system config', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const generalPanel = wrapper.findAll('.setting-panel')[0]
        await generalPanel.find('select.setting-select').setValue('en-US')
        await wrapper.find('.btn-apply').trigger('click')
        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ language: 'en-US' })
        )
    })

    // 批次 A/B/C：启动恢复/开机自启动/窗口记忆/最近列表数量/托盘/自动备份已全部实现，
    // 不存在「暂未实现」禁用项。
    // 1.5.7 设置菜单分类重组（方案 B）：外观页签已迁出为「外观与主题」对话框，
    // 本用例只校验系统设置保留的 5 个页签（外观控件/预览见「外观与主题」用例）。
    it('enables every setting after batches A/B/C', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 通用面板复选框顺序：自动打开上次文件 / 自动打开上次目录 / 开机自启动 /
        // 最小化到托盘 / 记住窗口位置和大小 / 允许加载远程图片
        const generalCheckboxes = wrapper.findAll('.setting-panel')[0].findAll('.setting-checkbox')
        expect(generalCheckboxes).toHaveLength(6)

        // 批次 A + B 已实现：全部 5 项窗口/启动复选框可用
        for (const index of [0, 1, 2, 3, 4]) {
            expect(generalCheckboxes[index].attributes('disabled')).toBeUndefined()
        }
        // 1.5.6 UI 简洁化：开机自启「安装后生效」说明收进标签旁 ⓘ，不再用原生 title
        expect(generalCheckboxes[2].attributes('title')).toBeUndefined()
        expect(
            wrapper
                .findAll('.setting-panel')[0]
                .findAll('.setting-row')[2]
                .find('.info-tip__trigger')
                .exists()
        ).toBe(true)
        expect(generalCheckboxes[0].attributes('title')).toBeUndefined()
        // 批次 B #4：最小化到托盘已实现，不再带「暂未实现」tooltip
        expect(generalCheckboxes[3].attributes('title')).toBeUndefined()
        expect(generalCheckboxes[4].attributes('title')).toBeUndefined()

        const remoteImageCheckbox = generalCheckboxes[5]
        expect(remoteImageCheckbox.attributes('disabled')).toBeUndefined()
        expect((remoteImageCheckbox.element as HTMLInputElement).checked).toBe(false)

        // 文件面板：最近文件数量已实现（不再禁用，带范围提示 tooltip）；自动保存仍可用
        await wrapper.findAll('.sidebar-item')[1].trigger('click')
        const filePanel = wrapper.findAll('.setting-panel')[1]
        expect(filePanel.findAll('.setting-checkbox')).toHaveLength(1)
        expect(filePanel.findAll('input[type="number"]:disabled')).toHaveLength(0)
        const recentCountInput = filePanel.find('input[min="5"]')
        expect(recentCountInput.exists()).toBe(true)
        expect(recentCountInput.attributes('disabled')).toBeUndefined()
        // 1.5.6 UI 简洁化：范围/裁剪说明收进标签旁 ⓘ，不再用原生 title
        expect(recentCountInput.attributes('title')).toBeUndefined()
        expect(filePanel.findAll('.setting-row')[2].find('.info-tip__trigger').exists()).toBe(true)

        // 备份面板（批次 C #8/#9）：自动备份/间隔已启用（不再禁用），保留数量仍可用
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        const backupPanel = wrapper.findAll('.setting-panel')[4]
        expect(backupPanel.findAll('.setting-checkbox:disabled')).toHaveLength(0)
        expect(backupPanel.findAll('input[type="number"]:disabled')).toHaveLength(0)
        expect(backupPanel.findAll('input[type="number"]')).toHaveLength(2)
        // 1.5.6 UI 简洁化：备份间隔说明收进标签旁 ⓘ，不再用原生 title
        expect(backupPanel.find('input[min="1"]').attributes('title')).toBeUndefined()
        expect(backupPanel.findAll('.setting-row')[1].find('.info-tip__trigger').exists()).toBe(
            true
        )
    })

    // 1.5.7 设置菜单分类重组（方案 B）：系统设置不再提供外观页签与「打开主题设置」入口，
    // 应用主题显示名 / 跟随系统主题 / 界面风格密度等外观控件已迁至「外观与主题」对话框
    // （本文件前部「外观与主题」用例覆盖其渲染 / 即时预览 / 保存 / 取消回滚）。
    // 系统设置仅保留外观字段快照写回语义（快照字段完整，避免覆盖主进程其它设置）。
    it('no longer renders the appearance tab or theme entry (moved to Appearance & Theme)', () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        expect(wrapper.find('.theme-current-name').exists()).toBe(false)
        // 文件页签仍有「浏览目录」按钮；这里只校验外观专属控件/入口不存在
        expect(wrapper.text()).not.toContain('打开主题设置')
        expect(wrapper.find('[data-testid="ui-style-select"]').exists()).toBe(false)
        expect(wrapper.findAll('.sidebar-item')).toHaveLength(5)
    })

    // 批次 C #8/#9：自动备份组已实现——「暂未实现」提示替换为行为说明，
    // 启用开关与间隔输入可编辑（保留数量原有可编辑行为不变）；
    // P2-11：启用开关默认关闭（opt-in），配置未返回该字段时回退默认 false
    it('renders the auto backup group hint and editable inputs', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        const backupPanel = wrapper.findAll('.setting-panel')[4]
        // 1.5.6 UI 简洁化：自动备份行为说明收进分组标题旁 ⓘ，不再常显
        const backupTips = wrapper
            .findAllComponents(InfoTip)
            .map((tip) => String(tip.props('text')))
        expect(backupTips.some((text) => text.includes('按设定间隔'))).toBe(true)
        expect(backupPanel.text()).not.toContain('按设定间隔')
        expect(backupPanel.find('.group-title .info-tip__trigger').exists()).toBe(true)

        const enableCheckbox = backupPanel.find('.setting-checkbox')
        // P2-11：默认关闭（opt-in）
        expect((enableCheckbox.element as HTMLInputElement).checked).toBe(false)
        await enableCheckbox.setValue(true)
        expect((enableCheckbox.element as HTMLInputElement).checked).toBe(true)
        await enableCheckbox.setValue(false)
        expect((enableCheckbox.element as HTMLInputElement).checked).toBe(false)
        expect(backupPanel.text()).not.toContain('暂无对应功能实现')
    })

    // P1-FE-06：「浏览」默认路径经 IPC.FILE.SELECT_DIRECTORY 实现（原 void 0 空实现）
    it('browses the default path through the directory selector', async () => {
        // 首开回填修复后挂载会先读取应用主题显示名（同一 invoke 通道）；
        // 按通道返回，避免一次性 mock 被挂载阶段的主题读取消费。
        invoke.mockImplementation((channel: string) =>
            channel === 'baize:file:select-directory'
                ? Promise.resolve('D:\\notes')
                : Promise.resolve(undefined)
        )
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()
        await wrapper.findAll('.sidebar-item')[1].trigger('click')
        await wrapper.find('.browse-btn').trigger('click')
        await flushPromises()

        expect(invoke).toHaveBeenCalledWith('baize:file:select-directory')
        expect((wrapper.find('.path-input-group input').element as HTMLInputElement).value).toBe(
            'D:\\notes'
        )
    })

    // P1-FE-06：「立即备份」经 config:write('backup') 触发主进程配置目录拷贝
    it('creates a config backup and reports the result', async () => {
        configRead.mockImplementation((name: string) =>
            Promise.resolve(
                name === 'backup'
                    ? {
                          backups: [{ name: 'config-backup-20260101-120000', fileCount: 3 }],
                          latest: 'config-backup-20260101-120000'
                      }
                    : {}
            )
        )
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        await wrapper.findAll('.action-btn')[0].trigger('click')
        await flushPromises()

        expect(configWrite).toHaveBeenCalledWith('backup', { action: 'create', keep: 5 })
        const status = wrapper.find('.backup-status').text()
        expect(status).toContain('config-backup-20260101-120000')
        expect(status).toContain('3')
    })

    // P1-FE-06：「从备份恢复」无备份时明确提示，不静默失败
    it('reports when there is no backup to restore', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        await wrapper.findAll('.action-btn')[1].trigger('click')
        await flushPromises()

        expect(wrapper.find('.backup-status').text()).toContain('暂无可恢复的备份')
        expect(configWrite).not.toHaveBeenCalledWith('backup', expect.anything())
    })

    // P1-FE-06：「从备份恢复」恢复最近一次备份并经 config:write('backup') 触发
    it('restores the latest config backup', async () => {
        configRead.mockImplementation((name: string) =>
            Promise.resolve(
                name === 'backup'
                    ? {
                          backups: [{ name: 'config-backup-20260101-120000', fileCount: 3 }],
                          latest: 'config-backup-20260101-120000'
                      }
                    : {}
            )
        )
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        await wrapper.findAll('.action-btn')[1].trigger('click')
        await flushPromises()

        expect(configWrite).toHaveBeenCalledWith('backup', {
            action: 'restore',
            name: 'config-backup-20260101-120000'
        })
        expect(wrapper.find('.backup-status').text()).toContain('已从备份')
    })

    // AS-9（P3 隐私）：远程图片隐私开关——通用面板可编辑、默认关闭、随「应用」写入 system 配置
    it('renders the remote image privacy switch off by default and writes it on apply (AS-9)', async () => {
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const generalPanel = wrapper.findAll('.setting-panel')[0]
        expect(generalPanel.text()).toContain('允许加载远程图片')
        expect(generalPanel.text()).toContain('隐私')

        const privacyCheckbox = generalPanel.findAll('.setting-checkbox')[5]
        expect((privacyCheckbox.element as HTMLInputElement).checked).toBe(false)

        await privacyCheckbox.setValue(true)
        await wrapper.find('.btn-apply').trigger('click')

        expect(configWrite).toHaveBeenCalledWith(
            'system',
            expect.objectContaining({ allowRemoteImages: true })
        )
        expect(wrapper.emitted('apply')![0][0]).toEqual(
            expect.objectContaining({ allowRemoteImages: true })
        )
    })

    it('loads the stored allowRemoteImages value when opening (AS-9)', async () => {
        configRead.mockImplementation((name: string) =>
            Promise.resolve(
                name === 'backup' ? { backups: [], latest: null } : { allowRemoteImages: true }
            )
        )
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: false }
        })
        await wrapper.setProps({ visible: true })
        await flushPromises()

        const generalPanel = wrapper.findAll('.setting-panel')[0]
        expect(
            (generalPanel.findAll('.setting-checkbox')[5].element as HTMLInputElement).checked
        ).toBe(true)
    })
})

describe('SystemSettingDialog i18n', () => {
    beforeEach(() => {
        vi.stubGlobal('api', { config: { write: vi.fn(), read: vi.fn().mockResolvedValue({}) } })
        // 首开回填修复后，挂载即读取应用主题显示名（经既有 invoke 通道）
        vi.stubGlobal('electron', {
            ipcRenderer: { send: vi.fn(), invoke: vi.fn().mockResolvedValue(undefined) }
        })
    })

    afterEach(() => {
        // 恢复默认语言，避免影响后续用例
        setLocale('zh-CN')
        vi.restoreAllMocks()
    })

    it('renders English copy after switching the locale', async () => {
        setLocale('en-US')
        const wrapper = mount(SystemSettingDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await flushPromises()
        expect(wrapper.find('.title-text').text()).toBe('System settings')
        expect(wrapper.findAll('.sidebar-item').map((item) => item.text())).toEqual([
            '⚙️General',
            '📁Files',
            '🧩Features',
            '✍️Writing experience',
            '💾Backup & restore'
        ])
        expect(wrapper.findAll('.setting-panel')[0].text()).toContain('Interface language')
        // AS-9：隐私开关文案同步英文
        expect(wrapper.findAll('.setting-panel')[0].text()).toContain('Allow loading remote images')
        // 1.5.7 设置菜单分类重组：系统设置不再有外观页签（外观与主题为独立对话框）；
        // 切换到备份页签校验自动备份组说明同步英文
        await wrapper.findAll('.sidebar-item')[4].trigger('click')
        expect(wrapper.findAll('.setting-panel')[4].text()).toContain('Enable auto backup')
        // 1.5.6 UI 简洁化：备份间隔说明收进 ⓘ（文案随 locale 同步翻译）
        const backupTips = wrapper
            .findAllComponents(InfoTip)
            .map((tip) => String(tip.props('text')))
        expect(backupTips.some((text) => text.includes('1~72 hours'))).toBe(true)
        wrapper.unmount()
    })
})

// 1.5.7 设置菜单分类重组（方案 B）：设置 → 关于（版本 / 运行环境 / 项目主页 / 检查更新 / 开源许可）
describe('AboutDialog（关于）', () => {
    const versionInfo = {
        appVersion: '1.5.7',
        electronVersion: '43.0.0',
        chromeVersion: '150.0.0',
        nodeVersion: '24.0.0',
        vueVersion: '3.5.0',
        viteVersion: '8.0.0',
        typescriptVersion: '6.0.0',
        monacoEditorVersion: '0.57.0',
        markdownItVersion: '15.0.0'
    }
    let getVersion: ReturnType<typeof vi.fn>

    beforeEach(() => {
        getVersion = vi.fn().mockResolvedValue(versionInfo)
        vi.stubGlobal('api', {
            app: { getVersion },
            config: { read: vi.fn().mockResolvedValue(null), write: vi.fn() }
        })
        closeAboutDialogState()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    function mountAbout(visible = true) {
        return mount(AboutDialog, {
            ...dialogMountOptions,
            props: { visible }
        })
    }

    it('renders app version, runtime versions, license and external links', async () => {
        const wrapper = mountAbout()
        await flushPromises()

        expect(wrapper.find('.title-text').text()).toBe(t('dialogRenderer.about.title'))
        expect(wrapper.find('[data-testid="about-app-version"]').text()).toBe('v1.5.7')
        // 运行环境：Electron / Chromium / Node（来自 SYSTEM.APP_VERSION 的 AppVersionInfo）
        expect(wrapper.find('[data-testid="about-electron-version"]').text()).toBe('v43.0.0')
        expect(wrapper.find('[data-testid="about-chromium-version"]').text()).toBe('v150.0.0')
        expect(wrapper.find('[data-testid="about-node-version"]').text()).toBe('v24.0.0')
        // 开源许可：MIT（真源仓库根 LICENSE）
        expect(wrapper.text()).toContain(ABOUT_LICENSE_NAME)
        expect(wrapper.text()).toContain(t('dialogRenderer.about.licenseCopyright'))
        // 三个外链入口
        expect(wrapper.find('[data-testid="about-link-project"]').text()).toBe(
            t('dialogRenderer.about.projectHome')
        )
        expect(wrapper.find('[data-testid="about-link-updates"]').text()).toBe(
            t('dialogRenderer.about.checkUpdates')
        )
        expect(wrapper.find('[data-testid="about-link-license"]').text()).toBe(
            t('dialogRenderer.about.viewLicense')
        )
        // 底栏关闭按钮
        const closeBtn = wrapper.find('.footer .btn-close')
        expect(closeBtn.text()).toBe(t('common.close'))
        await closeBtn.trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
        wrapper.unmount()
    })

    it('opens the project home / releases / license URLs through the existing external-link chain', async () => {
        const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
        const wrapper = mountAbout()
        await flushPromises()

        await wrapper.find('[data-testid="about-link-project"]').trigger('click')
        expect(openSpy).toHaveBeenCalledWith(
            ABOUT_PROJECT_HOME_URL,
            '_blank',
            'noopener, noreferrer'
        )

        await wrapper.find('[data-testid="about-link-updates"]').trigger('click')
        expect(openSpy).toHaveBeenCalledWith(ABOUT_RELEASES_URL, '_blank', 'noopener, noreferrer')
        // 「检查更新」打开 GitHub Releases（不伪造版本检测结果）
        expect(ABOUT_RELEASES_URL.endsWith('/releases')).toBe(true)

        await wrapper.find('[data-testid="about-link-license"]').trigger('click')
        expect(openSpy).toHaveBeenCalledWith(ABOUT_LICENSE_URL, '_blank', 'noopener, noreferrer')
        expect(ABOUT_LICENSE_URL.endsWith('/LICENSE')).toBe(true)
        wrapper.unmount()
    })

    it('keeps the dialog usable and shows an inline hint when version loading fails', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        getVersion.mockRejectedValue(new Error('IPC 不可用'))
        const wrapper = mountAbout()
        await flushPromises()

        expect(errorSpy).toHaveBeenCalled()
        expect(wrapper.find('[data-testid="about-app-version"]').text()).toBe('—')
        expect(wrapper.find('[data-testid="about-electron-version"]').text()).toBe('—')
        expect(wrapper.find('.about-error').text()).toBe(
            t('dialogRenderer.about.versionUnavailable')
        )
        wrapper.unmount()
    })

    it('reloads version info when reopened (visible false → true)', async () => {
        const wrapper = mountAbout(false)
        await flushPromises()
        // 未打开时不读取版本（BaseDialog v-if 语义）
        expect(getVersion).not.toHaveBeenCalled()

        await wrapper.setProps({ visible: true })
        await flushPromises()
        expect(getVersion).toHaveBeenCalledTimes(1)

        await wrapper.setProps({ visible: false })
        await wrapper.setProps({ visible: true })
        await flushPromises()
        expect(getVersion).toHaveBeenCalledTimes(2)
        wrapper.unmount()
    })
})

describe('FontSelectDialog', () => {
    it('renders the font selects and style buttons', () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const selects = wrapper.findAll('.select-style')
        expect(selects).toHaveLength(3)
        // 字体列表（含重复的 Courier New）共 18 项，字号 5pt-40pt 共 36 项
        expect(selects[0].findAll('option')).toHaveLength(18)
        expect(selects[1].findAll('option')).toHaveLength(36)
        expect(wrapper.findAll('.font-style-btn')).toHaveLength(4)
    })

    it('toggles the bold style button state', async () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const boldBtn = wrapper.findAll('.font-style-btn')[0]
        expect(boldBtn.classes()).not.toContain('active')
        await boldBtn.trigger('click')
        expect(boldBtn.classes()).toContain('active')
        await boldBtn.trigger('click')
        expect(boldBtn.classes()).not.toContain('active')
    })

    it('updates the preview style from the selected color', async () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        // 第一个调色板是字体颜色，commonColors 第 3 项为 #FF0000
        await wrapper.findAll('.color-btn')[2].trigger('click')
        const style = wrapper.find('.preview-area').attributes('style')
        expect(style).toContain('color: rgb(255, 0, 0)')
    })

    it('emits html with the font settings when clicking insert (and stays open)', async () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.text-input-area').setValue('你好世界')
        await wrapper.findAll('.font-style-btn')[0].trigger('click') // 加粗
        await wrapper.find('.btn-insert').trigger('click')

        const html = wrapper.emitted('apply')![0][0] as string
        expect(html).toContain('<b>')
        expect(html).toContain('你好世界')
        expect(html).toContain('font-size: 15pt;')
        expect(html).toContain("font-family: 'Arial';")
        expect(html).toContain('text-align: left;')
        // 「插入」只插入不关闭，便于继续调整/多次插入
        expect(wrapper.emitted('close')).toBeUndefined()
    })

    it('closes without inserting when clicking confirm', async () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.text-input-area').setValue('确认文字')
        await wrapper.find('.btn-confirm').trigger('click')
        // 「确定」只关闭窗口，不触发插入（插入由「插入」按钮负责）
        expect(wrapper.emitted('apply')).toBeUndefined()
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('shows the placeholder text in the preview when the input is empty', () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        expect(wrapper.find('.preview-area span').text()).toBe('这是一段预览文字。')
    })

    it('emits close when clicking cancel', async () => {
        const wrapper = mount(FontSelectDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

describe('MermaidEditDialog', () => {
    it('renders the initial mermaid code and a diagram preview container', () => {
        const wrapper = mount(MermaidEditDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        expect(
            (wrapper.find('textarea.code-editor').element as HTMLTextAreaElement).value
        ).toContain('graph TD')
        expect(wrapper.find('.preview-area .mermaid-preview').exists()).toBe(true)
    })

    it('updates the preview while typing', async () => {
        const wrapper = mount(MermaidEditDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('textarea.code-editor').setValue('graph TD;A-->B')
        expect(wrapper.find('.preview-area .mermaid-preview').exists()).toBe(true)
    })

    it('formats the code into a mermaid code block', async () => {
        const wrapper = mount(MermaidEditDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.tool-btn').trigger('click')
        const value = (wrapper.find('textarea.code-editor').element as HTMLTextAreaElement).value
        expect(value.startsWith('```mermaid\n')).toBe(true)
        expect(value.endsWith('\n```\n')).toBe(true)
        expect(value).toContain('    graph TD')
    })

    it('clears the code and resets the preview', async () => {
        const wrapper = mount(MermaidEditDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.findAll('.tool-btn')[1].trigger('click')
        expect((wrapper.find('textarea.code-editor').element as HTMLTextAreaElement).value).toBe('')
        expect(wrapper.find('.preview-area .placeholder').text()).toBe('预览区域')
    })

    it('emits the current code when inserting', async () => {
        const wrapper = mount(MermaidEditDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('textarea.code-editor').setValue('sequenceDiagram')
        await wrapper.find('.btn-primary').trigger('click')
        expect(wrapper.emitted('insert')).toHaveLength(1)
        expect(wrapper.emitted('insert')![0][0]).toBe('sequenceDiagram')
    })

    it('emits close when clicking cancel', async () => {
        const wrapper = mount(MermaidEditDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

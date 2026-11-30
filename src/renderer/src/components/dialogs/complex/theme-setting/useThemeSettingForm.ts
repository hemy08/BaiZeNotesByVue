/**
 * 外观与主题对话框 —— 共享草稿 / 主题数据加载 / 外观预览与保存 / 取消恢复 composable
 *
 * ## 历史沿革
 * 拆分前 `ThemeSettingDialog.vue` 同时持有主题选择草稿、字体草稿、主题列表数据与
 * 打开时加载逻辑；设置对话框二期拆分后这些状态与副作用收敛到本 composable。
 * 1.5.7 设置菜单分类重组（方案 B）后本对话框扩展为「外观与主题」：
 * 除原有 3 个页签（应用主题 / 编辑器主题 / 字体设置）外，新增「界面风格与密度」页签，
 * 并把原系统设置「外观设置」页签的 system 配置字段（字体/风格/密度/减少透明/跟随系统）
 * 迁移进来，因此本 composable 增加第二份草稿 `appearance` 与其加载 / 即时预览 / 取消回滚 /
 * 保存链路。
 *
 * ## 对外契约（壳层与测试共用）
 * 既有（保持不变）：
 * - `currentTheme` / `separateEditorTheme` / `currentMonacoTheme`：主题选择草稿
 *   （打开时记录初始值，取消时恢复；点选应用主题时由壳层立即 emit('change')）；
 * - `fonts`：编辑器/预览字体草稿（既不读取配置也不随 apply 提交，拆分前即该行为）；
 * - `themeCategories` / `allMonacoThemes` / `isLoading` / `loadError`：主题列表数据与错误态；
 * - `loadThemes()`：打开时读取全部主题 + 编辑器主题 + 当前主题配置（失败可重试）；
 * - `resetSettings()`：取消时恢复主题选择，返回需要回滚的初始选择（未修改返回 null）。
 *
 * 新增（1.5.7 设置菜单分类重组）：
 * - `appearance`：system 配置中的外观字段草稿（界面字体/字号、跟随系统、风格、密度、
 *   减少透明），类型/默认值见 `./model.ts` 的 AppearanceSystemSettings（默认值引用
 *   shared SYSTEM_SETTING_FALLBACK，不另写一份）；
 * - `updateAppearance(patch)`：合并草稿 + **即时预览**（风格/密度/透明走 useTheme 的
 *   applyUiAppearance 写根元素 data-*；界面字体/字号注入临时 <style> 覆盖，与主进程
 *   buildFontCss 同一选择器口径）——预览不写盘，取消可回滚；
 * - `resetAppearance()`：取消时恢复打开时外观值，并把预览回滚到初始值（含移除字体预览）；
 * - `saveAppearanceSettings()`：把**仅外观字段**写入 `config:write('system')`
 *   （主进程 saveSystemSetting 为浅合并，不会覆盖其它系统设置），失败弹错误提示并返回
 *   false（壳层据此不关闭对话框）；成功后记录新的初始值并移除字体预览（主进程已按新配置
 *   重新注入字体 CSS）。
 *
 * 说明：主题类字段（appTheme/editorTheme/separateEditorTheme）仍走既有 `change` 事件由
 * 父级 `useTheme.changeTheme` 写 theme 配置；本 composable 不重复写 theme 配置。
 */
import { computed, reactive, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { IPC } from '../../../../../../shared/ipc-channels'
// 第 2 批契约重构：主题领域类型以 shared/types/theme.ts 为唯一真源（不再本地维护 partial 副本）；
// 分组清单以 shared/constants/ui/theme.ts 的 THEME_GROUPS 为唯一真源（浅色/深色/护眼 3 组）。
import type {
    AppThemeConfig,
    MonacoThemeListItem,
    SystemSetting,
    ThemeListItem
} from '../../../../../../shared/types'
import { THEME_GROUPS } from '../../../../../../shared/constants/ui/theme'
import { logger } from '../../../../common/logger'
import { t } from '../../../../common/i18n'
import { describeActionError, reportActionFailure } from '../../../../common/action-feedback'
import { useTheme } from '../../../../composables/useTheme'
import {
    createDefaultThemeDialogSelection,
    createDefaultThemeFontSettings,
    createDefaultAppearanceSystemSettings,
    isAppearanceSettingsDirty,
    mergeStoredAppearanceSettings,
    pickAppearanceSystemPayload,
    type AppearanceSystemSettings,
    type MonacoThemeViewItem,
    type ThemeCategory,
    type ThemeDialogSelection,
    type ThemeFontSettings
} from './model'

/** useThemeSettingForm 的返回值（壳层与测试共用同一份契约） */
export interface ThemeSettingForm {
    /** 应用主题草稿（当前选中应用主题 type） */
    currentTheme: Ref<string>
    /** 独立编辑器主题开关（拆分前后均在草稿中，随 apply 提交） */
    separateEditorTheme: Ref<boolean>
    /** 编辑器主题草稿（当前选中 Monaco 主题 type） */
    currentMonacoTheme: Ref<string>
    /** 字体设置草稿（编辑器/预览字体；字体页签展示用，不参与配置保存） */
    fonts: ThemeFontSettings
    /** system 配置中的外观字段草稿（界面字体/字号/跟随系统/风格/密度/减少透明） */
    appearance: AppearanceSystemSettings
    /** 外观草稿是否偏离打开时的初始值（仅供契约测试/壳层判断） */
    isAppearanceDirty: ComputedRef<boolean>
    /** 应用主题分组数据（THEME_GROUPS 生成） */
    themeCategories: Ref<ThemeCategory[]>
    /** 编辑器主题视图项（含预览配色） */
    allMonacoThemes: Ref<MonacoThemeViewItem[]>
    /** 主题列表是否加载中（面板显示加载态，避免首次打开空白） */
    isLoading: Ref<boolean>
    /** 主题列表加载失败文案（空串 = 无错误；非空时面板显示错误态 + 重试） */
    loadError: Ref<string>
    /** 打开对话框时加载主题列表、当前主题配置与 system 外观字段（兼作失败后的重试入口） */
    loadThemes: () => Promise<void>
    /** 合并外观草稿并即时预览（不写盘；取消可经 resetAppearance 回滚） */
    updateAppearance: (patch: Partial<AppearanceSystemSettings>) => void
    /** 保存外观字段到 system 配置（只提交外观字段；成功返回 true，失败弹错误提示返回 false） */
    saveAppearanceSettings: () => Promise<boolean>
    /**
     * 取消：恢复打开时的外观值并回滚预览（风格/密度/透明 + 界面字体）。
     * @returns 草稿是否发生过偏离（返回值不影响草稿复位语义）
     */
    resetAppearance: () => boolean
    /**
     * 取消：恢复打开时加载的主题选择（字体草稿保持不动，与拆分前一致）。
     *
     * P2 #17：返回回滚目标——草稿与打开时初始值不同（用户已改变应用主题/编辑器主题）时
     * 返回打开时的初始选择，壳层据此 emit 一次 `change(initial...)` 恢复已即时应用的主题；
     * 草稿未变化时返回 null（壳层不额外 emit，避免无谓的写盘/广播）。
     */
    resetSettings: () => ThemeDialogSelection | null
}

/**
 * 界面字体预览样式表（渲染层本地注入，用于「即时预览 + 取消回滚」）。
 *
 * 与主进程 `buildFontCss`（src/main/config/system-setting.ts）保持同一选择器口径，
 * 值使用 !important 覆盖已生效的配置字体；保存成功后由主进程按新配置重新注入 CSS，
 * 本预览样式随即移除（避免两份样式长期并存）。
 */
const FONT_PREVIEW_STYLE_ID = 'baize-appearance-theme-font-preview'
const FONT_PREVIEW_SELECTORS = [
    'body, .title-bar, .menu-bar, .menu-label, .menu-item-label,',
    ' .workspace-area, .status-bar, .navi-tab, .resource-manager,',
    ' .md-edit-tools, .md-preview, .resizer-md, .resizer-main, #file-bar'
].join('')

/** 写入/更新界面字体预览样式（jsdom 等无 document 环境静默跳过） */
function applyFontPreview(fontFamily: string, fontSize: number): void {
    if (typeof document === 'undefined' || !document.head) {
        return
    }
    let style = document.getElementById(FONT_PREVIEW_STYLE_ID) as HTMLStyleElement | null
    if (!style) {
        style = document.createElement('style')
        style.id = FONT_PREVIEW_STYLE_ID
        document.head.appendChild(style)
    }
    style.textContent = `${FONT_PREVIEW_SELECTORS} { font-family: ${fontFamily} !important; font-size: ${fontSize}px !important; }`
}

/** 移除界面字体预览样式（取消/保存成功后调用；无样式时静默） */
function clearFontPreview(): void {
    if (typeof document === 'undefined') {
        return
    }
    document.getElementById(FONT_PREVIEW_STYLE_ID)?.remove()
}

export function useThemeSettingForm(): ThemeSettingForm {
    // 主题单例：外观即时预览（风格/密度/透明）复用既有 applyUiAppearance 唯一实现
    const themeApi = useTheme()

    // 初始主题选择（也用于取消时恢复）：默认值见 ./model.ts
    const initialSettings = ref<ThemeDialogSelection>(createDefaultThemeDialogSelection())
    const currentTheme = ref(initialSettings.value.currentTheme)
    const separateEditorTheme = ref(initialSettings.value.separateEditorTheme)
    const currentMonacoTheme = ref(initialSettings.value.currentMonacoTheme)

    // 字体草稿：拆分前即对话框本地状态（既不读取配置也不随 apply 提交），
    // 拆分后提升到 composable 以保证页签切换（v-if 重挂载）不丢值。
    const fonts = reactive<ThemeFontSettings>(createDefaultThemeFontSettings())

    // 1.5.7 设置菜单分类重组：system 外观字段草稿（打开时记录初始值，取消/保存后更新快照）
    const appearance = reactive<AppearanceSystemSettings>(createDefaultAppearanceSystemSettings())
    const initialAppearance = ref<AppearanceSystemSettings>(createDefaultAppearanceSystemSettings())
    const isAppearanceDirty = computed(() =>
        isAppearanceSettingsDirty(appearance, initialAppearance.value)
    )

    const themeCategories = ref<ThemeCategory[]>([])
    const allMonacoThemes = ref<MonacoThemeViewItem[]>([])
    // P2 功能错误处理修复：加载态 / 失败文案（面板据此显示加载或「错误 + 重试」降级 UI）
    const isLoading = ref(false)
    const loadError = ref('')

    /**
     * 记录「打开时初始主题选择」快照（P2 #17：取消回滚目标）。
     *
     * 调用于两处：
     * 1. `loadThemes()` 起始处：父级懒加载包装组件打开过一次后保持挂载，二次打开时列表
     *    来自上一次加载、可立即点选（配置读取可能尚未返回）。先按当前草稿记快照——
     *    此时草稿即上一次确认/取消后的已应用主题，保证取消回滚到的是「本次打开前」的主题，
     *    而不是上一次打开前更旧的快照；
     * 2. 主题配置读取成功后：以主进程配置为打开时初始值（唯一真源）；
     * 读取失败走 catch，不覆盖快照（仍按默认/上次值处理）。
     */
    function captureInitialSettings(): void {
        initialSettings.value = {
            currentTheme: currentTheme.value,
            separateEditorTheme: separateEditorTheme.value,
            currentMonacoTheme: currentMonacoTheme.value
        }
    }

    /** 记录「打开时初始外观值」快照（取消回滚 / 保存成功后的新基线） */
    function captureInitialAppearance(): void {
        initialAppearance.value = { ...appearance }
    }

    /** 打开对话框时读取全部主题 / 编辑器主题 / 当前主题配置 / system 外观字段 */
    async function loadThemes(): Promise<void> {
        isLoading.value = true
        loadError.value = ''
        // P2 #17：进入本次打开/重试时先记录回滚快照（见 captureInitialSettings 注释）
        captureInitialSettings()
        captureInitialAppearance()
        // 本次打开不继承上一次未完成/异常退出的字体预览样式
        clearFontPreview()
        try {
            const allThemes = (await window.electron.ipcRenderer.invoke(
                IPC.THEME.GET_ALL_THEMES
            )) as ThemeListItem[]

            // 第 2 批契约重构：3 组分类清单统一引用 shared/constants/ui/theme 的 THEME_GROUPS，
            // 本组件不再维护主题 id 硬编码数组（浅色/深色/护眼归属的唯一真源）。
            // 过滤条件与迁移前逐项一致：按组内 type 清单筛选主进程返回的全部主题，
            // 未在清单中的主题（历史/未知值）不展示。
            themeCategories.value = THEME_GROUPS.map((group) => ({
                nameKey: group.labelKey,
                themes: allThemes.filter((item) => group.types.includes(item.type))
            }))

            const monacoThemes = (await window.electron.ipcRenderer.invoke(
                IPC.THEME.GET_ALL_MONACO_THEMES
            )) as MonacoThemeListItem[]
            allMonacoThemes.value = monacoThemes.map((item) => ({
                type: item.type,
                name: item.config.name,
                config: item.config,
                colors: {
                    bg: item.config.backgroundColor || (item.config.isDark ? '#1e1e1e' : '#ffffff'),
                    text:
                        item.config.foregroundColor || (item.config.isDark ? '#d4d4d4' : '#333333'),
                    accent: item.config.isDark ? '#007acc' : '#007acc'
                }
            }))

            const themeConfig = await window.api.config.read<AppThemeConfig>('theme')
            if (themeConfig) {
                currentTheme.value = themeConfig.currentTheme || 'baize'
                separateEditorTheme.value = themeConfig.separateEditorTheme || false
                currentMonacoTheme.value = themeConfig.editorTheme || 'vs'
            }
            // P2 #17：配置读取完成后的主题选择即「打开时初始值」（读取失败不覆盖快照）
            captureInitialSettings()

            // 1.5.7 外观字段：读取 system 配置（独立 try/catch——外观读取失败不得影响
            // 主题列表加载与主题页签可用性，草稿保持上次值/默认值）。
            try {
                const systemSetting = await window.api.config.read<SystemSetting>('system')
                Object.assign(appearance, mergeStoredAppearanceSettings(appearance, systemSetting))
            } catch (error) {
                logger.warn('读取系统外观设置失败，外观页签使用默认值:', error)
            }
            captureInitialAppearance()
        } catch (error) {
            // P2 功能错误处理修复：失败不再空白面板——清空半成品数据并记录可重试错误态，
            // 由壳层传入页签展示错误文案 + 「重试」按钮（重试调用本函数）。
            logger.error('加载主题失败:', error)
            themeCategories.value = []
            allMonacoThemes.value = []
            loadError.value = t('dialogRenderer.themeSetting.loadFailed', {
                error: describeActionError(error, t('common.unknown'))
            })
        } finally {
            isLoading.value = false
        }
    }

    /**
     * 合并外观字段补丁并即时预览（不写盘）。
     *
     * - 风格/密度/减少透明：走 useTheme().applyUiAppearance（既有唯一实现，写根元素
     *   data-style/data-density/data-transparency，玻璃降级等规则一致）；
     * - 界面字体/字号：注入本地 <style> 预览（与主进程 buildFontCss 同选择器口径）；
     * - useSystemTheme 无本地视觉预览（由主进程系统主题监听在保存后生效）。
     */
    function updateAppearance(patch: Partial<AppearanceSystemSettings>): void {
        Object.assign(appearance, patch)
        themeApi.applyUiAppearance({
            uiStyle: appearance.uiStyle,
            uiDensity: appearance.uiDensity,
            uiReduceTransparency: appearance.uiReduceTransparency
        })
        applyFontPreview(appearance.fontFamily, appearance.fontSize)
    }

    /**
     * 取消：恢复打开时的外观草稿，并把预览回滚到初始值。
     * @returns 草稿是否发生过偏离（壳层不需要额外动作，仅用于契约断言/日志）
     */
    function resetAppearance(): boolean {
        const initial = initialAppearance.value
        const changed = isAppearanceSettingsDirty(appearance, initial)
        Object.assign(appearance, initial)
        themeApi.applyUiAppearance({
            uiStyle: initial.uiStyle,
            uiDensity: initial.uiDensity,
            uiReduceTransparency: initial.uiReduceTransparency
        })
        // 字体预览撤销后由主进程已注入的配置 CSS 重新接管（取消未保存 → 配置未变）
        clearFontPreview()
        return changed
    }

    /**
     * 保存外观字段到 system 配置。
     *
     * - 只提交外观字段（主进程 saveSystemSetting 为浅合并，不覆盖其它系统设置）；
     * - 主进程写入副作用：重新注入界面字体 CSS（buildFontCss）+ 广播 SYSTEM_SETTING_UPDATE
     *   （风格/密度/透明由 BaiZeNotes 的广播处理再应用一次，值一致无观感变化）；
     * - 保存成功：更新初始值快照并移除本地字体预览（避免与主进程注入的样式长期并存）；
     * - 写入返回 false / IPC 异常：统一弹错误提示（带重试），返回 false 由壳层保持对话框打开。
     */
    async function saveAppearanceSettings(): Promise<boolean> {
        const payload = pickAppearanceSystemPayload(appearance)
        try {
            const saved = await window.api.config.write('system', payload)
            if (saved === false) {
                reportActionFailure({
                    title: t('dialogRenderer.systemSetting.saveFailedTitle'),
                    message: t('dialogRenderer.systemSetting.saveFailedMessage', {
                        error: t('workspace.config.writeReturnedFalse')
                    }),
                    retry: () => {
                        void saveAppearanceSettings()
                    }
                })
                return false
            }
            captureInitialAppearance()
            clearFontPreview()
            return true
        } catch (error) {
            logger.error('保存外观设置失败:', error)
            reportActionFailure({
                title: t('dialogRenderer.systemSetting.saveFailedTitle'),
                message: t('dialogRenderer.systemSetting.saveFailedMessage', {
                    error: describeActionError(error, t('common.unknown'))
                }),
                retry: () => {
                    void saveAppearanceSettings()
                }
            })
            return false
        }
    }

    /**
     * 取消：恢复打开时的主题选择，并返回需要回滚的初始选择（P2 #17）。
     *
     * 应用主题点选是「立即 emit('change') 生效」的语义（父级写盘），若用户取消时草稿
     * 已偏离打开时的初始值，仅恢复本地草稿无法撤销已应用主题，故返回初始选择供壳层
     * emit 一次 change(initial...) 走既有应用链路回滚；未修改时返回 null。
     * 字体草稿仍不参与取消恢复（与拆分前一致，「字体页签不持久化」语义不变）。
     */
    function resetSettings(): ThemeDialogSelection | null {
        const initial = initialSettings.value
        const changed =
            currentTheme.value !== initial.currentTheme ||
            separateEditorTheme.value !== initial.separateEditorTheme ||
            currentMonacoTheme.value !== initial.currentMonacoTheme

        currentTheme.value = initial.currentTheme
        separateEditorTheme.value = initial.separateEditorTheme
        currentMonacoTheme.value = initial.currentMonacoTheme

        return changed ? { ...initial } : null
    }

    return {
        currentTheme,
        separateEditorTheme,
        currentMonacoTheme,
        fonts,
        appearance,
        isAppearanceDirty,
        themeCategories,
        allMonacoThemes,
        isLoading,
        loadError,
        loadThemes,
        updateAppearance,
        saveAppearanceSettings,
        resetAppearance,
        resetSettings
    }
}

/**
 * 1.5.7 设置菜单分类重组（方案 B）：「外观与主题」对话框共享状态（模块单例）。
 *
 * ## 为什么单独成模块
 * 「外观与主题」对话框沿用既有 `useConfigStore.dialogs.themeSettings` 显隐契约
 * （`shared/types/dialog.ts` 的 `VueDialogName` 跨进程双向锁定，不新增/不改动该契约），
 * 但增加「打开时定位到哪个页签」的运行时诉求：
 * - 菜单「设置 → 外观与主题」默认定位「应用主题」；
 * - 编辑器设置里的「编辑器主题」入口需要直接定位「编辑器主题」；
 * - 系统设置不再提供外观入口，但旧入口若仍被调用可定位「应用主题」。
 *
 * 菜单动作（`menu-actions.ts`）、编辑器设置壳层与对话框宿主（`ThemeSettingDialog.vue`）
 * 不在同一组件上下文，用最小共享的模块单例传递「待打开页签」，避免为了一个初始页签
 * 去改跨进程对话框名契约。
 *
 * ## 生命周期
 * - `requestAppearanceThemeTab(tab)` 只登记偏好，不打开对话框；
 * - 对话框在每次 visible 变为 true 时调用 `consumeAppearanceThemeTab()` 取走偏好
 *   （取走即清空，二次打开不会复用旧偏好，回落到壳层上次页签/默认页签）；
 * - 单测通过 `resetAppearanceThemeTabStateForTesting()` 清理模块状态。
 */
import { ref } from 'vue'
import type { ThemeSettingPanelId } from './model'

/**
 * 「外观与主题」菜单动作 id（「设置 → 外观与主题」）。
 *
 * 动作 id 沿用 1.5.7 之前的 `baize:menu:setting:theme`（历史「主题设置」入口），
 * 保证 `menu-actions.ts` 既有拦截分支、E2E 与外部文档引用无需迁移；
 * 该动作**不转发**主进程 `IPC.MENU.ACTION`（纯渲染层对话框）。
 */
export const APPEARANCE_THEME_DIALOG_MENU_ACTION = 'baize:menu:setting:theme'

/** 待打开页签（null = 未指定，对话框保持上次页签/默认页签） */
const pendingTab = ref<ThemeSettingPanelId | null>(null)

/** 登记「下次打开外观与主题对话框时定位到的页签」（只登记，不打开对话框） */
export function requestAppearanceThemeTab(tab: ThemeSettingPanelId): void {
    pendingTab.value = tab
}

/**
 * 取走待打开页签（取走即清空）。
 * @returns 登记的页签；未登记时返回 null（调用方回落到默认页签）
 */
export function consumeAppearanceThemeTab(): ThemeSettingPanelId | null {
    const tab = pendingTab.value
    pendingTab.value = null
    return tab
}

/** 仅供单测：清空模块单例状态（生产代码不得调用） */
export function resetAppearanceThemeTabStateForTesting(): void {
    pendingTab.value = null
}

/**
 * 1.5.7 菜单可配置化批次 C：菜单栏配置可视化对话框共享状态（模块单例）。
 *
 * ## 为什么单独成模块（与 `ai-assistant-dialog-state.ts` / `Graph/graph-dialog-state.ts`
 * 同一既有模式）
 * 「设置 → 菜单栏配置」是纯渲染层对话框：菜单动作（`menu-actions.ts`）与宿主
 * （`BaiZeNotes.vue`）不在同一组件上下文，需要一个最小共享的显隐状态。
 *
 * 不放进 `useConfigStore` 的 `DialogState`：`DialogState` 的键集合被主进程
 * OPEN_VUE_DIALOG 契约双向锁定，本对话框完全由渲染层菜单打开、主进程从不参与，
 * 因此沿用「模块单例显隐 + 宿主只挂载」模式，避免为纯渲染层对话框改跨进程契约。
 *
 * ## 生命周期
 * 状态为模块级单例：宿主（`BaiZeNotes.vue`）只负责挂载组件并绑定 `visible`；
 * 对话框内部编辑草稿（三个 tab 各自一份）随组件挂载存活，关闭只切显隐不销毁宿主，
 * 再次打开时按打开瞬间的 store 配置重新初始化（未保存改动不跨打开保留）。
 */
import { reactive } from 'vue'

/**
 * 菜单栏配置对话框菜单动作 id（「设置 → 菜单栏配置」）。
 *
 * 单一真源：`menu-config.ts` 的菜单数据、`menu-actions.ts` 的渲染层精确拦截与单测共同引用，
 * 避免菜单与动作分发两处字面量漂移。命名沿用既有设置动作 `baize:menu:setting:*` 三段式。
 * 该动作**不转发**主进程 `IPC.MENU.ACTION`（纯渲染层对话框；主进程没有对应 handler）。
 */
export const MENU_BAR_CONFIG_DIALOG_MENU_ACTION = 'baize:menu:setting:menu-bar-config'

/** 菜单栏配置对话框共享状态 */
export interface MenuBarConfigDialogState {
    /** 显隐（由 {@link openMenuBarConfigDialogState} / {@link closeMenuBarConfigDialogState} 驱动） */
    visible: boolean
}

/** 模块单例状态（对话框只读渲染，写操作走下方函数） */
export const menuBarConfigDialogState = reactive<MenuBarConfigDialogState>({
    visible: false
})

/** 打开菜单栏配置对话框（只切显隐；宿主挂载由 BaiZeNotes.vue 负责） */
export function openMenuBarConfigDialogState(): void {
    menuBarConfigDialogState.visible = true
}

/** 关闭菜单栏配置对话框（只切显隐，不销毁宿主；编辑区未保存改动随之丢弃） */
export function closeMenuBarConfigDialogState(): void {
    menuBarConfigDialogState.visible = false
}

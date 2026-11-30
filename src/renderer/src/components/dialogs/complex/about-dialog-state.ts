/**
 * 1.5.7 设置菜单分类重组（方案 B）：「关于」对话框共享状态（模块单例）。
 *
 * ## 为什么单独成模块（与 `ai-assistant-dialog-state.ts` /
 * `menu-bar-config-dialog-state.ts` / `Graph/graph-dialog-state.ts` 同一既有模式）
 * 「设置 → 关于」是纯渲染层对话框：菜单动作（`menu-actions.ts`）与对话框宿主
 * （`BaiZeNotes.vue`）不在同一组件上下文，需要一个最小共享的显隐状态。
 *
 * 不放进 `useConfigStore` 的 `DialogState`：`DialogState` 的键集合被主进程
 * `OPEN_VUE_DIALOG` 契约双向锁定（`tests/unit/contract/dialog-contract.test.ts` /
 * `shared/types/dialog.ts` 的 `VueDialogName`），本对话框完全由渲染层菜单打开、
 * 主进程从不参与，因此沿用「模块单例显隐 + 宿主只挂载」模式，避免为纯渲染层对话框
 * 改跨进程契约。
 *
 * ## 生命周期
 * 状态为模块级单例：宿主（`BaiZeNotes.vue`）只负责挂载组件并绑定 `visible`，
 * 关闭只切显隐、不销毁宿主；主界面卸载/测试清理时调用
 * {@link closeAboutDialogState} 归零。
 */
import { reactive } from 'vue'

/**
 * 「关于」对话框菜单动作 id（「设置 → 关于」）。
 *
 * 单一真源：`menu-config.ts` 的菜单数据、`menu-actions.ts` 的渲染层精确拦截与单测
 * 共同引用，避免菜单与动作分发两处字面量漂移。命名沿用既有设置动作的
 * `baize:menu:setting:*` 三段式；该动作**不转发**主进程 `IPC.MENU.ACTION`
 * （纯渲染层对话框，主进程没有对应 handler）。
 */
export const ABOUT_DIALOG_MENU_ACTION = 'baize:menu:setting:about'

/** 关于对话框共享状态 */
export interface AboutDialogState {
    /** 显隐（由 {@link openAboutDialogState} / {@link closeAboutDialogState} 驱动） */
    visible: boolean
}

/** 模块单例状态（对话框只读渲染，写操作走下方函数） */
export const aboutDialogState = reactive<AboutDialogState>({
    visible: false
})

/** 打开关于对话框（只切显隐；宿主挂载由 BaiZeNotes.vue 负责） */
export function openAboutDialogState(): void {
    aboutDialogState.visible = true
}

/** 关闭关于对话框（只切显隐，不销毁宿主；再次打开时重新读取版本信息） */
export function closeAboutDialogState(): void {
    aboutDialogState.visible = false
}

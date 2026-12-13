/**
 * 2026-12-13（用户需求）：并排图片插入对话框的共享显隐状态（模块单例）。
 *
 * ## 为什么单独成模块（沿用 ai-assistant-dialog-state / image-paste-name-dialog-state 既有模式）
 * 入口分散在三处——「插入」菜单（menu-actions.ts 精确拦截）、编辑器斜杠命令
 * （`/image-row`）、命令面板（`insert-image-row`），对话框宿主在 `BaiZeNotes.vue`，
 * 三者不在同一组件上下文，需要一个最小共享的显隐状态：
 * - `openImageRowDialogState()`：打开对话框（宿主只读渲染）；
 * - `closeImageRowDialogState()`：关闭对话框（取消/ESC/关闭按钮/插入完成后调用）；
 * - `resetImageRowDialogStateForTesting()`：测试复位（幂等）。
 *
 * 不放进 `useConfigStore.dialogs`：该状态机的键集合被主进程 `OPEN_VUE_DIALOG` 契约
 * （`src/shared/types/dialog.ts` 的 `VueDialogName` 与 `tests/unit/contract/dialog-contract.test.ts`）
 * 严格双向锁定；本对话框完全由渲染层菜单/命令打开、主进程从不参与读写，属于纯渲染层
 * 模块单例对话框，不为一个插入交互去改跨进程契约。
 */
import { reactive } from 'vue'

/** 并排图片插入对话框共享状态 */
export interface ImageRowDialogState {
    /** 显隐（由 open / close 驱动；宿主只读渲染） */
    visible: boolean
}

/** 模块单例状态（对话框只读渲染，写操作走下方函数） */
export const imageRowDialogState = reactive<ImageRowDialogState>({
    visible: false
})

/**
 * 并排图片入口动作 id（菜单「插入 → 并排图片」/ 斜杠命令 / 命令面板同源）。
 *
 * 纯渲染层菜单动作：`menu-actions.ts` 在通用回退分发之前精确拦截并只切显隐，
 * 不向主进程转发 `IPC.MENU.ACTION`（主进程没有该动作 handler，转发会形成点击无反应的死入口）。
 */
export const IMAGE_ROW_DIALOG_MENU_ACTION = 'baize:menu:insert:image-row'

/** 打开并排图片插入对话框（重复调用幂等） */
export function openImageRowDialogState(): void {
    imageRowDialogState.visible = true
}

/** 关闭并排图片插入对话框（取消/ESC/关闭按钮/插入完成后） */
export function closeImageRowDialogState(): void {
    imageRowDialogState.visible = false
}

/**
 * 测试清理：复位显隐（幂等）。
 *
 * 生产代码无需调用：模块单例随渲染进程生命周期存在，显隐由 open/close 驱动。
 */
export function resetImageRowDialogStateForTesting(): void {
    imageRowDialogState.visible = false
}

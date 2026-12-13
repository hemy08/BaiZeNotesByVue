/**
 * 2026-12-13（用户需求）：粘贴图片手动命名的文件名输入对话框共享状态（模块单例）。
 *
 * ## 为什么单独成模块（沿用 ai-assistant-dialog-state / graph-dialog-state 既有模式）
 * 入口在编辑器 Ctrl+V 命令（`Markdown/hemy/hemy-editor-actions.ts`），对话框宿主在
 * `BaiZeNotes.vue`，两者不在同一组件上下文，需要一个最小共享的显隐状态 + Promise 请求/响应：
 * - `requestImagePasteFileName(suggestedName)`：打开对话框并返回等待用户确认的 Promise；
 * - `confirmImagePasteName(name)` / `cancelImagePasteName()`：结算 Promise 并隐藏对话框；
 * - 取消/ESC/关闭 → 以 `null` 结算（粘贴链路据此放弃插入图片）。
 *
 * 不放进 `useConfigStore.dialogs`：该状态机的键集合被主进程 `OPEN_VUE_DIALOG` 契约
 * （`src/shared/types/dialog.ts` 的 `VueDialogName` 与 `tests/unit/contract/dialog-contract.test.ts`）
 * 严格双向锁定；本对话框完全由渲染层 Ctrl+V 命令打开、主进程从不参与读写，属于纯渲染层
 * 模块单例对话框，不为一个粘贴交互去改跨进程契约。
 *
 * ## 重入语义
 * 同一时刻最多保留一个未决请求。若已有未决请求（例如上一次粘贴仍在等待命名时又触发一次
 * Ctrl+V），先按「取消」以 `null` 结算旧请求再替换为新请求，避免旧 Promise 永远悬挂。
 */
import { reactive } from 'vue'

/** 粘贴图片命名对话框共享状态 */
export interface ImagePasteNameDialogState {
    /** 显隐（由 request / confirm / cancel 驱动；宿主只读渲染） */
    visible: boolean
    /** 打开时回填的建议文件名（不含扩展名，扩展名由主进程按图片格式补全） */
    suggestedName: string
}

/** 模块单例状态（对话框只读渲染，写操作走下方函数） */
export const imagePasteNameDialogState = reactive<ImagePasteNameDialogState>({
    visible: false,
    suggestedName: ''
})

/** 当前未决请求的结算函数；模块级单例，同一时刻最多一个 */
let pendingResolve: ((name: string | null) => void) | null = null

/** 结算并清空未决请求（无请求时为空操作） */
function settlePendingRequest(name: string | null): void {
    const resolve = pendingResolve
    pendingResolve = null
    resolve?.(name)
}

/**
 * 请求用户为即将插入的图片命名：打开对话框并等待用户确认/取消。
 *
 * @param suggestedName 默认建议文件名（由粘贴链路生成，如 `image-20261213-113500`）
 * @returns 用户确认的文件名（已 trim、非空）；取消/关闭时返回 null
 */
export function requestImagePasteFileName(suggestedName: string): Promise<string | null> {
    // 重入保护：先结算旧请求（按取消处理），避免旧 Promise 悬挂
    settlePendingRequest(null)
    imagePasteNameDialogState.suggestedName = suggestedName
    imagePasteNameDialogState.visible = true
    return new Promise<string | null>((resolve) => {
        pendingResolve = resolve
    })
}

/**
 * 确认命名：以 trim 后的文件名结算请求并隐藏对话框。
 *
 * @param name 用户输入的文件名（空/纯空白按取消处理，作为防御：对话框侧已校验非空）
 */
export function confirmImagePasteName(name: string): void {
    const trimmed = typeof name === 'string' ? name.trim() : ''
    imagePasteNameDialogState.visible = false
    settlePendingRequest(trimmed.length > 0 ? trimmed : null)
}

/** 取消命名（取消按钮 / ESC / 关闭按钮）：以 null 结算请求并隐藏对话框 */
export function cancelImagePasteName(): void {
    imagePasteNameDialogState.visible = false
    settlePendingRequest(null)
}

/**
 * 测试清理：复位显隐与建议名，并按取消结算未决请求（幂等）。
 *
 * 生产代码无需调用：模块单例随渲染进程生命周期存在；未决请求会随下一个粘贴请求被替换结算。
 */
export function resetImagePasteNameDialogForTesting(): void {
    imagePasteNameDialogState.visible = false
    imagePasteNameDialogState.suggestedName = ''
    settlePendingRequest(null)
}

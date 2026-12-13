/**
 * 「移动到…」对话框的模块单例状态（2026-12-13 用户需求）。
 *
 * ## 为什么单独成模块（沿用 image-row-dialog-state 等既有模式）
 * 对话框入口在左侧资源管理器（右键菜单），宿主在 `BaiZeNotes.vue`，两者不在同一
 * 组件上下文；同时资源管理器模块（resource-manager.ts）的菜单项需要直接打开它。
 * 用一个最小的模块级显隐/数据状态即可，不需要引入 Pinia 或跨进程对话框契约：
 * - `openMoveToDialogState({ sourceNode, tree })`：打开并写入源节点 + 文件树快照；
 * - `closeMoveToDialogState()`：取消/ESC/移动成功后关闭；
 * - `resetMoveToDialogStateForTesting()`：测试复位（幂等）。
 *
 * 不放进 `useConfigStore.dialogs`：该状态机的键集合被主进程 `OPEN_VUE_DIALOG` 契约
 * 严格双向锁定，而本对话框完全由渲染层右键菜单打开、主进程从不参与读写，
 * 属于纯渲染层模块单例对话框。
 *
 * 文件树快照只保存**对话框展示所需的只读数据**；真正的移动动作仍全部经
 * `IPC.FILE_MANAGER.MOVE` 交由主进程执行（Path Guard / 目标校验 / 失败提示）。
 */
import { reactive } from 'vue'
import type { MoveFolderTreeNode } from './move-to-folder-tree'

/** 被移动的源节点最小信息（与 FileSysItem 结构兼容） */
export interface MoveToSourceNode {
    path: string
    name: string
    type?: string
}

/** 打开对话框的入参 */
export interface OpenMoveToDialogOptions {
    sourceNode: MoveToSourceNode
    /** 当前工作区文件树快照（仅使用其中文件夹；为空时对话框显示空态） */
    tree?: readonly MoveFolderTreeNode[] | null
}

/** 「移动到…」对话框共享状态（component 只读渲染，写操作走下方函数） */
export interface MoveToDialogState {
    visible: boolean
    sourcePath: string
    sourceName: string
    sourceType: 'file' | 'folder'
    tree: MoveFolderTreeNode[]
}

/** 模块单例状态（宿主只读 visible，对话框只读其余字段） */
export const moveToDialogState = reactive<MoveToDialogState>({
    visible: false,
    sourcePath: '',
    sourceName: '',
    sourceType: 'file',
    tree: []
})

/**
 * 打开「移动到…」对话框。
 *
 * 源节点路径为空时直接忽略（防御无效右键节点）；文件树做一层浅拷贝，
 * 避免后续主进程整树刷新时对话框持有的数组被原地改写（节点对象保持共享只读）。
 */
export function openMoveToDialogState(options: OpenMoveToDialogOptions): void {
    const sourceNode = options?.sourceNode
    if (!sourceNode || typeof sourceNode.path !== 'string' || sourceNode.path.length === 0) {
        return
    }
    moveToDialogState.sourcePath = sourceNode.path
    moveToDialogState.sourceName = sourceNode.name
    moveToDialogState.sourceType = sourceNode.type === 'folder' ? 'folder' : 'file'
    moveToDialogState.tree = Array.isArray(options.tree) ? [...options.tree] : []
    moveToDialogState.visible = true
}

/** 关闭「移动到…」对话框（取消 / ESC / 关闭按钮 / 移动确认后调用） */
export function closeMoveToDialogState(): void {
    moveToDialogState.visible = false
}

/**
 * 测试清理：复位显隐与全部数据（幂等）。
 *
 * 生产代码无需调用：模块单例随渲染进程生命周期存在，显隐由 open/close 驱动。
 */
export function resetMoveToDialogStateForTesting(): void {
    moveToDialogState.visible = false
    moveToDialogState.sourcePath = ''
    moveToDialogState.sourceName = ''
    moveToDialogState.sourceType = 'file'
    moveToDialogState.tree = []
}

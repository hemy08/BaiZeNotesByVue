/**
 * 「移动到…」对话框的文件夹树扁平化纯函数（2026-12-13 用户需求）。
 *
 * 对话框只需要一棵「仅文件夹」的可选目标树，但主进程下发的文件树是
 * 「文件夹 + 文件 + children 嵌套」结构。这里把树的**渲染准备逻辑**全部收敛为纯函数：
 * - 只收集 `type === 'folder'` 的节点（非文件夹节点不渲染，也就不参与可选目标）；
 * - 按展开集合做深度优先扁平化，输出 `{ path, name, depth, ... }` 行（模板无需递归组件）；
 * - 用 `canMoveNodeTo` 标注每行禁用态与原因（源自身/子树、源所在目录同目录）。
 *
 * 组件只消费行数组，因此「只递归文件夹 / 展开过滤 / 禁用判定 / 空态」都可以直接单测。
 * 本模块不读写磁盘、不触碰 DOM；路径比较规则统一复用 ResourceManager 的 `canMoveNodeTo`。
 */
import {
    canMoveNodeTo,
    type MoveNodeLike,
    type MoveRejectReason,
    type MoveValidationResult
} from '../../ResourceManager/resource-manager'

/**
 * 对话框树节点最小结构。
 *
 * 与 ResourceManager 的 UI 类型 `FileSysItem` 结构兼容（FileSysItem 额外字段可忽略），
 * 但对话框不直接依赖文件树 UI 类型，避免「对话框 → ResourceManager 组件」的类型耦合。
 */
export interface MoveFolderTreeNode {
    path: string
    name: string
    type?: string
    children?: MoveFolderTreeNode[]
}

/** 扁平化后的渲染行（仅文件夹） */
export interface MoveFolderRow {
    /** 目标目录绝对路径（确认时原样经 IPC 发送给主进程） */
    path: string
    /** 展示名（目录最后一段名称） */
    name: string
    /** 缩进层级（根层为 0，每层 +1） */
    depth: number
    /** 是否还有子文件夹（决定是否渲染展开/收起按钮） */
    hasFolderChildren: boolean
    /** 当前是否展开 */
    expanded: boolean
    /** 是否不可选（源自身/子树、与源同目录等） */
    disabled: boolean
    /** 不可选原因（用于 tooltip / aria） */
    disabledReason?: MoveRejectReason
}

/** 是否文件夹节点（文件与未知类型一律不进入对话框目录树） */
function isFolderNode(node: MoveFolderTreeNode): boolean {
    return node.type === 'folder'
}

/** 取节点的子文件夹（过滤掉文件；children 缺失时视为无子目录） */
function getFolderChildren(node: MoveFolderTreeNode): MoveFolderTreeNode[] {
    return (node.children ?? []).filter(isFolderNode)
}

/**
 * 收集树中全部文件夹路径（深度优先，按展示顺序）。
 *
 * 打开对话框时用返回值作为默认展开集合：目录树默认全展开，用户可逐级收起；
 * 祖先未展开时子行不渲染，因此「展开过滤」行为可直接用本函数 + `buildMoveFolderRows` 断言。
 */
export function collectMoveFolderPaths(
    tree: readonly MoveFolderTreeNode[] | null | undefined
): string[] {
    const paths: string[] = []
    const walk = (nodes: readonly MoveFolderTreeNode[] | null | undefined): void => {
        for (const node of nodes ?? []) {
            if (!isFolderNode(node)) {
                continue
            }
            paths.push(node.path)
            walk(node.children)
        }
    }
    walk(tree)
    return paths
}

/**
 * 按展开集合把文件夹树扁平化为渲染行（深度优先）。
 *
 * - 仅文件夹：文件节点整支跳过（主进程树里文件没有子节点，跳过不影响结构）；
 * - 展开集合包含某目录路径时渲染其子行，否则该目录的子行不渲染；
 * - 每行用 `canMove`（默认 `canMoveNodeTo`）标注禁用态：非法目标仍然渲染（禁用 + 原因），
 *   因为用户需要看到完整目录结构才能理解「为什么某些目录不可选」。
 *
 * @param tree 主进程文件树（或模块单例快照）
 * @param source 被移动的源节点（路径 + 类型）
 * @param expandedPaths 已展开目录路径集合
 * @param canMove 移动校验函数（默认生产实现，单测可注入）
 */
export function buildMoveFolderRows(
    tree: readonly MoveFolderTreeNode[] | null | undefined,
    source: MoveNodeLike | null | undefined,
    expandedPaths: ReadonlySet<string>,
    canMove: (
        sourceNode: MoveNodeLike | null | undefined,
        targetNode: MoveNodeLike | null | undefined
    ) => MoveValidationResult = canMoveNodeTo
): MoveFolderRow[] {
    const rows: MoveFolderRow[] = []
    const walk = (nodes: readonly MoveFolderTreeNode[] | null | undefined, depth: number): void => {
        for (const node of nodes ?? []) {
            if (!isFolderNode(node)) {
                continue
            }
            const children = getFolderChildren(node)
            const expanded = expandedPaths.has(node.path)
            const validation = canMove(source, node)
            rows.push({
                path: node.path,
                name: node.name,
                depth,
                hasFolderChildren: children.length > 0,
                expanded,
                disabled: !validation.allowed,
                disabledReason: validation.allowed ? undefined : validation.reason
            })
            if (expanded && children.length > 0) {
                walk(children, depth + 1)
            }
        }
    }
    walk(tree, 0)
    return rows
}

/**
 * 是否存在可选（未禁用）的目标目录。
 *
 * 为 false 时对话框显示「没有可选的文件夹」空态提示且确认按钮保持禁用：
 * 典型场景是工作区只有源文件夹自身（全部目标都被子树/同目录规则禁用）。
 */
export function hasSelectableMoveTarget(rows: ReadonlyArray<MoveFolderRow>): boolean {
    return rows.some((row) => !row.disabled)
}

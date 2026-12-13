import { markRaw, reactive } from 'vue'
import ContextMenu from '@imengyu/vue3-context-menu'
import { IPC } from '../../../../shared/ipc-channels'
import type { FileItem, MarkdownTOC } from '../../../../shared/types'
import { t } from '../../common/i18n'
import { getConfigStore } from '../../common/useConfigStore'
import { logger } from '../../common/logger'
import { FNV_OFFSET_BASIS, fnv1a32Mix } from '../../../../shared/utils/hash'
import { requestOpenFile } from '../Markdown/wiki/request-open-file'
import { openMoveToDialogState } from '../dialogs/medium/move-to-dialog-state'
import {
    MARKDOWN_EXTENSIONS,
    TREE_IMAGE_EXTENSIONS
} from '../../../../shared/constants/files/file-extensions'

/**
 * 渲染层文件树节点（UI 类型）。
 *
 * 第 2 批契约重构（文件树传输契约）：从 shared 传输类型 `FileItem`（主进程
 * directory-tree 实际下发的节点形状，IPC.FILE_MANAGER.FILE_SYSTEM_DATA 的 JSON）
 * **显式派生**，只额外增加渲染层自己的 UI 扩展字段：
 * - `isExpanded`：目录展开态（主进程不下发；整树刷新时由 MergeExpandedState 按路径恢复）；
 * - `isIndented`：缩进标记（历史字段，FileTreeNode 目前用 isIndented prop 传递，保留兼容）。
 *
 * 映射关系：wire `FileItem` → UI `FileSysItem`（字段同名同义：id/name/path/type/
 * fileExtension/isDirectory/children）；其中 id 用于 v-for key 与 ref（主进程按路径
 * 派生稳定 id），path 用于展开态恢复与节点定位。
 *
 * `children` / `isDirectory` 在本 UI 类型中保持可选：渲染层只消费 JSON 解析结果，
 * 且单测可构造「只有叶子必要字段」的节点；传输契约本身（FileItem）两者均为必填。
 */
export interface FileSysItem extends Omit<FileItem, 'children' | 'isDirectory'> {
    isDirectory?: boolean
    children?: FileSysItem[]
    isExpanded?: boolean
    isIndented?: boolean
}

/* ==================== PF-8：TOC 指纹去重 + 文件树展开态合并 ==================== */

/**
 * PF-8：计算目录（TOC）内容指纹。
 *
 * 背景：markdown 预览每轮渲染都会（经 MONACO_CHAPTERS）广播一次完整大纲数组，
 * ResourceManager 侧无条件 `tocArray.value = toc` → 隐藏的 TOC 面板也会做整表 v-for diff
 * （1708 标题样本每轮全量替换）。这里用「标题数 + 每项 id/level/text」的 FNV 指纹判断内容是否变化，
 * 相同则跳过整表替换；指纹相同的判定只与真正影响渲染的字段有关（lineNumber 参与 id 派生，
 * 标题平移/改名都会改变 id → 指纹变化，不会漏更新）。
 *
 * 迁移（渲染层公共接口归位）：FNV-1a 核心改为复用 `src/shared/utils/hash.ts` 的
 * `FNV_OFFSET_BASIS` / `fnv1a32Mix`（与原本地常量、逐字符 mix 实现逐字一致；
 * 最终 `>>> 0` 无符号化保持不变）。
 */
export function ComputeTocSignature(toc: ReadonlyArray<MarkdownTOC> | null | undefined): number {
    if (!Array.isArray(toc)) {
        return FNV_OFFSET_BASIS
    }
    let hash = FNV_OFFSET_BASIS
    const mixString = (value: string): void => {
        hash = fnv1a32Mix(hash, value)
    }
    mixString(String(toc.length))
    for (const item of toc) {
        mixString('\u0000')
        mixString(item.id ?? '')
        mixString('\u0001')
        mixString(item.level ?? '')
        mixString('\u0002')
        mixString(item.text ?? '')
    }
    return hash >>> 0
}

/**
 * PF-4/PF-8：文件树整树刷新时按路径合并「展开态」。
 *
 * 主进程每次刷新都会下发全新的树对象（节点 isExpanded 均为 undefined），
 * 直接替换会让所有已展开目录折叠。这里把上一棵树中 isExpanded 为 true 的目录路径
 * 迁移到新树对应节点，目录刷新后用户展开状态保持不变（路径稳定，DOM key 复用）。
 *
 * @param previousTree 刷新前的树（渲染层当前展示）
 * @param nextTree 刷新后的新树（就地写入 isExpanded）
 * @returns 被恢复展开态的目录数量（诊断/测试用）
 */
export function MergeExpandedState(
    previousTree: FileSysItem[] | null,
    nextTree: FileSysItem[]
): number {
    if (!Array.isArray(previousTree) || !Array.isArray(nextTree) || previousTree.length === 0) {
        return 0
    }
    const expandedPaths = new Set<string>()
    const collectStack: FileSysItem[] = [...previousTree]
    while (collectStack.length > 0) {
        const node = collectStack.pop() as FileSysItem
        if (node.isExpanded && node.type === 'folder') {
            expandedPaths.add(node.path)
        }
        for (const child of node.children ?? []) {
            collectStack.push(child)
        }
    }
    if (expandedPaths.size === 0) {
        return 0
    }
    let restored = 0
    const applyStack: FileSysItem[] = [...nextTree]
    while (applyStack.length > 0) {
        const node = applyStack.pop() as FileSysItem
        if (node.type === 'folder' && node.isExpanded !== true && expandedPaths.has(node.path)) {
            node.isExpanded = true
            restored += 1
        }
        for (const child of node.children ?? []) {
            applyStack.push(child)
        }
    }
    return restored
}

/* ==================== 文件移动：校验纯函数 / 拖拽状态 / 文件树快照 ==================== */

/**
 * 渲染层「文件移动」能力（2026-12-13 用户需求）。
 *
 * 两种入口共用同一套可达性校验与同一条 send 通道：
 * - 右键菜单「移动到…」→ MoveToDialog 目录选择 → `IPC.FILE_MANAGER.MOVE(sourcePath, targetDir)`；
 * - 资源树节点拖拽 → 拖到文件夹节点 → 同上。
 *
 * 本段只做**渲染层可达性校验**（同节点 / 同目录 / 自身子树 / 目标非文件夹），用于
 * 对话框禁用态与拖拽高亮。真正的 Path Guard、目标存在性、跨盘/覆盖等错误处理全部由
 * 主进程 IPC handler 完成——渲染层不读写磁盘，也不放宽任何安全边界。
 */

/** 移动目标被拒绝的原因（对应四种无意义 / 非法移动） */
export type MoveRejectReason = 'same-node' | 'target-not-folder' | 'same-directory' | 'into-itself'

/** 移动校验结果：allowed=false 时 reason 给出拒绝原因（拖拽入口静默忽略） */
export interface MoveValidationResult {
    allowed: boolean
    reason?: MoveRejectReason
}

/** 参与移动校验的最小节点信息（FileSysItem 结构兼容） */
export interface MoveNodeLike {
    path: string
    type?: string
}

/**
 * 归一化文件树路径（**仅用于比较**，不作为 IPC 载荷发送）：
 * - 反斜杠统一为正斜杠（Windows 路径两种分隔符都会出现）；
 * - 折叠重复分隔符（保留 UNC 前导 `//`），去掉末尾多余分隔符；
 * - 盘符根归一为 `C:/` 形态（`C:` 与 `C:/` 视为同一根）；
 * - 不改变大小写（大小写差异在 movePathKey 内按 Windows 口径忽略）。
 */
function normalizeMovePath(value: string): string {
    if (typeof value !== 'string') {
        return ''
    }
    let normalized = value.trim().replace(/\\/g, '/')
    if (normalized.startsWith('//')) {
        normalized = '//' + normalized.slice(2).replace(/\/{2,}/g, '/')
    } else {
        normalized = normalized.replace(/\/{2,}/g, '/')
    }
    if (normalized.length > 1) {
        normalized = normalized.replace(/\/+$/, '')
    }
    if (/^[A-Za-z]:$/.test(normalized)) {
        normalized = `${normalized}/`
    }
    return normalized
}

/**
 * 比较用路径键：Windows 路径大小写不敏感，统一转小写避免同一目录因大小写差异
 * 被当成两个目录（例如 `C:\Docs` 与 `c:/docs`）。
 */
function movePathKey(value: string): string {
    return normalizeMovePath(value).toLowerCase()
}

/**
 * 取父目录路径（兼容 `/` 与 `\` 两种分隔符；返回正斜杠归一形态）。
 *
 * 例：`C:\docs\a.md` → `C:/docs`；`C:/docs` → `C:/`；`/notes` → `/`。
 * 无分隔符（相对文件名）返回空字符串；盘符根自身返回自身。
 */
export function getParentDirectoryPath(targetPath: string): string {
    const normalized = normalizeMovePath(targetPath)
    if (normalized.length === 0) {
        return ''
    }
    const lastSlash = normalized.lastIndexOf('/')
    if (lastSlash < 0) {
        return ''
    }
    if (lastSlash === 0) {
        return '/'
    }
    const parent = normalized.slice(0, lastSlash)
    return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent
}

/**
 * 判断 `candidatePath` 是否等于 `ancestorPath` 或位于其后代目录中（路径前缀按目录边界比较，
 * 避免 `C:/docs2` 被误判为 `C:/docs` 的后代）。
 */
export function isSameOrDescendantPath(candidatePath: string, ancestorPath: string): boolean {
    const candidate = movePathKey(candidatePath)
    const ancestor = movePathKey(ancestorPath)
    if (candidate.length === 0 || ancestor.length === 0) {
        return false
    }
    if (candidate === ancestor) {
        return true
    }
    const ancestorPrefix = ancestor.endsWith('/') ? ancestor : `${ancestor}/`
    return candidate.startsWith(ancestorPrefix)
}

/**
 * 判断「把 source 移动到 target 目录」是否为渲染层允许的操作。
 *
 * 规则（按判定顺序）：
 * 1. 源/目标路径缺失，或源与目标为同一节点 → `same-node`；
 * 2. 目标不是文件夹 → `target-not-folder`（文件不能作为放置目标）；
 * 3. 目标目录恰好是源当前所在目录（移动后落点不变，属无意义移动）→ `same-directory`；
 *    注意判定对象是「选中/拖到的目标目录」与「源当前的父目录」：
 *    源可以移动到其子目录（如 `docs/a.md` → `docs/sub`）或兄弟目录，这些都改变落点，必须允许；
 *    只有目标目录 == 源当前父目录才是无意义移动；
 * 4. 源是文件夹且目标等于源或位于源子树内（会造成目录环）→ `into-itself`。
 *
 * @param source 被移动节点
 * @param target 目标目录节点
 */
export function canMoveNodeTo(
    source: MoveNodeLike | null | undefined,
    target: MoveNodeLike | null | undefined
): MoveValidationResult {
    if (!source || !target) {
        return { allowed: false, reason: 'same-node' }
    }
    const sourceKey = movePathKey(source.path)
    const targetKey = movePathKey(target.path)
    if (sourceKey.length === 0 || targetKey.length === 0) {
        return { allowed: false, reason: 'same-node' }
    }
    if (sourceKey === targetKey) {
        return { allowed: false, reason: 'same-node' }
    }
    if (target.type !== 'folder') {
        return { allowed: false, reason: 'target-not-folder' }
    }
    const sourceParentKey = movePathKey(getParentDirectoryPath(source.path))
    // 目标目录 == 源当前所在目录：移动后落点不变，属于「同目录」无意义移动
    if (sourceParentKey.length > 0 && targetKey === sourceParentKey) {
        return { allowed: false, reason: 'same-directory' }
    }
    if (source.type === 'folder' && isSameOrDescendantPath(target.path, source.path)) {
        return { allowed: false, reason: 'into-itself' }
    }
    return { allowed: true }
}

/**
 * 最新一次 `IPC.FILE_MANAGER.FILE_SYSTEM_DATA` 解析后的文件树快照。
 *
 * 「移动到…」对话框需要当前工作区目录树，而对话框由右键菜单（resource-manager 模块）
 * 打开、宿主在 BaiZeNotes.vue，跨组件拿不到 ResourceManager.vue 的局部 ref，
 * 因此由 ResourceManager.vue 在整树刷新后写入本模块快照。快照只读消费，不额外拷贝整树。
 */
let latestFileTree: FileSysItem[] = []

/** 写入最新文件树快照（ResourceManager.vue 在解析 FILE_SYSTEM_DATA 后调用） */
export function setLatestFileTree(
    tree: FileSysItem[] | ReadonlyArray<FileSysItem> | null | undefined
): void {
    latestFileTree = Array.isArray(tree) ? (tree as FileSysItem[]) : []
}

/** 读取最新文件树快照（无数据时返回空数组，对话框显示空态提示） */
export function getLatestFileTree(): FileSysItem[] {
    return latestFileTree
}

/**
 * 拖拽中的节点信息（模块级内存状态）。
 *
 * Chromium 在 dragover/dragenter 阶段不允许读取 `dataTransfer.getData()`（返回空字符串），
 * 因此被拖节点一律记录在内存中；dataTransfer 只写 `text/plain` 供浏览器/外部语义使用。
 */
export interface FileTreeDragNode {
    path: string
    name: string
    type: 'file' | 'folder'
}

/** 模块级拖拽状态（响应式：拖拽源视觉与放下高亮都要随拖拽开始/结束刷新） */
export const fileTreeDragState = reactive<{
    dragging: boolean
    node: FileTreeDragNode | null
}>({
    dragging: false,
    node: null
})

/** 记录拖拽开始（FileTreeNode.vue 的 dragstart 调用；非法节点静默忽略） */
export function beginNodeDrag(node: FileSysItem): void {
    if (!node || typeof node.path !== 'string' || node.path.length === 0) {
        return
    }
    fileTreeDragState.node = { path: node.path, name: node.name, type: node.type }
    fileTreeDragState.dragging = true
}

/** 清理拖拽状态（dragend / drop / 取消拖拽时调用，幂等） */
export function endNodeDrag(): void {
    fileTreeDragState.dragging = false
    fileTreeDragState.node = null
}

/** 读取当前被拖拽节点；拖拽已结束时返回 null（外部文件拖入时同样为 null） */
export function getDraggedNode(): FileTreeDragNode | null {
    return fileTreeDragState.dragging ? fileTreeDragState.node : null
}

/**
 * 仅供单元测试复位模块级文件移动状态（拖拽状态 + 文件树快照）。
 *
 * 生产代码无需调用：模块单例随渲染进程生命周期存在，拖拽状态由 dragstart/dragend 驱动。
 */
export function resetFileMoveStateForTesting(): void {
    endNodeDrag()
    latestFileTree = []
}

type MappingTable = {
    [key: string]: {
        className: string
        style: string
        viewBox: string
        path: string
    } // 键是字符串，值是数字
}

/**
 * 文件图标映射使用的扩展名（键名真源：`shared/constants/files/file-extensions`）。
 *
 * 迁移（渲染层公共接口归位）：图标映射结构（className/style/viewBox/path）仍保留在本文件，
 * 仅扩展名键名改为引用共享清单——`.md` 取 `MARKDOWN_EXTENSIONS` 首项，
 * `.png` / `.jpg` 取 `TREE_IMAGE_EXTENSIONS` 前两项（与迁移前字面量一致）。
 */
const ICON_EXTENSION_MARKDOWN = MARKDOWN_EXTENSIONS[0]
const ICON_EXTENSION_PNG = TREE_IMAGE_EXTENSIONS[0]
const ICON_EXTENSION_JPG = TREE_IMAGE_EXTENSIONS[1]

export const FileMgrSvgs: MappingTable = markRaw({
    [ICON_EXTENSION_MARKDOWN]: {
        className: 'file-icon',
        style: 'fill: #ff9100;',
        viewBox: '0 0 16 10',
        path: 'M14.85 3c.63 0 1.15.52 1.14 1.15v7.7c0 .63-.51 1.15-1.15 1.15H1.15C.52 13 0 12.48 0 11.84V4.15C0 3.52.52 3 1.15 3ZM9 11V5H7L5.5 7 4 5H2v6h2V8l1.5 1.92L7 8v3Zm2.99.5L14.5 8H13V5h-2v3H9.5Z'
    },
    [ICON_EXTENSION_PNG]: {
        className: 'file-icon',
        style: 'fill: #ff00ff;',
        viewBox: '0 0 24 24',
        path: 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2M9 11.5c0 .8-.7 1.5-1.5 1.5h-1v2H5V9h2.5c.8 0 1.5.7 1.5 1.5v1m5 3.5h-1.5l-1-2.5V15H10V9h1.5l1 2.5V9H14v6m5-4.5h-2.5v3h1V12H19v1.7c0 .7-.5 1.3-1.3 1.3h-1.3c-.8 0-1.3-.7-1.3-1.3v-3.3c-.1-.7.4-1.4 1.2-1.4h1.3c.8 0 1.3.7 1.3 1.3v.2h.1m-12.5 0h1v1h-1v-1Z'
    },
    [ICON_EXTENSION_JPG]: {
        className: 'file-icon',
        style: 'fill: #a846b9;',
        viewBox: '0 0 24 24',
        path: 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2M9 13.5c0 1.1-.9 1.5-2 1.5s-2-.4-2-1.5V12h1.5v1.5h1V9H9v4.5m5-2c0 .8-.7 1.5-1.5 1.5h-1v2H10V9h2.5c.8 0 1.5.7 1.5 1.5v1m5-1h-2.5v3h1V12H19v1.7c0 .7-.5 1.3-1.3 1.3h-1.3c-.8 0-1.3-.7-1.3-1.3v-3.3c-.1-.7.4-1.4 1.2-1.4h1.3c.8 0 1.3.7 1.3 1.3v.2m-7.4 0h1v1h-1v-1Z'
    },
    default: {
        className: 'file-icon',
        style: 'fill: #9e9e9e;',
        viewBox: '0 0 24 24',
        path: 'M13 9V3.5L18.5 9M6 2c-1.11 0-2 .89-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6H6Z'
    },
    'folder-open': {
        className: 'folder-icon',
        style: 'fill: #f0dc4e;',
        viewBox: '0 0 24 24',
        path: 'M19 20H4a2 2 0 0 1-2-2V6c0-1.11.89-2 2-2h6l2 2h7a2 2 0 0 1 2 2H4v10l2.14-8h17.07l-2.28 8.5c-.23.87-1.01 1.5-1.93 1.5Z'
    },
    'folder-close': {
        className: 'folder-icon',
        style: 'fill: #dcb67a;',
        viewBox: '0 0 24 24',
        path: 'M10 4H4c-1.11 0-2 .89-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2Z'
    },
    'folder-collapse-open': {
        className: 'folder-collapse',
        style: 'fill: #3f6ec6;',
        viewBox: '0 0 24 24',
        path: 'm7 10 5 5 5-5H7Z'
    },
    'folder-collapse-close': {
        className: 'folder-collapse',
        style: 'fill: #0184bb;',
        viewBox: '0 0 24 24',
        path: 'm10 17 5-5-5-5v10Z'
    }
})

export function getFileMgrSvg(isExpanded: boolean, extension: string) {
    if (extension == 'folder') {
        return isExpanded ? FileMgrSvgs['folder-open'] : FileMgrSvgs['folder-close']
    } else if (extension == 'collapse') {
        return isExpanded
            ? FileMgrSvgs['folder-collapse-open']
            : FileMgrSvgs['folder-collapse-close']
    } else {
        return FileMgrSvgs[extension.toLowerCase()] || FileMgrSvgs['default']
    }
}

export function handleContextMenu(e: MouseEvent, node: FileSysItem) {
    // FE-12：右键时补注册活动文件跟踪（模块加载期窗口不可用的兜底）
    ensureActiveFileTracker()
    ContextMenu.showContextMenu({
        x: e.x,
        y: e.y,
        zIndex: 3,
        items: [
            {
                label: t('workspace.resourceContext.new'),
                children: [
                    {
                        label: t('common.file'),
                        onClick: () => {
                            onHandleCreateFolder(node, false, '')
                        }
                    },
                    {
                        label: t('common.folder'),
                        divided: true,
                        onClick: () => {
                            onHandleCreateFolder(node, true, '')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.markdownFile'),
                        onClick: () => {
                            onHandleCreateFolder(node, false, '.md')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.importWord'),
                        onClick: () => {
                            onHandleImport('word')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.importHtml'),
                        onClick: () => {
                            onHandleImport('html')
                        }
                    }
                ],
                divided: true
            },
            {
                label: t('common.copy'),
                children: [
                    {
                        label: t('workspace.resourceContext.copyFile'),
                        divided: true,
                        onClick: () => {
                            onHandleCopy(node, 'file')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.copyName'),
                        onClick: () => {
                            onHandleCopy(node, 'fullname')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.copyRealPath'),
                        onClick: () => {
                            onHandleCopy(node, 'realpath')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.copyRelativePath'),
                        onClick: () => {
                            onHandleCopy(node, 'relativepath')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.copyImageLink'),
                        disabled: node.type !== 'file',
                        onClick: () => {
                            onHandleCopy(node, 'imagelink')
                        }
                    },
                    {
                        label: t('workspace.resourceContext.copyFileLink'),
                        disabled: node.type !== 'file',
                        onClick: () => {
                            onHandleCopy(node, 'filelink')
                        }
                    }
                ]
            },
            {
                label: t('common.cut'),
                onClick: () => {
                    onHandleCut(node)
                }
            },
            {
                label: t('common.paste'),
                onClick: () => {
                    onHandlePaste(node)
                }
            },
            {
                // 2026-12-13（用户需求）：文件/文件夹移动——打开目录选择对话框，
                // 确认后经既有 IPC.FILE_MANAGER.MOVE 通道交给主进程执行真实移动。
                label: t('workspace.resourceContext.moveTo'),
                onClick: () => {
                    openMoveToDialogForNode(node)
                }
            },
            {
                label: t('common.delete'),
                onClick: () => {
                    onHandleDelete(node)
                },
                divided: true
            },
            {
                // FUN-24：原"查找（在文件中查找/在文件夹中查找）"为空实现；
                // 改为"在文件夹中显示"，接主进程 shell.showItemInFolder
                label: t('workspace.resourceContext.revealInFolder'),
                onClick: () => {
                    onHandleFind(node)
                }
            },
            {
                label: t('workspace.resourceContext.exportToFile'),
                disabled: node.type !== 'file',
                children: [
                    {
                        label: t('menu.file.export.word'),
                        onClick: () => {
                            void onHandleExport(node, 'word')
                        }
                    },
                    {
                        label: t('menu.file.export.json'),
                        onClick: () => {
                            void onHandleExport(node, 'json')
                        }
                    },
                    {
                        label: t('menu.file.export.xml'),
                        onClick: () => {
                            void onHandleExport(node, 'xml')
                        }
                    },
                    {
                        label: t('menu.file.export.yaml'),
                        onClick: () => {
                            void onHandleExport(node, 'yaml')
                        }
                    },
                    {
                        label: t('menu.file.export.html'),
                        onClick: () => {
                            void onHandleExport(node, 'html')
                        }
                    },
                    {
                        label: t('menu.file.export.pdf'),
                        onClick: () => {
                            void onHandleExport(node, 'pdf')
                        }
                    }
                ]
            },
            {
                label: t('common.rename'),
                onClick: () => {
                    onHandleRename(node)
                }
            },
            {
                label: t('workspace.resourceContext.openInExplorer'),
                onClick: () => {
                    onHandleOpenExplorer(node)
                }
            },
            {
                label: t('workspace.resourceContext.reloadFromDisk'),
                onClick: () => {
                    onHandleReloadFromDisk()
                }
            }
        ]
    })
}

function onHandleCreateFolder(node: FileSysItem, isFolder: boolean, fileExtension: string) {
    let directoryPath: string
    if (node.type === 'folder') {
        directoryPath = node.path
    } else {
        const lastIndex1 = node.path.lastIndexOf('\\')
        const lastIndex2 = node.path.lastIndexOf('/')
        const lastIndex = Math.max(lastIndex1, lastIndex2)
        directoryPath = node.path.substring(0, lastIndex)
    }

    window.electron.ipcRenderer.send(
        IPC.FILE_MANAGER.CREATE_FILE,
        directoryPath,
        isFolder,
        fileExtension
    )
}

function onHandleImport(value: string) {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.IMPORT_FROM, value)
}

// ==================== FE-12：右键导出以右键节点为数据源 ====================
// 原实现直接 send MENU.ACTION，主进程 ExportToFile 固定取 appState.currentActiveFile.content
// → 右键 A 文件导出的是当前打开的 B 文件内容（数据错导）。
// MENU.ACTION 通道只透传动作 id（handlers.ts 注册点不在本轮写作用域），因此改为：
// 先经既有 IPC.FILE.OPEN_SELECT_FILE 打开右键节点文件，等主进程回发 IPC.FILE.USER_SELECT_FILE
// 确认活动文件已切换后再触发导出；若打不开则取消导出（绝不继续导出错误的当前文件）。
const EXPORT_OPEN_TIMEOUT_MS = 5000

/** 已跟踪的当前活动文件路径（正斜杠归一化，跨平台比较） */
let trackedActiveFilePath = ''
let activeFileTrackerRegistered = false

function normalizeFsPath(targetPath: string): string {
    return targetPath.replace(/\\/g, '/')
}

/** 跟踪主进程下发的活动文件切换事件（幂等；窗口/IPC 不可用时静默降级） */
function ensureActiveFileTracker(): void {
    if (activeFileTrackerRegistered) {
        return
    }
    try {
        if (typeof window === 'undefined' || !window.electron?.ipcRenderer) {
            return
        }
        const ipc = window.electron.ipcRenderer
        if (typeof ipc.on !== 'function') {
            return
        }
        ipc.on(IPC.FILE.USER_SELECT_FILE, (_event: unknown, filePath: string) => {
            if (typeof filePath === 'string' && filePath.length > 0) {
                trackedActiveFilePath = normalizeFsPath(filePath)
            }
        })
        activeFileTrackerRegistered = true
    } catch (error) {
        logger.warn('[FE-12] 无法跟踪活动文件切换，右键导出将先重新打开节点文件：', error)
    }
}

/**
 * 仅供单元测试重置 FE-12 的活动文件跟踪状态（生产代码不要调用）。
 */
export function resetExportTrackingForTesting(): void {
    trackedActiveFilePath = ''
    activeFileTrackerRegistered = false
}

try {
    ensureActiveFileTracker()
} catch {
    // 模块加载期 window 尚不可用（单测/极端启动时序）时忽略，首次右键时再注册
}

/** 打开节点文件并等待主进程确认活动文件已切换 */
function openNodeAndWaitActive(node: FileSysItem): Promise<boolean> {
    return new Promise((resolve) => {
        const ipc = window.electron?.ipcRenderer
        if (!ipc || typeof ipc.on !== 'function' || typeof ipc.removeListener !== 'function') {
            resolve(false)
            return
        }
        const targetPath = normalizeFsPath(node.path)
        let settled = false
        const finish = (result: boolean): void => {
            if (settled) {
                return
            }
            settled = true
            clearTimeout(timer)
            try {
                ipc.removeListener(IPC.FILE.USER_SELECT_FILE, listener)
            } catch {
                // 窗口销毁时 IPC 不可用，忽略
            }
            resolve(result)
        }
        const listener = (_event: unknown, filePath: string): void => {
            if (typeof filePath === 'string' && normalizeFsPath(filePath) === targetPath) {
                trackedActiveFilePath = targetPath
                finish(true)
            }
        }
        const timer = setTimeout(() => finish(false), EXPORT_OPEN_TIMEOUT_MS)
        ipc.on(IPC.FILE.USER_SELECT_FILE, listener)
        // 走未命名草稿保护：有草稿时先确认保存/不保存，再打开节点
        void requestOpenFile({
            name: node.name,
            path: node.path,
            type: 'file',
            content: ''
        })
            .then((requested) => {
                if (!requested) {
                    finish(false)
                }
            })
            .catch(() => finish(false))
    })
}

async function onHandleExport(node: FileSysItem, value: string) {
    const action = 'baize:menu:file:export:' + value
    const ipc = window.electron?.ipcRenderer
    if (!ipc) {
        return
    }
    ensureActiveFileTracker()

    const targetPath = normalizeFsPath(node.path)
    if (trackedActiveFilePath !== targetPath) {
        // 右键节点不是当前活动文件：先打开它（主进程会先保存当前文件），确认切换后再导出
        const switched = await openNodeAndWaitActive(node)
        if (!switched) {
            // 打开失败（路径失效/无权限等）：取消导出，避免继续导出错误的当前文件
            getConfigStore().showError(
                t('workspace.resourceContext.exportSourceFailedTitle'),
                t('workspace.resourceContext.exportSourceFailedMessage', { name: node.name })
            )
            return
        }
    }
    ipc.send(IPC.MENU.ACTION, action)
}

async function onHandleCopy(node: FileSysItem, value: string) {
    if (value === 'fullname') {
        await navigator.clipboard.writeText(node.name)
    } else if (value === 'realpath') {
        await navigator.clipboard.writeText(node.path)
    } else if (value === 'relativepath') {
        window.electron.ipcRenderer.send(IPC.FILE_MANAGER.COPY_RELATIVE_PATH, node.path)
    } else if (value === 'imagelink') {
        window.electron.ipcRenderer.send(IPC.FILE_MANAGER.COPY_IMAGELINK, node.path)
    } else if (value === 'filelink') {
        window.electron.ipcRenderer.send(IPC.FILE_MANAGER.COPY_FILELINK, node.path)
    } else {
        window.electron.ipcRenderer.send(
            IPC.FILE_MANAGER.COPY_FILE,
            node.path,
            node.type === 'file'
        )
    }
}

function onHandleCut(node: FileSysItem) {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.CUT, node.path, node.type === 'file')
}

function onHandlePaste(node: FileSysItem) {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.PASTE, node.path, node.type === 'file')
}

/**
 * 打开「移动到…」对话框（右键菜单入口）。
 *
 * 数据源是模块级最新文件树快照：整树刷新由主进程推送，ResourceManager.vue 解析后写入；
 * 快照尚未到达（首帧/异常）时对话框显示空态提示，不会退化为全屏路径选择，也不读磁盘。
 */
function openMoveToDialogForNode(node: FileSysItem): void {
    openMoveToDialogState({ sourceNode: node, tree: getLatestFileTree() })
}

function onHandleDelete(node: FileSysItem) {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.DELETE, node.path, node.type === 'file')
}

function onHandleFind(node: FileSysItem) {
    // FUN-24：发送节点路径，主进程 dialogs.ts 经 shell.showItemInFolder 在文件夹中显示
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.FIND_IN, node.path)
}

function onHandleRename(node: FileSysItem) {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.RENAME, node.path, node.type === 'file')
}

function onHandleOpenExplorer(node: FileSysItem) {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.OPEN_IN_EXPLORER, node.path)
}

function onHandleReloadFromDisk() {
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.RELOAD_FROM_DISK, '')
}

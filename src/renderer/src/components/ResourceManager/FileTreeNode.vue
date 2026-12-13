<template>
    <div id="file-tree-node" class="file-tree-node" :class="{ indented: isIndented }">
        <div
            id="node-content"
            class="node-content"
            :class="{ 'drop-target': isDropTarget, 'drag-source': isDragSource }"
            draggable="true"
            @click="handleClick(node)"
            @contextmenu.prevent="onContextMenu($event, node)"
            @dragstart="onDragStart"
            @dragend="onDragEnd"
            @dragover="onDragOver"
            @dragleave="onDragLeave"
            @drop="onDrop"
        >
            <!-- 如果是文件夹，显示文件夹图标和名称，并提供一个展开/收起按钮 -->
            <span v-if="node.type === 'folder'">
                <button style="border: none; background-color: transparent" @click="toggleFolder">
                    <svg
                        v-if="collapseSvg"
                        :class="['folder-collapse', collapseSvg.className]"
                        :style="collapseSvg.style"
                        :viewBox="collapseSvg.viewBox"
                    >
                        <path :d="collapseSvg.path" />
                    </svg>
                </button>
                <svg
                    v-if="folderSvg"
                    :class="['folder-icon', folderSvg.className]"
                    :style="folderSvg.style"
                    :viewBox="folderSvg.viewBox"
                >
                    <path :d="folderSvg.path" />
                </svg>
            </span>
            <!-- 如果是文件，只显示文件图标和名称 -->
            <span v-else>
                <svg
                    v-if="fileExtension && fileSvg"
                    :class="['file-icon', fileSvg.className]"
                    :style="fileSvg.style"
                    :viewBox="fileSvg.viewBox"
                >
                    <path :d="fileSvg.path" />
                </svg>
            </span>
            <span id="file-manager-node" class="file-manager-node" :title="node.name">{{
                node.name
            }}</span>
        </div>
        <!-- 如果当前是文件夹并且已经展开，递归显示子节点 -->
        <div v-if="node.type === 'folder' && isExpanded" id="file-subtree" class="file-subtree">
            <FileTreeNode
                v-for="child in node.children"
                :key="child.path"
                v-model:is-expanded="child.isExpanded"
                v-model:file-extension="child.fileExtension"
                v-memo="[treeRevision, child.path, child.fileExtension, child.isExpanded]"
                :node="child"
                :is-indented="true"
                :tree-revision="treeRevision"
                @contextmenu:node="onContextMenu($event, node)"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, PropType, ref, watch } from 'vue'
import {
    FileSysItem,
    beginNodeDrag,
    canMoveNodeTo,
    endNodeDrag,
    fileTreeDragState,
    getDraggedNode,
    getFileMgrSvg,
    handleContextMenu
} from './resource-manager'
import EventBus from '../../common/event-bus/event-bus'
import { EVENT_BUS } from '../../common/event-bus/event-bus-events'
import { requestOpenFile } from '../Markdown/wiki/request-open-file'
import { IPC } from '../../../../shared/ipc-channels'
import {
    MARKDOWN_EXTENSIONS,
    TREE_SUPPORTED_EXTENSIONS
} from '../../../../shared/constants/files/file-extensions'
// 第 2 批契约重构（文件树传输契约）：构造的打开请求载荷统一引用 shared FileProperties
// （原依赖 src/main/global-types.d.ts 的全局兼容别名，现改为显式 import type）
import type { FileProperties } from '../../../../shared/types'

/**
 * 文件点击路由使用的扩展名（迁移：清单真源改为 `shared/constants/files/file-extensions`）。
 *
 * `.md` 取共享 Markdown 主扩展名；`.html` / `.pdf` 是共享目录树展示白名单
 * `TREE_SUPPORTED_EXTENSIONS` 的成员（shared 未提供独立常量，故由该清单派生；
 * 清单若缺失时回退原字面量，保证点击行为与迁移前完全一致）。
 */
const MARKDOWN_EXTENSION = MARKDOWN_EXTENSIONS[0]
const HTML_EXTENSION =
    TREE_SUPPORTED_EXTENSIONS.find((extension) => extension === '.html') ?? '.html'
const PDF_EXTENSION = TREE_SUPPORTED_EXTENSIONS.find((extension) => extension === '.pdf') ?? '.pdf'

const props = defineProps({
    node: {
        type: Object as PropType<FileSysItem>,
        required: true
    },
    isIndented: {
        type: Boolean,
        default: false
    },
    isExpanded: {
        type: Boolean,
        default: false
    },
    fileExtension: {
        type: String,
        default: '.md'
    },
    hasContextMenu: {
        type: Boolean,
        default: false
    },
    // PF-4：整树刷新版本号（ResourceManager 每次收到 FILE_SYSTEM_DATA 递增）。
    // 携带到 v-memo 依赖中：整树替换时强制失效缓存，保证深层新增/删除/重命名可见；
    // 仅展开/收起时版本号不变，仍只重渲被切换的子树。
    treeRevision: {
        type: Number,
        default: 0
    }
})

const emit = defineEmits<{
    (e: 'update:isExpanded', value: boolean): void
    (e: 'update:fileExtension', value: string): void
    (e: 'contextmenu:node', event: MouseEvent, node: FileSysItem): void
}>()

const toggleFolder = () => {
    emit('update:isExpanded', !props.isExpanded)
}

const collapseSvg = computed(() => getFileMgrSvg(props.isExpanded, 'collapse'))
const folderSvg = computed(() => getFileMgrSvg(props.isExpanded, 'folder'))
const fileSvg = computed(() => getFileMgrSvg(false, props.fileExtension))

/* ==================== 文件移动：拖拽到目录（2026-12-13 用户需求） ==================== */

/** 当前节点是否处于「可放置」高亮（仅文件夹；同一次拖拽期间最多一个节点高亮） */
const isDropTarget = ref(false)

/** 本节点是否为当前拖拽源（仅用于拖拽过程视觉反馈） */
const isDragSource = computed(
    () => fileTreeDragState.dragging && fileTreeDragState.node?.path === props.node.path
)

// 拖拽在任意位置结束（含 drop 到非法目标 / 窗口外取消）时统一清掉残留高亮：
// drop/dragleave 之外还有「拖到窗口外松手」等路径，只有 dragend 的全局拖拽状态变化最可靠。
watch(
    () => fileTreeDragState.dragging,
    (dragging) => {
        if (!dragging) {
            isDropTarget.value = false
        }
    }
)

function handleFileSelect(node: FileSysItem) {
    const fileInfo: FileProperties = {
        name: node.name,
        path: node.path,
        type: 'file',
        content: ''
    }
    // 有未命名草稿时先弹保存确认，避免草稿覆盖目标文件
    void requestOpenFile(fileInfo)
    EventBus.$emit(EVENT_BUS.PLUGIN_TOOLS_CONTAINER_SHOW, false)
}

function handleClick(node: FileSysItem) {
    if (node.type === 'file') {
        if (node.name.endsWith(MARKDOWN_EXTENSION)) {
            handleFileSelect(node)
            EventBus.$emit(EVENT_BUS.STATUS_BAR_FILE_PATH, node.path)
        } else if (node.name.endsWith(HTML_EXTENSION)) {
            EventBus.$emit(EVENT_BUS.HTML_FILE_SELECTED, node)
            EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'html')
        } else if (node.name.endsWith(PDF_EXTENSION)) {
            EventBus.$emit(EVENT_BUS.PDF_FILE_SELECTED, node)
            EventBus.$emit(EVENT_BUS.WORKSPACE_SHOW, 'pdf')
        }
    }
}

function onContextMenu(e: MouseEvent, node: FileSysItem) {
    handleContextMenu(e, node)
}

/**
 * dragstart：把被拖节点写入模块级内存状态，并在 dataTransfer 写入路径。
 *
 * Chromium 在 dragover/dragenter 阶段禁止读取 dataTransfer.getData()（返回空），
 * 因此业务状态一律走内存；dataTransfer 只写 `text/plain` 供浏览器原生拖拽语义使用。
 */
function onDragStart(event: DragEvent): void {
    if (!props.node || typeof props.node.path !== 'string' || props.node.path.length === 0) {
        return
    }
    beginNodeDrag(props.node)
    const dataTransfer = event.dataTransfer
    if (!dataTransfer) {
        return
    }
    dataTransfer.effectAllowed = 'move'
    try {
        dataTransfer.setData('text/plain', props.node.path)
    } catch {
        // 个别环境 dataTransfer 为只读：内存状态已是业务真源，写入失败不影响拖拽判定
    }
}

/** dragend：无论是否成功 drop 都要清理拖拽状态（幂等） */
function onDragEnd(): void {
    endNodeDrag()
    isDropTarget.value = false
}

/**
 * dragover：只有「文件夹节点 + 校验通过」才声明为可放置目标。
 *
 * 非法目标（同目录 / 自身子树 / 文件节点）不阻止默认、不高亮，drop 时再次校验并静默忽略。
 */
function onDragOver(event: DragEvent): void {
    if (props.node.type !== 'folder') {
        return
    }
    const draggedNode = getDraggedNode()
    if (!draggedNode) {
        return
    }
    const validation = canMoveNodeTo(draggedNode, props.node)
    if (!validation.allowed) {
        isDropTarget.value = false
        event.stopPropagation()
        return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'move'
    }
    isDropTarget.value = true
}

/** dragleave：离开当前行才取消高亮（进入行内子元素时的 dragleave 保持高亮） */
function onDragLeave(event: DragEvent): void {
    if (props.node.type !== 'folder') {
        return
    }
    const currentTarget = event.currentTarget as Node | null
    const relatedTarget = event.relatedTarget as Node | null
    if (currentTarget && relatedTarget && currentTarget.contains(relatedTarget)) {
        return
    }
    isDropTarget.value = false
}

/**
 * drop：再次校验后经既有 MOVE 通道交给主进程执行真实移动。
 *
 * 主进程负责 Path Guard、目标存在性与失败提示，成功后自动下发整树刷新；
 * 渲染层不直接改文件树。非法目标/外部文件拖入（内存状态为空）一律静默忽略。
 */
function onDrop(event: DragEvent): void {
    if (props.node.type !== 'folder') {
        return
    }
    event.preventDefault()
    event.stopPropagation()
    isDropTarget.value = false
    const draggedNode = getDraggedNode()
    const allowed = draggedNode ? canMoveNodeTo(draggedNode, props.node).allowed : false
    endNodeDrag()
    if (!draggedNode || !allowed) {
        return
    }
    window.electron.ipcRenderer.send(IPC.FILE_MANAGER.MOVE, draggedNode.path, props.node.path)
}
</script>

<style scoped>
.indented {
    margin-left: 1em; /* 设置缩进 */
}

.file-tree-node {
    overflow: hidden;
    line-height: 1.6;
    white-space: nowrap;
}

.node-content {
    overflow: hidden;
    display: flex;
    align-items: center;
    /* 2026-12-13（用户需求）：节点支持拖拽移动——抓手光标提示可拖动 */
    cursor: grab;
    border-radius: var(--ui-radius-md);
    transition:
        background-color var(--ui-duration-fast) var(--ui-ease-standard),
        box-shadow var(--ui-duration-fast) var(--ui-ease-standard);
}

/*
 * 拖拽到目录的高亮（drop-target）：仅用语义令牌（淡化强调色底 + 1px 内描边），
 * 不写死颜色；高亮仅在「文件夹节点 + 校验通过」的 dragover 期间挂上。
 */
.node-content.drop-target {
    background-color: var(--ui-accent-soft);
    box-shadow: inset 0 0 0 1px var(--ui-accent);
}

/* 拖拽源视觉反馈：拖拽期间半透明（dragend 后由模块级拖拽状态自动移除） */
.node-content.drag-source {
    opacity: 0.5;
}

.file-manager-node {
    font-size: 12pt;
    margin-left: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.file-manager-node:hover {
    background-color: var(--theme-hover-background);
}

.file-icon {
    width: 16px;
    height: 16px;
    overflow: hidden;
    margin-left: 30px;
}

.folder-icon {
    width: 16px;
    height: 16px;
    overflow: hidden;
}

.folder-collapse {
    width: 20px;
    height: 20px;
    overflow: hidden;
}

.custom-context-menu {
    display: none;
    border: 1px solid var(--theme-border-color);
    border-radius: 10px;
    background-color: var(--theme-card-background);
    width: 200px;
    position: absolute; /* 相对于最近的已定位祖先元素（或body）定位 */
    z-index: 1000; /* 确保显示在其他元素之上 */
}
</style>

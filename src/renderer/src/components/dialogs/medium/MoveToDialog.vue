<template>
    <!--
        2026-12-13（用户需求）：资源管理器「移动到…」目录选择对话框。
        - 入口：左侧文件树右键菜单「移动到…」（resource-manager.ts 只切模块单例状态）；
        - 外壳：BaseDialog（标题栏/遮罩/动画/拖拽/ESC/焦点管理），底栏按钮视觉见全局
          assets/dialog-buttons.css（模板类 dialog-btn dialog-btn--*）；
        - 正文：当前工作区文件夹树（仅 folders，深度优先展开/收起 + 缩进），点击行选中目标目录；
          源自身/子树、源所在目录按 canMoveNodeTo 禁用（禁用行保留展示并给出原因 tooltip）；
        - 确认：`IPC.FILE_MANAGER.MOVE(sourcePath, targetPath)`（send，主进程执行真实移动并刷新目录树），
          本组件不读写磁盘；取消/ESC/关闭按钮只 emit close。
        - 显隐/数据真源：move-to-dialog-state.ts 的模块单例（纯渲染层对话框，主进程不参与）。
    -->
    <BaseDialog
        :visible="visible"
        :title="dialogTitle"
        width-size="medium"
        reset-position-on-open
        @close="handleCancel"
    >
        <div class="content">
            <p class="hint">{{ t('dialogRenderer.moveTo.hint') }}</p>

            <div
                class="folder-tree"
                role="tree"
                :aria-label="t('dialogRenderer.moveTo.targetLabel')"
            >
                <div
                    v-for="row in rows"
                    :key="row.path"
                    class="folder-row"
                    :class="{
                        'is-disabled': row.disabled,
                        'is-selected': row.path === selectedPath
                    }"
                    :style="{ paddingLeft: `${row.depth * 16 + 8}px` }"
                    role="treeitem"
                    :aria-level="row.depth + 1"
                    :aria-selected="row.path === selectedPath ? 'true' : 'false'"
                    :aria-disabled="row.disabled ? 'true' : undefined"
                    :title="row.disabled ? disabledReasonText(row.disabledReason) : row.path"
                    :tabindex="row.disabled ? -1 : 0"
                    @click="handleSelect(row)"
                    @keydown.enter.prevent="handleSelect(row)"
                    @keydown.space.prevent="handleSelect(row)"
                >
                    <button
                        v-if="row.hasFolderChildren"
                        type="button"
                        class="folder-toggle"
                        :aria-expanded="row.expanded ? 'true' : 'false'"
                        :aria-label="
                            row.expanded
                                ? t('dialogRenderer.moveTo.collapseFolder')
                                : t('dialogRenderer.moveTo.expandFolder')
                        "
                        @click.stop="toggleFolder(row.path)"
                    >
                        <span aria-hidden="true">{{ row.expanded ? '▾' : '▸' }}</span>
                    </button>
                    <span v-else class="folder-toggle-placeholder" aria-hidden="true"></span>
                    <span class="folder-name">{{ row.name }}</span>
                </div>

                <p v-if="!hasSelectableTarget" class="empty-hint">
                    {{ t('dialogRenderer.moveTo.empty') }}
                </p>
            </div>

            <div class="target-line">
                <span class="target-label">{{ t('dialogRenderer.moveTo.targetLabel') }}</span>
                <span class="target-path" :title="selectedPath">{{ selectedPath || '—' }}</span>
            </div>
        </div>

        <template #footer>
            <button
                type="button"
                class="dialog-btn dialog-btn--secondary btn btn-cancel"
                @click="handleCancel"
            >
                {{ t('common.cancel') }}
            </button>
            <button
                type="button"
                class="dialog-btn dialog-btn--primary btn btn-move"
                :disabled="!canConfirm"
                @click="handleConfirm"
            >
                {{ t('dialogRenderer.moveTo.moveHere') }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 「移动到…」对话框（2026-12-13 用户需求：资源管理器文件移动——右键入口）。
 *
 * 交互设计：
 * - 打开时清空选中态，并把整个文件夹树默认展开（用户可逐级收起）；
 * - 行点击 = 选中目标目录（禁用行不可选），目标路径实时显示在正文底部；
 * - 「移动到此目录」在未选中时禁用；确认前再用 canMoveNodeTo 复验一次
 *   （防止文件树刷新后目标变为自身子树等竞态），通过后 send IPC 并关闭；
 * - 取消 / ESC / 标题栏关闭按钮只关闭对话框，不发送任何 IPC。
 *
 * 纯渲染层模块单例：显隐与源节点/文件树快照来自 move-to-dialog-state.ts，
 * 宿主 BaiZeNotes.vue 只挂载并转发 close。
 */
import { computed, ref, watch } from 'vue'
import { IPC } from '../../../../../shared/ipc-channels'
import { canMoveNodeTo, type MoveRejectReason } from '../../ResourceManager/resource-manager'
import { t } from '../../../common/i18n'
import BaseDialog from '../BaseDialog.vue'
import {
    buildMoveFolderRows,
    collectMoveFolderPaths,
    hasSelectableMoveTarget,
    type MoveFolderRow
} from './move-to-folder-tree'
import { moveToDialogState } from './move-to-dialog-state'

interface Props {
    /** 显隐开关（真源为 move-to-dialog-state.ts 的模块单例，本组件只读） */
    visible: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
    (e: 'close'): void
}>()

/** 当前选中的目标目录路径（空字符串 = 未选择，确认按钮禁用） */
const selectedPath = ref('')
/** 已展开的目录路径集合（替换式更新，保证 Vue 响应式追踪） */
const expandedPaths = ref<Set<string>>(new Set())

/** 标题含源节点名称（{name} 占位符） */
const dialogTitle = computed(() =>
    t('dialogRenderer.moveTo.title', { name: moveToDialogState.sourceName })
)

/** 文件夹树渲染行（只含 folders；按展开集合扁平化；含禁用判定与原因） */
const rows = computed<MoveFolderRow[]>(() =>
    buildMoveFolderRows(
        moveToDialogState.tree,
        { path: moveToDialogState.sourcePath, type: moveToDialogState.sourceType },
        expandedPaths.value
    )
)

/** 是否存在可选目标（全部禁用或树为空时显示空态提示） */
const hasSelectableTarget = computed(() => hasSelectableMoveTarget(rows.value))

/** 是否允许点击「移动到此目录」：必须先选中一个目标目录 */
const canConfirm = computed(() => selectedPath.value.length > 0)

// 每次打开重置选中态，并把整棵文件夹树默认展开（用户可逐级收起）
watch(
    () => props.visible,
    (visible) => {
        if (!visible) {
            return
        }
        selectedPath.value = ''
        expandedPaths.value = new Set(collectMoveFolderPaths(moveToDialogState.tree))
    },
    // 首次挂载时 visible 直接为 true，immediate 保证默认展开集合立即生效
    { immediate: true }
)

/** 禁用原因文案（同目录 / 自身或子树；其余原因不会出现在目录树行上） */
function disabledReasonText(reason?: MoveRejectReason): string {
    return reason === 'same-directory'
        ? t('dialogRenderer.moveTo.sameDirectory')
        : t('dialogRenderer.moveTo.intoItself')
}

/** 点击行选中目标目录（禁用行静默忽略） */
function handleSelect(row: MoveFolderRow): void {
    if (row.disabled) {
        return
    }
    selectedPath.value = row.path
}

/** 展开 / 收起目录（仅影响渲染行，不改变文件树数据） */
function toggleFolder(path: string): void {
    const next = new Set(expandedPaths.value)
    if (next.has(path)) {
        next.delete(path)
    } else {
        next.add(path)
    }
    expandedPaths.value = next
}

/** 取消 / 标题栏关闭按钮 / ESC：只关闭对话框 */
function handleCancel(): void {
    emit('close')
}

/**
 * 确认移动：复验目标合法后经既有 MOVE 通道交给主进程执行。
 *
 * 主进程负责 Path Guard、目标存在性与失败提示；成功后自动下发整树刷新，
 * 渲染层不在此处直接改 fileNodes（保持单一数据源）。
 */
function handleConfirm(): void {
    const targetPath = selectedPath.value
    if (targetPath.length === 0) {
        return
    }
    const validation = canMoveNodeTo(
        { path: moveToDialogState.sourcePath, type: moveToDialogState.sourceType },
        { path: targetPath, type: 'folder' }
    )
    if (!validation.allowed) {
        return
    }
    window.electron.ipcRenderer.send(
        IPC.FILE_MANAGER.MOVE,
        moveToDialogState.sourcePath,
        targetPath
    )
    emit('close')
}
</script>

<style scoped>
/* 外壳（overlay/container/title-bar/close-btn/footer/过渡动画）由 BaseDialog 承担；
   底栏按钮视觉见全局 assets/dialog-buttons.css；颜色/间距一律走主题与语义令牌。 */
.content {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--secondary-text-color);
}

.folder-tree {
    max-height: 50vh;
    overflow-y: auto;
    padding: 4px;
    border: 1px solid var(--border-color);
    border-radius: var(--ui-radius-md);
    background: var(--ui-surface, var(--card-bg));
}

.folder-row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 28px;
    padding-right: 8px;
    border-radius: var(--ui-radius-sm);
    color: var(--text-color);
    font-size: 12px;
    cursor: pointer;
    user-select: none;
    transition: background-color var(--ui-duration-fast) var(--ui-ease-standard);
}

.folder-row:hover:not(.is-disabled) {
    background-color: var(--theme-hover-background);
}

.folder-row:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

/* 选中态：仅用强调色令牌派生（淡化底 + 1px 内描边 + 强调色文字） */
.folder-row.is-selected {
    background-color: var(--ui-accent-soft);
    box-shadow: inset 0 0 0 1px var(--ui-accent);
    color: var(--ui-accent);
}

.folder-row.is-disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.folder-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--secondary-text-color);
    font-size: 10px;
    line-height: 1;
    cursor: pointer;
}

.folder-toggle-placeholder {
    display: inline-block;
    width: 16px;
    height: 16px;
}

.folder-name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.empty-hint {
    margin: 8px;
    font-size: 12px;
    color: var(--secondary-text-color);
}

.target-line {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.target-label {
    flex-shrink: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-color);
}

.target-path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 12px;
    color: var(--secondary-text-color);
    white-space: nowrap;
    text-overflow: ellipsis;
}
</style>

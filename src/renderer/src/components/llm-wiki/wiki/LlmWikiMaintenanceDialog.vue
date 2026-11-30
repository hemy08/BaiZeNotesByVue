<template>
    <!--
        1.5.8 Wave 4b：LLM Wiki 维护对话框（断链修复 / 孤儿页面清理 / raw 受控管理）。
        - 入口：命令面板 3 条命令 + 迁移结果页「修复断链」；显隐真源在
          `llm-wiki-maintenance-dialog-state.ts`（宿主 BatchCompileHost 常驻挂载）；
        - 全部写操作都先经过主进程服务内的路径/符号链接校验，并且本组件二次确认后执行；
        - 断链只写 wiki/、孤儿只在 wiki/ 内移动、raw 只在 raw/ 内移动（普通编辑通道 raw 只读）。
    -->
    <BaseDialog
        tool-window
        :visible="visible"
        :title="t('editorUi.llmWikiMaintenance.title')"
        width-size="complex"
        content-padding
        reset-position-on-open
        container-class="llm-wiki-maintenance-dialog"
        @close="handleClose"
    >
        <div class="maintenance-body" data-testid="llm-wiki-maintenance-dialog">
            <div
                class="maintenance-tabs"
                role="tablist"
                :aria-label="t('editorUi.llmWikiMaintenance.tabsLabel')"
            >
                <button
                    v-for="tab in TABS"
                    :key="tab.id"
                    type="button"
                    role="tab"
                    class="maintenance-tab"
                    :class="{ 'is-active': activeTab === tab.id }"
                    :aria-selected="activeTab === tab.id"
                    :data-testid="`maintenance-tab-${tab.id}`"
                    @click="activateTab(tab.id)"
                >
                    {{ t(tab.labelKey) }}
                </button>
            </div>

            <!-- ============ 断链修复 ============ -->
            <section v-if="activeTab === 'links'" class="maintenance-panel" role="tabpanel">
                <h4 class="maintenance-panel-title">
                    {{ t('editorUi.llmWikiMaintenance.linksTitle') }}
                </h4>
                <p class="maintenance-panel-desc">
                    {{ t('editorUi.llmWikiMaintenance.linksDescription') }}
                </p>
                <div class="maintenance-actions">
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--primary btn"
                        data-testid="btn-scan-links"
                        :disabled="busy"
                        @click="loadLinks()"
                    >
                        {{
                            linkItems.length > 0
                                ? t('editorUi.llmWikiMaintenance.linksRescan')
                                : t('editorUi.llmWikiMaintenance.linksScan')
                        }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn btn"
                        data-testid="btn-apply-links"
                        :disabled="busy || linkItems.length === 0"
                        @click="requestApplyLinks"
                    >
                        {{ t('editorUi.llmWikiMaintenance.linksApply') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--ghost btn"
                        data-testid="btn-rollback-links"
                        :disabled="busy"
                        @click="requestRollbackLinks"
                    >
                        {{ t('editorUi.llmWikiMaintenance.linksRollback') }}
                    </button>
                </div>
                <div v-if="linkLoading" class="maintenance-placeholder" role="status">
                    {{ t('editorUi.llmWikiMaintenance.loading') }}
                </div>
                <template v-else>
                    <p
                        v-if="linkItems.length > 0"
                        class="maintenance-summary"
                        data-testid="links-summary"
                    >
                        {{
                            t('editorUi.llmWikiMaintenance.linksPreviewSummary', {
                                total: linkTotal,
                                limit: linkItems.length
                            })
                        }}
                    </p>
                    <p
                        v-else-if="linkScanned && !busy"
                        class="maintenance-placeholder"
                        data-testid="links-empty"
                    >
                        {{ t('editorUi.llmWikiMaintenance.linksEmpty') }}
                    </p>
                    <ul
                        v-if="linkItems.length > 0"
                        class="maintenance-list"
                        data-testid="links-list"
                    >
                        <li
                            v-for="(item, index) in linkItems"
                            :key="`link-${item.file}:${item.line}:${index}`"
                            class="maintenance-list-row maintenance-link-row"
                            data-testid="links-item"
                        >
                            <span class="maintenance-link-position" :title="item.file">
                                {{ item.file }}:{{ item.line }}
                            </span>
                            <span class="maintenance-zone" :data-zone="item.targetZone">
                                {{ zoneLabel(item.targetZone) }}
                            </span>
                            <span class="maintenance-link-old" :title="item.oldTarget">
                                {{ item.oldTarget }}
                            </span>
                            <span class="maintenance-arrow">→</span>
                            <span class="maintenance-link-new" :title="item.newTarget">
                                {{ item.newTarget }}
                            </span>
                        </li>
                    </ul>
                </template>
            </section>

            <!-- ============ 孤儿页面 ============ -->
            <section v-else-if="activeTab === 'orphans'" class="maintenance-panel" role="tabpanel">
                <h4 class="maintenance-panel-title">
                    {{ t('editorUi.llmWikiMaintenance.orphansTitle') }}
                </h4>
                <p class="maintenance-panel-desc">
                    {{ t('editorUi.llmWikiMaintenance.orphansDescription') }}
                </p>
                <div class="maintenance-actions">
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--primary btn"
                        data-testid="btn-scan-orphans"
                        :disabled="busy"
                        @click="loadOrphans()"
                    >
                        {{
                            orphanItems.length > 0
                                ? t('editorUi.llmWikiMaintenance.orphansRescan')
                                : t('editorUi.llmWikiMaintenance.orphansScan')
                        }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn btn"
                        data-testid="btn-archive-orphans"
                        :disabled="busy || selectedOrphanPages.length === 0"
                        @click="requestCleanOrphans('archive')"
                    >
                        {{ t('editorUi.llmWikiMaintenance.orphansArchive') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--danger btn"
                        data-testid="btn-delete-orphans"
                        :disabled="busy || selectedOrphanPages.length === 0"
                        @click="requestCleanOrphans('delete')"
                    >
                        {{ t('editorUi.llmWikiMaintenance.orphansDelete') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--ghost btn"
                        data-testid="btn-rollback-orphans"
                        :disabled="busy"
                        @click="requestRollbackOrphans"
                    >
                        {{ t('editorUi.llmWikiMaintenance.orphansRollback') }}
                    </button>
                </div>
                <div v-if="orphanLoading" class="maintenance-placeholder" role="status">
                    {{ t('editorUi.llmWikiMaintenance.loading') }}
                </div>
                <template v-else>
                    <p
                        v-if="orphanItems.length > 0"
                        class="maintenance-summary"
                        data-testid="orphans-summary"
                    >
                        {{
                            t('editorUi.llmWikiMaintenance.orphansSummary', {
                                total: orphanTotal
                            })
                        }}
                    </p>
                    <p
                        v-else-if="orphanScanned && !busy"
                        class="maintenance-placeholder"
                        data-testid="orphans-empty"
                    >
                        {{ t('editorUi.llmWikiMaintenance.orphansEmpty') }}
                    </p>
                    <ul
                        v-if="orphanItems.length > 0"
                        class="maintenance-list"
                        data-testid="orphans-list"
                    >
                        <li
                            v-for="item in orphanItems"
                            :key="`orphan-${item.page}`"
                            class="maintenance-list-row maintenance-orphan-row"
                            data-testid="orphans-item"
                        >
                            <input
                                :id="`orphan-check-${item.page}`"
                                type="checkbox"
                                class="maintenance-checkbox"
                                :checked="selectedOrphanPages.includes(item.page)"
                                :aria-label="t('editorUi.llmWikiMaintenance.orphansSelect')"
                                data-testid="orphans-checkbox"
                                @change="toggleOrphanSelection(item.page)"
                            />
                            <label
                                class="maintenance-orphan-page"
                                :for="`orphan-check-${item.page}`"
                                :title="item.page"
                            >
                                {{ item.page }}
                            </label>
                            <span class="maintenance-orphan-source" :title="item.source">
                                {{ item.source }}
                            </span>
                        </li>
                    </ul>
                </template>
            </section>

            <!-- ============ raw 管理 ============ -->
            <section v-else class="maintenance-panel" role="tabpanel">
                <h4 class="maintenance-panel-title">
                    {{ t('editorUi.llmWikiMaintenance.rawTitle') }}
                </h4>
                <p class="maintenance-panel-desc">
                    {{ t('editorUi.llmWikiMaintenance.rawDescription') }}
                </p>
                <div class="maintenance-actions">
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--primary btn"
                        data-testid="btn-refresh-raw"
                        :disabled="busy"
                        @click="loadRawFiles()"
                    >
                        {{ t('editorUi.llmWikiMaintenance.rawScan') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--ghost btn"
                        data-testid="btn-rollback-raw"
                        :disabled="busy"
                        @click="requestRollbackRaw"
                    >
                        {{ t('editorUi.llmWikiMaintenance.rawRollback') }}
                    </button>
                </div>
                <div v-if="rawLoading" class="maintenance-placeholder" role="status">
                    {{ t('editorUi.llmWikiMaintenance.loading') }}
                </div>
                <template v-else>
                    <p class="maintenance-summary" data-testid="raw-summary">
                        {{
                            t('editorUi.llmWikiMaintenance.rawSummary', {
                                count: rawFiles.length
                            })
                        }}
                    </p>
                    <p
                        v-if="rawTruncated"
                        class="maintenance-placeholder"
                        data-testid="raw-truncated"
                    >
                        {{
                            t('editorUi.llmWikiMaintenance.rawTruncated', {
                                count: rawFiles.length
                            })
                        }}
                    </p>
                    <p
                        v-if="rawFiles.length === 0"
                        class="maintenance-placeholder"
                        data-testid="raw-empty"
                    >
                        {{ t('editorUi.llmWikiMaintenance.rawEmpty') }}
                    </p>
                    <table v-else class="maintenance-table" data-testid="raw-list">
                        <thead>
                            <tr>
                                <th scope="col">
                                    {{ t('editorUi.llmWikiMaintenance.rawNameHeader') }}
                                </th>
                                <th scope="col">
                                    {{ t('editorUi.llmWikiMaintenance.rawSizeHeader') }}
                                </th>
                                <th scope="col">
                                    {{ t('editorUi.llmWikiMaintenance.rawTimeHeader') }}
                                </th>
                                <th scope="col" class="maintenance-table-actions">
                                    {{ t('editorUi.llmWikiMaintenance.rawRename') }}
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr
                                v-for="file in rawFiles"
                                :key="`raw-${file.path}`"
                                class="maintenance-table-row"
                                data-testid="raw-item"
                            >
                                <td class="maintenance-raw-name" :title="file.path">
                                    {{ file.name }}
                                </td>
                                <td class="maintenance-raw-size">{{ formatBytes(file.size) }}</td>
                                <td class="maintenance-raw-time">
                                    {{ formatModified(file.mtimeMs) }}
                                </td>
                                <td class="maintenance-raw-actions">
                                    <template v-if="renameTargetPath === file.path">
                                        <input
                                            v-model="renameName"
                                            type="text"
                                            class="maintenance-input"
                                            :aria-label="
                                                t('editorUi.llmWikiMaintenance.rawRenameInput')
                                            "
                                            data-testid="raw-rename-input"
                                            maxlength="200"
                                            @keydown.enter.prevent="submitRename()"
                                        />
                                        <button
                                            type="button"
                                            class="dialog-btn dialog-btn--small btn"
                                            data-testid="btn-rename-submit"
                                            :disabled="busy"
                                            @click="submitRename()"
                                        >
                                            {{
                                                t('editorUi.llmWikiMaintenance.rawRenameConfirmBtn')
                                            }}
                                        </button>
                                        <button
                                            type="button"
                                            class="dialog-btn dialog-btn--ghost dialog-btn--small btn"
                                            data-testid="btn-rename-cancel"
                                            :disabled="busy"
                                            @click="cancelRename"
                                        >
                                            {{ t('editorUi.llmWikiMaintenance.rawCancel') }}
                                        </button>
                                    </template>
                                    <template v-else>
                                        <button
                                            type="button"
                                            class="dialog-btn dialog-btn--small btn"
                                            :disabled="busy"
                                            :title="t('editorUi.llmWikiMaintenance.rawRenameHint')"
                                            data-testid="btn-rename-raw"
                                            @click="startRename(file)"
                                        >
                                            {{ t('editorUi.llmWikiMaintenance.rawRename') }}
                                        </button>
                                        <button
                                            type="button"
                                            class="dialog-btn dialog-btn--small btn"
                                            :disabled="busy"
                                            data-testid="btn-archive-raw"
                                            @click="requestManageRaw('archive', file)"
                                        >
                                            {{ t('editorUi.llmWikiMaintenance.rawArchive') }}
                                        </button>
                                        <button
                                            type="button"
                                            class="dialog-btn dialog-btn--danger dialog-btn--small btn"
                                            :disabled="busy"
                                            data-testid="btn-delete-raw"
                                            @click="requestManageRaw('delete', file)"
                                        >
                                            {{ t('editorUi.llmWikiMaintenance.rawDelete') }}
                                        </button>
                                    </template>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </template>
            </section>

            <!-- 二次确认条（所有写操作共用；确认前不调用主进程） -->
            <div
                v-if="confirmState !== null"
                class="maintenance-confirm"
                role="alertdialog"
                data-testid="maintenance-confirm"
            >
                <p class="maintenance-confirm-text">{{ confirmState.message }}</p>
                <div class="maintenance-confirm-actions">
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--primary btn"
                        data-testid="confirm-yes"
                        :disabled="busy"
                        @click="confirmPendingAction()"
                    >
                        {{ confirmState.confirmLabel }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--ghost btn"
                        data-testid="confirm-cancel"
                        :disabled="busy"
                        @click="clearConfirm"
                    >
                        {{ t('editorUi.llmWikiMaintenance.rawCancel') }}
                    </button>
                </div>
            </div>

            <!-- 操作结果（成功/失败统一展示） -->
            <p
                v-if="message !== null"
                class="maintenance-message"
                :data-tone="message.tone"
                role="status"
                data-testid="maintenance-message"
            >
                {{ message.text }}
            </p>
        </div>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 1.5.8 Wave 4b：LLM Wiki 维护对话框（REQ-WIKI-01~04）。
 *
 * ## 职责
 * - 只做 UI 编排：调用 `common/llm-wiki-maintenance-actions.ts`（IPC 适配 + 结果归一化），
 *   把预览/结果展示给用户；所有写操作在主进程服务内重新扫描校验后才执行；
 * - 所有写操作先在本组件二次确认（确认前不发起 IPC）；
 * - 失败按 LOG-08 内联展示可读文案，不弹全局错误框。
 */
import { computed, ref, watch } from 'vue'
import BaseDialog from '../../dialogs/BaseDialog.vue'
import { t } from '../../../common/i18n'
import {
    applyLlmWikiBrokenLinks,
    cleanLlmWikiOrphanPages,
    listLlmWikiRawFiles,
    manageLlmWikiRawFile,
    previewLlmWikiBrokenLinks,
    rollbackLlmWikiBrokenLinks,
    rollbackLlmWikiOrphanPages,
    scanLlmWikiOrphanPages,
    type LlmWikiMaintenanceActionDeps
} from '../../../common/llm-wiki-maintenance-actions'
import type {
    LlmWikiBrokenLink,
    LlmWikiOrphanPage,
    LlmWikiRawFile
} from '../../../../../shared/types/ipc'
import type { LlmWikiMaintenanceTab } from './llm-wiki-maintenance-dialog-state'

interface Props {
    /** 是否可见（宿主按模块单例显隐挂载） */
    visible?: boolean
    /** 打开时定位的页签 */
    initialTab?: LlmWikiMaintenanceTab
    /** 动作依赖（单测注入 IPC invoke 替身；生产缺省取 preload） */
    actionDeps?: LlmWikiMaintenanceActionDeps
}

const props = withDefaults(defineProps<Props>(), {
    visible: false,
    initialTab: 'links',
    actionDeps: undefined
})

const emit = defineEmits<{ close: [] }>()

/** 页签定义（顺序固定） */
const TABS: readonly { id: LlmWikiMaintenanceTab; labelKey: string }[] = [
    { id: 'links', labelKey: 'editorUi.llmWikiMaintenance.tabLinks' },
    { id: 'orphans', labelKey: 'editorUi.llmWikiMaintenance.tabOrphans' },
    { id: 'raw', labelKey: 'editorUi.llmWikiMaintenance.tabRaw' }
]

/** 当前页签 */
const activeTab = ref<LlmWikiMaintenanceTab>(props.initialTab)

/** 通用忙碌态（任一写操作进行中禁用全部按钮，防重复提交） */
const busy = ref(false)

/** 操作结果消息 */
const message = ref<{ tone: 'success' | 'error'; text: string } | null>(null)

/* ---------------------------- 断链修复状态 ---------------------------- */
const linkLoading = ref(false)
const linkScanned = ref(false)
const linkItems = ref<LlmWikiBrokenLink[]>([])
const linkTotal = ref(0)
const currentLinkFiles = ref(0)

/* ---------------------------- 孤儿页面状态 ---------------------------- */
const orphanLoading = ref(false)
const orphanScanned = ref(false)
const orphanItems = ref<LlmWikiOrphanPage[]>([])
const orphanTotal = ref(0)
const selectedOrphanPages = ref<string[]>([])

/* ---------------------------- raw 管理状态 ---------------------------- */
const rawLoading = ref(false)
const rawFiles = ref<LlmWikiRawFile[]>([])
const rawTruncated = ref(false)
const renameTargetPath = ref<string | null>(null)
const renameName = ref('')

/* ---------------------------- 二次确认状态 ---------------------------- */
/** 待确认操作（确认后才真正调用主进程；message 已由 i18n 渲染） */
const confirmState = ref<{
    message: string
    confirmLabel: string
} | null>(null)
/** 确认后执行的动作（不进入响应式依赖，避免函数被代理） */
let pendingAction: (() => Promise<void>) | null = null

/** 当前页签对应的加载函数是否已执行（打开时自动加载一次） */
const loadedTabs = new Set<LlmWikiMaintenanceTab>()

/** 页签中文名（错误信息展示用） */
function zoneLabel(zone: 'raw' | 'wiki'): string {
    return zone === 'wiki'
        ? t('editorUi.llmWikiMaintenance.linksZoneWiki')
        : t('editorUi.llmWikiMaintenance.linksZoneRaw')
}

/** 字节数格式化 */
function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) {
        return '-'
    }
    if (bytes < 1024) {
        return `${bytes} B`
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 修改时间格式化（本地时间；非法回落 `-`） */
function formatModified(mtimeMs: number): string {
    if (!Number.isFinite(mtimeMs) || mtimeMs <= 0) {
        return '-'
    }
    try {
        return new Date(mtimeMs).toLocaleString()
    } catch {
        return '-'
    }
}

/** 取动作依赖（props 注入优先） */
function deps(): LlmWikiMaintenanceActionDeps {
    return props.actionDeps ?? {}
}

/** 显示成功消息 */
function showSuccess(text: string): void {
    message.value = { tone: 'success', text }
}

/** 显示失败消息（结果 error 优先，缺省通用文案） */
function showFailure(error: string | undefined): void {
    message.value = {
        tone: 'error',
        text:
            error && error.trim().length > 0 ? error : t('editorUi.llmWikiMaintenance.unknownError')
    }
}

/** 请求二次确认（confirmLabel 缺省 = 确认） */
function requestConfirm(
    messageText: string,
    action: () => Promise<void>,
    confirmLabel?: string
): void {
    confirmState.value = {
        message: messageText,
        confirmLabel: confirmLabel ?? t('editorUi.llmWikiMaintenance.orphansConfirmBtn')
    }
    pendingAction = action
}

/** 清空确认态 */
function clearConfirm(): void {
    confirmState.value = null
    pendingAction = null
}

/** 执行已确认动作（动作内部自行设置 busy/message；异常统一兜底） */
async function confirmPendingAction(): Promise<void> {
    const action = pendingAction
    clearConfirm()
    if (action === null) {
        return
    }
    try {
        await action()
    } finally {
        busy.value = false
    }
}

/* ============================================================================
 * 断链修复
 * ========================================================================== */

/** 扫描断链（只读预览） */
async function loadLinks(): Promise<void> {
    linkLoading.value = true
    try {
        const result = await previewLlmWikiBrokenLinks(deps())
        linkScanned.value = true
        if (!result.ok) {
            linkItems.value = []
            linkTotal.value = 0
            currentLinkFiles.value = 0
            showFailure(result.error)
            return
        }
        linkItems.value = result.items
        linkTotal.value = result.total
        currentLinkFiles.value = new Set(result.items.map((item) => item.file)).size
    } finally {
        linkLoading.value = false
        loadedTabs.add('links')
    }
}

/** 请求应用断链修复（二次确认） */
function requestApplyLinks(): void {
    const links = linkItems.value.length
    if (links === 0) {
        return
    }
    requestConfirm(
        t('editorUi.llmWikiMaintenance.linksApplyConfirm', {
            links,
            files: currentLinkFiles.value
        }),
        async () => {
            busy.value = true
            try {
                const result = await applyLlmWikiBrokenLinks(deps())
                if (!result.ok) {
                    showFailure(result.error)
                    return
                }
                const fixedFiles = result.files.filter((file) => file.ok)
                showSuccess(
                    t('editorUi.llmWikiMaintenance.linksApplied', {
                        files: fixedFiles.length,
                        links: fixedFiles.reduce((sum, file) => sum + file.replaced, 0),
                        logId: result.logId ?? '-'
                    })
                )
                await loadLinks()
            } finally {
                busy.value = false
            }
        },
        t('editorUi.llmWikiMaintenance.linksApplyConfirmBtn')
    )
}

/** 请求回滚最近一次断链修复（二次确认） */
function requestRollbackLinks(): void {
    requestConfirm(
        t('editorUi.llmWikiMaintenance.linksRollbackConfirm'),
        async () => {
            busy.value = true
            try {
                const result = await rollbackLlmWikiBrokenLinks(deps())
                if (!result.ok) {
                    showFailure(result.error)
                    return
                }
                showSuccess(
                    t('editorUi.llmWikiMaintenance.linksRolledBack', { count: result.restored })
                )
                await loadLinks()
            } finally {
                busy.value = false
            }
        },
        t('editorUi.llmWikiMaintenance.linksRollbackConfirmBtn')
    )
}

/* ============================================================================
 * 孤儿页面
 * ========================================================================== */

/** 扫描孤儿页面（只读） */
async function loadOrphans(): Promise<void> {
    orphanLoading.value = true
    selectedOrphanPages.value = []
    try {
        const result = await scanLlmWikiOrphanPages(deps())
        orphanScanned.value = true
        if (!result.ok) {
            orphanItems.value = []
            orphanTotal.value = 0
            showFailure(result.error)
            return
        }
        orphanItems.value = result.items
        orphanTotal.value = result.total
        // 默认全选：孤儿清理是用户显式打开的维护操作，全选减少重复点击
        selectedOrphanPages.value = result.items.map((item) => item.page)
    } finally {
        orphanLoading.value = false
        loadedTabs.add('orphans')
    }
}

/** 切换单个孤儿页面选中态 */
function toggleOrphanSelection(page: string): void {
    const index = selectedOrphanPages.value.indexOf(page)
    if (index >= 0) {
        selectedOrphanPages.value = selectedOrphanPages.value.filter(
            (selected) => selected !== page
        )
    } else {
        selectedOrphanPages.value = [...selectedOrphanPages.value, page]
    }
}

/** 请求清理孤儿页面（归档或删除到回收目录；二次确认） */
function requestCleanOrphans(mode: 'archive' | 'delete'): void {
    const pages = [...selectedOrphanPages.value]
    if (pages.length === 0) {
        return
    }
    const messageText =
        mode === 'archive'
            ? t('editorUi.llmWikiMaintenance.orphansConfirmArchive', { count: pages.length })
            : t('editorUi.llmWikiMaintenance.orphansConfirmDelete', { count: pages.length })
    requestConfirm(messageText, async () => {
        busy.value = true
        try {
            const result = await cleanLlmWikiOrphanPages({ mode, pages }, deps())
            if (!result.ok) {
                showFailure(result.error)
                return
            }
            showSuccess(
                t(
                    mode === 'archive'
                        ? 'editorUi.llmWikiMaintenance.orphansArchived'
                        : 'editorUi.llmWikiMaintenance.orphansDeleted',
                    { count: result.moved, destination: result.destination ?? '-' }
                )
            )
            await loadOrphans()
        } finally {
            busy.value = false
        }
    })
}

/** 请求回滚最近一次孤儿清理（二次确认） */
function requestRollbackOrphans(): void {
    requestConfirm(t('editorUi.llmWikiMaintenance.orphansRollbackConfirm'), async () => {
        busy.value = true
        try {
            const result = await rollbackLlmWikiOrphanPages(deps())
            if (!result.ok) {
                showFailure(result.error)
                return
            }
            showSuccess(
                t('editorUi.llmWikiMaintenance.orphansRolledBack', { count: result.restored })
            )
            await loadOrphans()
        } finally {
            busy.value = false
        }
    })
}

/* ============================================================================
 * raw 受控管理
 * ========================================================================== */

/** 加载 raw 文件列表（只读） */
async function loadRawFiles(): Promise<void> {
    rawLoading.value = true
    try {
        const result = await listLlmWikiRawFiles(deps())
        if (!result.ok) {
            rawFiles.value = []
            rawTruncated.value = false
            showFailure(result.error)
            return
        }
        rawFiles.value = result.files
        rawTruncated.value = result.truncated === true
    } finally {
        rawLoading.value = false
        loadedTabs.add('raw')
    }
}

/** 开始重命名（同目录内，仅改文件名） */
function startRename(file: LlmWikiRawFile): void {
    renameTargetPath.value = file.path
    renameName.value = file.name
}

/** 取消重命名 */
function cancelRename(): void {
    renameTargetPath.value = null
    renameName.value = ''
}

/** 提交重命名（二次确认；提示引用可能失效） */
function submitRename(): void {
    const targetPath = renameTargetPath.value
    const newName = renameName.value.trim()
    if (targetPath === null || newName.length === 0) {
        return
    }
    requestConfirm(
        `${t('editorUi.llmWikiMaintenance.rawRenameHint')}\n${t(
            'editorUi.llmWikiMaintenance.rawRenameConfirmBtn'
        )}：${newName}`,
        async () => {
            busy.value = true
            try {
                const result = await manageLlmWikiRawFile(
                    { mode: 'rename', path: targetPath, newName },
                    deps()
                )
                if (!result.ok) {
                    showFailure(
                        t('editorUi.llmWikiMaintenance.rawRenameFailed', {
                            error: result.error ?? t('editorUi.llmWikiMaintenance.unknownError')
                        })
                    )
                    return
                }
                cancelRename()
                showSuccess(
                    t('editorUi.llmWikiMaintenance.rawRenameSuccess', {
                        path: result.path ?? targetPath
                    })
                )
                await loadRawFiles()
            } finally {
                busy.value = false
            }
        },
        t('editorUi.llmWikiMaintenance.rawRenameConfirmBtn')
    )
}

/** 请求删除/归档 raw 文件（二次确认） */
function requestManageRaw(mode: 'delete' | 'archive', file: LlmWikiRawFile): void {
    const messageText =
        mode === 'delete'
            ? t('editorUi.llmWikiMaintenance.rawConfirmDelete', { name: file.name })
            : t('editorUi.llmWikiMaintenance.rawConfirmArchive', { name: file.name })
    requestConfirm(messageText, async () => {
        busy.value = true
        try {
            const result = await manageLlmWikiRawFile({ mode, path: file.path }, deps())
            if (!result.ok) {
                showFailure(
                    t('editorUi.llmWikiMaintenance.rawManageFailed', {
                        error: result.error ?? t('editorUi.llmWikiMaintenance.unknownError')
                    })
                )
                return
            }
            showSuccess(
                t(
                    mode === 'delete'
                        ? 'editorUi.llmWikiMaintenance.rawDeleteSuccess'
                        : 'editorUi.llmWikiMaintenance.rawArchiveSuccess',
                    { path: result.path ?? file.path }
                )
            )
            await loadRawFiles()
        } finally {
            busy.value = false
        }
    })
}

/** 请求回滚最近一次 raw 操作（二次确认） */
function requestRollbackRaw(): void {
    requestConfirm(t('editorUi.llmWikiMaintenance.rawRollbackConfirm'), async () => {
        busy.value = true
        try {
            const result = await manageLlmWikiRawFile({ mode: 'rollback' }, deps())
            if (!result.ok) {
                showFailure(
                    t('editorUi.llmWikiMaintenance.rawRollbackFailed', {
                        error: result.error ?? t('editorUi.llmWikiMaintenance.unknownError')
                    })
                )
                return
            }
            showSuccess(
                t('editorUi.llmWikiMaintenance.rawRolledBack', {
                    path: result.restoredPath ?? '-'
                })
            )
            await loadRawFiles()
        } finally {
            busy.value = false
        }
    })
}

/* ============================================================================
 * 页签与打开
 * ========================================================================== */

/** 切换页签（首次进入时自动加载只读数据） */
function activateTab(tab: LlmWikiMaintenanceTab): void {
    if (activeTab.value === tab) {
        return
    }
    activeTab.value = tab
    message.value = null
    clearConfirm()
    if (!loadedTabs.has(tab)) {
        void loadActiveTab()
    }
}

/** 加载当前页签数据 */
async function loadActiveTab(): Promise<void> {
    if (activeTab.value === 'links') {
        await loadLinks()
        return
    }
    if (activeTab.value === 'orphans') {
        await loadOrphans()
        return
    }
    await loadRawFiles()
}

/** 关闭对话框（emit 给宿主） */
function handleClose(): void {
    clearConfirm()
    message.value = null
    emit('close')
}

/** 打开时重置状态并按初始页签加载（宿主以 :key 重新挂载，此处兜底 immediate） */
watch(
    () => props.visible,
    (visible) => {
        if (!visible) {
            clearConfirm()
            return
        }
        activeTab.value = props.initialTab
        loadedTabs.clear()
        linkItems.value = []
        linkTotal.value = 0
        linkScanned.value = false
        currentLinkFiles.value = 0
        orphanItems.value = []
        orphanTotal.value = 0
        orphanScanned.value = false
        selectedOrphanPages.value = []
        rawFiles.value = []
        rawTruncated.value = false
        cancelRename()
        message.value = null
        void loadActiveTab()
    },
    { immediate: true }
)

/** 页签数量（供测试断言当前页签） */
const currentTab = computed(() => activeTab.value)
defineExpose({ currentTab })
</script>

<style scoped>
/* 1.5.8 Wave 4b：LLM Wiki 维护对话框（全部颜色/间距消费 --ui-* 令牌） */
.maintenance-body {
    display: flex;
    flex-direction: column;
    gap: calc(var(--ui-pad, 12px) * 0.75);
    padding: 0;
    min-height: 320px;
    max-height: 68vh;
    overflow: auto;
    color: var(--ui-text, var(--text-color));
    font-size: var(--ui-font-size, 14px);
}

.maintenance-tabs {
    display: flex;
    gap: calc(var(--ui-pad, 12px) * 0.5);
    border-bottom: 1px solid var(--ui-border, var(--border-color));
    padding-bottom: calc(var(--ui-pad, 12px) * 0.5);
}

.maintenance-tab {
    padding: calc(var(--ui-pad, 12px) * 0.35) calc(var(--ui-pad, 12px) * 0.75);
    border: 1px solid transparent;
    border-radius: var(--ui-radius-md, 4px);
    background: transparent;
    color: inherit;
    cursor: pointer;
}

.maintenance-tab.is-active {
    border-color: var(--ui-accent, var(--accent-color));
    background: var(--ui-bg-sunken, var(--card-bg));
    color: var(--ui-accent, var(--accent-color));
}

.maintenance-panel {
    display: flex;
    flex-direction: column;
    gap: calc(var(--ui-pad, 12px) * 0.5);
}

.maintenance-panel-title {
    margin: 0;
    font-size: 1.02em;
}

.maintenance-panel-desc {
    margin: 0;
    color: var(--ui-text-secondary, var(--text-color));
    opacity: 0.85;
    line-height: 1.5;
}

.maintenance-actions {
    display: flex;
    flex-wrap: wrap;
    gap: calc(var(--ui-pad, 12px) * 0.5);
}

.maintenance-placeholder {
    margin: 0;
    padding: var(--ui-pad, 12px);
    border: 1px dashed var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    text-align: center;
}

.maintenance-summary {
    margin: 0;
    font-weight: 600;
}

.maintenance-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 46vh;
    overflow: auto;
}

.maintenance-list-row {
    display: flex;
    align-items: center;
    gap: calc(var(--ui-pad, 12px) * 0.5);
    padding: calc(var(--ui-pad, 12px) * 0.35) calc(var(--ui-pad, 12px) * 0.5);
    border: 1px solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-surface, transparent);
}

.maintenance-link-row {
    display: grid;
    grid-template-columns: minmax(120px, 1.2fr) 52px minmax(100px, 1fr) 18px minmax(100px, 1fr);
    align-items: center;
}

.maintenance-link-position,
.maintenance-orphan-page {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.maintenance-link-old,
.maintenance-link-new {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--code-font, monospace);
    font-size: 0.92em;
}

.maintenance-link-new {
    color: var(--ui-accent, var(--accent-color));
}

.maintenance-arrow {
    text-align: center;
    opacity: 0.6;
}

.maintenance-zone {
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--ui-border, var(--border-color));
    font-size: 0.78em;
    text-align: center;
}

.maintenance-zone[data-zone='raw'] {
    color: var(--ui-warning, var(--accent-color));
    border-color: var(--ui-warning, var(--accent-color));
}

.maintenance-orphan-row {
    display: grid;
    grid-template-columns: 22px minmax(140px, 1fr) minmax(140px, 1fr);
    align-items: center;
}

.maintenance-orphan-source {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.75;
    font-family: var(--code-font, monospace);
    font-size: 0.9em;
}

.maintenance-checkbox {
    width: 16px;
    height: 16px;
    cursor: pointer;
}

.maintenance-table {
    width: 100%;
    border-collapse: collapse;
}

.maintenance-table th,
.maintenance-table td {
    padding: calc(var(--ui-pad, 12px) * 0.35) calc(var(--ui-pad, 12px) * 0.5);
    border-bottom: 1px solid var(--ui-border, var(--border-color));
    text-align: left;
}

.maintenance-table-actions {
    width: 42%;
}

.maintenance-raw-name {
    max-width: 320px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.maintenance-raw-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
}

.maintenance-input {
    flex: 1;
    min-width: 120px;
    padding: 4px 8px;
    border: 1px solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-sunken, var(--card-bg));
    color: inherit;
}

.maintenance-confirm {
    display: flex;
    flex-direction: column;
    gap: calc(var(--ui-pad, 12px) * 0.5);
    padding: var(--ui-pad, 12px);
    border: 1px solid var(--ui-warning, var(--accent-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-sunken, var(--card-bg));
}

.maintenance-confirm-text {
    margin: 0;
    white-space: pre-wrap;
}

.maintenance-confirm-actions {
    display: flex;
    gap: calc(var(--ui-pad, 12px) * 0.5);
}

.maintenance-message {
    margin: 0;
    padding: calc(var(--ui-pad, 12px) * 0.5) var(--ui-pad, 12px);
    border-radius: var(--ui-radius-md, 4px);
    border: 1px solid var(--ui-border, var(--border-color));
}

.maintenance-message[data-tone='success'] {
    border-color: var(--ui-success, var(--accent-color));
    color: var(--ui-success, var(--accent-color));
}

.maintenance-message[data-tone='error'] {
    border-color: var(--ui-danger, var(--danger-color));
    color: var(--ui-danger, var(--danger-color));
}

.maintenance-tab:focus-visible,
.maintenance-list-row:focus-visible,
.maintenance-input:focus-visible {
    outline: 2px solid var(--ui-accent, var(--accent-color));
    outline-offset: 2px;
}
</style>

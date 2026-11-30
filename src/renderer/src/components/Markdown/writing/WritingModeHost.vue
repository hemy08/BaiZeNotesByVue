<template>
    <div
        v-if="state.enabled && flags.writingMode"
        class="writing-mode-host"
        role="region"
        :aria-label="t('editorUi.writingMode.label')"
    >
        <div class="writing-toolbar">
            <button
                type="button"
                class="writing-exit"
                title="退出写作模式（Ctrl+Shift+W）"
                @click="handleExit"
            >
                {{ t('editorUi.writingMode.exit') }}
            </button>
            <span class="writing-toolbar-divider" aria-hidden="true"></span>
            <button
                v-if="flags.writingTypewriter"
                type="button"
                class="writing-chip"
                :class="{ active: state.typewriter }"
                :aria-pressed="state.typewriter"
                @click="toggleTypewriter"
            >
                {{ t('editorUi.writingMode.typewriter') }}
            </button>
            <button
                v-if="flags.writingFocus"
                type="button"
                class="writing-chip"
                :class="{ active: state.focusParagraph }"
                :aria-pressed="state.focusParagraph"
                @click="toggleFocus"
            >
                {{ t('editorUi.writingMode.focusParagraph') }}
            </button>
            <button
                v-if="flags.writingTypography || flags.writingStats"
                type="button"
                class="writing-chip"
                :class="{ active: settingsOpen }"
                :aria-expanded="settingsOpen"
                @click="settingsOpen = !settingsOpen"
            >
                {{ t('editorUi.writingMode.typography') }}
            </button>
            <button
                type="button"
                class="writing-chip"
                :class="{ active: state.showToolbar }"
                :aria-pressed="state.showToolbar"
                @click="toggleToolbar"
            >
                {{ t('editorUi.writingMode.toolbar') }}
            </button>
            <button
                type="button"
                class="writing-chip"
                :class="{ active: state.showPreview }"
                :aria-pressed="state.showPreview"
                @click="togglePreview"
            >
                {{ t('editorUi.writingMode.preview') }}
            </button>
            <span class="writing-toolbar-divider" aria-hidden="true"></span>
            <span
                v-if="flags.writingStats"
                class="writing-goal"
                :title="t('editorUi.writingMode.goalHint')"
            >
                {{ goalLabel }}
            </span>
        </div>

        <div
            v-if="settingsOpen && (flags.writingTypography || flags.writingStats)"
            class="writing-settings"
        >
            <label v-if="flags.writingTypography" class="writing-field">
                <span>{{ t('editorUi.writingMode.contentWidth') }}</span>
                <input
                    v-model.number="draft.contentWidth"
                    type="range"
                    min="480"
                    max="1400"
                    step="20"
                    @input="applyPreferences"
                />
                <em>{{ draft.contentWidth }} px</em>
            </label>
            <label v-if="flags.writingTypography" class="writing-field">
                <span>{{ t('editorUi.writingMode.fontSize') }}</span>
                <input
                    v-model.number="draft.fontSize"
                    type="range"
                    min="12"
                    max="28"
                    step="1"
                    @input="applyPreferences"
                />
                <em>{{ draft.fontSize }} px</em>
            </label>
            <label v-if="flags.writingTypography" class="writing-field">
                <span>{{ t('editorUi.writingMode.lineHeight') }}</span>
                <input
                    v-model.number="draft.lineHeight"
                    type="range"
                    min="18"
                    max="56"
                    step="2"
                    @input="applyPreferences"
                />
                <em>{{ draft.lineHeight }} px</em>
            </label>
            <label v-if="flags.writingStats" class="writing-field">
                <span>{{ t('editorUi.writingMode.dailyGoal') }}</span>
                <input
                    v-model.number="draft.dailyGoal"
                    type="number"
                    min="100"
                    max="100000"
                    step="100"
                    @change="applyPreferences"
                />
                <em>{{ t('editorUi.writingMode.charsUnit') }}</em>
            </label>
            <button type="button" class="writing-reset" @click="handleReset">
                {{ t('editorUi.writingMode.reset') }}
            </button>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 写作模式宿主（P0-1）：
 * - 只在写作模式开启时渲染顶部浮动控制条；
 * - 给主界面容器加 `.writing-mode-active`，由同文件全局 CSS 隐藏侧栏/菜单/标题栏；
 * - 通过单例 `writingModeState` 驱动编辑器/状态栏，避免事件总线多份状态；
 * - 关闭模式后移除 class、恢复编辑器原选项（由编辑器 watcher 负责）。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { t } from '../../../common/i18n'
import { resetWritingModePreferences, updateWritingMode, useWritingMode } from './useWritingMode'
import { useFeatureFlags } from '../../../composables/useFeatureFlags'
import { saveDailyGoal, writingSessionState } from './useWritingSession'
import { IPC } from '../../../../../shared/ipc-channels'

const { state } = useWritingMode()
const { flags } = useFeatureFlags()

const settingsOpen = ref(false)
const draft = reactive({
    contentWidth: state.contentWidth,
    fontSize: state.fontSize,
    lineHeight: state.lineHeight,
    dailyGoal: writingSessionState.goal.dailyGoal
})

const goalLabel = computed(() => {
    const progress = writingSessionState.goal
    return `${t('editorUi.writingMode.today')} ${progress.written} / ${progress.dailyGoal} ${t('editorUi.writingMode.charsUnit')}`
})

function syncDraft(): void {
    draft.contentWidth = state.contentWidth
    draft.fontSize = state.fontSize
    draft.lineHeight = state.lineHeight
    draft.dailyGoal = writingSessionState.goal.dailyGoal
}

function applyPreferences(): void {
    updateWritingMode({
        contentWidth: draft.contentWidth,
        fontSize: draft.fontSize,
        lineHeight: draft.lineHeight,
        dailyGoal: draft.dailyGoal
    })
    saveDailyGoal(draft.dailyGoal)
}

function toggleTypewriter(): void {
    updateWritingMode({ typewriter: !state.typewriter })
}

function toggleFocus(): void {
    updateWritingMode({ focusParagraph: !state.focusParagraph })
}

function handleReset(): void {
    resetWritingModePreferences()
    syncDraft()
}

function handleExit(): void {
    settingsOpen.value = false
    updateWritingMode({ enabled: false })
}

/** 全局退出快捷键：Ctrl+Shift+W（避免与 Monaco 内 Esc/补全冲突） */
function handleWritingModeKeydown(event: KeyboardEvent): void {
    if (!state.enabled) return
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'w') {
        event.preventDefault()
        handleExit()
    }
}

/** 通过既有视图菜单动作切换编辑器/预览布局（不新增 IPC 通道） */
function sendViewMode(action: 'edit-mode' | 'preview-mode' | 'edit-preview-mode'): void {
    try {
        window.electron?.ipcRenderer?.send(IPC.MENU.ACTION, `baize:menu:view:${action}`)
    } catch {
        // IPC 不可用（测试/极端环境）时仅保留写作模式自身布局，不影响写作
    }
}

/** 进入写作模式时默认编辑视图；预览开关开启时切到编辑+预览分屏 */
function applyViewMode(): void {
    sendViewMode(state.showPreview ? 'edit-preview-mode' : 'edit-mode')
}

function toggleToolbar(): void {
    updateWritingMode({ showToolbar: !state.showToolbar })
}

function togglePreview(): void {
    updateWritingMode({ showPreview: !state.showPreview })
    applyViewMode()
    applyContentWidth()
}

/** 进入写作模式前编辑器容器的内联宽度（用于退出恢复；不通过主题 CSS 变量写入） */
let savedEditorWidth: string | null = null

/**
 * 应用正文限宽（写作排版开启时）：直接写目标容器的内联样式，避免在主题单真源之外
 * 写 CSS 自定义属性（theme-contract 只允许 useTheme 维护主题变量）。
 */
function applyContentWidth(): void {
    if (typeof document === 'undefined') return
    const editor = document.getElementById('md-edit-component')
    if (!editor) return
    if (state.enabled && flags.writingTypography && !state.showPreview) {
        if (savedEditorWidth === null) savedEditorWidth = editor.style.width
        editor.style.width = `min(${state.contentWidth}px, 92vw)`
        editor.style.maxWidth = '100%'
        editor.style.margin = '0 auto'
    } else if (savedEditorWidth !== null) {
        editor.style.width = savedEditorWidth
        editor.style.maxWidth = ''
        editor.style.margin = ''
        savedEditorWidth = null
    }
}

/** 把写作模式 class 放到主界面根节点（CSS 作用域需要祖先选择器） */
function applyRootClass(enabled: boolean): void {
    if (typeof document === 'undefined') return
    const root = document.getElementById('editor-container')
    if (!root) return
    root.classList.toggle('writing-mode-active', enabled)
    root.classList.toggle('writing-typography-active', enabled && flags.writingTypography)
    root.classList.toggle('writing-toolbar-visible', enabled && state.showToolbar)
    root.classList.toggle('writing-preview-active', enabled && state.showPreview)
    applyContentWidth()
}

watch(
    () => state.enabled,
    (enabled) => {
        applyRootClass(enabled)
        if (enabled) {
            applyViewMode()
        } else {
            // 退出写作模式恢复默认「编辑 + 预览」布局
            sendViewMode('edit-preview-mode')
        }
    }
)

watch(
    () => [state.showToolbar, state.showPreview],
    () => applyRootClass(state.enabled)
)

// 设置页关闭「写作模式」时立即退出，避免隐藏的布局残留
watch(
    () => flags.writingMode,
    (enabled) => {
        if (!enabled && state.enabled) {
            updateWritingMode({ enabled: false })
        }
    },
    { immediate: true }
)

watch(
    () => [state.contentWidth, state.fontSize, flags.writingTypography],
    () => {
        if (!state.enabled) return
        const root = document.getElementById('editor-container')
        root?.classList.toggle('writing-typography-active', flags.writingTypography)
        applyContentWidth()
    }
)

watch(
    () => state.enabled,
    (enabled) => {
        if (enabled) syncDraft()
    }
)

onMounted(() => {
    document.addEventListener('keydown', handleWritingModeKeydown)
    applyRootClass(state.enabled && flags.writingMode)
    if (state.enabled && flags.writingMode) {
        applyViewMode()
    }
})

onBeforeUnmount(() => {
    document.removeEventListener('keydown', handleWritingModeKeydown)
    const root = document.getElementById('editor-container')
    root?.classList.remove('writing-mode-active')
    root?.classList.remove('writing-typography-active')
    const editor = document.getElementById('md-edit-component')
    if (editor && savedEditorWidth !== null) {
        editor.style.width = savedEditorWidth
        editor.style.maxWidth = ''
        editor.style.margin = ''
    }
    savedEditorWidth = null
})
</script>

<style scoped>
.writing-mode-host {
    position: fixed;
    top: 12px;
    right: 20px;
    /* 应用层写作模式层：相对阶梯令牌 --ui-z-writing-mode-app（1.5.6 P2-E：3000 → 100，
       恒低于对话框遮罩 110），保证写作模式上的弹窗始终可见。
       变量真源 UI_Z_INDEX_APP_BASE.writingMode。 */
    z-index: var(--ui-z-writing-mode-app);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    font-family: inherit;
}

.writing-toolbar,
.writing-settings {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border: 1px solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-lg, 10px);
    background: var(--ui-bg-elevated, var(--card-bg));
    color: var(--ui-text, var(--text-color));
    box-shadow: var(--ui-shadow-2);
    backdrop-filter: blur(8px);
}

.writing-toolbar-divider {
    width: 1px;
    height: 18px;
    background: var(--border-color);
}

.writing-exit,
.writing-chip,
.writing-reset {
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--text-color);
    font-size: 12px;
    line-height: 1;
    padding: 6px 10px;
    cursor: pointer;
}

.writing-exit {
    color: var(--accent-color);
    border-color: var(--accent-color);
}

.writing-chip:hover,
.writing-reset:hover {
    background: var(--hover-bg, rgb(127 127 127 / 10%));
}

.writing-chip.active {
    color: var(--accent-color);
    background: var(--accent-bg, rgb(118 75 162 / 12%));
}

.writing-goal {
    font-size: 12px;
    color: var(--secondary-text-color);
    white-space: nowrap;
}

.writing-settings {
    flex-wrap: wrap;
    max-width: 420px;
    justify-content: flex-end;
}

.writing-field {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--secondary-text-color);
}

.writing-field input[type='range'] {
    width: 92px;
}

.writing-field input[type='number'] {
    width: 72px;
    padding: 4px 6px;
    border: 1px solid var(--border-color);
    border-radius: 4px;
    background: var(--input-bg, transparent);
    color: var(--text-color);
}

.writing-field em {
    font-style: normal;
    min-width: 42px;
    text-align: right;
    color: var(--text-color);
}
</style>

<style>
/* 写作模式布局：只影响呈现，不改变 WorkSpace 内部状态；退出即恢复 */
/* 写作模式保留标题栏 / 菜单栏 / 左右侧边栏 / 资源管理器与主分隔条，
   只隐藏文件标签栏、编辑/预览分隔条、格式工具条与预览（可按需唤回）。 */
#editor-container.writing-mode-active #file-bar,
#editor-container.writing-mode-active #resizer-md,
#editor-container.writing-mode-active #md-edit-tools-bar,
#editor-container.writing-mode-active #md-preview {
    display: none !important;
}

/* 写作模式默认隐藏格式工具栏；控制条「工具栏」可临时唤回 */
#editor-container.writing-mode-active.writing-toolbar-visible #md-edit-tools-bar {
    display: flex !important;
}

/* 写作模式默认纯编辑；控制条「预览」开启后使用编辑+预览分屏 */
#editor-container.writing-mode-active.writing-preview-active #md-preview {
    display: flex !important;
    width: 42% !important;
    left: auto !important;
}

#editor-container.writing-mode-active.writing-preview-active #md-edit-component {
    width: 58% !important;
    max-width: none !important;
    margin: 0 !important;
}

#editor-container.writing-mode-active #workspace-area {
    padding: 0;
}

#editor-container.writing-mode-active #md-container {
    display: flex;
    justify-content: center;
    margin-right: 0 !important;
}

#editor-container.writing-mode-active.writing-typography-active #md-edit-component {
    max-width: 100%;
    margin: 0 auto;
}

#editor-container.writing-mode-active .status-bar {
    border-top: 1px solid var(--border-color);
}

/* 当前段落高亮：编辑器 decorations 注入的类 */
#editor-container.writing-mode-active .writing-paragraph-focus {
    background: var(--accent-bg, rgb(118 75 162 / 10%));
    border-radius: 3px;
}

/* ============================================================================
 * 视觉升级 P2 / T13：paper / hybrid 下的写作模式正文纸感版式
 *
 * ## 作用域
 * - 只在「写作模式 + 内容区材质 = paper」（data-style=paper | hybrid）时生效；
 *   glass / workbench 的内容区材质不是 paper，正文保持视觉升级前的默认版式；
 * - 只作用于 Markdown 预览正文（`.md-typeset`），**不触碰 Monaco**：编辑器主题仍由 57 套
 *   Monaco 主题独立决定，风格层只影响正文排版（DESIGN.md §6 / 方案 §5.1）。
 *
 * ## 令牌
 * 全部消费 `ui-style.css` 在 `[data-style='paper'|'hybrid']` 下声明的 `--ui-content-*`
 * 版式令牌（行高 1.75 / 段落 0.75em / 标题上 1.5em 下 0.5em / 引用条 3px accent-30% /
 * 代码块圆角 6 + 内边距 12 / 列表缩进 1.25em），组件内不写任何风格分支。
 * ========================================================================== */
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset {
    font-size: var(--ui-content-font-size, 16px);
    line-height: var(--ui-content-line-height, 1.75);
}

[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset p,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset p {
    margin: 0 0 var(--ui-content-paragraph-gap, 0.75em);
}

[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset h1,
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset h2,
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset h3,
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset h4,
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset h5,
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset h6,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset h1,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset h2,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset h3,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset h4,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset h5,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset h6 {
    margin-top: var(--ui-content-heading-gap-top, 1.5em);
    margin-bottom: var(--ui-content-heading-gap-bottom, 0.5em);
}

/* 引用条：3px accent-30%（方案 §4.7；颜色令牌由 accent 30% 派生） */
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset blockquote,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset blockquote {
    border-left-width: var(--ui-content-blockquote-width, 3px);
    border-left-style: solid;
    border-left-color: var(--ui-content-blockquote-color, var(--ui-focus-ring));
}

/* 代码块：圆角 6 + 内边距 12（行内 code 不受影响） */
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset pre,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset pre {
    border-radius: var(--ui-content-code-radius, 6px);
    padding: var(--ui-content-code-padding, 12px);
}

/* 列表缩进 1.25em（正文层级更清晰，不改变列表标记样式） */
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset ul,
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset ol,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset ul,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset ol {
    padding-left: var(--ui-content-list-indent, 1.25em);
}

/* 正文选区：accent-15% 令牌（纸感正文的选中态与 UI 统一） */
[data-style='paper'] #editor-container.writing-mode-active #md-preview .md-typeset ::selection,
[data-style='hybrid'] #editor-container.writing-mode-active #md-preview .md-typeset ::selection {
    background: var(--ui-selection);
}
</style>

<template>
    <div class="setting-panel">
        <div class="panel-header">
            <h3>
                {{ t('dialogRenderer.editorSetting.panelAppearanceTitle') }}
            </h3>
            <p>
                {{ t('dialogRenderer.editorSetting.panelAppearanceDesc') }}
            </p>
        </div>

        <!-- 1.5.7 设置菜单分类重组（方案 B）：编辑器主题（Monaco 配色）统一在
             「外观与主题」对话框的「编辑器主题」页签设置；本页签提供跳转按钮，
             避免两处主题入口造成配置分散。 -->
        <div class="settings-group">
            <div class="group-title">
                <span class="group-title-text">{{
                    t('dialogRenderer.editorSetting.labelEditorTheme')
                }}</span>
                <InfoTip :text="t('dialogRenderer.editorSetting.hintEditorThemeManaged')" />
            </div>
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.editorSetting.labelEditorTheme')
                }}</label>
                <button
                    type="button"
                    class="appearance-entry-btn"
                    data-testid="open-appearance-theme"
                    @click="emit('open-appearance-theme')"
                >
                    {{ t('dialogRenderer.editorSetting.labelOpenAppearanceTheme') }}
                </button>
            </div>
        </div>

        <div class="settings-group">
            <div class="group-title">
                {{ t('dialogRenderer.editorSetting.groupCursor') }}
            </div>
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.editorSetting.labelCursorStyle')
                }}</label>
                <select v-model="cursorStyle" class="setting-select">
                    <option value="line">
                        {{ t('dialogRenderer.editorSetting.cursorLine') }}
                    </option>
                    <option value="block">
                        {{ t('dialogRenderer.editorSetting.cursorBlock') }}
                    </option>
                    <option value="underline">
                        {{ t('dialogRenderer.editorSetting.cursorUnderline') }}
                    </option>
                    <option value="blink">
                        {{ t('dialogRenderer.editorSetting.cursorBlink') }}
                    </option>
                </select>
            </div>
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.editorSetting.labelCursorWidth')
                }}</label>
                <input
                    v-model.number="cursorWidth"
                    type="range"
                    class="setting-range"
                    min="1"
                    max="5"
                />
            </div>
        </div>

        <div class="settings-group">
            <div class="group-title">
                {{ t('dialogRenderer.editorSetting.groupFont') }}
            </div>
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.editorSetting.labelFontSize')
                }}</label>
                <input
                    v-model.number="fontSize"
                    type="number"
                    class="setting-input"
                    min="10"
                    max="24"
                />
            </div>
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.editorSetting.labelLineHeight')
                }}</label>
                <input
                    v-model.number="lineHeight"
                    type="number"
                    class="setting-input"
                    min="1"
                    max="3"
                    step="0.1"
                />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 外观设置页签（设置对话框二期拆分；原 EditorSettingDialog.vue 的 activePanel === 'appearance' 区段）
 *
 * 契约：props.settings 为壳层共享草稿（只读），字段修改经 emit('update', 补丁) 上报。
 */
import { t } from '../../../../common/i18n'
import InfoTip from '../../../common/InfoTip.vue'
import type { EditorDialogSettings } from './model'
import { usePanelFields } from './panel-model'

const props = defineProps<{ settings: EditorDialogSettings }>()
const emit = defineEmits<{
    (e: 'update', patch: Partial<EditorDialogSettings>): void
    /** 1.5.7：请求壳层关闭本对话框并打开「外观与主题」的「编辑器主题」页签 */
    (e: 'open-appearance-theme'): void
}>()

const field = usePanelFields(
    () => props.settings,
    (patch) => emit('update', patch)
)

const cursorStyle = field('cursorStyle')
const cursorWidth = field('cursorWidth')
const fontSize = field('fontSize')
const lineHeight = field('lineHeight')
</script>

<style scoped>
/* 公共样式（面板标题/分组/行/输入控件）见 settings-panel.css；本页签专有样式如下。 */
@import './settings-panel.css';

/* 1.5.7 设置菜单分类重组：分组标题同行展示解释性 ⓘ（与设置类对话框口径一致） */
.group-title {
    display: flex;
    align-items: center;
    gap: 6px;
}

.group-title-text {
    min-width: 0;
}

/* 1.5.7：打开「外观与主题 → 编辑器主题」的跳转按钮（次要操作按钮视觉） */
.appearance-entry-btn {
    padding: 8px 16px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--card-bg);
    color: var(--text-color);
    font-size: 13px;
    cursor: pointer;
    transition: all 0.2s;
}

.appearance-entry-btn:hover {
    border-color: var(--accent-color);
    color: var(--accent-color);
}
</style>

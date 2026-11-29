<template>
    <div class="panel">
        <div class="panel-header">
            <h3>{{ t('dialogRenderer.themeSetting.panelFontTitle') }}</h3>
            <p>{{ t('dialogRenderer.themeSetting.panelFontDesc') }}</p>
        </div>

        <!-- 界面字体（system 配置字段，保存后由主进程重新注入字体 CSS）；
             1.5.7 设置菜单分类重组：由系统设置「外观设置」页签迁移而来，字段不变。 -->
        <div class="settings-group">
            <div class="group-title">
                <span class="group-title-text">{{
                    t('dialogRenderer.themeSetting.groupUiFont')
                }}</span>
            </div>
            <div class="setting-group">
                <label class="setting-label">{{
                    t('dialogRenderer.systemSetting.labelSystemFont')
                }}</label>
                <select
                    :value="systemFontFamily"
                    class="setting-select"
                    data-testid="system-font-select"
                    @change="handleSystemFontFamilyChange"
                >
                    <option v-for="option in fontOptions" :key="option.value" :value="option.value">
                        {{ option.labelKey ? t(option.labelKey) : option.label }}
                    </option>
                </select>
            </div>
            <div class="setting-group">
                <label class="setting-label">{{
                    t('dialogRenderer.systemSetting.labelFontSize')
                }}</label>
                <input
                    :value="systemFontSize"
                    type="number"
                    class="setting-input"
                    min="12"
                    max="20"
                    data-testid="system-font-size"
                    @input="handleSystemFontSizeInput"
                />
            </div>
        </div>

        <!-- 编辑器 / 预览字体（既有字体设置页签内容；仅本次会话内生效，不参与配置保存） -->
        <div class="settings-group">
            <div class="group-title">
                <span class="group-title-text">{{
                    t('dialogRenderer.themeSetting.groupEditorFont')
                }}</span>
            </div>
            <div class="setting-group">
                <label class="setting-label">{{
                    t('dialogRenderer.themeSetting.labelEditorFont')
                }}</label>
                <select v-model="editorFont" class="setting-select">
                    <option v-for="font in EDITOR_FONT_OPTIONS" :key="font" :value="font">
                        {{ font }}
                    </option>
                </select>
            </div>

            <div class="setting-group">
                <label class="setting-label">{{
                    t('dialogRenderer.themeSetting.labelPreviewFont')
                }}</label>
                <select v-model="previewFont" class="setting-select">
                    <option v-for="font in PREVIEW_FONT_OPTIONS" :key="font" :value="font">
                        {{ font }}
                    </option>
                </select>
            </div>

            <div class="setting-group">
                <label class="setting-label">{{
                    t('dialogRenderer.themeSetting.labelEditorFontSize')
                }}</label>
                <input v-model="fontSize" type="number" class="setting-input" min="10" max="32" />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 字体设置页签（设置对话框二期拆分；1.5.7 设置菜单分类重组后扩展）。
 *
 * 契约：
 * - props.fonts 为壳层 composable 持有的编辑器/预览字体草稿（只读），字段修改经
 *   emit('update', 补丁) 上报；该部分字体草稿不参与配置保存（与拆分前一致）；
 * - props.systemFontFamily / props.systemFontSize 为 system 配置中的界面字体字段
 *   （迁移自系统设置外观页签），修改经 emit('update-system', 补丁) 上报，由壳层
 *   composable 即时预览并在保存时写入 system 配置；
 * - 两类字体在同一页签分组展示（界面字体 / 编辑器与预览字体），避免两个「字体设置」入口。
 */
import { computed } from 'vue'
import { t } from '../../../../common/i18n'
import {
    EDITOR_FONT_OPTIONS,
    PREVIEW_FONT_OPTIONS,
    SYSTEM_FONT_OPTIONS,
    type ThemeFontSettings
} from './model'

const props = defineProps<{
    /** 编辑器/预览字体草稿（壳层唯一数据源） */
    fonts: ThemeFontSettings
    /** 界面字体族（system 配置字段） */
    systemFontFamily: string
    /** 界面字号（system 配置字段） */
    systemFontSize: number
}>()

const emit = defineEmits<{
    (e: 'update', patch: Partial<ThemeFontSettings>): void
    (e: 'update-system', patch: { fontFamily?: string; fontSize?: number }): void
}>()

/** 界面字体下拉选项（默认项 + 4 个常用字体；技术字体名保留原文） */
const fontOptions = SYSTEM_FONT_OPTIONS

const editorFont = computed<string>({
    get: () => props.fonts.editorFont,
    set: (value) => emit('update', { editorFont: value })
})
const previewFont = computed<string>({
    get: () => props.fonts.previewFont,
    set: (value) => emit('update', { previewFont: value })
})
const fontSize = computed<number>({
    get: () => props.fonts.fontSize,
    set: (value) => emit('update', { fontSize: value })
})

/** 界面字体族选择（原始 change 事件取值，避免类型收窄问题） */
function handleSystemFontFamilyChange(event: Event): void {
    const target = event.target as HTMLSelectElement | null
    if (!target) return
    emit('update-system', { fontFamily: target.value })
}

/** 界面字号输入（v-model.number 语义：空值/非法值回退当前草稿值） */
function handleSystemFontSizeInput(event: Event): void {
    const target = event.target as HTMLInputElement | null
    if (!target) return
    const parsed = Number(target.value)
    emit('update-system', {
        fontSize: Number.isFinite(parsed) && parsed > 0 ? parsed : props.systemFontSize
    })
}
</script>

<style scoped>
/* 字体设置项公共样式（.panel-header / .settings-group / .setting-group / .setting-label /
   .setting-select / .setting-input）见 settings-panel.css。 */
@import './settings-panel.css';
</style>

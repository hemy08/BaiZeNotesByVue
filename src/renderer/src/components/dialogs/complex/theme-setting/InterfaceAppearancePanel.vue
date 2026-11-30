<template>
    <div class="panel">
        <div class="panel-header">
            <h3>{{ t('dialogRenderer.themeSetting.panelInterfaceTitle') }}</h3>
            <p>{{ t('dialogRenderer.themeSetting.panelInterfaceDesc') }}</p>
        </div>

        <div class="settings-group">
            <div class="group-title">
                <span class="group-title-text">{{
                    t('dialogRenderer.systemSetting.groupUiAppearance')
                }}</span>
                <!-- 1.5.6 UI 简洁化（迁移前口径保留）：风格/密度默认值与玻璃降级长说明 → ⓘ 悬停提示 -->
                <InfoTip :text="t('dialogRenderer.systemSetting.hintUiAppearance')" />
            </div>
            <!-- 视觉升级（P0）：三项外观配置默认 workbench + default = 升级前现状，
                 用户主动切换后才改变材质/密度；glass 标注实验性（小面积模糊，性能提示）。
                 1.5.7 设置菜单分类重组：本页签内容迁移自系统设置「外观设置」页签，
                 数据仍写入 system 配置（保存后即时生效，取消可回滚）。 -->
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.systemSetting.labelUiStyle')
                }}</label>
                <select v-model="uiStyle" class="setting-select" data-testid="ui-style-select">
                    <option value="paper">
                        {{ t('dialogRenderer.systemSetting.uiStylePaper') }}
                    </option>
                    <option value="glass">
                        {{ t('dialogRenderer.systemSetting.uiStyleGlass') }}
                    </option>
                    <option value="workbench">
                        {{ t('dialogRenderer.systemSetting.uiStyleWorkbench') }}
                    </option>
                    <option value="hybrid">
                        {{ t('dialogRenderer.systemSetting.uiStyleHybrid') }}
                    </option>
                </select>
            </div>
            <div class="setting-row">
                <label class="setting-label">{{
                    t('dialogRenderer.systemSetting.labelUiDensity')
                }}</label>
                <select v-model="uiDensity" class="setting-select" data-testid="ui-density-select">
                    <option value="compact">
                        {{ t('dialogRenderer.systemSetting.uiDensityCompact') }}
                    </option>
                    <option value="default">
                        {{ t('dialogRenderer.systemSetting.uiDensityDefault') }}
                    </option>
                    <option value="spacious">
                        {{ t('dialogRenderer.systemSetting.uiDensitySpacious') }}
                    </option>
                </select>
            </div>
            <div class="setting-row">
                <div class="setting-label-group">
                    <label class="setting-label">{{
                        t('dialogRenderer.systemSetting.labelReduceTransparency')
                    }}</label>
                    <!-- 1.5.6 UI 简洁化：减少透明效果的行为解释 → ⓘ 悬停提示 -->
                    <InfoTip :text="t('dialogRenderer.systemSetting.hintReduceTransparency')" />
                </div>
                <UiSwitch
                    v-model="uiReduceTransparency"
                    native
                    class="setting-checkbox"
                    data-testid="ui-reduce-transparency"
                />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 界面风格与密度页签（1.5.7 设置菜单分类重组，方案 B）。
 *
 * 内容迁移自系统设置对话框「外观设置」页签的「界面风格与密度」分组：
 * 界面风格（4 种）× 界面密度（3 种）+ 减少透明效果。
 * 字段真源仍是 main 的 system 配置（AppearanceSystemSettings），本页签只做展示 +
 * emit('update', 补丁)；草稿、即时预览（data-* 属性）与取消回滚由壳层 composable 负责。
 *
 * 契约：props.settings 为壳层共享外观草稿（只读视图），字段修改经 emit('update', patch) 上报。
 */
import { computed } from 'vue'
import { t } from '../../../../common/i18n'
import UiSwitch from '../../../common/ui/form/UiSwitch.vue'
import InfoTip from '../../../common/InfoTip.vue'
import type { AppearanceSystemSettings } from './model'

const props = defineProps<{
    /** 外观草稿（壳层唯一数据源） */
    settings: AppearanceSystemSettings
}>()

const emit = defineEmits<{
    (e: 'update', patch: Partial<AppearanceSystemSettings>): void
}>()

function update(patch: Partial<AppearanceSystemSettings>): void {
    emit('update', patch)
}

/** v-model 桥：读取壳层草稿，写入走 emit（子组件不直接修改 props） */
const uiStyle = computed<AppearanceSystemSettings['uiStyle']>({
    get: () => props.settings.uiStyle,
    set: (value) => update({ uiStyle: value })
})
const uiDensity = computed<AppearanceSystemSettings['uiDensity']>({
    get: () => props.settings.uiDensity,
    set: (value) => update({ uiDensity: value })
})
const uiReduceTransparency = computed<boolean>({
    get: () => props.settings.uiReduceTransparency,
    set: (value) => update({ uiReduceTransparency: value })
})
</script>

<style scoped>
/* 页签容器/分组/设置行/输入控件公共样式见 settings-panel.css。 */
@import './settings-panel.css';
</style>

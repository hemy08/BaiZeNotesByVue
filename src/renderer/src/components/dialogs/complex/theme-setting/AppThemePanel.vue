<template>
    <div class="panel">
        <!-- 1.5.7 设置菜单分类重组（方案 B）：应用主题收口到本对话框后，
             原系统设置外观页签的「使用系统主题」开关随应用主题一起迁移到本页签顶部。
             语义（批次 B #7）：开启后应用主题跟随系统深浅色自动切换；手动选择下方主题
             会自动关闭本开关（主进程写 theme 配置时的既有互斥逻辑）。
             开关值由壳层外观草稿持有，保存时随 system 配置写入；取消回滚。 -->
        <div class="app-theme-toolbar">
            <label class="app-theme-toggle">
                <UiSwitch
                    :model-value="useSystemTheme"
                    native
                    class="app-theme-toggle-input"
                    data-testid="use-system-theme"
                    @change="handleToggleUseSystemTheme"
                />
                <span class="app-theme-toggle-label">
                    {{ t('dialogRenderer.systemSetting.labelUseSystemTheme') }}
                </span>
            </label>
            <!-- 1.5.6 UI 简洁化：跟随系统与手动选主题互斥的语义说明 → ⓘ 悬停提示 -->
            <InfoTip :text="t('dialogRenderer.systemSetting.hintUseSystemTheme')" />
        </div>

        <!-- P2 功能错误处理修复：主题列表加载失败不再显示空白面板——显示错误文案与「重试」
             按钮（重试由壳层重新调用 loadThemes）；加载中显示加载态；加载成功但列表为空时
             显示可重试的空态提示。 -->
        <div v-if="errorMessage" class="panel-state panel-state-error" role="alert">
            <p class="panel-state-text">{{ errorMessage }}</p>
            <button type="button" class="panel-retry-btn" @click="emit('retry')">
                {{ t('dialogRenderer.common.retry') }}
            </button>
        </div>
        <div v-else-if="loading" class="panel-state panel-state-loading" role="status">
            {{ t('dialogRenderer.common.loading') }}
        </div>
        <div v-else-if="isEmpty" class="panel-state panel-state-empty">
            <p class="panel-state-text">{{ t('dialogRenderer.themeSetting.emptyState') }}</p>
            <button type="button" class="panel-retry-btn" @click="emit('retry')">
                {{ t('dialogRenderer.common.retry') }}
            </button>
        </div>
        <div v-else class="theme-list">
            <div v-for="category in categories" :key="category.nameKey" class="theme-category">
                <h3 class="category-title">
                    {{ t(category.nameKey) }}
                </h3>
                <div class="theme-grid">
                    <ThemePreviewCard
                        v-for="theme in category.themes"
                        :key="theme.type"
                        :selected="currentTheme === theme.type"
                        :is-new="theme.type === 'chengzhi' || theme.type === 'chengzhi-dark'"
                        :name="getThemeDisplayName(theme)"
                        :description="getThemeDisplayDesc(theme)"
                        :preview-style="getThemePreviewStyle(theme)"
                        :title-bar-style="getThemeTitleBarStyle(theme)"
                        :sidebar-style="getThemeSidebarStyle(theme)"
                        :lines="getThemePreviewLines(theme)"
                        :color-dots="getThemeColorDots(theme)"
                        @select="emit('select', theme.type)"
                    />
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * 应用主题页签（设置对话框二期拆分；原 ThemeSettingDialog.vue 的 activePanel === 'app-theme' 区段）
 *
 * 契约：props.categories 为壳层 composable 按 THEME_GROUPS 生成的分组（只读），
 * currentTheme 为当前选中主题 type；点击卡片只 emit('select', themeType)，
 * 由壳层更新草稿并立即 emit('change')（与拆分前 selectTheme 的即时应用链路一致）。
 *
 * P2 功能错误处理修复（F-04）：新增 loading / errorMessage 两个只读状态——
 * - loading：壳层 loadThemes 进行中，显示加载态（避免首开空白）；
 * - errorMessage 非空：加载失败，显示错误文案 + 「重试」按钮（emit('retry')）；
 * - 加载成功但 3 组均无主题：显示空态提示 + 「重试」按钮；
 * 三者都不改变原有卡片渲染/选择契约。
 */
import { computed } from 'vue'
import { t } from '../../../../common/i18n'
import UiSwitch from '../../../common/ui/form/UiSwitch.vue'
import InfoTip from '../../../common/InfoTip.vue'
import ThemePreviewCard from './ThemePreviewCard.vue'
import {
    getThemeColorDots,
    getThemeDisplayDesc,
    getThemeDisplayName,
    getThemePreviewLines,
    getThemePreviewStyle,
    getThemeSidebarStyle,
    getThemeTitleBarStyle,
    type ThemeCategory
} from './model'

const props = withDefaults(
    defineProps<{
        /** 应用主题分组（THEME_GROUPS 生成） */
        categories: ThemeCategory[]
        /** 当前选中应用主题 type */
        currentTheme: string
        /** 主题列表是否加载中（可选，默认 false；壳层 loadThemes 期间为 true） */
        loading?: boolean
        /** 加载失败文案（可选，默认空串 = 无错误；非空时显示错误态 + 重试） */
        errorMessage?: string
        /** 是否跟随系统主题（原系统设置外观页签开关；可选，默认 false） */
        useSystemTheme?: boolean
    }>(),
    { loading: false, errorMessage: '', useSystemTheme: false }
)

const emit = defineEmits<{
    (e: 'select', themeType: string): void
    (e: 'retry'): void
    (e: 'toggle-use-system-theme', value: boolean): void
}>()

/** 加载成功但 3 个分组均无主题（主进程返回空列表/全部为未知主题）→ 空态提示 */
const isEmpty = computed(() => props.categories.every((category) => category.themes.length === 0))

/** 跟随系统主题开关：只上报新值，草稿由壳层唯一持有（与编辑器主题开关同口径） */
function handleToggleUseSystemTheme(event: Event): void {
    const target = event.target as HTMLInputElement | null
    emit('toggle-use-system-theme', Boolean(target?.checked))
}
</script>

<style scoped>
/* 页签容器/分组/网格公共样式见 settings-panel.css；卡片样式见 ThemePreviewCard.vue。 */
@import './settings-panel.css';

/* 1.5.7 设置菜单分类重组：「使用系统主题」开关区（迁移自系统设置外观页签），
   与编辑器主题页签的开关区同一视觉口径（边框 + 卡片底 + 单行 label + ⓘ）。 */
.app-theme-toolbar {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
    padding: 10px 14px;
    border: 1px solid var(--theme-border-color);
    border-radius: 8px;
    background: var(--theme-card-background);
}

.app-theme-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    color: var(--theme-text-color);
}

.app-theme-toggle-input {
    width: 16px;
    height: 16px;
    margin: 0;
    cursor: pointer;
    accent-color: var(--theme-accent-color);
}
</style>

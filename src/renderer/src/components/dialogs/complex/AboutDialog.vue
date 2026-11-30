<template>
    <!--
        1.5.7 设置菜单分类重组（方案 B）：「设置 → 关于」独立对话框。

        外壳沿用 C-3 迁移口径（regular 40px 标题栏 + rounded 关闭按钮 + 900 系列对话框的
        标题 16px/600、关闭按钮 18px + Electron no-drag、底栏 15px 24px / gap 12px），
        尺寸按内容收敛为 560×480（简洁信息卡，不强制与设置类对话框同高）。

        内容分四块（自上而下）：
        1. 应用名 / 版本（版本来自 window.api.app.getVersion()，即 IPC.SYSTEM.APP_VERSION）；
        2. 运行环境：Electron / Chromium / Node.js（同上接口，preload 自 1.5.x 起不再暴露
           `process`，故不读 window.electron.process.versions）；
        3. 开源许可：MIT License（真源为仓库根 LICENSE）+ 版权声明；
        4. 外部链接：项目主页 / 检查更新（GitHub Releases）/ 查看许可（仓库 LICENSE）。
        链接地址集中在 `./about-dialog-info.ts` 常量，模板不内联 URL。
    -->
    <BaseDialog
        :visible="visible"
        :title="t('dialogRenderer.about.title')"
        title-bar-variant="regular"
        close-button-variant="rounded"
        width-size="form"
        :container-style="containerStyle"
        :title-bar-style="titleBarStyle"
        :title-text-style="titleTextStyle"
        :close-button-style="closeButtonStyle"
        :footer-style="footerStyle"
        @close="handleClose"
    >
        <div class="about-body">
            <div class="about-hero">
                <div class="about-logo" aria-hidden="true">白泽</div>
                <div class="about-hero-text">
                    <h2 class="about-app-name">{{ t('dialogRenderer.about.appName') }}</h2>
                    <!-- 版本号：读取失败时展示 —（并给出可重试提示），不伪造版本 -->
                    <p class="about-version" data-testid="about-app-version">{{ versionText }}</p>
                    <p class="about-desc">
                        {{ t('dialogRenderer.about.projectDescription') }}
                    </p>
                </div>
            </div>

            <section class="about-card" :aria-label="t('dialogRenderer.about.runtimeTitle')">
                <h3 class="about-card-title">{{ t('dialogRenderer.about.runtimeTitle') }}</h3>
                <div class="about-row">
                    <span class="about-row-label">Electron</span>
                    <span class="about-row-value" data-testid="about-electron-version">{{
                        runtimeVersions.electron
                    }}</span>
                </div>
                <div class="about-row">
                    <span class="about-row-label">Chromium</span>
                    <span class="about-row-value" data-testid="about-chromium-version">{{
                        runtimeVersions.chromium
                    }}</span>
                </div>
                <div class="about-row">
                    <span class="about-row-label">Node.js</span>
                    <span class="about-row-value" data-testid="about-node-version">{{
                        runtimeVersions.node
                    }}</span>
                </div>
            </section>

            <section class="about-card" :aria-label="t('dialogRenderer.about.licenseTitle')">
                <h3 class="about-card-title">{{ t('dialogRenderer.about.licenseTitle') }}</h3>
                <p class="about-license-name">{{ licenseName }}</p>
                <p class="about-license-text">{{ t('dialogRenderer.about.licenseText') }}</p>
                <p class="about-license-copyright">
                    {{ t('dialogRenderer.about.licenseCopyright') }}
                </p>
            </section>

            <div class="about-links">
                <a
                    href="#"
                    class="about-link about-link-project"
                    data-testid="about-link-project"
                    @click.prevent="openProjectHome"
                    >{{ t('dialogRenderer.about.projectHome') }}</a
                >
                <a
                    href="#"
                    class="about-link about-link-updates"
                    data-testid="about-link-updates"
                    @click.prevent="openUpdates"
                    >{{ t('dialogRenderer.about.checkUpdates') }}</a
                >
                <a
                    href="#"
                    class="about-link about-link-license"
                    data-testid="about-link-license"
                    @click.prevent="openLicense"
                    >{{ t('dialogRenderer.about.viewLicense') }}</a
                >
            </div>

            <p v-if="versionError" class="about-error" role="status">{{ versionError }}</p>
        </div>

        <template #footer>
            <button
                type="button"
                class="dialog-btn dialog-btn--primary btn btn-close"
                @click="handleClose"
            >
                {{ t('common.close') }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 关于对话框（1.5.7 设置菜单分类重组方案 B 新增）。
 *
 * 对外契约：props `visible`；emits `close`（与其它受控对话框一致，显隐真源为
 * `./about-dialog-state.ts` 的模块单例，菜单动作 `menu-actions.ts` 只切该状态，
 * 宿主 `BaiZeNotes.vue` 只挂载并绑定 `visible`）。
 *
 * 版本信息来源：`window.api.app.getVersion()`（preload 暴露的 IPC.SYSTEM.APP_VERSION
 * 封装，形状见 shared/types/ipc.ts 的 AppVersionInfo）。**不使用**
 * `window.electron.process.versions`：1.5.x 起 preload 已移除 process 等 toolkit 成员
 * （安全收敛），渲染层无 process 版本可读；AppVersionInfo 已提供 Electron/Chromium/Node
 * 三项运行时版本，与「帮助 → 关于白泽笔记」既有对话框同源。
 *
 * 失败处理：读取失败时版本显示「—」并内联提示可重试（非阻断，不弹错误对话框）；
 * 重新打开会再次读取（watch immediate + visible false→true）。
 */
import { computed, reactive, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
// 第 2 批契约重构：版本信息返回结构统一引用 shared AppVersionInfo
//（与主进程 SYSTEM.APP_VERSION handler、preload index.d.ts 同一契约）
import type { AppVersionInfo } from '../../../../../shared/types'
import { t } from '../../../common/i18n'
import { logger } from '../../../common/logger'
import BaseDialog from '../BaseDialog.vue'
import {
    ABOUT_LICENSE_NAME,
    ABOUT_LICENSE_URL,
    ABOUT_PROJECT_HOME_URL,
    ABOUT_RELEASES_URL,
    openAboutLink
} from './about-dialog-info'

interface Props {
    visible: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
    (e: 'close'): void
}>()

/** Electron 专有内联样式：BaseDialog 的 DialogStyleProperties 未导出，按同构方式在
 *  Vue CSSProperties 上补充 -webkit-app-region（不引入 any）。 */
interface DialogStyleOverrides extends CSSProperties {
    WebkitAppRegion?: 'drag' | 'no-drag'
}

// 内容收敛尺寸：560 宽 × 480 高（信息卡 + 链接 + 底部关闭按钮，无滚动）。
const containerStyle: CSSProperties = { height: '480px' }
// 标题栏不随内容压缩（容器固定高，显式 flex-shrink: 0 保持布局稳定）。
const titleBarStyle: CSSProperties = { flexShrink: 0 }
// 标题 16px/600（regular 变体默认 14px/500，与设置类对话框一致）。
const titleTextStyle: CSSProperties = { fontSize: '16px', fontWeight: '600' }
// 关闭按钮 18px 图标（rounded 变体默认 16px），并声明 Electron no-drag 保持可点击。
const closeButtonStyle: DialogStyleOverrides = {
    fontSize: '18px',
    WebkitAppRegion: 'no-drag'
}
// 底栏内边距 15px 24px、按钮间距 12px 且不随内容压缩（与设置类对话框一致）。
const footerStyle: CSSProperties = {
    padding: '15px 24px',
    gap: '12px',
    flexShrink: 0
}

/** 开源许可名称（真源：仓库根 LICENSE；此处来自 about-dialog-info 常量） */
const licenseName = ABOUT_LICENSE_NAME

/** 应用版本（空串 = 尚未读取/读取失败） */
const appVersion = ref('')
/** 运行时版本（读取失败/缺失时展示 —） */
const runtimeVersions = reactive({
    electron: '—',
    chromium: '—',
    node: '—'
})
/** 版本读取失败提示（空串 = 无错误） */
const versionError = ref('')

/** 版本展示文案：读到版本加 v 前缀；未读到时展示 —（不伪造版本号） */
const versionText = computed(() => (appVersion.value ? `v${appVersion.value}` : '—'))

/**
 * 读取版本信息（打开时调用；读取失败保持 — 并给出内联提示）。
 * 每次打开重新读取：主进程升级/热更新后无需重启渲染层即可看到新版本。
 */
async function loadVersionInfo(): Promise<void> {
    versionError.value = ''
    try {
        const getVersion = window.api?.app?.getVersion
        if (typeof getVersion !== 'function') {
            throw new Error('window.api.app.getVersion 不可用')
        }
        const info: AppVersionInfo = await getVersion()
        appVersion.value = info?.appVersion ?? ''
        runtimeVersions.electron = info?.electronVersion ? `v${info.electronVersion}` : '—'
        runtimeVersions.chromium = info?.chromeVersion ? `v${info.chromeVersion}` : '—'
        runtimeVersions.node = info?.nodeVersion ? `v${info.nodeVersion}` : '—'
        if (!info?.appVersion) {
            versionError.value = t('dialogRenderer.about.versionUnavailable')
        }
    } catch (error) {
        logger.error('读取应用版本信息失败:', error)
        appVersion.value = ''
        runtimeVersions.electron = '—'
        runtimeVersions.chromium = '—'
        runtimeVersions.node = '—'
        versionError.value = t('dialogRenderer.about.versionUnavailable')
    }
}

// 打开时（含首次挂载即 visible=true 的懒加载场景）读取版本信息；失败可重开重试。
watch(
    () => props.visible,
    (newVisible) => {
        if (newVisible) {
            void loadVersionInfo()
        }
    },
    { immediate: true }
)

/** 项目主页（外链地址来自常量，禁止模板内联 URL） */
function openProjectHome(): void {
    openAboutLink(ABOUT_PROJECT_HOME_URL)
}

/** 检查更新：打开 GitHub Releases 页（不在渲染层伪造更新检测结果） */
function openUpdates(): void {
    openAboutLink(ABOUT_RELEASES_URL)
}

/** 查看许可：打开仓库根 LICENSE 文件 */
function openLicense(): void {
    openAboutLink(ABOUT_LICENSE_URL)
}

/** 关闭（右上角 × / Esc / 遮罩点击 / 底栏关闭按钮统一经 BaseDialog → 本函数） */
function handleClose(): void {
    emit('close')
}
</script>

<style scoped>
/* 正文容器：flex 纵向排列信息卡与链接区；内容不滚动（480 高度内可完整展示）。 */
.about-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px 24px;
    overflow-y: auto;
}

/* 顶部应用信息：品牌图标 + 名称/版本/简介 */
.about-hero {
    display: flex;
    align-items: center;
    gap: 16px;
}

.about-logo {
    flex-shrink: 0;
    width: 64px;
    height: 64px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 16px;
    background: var(--theme-title-bar-gradient);
    /* 渐变标题栏上的文字：复用主题按钮文字色（浅色主题下为白色），不引入硬编码色值 */
    color: var(--theme-button-text-color);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 1px;
}

.about-hero-text {
    min-width: 0;
}

.about-app-name {
    margin: 0 0 4px;
    font-size: 18px;
    font-weight: 600;
    color: var(--theme-text-color);
}

.about-version {
    margin: 0 0 6px;
    font-size: 13px;
    color: var(--theme-secondary-text-color);
}

.about-desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--theme-secondary-text-color);
}

/* 信息卡：运行环境 / 开源许可 */
.about-card {
    padding: 12px 16px;
    border: 1px solid var(--theme-border-color);
    border-radius: 8px;
    background: var(--theme-card-background);
}

.about-card-title {
    margin: 0 0 10px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--theme-border-color);
    font-size: 13px;
    font-weight: 600;
    color: var(--theme-accent-color);
}

.about-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 3px 0;
    font-size: 12px;
}

.about-row-label {
    color: var(--theme-secondary-text-color);
}

.about-row-value {
    color: var(--theme-text-color);
    font-weight: 500;
}

.about-license-name {
    margin: 0 0 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--theme-text-color);
}

.about-license-text {
    margin: 0 0 6px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--theme-secondary-text-color);
}

.about-license-copyright {
    margin: 0;
    font-size: 12px;
    color: var(--theme-secondary-text-color);
}

/* 外链区：三个链接等距横排（窄窗口自动换行） */
.about-links {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 20px;
}

.about-link {
    font-size: 13px;
    color: var(--theme-accent-color);
    text-decoration: none;
}

.about-link:hover,
.about-link:focus-visible {
    text-decoration: underline;
}

/* 版本读取失败的内联提示（非阻断） */
.about-error {
    margin: 0;
    font-size: 12px;
    color: var(--theme-accent-color);
}
</style>

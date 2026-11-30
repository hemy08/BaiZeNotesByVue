<template>
    <div
        ref="menuBarRef"
        class="menu-bar"
        :class="{ 'menu-bar--alt-active': altActivated }"
        role="menubar"
        aria-orientation="horizontal"
        :aria-label="menubarAriaLabel"
        @mouseleave="handleMenuBarLeave"
        @keydown="handleMenubarKeydown"
        @focusout="handleMenubarFocusOut"
    >
        <!--
            顶层菜单项（视觉升级 P1-B2 / T7）：
            - 用 button 承载 role=menuitem（原生可聚焦、可被读屏识别），roving tabindex 保证
              Tab 进出菜单栏只占一个焦点位；
            - aria-haspopup/aria-expanded 表达下拉展开状态；菜单数据与动作分发机制不变
              （MENU-01~13：只消费 labelKey + menuAction，不在组件内解析动作）。
        -->
        <button
            v-for="(menu, index) in menuData"
            :key="index"
            type="button"
            class="menu-item"
            :class="{ active: activeMenu === index }"
            role="menuitem"
            :aria-haspopup="hasSubmenu(menu) ? 'true' : undefined"
            :aria-expanded="
                hasSubmenu(menu) ? (activeMenu === index ? 'true' : 'false') : undefined
            "
            :aria-keyshortcuts="menu.accessKey ? `Alt+${menu.accessKey}` : undefined"
            :data-mnemonic="menu.accessKey || undefined"
            :tabindex="focusedMenuIndex === index ? 0 : -1"
            :data-menu-index="index"
            @click="toggleMenu(index)"
            @mouseenter="handleMenuEnter(index)"
            @focus="handleMenuFocus(index)"
        >
            <span class="menu-label">{{ menu.labelKey ? t(menu.labelKey) : menu.label }}</span>
        </button>

        <!--
            1.5.7 体验修正（用户反馈批次 A6）：编辑视图三态切换 + 传统 / LLM Wiki 模式快速
            切换从编辑工具条迁移到菜单栏右侧（用户截图要求：放在菜单栏右侧，而不是编辑器
            工具栏右侧）。契约与迁移前保持一致：
            - 纯图标按钮（内联 SVG / currentColor / 24 网格 stroke 1.5），DOM id 与
              data-* 契约不变（#workspace-view-mode-toggle、#llm-workspace-mode-toggle）；
            - 两模式常显；不参与菜单栏 roving tabindex 与 Alt 字母助记符（Tab 可达、
              Enter/Space 走原生按钮激活）；
            - @keydown.stop 隔离菜单栏键盘导航：按钮上的方向键 / Home / End / Esc 不冒泡到
              根节点，不会移动菜单焦点或展开下拉（根处理器同时只响应 .menu-item 目标）。
        -->
        <div class="menu-bar-actions" data-menu-bar-actions @keydown.stop>
            <!-- 编辑 / 预览 / 分屏：三个独立按钮，状态真源为 workspace-layout 的 viewMode
                 （与「视图」菜单 F9/F10/F11 共用）。#workspace-view-mode-toggle 作为分组容器保留，
                 兼容旧测试/自动化对 id 与 data-* 的定位。 -->
            <div
                id="workspace-view-mode-toggle"
                class="menu-bar-view-modes"
                role="group"
                data-workspace-view-mode-toggle="true"
                :data-view-mode="currentViewMode"
                :aria-label="viewModeToggleLabel"
                @click.self="cycleWorkspaceViewMode"
            >
                <button
                    v-for="mode in VIEW_MODE_OPTIONS"
                    :id="`workspace-view-mode-${mode.value}`"
                    :key="mode.value"
                    type="button"
                    class="menu-bar-action view-mode-btn"
                    :class="{ on: currentViewMode === mode.value }"
                    :data-view-mode="mode.value"
                    :title="t(mode.actionKey)"
                    :aria-label="t(mode.actionKey)"
                    :aria-pressed="currentViewMode === mode.value"
                    @click="setWorkspaceViewMode(mode.value)"
                >
                    <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                        focusable="false"
                    >
                        <template v-if="mode.value === 'edit'">
                            <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
                            <path d="M13.5 6.5l4 4" />
                        </template>
                        <template v-else-if="mode.value === 'preview'">
                            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
                            <circle cx="12" cy="12" r="3" />
                        </template>
                        <template v-else>
                            <rect x="3" y="4" width="18" height="16" rx="2" />
                            <path d="M12 4v16" />
                        </template>
                    </svg>
                </button>
            </div>

            <!-- 传统工作区 / LLM Wiki：两段式文本切换（与系统设置同一确认/初始化/写配置链路）。 -->
            <button
                id="llm-workspace-mode-toggle"
                type="button"
                class="menu-bar-mode-button"
                :class="{ on: isLlmWikiMode }"
                data-workspace-mode-toggle="true"
                :data-workspace-mode="isLlmWikiMode ? 'llm-wiki' : 'traditional'"
                :title="workspaceModeToggleLabel"
                :aria-label="workspaceModeToggleLabel"
                :aria-pressed="isLlmWikiMode"
                @click="handleWorkspaceModeToggle"
            >
                {{
                    t(
                        isLlmWikiMode
                            ? 'editorUi.workspaceModeSwitch.llmWiki'
                            : 'editorUi.workspaceModeSwitch.traditional'
                    )
                }}
            </button>
        </div>
        <!-- 子菜单容器（teleport 到 body：位置跟随菜单项，层级走 --ui-z-dropdown） -->
        <teleport to="body">
            <transition name="submenu-fade">
                <div
                    v-if="activeMenu !== null && menuData[activeMenu]?.submenu"
                    class="submenu-container"
                    :style="submenuStyle"
                    @mouseleave="handleSubmenuLeave"
                    @mouseenter="handleSubmenuEnter"
                >
                    <MenuSubmenu
                        :items="menuData[activeMenu].submenu || []"
                        :level="0"
                        :aria-label="activeMenuAriaLabel"
                        @activate="handleSubmenuActivate"
                        @close="handleSubmenuClose"
                        @tab="handleSubmenuTab"
                        @switch-menu="handleSubmenuSwitchMenu"
                    />
                </div>
            </transition>
        </teleport>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { menuMap } from './MenuBar/menu-config'
import type { BaiZeMenuEntry } from './MenuBar/menu-config'
import { applyMenuBarConfigs } from './MenuBar/menu-bar-config-to-menu'
import { menuBarConfigState } from './MenuBar/menu-bar-config-store'
import MenuSubmenu from './MenuBar/MenuSubmenu.vue'
import {
    findMenuIndexByMnemonic,
    hasMenuSubmenu,
    isMenuActivationAltKey,
    moveMenubarIndex,
    resolveMenuMnemonicLetter,
    resolveMenubarKeyAction
} from './MenuBar/menu-keyboard'
import { resolveTopSubmenuPosition } from './MenuBar/menu-position'
import { t } from '../common/i18n'
import { getBaseName } from '../../../shared/utils/path'
import { logger } from '../common/logger'
import { useFeatureFlags } from '../composables/useFeatureFlags'
import { useWorkspaceMode } from '../composables/useWorkspaceMode'
import { requestSwitchToLlmWiki, switchToTraditional } from '../composables/useWorkspaceModeSwitch'
import {
    currentWorkspaceLayout,
    isWorkspaceLayoutViewMode,
    updateCurrentWorkspaceViewMode,
    type WorkspaceLayoutViewMode
} from './Markdown/writing/workspace-layout'

// ---------------------------------------------------------------------------------------------
// 菜单数据响应式副本
//
// menuMap 是静态导出（markRaw，避免被 Vue 代理）；「文件」菜单的「最近文件 / 最近文件夹」
// 两个占位子菜单需要在运行时按最近列表动态注入子项，故 MenuBar 挂载时做一次
// structuredClone 得到可响应的独立副本，模板与子菜单组件统一改用 menuData，
// 静态 menuMap 保持只读真源（单测/其他组件不受运行时注入影响）。
//
// 1.5.7 菜单可配置化批次 B：在线 / AI 导航 / GitHub 三个菜单的 submenu 由配置决定
// （menuMap 里只是默认值投影）。这里统一经 `buildRuntimeMenu()` 重建：静态骨架
// structuredClone 后由 `applyMenuBarConfigs` 替换三个可配置 submenu（store 未加载/失败时
// 回退默认值，首帧不空窗），再套用 1.5.1 能力开关过滤。
// ---------------------------------------------------------------------------------------------

/**
 * 1.5.1 可选能力菜单过滤：featureFlag 关闭时从运行时菜单树移除该叶子项。
 * 静态 menuMap 保持完整（配置/测试/命令面板引用不受影响），只影响 MenuBar 展示。
 */
const { flags } = useFeatureFlags()

/** 按「静态骨架 + 当前菜单配置快照 + 能力开关」构建 MenuBar 运行时菜单树 */
function buildRuntimeMenu(): BaiZeMenuEntry[] {
    return filterFeatureMenu(
        applyMenuBarConfigs(structuredClone(menuMap.value), menuBarConfigState)
    )
}

const menuData = ref<BaiZeMenuEntry[]>(buildRuntimeMenu())

function filterFeatureMenu(items: BaiZeMenuEntry[]): BaiZeMenuEntry[] {
    const filtered: BaiZeMenuEntry[] = []
    for (const item of items) {
        if (item.featureFlag && !flags[item.featureFlag]) {
            continue
        }
        if (item.writingFlag && !flags[item.writingFlag]) {
            continue
        }
        if (item.submenu) {
            const submenu = filterFeatureMenu(item.submenu)
            if (submenu.length === 0 && !item.recentMenuPlaceholder) {
                continue
            }
            filtered.push({ ...item, submenu })
        } else {
            filtered.push(item)
        }
    }
    return normalizeMenuSeparators(filtered)
}

/**
 * 折叠连续分隔线并去掉首尾分隔线。
 *
 * 背景：`filterFeatureMenu` 过滤掉 featureFlag 关闭的菜单项后，原本用于分组的
 * 两条 separator 可能相邻（例如「编辑」菜单关闭文档历史/Markdown 检查时，
 * quickOpen 后与 frontMatter 前各有一条），渲染成两道横线。
 */
function normalizeMenuSeparators(items: BaiZeMenuEntry[]): BaiZeMenuEntry[] {
    const normalized: BaiZeMenuEntry[] = []
    for (const item of items) {
        const next = item.submenu
            ? { ...item, submenu: normalizeMenuSeparators(item.submenu) }
            : item
        if (next.type === 'separator') {
            if (normalized.length === 0) continue
            if (normalized[normalized.length - 1].type === 'separator') continue
        }
        normalized.push(next)
    }
    while (normalized.length > 0 && normalized[normalized.length - 1].type === 'separator') {
        normalized.pop()
    }
    return normalized
}

onMounted(() => {
    // 首帧按当前开关过滤一次（useFeatureFlags 的配置读取可能在挂载后才完成）；
    // 菜单配置若在挂载后才返回，由下方配置 watcher 再次重建（「文件」最近项占位项
    // 会在每次打开「文件」菜单时重新注入，不因重建丢失）。
    menuData.value = buildRuntimeMenu()
})

// 1.5.7 批次 B：菜单配置加载完成 / 刷新（SAVE/RESET/RELOAD/IMPORT 后）时重建菜单。
// 不关闭已展开的下拉：重建后顶层顺序不变，仅三个可配置菜单的下拉内容刷新，用户无感。
watch(
    () => [menuBarConfigState.online, menuBarConfigState.aiNav, menuBarConfigState.github],
    () => {
        menuData.value = buildRuntimeMenu()
    }
)

watch(
    () => [flags.documentHistory, flags.markdownLint, flags.writingMode, flags.writingStyleCheck],
    () => {
        // 开关变化时重建运行时菜单；最近文件/文件夹占位项会由既有逻辑在打开菜单时重新注入
        menuData.value = buildRuntimeMenu()
        activeMenu.value = null
    }
)
/** 「文件」顶层菜单的 i18n key（用于定位并动态刷新最近文件/最近文件夹子菜单） */
const FILE_MENU_LABEL_KEY = 'menu.file.label'
/** 两个动态子菜单的占位项 id（与 menu-config.ts 保持一致） */
const RECENT_FILES_MENU_ID = 'recent-files'
const RECENT_FOLDERS_MENU_ID = 'recent-folders'
/** 最近列表展示上限（主进程返回侧已截断到 20，渲染层再兜底一次） */
const RECENT_MENU_LIMIT = 20
/** 最近项标签最大长度（超出截断，避免菜单被超长路径撑破） */
const RECENT_LABEL_MAX_LENGTH = 60

/** 截断最近项标签（保留前 N-3 字符 + ...） */
function truncateRecentLabel(label: string): string {
    return label.length > RECENT_LABEL_MAX_LENGTH
        ? `${label.slice(0, RECENT_LABEL_MAX_LENGTH - 3)}...`
        : label
}

/**
 * 最近文件菜单项：标签取文件名（basename），动作携带 encodeURIComponent 后的完整路径。
 *
 * 迁移（渲染层公共接口归位）：basename 解析改为复用 `shared/utils/path.getBaseName`
 * （同时识别 `/` 与 `\`；原实现先归一化反斜杠再按 `/` 切分，两者对文件路径输出一致）。
 * 保留原 `|| filePath` 兜底：路径以分隔符结尾导致 basename 为空串时仍展示原路径。
 */
function toRecentFileEntry(filePath: string): BaiZeMenuEntry {
    const baseName = getBaseName(filePath) || filePath
    return {
        label: truncateRecentLabel(baseName),
        menuAction: `baize:menu:file:recent-file:${encodeURIComponent(filePath)}`
    }
}

/** 最近文件夹菜单项：标签取完整路径（正斜杠归一化），动作携带编码后的完整路径 */
function toRecentFolderEntry(folderPath: string): BaiZeMenuEntry {
    return {
        label: truncateRecentLabel(folderPath.replace(/\\/g, '/')),
        menuAction: `baize:menu:file:recent-folder:${encodeURIComponent(folderPath)}`
    }
}

/** 把最近列表注入指定占位子菜单；空列表时注入禁用占位项（labelKey recentEmpty） */
function injectRecentEntries(menuId: string, entries: BaiZeMenuEntry[]): void {
    const fileMenu = menuData.value.find((item) => item.labelKey === FILE_MENU_LABEL_KEY)
    const placeholder = fileMenu?.submenu?.find((item) => item.id === menuId)
    if (!placeholder) {
        return
    }
    placeholder.submenu =
        entries.length > 0 ? entries : [{ labelKey: 'menu.file.recentEmpty', enabled: false }]
}

/**
 * 刷新「最近文件 / 最近文件夹」子菜单（主进程经 window.api.file.recentList() 读取）。
 * 失败静默：保留上次已注入的数据（首次失败保持空占位），不影响菜单打开。
 */
async function refreshRecentMenus(): Promise<void> {
    // 防御：测试桩/旧 preload 可能未暴露 file 组；缺失时静默跳过
    const recentListApi = window.api?.file?.recentList
    if (typeof recentListApi !== 'function') {
        return
    }
    try {
        const result = await recentListApi()
        const files = Array.isArray(result?.files)
            ? result.files
                  .filter((item): item is string => typeof item === 'string')
                  .slice(0, RECENT_MENU_LIMIT)
            : []
        const folders = Array.isArray(result?.folders)
            ? result.folders
                  .filter((item): item is string => typeof item === 'string')
                  .slice(0, RECENT_MENU_LIMIT)
            : []
        injectRecentEntries(RECENT_FILES_MENU_ID, files.map(toRecentFileEntry))
        injectRecentEntries(RECENT_FOLDERS_MENU_ID, folders.map(toRecentFolderEntry))
        // 最近列表注入会改变下拉面板的实测宽高（列表可达 20 项）：已展开时按新尺寸重新夹取定位，
        // 避免异步数据把面板顶出视口（滚动容器已按用户反馈移除，定位 clamp 是唯一兜底）。
        const openedIndex = activeMenu.value
        if (openedIndex !== null) {
            void nextTick(() => updateSubmenuPosition(openedIndex))
        }
    } catch (error) {
        logger.warn('[MenuBar] 刷新最近文件/最近文件夹菜单失败（保留上次数据）:', error)
    }
}

/** 打开的菜单是「文件」时刷新最近列表（点击/悬停切换均触发） */
function refreshRecentMenusIfFileMenu(index: number): void {
    if (menuData.value[index]?.labelKey === FILE_MENU_LABEL_KEY) {
        void refreshRecentMenus()
    }
}

// 第 4 批 4.2（M4：主题单真源）：菜单栏**没有**主题选中态/主题名渲染需求，收敛前这里
// 独立 `window.api.config.read('theme')` 读盘 + 独立监听 THEME_UPDATED，把主题名写入一个
// 无任何消费方的 `currentTheme` ref（死状态 + 重复读盘 + 重复订阅）。现全部删除——主题
// 状态与广播订阅统一由 `composables/useTheme` 单例负责，本组件仅通过 CSS 变量消费主题。
// 2026-11-18（遗留清单 #2）原注释中「菜单主题选中态不刷新」的问题随死状态删除不再存在。

/** 菜单栏根节点（键盘焦点查询范围，避免跨实例误命中） */
const menuBarRef = ref<HTMLElement | null>(null)
/** 当前展开的顶层菜单索引（null = 未展开） */
const activeMenu = ref<number | null>(null)
/** roving tabindex：菜单栏内只有一项 tabindex=0，方向键移动时同步更新 */
const focusedMenuIndex = ref(0)
const submenuPosition = ref({ x: 0, y: 0 })
const closeTimer = ref<number | null>(null)
const isSubmenuHovered = ref(false)

/**
 * Alt 激活态（Windows 惯例：单独按 Alt 聚焦菜单栏，再方向键导航）。
 *
 * true 时根节点带 `menu-bar--alt-active` 类：浏览器对「键盘事件触发的程序化聚焦」
 * 通常仍匹配 :focus-visible，但不能依赖它，激活态用同一 focus-ring 令牌兜底，
 * 保证按 Alt 一定有可见反馈（未激活时样式与既有契约完全一致）。
 * 退出路径：Esc / 再次按 Alt（exitAltActivation）、下拉被关闭（closeMenu 统一清理）。
 */
const altActivated = ref(false)
/** Alt 激活前的焦点元素（退出激活时归还，Windows 习惯；元素已卸载时忽略） */
let altFocusBeforeActivation: HTMLElement | null = null

/**
 * 键盘激活防抖守卫（T7 键盘可达）：
 * 顶层按钮是原生 `<button>`，Enter/Space 在部分平台会由浏览器补发一次合成 click
 * （detail=0）。键盘 keydown 已经打开菜单，若再让该合成 click 进入 toggleMenu 会把
 * 刚打开的菜单立即关掉。故键盘打开时短暂抑制紧随其后的点击一次；真实鼠标点击
 * （detail≥1）不受影响。
 */
let suppressKeyboardActivationClick = false
let suppressKeyboardActivationTimer: ReturnType<typeof setTimeout> | null = null

/** 键盘打开菜单后抑制一次合成 click（300ms 内有效，覆盖按键保持时间） */
function suppressNextKeyboardActivationClick(): void {
    suppressKeyboardActivationClick = true
    if (suppressKeyboardActivationTimer !== null) {
        clearTimeout(suppressKeyboardActivationTimer)
    }
    suppressKeyboardActivationTimer = setTimeout(() => {
        suppressKeyboardActivationClick = false
        suppressKeyboardActivationTimer = null
    }, 300)
}

/** 消费一次键盘合成 click（真实鼠标点击返回 false，正常走 toggle 逻辑） */
function consumeKeyboardActivationClick(): boolean {
    if (!suppressKeyboardActivationClick) {
        return false
    }
    suppressKeyboardActivationClick = false
    if (suppressKeyboardActivationTimer !== null) {
        clearTimeout(suppressKeyboardActivationTimer)
        suppressKeyboardActivationTimer = null
    }
    return true
}

/** 菜单栏可访问名称（中英词典 menu.menubar.label） */
const menubarAriaLabel = computed(() => t('menu.menubar.label'))

/** 当前展开菜单的可访问名称（传给 role=menu 的下拉面板） */
const activeMenuAriaLabel = computed(() => {
    const index = activeMenu.value
    if (index === null) {
        return ''
    }
    const menu = menuData.value[index]
    if (!menu) {
        return ''
    }
    return menu.labelKey ? t(menu.labelKey) : (menu.label ?? '')
})

/** 顶级菜单项是否有非空下拉（空 submenu 按叶子渲染，与既有渲染语义一致） */
function hasSubmenu(menu: BaiZeMenuEntry): boolean {
    return hasMenuSubmenu(menu)
}

// ---------------------------------------------------------------------------------------------
// 菜单栏右侧操作区：视图三态切换 + 传统 / LLM Wiki 模式快速切换（1.5.7 体验修正，反馈批次 A6）
//
// 从编辑工具条（MarkdownEditToolsComponent.vue）迁移而来（用户要求放在菜单栏右侧）：
// - 视图三态：状态真源仍是 workspace-layout 的 currentWorkspaceLayout.viewMode（与「视图」
//   菜单 F9/F10/F11、布局 profile 共用，不新增第二份视图状态）。点击按
//   「编辑 → 预览 → 编辑+预览 → 编辑」循环，图标显示当前视图，title/aria-label 同时说明
//   「当前视图 + 点击后的目标视图」；
// - 模式切换：传统 → LLM Wiki 与系统设置同样处理（确认 + 初始化 + 写配置，见
//   useWorkspaceModeSwitch）；LLM Wiki → 传统直接写配置生效；
// - 两模式常显、纯图标；i18n 复用 editorUi.viewModeToggle.* / editorUi.llmWikiPanel.switchTo*，
//   不新增文案；
// - 按钮不参与菜单栏键盘导航（不是 .menu-item，模板容器 @keydown.stop 隔离按键冒泡）。
// ---------------------------------------------------------------------------------------------
const { isLlmWikiMode } = useWorkspaceMode()

/** 三态视图的循环顺序（编辑 → 预览 → 编辑+预览 → 编辑） */
const VIEW_MODE_CYCLE: readonly WorkspaceLayoutViewMode[] = ['edit', 'preview', 'edit-preview']

/** i18n：当前视图描述键 */
const VIEW_MODE_CURRENT_LABEL_KEYS: Record<WorkspaceLayoutViewMode, string> = {
    edit: 'editorUi.viewModeToggle.currentEdit',
    preview: 'editorUi.viewModeToggle.currentPreview',
    'edit-preview': 'editorUi.viewModeToggle.currentEditPreview'
}

/** i18n：点击后的目标视图描述键 */
const VIEW_MODE_NEXT_LABEL_KEYS: Record<WorkspaceLayoutViewMode, string> = {
    edit: 'editorUi.viewModeToggle.switchToPreview',
    preview: 'editorUi.viewModeToggle.switchToEditPreview',
    'edit-preview': 'editorUi.viewModeToggle.switchToEdit'
}

/** 当前视图模式（单一真源；非法/损坏值回落默认「编辑+预览」，保证按钮文案可解析） */
const currentViewMode = computed<WorkspaceLayoutViewMode>(() =>
    isWorkspaceLayoutViewMode(currentWorkspaceLayout.viewMode)
        ? currentWorkspaceLayout.viewMode
        : 'edit-preview'
)

/** 下一个循环到的视图模式（indexOf 返回 -1 时 `(index + 1) % 3 = 0`，回落「仅编辑」） */
const VIEW_MODE_OPTIONS: Array<{
    value: WorkspaceLayoutViewMode
    actionKey: string
}> = [
    { value: 'edit', actionKey: 'editorUi.viewModeToggle.switchToEdit' },
    { value: 'preview', actionKey: 'editorUi.viewModeToggle.switchToPreview' },
    { value: 'edit-preview', actionKey: 'editorUi.viewModeToggle.switchToEditPreview' }
]

const nextViewMode = computed<WorkspaceLayoutViewMode>(() => {
    const index = VIEW_MODE_CYCLE.indexOf(currentViewMode.value)
    return VIEW_MODE_CYCLE[(index + 1) % VIEW_MODE_CYCLE.length]
})

/** 视图切换按钮文案：当前视图 + 点击后的目标视图 */
const viewModeToggleLabel = computed(() =>
    t('editorUi.viewModeToggle.title', {
        current: t(VIEW_MODE_CURRENT_LABEL_KEYS[currentViewMode.value]),
        next: t(VIEW_MODE_NEXT_LABEL_KEYS[currentViewMode.value])
    })
)

/**
 * 循环切换编辑视图：写入单一真源，由 MarkdownEditComponent 按状态渲染三态布局。
 * 先收起可能展开的顶层菜单——点击发生在菜单栏内部，`handleClickOutside` 不会触发。
 */
function cycleWorkspaceViewMode(): void {
    closeMenu()
    updateCurrentWorkspaceViewMode(nextViewMode.value)
}

/** 三个独立视图按钮：直接切到目标模式，不再循环 */
function setWorkspaceViewMode(mode: WorkspaceLayoutViewMode): void {
    if (mode === currentViewMode.value) return
    closeMenu()
    updateCurrentWorkspaceViewMode(mode)
}

/** 工作区模式快速切换按钮文案：描述点击后的目标模式 */
const workspaceModeToggleLabel = computed(() =>
    t(
        isLlmWikiMode.value
            ? 'editorUi.llmWikiPanel.switchToTraditional'
            : 'editorUi.llmWikiPanel.switchToLlmWiki'
    )
)

/** 工作区模式快速切换：传统 → LLM Wiki 走确认+初始化；LLM Wiki → 传统直接写配置 */
function handleWorkspaceModeToggle(): void {
    closeMenu()
    if (isLlmWikiMode.value) {
        void switchToTraditional()
        return
    }
    requestSwitchToLlmWiki()
}

/**
 * 计算子菜单位置，确保不超出屏幕。
 *
 * 几何计算收敛到纯函数 `menu-position.ts`（jsdom 可单测），组件只负责取实测矩形：
 * - 顶级下拉宽度由内容决定（`.submenu-list` 220~400px），因此必须用**实测宽度**夹取，
 *   而不是固定 220——1.5.5 用户反馈中靠右的「AI 导航」等菜单越界被裁剪即由此导致；
 * - 实测高度用于纵向夹取（长菜单如「版本发布」22 项），替代已移除的滚动容器；
 * - jsdom 不排版（矩形为 0）时纯函数回落到最窄宽度，既有定位用例可复现。
 */
function calculateSubmenuPosition(
    x: number,
    y: number,
    submenuWidth?: number,
    submenuHeight?: number
) {
    return resolveTopSubmenuPosition({
        anchorX: x,
        anchorY: y,
        submenuWidth,
        submenuHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
    })
}

const submenuStyle = computed(() => ({
    left: `${submenuPosition.value.x}px`,
    top: `${submenuPosition.value.y}px`
}))

/** 聚焦顶层菜单项（索引取模回绕，保持 roving tabindex 同步） */
function focusTopLevel(index: number): void {
    const total = menuData.value.length
    if (total === 0) {
        return
    }
    const safeIndex = ((index % total) + total) % total
    focusedMenuIndex.value = safeIndex
    menuBarRef.value?.querySelector<HTMLElement>(`[data-menu-index="${safeIndex}"]`)?.focus()
}

/**
 * 打开指定顶层菜单。
 *
 * @param index 顶层菜单索引
 * @param keyboard 是否由键盘触发（true 时把焦点移入下拉第一项）
 */
function openMenuAt(index: number, keyboard: boolean): void {
    if (!menuData.value[index]) {
        return
    }
    // 「文件」菜单：打开时异步刷新最近文件/最近文件夹子菜单（失败静默，不阻塞打开）
    refreshRecentMenusIfFileMenu(index)
    activeMenu.value = index
    void nextTick(() => {
        updateSubmenuPosition(index)
        if (keyboard) {
            focusFirstSubmenuItem()
        }
    })
}

/** 键盘打开菜单时把焦点交给下拉第一项（跳过禁用占位项） */
function focusFirstSubmenuItem(): void {
    const rows = document.querySelectorAll<HTMLElement>(
        '.submenu-container > .submenu-list > .menu-submenu-item, ' +
            '.submenu-container > .submenu-list > .submenu-item-wrapper > .menu-submenu-item'
    )
    for (const row of rows) {
        if (!row.classList.contains('disabled')) {
            row.focus()
            return
        }
    }
}

/** 横向切换顶层菜单（焦点跟随；已展开时同步切换下拉内容） */
function switchTopLevelMenu(fromIndex: number, direction: -1 | 1): void {
    const nextIndex = moveMenubarIndex(fromIndex, direction, menuData.value.length)
    if (nextIndex < 0) {
        return
    }
    focusTopLevel(nextIndex)
    if (activeMenu.value !== null) {
        openMenuAt(nextIndex, true)
    }
}

/**
 * 菜单栏键盘事件（事件委托到根节点）：仅处理来自顶层菜单按钮的按键。
 * 下拉面板的键盘事件由 MenuSubmenu 处理——它 teleport 到 body，不在本节点事件流内。
 * 右侧操作区的两个图标按钮不是菜单项：其容器 `@keydown.stop` 先拦截冒泡，且本处理器
 * 以 `.menu-item` 目标做门禁，方向键 / Home / End / Esc 不会作用于这两个按钮。
 */
function handleMenubarKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null
    const itemElement = target?.closest<HTMLElement>('.menu-item') ?? null
    if (!itemElement || !menuBarRef.value?.contains(itemElement)) {
        return
    }
    // Tab 离开菜单栏时收起已展开的下拉（保持键盘用户的焦点与浮层状态一致；
    // 不 preventDefault —— 浏览器按 roving tabindex 正常把焦点移出菜单栏）
    if (event.key === 'Tab' && activeMenu.value !== null) {
        closeMenu()
        return
    }
    const index = Number(itemElement.dataset.menuIndex)
    if (Number.isNaN(index)) {
        return
    }
    const action = resolveMenubarKeyAction(event.key, activeMenu.value !== null)
    if (!action) {
        // Alt 激活后（下拉未展开）按 Esc：退出激活并归还激活前焦点（Windows 习惯：
        // 第一次 Esc 把键盘焦点从菜单栏收回；下拉展开状态的 Esc 由下面的 'close'
        // 动作处理，沿用既有「关闭下拉并归还焦点」语义，不新增第二套按键映射）。
        if (event.key === 'Escape' && altActivated.value && activeMenu.value === null) {
            event.preventDefault()
            event.stopPropagation()
            exitAltActivation()
        }
        return
    }
    event.preventDefault()
    event.stopPropagation()

    switch (action) {
        case 'previous':
            switchTopLevelMenu(index, -1)
            return
        case 'next':
            switchTopLevelMenu(index, 1)
            return
        case 'first': {
            const nextIndex = 0
            focusTopLevel(nextIndex)
            if (activeMenu.value !== null) {
                openMenuAt(nextIndex, true)
            }
            return
        }
        case 'last': {
            const nextIndex = menuData.value.length - 1
            focusTopLevel(nextIndex)
            if (activeMenu.value !== null) {
                openMenuAt(nextIndex, true)
            }
            return
        }
        case 'open':
            // 键盘打开：抑制浏览器可能补发的合成 click，再把焦点移入下拉第一项
            suppressNextKeyboardActivationClick()
            openMenuAt(index, true)
            return
        case 'close': {
            closeMenu()
            focusTopLevel(index)
            return
        }
        default:
            return
    }
}

// ---------------------------------------------------------------------------------------------
// Alt 键：菜单栏键盘激活（Windows 惯例，1.5.5 补齐）与 Alt+字母助记符（REQ-13，1.5.6）
//
// 契约：
// - 单独 Alt：激活菜单栏并把焦点落到第一个顶层菜单（判定收敛在 menu-keyboard.ts 的
//   isMenuActivationAltKey：带 Ctrl/Shift/Meta 的组合键、Alt+F4/Alt+Tab、输入法组字、
//   按住重复均放行）；
// - Alt+字母（1.5.6）：命中顶层菜单 `accessKey` 时激活菜单栏并直接打开/切换对应下拉；
//   字母表来自 menu-config.ts（由顶层菜单 accessKey 派生的 TOP_MENU_ACCESS_KEYS），
//   未映射字母不劫持，仍走 1.5.5 既有的「Alt+其它键放行」规则；
// - 激活后不新增导航按键：方向键/Enter/Esc 完全复用既有 menubar/submenu 键盘语义；
// - 退出三条路径：未展开时 Esc、再次按 Alt（都归还激活前焦点）、下拉被关闭
//   （closeMenu 统一清理激活态，焦点按既有「关闭下拉」契约落回顶层菜单项）。
// ---------------------------------------------------------------------------------------------

/** 焦点是否位于对话框/工具窗内（浮层自己管理焦点，菜单栏不抢） */
function isFocusInsideDialog(): boolean {
    const activeElement = document.activeElement
    return activeElement instanceof HTMLElement && activeElement.closest('[role="dialog"]') !== null
}

/**
 * 菜单栏是否被宿主隐藏。
 *
 * 系统设置「菜单栏样式」为 Windows 原生时，宿主 `#menu-bar` 用 v-show 收起自绘菜单栏；
 * 此时 Alt 不激活，避免对不可见菜单产生空操作并抢走编辑器焦点。用内联
 * display/visibility 向上回溯判断：与宿主 v-show 的实现一致，且不依赖排版
 * （jsdom 中元素矩形恒为 0，不能用 getClientRects 判定）。
 */
function isMenuBarHidden(): boolean {
    let node: HTMLElement | null = menuBarRef.value
    while (node) {
        if (node.style.display === 'none' || node.style.visibility === 'hidden') {
            return true
        }
        node = node.parentElement
    }
    return false
}

/**
 * 激活菜单栏：记录原焦点供退出时归还，并聚焦指定顶层菜单（默认第一个）。
 *
 * @param index 激活后聚焦的顶层菜单索引（单独 Alt = 0；Alt+字母 = 对应菜单索引）
 */
function activateMenuBarByAlt(index = 0): void {
    const activeElement = document.activeElement
    altFocusBeforeActivation = activeElement instanceof HTMLElement ? activeElement : null
    altActivated.value = true
    focusTopLevel(index)
}

/**
 * 退出 Alt 激活：关闭已展开下拉，并把焦点归还激活前元素（Windows 习惯）。
 *
 * 激活前元素已卸载（如切换视图）时退化为「关闭下拉并聚焦对应顶层菜单项」，
 * 与既有 Esc 的焦点落点一致，不把焦点丢在 body 上。
 */
function exitAltActivation(): void {
    const restoreTarget = altFocusBeforeActivation
    altFocusBeforeActivation = null
    const wasMenuOpen = activeMenu.value !== null
    const focusIndex = activeMenu.value ?? focusedMenuIndex.value
    altActivated.value = false
    closeMenu()
    if (restoreTarget?.isConnected) {
        restoreTarget.focus()
        // 原焦点不可聚焦（如 body）时 focus() 不生效：主动把焦点移出菜单栏，避免残留焦点环
        const activeElement = document.activeElement
        if (
            activeElement instanceof HTMLElement &&
            activeElement !== restoreTarget &&
            menuBarRef.value?.contains(activeElement)
        ) {
            activeElement.blur()
        }
        return
    }
    if (wasMenuOpen) {
        focusTopLevel(focusIndex)
    }
}

/** Alt 切换激活态：未激活且无展开下拉 → 激活；已激活/有展开下拉 → 退出并归还焦点 */
function toggleAltActivation(): void {
    if (altActivated.value || activeMenu.value !== null) {
        exitAltActivation()
        return
    }
    activateMenuBarByAlt()
}

/**
 * Alt+字母助记符：激活菜单栏并打开对应顶层菜单（REQ-13，1.5.6）。
 *
 * - 未激活：先记录原焦点进入 Alt 激活态（与单独 Alt 的退出归还语义一致），再聚焦目标菜单；
 * - 已激活/已有下拉展开：直接切换到目标菜单（下拉内容随 activeMenu 切换）；
 * - 展开方式复用 openMenuAt(index, true)：焦点进入下拉第一项，与 Enter/↓ 打开完全一致，
 *   不新增第二套键盘语义。
 */
function openMenuByMnemonic(index: number): void {
    if (index < 0 || index >= menuData.value.length) {
        return
    }
    if (!altActivated.value) {
        activateMenuBarByAlt(index)
    } else {
        focusTopLevel(index)
    }
    openMenuAt(index, true)
}

/**
 * 全局 keydown：Windows 惯例「单独按 Alt 激活菜单栏」+「Alt+字母打开对应菜单」。
 *
 * 消费规则（与 1.5.5 既有契约兼容，不新增对系统组合键的劫持）：
 * 1. Alt+字母命中顶层菜单 `accessKey` → preventDefault，激活菜单栏并打开/切换该菜单；
 * 2. 未映射的 Alt+字母、Alt+F4 / Alt+Tab 等组合键 → 不消费：若当前只是「单独 Alt
 *    激活、下拉未展开」则撤销激活并归还焦点（1.5.5 既有规则），按键继续交给系统/
 *    其它快捷键处理；
 * 3. 带 Ctrl/Shift/Meta 的组合键（含 AltGr）、输入法组字、按住自动重复、焦点在对话框内、
 *    菜单栏被宿主隐藏 → 一律不响应；方向键/Enter/Esc 仍由菜单栏与下拉的既有处理器负责。
 */
function handleGlobalKeydown(event: KeyboardEvent): void {
    // REQ-13：Alt+字母助记符（优先于下面的「Alt+其它键放行」分支）
    const mnemonicLetter = resolveMenuMnemonicLetter(event)
    if (mnemonicLetter !== null) {
        const mnemonicMenuIndex = findMenuIndexByMnemonic(menuData.value, mnemonicLetter)
        // 命中映射且未被其它组件消费、焦点不在对话框、菜单栏可见时才接管；
        // 否则不消费，继续走下面既有的「Alt+其它键」放行规则（不劫持系统组合键）。
        if (
            mnemonicMenuIndex >= 0 &&
            !event.defaultPrevented &&
            !isFocusInsideDialog() &&
            !isMenuBarHidden()
        ) {
            event.preventDefault()
            openMenuByMnemonic(mnemonicMenuIndex)
            return
        }
    }
    // Alt+其它键：若当前只是「单独 Alt 激活、下拉未展开」，且该键不属于菜单栏键盘
    // 契约（←→/Home/End/Enter/空格等），视为组合键前缀——撤销激活并归还焦点，但
    // 不消费按键。这样 Alt+F4 / Alt+Tab / 未映射的 Alt+字母不会把焦点留在菜单栏；
    // 按住 Alt 继续用方向键导航（Windows 菜单习惯）时方向键属契约键，激活态不会被撤销。
    if (event.altKey && event.key !== 'Alt') {
        if (
            altActivated.value &&
            activeMenu.value === null &&
            resolveMenubarKeyAction(event.key, false) === null
        ) {
            exitAltActivation()
        }
        return
    }
    if (!isMenuActivationAltKey(event)) {
        return
    }
    // 其它组件已消费（preventDefault）时让位，避免与既有全局快捷键冲突
    if (event.defaultPrevented) {
        return
    }
    if (isFocusInsideDialog() || isMenuBarHidden()) {
        return
    }
    event.preventDefault()
    toggleAltActivation()
}

/** 顶层菜单项获得焦点：同步 roving tabindex（不切换展开状态，避免与点击语义冲突） */
function handleMenuFocus(index: number): void {
    focusedMenuIndex.value = index
}

/**
 * 焦点离开菜单栏时退出 Alt 激活态（例如激活后按 Tab 移出菜单栏）。
 *
 * 不清除会让下一次按 Alt 变成「退出上一次激活」并抢回旧焦点；下拉面板 teleport 到
 * body、不属于本节点子树，焦点进入下拉仍算「菜单内」，不清除激活态。
 */
function handleMenubarFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget
    const root = menuBarRef.value
    if (!root) {
        return
    }
    if (
        next instanceof HTMLElement &&
        (root.contains(next) || next.closest('.submenu-container'))
    ) {
        return
    }
    altActivated.value = false
    altFocusBeforeActivation = null
}

function toggleMenu(index: number) {
    // 键盘 keydown 已处理打开时，忽略浏览器补发的合成 click（见 suppressNextKeyboardActivationClick）
    if (consumeKeyboardActivationClick()) {
        return
    }
    if (activeMenu.value === index) {
        closeMenu()
    } else {
        focusedMenuIndex.value = index
        // 点击打开：焦点留在按钮上（鼠标用户不强制移入下拉）
        openMenuAt(index, false)
    }
}

/** 键盘焦点当前是否落在下拉面板内（鼠标离开时不能因此关掉键盘正在操作的菜单） */
function isKeyboardFocusInSubmenu(): boolean {
    const active = document.activeElement
    return active instanceof HTMLElement && active.closest('.submenu-container') !== null
}

function handleMenuEnter(index: number) {
    // 清除关闭定时器
    if (closeTimer.value) {
        clearTimeout(closeTimer.value)
        closeTimer.value = null
    }

    if (activeMenu.value !== null && activeMenu.value !== index) {
        // 已打开菜单间悬停切换（最近列表可能在两次打开之间发生变化）。
        // 若切换前键盘焦点在下拉内，切换后把焦点交回新菜单第一项（不丢失键盘位置）。
        const focusWasInSubmenu = isKeyboardFocusInSubmenu()
        openMenuAt(index, false)
        if (focusWasInSubmenu) {
            void nextTick(() => focusFirstSubmenuItem())
        }
    }
}

function handleMenuBarLeave() {
    // 如果子菜单打开，延迟关闭（键盘焦点在下拉内时保持打开，避免鼠标划过误关）
    if (activeMenu.value !== null && !isSubmenuHovered.value) {
        closeTimer.value = window.setTimeout(() => {
            if (!isSubmenuHovered.value && !isKeyboardFocusInSubmenu()) {
                closeMenu()
            }
        }, 100)
    }
}

function handleSubmenuEnter() {
    // 鼠标进入子菜单，取消关闭
    isSubmenuHovered.value = true
    if (closeTimer.value) {
        clearTimeout(closeTimer.value)
        closeTimer.value = null
    }
}

function handleSubmenuLeave() {
    // 鼠标离开子菜单，延迟关闭（键盘焦点仍在下拉内时不关闭）
    isSubmenuHovered.value = false
    closeTimer.value = window.setTimeout(() => {
        if (!isSubmenuHovered.value && !isKeyboardFocusInSubmenu()) {
            closeMenu()
        }
    }, 100)
}

/** 关闭当前菜单并把键盘焦点归还对应顶层按钮（Esc / Tab / 动作执行后的统一落点） */
function closeMenuAndFocusTopLevel(): void {
    const index = activeMenu.value ?? focusedMenuIndex.value
    closeMenu()
    focusTopLevel(index)
}

/** 下拉内叶子动作已执行：关闭菜单并归还焦点 */
function handleSubmenuActivate(): void {
    closeMenuAndFocusTopLevel()
}

/** 下拉内按 Esc：关闭菜单并归还焦点 */
function handleSubmenuClose(): void {
    closeMenuAndFocusTopLevel()
}

/** 下拉内按 Tab：关闭菜单并归还焦点（不把焦点留在即将卸载的 teleport 节点） */
function handleSubmenuTab(): void {
    closeMenuAndFocusTopLevel()
}

/** 下拉内方向键横向切换顶层菜单 */
function handleSubmenuSwitchMenu(direction: -1 | 1): void {
    const index = activeMenu.value
    if (index === null) {
        return
    }
    switchTopLevelMenu(index, direction)
}

function updateSubmenuPosition(index: number) {
    const menuBar = menuBarRef.value ?? document.querySelector<HTMLElement>('.menu-bar')
    if (!menuBar) return

    const menuItems = menuBar.querySelectorAll<HTMLElement>('.menu-item')
    const item = menuItems[index]
    if (!item) return

    const rect = item.getBoundingClientRect()
    // 下拉面板可能尚未渲染/不可见：矩形为 0 时交由纯函数按最窄宽度兜底
    const container = document.querySelector<HTMLElement>('.submenu-container')
    const measured = container?.getBoundingClientRect()
    submenuPosition.value = calculateSubmenuPosition(
        rect.left,
        rect.bottom,
        measured?.width,
        measured?.height
    )
}

function closeMenu() {
    activeMenu.value = null
    isSubmenuHovered.value = false
    // 关闭下拉同时退出 Alt 激活态（Windows 惯例：菜单收回后菜单栏不再占用键盘焦点；
    // 焦点落点由各关闭入口按既有契约处理，例如 Esc/Tab 归还顶层菜单项）。
    altActivated.value = false
    altFocusBeforeActivation = null
    if (closeTimer.value) {
        clearTimeout(closeTimer.value)
        closeTimer.value = null
    }
}

// 点击外部关闭菜单
function handleClickOutside(e: MouseEvent) {
    const target = e.target as HTMLElement
    if (!target.closest('.menu-bar') && !target.closest('.submenu-container')) {
        closeMenu()
    }
}

function handleResize() {
    if (activeMenu.value !== null) {
        updateSubmenuPosition(activeMenu.value)
    }
}

onMounted(() => {
    document.addEventListener('click', handleClickOutside)
    window.addEventListener('resize', handleResize)
    // Alt 激活菜单栏（Windows 惯例）：全局监听覆盖编辑器/工作区等菜单栏之外的焦点场景
    window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
    document.removeEventListener('click', handleClickOutside)
    if (closeTimer.value) {
        clearTimeout(closeTimer.value)
    }
    if (suppressKeyboardActivationTimer !== null) {
        clearTimeout(suppressKeyboardActivationTimer)
        suppressKeyboardActivationTimer = null
    }
    window.removeEventListener('resize', handleResize)
    window.removeEventListener('keydown', handleGlobalKeydown)
    altFocusBeforeActivation = null
})
</script>

<style scoped>
/* ============================ 菜单栏（外壳/工具区） ============================
 * 视觉升级 P1-B2 / T7 + 1.5.5 用户反馈修复：
 * - 颜色走 --ui-* 语义令牌，尺寸走密度令牌（--ui-row-height / --ui-pad /
 *   --ui-font-size），材质走风格令牌（--ui-surface / --ui-surface-opacity /
 *   --ui-border / --ui-radius-* / --ui-shadow-*）；
 * - 组件内不写 data-style / data-density 分支——四风格 × 三密度全部由根元素属性下的
 *   变量覆盖自动生效（DESIGN.md §6、UI-15）；
 * - 菜单栏属「外壳」而非悬浮层，按 DESIGN.md §3 不启用 backdrop-filter（玻璃模糊
 *   只允许用于悬浮层），glass 的差异由面不透明度 + 圆角/阴影体现。
 * ========================================================================== */
.menu-bar {
    display: flex;
    align-items: center;
    height: 100%;
    /* 壳高真源在宿主（控件高 + 4px）：border-box 保证新增的 1px 下边框
       不把组件撑出宿主 1px（base.css 的全局 border-box 规则处于注释状态）。 */
    box-sizing: border-box;
    padding: 0 4px;
    user-select: none;
    /* 面：--ui-surface × --ui-surface-opacity（glass 0.72 半透明（1.5.6 增强）；其余 1 = 不透明）。
       先给不支持 color-mix 的环境一个不透明兜底，再用变量驱动透明度。 */
    background-color: var(--ui-surface, var(--ui-bg));
    background-color: color-mix(
        in srgb,
        var(--ui-surface, var(--ui-bg)) calc(var(--ui-surface-opacity, 1) * 100%),
        transparent
    );
    /* 边框 / 圆角 / 阴影：四风格材质差异的来源（paper 弱阴影小圆角、glass 大圆角、
       workbench/hybrid 外壳紧凑圆角；hybrid 外壳与 workbench 同材质属规格口径）。 */
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, transparent);
    border-radius: 0 0 var(--ui-radius-lg, 6px) var(--ui-radius-lg, 6px);
    box-shadow: var(--ui-shadow-1);
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        box-shadow var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

.menu-item {
    display: flex;
    align-items: center;
    gap: 4px;
    height: var(--ui-row-height, 28px);
    padding: 0 var(--ui-pad, 12px);
    border: none;
    border-radius: var(--ui-radius-md, 4px);
    background: transparent;
    appearance: none;
    color: var(--ui-text);
    font-family: inherit;
    font-size: var(--ui-font-size, 13px);
    line-height: 1;
    cursor: default;
    /* 状态反馈统一走 120ms 标准缓动（视觉升级方案 §3.4） */
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

/* 悬停 / 展开态统一使用强调色软底 + 强调色文字（COMPONENTS.md §2） */
.menu-item:hover,
.menu-item.active {
    background-color: var(--ui-accent-soft);
    color: var(--ui-accent);
}

/* 键盘焦点必须可见（focus-ring 令牌；不依赖浏览器默认 outline） */
.menu-item:focus-visible {
    outline: none;
    background-color: var(--ui-accent-soft);
    color: var(--ui-accent);
    box-shadow: var(--ui-focus-shadow);
}

/*
 * Alt 激活态（Windows 惯例，1.5.5 遗留项补齐）：
 * 激活由 keydown 脚本化聚焦触发，浏览器对「键盘事件触发的程序化聚焦」通常仍匹配
 * :focus-visible，但不能依赖——激活期间用同一 focus-ring 令牌兜底，保证「按 Alt 一定
 * 有可见反馈」；未激活时不生效，既有焦点样式（:focus-visible）零改动。
 */
.menu-bar--alt-active .menu-item:focus {
    outline: none;
    background-color: var(--ui-accent-soft);
    color: var(--ui-accent);
    box-shadow: var(--ui-focus-shadow);
}

.menu-label {
    font-size: inherit;
    font-weight: 500;
    color: inherit;
    letter-spacing: 0.02em;
}

/* ============================ 菜单栏右侧操作区（A6） ============================
 * 1.5.7 体验修正（用户反馈批次 A6）：编辑视图三态切换 + 传统 / LLM Wiki 模式快速切换按钮。
 * - 布局：菜单项之后靠右（margin-left: auto），flex 不收缩（flex: 0 0 auto）：窗口变窄时
 *   菜单项按既有 flex 收缩行为处理，右侧按钮始终可见、不换行；
 * - 尺寸：点击区 = 密度行高令牌（24 / 28 / 32，与菜单项同一节奏），图标固定 18px；
 * - 视觉：默认文字色、hover/焦点走强调色软底 + 强调色，焦点环 --ui-focus-shadow，
 *   模式按钮的「当前处于 LLM Wiki」由 aria-pressed 表达强调色。四风格 × 三密度全部由
 *   根元素属性下的 --ui-* 变量自动生效，组件内不写风格/密度分支（UI-15）。
 * ========================================================================== */
.menu-bar-actions {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: 2px;
    height: 100%;
    margin-left: auto;
    padding: 0 8px;
    box-sizing: border-box;
}

.menu-bar-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--ui-row-height, 28px);
    height: var(--ui-row-height, 28px);
    padding: 0;
    border: var(--ui-hairline-width, 1px) solid transparent;
    border-radius: var(--ui-radius-sm, 2px);
    background: transparent;
    appearance: none;
    color: var(--ui-text);
    fill: currentColor;
    font-family: inherit;
    line-height: 1;
    cursor: default;
    transition:
        background-color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

/* 悬停与菜单项一致：强调色软底 + 强调色文字（COMPONENTS.md §2） */
.menu-bar-action:hover {
    background-color: var(--ui-accent-soft);
    color: var(--ui-accent);
}

/* 键盘焦点必须可见（focus-ring 令牌；不依赖浏览器默认 outline） */
.menu-bar-action:focus-visible {
    outline: none;
    background-color: var(--ui-accent-soft);
    color: var(--ui-accent);
    box-shadow: var(--ui-focus-shadow);
}

/*
 * Alt 激活态（.menu-bar--alt-active）下按钮仍可用：与菜单项一致，脚本化聚焦期间用
 * 同一 focus-ring 令牌兜底可见反馈；按钮不参与 roving tabindex / 字母助记符。
 */
.menu-bar--alt-active .menu-bar-action:focus {
    outline: none;
    background-color: var(--ui-accent-soft);
    color: var(--ui-accent);
    box-shadow: var(--ui-focus-shadow);
}

/* 激活态：工作区模式按钮表示「当前处于 LLM Wiki 模式」 */
/* 三态视图按钮组：编辑 / 预览 / 分屏 */
.menu-bar-view-modes {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-sunken);
}

.menu-bar-view-modes .view-mode-btn {
    width: 26px;
    height: 26px;
}

.view-mode-btn.on {
    background: var(--ui-bg-elevated);
    color: var(--ui-accent);
    box-shadow: var(--ui-shadow-1);
}

/* 传统工作区 / LLM Wiki 单按钮 */
.menu-bar-mode-button {
    height: 26px;
    padding: 0 10px;
    border: var(--ui-hairline-width, 1px) solid transparent;
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-sunken);
    color: var(--ui-text-secondary);
    font-size: var(--ui-font-size-sm, 12px);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
}

.menu-bar-mode-button:hover {
    color: var(--ui-accent);
}

.menu-bar-mode-button.on {
    background: var(--ui-accent-soft);
    color: var(--ui-accent);
    font-weight: 500;
}

.menu-bar-mode-button:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.menu-bar-action[aria-pressed='true'] {
    color: var(--ui-accent);
    border-color: var(--ui-accent);
}

/* 纯图标：18px 居中对齐（24 网格 SVG 视觉重量与 13px 菜单文字相当） */
.menu-bar-action svg {
    display: block;
    width: 18px;
    height: 18px;
}

/*
 * Alt+字母助记符提示（REQ-13，1.5.6）：
 * - 仅 Alt 激活态下显示（Windows 菜单惯例：按住 Alt 时字母助记符变为可见）；
 * - 用 ::after + attr(data-mnemonic) 生成「字母下划线」，不写入菜单 DOM 文案、
 *   不改变可访问名称（读屏通过按钮的 aria-keyshortcuts="Alt+F" 获知）；
 * - 未激活时 content: none，不占位、不改变既有菜单布局（默认态与 1.5.5 完全一致）。
 */
.menu-item::after {
    content: none;
}

.menu-bar--alt-active .menu-item::after {
    content: attr(data-mnemonic);
    display: inline;
    margin-left: 2px;
    font-size: 0.92em;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 2px;
}

/* 子菜单定位容器（fixed 跟随菜单项；Teleport 到 body 后仍受本 scoped 样式约束） */
.submenu-container {
    position: fixed;
    /* 下拉层级走统一 z-index 令牌（替代旧值 10000） */
    z-index: var(--ui-z-dropdown, 40);
    pointer-events: auto;
}

/* 下拉弹出动效：180ms 淡入 + 4px 位移（视觉升级方案 §3.4） */
.submenu-fade-enter-active,
.submenu-fade-leave-active {
    transition:
        opacity var(--ui-duration-pop, 180ms) var(--ui-ease-standard, ease),
        transform var(--ui-duration-pop, 180ms) var(--ui-ease-standard, ease);
}

.submenu-fade-enter-from,
.submenu-fade-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

/* 系统「减少动效」：仅保留极短淡入 */
@media (prefers-reduced-motion: reduce) {
    .submenu-fade-enter-active,
    .submenu-fade-leave-active {
        transition-duration: 100ms;
    }
}
</style>

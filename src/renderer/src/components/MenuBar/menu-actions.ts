import * as Templates from '../../common/templates'
import EventBus from '@renderer/common/event-bus/event-bus'
import { getConfigStore } from '@renderer/common/useConfigStore'
import { IPC } from '../../../../shared/ipc-channels'
// 第 4 批 P3：裸 console.* 收敛到渲染层统一日志出口（失败降级逻辑保持不变）
import { logger } from '../../common/logger'
// ARC-14：插件工具显示事件名收敛至 EventBus 集中常量（menu-consts 仅保留兼容 re-export）
import { EVENT_BUS } from '../../common/event-bus/event-bus-events'
// 1.5.2 E6：日常记录入口（今日日记 / 快速收件箱）统一走渲染层 common/capture-actions
import { openOrCreateCaptureEntry, showCaptureFeatureDisabled } from '../../common/capture-actions'
// 1.5.2 E1：剪贴板剪藏入口（新笔记 / 插入当前笔记）统一走渲染层 common/clip-capture-actions
import {
    captureClipToEditor,
    captureClipToNote,
    showClipCaptureFeatureDisabled
} from '../../common/clip-capture-actions'
// 1.5.2 E3：图片 OCR 入口（识别剪贴板图片文字并插入 / 复制）统一走 common/ocr-actions
import {
    ocrClipboardToClipboard,
    ocrClipboardToEditor,
    showImageOcrFeatureDisabled
} from '../../common/ocr-actions'
import { toggleWritingMode } from '../Markdown/writing/useWritingMode'
import { useFeatureFlags } from '../../composables/useFeatureFlags'
import {
    openCommandPalette,
    openQuickOpen,
    openWorkspaceSearch
} from '../search/search-overlay-state'
// M3（结构优化第 5 批）：15 项 Material 扩展语法 id 由 shared 单一 manifest 派生，
// 不再维护本文件内的字面量数组（与 menu-config 菜单、MaterialSyntaxDialog 功能项同源）。
import {
    MATERIAL_SYNTAX_FEATURE_IDS,
    getMaterialSyntaxMenuAction
} from '../../../../shared/constants/ui/material-syntax'
// M3（结构优化收尾）：插件工具动作前缀与 38 项 id 由 shared 单一 manifest 派生。
import { PLUGIN_TOOL_ACTION_PREFIX } from '../../../../shared/constants/app/plugin-tools-manifest'
// 1.5.6：「插件 → 插件搜索」入口动作 id 与菜单数据同源（menu-config.ts 声明并导出）
import { INITIALIZE_LLM_WIKI_MENU_ACTION, PLUGIN_SEARCH_MENU_ACTION } from './menu-config'
// 1.5.7 LLM Wiki L1：初始化工作区（raw/ 与 wiki/）渲染层入口动作（菜单/命令面板/设置页共用）
import { initializeLlmWiki } from '../../common/llm-wiki-actions'
// 1.5.7 LLM Wiki L4：关系图谱对话框（视图菜单入口；显隐状态为模块单例，宿主 SearchOverlayHost 挂载）
import { GRAPH_DIALOG_MENU_ACTION, openGraphDialogState } from '../Graph/graph-dialog-state'
// 1.5.7 体验微调（用户反馈）：AI 助手独立对话框（设置菜单入口；显隐状态为模块单例，
// 宿主 BaiZeNotes.vue 挂载，panel 复用原系统设置第 7 页签的 AiAssistantPanel）
import {
    AI_ASSISTANT_DIALOG_MENU_ACTION,
    openAiAssistantDialogState
} from '../dialogs/complex/ai-assistant-dialog-state'
// 1.5.7 设置菜单分类重组（方案 B）：「外观与主题」入口动作 id（沿用历史 setting:theme，
// 仍经 configStore.showDialog('themeSettings') 打开既有对话框宿主，不转发主进程）
import { APPEARANCE_THEME_DIALOG_MENU_ACTION } from '../dialogs/complex/theme-setting/appearance-theme-dialog-state'
// 1.5.7 设置菜单分类重组（方案 B）：新增「设置 → 关于」纯渲染层对话框
//（显隐状态为模块单例，宿主 BaiZeNotes.vue 挂载）
import {
    ABOUT_DIALOG_MENU_ACTION,
    openAboutDialogState
} from '../dialogs/complex/about-dialog-state'
// 1.5.7 菜单可配置化批次 C：「设置 → 菜单栏配置」（纯渲染层对话框；显隐状态为模块单例，
// 宿主 BaiZeNotes.vue 挂载，对话框内部三份草稿/校验/保存逻辑见 dialogs/complex/MenuBarConfigDialog.vue）。
import {
    MENU_BAR_CONFIG_DIALOG_MENU_ACTION,
    openMenuBarConfigDialogState
} from '../dialogs/complex/menu-bar-config-dialog-state'

/**
 * mkdocs-material 扩展语法插入入口（15 项，对应 menu-config.ts 的 Material 子菜单，
 * 除既有的 material:admonition 外的 15 项新语法）。
 *
 * 动作 id 契约：`baize:menu:insert:material:<featureId>`，命中后打开
 * configStore.showDialog('materialSyntax', { preset: <featureId> })，
 * 由 MaterialSyntaxDialog 按 preset 展示对应语法的说明与插入操作。
 *
 * M3（结构优化第 5 批）：featureId 清单与动作 id 均由 shared/constants/ui/material-syntax.ts
 * 单一 manifest 派生（原「本数组 + menu-config + i18n 三处同步」收敛为 manifest 一处新增）。
 */

/**
 * 「文件」菜单 → 最近文件/最近文件夹 的动作前缀。
 *
 * 动作 id 契约：`baize:menu:file:recent-file:<encodeURIComponent(绝对路径)>` /
 * `baize:menu:file:recent-folder:<encodeURIComponent(绝对路径)>`，由 MenuBar.vue
 * 打开「文件」菜单时按 window.api.file.recentList() 结果动态生成。
 *
 * 拦截理由：最近项数量与路径都是运行时数据，不进入静态 menuMap；本前缀动作不转发
 * 主进程 MENU.ACTION，而是直接 invoke OPEN_RECENT（主进程按当前最近列表重新做
 * 白名单校验后复用既有打开链路），避免把「最近项」变成任意路径打开后门。
 */
const RECENT_FILE_ACTION_PREFIX = 'baize:menu:file:recent-file:'
const RECENT_FOLDER_ACTION_PREFIX = 'baize:menu:file:recent-folder:'

/** 是否「最近项」菜单动作（文件/文件夹两种前缀） */
function isRecentMenuAction(action: string): boolean {
    return (
        action.startsWith(RECENT_FILE_ACTION_PREFIX) ||
        action.startsWith(RECENT_FOLDER_ACTION_PREFIX)
    )
}

/**
 * 打开最近项：解码路径 → invoke 主进程 openRecent → 失败经状态栏通道上报。
 * 失败不抛异常、不转发 MENU.ACTION（主进程失败时也会直接下发同一状态栏消息，
 * 渲染层 send 与主进程下发互不影响，不会重复打开任何文件）。
 */
function handleRecentMenuAction(action: string): void {
    const isFile = action.startsWith(RECENT_FILE_ACTION_PREFIX)
    const prefix = isFile ? RECENT_FILE_ACTION_PREFIX : RECENT_FOLDER_ACTION_PREFIX

    let target: string
    try {
        target = decodeURIComponent(action.slice(prefix.length))
    } catch (error) {
        logger.warn('[Menu] 最近项路径解码失败：', action, error)
        return
    }
    if (target.length === 0) {
        return
    }

    // 防御：测试桩/旧 preload 未暴露 file.openRecent 时静默降级（仅记录日志）
    const openRecent = window.api?.file?.openRecent
    if (typeof openRecent !== 'function') {
        logger.warn('[Menu] window.api.file.openRecent 不可用，无法打开最近项')
        return
    }

    void openRecent({ kind: isFile ? 'file' : 'folder', path: target })
        .then((result) => {
            if (!result?.ok && result?.message) {
                // 用户可见的失败提示由主进程 OPEN_RECENT 的 failRecentOpen 直接经
                // STATUS_BAR_UPDATE 下发；2026-11-18 删除原渲染层反向 send 空转分支
                // （主进程无该通道的 renderer→main 监听）。
                logger.warn('[Menu] 打开最近项失败：', result.message)
            }
        })
        .catch((error: unknown) => {
            logger.error('[Menu] 打开最近项失败：', error)
        })
}

export function HandleMenuAction(action: string) {
    // 「文件」菜单 → 最近文件/最近文件夹：最早拦截（运行时动态动作，不进入静态 menuMap，
    // 也不转发主进程 MENU.ACTION；主进程侧仅暴露受白名单约束的 OPEN_RECENT 通道）。
    if (isRecentMenuAction(action)) {
        handleRecentMenuAction(action)
        return
    }

    // ========== 1.5.7 LLM Wiki L1：文件 → 初始化 LLM Wiki ==========
    // 动作 id 为 `baize:file:initialize-llm-wiki`（不走 baize:menu: 前缀），必须在通用
    // 前缀/主进程回退分发之前精确命中：调用主进程白名单 invoke 通道创建工作区 raw/ 与
    // wiki/ 目录（幂等），成功/失败由 initializeLlmWiki 统一给出可见提示（LOG-08），
    // 不向主进程转发 IPC.MENU.ACTION（主进程无该菜单动作处理器）。
    if (action === INITIALIZE_LLM_WIKI_MENU_ACTION) {
        void initializeLlmWiki()
        return
    }

    // ========== 1.5.7 LLM Wiki L4：视图 → 关系图谱 ==========
    // 纯渲染层只读对话框：只切模块单例显隐（宿主 SearchOverlayHost 挂载 GraphDialog），
    // 数据来自既有 FILE.GET_WORKSPACE_INDEX；不向主进程转发 IPC.MENU.ACTION。
    if (action === GRAPH_DIALOG_MENU_ACTION) {
        openGraphDialogState()
        return
    }

    // ========== 1.5.7 体验微调（用户反馈）：设置 → AI 助手 ==========
    // AI 助手配置从「系统设置」对话框第 7 页签迁移为独立对话框（纯渲染层，不转发主进程
    // IPC.MENU.ACTION；主进程也没有该动作的 handler）。必须在通用回退分发之前精确命中，
    // 否则会漏到主进程形成点击无反应的死入口。
    if (action === AI_ASSISTANT_DIALOG_MENU_ACTION) {
        openAiAssistantDialogState()
        return
    }

    // ========== 1.5.7 菜单可配置化批次 C：设置 → 菜单栏配置 ==========
    // 纯渲染层对话框（在线 / AI 导航 / GitHub 三个菜单的可视化配置）。
    // 必须在通用回退分发之前精确命中：不转发主进程 IPC.MENU.ACTION（主进程无该动作 handler），
    // 否则会漏到主进程形成点击无反应的死入口。对话框内部保存/重置/重读/导入/导出/打开目录
    // 全部经受限 IPC（MENU_CONFIG.*）完成，配置变更后 store 自动刷新、菜单即时重建。
    if (action === MENU_BAR_CONFIG_DIALOG_MENU_ACTION) {
        openMenuBarConfigDialogState()
        return
    }

    // ========== 1.5.7 设置菜单分类重组（方案 B）：设置 → 关于 ==========
    // 纯渲染层对话框（版本 / 运行环境 / 项目主页 / 检查更新 / 开源许可）。
    // 必须在通用回退分发之前精确命中：不转发主进程 IPC.MENU.ACTION
    //（主进程没有该动作 handler），否则会形成点击无反应的死入口。
    if (action === ABOUT_DIALOG_MENU_ACTION) {
        openAboutDialogState()
        return
    }

    // 获取配置 store
    const configStore = getConfigStore()

    // ========== 前端可直接处理的对话框 ==========

    // 外观与主题对话框（1.5.7 设置菜单分类重组：原「主题设置」扩展而来；
    // 动作 id 沿用 baize:menu:setting:theme，保证既有拦截与外部引用兼容）
    if (action === APPEARANCE_THEME_DIALOG_MENU_ACTION) {
        configStore.showDialog('themeSettings')
        return
    }

    // 编辑器设置对话框
    // A-2/ARC-07：菜单实际 id 为 setting:monaco-editor（原分支误写 setting:editor，
    // 导致该动作漏到主进程路由到损坏的 HTML 对话框）；主进程树中对应 handler 已删除。
    if (action === 'baize:menu:setting:monaco-editor') {
        configStore.showDialog('editorSettings')
        return
    }

    // 系统设置对话框
    if (action === 'baize:menu:setting:system') {
        configStore.showDialog('systemSettings')
        return
    }

    // 快捷链接设置
    // A-2/ARC-07：菜单实际 id 为 setting:quick-link（原分支误写 setting:quicklinks）；
    // 主进程树中对应 handler 已删除。
    if (action === 'baize:menu:setting:quick-link') {
        configStore.showDialog('quickLinks')
        return
    }

    // 插入特殊文字
    if (action === 'baize:menu:insert:special-text') {
        configStore.showDialog('fontSelect')
        return
    }

    // 插入 Mermaid 图表：直接打开对话框，模板选择在对话框内完成
    if (action === 'baize:menu:insert:mermaid') {
        configStore.showDialog('mermaidEdit')
        return
    }

    // 插入 PlantUML 图表：直接打开对话框，模板选择在对话框内完成
    if (action === 'baize:menu:insert:plantuml') {
        configStore.showDialog('plantumlEdit')
        return
    }

    // 插入 Material 语法：直接打开对话框（默认选中第一项），不经过子菜单
    if (action === 'baize:menu:insert:material') {
        configStore.showDialog('materialSyntax')
        return
    }

    // 插入 Admonition
    if (action === 'baize:menu:insert:admonition') {
        configStore.showDialog('admonition')
        return
    }

    // 插入 Material 扩展语法（15 项 mkdocs-material 语法，见 MATERIAL_SYNTAX_FEATURE_IDS）
    // 动作 id 精确匹配 baize:menu:insert:material:<featureId>，打开 materialSyntax 对话框并
    // 通过 preset 指明语法类型；既有 material:admonition 不在此表内，保持原主进程对话框链路。
    for (const featureId of MATERIAL_SYNTAX_FEATURE_IDS) {
        if (action === getMaterialSyntaxMenuAction(featureId)) {
            configStore.showDialog('materialSyntax', { preset: featureId })
            return
        }
    }

    // 插入数学公式
    if (action === 'baize:menu:insert:math') {
        configStore.showDialog('mathText')
        return
    }

    // 插入图片
    if (action === 'baize:menu:insert:image') {
        configStore.showDialog('insertImage')
        return
    }

    // 插入/编辑表格：与工具栏共用统一表格编辑器（光标在表格内为编辑，否则插入）
    if (action === 'baize:menu:insert:md-table') {
        void import('../dialogs/medium/table-editor')
            .then((module) => module.openTableEditorForActiveEditor())
            .catch((error) => {
                logger.warn('[table] 菜单打开统一表格编辑器失败', error)
            })
        return
    }

    // 插入链接
    // A-2/ARC-07：菜单实际 id 为 insert:web-link（原分支误写 insert:link）；
    // 主进程树中对应 handler 已删除。
    if (action === 'baize:menu:insert:web-link') {
        configStore.showDialog('insertLink')
        return
    }

    // 新建文件/文件夹
    if (action === 'baize:menu:file:new') {
        // 获取当前打开文件的路径作为默认目录
        window.electron.ipcRenderer
            .invoke(IPC.FILE.GET_CURRENT_FILE_PATH)
            .then((dirPath: string) => {
                configStore.showDialog('createFileFolder', { dirPath })
            })
            .catch(() => {
                configStore.showDialog('createFileFolder', { dirPath: '' })
            })
        return
    }

    // 导入选项
    if (action === 'baize:menu:file:import') {
        configStore.showDialog('importOption')
        return
    }

    // 关于对话框
    if (action === 'baize:menu:help:about') {
        configStore.showDialog('helpAbout')
        return
    }

    // 使用指导（随安装包分发的本地 HTML，动态加载独立对话框，避免进入首屏）
    if (action === 'baize:menu:help:guide-html') {
        void import('../dialogs/help/usage-guide').then((module) => module.openUsageGuideDialog())
        return
    }

    // 联系我们
    // P1/C-06：统一 contact 动作 id——menu-config.ts 实际发送的是
    // 'baize:menu:help:contact-us'，而本文件历史分支拦截的是 'baize:menu:help:contact'
    // （id 错位），导致 contact-us 漏到主进程弹 JSDOM 版联系对话框、渲染层
    // Vue HelpContactUsDialog 永远不可达。现统一以菜单实际 id 为准并由渲染层
    // 展示 Vue 对话框（'contact' 作为历史别名保留，防止其他入口回归）。
    if (action === 'baize:menu:help:contact-us' || action === 'baize:menu:help:contact') {
        configStore.showDialog('helpContact')
        return
    }

    // 技术栈
    if (action === 'baize:menu:help:tech-stack') {
        configStore.showDialog('techStack')
        return
    }

    // ========== 1.5.6：插件 → 插件搜索（面板搜索入口视图） ==========
    // 注意顺序：本动作 id 也以 PLUGIN_TOOL_ACTION_PREFIX 开头，必须**先于**下方通用
    // 前缀拦截精确命中；否则会被当作某个插件工具 emit(PLUGIN_TOOL_SHOW)，而
    // '...:search' 不在 38 项注册表中 → 点击无反应/记录脏最近使用，形成死入口。
    // 语义：打开插件工具面板并进入搜索入口视图（空白查询展示最近使用 ≤20 项 + 全部工具），
    // 由 PluginTools.vue 监听 PLUGIN_SEARCH_SHOW 处理，不打开具体工具。
    if (action === PLUGIN_SEARCH_MENU_ACTION) {
        EventBus.$emit(EVENT_BUS.PLUGIN_SEARCH_SHOW)
        return
    }

    // ========== 需要主进程处理的菜单项 ==========

    // 插件菜单
    // FE-16/FE-17（task-23）三跳链路核对结论：
    //   menu-config.ts（pluginsMenu 由 shared/constants/app/plugin-tools-manifest.ts 的 manifest
    //   生成，空组已由 pruneEmptySubmenus 剔除，4 个已注册但缺入口的工具已并入 manifest）→
    //   本分支统一拦截所有 'baize:menu:plugins:*' 动作 →
    //   EventBus(PLUGIN_TOOL_SHOW) → PluginTools.vue 按 plugin-tools-const.ts 注册表渲染组件。
    // 主进程 menu-tools.ts 的 pluginsMenuHandlers 已在 P2 死代码清理中删除（唯一实现是向
    // 零监听的 OPEN_PLUGIN_TOOL 通道 send，属双死路径），因此本渲染层分支即最终落点，
    // 无需再转发主进程。M3：前缀常量与注册表均由同一 manifest 派生，一致性由
    // tests/unit/plugin/plugin_tools_manifest.test.ts 守护。
    if (action.startsWith(PLUGIN_TOOL_ACTION_PREFIX)) {
        EventBus.$emit(EVENT_BUS.PLUGIN_TOOL_SHOW, action)
        return
    }

    // 插入 Mermaid 模板
    if (action.startsWith('baize:menu:insert:mermaid:')) {
        const item = Templates.Mermaid.find((item) => item.menuAction === action)
        EventBus.$emit(EVENT_BUS.MONACO_INSERT_TEXT, item?.context)
        return
    }

    // 插入文本块模板
    if (action.startsWith('baize:menu:insert:textblock:')) {
        const item = Templates.TextBlock.find((item) => item.menuAction === action)
        EventBus.$emit(EVENT_BUS.MONACO_INSERT_TEXT, item?.context)
        return
    }

    // 插入写作模板
    if (action.startsWith('baize:menu:insert:writing:')) {
        const item = Templates.Writing.find((item) => item.menuAction === action)
        EventBus.$emit(EVENT_BUS.MONACO_USE_TEMPLATE, item?.context)
        return
    }

    // PlantUML 模板
    if (action.startsWith('baize:menu:insert:plantuml:')) {
        const item = Templates.PlantUML.find((item) => item.menuAction === action)
        EventBus.$emit(EVENT_BUS.MONACO_INSERT_TEXT, item?.context)
        return
    }

    // ========== FUN-09：编辑器交互动作（emit EventBus 事件，编辑器侧由 Monaco 代理实现） ==========

    // 视图 → 折叠/展开标题：全部折叠 / 全部展开 / 1~6 级标题
    // 事件名契约（勿改）：'editor-toggle-fold'
    if (action.startsWith('baize:menu:view:fold:')) {
        const level = action.split(':').pop()
        if (level === 'all-fold') {
            EventBus.$emit(EVENT_BUS.EDITOR_TOGGLE_FOLD, { mode: 'fold-all' })
        } else if (level === 'all-expand') {
            EventBus.$emit(EVENT_BUS.EDITOR_TOGGLE_FOLD, { mode: 'expand-all' })
        } else {
            // 'level1' ~ 'level6' → 按标题级别折叠；'unfold-level1' ~ 'unfold-level6' → 按级别展开
            const match = level?.match(/^(unfold-)?level([1-6])$/)
            if (match) {
                EventBus.$emit(EVENT_BUS.EDITOR_TOGGLE_FOLD, {
                    mode: match[1] ? 'unfold-level' : 'fold-level',
                    level: Number(match[2])
                })
            }
        }
        return
    }

    // 视图 → 显示/隐藏文章大纲
    // 事件名契约（勿改）：'editor-toggle-outline'
    // FUN-09：原主进程 handler 错误地 send 'baize:view:toggle-resource-manager'
    // （与资源管理器开关串线），现改为独立大纲事件，由 Monaco 代理实现监听。
    if (action === 'baize:menu:view:toggle-outline') {
        EventBus.$emit(EVENT_BUS.EDITOR_TOGGLE_OUTLINE)
        return
    }

    // ========== 1.5.1 默认能力：全工作区搜索 / 命令面板 ==========
    if (action === 'baize:menu:edit:workspace-search') {
        openWorkspaceSearch()
        return
    }
    if (action === 'baize:menu:edit:command-palette') {
        openCommandPalette()
        return
    }
    if (action === 'baize:menu:edit:quick-open') {
        openQuickOpen()
        return
    }

    // ========== 1.5.1 可选能力：文档历史 / Markdown lint ==========
    // 能力开关关闭时入口直接返回 false（不挂载宿主）；动态 import 保证不进首屏静态闭包。
    if (action === 'baize:menu:edit:document-history') {
        void import('../Markdown/history').then((module) => module.openFileHistory())
        return
    }
    if (action === 'baize:menu:edit:markdown-lint') {
        void import('../Markdown/lint').then((module) => module.openMarkdownLint())
        return
    }

    // ========== P0 写作体验：写作模式 / 风格检查 ==========
    if (action === 'baize:menu:view:layout-profiles') {
        void import('../dialogs/workspace-layout').then((module) =>
            module.openWorkspaceLayoutDialog()
        )
        return
    }

    if (action === 'baize:menu:view:writing-mode') {
        const { flags } = useFeatureFlags()
        if (!flags.writingMode) return
        toggleWritingMode()
        return
    }
    if (action === 'baize:menu:edit:writing-style-check') {
        const { flags } = useFeatureFlags()
        if (!flags.writingStyleCheck) return
        void import('../Markdown/writing-style').then((module) => module.openWritingStyleCheck())
        return
    }

    // ========== 1.5.1 本地知识库基座：属性 / 标签 / 链接 / 反链 ==========
    if (action === 'baize:menu:edit:front-matter') {
        void import('../Markdown/front-matter').then((module) => module.openFrontMatterDialog())
        return
    }
    if (action === 'baize:menu:edit:knowledge-tags') {
        void import('../Markdown/knowledge').then((module) => module.openKnowledgeDialog('tags'))
        return
    }
    if (action === 'baize:menu:edit:knowledge-links') {
        void import('../Markdown/knowledge').then((module) => module.openKnowledgeDialog('links'))
        return
    }
    if (action === 'baize:menu:edit:knowledge-backlinks') {
        void import('../Markdown/knowledge').then((module) =>
            module.openKnowledgeDialog('backlinks')
        )
        return
    }
    if (action === 'baize:menu:edit:attachments') {
        void import('../Markdown/attachments').then((module) => module.openAttachmentDialog())
        return
    }

    // 编辑 → 查找（在文件中查找）
    // 事件名契约（勿改）：'editor-trigger-find'
    if (action === 'baize:menu:edit:find-in-file') {
        EventBus.$emit(EVENT_BUS.EDITOR_TRIGGER_FIND)
        return
    }

    // 编辑 → 替换（在文件中替换）：同一事件携带 { mode: 'replace' } 区分
    if (action === 'baize:menu:edit:replace-in-file') {
        EventBus.$emit(EVENT_BUS.EDITOR_TRIGGER_FIND, { mode: 'replace' })
        return
    }

    // 编辑 → 跳转到行
    // 事件名契约（勿改）：'editor-jump-line'（payload 可选 { line }）
    // 行号收集统一复用 Monaco 自带「跳转到行」快捷输入（editor.action.gotoLine）：
    // 菜单点击只发事件（无 payload），由 MarkdownMonacoEditor 唤起 Monaco 快捷输入并校验行号；
    // 不再使用浏览器原生 window.prompt（alert/prompt 应用内化批次）。
    if (action === 'baize:menu:edit:go-line') {
        EventBus.$emit(EVENT_BUS.EDITOR_JUMP_LINE)
        return
    }

    // 工具 → 绘图工具（mermaid/plantuml）：复用既有模板插入事件（第一轮 FUN-07 的
    // insertTextBlockTemplates 链路，渲染端统一监听 'baize:notes:monaco-editor:insert-text'），
    // 从 templates 常量中取对应"基础框架"模板。
    // FUN-09：原主进程 handler send 'OpenFile' 通道全库无监听（点击无反应），已删除。
    if (action === 'baize:menu:tools:drawing:mermaid') {
        const item = Templates.Mermaid.find(
            (item) => item.menuAction === 'baize:menu:insert:mermaid:basic'
        )
        EventBus.$emit(EVENT_BUS.MONACO_INSERT_TEXT, item?.context)
        return
    }

    if (action === 'baize:menu:tools:drawing:plantuml') {
        const item = Templates.PlantUML.find(
            (item) => item.menuAction === 'baize:menu:insert:plantuml:basic'
        )
        EventBus.$emit(EVENT_BUS.MONACO_INSERT_TEXT, item?.context)
        return
    }

    // ========== 1.5.2 E6：今日日记 / 快速收件箱（可选能力 dailyNotes，默认关闭） ==========
    // 菜单项保持可见；开关关闭时直接给出「去设置开启」提示，不产生任何文件行为；
    // 开启后经 common/capture-actions 调用主进程白名单通道（渲染层只传 kind）。
    if (action === 'baize:menu:tools:daily-note' || action === 'baize:menu:tools:inbox-capture') {
        const { flags } = useFeatureFlags()
        if (!flags.dailyNotes) {
            showCaptureFeatureDisabled()
            return
        }
        openOrCreateCaptureEntry(action === 'baize:menu:tools:daily-note' ? 'daily' : 'inbox')
        return
    }

    // ========== 1.5.2 E1：剪贴板剪藏（可选能力 clipCapture，默认关闭） ==========
    // 菜单项保持可见；开关关闭时直接给出「去设置开启」提示，**不读取系统剪贴板**；
    // 开启后经 common/clip-capture-actions 读取剪贴板并复用 A8 转换/插入能力。
    if (
        action === 'baize:menu:tools:clip-to-note' ||
        action === 'baize:menu:tools:clip-to-editor'
    ) {
        const { flags } = useFeatureFlags()
        if (!flags.clipCapture) {
            showClipCaptureFeatureDisabled()
            return
        }
        if (action === 'baize:menu:tools:clip-to-note') {
            captureClipToNote()
        } else {
            captureClipToEditor()
        }
        return
    }

    // ========== 1.5.2 E3：图片 OCR（可选能力 imageOcr，默认关闭） ==========
    // 菜单项保持可见；开关关闭时提示开启，**不读取剪贴板、不调用 OCR 通道、不下载语言包**；
    // 开启后经 common/ocr-actions 读取剪贴板 PNG → 主进程本地 wasm 识别 → 插入/复制。
    if (action === 'baize:menu:tools:ocr-insert' || action === 'baize:menu:tools:ocr-copy') {
        const { flags } = useFeatureFlags()
        if (!flags.imageOcr) {
            showImageOcrFeatureDisabled()
            return
        }
        if (action === 'baize:menu:tools:ocr-insert') {
            ocrClipboardToEditor()
        } else {
            ocrClipboardToClipboard()
        }
        return
    }

    // 其他菜单动作通过 IPC 发送到主进程处理
    window.electron.ipcRenderer.send(IPC.MENU.ACTION, action)
}

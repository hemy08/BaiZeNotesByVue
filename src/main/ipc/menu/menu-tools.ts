/**
 * 1.5.7 菜单可配置化批次 B：在线 / AI 导航 / GitHub 菜单的主进程末跳（动态 URL 查询）。
 *
 * ## 为什么不再静态展开 handler 树
 * 批次 A 起三个菜单的默认值收敛到 `src/shared/constants/ui/default-menu-configs.ts`，并由
 * `src/main/config/menu-config-store.ts` 落盘为 `~/.baizenotes/config/*-menu-config.json`
 * （用户可增删条目、改名/改 URL、禁用条目、调整顺序）。菜单动作 id 即配置项 id，集合不再
 * 固定，无法再用「静态对象树 + `:` 分段命中」的旧实现，因此：
 * - `onlineMenuHandlers` / `aiMenuHandlers` / `githubMenuHandlers` 改为
 *   `DynamicMenuHandlerNode`（见 menu-handle.ts）——点击时把**完整动作 id** 交给
 *   `openConfiguredMenuUrl`，由它异步读取该菜单的用户配置并查条目；
 * - `menu-handle.ts` 的分发表结构不变（仍按域段找到 online / ai / github 三个节点），仅
 *   识别动态节点后直接调用 `resolve(action)`，其余菜单（file/edit/view/...）零改动。
 *
 * ## 查找与回退规则
 * 1. 条目 id === 动作 id（批次 A 已把「完整动作 id」写入配置，含 `baize:menu:` 前缀）；
 * 2. 配置读取失败（store 抛异常）或返回非 ok 时回退内置默认配置
 *    `DEFAULT_MENU_CONFIGS`（与 store 首次生成/损坏回退口径一致），保证菜单不空转；
 * 3. 命中但 `enabled === false` → 视为不可用（不打开网页，仅记日志）；
 * 4. URL 在打开前再经 `normalizeSafeExternalUrl` 协议白名单（http/https）复核，随后交给
 *    `OpenOnlineWebPage`（内部还会做一次 `isSafeExternalUrl` 判定）——安全校验不绕过；
 * 5. 不接收任何来自渲染层的 URL 参数：URL 唯一来源是主进程读取的配置文件。
 *
 * ## 为什么异步读取（每次点击读盘）
 * - `menu-handle.ts` 启动早期被引用，静态 import config 链会提前带入 electron/app-paths
 *   （沿用其既有「延迟加载」约定），故在 handler 内部动态 import；
 * - 配置可能被导入/重置/编辑后立即生效，不做进程内缓存可避免「保存后菜单仍打开旧 URL」；
 *   单个配置文件为 KB 级，点击频率低，读盘成本可忽略。
 *
 * ## 动态节点与静态映射
 * - 三个域节点为唯一运行时入口；`onlineSiteUrlMaps` / `aiMenuUrlMaps` 保留为**默认值参考**
 *   （与 shared 默认配置同源，供默认值回归测试与后续维护比对，不参与运行时跳转）。
 */
import { OpenOnlineWebPage } from '../../dialogs/dialogs'
import { IPC } from '../../../shared/ipc-channels'
import { DEFAULT_MENU_CONFIGS } from '../../../shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuItemConfig
} from '../../../shared/constants/ui/default-menu-configs'
import { logger } from '../../utils/logger'
import type { DynamicMenuHandlerNode } from './menu-handle'

export const toolsMenuHandlers = {
    mermaid: (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        mainWindow.webContents.send(IPC.DIALOG.OPEN_VUE_DIALOG, 'mermaidEdit')
    },
    katex: (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        mainWindow.webContents.send(IPC.DIALOG.OPEN_VUE_DIALOG, 'mathText')
    },
    table: (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        mainWindow.webContents.send(IPC.DIALOG.OPEN_VUE_DIALOG, 'mdSheet')
    },
    images: (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        mainWindow.webContents.send(IPC.DIALOG.OPEN_VUE_DIALOG, 'insertImage')
    }
    // FUN-09：'drawing'（绘图工具）原 send 'OpenFile' 通道全库无任何监听（点击无反应），
    // 已删除。菜单项改为插入 mermaid/plantuml 基础框架模板，由渲染层 menu_actions.ts
    // 复用模板插入事件链路（'baize:notes:monaco-editor:insert-text'）处理。
}

// P2 死代码清理：pluginsMenuHandlers（26 个插件工具 handler）已整体删除。
// 全仓无原生菜单，渲染层 menu_actions.ts 对所有 'baize:menu:plugins:*' 动作
// 优先拦截并 emit EventBus(PLUGIN_TOOL_SHOW) 直接展示组件；这些 handler 的唯一
// 实现是向 'baize:dialog:open-plugin-tool' 通道 send，而该通道渲染层零监听，
// 属"主进程菜单树不可达 + 通道无监听"的双死路径。OPEN_PLUGIN_TOOL 常量一并删除。

// ============================================================================
// 动态菜单域：动作 id → 用户配置项 → URL（批次 B）
// ============================================================================

/** 动态菜单域段（`baize:menu:<domain>:...` 的 domain）→ 菜单配置键 */
export const DYNAMIC_MENU_CONFIG_KEYS: Readonly<
    Record<'online' | 'ai' | 'github', MenuBarConfigKey>
> = {
    online: 'online',
    ai: 'ai-nav',
    github: 'github'
}

/**
 * 在菜单配置中按完整动作 id 查找条目（id 即菜单动作 id，批次 A 契约）。
 *
 * @param config 菜单配置（可为空/结构异常，安全返回 null）
 * @param action 完整菜单动作 id（来自主进程分发表的域段之后全部段，含前缀）
 */
export function findMenuItemByActionId(
    config: MenuBarConfig | null | undefined,
    action: string
): MenuItemConfig | null {
    if (!config || !Array.isArray(config.groups)) {
        return null
    }
    for (const group of config.groups) {
        if (!group || !Array.isArray(group.items)) {
            continue
        }
        const matched = group.items.find((item) => item && item.id === action)
        if (matched) {
            return matched
        }
    }
    return null
}

/**
 * 读取某个菜单的当前配置；读取失败/异常回退内置默认配置（菜单仍可正常使用）。
 *
 * @param menuKey 菜单配置键（online / ai-nav / github）
 */
async function resolveDynamicMenuConfig(menuKey: MenuBarConfigKey): Promise<MenuBarConfig> {
    try {
        const { getMenuConfigStore } = await import('../../config/menu-config-store.js')
        const result = await getMenuConfigStore().getMenuBarConfig(menuKey)
        if (result.ok) {
            return result.config
        }
        logger.warn(
            `[Menu] 读取菜单配置失败（key=${menuKey}），回退内置默认配置：${result.error ?? '未知原因'}`
        )
    } catch (error) {
        logger.warn(
            `[Menu] 读取菜单配置异常（key=${menuKey}），回退内置默认配置：${
                error instanceof Error ? error.message : String(error)
            }`
        )
    }
    return DEFAULT_MENU_CONFIGS[menuKey]
}

/**
 * 按动作 id 打开配置中的 URL（唯一跳转入口；未命中/禁用/URL 非法时不打开）。
 *
 * @returns 是否真正发起了网页打开（供单测断言；menu-handle 不消费返回值）
 */
export async function openConfiguredMenuUrl(
    menuKey: MenuBarConfigKey,
    action: string
): Promise<boolean> {
    const config = await resolveDynamicMenuConfig(menuKey)
    const item = findMenuItemByActionId(config, action)
    if (!item || item.enabled === false) {
        // 未知 id / 已删除 / 已禁用：菜单点击不应有任何弹窗（与既有「未知菜单动作」语义一致）
        logger.warn(`[Menu] 菜单动作未命中可用配置项（key=${menuKey}，action=${action}），已忽略`)
        return false
    }
    let safeUrl: string | null
    try {
        const { normalizeSafeExternalUrl } = await import('../../utils/security/security.js')
        safeUrl = normalizeSafeExternalUrl(item.url)
    } catch (error) {
        // 安全模块不可用时按失败关闭（宁可本次不跳转，也不绕过协议白名单）
        logger.error(
            `[Menu] 菜单 URL 安全校验模块不可用（action=${action}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return false
    }
    if (safeUrl === null) {
        logger.warn(`[Menu] 菜单配置 URL 不在允许协议内（action=${action}），已阻止打开`)
        return false
    }
    OpenOnlineWebPage(safeUrl)
    return true
}

/** 构造动态菜单域节点：resolve 同步返回「点击时再查询配置」的异步 handler */
function createDynamicMenuHandlers(menuKey: MenuBarConfigKey): DynamicMenuHandlerNode {
    return {
        dynamicMenuHandlers: true,
        resolve: (action: string) => () => openConfiguredMenuUrl(menuKey, action)
    }
}

/** 在线菜单（6 组 59 项默认值，用户可配置；点击按配置项 id 查 URL） */
export const onlineMenuHandlers: DynamicMenuHandlerNode = createDynamicMenuHandlers(
    DYNAMIC_MENU_CONFIG_KEYS.online
)

/** AI 导航菜单（9 组 70 项默认值，用户可配置；点击按配置项 id 查 URL） */
export const aiMenuHandlers: DynamicMenuHandlerNode = createDynamicMenuHandlers(
    DYNAMIC_MENU_CONFIG_KEYS.ai
)

/** GitHub 菜单（平铺 5 项默认值，用户可配置；点击按配置项 id 查 URL） */
export const githubMenuHandlers: DynamicMenuHandlerNode = createDynamicMenuHandlers(
    DYNAMIC_MENU_CONFIG_KEYS.github
)

// ============================================================================
// 默认值参考映射（批次 B 起不参与运行时跳转）
//
// 运行时 URL 唯一来源是「主进程读取的菜单配置」（见上方 openConfiguredMenuUrl）；
// 以下两张表保留为默认值回归比对/人工维护参考（tests/unit/menu/menu-config-defaults.test.ts
// 用它们交叉校验 shared 默认配置里的 URL 未被误改），不由渲染层或点击链路读取。
// ============================================================================

// ============ 在线菜单 1.5.7：按用途域补充站点（14 个） ============
// 数据源：用户确认的「在线菜单按用途域重构为 6 组 + 补充同类站点」方案。
// 约定：
// 1) 既有 45 个在线站点的 URL 真源已随批次 A 收敛到 shared 默认配置（不再在本文件展开）；
// 2) 新增站点的 URL 在此保留为默认值参考（渲染层菜单只存 id/labelKey，零 URL 副本）；
// 3) 统一官方干净地址 + https；实现前已逐条探测可达（见 tests/unit/menu/menu-online-sites.test.ts）；
// 4) 动作 id 契约：baize:menu:online:<group>:<slug>（与配置项 id 一致）。
export const onlineSiteUrlMaps: Record<string, Record<string, string>> = {
    // 文档处理：PDF / 图片 / 格式转换
    docs: {
        docsmall: 'https://docsmall.com/',
        ilovepdf: 'https://www.ilovepdf.com/',
        smallpdf: 'https://smallpdf.com/',
        pdf24: 'https://tools.pdf24.org/',
        tinypng: 'https://tinypng.com/',
        cloudconvert: 'https://cloudconvert.com/'
    },
    // 开发工具：JSON / 正则校验
    dev: {
        'json-cn': 'https://www.json.cn/',
        regex101: 'https://regex101.com/'
    },
    // 在线编辑器：白板 / 图表 / 云 IDE
    editor: {
        excalidraw: 'https://excalidraw.com/',
        drawio: 'https://app.diagrams.net/',
        codesandbox: 'https://codesandbox.io/'
    },
    // 团队与资源：京东凹凸实验室
    team: {
        aotu: 'https://aotu.io/'
    },
    // 云与部署：百度智能云 / 火山引擎
    cloud: {
        'baidu-cloud': 'https://cloud.baidu.com/',
        volcengine: 'https://www.volcengine.com/'
    }
}

// ============ AI 导航（task-50，9 组 70 项） ============
// 数据源：菜鸟 AI 导航（https://www.jyshare.com/ai/）精选 70 条核心条目（2026-11-15 核对页面）。
// 约定：
// 1) 统一官方干净地址：去掉 utm_* / cps_key / invitecode / redirect 等推广或返利参数；
// 2) 全部使用 https（菜单末跳统一 OpenOnlineWebPage 打开内置在线网页窗口）；
// 3) 表内容与 shared 默认配置一致（批次 B 起不参与运行时跳转，仅作默认值参考/回归比对）。
export const aiMenuUrlMaps: Record<string, Record<string, string>> = {
    hot: {
        chatgpt: 'https://chat.openai.com/',
        deepseek: 'https://www.deepseek.com/',
        doubao: 'https://www.doubao.com/',
        kimi: 'https://www.kimi.com/',
        tongyi: 'https://www.tongyi.com/',
        wenxin: 'https://yiyan.baidu.com/',
        yuanbao: 'https://yuanbao.tencent.com/',
        claude: 'https://claude.ai/',
        gemini: 'https://gemini.google.com/',
        grok: 'https://grok.com/',
        copilot: 'https://copilot.microsoft.com/',
        perplexity: 'https://www.perplexity.ai/',
        chatglm: 'https://chatglm.cn/',
        tiangong: 'https://www.tiangong.cn/'
    },
    coding: {
        cursor: 'https://www.cursor.so/',
        trae: 'https://www.trae.cn/',
        qoder: 'https://qoder.com/',
        'github-copilot': 'https://github.com/features/copilot',
        opencode: 'https://opencode.ai/',
        'google-ai-studio': 'https://aistudio.google.com/',
        'coding-plan': 'https://www.volcengine.com/activity/codingplan',
        zcode: 'https://zcode.z.ai/',
        'deepseek-harness': 'https://www.deepseek.com/harness'
    },
    image: {
        midjourney: 'https://www.midjourney.com/home',
        'stable-diffusion': 'https://stability.ai/',
        leonardo: 'https://leonardo.ai/',
        'adobe-firefly': 'https://firefly.adobe.com/',
        runway: 'https://runwayml.com/',
        canva: 'https://www.canva.com/',
        figma: 'https://www.figma.com/',
        'remove-bg': 'https://www.remove.bg/',
        clipdrop: 'https://clipdrop.co/',
        civitai: 'https://civitai.com/'
    },
    writing: {
        'notion-ai': 'https://www.notion.so/',
        grammarly: 'https://www.grammarly.com/',
        quillbot: 'https://quillbot.com/',
        gamma: 'https://gamma.app/',
        notebooklm: 'https://notebooklm.google.com/',
        metaso: 'https://metaso.cn/',
        poe: 'https://poe.com/'
    },
    office: {
        miro: 'https://miro.com/',
        'ima-copilot': 'https://ima.qq.com/',
        manus: 'https://manus.im/'
    },
    media: {
        suno: 'https://suno.com/',
        elevenlabs: 'https://elevenlabs.io/',
        veed: 'https://www.veed.io/',
        reccloud: 'https://reccloud.com/',
        turboscribe: 'https://turboscribe.ai/',
        genmo: 'https://www.genmo.ai/',
        kling: 'https://klingai.kuaishou.com/',
        hailuo: 'https://hailuoai.com/'
    },
    agent: {
        openclaw: 'https://openclaw.ai/',
        kimiclaw: 'https://www.kimi.com/bot',
        autoclaw: 'https://autoglm.zhipuai.cn/autoclaw/',
        maxclaw: 'https://agent.minimaxi.com/max-claw',
        arkclaw: 'https://www.volcengine.com/product/arkclaw',
        easyclaw: 'https://easyclaw.cn/',
        qoderwork: 'https://qwenwork.cn/',
        miaoda: 'https://www.miaoda.cn/',
        'agent-skills': 'https://skills.sh/',
        'skillhub-qq': 'https://skillhub.tencent.com/'
    },
    model: {
        'hugging-face': 'https://huggingface.co/',
        openrouter: 'https://openrouter.ai/',
        arena: 'https://arena.ai/leaderboard/agent',
        'artificial-analysis': 'https://artificialanalysis.ai/',
        'swe-bench': 'https://www.swebench.com/'
    },
    more: {
        'jyshare-ai': 'https://www.jyshare.com/ai/',
        'google-labs': 'https://labs.google/',
        skillsmp: 'https://skillsmp.com/zh',
        'character-ai': 'https://character.ai/'
    }
}

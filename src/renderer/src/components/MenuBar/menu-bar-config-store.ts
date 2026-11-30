/**
 * 1.5.7 菜单可配置化批次 B：渲染层菜单配置 store（模块级单例）。
 *
 * ## 职责
 * 1. 启动时并行拉取三份菜单配置（在线 / AI 导航 / GitHub，`MENU_CONFIG.GET`），供 MenuBar
 *    动态构建子菜单；失败/异常时逐份回退 `DEFAULT_MENU_CONFIGS` 并记录 error（**不阻塞菜单**，
 *    首帧由 MenuBar 用默认值渲染，配置到达后再刷新，无空窗）；
 * 2. 提供 SAVE / RESET / RELOAD / EXPORT / IMPORT 六个 IPC 操作的渲染层封装（批次 C 的
 *    可视化配置对话框直接复用，配置变更后统一刷新 store → 菜单即时更新）；
 * 3. `refreshMenuBarConfigs()` 强制重读（SAVE / RESET / RELOAD / IMPORT 成功后由本模块
 *    自动调用，批次 C 也可在外部修改配置后手动调用）。
 *
 * ## 并发与幂等
 * - `loadMenuBarConfigs()` 只真正请求一次（loaded 后直接返回）；并发调用复用同一个
 *   in-flight Promise，避免应用启动多处入口重复请求（3 份配置各 1 次 GET）；
 * - 刷新采用「整体重新 GET 三份」而非局部打补丁：配置量小（59/70/5 项）、点击频率低，
 *   整体重读保证与磁盘状态一致，也避免 SAVE 返回结构缺字段时的局部状态不一致。
 *
 * ## 安全边界
 * - 只经 preload 暴露的受限 ipcRenderer.invoke 访问主进程（白名单 6 通道）；
 * - 请求载荷只允许固定菜单键（主进程再校验一次），不传路径/URL；
 * - 主进程返回结构在渲染层做轻量形状校验（version/groups），异常结构按失败回退默认值。
 */
import { reactive } from 'vue'
import { IPC } from '../../../../shared/ipc-channels'
import { DEFAULT_MENU_CONFIGS } from '../../../../shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey
} from '../../../../shared/constants/ui/default-menu-configs'
import type {
    MenuConfigExportResult,
    MenuConfigGetResult,
    MenuConfigImportResult,
    MenuConfigOpenDirResult,
    MenuConfigReloadResult,
    MenuConfigResetResult,
    MenuConfigSaveResult
} from '../../../../shared/types/ipc'
import type { MenuBarConfigSnapshot } from './menu-bar-config-to-menu'
import { logger } from '../../common/logger'

/** 三份配置在渲染层状态中的字段名（配置键 ai-nav → 状态字段 aiNav） */
type MenuBarConfigStateField = 'online' | 'aiNav' | 'github'

/** 菜单配置键 → store 状态字段 */
const STATE_FIELD_BY_CONFIG_KEY: Readonly<Record<MenuBarConfigKey, MenuBarConfigStateField>> = {
    online: 'online',
    'ai-nav': 'aiNav',
    github: 'github'
}

/** 菜单配置键的固定顺序（并行加载/测试断言共用） */
const MENU_CONFIG_KEYS: readonly MenuBarConfigKey[] = ['online', 'ai-nav', 'github']

/** 渲染层菜单配置状态（模块级单例；MenuBar 直接读取以重建菜单树） */
export interface MenuBarConfigState {
    /** 在线菜单配置（undefined = 尚未加载/加载失败，消费方回退默认值） */
    online?: MenuBarConfig
    /** AI 导航菜单配置（同上） */
    aiNav?: MenuBarConfig
    /** GitHub 菜单配置（同上） */
    github?: MenuBarConfig
    /** 是否正在加载（供批次 C 的配置对话框显示加载态；MenuBar 不阻塞渲染） */
    loading: boolean
    /** 是否已完成首次加载（成功回退默认值也算完成） */
    loaded: boolean
    /** 最近一次加载的错误摘要（多个菜单键以「；」连接；成功后为 undefined） */
    error?: string
}

/** 模块级单例状态（MenuBar 通过读取本对象建立响应式依赖） */
export const menuBarConfigState = reactive<MenuBarConfigState>({
    loading: false,
    loaded: false
})

/** 受限 ipcRenderer 的最小接口（preload 暴露面；缺失/桩不完整时安全降级） */
interface MenuConfigIpcRenderer {
    invoke: (channel: string, payload?: unknown) => Promise<unknown>
}

/** 取受限 ipcRenderer；环境不支持（测试桩/旧 preload）返回 null，不抛异常 */
function getMenuConfigIpcRenderer(): MenuConfigIpcRenderer | null {
    if (typeof window === 'undefined') {
        return null
    }
    const ipcRenderer = window.electron?.ipcRenderer
    if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') {
        return null
    }
    return ipcRenderer as unknown as MenuConfigIpcRenderer
}

/** 轻量形状校验：主进程返回的配置至少满足 version=1 且 groups 为数组（完整校验在主进程） */
function isUsableMenuBarConfig(value: unknown): value is MenuBarConfig {
    if (!value || typeof value !== 'object') {
        return false
    }
    const candidate = value as { version?: unknown; groups?: unknown }
    return candidate.version === 1 && Array.isArray(candidate.groups)
}

/** 深拷贝默认配置（默认值常量只读；写入 state 的是独立副本，避免被下游意外修改） */
function cloneDefaultMenuBarConfig(key: MenuBarConfigKey): MenuBarConfig {
    return JSON.parse(JSON.stringify(DEFAULT_MENU_CONFIGS[key])) as MenuBarConfig
}

/** 读取单份配置的加载结果（成功携带配置，失败携带可读原因） */
interface LoadOneConfigOutcome {
    config?: MenuBarConfig
    error?: string
}

/**
 * 读取单份菜单配置（`MENU_CONFIG.GET`）。
 *
 * 失败语义：返回 `{ error }`，由调用方回退默认值；本函数不抛异常（菜单不允许被配置读取
 * 失败阻塞）。
 *
 * @param key 菜单配置键（主进程白名单校验固定三键）
 */
async function loadOneMenuBarConfig(key: MenuBarConfigKey): Promise<LoadOneConfigOutcome> {
    const ipcRenderer = getMenuConfigIpcRenderer()
    if (!ipcRenderer) {
        return { error: '受限 ipcRenderer 不可用' }
    }
    try {
        const raw = await ipcRenderer.invoke(IPC.MENU_CONFIG.GET, { menu: key })
        if (!raw || typeof raw !== 'object') {
            return { error: '主进程未返回有效的菜单配置' }
        }
        const result = raw as MenuConfigGetResult
        if (!result.ok) {
            return { error: result.error ?? '读取菜单配置失败' }
        }
        if (!isUsableMenuBarConfig(result.config)) {
            return { error: '主进程返回的菜单配置结构无效' }
        }
        // source=default 且带 error 表示用户配置损坏已回退默认：配置可用，但保留错误提示
        return {
            config: result.config,
            ...(result.error ? { error: result.error } : {})
        }
    } catch (error) {
        return {
            error: `读取菜单配置异常：${error instanceof Error ? error.message : String(error)}`
        }
    }
}

/** 首次加载的单飞 Promise（并发调用复用，避免重复请求三份配置） */
let inFlightLoad: Promise<void> | null = null

/** 执行一次完整加载：三份配置并行 GET，逐份回退默认值并聚合错误 */
async function runLoadMenuBarConfigs(): Promise<void> {
    menuBarConfigState.loading = true
    try {
        const outcomes = await Promise.all(
            MENU_CONFIG_KEYS.map(async (key) => ({
                key,
                outcome: await loadOneMenuBarConfig(key)
            }))
        )
        const errors: string[] = []
        for (const { key, outcome } of outcomes) {
            const field = STATE_FIELD_BY_CONFIG_KEY[key]
            menuBarConfigState[field] = outcome.config ?? cloneDefaultMenuBarConfig(key)
            if (outcome.error) {
                errors.push(`${key}: ${outcome.error}`)
                logger.warn(
                    `[MenuBarConfig] 读取菜单配置失败（key=${key}），已回退默认值：`,
                    outcome.error
                )
            }
        }
        menuBarConfigState.error = errors.length > 0 ? errors.join('；') : undefined
    } finally {
        // 成功/异常都结束 loading：菜单不做加载骨架，仅用于批次 C 的配置对话框展示加载态
        menuBarConfigState.loading = false
        menuBarConfigState.loaded = true
    }
}

/**
 * 加载三份菜单配置（幂等；并发调用共享同一次请求）。
 *
 * @returns 加载完成（含失败回退）后 resolve 的 Promise，不会 reject
 */
export async function loadMenuBarConfigs(): Promise<void> {
    if (menuBarConfigState.loaded) {
        return
    }
    if (inFlightLoad) {
        return inFlightLoad
    }
    inFlightLoad = runLoadMenuBarConfigs()
    try {
        await inFlightLoad
    } finally {
        inFlightLoad = null
    }
}

/**
 * 强制重新读取三份菜单配置（SAVE / RESET / RELOAD / IMPORT 成功后的统一刷新入口）。
 *
 * 说明：始终重新 GET（而非复用操作返回的 config），保证菜单与磁盘最终状态一致。
 */
export async function refreshMenuBarConfigs(): Promise<void> {
    if (inFlightLoad) {
        await inFlightLoad.catch(() => undefined)
    }
    inFlightLoad = runLoadMenuBarConfigs()
    try {
        await inFlightLoad
    } finally {
        inFlightLoad = null
    }
}

/** 当前配置快照（MenuBar 构建菜单树时读取；未加载字段为 undefined → 构建回退默认值） */
export function getMenuBarConfigSnapshot(): MenuBarConfigSnapshot {
    return {
        online: menuBarConfigState.online,
        aiNav: menuBarConfigState.aiNav,
        github: menuBarConfigState.github
    }
}

/** 读取指定菜单的配置；未加载/加载失败时回退默认值（供批次 C 配置对话框初始数据） */
export function getMenuBarConfigOrDefault(key: MenuBarConfigKey): MenuBarConfig {
    const field = STATE_FIELD_BY_CONFIG_KEY[key]
    const current = menuBarConfigState[field]
    return current ?? cloneDefaultMenuBarConfig(key)
}

/** 单次菜单配置操作的实际 invoke 动作（调用方闭包内直接引用 IPC 常量，便于白名单扫描） */
type MenuConfigActionInvoker = (ipcRenderer: MenuConfigIpcRenderer) => Promise<unknown>

/** 统一的配置操作封装：ipcRenderer 不可用/调用异常/返回非对象均归一化为失败对象 */
async function runMenuConfigAction<Result extends { ok: boolean; error?: string }>(
    invokeAction: MenuConfigActionInvoker,
    unavailableMessage: string
): Promise<Result> {
    const ipcRenderer = getMenuConfigIpcRenderer()
    if (!ipcRenderer) {
        logger.warn(`[MenuBarConfig] ${unavailableMessage}：受限 ipcRenderer 不可用`)
        return { ok: false, error: `${unavailableMessage}：受限 ipcRenderer 不可用` } as Result
    }
    try {
        const raw = await invokeAction(ipcRenderer)
        if (!raw || typeof raw !== 'object') {
            return { ok: false, error: unavailableMessage } as Result
        }
        return raw as Result
    } catch (error) {
        const message = `${unavailableMessage}：${
            error instanceof Error ? error.message : String(error)
        }`
        logger.warn(`[MenuBarConfig] ${message}`)
        return { ok: false, error: message } as Result
    }
}

/** 保存指定菜单配置（成功后刷新菜单） */
export async function saveMenuBarConfig(
    menu: MenuBarConfigKey,
    config: MenuBarConfig
): Promise<MenuConfigSaveResult> {
    const result = await runMenuConfigAction<MenuConfigSaveResult>(
        (ipcRenderer) => ipcRenderer.invoke(IPC.MENU_CONFIG.SAVE, { menu, config }),
        '保存菜单配置失败'
    )
    if (result.ok) {
        await refreshMenuBarConfigs()
    }
    return result
}

/** 重置指定菜单为默认配置（成功后刷新菜单） */
export async function resetMenuBarConfig(menu: MenuBarConfigKey): Promise<MenuConfigResetResult> {
    const result = await runMenuConfigAction<MenuConfigResetResult>(
        (ipcRenderer) => ipcRenderer.invoke(IPC.MENU_CONFIG.RESET, { menu }),
        '重置菜单配置失败'
    )
    if (result.ok) {
        await refreshMenuBarConfigs()
    }
    return result
}

/** 从磁盘重读指定菜单配置（成功后刷新菜单） */
export async function reloadMenuBarConfig(menu: MenuBarConfigKey): Promise<MenuConfigReloadResult> {
    const result = await runMenuConfigAction<MenuConfigReloadResult>(
        (ipcRenderer) => ipcRenderer.invoke(IPC.MENU_CONFIG.RELOAD, { menu }),
        '重读菜单配置失败'
    )
    if (result.ok) {
        await refreshMenuBarConfigs()
    }
    return result
}

/** 导出指定菜单配置到用户选择的位置（主进程弹出系统保存对话框） */
export async function exportMenuBarConfig(menu: MenuBarConfigKey): Promise<MenuConfigExportResult> {
    return runMenuConfigAction<MenuConfigExportResult>(
        (ipcRenderer) => ipcRenderer.invoke(IPC.MENU_CONFIG.EXPORT, { menu }),
        '导出菜单配置失败'
    )
}

/** 从用户选择的位置导入菜单配置（成功后刷新菜单） */
export async function importMenuBarConfig(menu: MenuBarConfigKey): Promise<MenuConfigImportResult> {
    const result = await runMenuConfigAction<MenuConfigImportResult>(
        (ipcRenderer) => ipcRenderer.invoke(IPC.MENU_CONFIG.IMPORT, { menu }),
        '导入菜单配置失败'
    )
    if (result.ok && !result.canceled) {
        await refreshMenuBarConfigs()
    }
    return result
}

/**
 * 打开菜单配置文件所在目录（1.5.7 批次 C；主进程确保目录存在后交给系统文件管理器）。
 *
 * 无参数通道：目录由主进程从固定配置目录常量生成，渲染层不传任何路径。
 * 不触发配置刷新（只打开目录，不改变磁盘内容）。
 */
export async function openMenuBarConfigDir(): Promise<MenuConfigOpenDirResult> {
    return runMenuConfigAction<MenuConfigOpenDirResult>(
        (ipcRenderer) => ipcRenderer.invoke(IPC.MENU_CONFIG.OPEN_DIR),
        '打开菜单配置文件目录失败'
    )
}

/**
 * 复位 store（仅单测使用：模块级单例在用例间需要独立起点）。
 *
 * 生产代码不调用；命名沿用项目既有 `reset*StateForTesting` 约定。
 */
export function resetMenuBarConfigStoreForTesting(): void {
    menuBarConfigState.online = undefined
    menuBarConfigState.aiNav = undefined
    menuBarConfigState.github = undefined
    menuBarConfigState.loading = false
    menuBarConfigState.loaded = false
    menuBarConfigState.error = undefined
    inFlightLoad = null
}

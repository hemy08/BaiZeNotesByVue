/**
 * 1.5.7 菜单可配置化批次 A/B：菜单配置 IPC（主进程侧，domain=menu-config，7 invoke）
 *
 * ## 链路（IPC-17 六步）
 * 1. 常量：`IPC.MENU_CONFIG.GET / SAVE / RESET / RELOAD / EXPORT / IMPORT / OPEN_DIR`
 *    （shared/ipc-channels.ts）；
 * 2. 契约：`MenuConfigTargetRequest / MenuConfigSaveRequest` 与五个返回结构 +
 *    IpcRequests / IpcResponses（shared/types/ipc.ts）；
 * 3. 白名单：build/generate/generate-preload-whitelist.js 生成（禁止手改）；
 * 4. 主进程：本模块注册 handler（withSenderCheck + payload 校验）→
 *    config/menu-config-store.ts（固定文件名/校验/原子写/损坏回退/mergeDefaults）；
 *    EXPORT / IMPORT 另经系统保存/打开对话框（路径只来自用户选择）；
 *    OPEN_DIR 只打开固定配置目录（`~/.baizenotes/config`，不存在先创建），
 *    不接受渲染层传入的任何路径；
 * 5. 渲染层：批次 C 的「设置 → 菜单栏配置」可视化对话框（三个 tab）；
 * 6. 测试：menu-config-ipc / menu-config-store + 通道命名/契约/白名单/注册门禁。
 *
 * ## 安全边界
 * - 七个通道全部 `handle` + `withSenderCheck`（仅主窗口可信；拒绝时返回既有统一拒绝对象）；
 * - payload 只接受固定菜单键（online / ai-nav / github），主进程据此映射固定文件名，
 *   渲染层不能指定任何路径；EXPORT / IMPORT 的文件路径只来自系统对话框用户选择；
 *   OPEN_DIR 无参数，目录由主进程 `getConfigPath()` 生成；
 * - 导入文件大小上限 `MENU_CONFIG_MAX_IMPORT_BYTES`（2 MiB），JSON 解析失败/结构非法
 *   返回结构化 error；合法文件仍走 store 的完整校验（URL 协议/上限/跳过非法条目）；
 * - 日志不记录完整 URL 列表（只记菜单键、组/条目数与问题摘要）。
 */
import { dialog, shell } from 'electron'
import { promises as fs } from 'fs'
import * as path from 'path'
import { IPC } from '../../../shared/ipc-channels'
import {
    MENU_CONFIG_FILE_NAMES,
    DEFAULT_MENU_CONFIG_KEYS
} from '../../../shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey
} from '../../../shared/constants/ui/default-menu-configs'
import type {
    MenuConfigExportResult,
    MenuConfigGetResult,
    MenuConfigImportResult,
    MenuConfigOpenDirResult,
    MenuConfigReloadResult,
    MenuConfigResetResult,
    MenuConfigSaveRequest,
    MenuConfigSaveResult,
    MenuConfigTargetRequest
} from '../../../shared/types/ipc'
import {
    createEmptyMenuBarConfig,
    getMenuConfigStore,
    isMenuBarConfigKey,
    MENU_CONFIG_MAX_IMPORT_BYTES,
    normalizeMenuBarConfig
} from '../../config/menu-config-store'
import { getLiveMainWindow } from '../../utils/app/app-state'
import { getConfigPath } from '../../utils/app/app-paths'
import { withSenderCheck } from '../../utils/ipc/ipc-security'
import { logger } from '../../utils/logger'
import { isPlainObject } from '../../../shared/utils/validate'
import { ipcListenerManager } from '../ipc-listener-manager'

/** 监听台账组件 ID（与各独立域模块口径一致：global-<domain>-ipc） */
export const MENU_CONFIG_IPC_COMPONENT_ID = 'global-menu-config-ipc'

/** 支持的菜单键提示文案（错误信息用；与 shared 白名单同源） */
const SUPPORTED_MENU_KEYS_TEXT = DEFAULT_MENU_CONFIG_KEYS.join(' / ')

/** payload 解析结果：成功携带已校验的强类型请求，失败携带中文可读原因 */
export type MenuConfigPayloadParseResult<T> = { ok: true; value: T } | { ok: false; error: string }

/**
 * 校验 `MENU_CONFIG.GET / RESET / RELOAD / EXPORT / IMPORT` 载荷（只允许固定菜单键）。
 *
 * @param payload 渲染层实参（不信任）
 */
export function parseMenuConfigTargetPayload(
    payload: unknown
): MenuConfigPayloadParseResult<MenuConfigTargetRequest> {
    if (!isPlainObject(payload)) {
        return { ok: false, error: '菜单配置参数必须是对象' }
    }
    if (!isMenuBarConfigKey(payload.menu)) {
        return { ok: false, error: `无效的菜单配置键（仅支持 ${SUPPORTED_MENU_KEYS_TEXT}）` }
    }
    return { ok: true, value: { menu: payload.menu } }
}

/**
 * 校验 `MENU_CONFIG.SAVE` 载荷：菜单键合法即可，config 内容交由 store 做权威校验
 * （结构非法返回结构化 error，非法条目跳过并提示；两层校验职责不重复）。
 */
export function parseMenuConfigSavePayload(
    payload: unknown
): MenuConfigPayloadParseResult<MenuConfigSaveRequest> {
    if (!isPlainObject(payload)) {
        return { ok: false, error: '保存菜单配置参数必须是对象' }
    }
    if (!isMenuBarConfigKey(payload.menu)) {
        return { ok: false, error: `无效的菜单配置键（仅支持 ${SUPPORTED_MENU_KEYS_TEXT}）` }
    }
    if (payload.config === undefined || payload.config === null) {
        return { ok: false, error: '保存菜单配置缺少 config 字段' }
    }
    return { ok: true, value: { menu: payload.menu, config: payload.config as MenuBarConfig } }
}

/** `MENU_CONFIG.GET` 业务入口（导出便于单测直接断言） */
export async function handleMenuConfigGet(payload: unknown): Promise<MenuConfigGetResult> {
    const parsed = parseMenuConfigTargetPayload(payload)
    if (!parsed.ok) {
        return {
            ok: false,
            config: createEmptyMenuBarConfig(),
            source: 'default',
            error: parsed.error
        }
    }
    try {
        return await getMenuConfigStore().getMenuBarConfig(parsed.value.menu)
    } catch (error) {
        logger.error(
            `[MenuConfig] 读取菜单配置异常（key=${parsed.value.menu}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return {
            ok: false,
            config: createEmptyMenuBarConfig(),
            source: 'default',
            error: '读取菜单配置失败'
        }
    }
}

/** `MENU_CONFIG.SAVE` 业务入口（store 校验 → 原子写 → 保存后重新校验） */
export async function handleMenuConfigSave(payload: unknown): Promise<MenuConfigSaveResult> {
    const parsed = parseMenuConfigSavePayload(payload)
    if (!parsed.ok) {
        return { ok: false, error: parsed.error }
    }
    try {
        return await getMenuConfigStore().saveMenuBarConfig(parsed.value.menu, parsed.value.config)
    } catch (error) {
        logger.error(
            `[MenuConfig] 保存菜单配置异常（key=${parsed.value.menu}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return { ok: false, error: '保存菜单配置失败' }
    }
}

/** `MENU_CONFIG.RESET` 业务入口（写回默认配置） */
export async function handleMenuConfigReset(payload: unknown): Promise<MenuConfigResetResult> {
    const parsed = parseMenuConfigTargetPayload(payload)
    if (!parsed.ok) {
        return { ok: false, error: parsed.error }
    }
    try {
        return await getMenuConfigStore().resetMenuBarConfig(parsed.value.menu)
    } catch (error) {
        logger.error(
            `[MenuConfig] 重置菜单配置异常（key=${parsed.value.menu}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return { ok: false, error: '重置菜单配置失败' }
    }
}

/** `MENU_CONFIG.RELOAD` 业务入口（从磁盘重读，不落盘） */
export async function handleMenuConfigReload(payload: unknown): Promise<MenuConfigReloadResult> {
    const parsed = parseMenuConfigTargetPayload(payload)
    if (!parsed.ok) {
        return {
            ok: false,
            config: createEmptyMenuBarConfig(),
            source: 'default',
            error: parsed.error
        }
    }
    try {
        return await getMenuConfigStore().reloadMenuBarConfig(parsed.value.menu)
    } catch (error) {
        logger.error(
            `[MenuConfig] 重读菜单配置异常（key=${parsed.value.menu}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return {
            ok: false,
            config: createEmptyMenuBarConfig(),
            source: 'default',
            error: '重读菜单配置失败'
        }
    }
}

/** 系统保存对话框选项（默认目录为用户配置目录，默认文件名为固定文件名） */
function buildExportDialogOptions(menu: MenuBarConfigKey): Electron.SaveDialogOptions {
    return {
        title: '导出菜单配置',
        defaultPath: path.join(getConfigPath(), MENU_CONFIG_FILE_NAMES[menu]),
        filters: [{ name: 'JSON 配置文件', extensions: ['json'] }]
    }
}

/** 系统打开对话框选项（默认目录为用户配置目录） */
function buildImportDialogOptions(menu: MenuBarConfigKey): Electron.OpenDialogOptions {
    return {
        title: '导入菜单配置',
        defaultPath: path.join(getConfigPath(), MENU_CONFIG_FILE_NAMES[menu]),
        properties: ['openFile'],
        filters: [{ name: 'JSON 配置文件', extensions: ['json'] }]
    }
}

/** `MENU_CONFIG.EXPORT` 业务入口：读取当前配置 → 系统保存对话框 → 写 JSON 文件 */
export async function handleMenuConfigExport(payload: unknown): Promise<MenuConfigExportResult> {
    const parsed = parseMenuConfigTargetPayload(payload)
    if (!parsed.ok) {
        return { ok: false, error: parsed.error }
    }
    const menu = parsed.value.menu
    try {
        const current = await getMenuConfigStore().getMenuBarConfig(menu)
        if (!current.ok || (current.source === 'default' && current.error)) {
            // 用户配置损坏时不导出「默认回退内容」，避免用户误以为导出的是自己的配置
            return { ok: false, error: current.error ?? '读取菜单配置失败，无法导出' }
        }
        const parent = getLiveMainWindow()
        const options = buildExportDialogOptions(menu)
        const dialogResult = parent
            ? await dialog.showSaveDialog(parent, options)
            : await dialog.showSaveDialog(options)
        if (dialogResult.canceled || !dialogResult.filePath) {
            return { ok: true, canceled: true }
        }
        await fs.writeFile(
            dialogResult.filePath,
            `${JSON.stringify(current.config, null, 2)}\n`,
            'utf-8'
        )
        logger.info(
            `[MenuConfig] 已导出菜单配置（key=${menu}，${current.config.groups.length} 组）`
        )
        return { ok: true, canceled: false, filePath: dialogResult.filePath }
    } catch (error) {
        logger.error(
            `[MenuConfig] 导出菜单配置异常（key=${menu}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return { ok: false, error: '导出菜单配置失败' }
    }
}

/**
 * 读取导入文件文本：先 stat 做大小上限，再一次性读入；失败返回结构化错误。
 *
 * @param filePath 用户经系统打开对话框选择的路径（唯一可信来源）
 */
async function readImportFileText(
    filePath: string
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
    try {
        const stat = await fs.stat(filePath)
        if (!stat.isFile()) {
            return { ok: false, error: '导入目标不是普通文件' }
        }
        if (stat.size > MENU_CONFIG_MAX_IMPORT_BYTES) {
            return { ok: false, error: '导入文件过大（上限 2 MiB）' }
        }
        return { ok: true, text: await fs.readFile(filePath, 'utf-8') }
    } catch (error) {
        logger.warn(
            `[MenuConfig] 读取导入文件失败：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return { ok: false, error: '读取导入文件失败' }
    }
}

/** `MENU_CONFIG.IMPORT` 业务入口：系统打开对话框 → 读文件 → 校验 → 写配置 */
export async function handleMenuConfigImport(payload: unknown): Promise<MenuConfigImportResult> {
    const parsed = parseMenuConfigTargetPayload(payload)
    if (!parsed.ok) {
        return { ok: false, error: parsed.error }
    }
    const menu = parsed.value.menu
    try {
        const parent = getLiveMainWindow()
        const options = buildImportDialogOptions(menu)
        const dialogResult = parent
            ? await dialog.showOpenDialog(parent, options)
            : await dialog.showOpenDialog(options)
        if (dialogResult.canceled || dialogResult.filePaths.length === 0) {
            return { ok: true, canceled: true }
        }
        const filePath = dialogResult.filePaths[0]
        const read = await readImportFileText(filePath)
        if (!read.ok) {
            return { ok: false, error: read.error }
        }
        let parsedJson: unknown
        try {
            parsedJson = JSON.parse(read.text) as unknown
        } catch {
            return { ok: false, error: '导入文件不是合法 JSON' }
        }
        // 先用同一套校验器快速判定结构；合法后再走 store 保存（应用 mergeDefaults 语义）
        const normalized = normalizeMenuBarConfig(parsedJson)
        if (!normalized.ok) {
            return {
                ok: false,
                error: `导入的菜单配置非法：${normalized.error ?? '结构校验失败'}`,
                ...(normalized.warnings.length > 0 ? { warnings: normalized.warnings } : {})
            }
        }
        const saved = await getMenuConfigStore().saveMenuBarConfig(menu, normalized.config)
        if (!saved.ok) {
            return {
                ok: false,
                error: saved.error ?? '导入菜单配置保存失败',
                ...(saved.warnings && saved.warnings.length > 0 ? { warnings: saved.warnings } : {})
            }
        }
        logger.info(`[MenuConfig] 已导入菜单配置（key=${menu}，配置文件条数已由 store 校验落盘）`)
        return {
            ok: true,
            canceled: false,
            ...(saved.config ? { config: saved.config } : {}),
            ...(saved.warnings && saved.warnings.length > 0 ? { warnings: saved.warnings } : {})
        }
    } catch (error) {
        logger.error(
            `[MenuConfig] 导入菜单配置异常（key=${menu}）：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return { ok: false, error: '导入菜单配置失败' }
    }
}

/**
 * `MENU_CONFIG.OPEN_DIR` 业务入口：确保用户配置目录存在后交给系统文件管理器打开。
 *
 * 语义与安全：
 * - 目录固定为 `getConfigPath()`（= `~/.baizenotes/config`），**完全忽略渲染层实参**
 *   （不接受任何路径/菜单键，避免把该通道变成任意目录打开后门）；
 * - 用户首次安装尚未写过任何配置时目录可能不存在：先 `mkdir` 递归创建再打开，
 *   不因目录缺失而失败；
 * - `shell.openPath` 成功返回空字符串、失败返回错误描述（Electron 约定），据此映射
 *   `{ ok: false, error }`；异常（mkdir 权限等）同样结构化返回，不向上抛。
 */
export async function handleMenuConfigOpenDir(): Promise<MenuConfigOpenDirResult> {
    const dir = getConfigPath()
    try {
        await fs.mkdir(dir, { recursive: true })
        const openResult = await shell.openPath(dir)
        if (openResult) {
            logger.warn(`[MenuConfig] 打开菜单配置目录失败：${openResult}`)
            return { ok: false, dir, error: `打开配置目录失败：${openResult}` }
        }
        logger.info('[MenuConfig] 已打开菜单配置目录')
        return { ok: true, dir }
    } catch (error) {
        logger.error(
            `[MenuConfig] 打开菜单配置目录异常：${
                error instanceof Error ? error.message : String(error)
            }`
        )
        return { ok: false, dir, error: '打开菜单配置文件目录失败' }
    }
}

/**
 * 注册菜单配置 IPC（7 个 invoke 通道，全部仅主窗口可信）。
 *
 * @param componentId 监听台账组件 ID（来源 registry 编排；缺省用本域常量）
 */
export function registerMenuConfigIpc(componentId: string = MENU_CONFIG_IPC_COMPONENT_ID): void {
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.GET,
        withSenderCheck(
            IPC.MENU_CONFIG.GET,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                handleMenuConfigGet(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.SAVE,
        withSenderCheck(
            IPC.MENU_CONFIG.SAVE,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                handleMenuConfigSave(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.RESET,
        withSenderCheck(
            IPC.MENU_CONFIG.RESET,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                handleMenuConfigReset(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.RELOAD,
        withSenderCheck(
            IPC.MENU_CONFIG.RELOAD,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                handleMenuConfigReload(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.EXPORT,
        withSenderCheck(
            IPC.MENU_CONFIG.EXPORT,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                handleMenuConfigExport(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.IMPORT,
        withSenderCheck(
            IPC.MENU_CONFIG.IMPORT,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                handleMenuConfigImport(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    // 1.5.7 批次 C：打开配置文件所在目录（无参；目录由主进程固定生成）。
    // handler 仍走 withSenderCheck（仅主窗口可信），但无需 payload 校验——实参被忽略。
    ipcListenerManager.registerHandleOnce(
        IPC.MENU_CONFIG.OPEN_DIR,
        withSenderCheck(IPC.MENU_CONFIG.OPEN_DIR, async () => handleMenuConfigOpenDir(), {
            kind: 'handle'
        }),
        componentId
    )
}

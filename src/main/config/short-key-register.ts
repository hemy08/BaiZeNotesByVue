/**
 * 全局快捷键注册模块
 * 用于注册应用级别的全局快捷键
 *
 * FUN-26：统一在既有 globalShortcut 机制上补齐菜单展示但此前未绑定的快捷键，
 * 动作语义与菜单点击保持一致（通道名与既有机制一致，与 F9-F12 直接 send 相同通道的模式对齐）：
 * - Ctrl+N / Ctrl+O / Ctrl+R / Ctrl+Shift+R / F4 此前仅有菜单展示文案、无任何绑定，
 *   现通过 globalShortcut 实际注册；
 * - Ctrl+S 已由编辑器侧绑定（hemy-editor-shortcut.ts 的 Monaco addCommand +
 *   MarkdownEditComponent.vue 窗口级监听），不再全局重复注册（否则会抢占键盘事件、
 *   破坏"先 flush 再落盘"的保存契约）；
 * - Ctrl+Z/Y/X/C/V/F/H/G 为 Monaco 原生键绑定（撤销/重做/剪贴板/查找替换/跳行），
 *   编辑器聚焦时即生效，菜单标注如实保留。
 *
 * AS-12（P3）安全加固：
 * 1. F12 打开/关闭 DevTools 仅开发环境注册（生产包不允许通过全局热键打开开发者工具，
 *    否则配合渲染层能力可绕过"生产禁用 DevTools"的默认保护）；
 * 2. 快捷键只注册一次：macOS activate 重建窗口时再次调用本函数只更新目标窗口引用，
 *    不再重复 globalShortcut.register（重复注册会返回 false 且旧回调仍绑定已销毁窗口，
 *    表现为热键失效或向已销毁 webContents 发送而抛错）；
 * 3. 回调发送前取"存活的目标窗口"，窗口已销毁时跳过发送并降级为警告日志。
 *
 * 注意：globalShortcut 为系统级热键（应用失焦时仍会抢占按键，与既有 F9-F12 机制一致），
 * 建议后续迁移到 webContents before-input-event 窗口级注册（见 r2-func-menu-changes.md 遗留项）。
 */

import { app, globalShortcut } from 'electron'
import { is } from '@electron-toolkit/utils'
import { OpenDirectory, ReloadDirFromDisk, GetCurrentFileDirectory } from '../utils/file-utils'
import { logger } from '../utils/logger'
// P2 F-07：重启意图协调（取消退出后不遗留 app.relaunch）
import { requestRelaunch } from '../utils/app/app-relaunch'
import { IPC } from '../../shared/ipc-channels'
// 结构优化第 2 批 2.4（M1）：快捷键注册状态迁移到 AppContext（进程内唯一上下文单例）
import { getAppContext } from '../app-context'

/**
 * AS-12：取仍存活的目标窗口；窗口已销毁/缺失时返回 null（调用方跳过动作）。
 * M1：目标窗口引用统一保存在 AppContext.shortKeys.targetWindow（窗口重建时更新）。
 */
function getLiveTargetWindow(): Electron.BrowserWindow | null {
    const targetWindow = getAppContext().shortKeys.targetWindow
    if (!targetWindow) {
        return null
    }
    try {
        const destroyed =
            typeof targetWindow.isDestroyed === 'function' ? targetWindow.isDestroyed() : false
        return destroyed ? null : targetWindow
    } catch {
        return null
    }
}

/** AS-12：向存活目标窗口发送通道消息；窗口不可用/发送异常时记录警告不抛出 */
function sendToLiveWindow(channel: string, ...args: unknown[]): void {
    const win = getLiveTargetWindow()
    if (!win) {
        logger.warn(`[ShortKey] 目标窗口不可用，跳过快捷键动作：${channel}`)
        return
    }
    try {
        win.webContents.send(channel, ...args)
    } catch (error) {
        logger.warn(`[ShortKey] 快捷键消息发送失败：${channel}`, error)
    }
}

/** AS-12：重置注册状态（仅供单元测试隔离；生产不得调用） */
export function resetShortKeysForTesting(): void {
    // M1：注册状态与目标窗口统一由 AppContext 持有
    getAppContext().shortKeys.registered = false
    getAppContext().shortKeys.targetWindow = null
}

export function RegisterShortKeys(mainWindow: Electron.BrowserWindow): void {
    // AS-12：重建窗口时只更新目标引用，不重复注册（避免旧回调残留 + register 返回 false）
    // M1：目标窗口与注册标记保存在 AppContext.shortKeys（进程内唯一）
    getAppContext().shortKeys.targetWindow = mainWindow
    if (getAppContext().shortKeys.registered) {
        return
    }
    getAppContext().shortKeys.registered = true

    // P3-6（安全剩余项）：注册失败/异常处理加固。
    // - globalShortcut.register 在 accelerator 非法、平台不支持（如部分 Wayland 环境）或
    //   被系统/其他应用占用时会返回 false 或抛错；单个失败不得中断其余快捷键注册；
    // - 失败项记录告警并汇总，便于用户排查“某个热键没反应”；
    // - 注册标记在循环前已置位：重建窗口时不会重复注册（重复注册返回 false 且旧回调
    //   仍绑定已销毁窗口），失败项也不做自动重试（避免占用风暴）。
    let registeredCount = 0
    let failedCount = 0
    const register = (accelerator: string, callback: () => void): boolean => {
        try {
            const ok = globalShortcut.register(accelerator, callback)
            if (!ok) {
                failedCount += 1
                logger.warn(
                    `[ShortKey] 注册快捷键失败（可能已被系统或其他应用占用）: ${accelerator}`
                )
                return false
            }
            registeredCount += 1
            return true
        } catch (error) {
            failedCount += 1
            logger.warn(
                `[ShortKey] 注册快捷键异常（已跳过该键，不影响其余热键）: ${accelerator}`,
                error
            )
            return false
        }
    }

    // ========== 视图切换（既有机制，保持原样） ==========

    register('F9', () => {
        sendToLiveWindow(IPC.VIEW.EDIT_MODE, null)
    })

    register('F10', () => {
        sendToLiveWindow(IPC.VIEW.PREVIEW_MODE, null)
    })

    register('F11', () => {
        sendToLiveWindow(IPC.VIEW.EDIT_PREVIEW_MODE, null)
    })

    // AS-12：仅开发环境注册 F12 DevTools 热键，生产包不提供"一键打开 DevTools"入口
    if (is.dev) {
        register('F12', () => {
            const win = getLiveTargetWindow()
            if (!win) {
                return
            }
            if (win.webContents.isDevToolsOpened()) {
                win.webContents.closeDevTools()
            } else {
                win.webContents.openDevTools()
            }
        })
    }

    // ========== FUN-26：补齐菜单标注但此前未绑定的文件菜单快捷键 ==========

    // Ctrl+N 新建：'baize:menu:file:new' 由渲染层 menu_actions.ts 接管
    // （先取当前文件目录再打开"创建文件/文件夹"对话框）。主进程侧直接取当前目录后
    // 走同一 'baize:dialog:open-vue' 通道（渲染层 handleOpenVueDialog → showDialog），
    // 行为与菜单点击一致。
    register('Ctrl+N', () => {
        sendToLiveWindow(IPC.DIALOG.OPEN_VUE_DIALOG, 'createFileFolder', {
            dirPath: GetCurrentFileDirectory()
        })
    })

    // Ctrl+O 打开文件夹：与菜单 'baize:menu:file:open-folder' 的主进程 handler 一致
    //（OpenDirectory 打开目录选择框）
    register('Ctrl+O', () => {
        const win = getLiveTargetWindow()
        if (win) {
            OpenDirectory(win).catch((err: unknown) => {
                logger.error('[ShortKey] 打开文件夹失败:', err)
            })
        }
    })

    // Ctrl+R 从磁盘重新加载：与菜单 'baize:menu:file:reload' 的 handler 一致
    //（ReloadDirFromDisk，含第一轮 D-6 脏状态保护）
    register('Ctrl+R', () => {
        ReloadDirFromDisk().catch((err: unknown) => {
            logger.error('[ShortKey] 从磁盘重新加载失败:', err)
        })
    })

    // Ctrl+Shift+R 重启应用：与菜单 'baize:menu:file:relaunch' 的 handler 一致
    // P2 F-07：只登记重启意图并请求退出，真正 relaunch 由 before-quit 在未保存确认
    // 放行后执行（用户取消退出时不遗留 relaunch 请求）
    register('Ctrl+Shift+R', () => {
        requestRelaunch()
    })

    // F4 退出：与菜单 'baize:menu:file:exit' 的 handler 一致（退出前落盘由
    // before-quit 的 flush→脏则保存链路兜底）
    register('F4', () => {
        app.quit()
    })

    // P3-6：汇总注册结果（失败仅告警，不抛错、不阻断启动；全失败时明确提示热键不可用）
    if (registeredCount === 0) {
        logger.error(`[ShortKey] 所有全局快捷键注册失败（共 ${failedCount} 项），热键功能不可用`)
    } else if (failedCount > 0) {
        logger.warn(
            `[ShortKey] 全局快捷键部分注册失败：成功 ${registeredCount} 项 / 失败 ${failedCount} 项`
        )
    }
}

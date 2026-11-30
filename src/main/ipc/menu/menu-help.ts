import * as dialogs from '../../dialogs/dialogs'
import { openExternalSafely } from '../../utils/security/security'
import { shell } from 'electron'
import path from 'path'
import { getAppResourcesPath } from '../../utils/app/app-paths'
import { logger } from '../../utils/logger'

/**
 * 帮助菜单 handler（结构优化第 2 批 2.1：原主进程 JSDOM 对话框已迁移为渲染层 Vue 对话框）。
 *
 * 本文件的帮助类动作统一经 `dialogs.Request*Dialog(mainWindow, ...)` 发送
 * `IPC.DIALOG.OPEN_VUE_DIALOG`，由渲染层 BaiZeNotes.vue 接收后打开对应 Vue + BaseDialog
 * 组件（快捷键说明 / 更新日志 / 版本发布说明）；主进程不再创建任何 JSDOM 对话框窗口。
 */
export const helpMenuHandlers = {
    'release-notes': {
        // REL-16：与 release-notes-data.ts / menu-config.ts 版本子菜单 / dialogMain 双语词典
        // 四处保持同序（最新在前）。1.6.1 开发中（最新发布版本为 1.6.0，2026-11-30）。
        'v1.6.1': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.6.1'),
        'v1.6.0': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.6.0'),
        'v1.5.8': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.8'),
        'v1.5.7': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.7'),
        'v1.5.6': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.6'),
        'v1.5.5': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.5'),
        'v1.5.2': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.2'),
        'v1.5.1': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.1'),
        'v1.5.0': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.5.0'),
        'v1.3.9': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.3.9'),
        'v1.3.5': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.3.5'),
        'v1.3.0': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.3.0'),
        'v1.2.2': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.2.2'),
        'v1.2.1': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.2.1'),
        'v1.2.0': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.2.0'),
        'v1.1.5': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.1.5'),
        'v1.1.3': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.1.3'),
        'v1.1.2': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.1.2'),
        'v1.1.1': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.1.1'),
        'v1.1.0': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.1.0'),
        'v1.0.2': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.0.2'),
        'v1.0.1': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.0.1'),
        'v1.0.0': (mainWindow: Electron.CrossProcessExports.BrowserWindow) =>
            dialogs.RequestReleaseNotesDialog(mainWindow, '1.0.0')
    },
    'change-log': () => {
        console.warn('[Menu] Change log not implemented yet')
    },
    shortkeys: (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        // FE-07：帮助 → 快捷键展示完整快捷键说明（只读）。第 2 批 2.1 起由渲染层
        // ShortcutKeysDialog.vue（BaseDialog 体系）呈现，主体不再创建 JSDOM 窗口。
        dialogs.RequestShortcutKeysDialog(mainWindow)
    },
    // P0 安全：帮助菜单的外部链接统一走 shell 协议白名单封装（固定 https 也走同一实现，
    // 保证主进程所有 openExternal 调用点行为一致、可审计）
    usage: () => {
        void openExternalSafely('https://hemy08.github.io/')
    },
    // 使用指导 PDF：固定随包资源路径（不接受渲染层入参），交系统 PDF 阅读器打开；
    // HTML 版由渲染层 menu-actions 拦截并在应用内展示，不进入主进程。
    'guide-pdf': () => {
        const pdfPath = path.join(getAppResourcesPath(), 'help', 'usage-guide.pdf')
        void shell.openPath(pdfPath).then((errorMessage) => {
            if (errorMessage) {
                logger.warn('[UsageGuide] 打开 PDF 使用指导失败：', errorMessage)
            }
        })
    },
    issues: () => {
        void openExternalSafely('https://github.com/hemy08/BaiZeNotesByVue/issues')
    },
    // P2 死代码清理：'tech-stack' / 'about' 的 JSDOM 对话框已删除——渲染层
    // menu_actions.ts 对这两个动作优先拦截并展示 Vue 对话框，主进程 handler 不可达。
    'update-log': (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        dialogs.RequestUpdateLogDialog(mainWindow)
    },
    home: () => {
        void openExternalSafely('https://github.com/hemy08/BaiZeNotesByVue')
    },
    update: (mainWindow: Electron.CrossProcessExports.BrowserWindow) => {
        // FUN-10/CMP-21：接入 electron-updater 检查更新，结果经对话框反馈；
        // 更新源为占位地址时诚实提示"未配置更新源"，不假装自动更新。
        // 动态 import 避免 electron-updater 在模块顶层被加载（测试环境无 Electron 运行时）
        // CQ-10：动态 import 失败必须有兜底，否则打包产物缺失依赖时产生 unhandledRejection，
        // 用户点击"检查更新"无任何反馈。
        void import('../../utils/storage/auto-updater.js')
            .then(({ checkForUpdatesAndNotify }) => checkForUpdatesAndNotify(mainWindow))
            .catch((error: unknown) => {
                console.warn('[Menu] 检查更新模块加载失败:', error)
            })
    }
    // P2/CQ-4：'contact-us' 主进程 handler 与 JSDOM 版 ShowHelpContactUsDialog 已删除。
    // 渲染层 menu-actions.ts 对 'baize:menu:help:contact-us'（及历史别名 'contact'）
    // 优先拦截并展示 Vue HelpContactUsDialog，菜单入口不会到达主进程；若其他入口
    // 恢复该动作，menu-handle 会以「Unknown menu action」告警而非静默打开第二套对话框。
}

/**
 * menu_file / menu_edit / menu_view / menu_help 菜单 handler 树单元测试
 * 覆盖：send 通道与参数、app.relaunch/quit、shell.openExternal、
 * 文件操作与对话框函数委托、编码切换、折叠级别参数
 * task-50 追加：AI 导航菜单动作 ↔ aiMenuHandlers 双向一致 + 末跳 URL 契约（https / 唯一 / 无推广参数）
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import path from 'node:path'

const treeMocks = vi.hoisted(() => ({
    relaunch: vi.fn(),
    quit: vi.fn(),
    // P2-7：「重启应用」只登记意图并请求退出，真正 relaunch 在 before-quit 确认放行后执行
    requestRelaunch: vi.fn(),
    openExternal: vi.fn(),
    openPath: vi.fn(),
    openOnlineWebPage: vi.fn(),
    openFile: vi.fn(),
    openDirectory: vi.fn(),
    saveActiveFile: vi.fn(),
    saveActiveFileAs: vi.fn(),
    reloadDirFromDisk: vi.fn(),
    insertImportFormFile: vi.fn(),
    exportToFile: vi.fn(),
    printActiveFile: vi.fn(),
    // 结构优化第 2 批 2.1（H3）：帮助类 JSDOM 对话框已迁移为渲染层 Vue 对话框，
    // menu-help 改为调用 Request*Dialog(mainWindow, ...) 发送 OPEN_VUE_DIALOG 请求。
    requestReleaseNotesDialog: vi.fn(),
    requestUpdateLogDialog: vi.fn(),
    requestShortcutKeysDialog: vi.fn(),
    // ET-7：menu-help 的 'update' handler 动态 import '../utils/auto-updater.js'，
    // 测试中替换为桩函数（避免在无 Electron 运行时的测试环境加载 electron-updater）
    checkForUpdatesAndNotify: vi.fn()
}))

// AS-12：视图 → 开发人员工具菜单动作按 is.dev 守卫，测试需要可切换开发/生产环境
const toolkitState = vi.hoisted(() => ({ is: { dev: true } }))
vi.mock('@electron-toolkit/utils', () => ({ is: toolkitState.is }))

// 视图开关持久化（task-49）：menu-view 动态 import editor-setting 写回唯一真源；
// 这里用最小替身隔离 electron-store/config 链（真实模块在无 Electron 运行时的
// 测试环境会在 getUserDataPath 处崩溃）。持久化行为的完整断言见
// tests/unit/menu/menu-view-editor-view-toggles.test.ts。
const editorSettingMocks = vi.hoisted(() => ({
    getEditorSetting: vi.fn(() => ({ lineNumbers: 'on', renderWhitespace: 'all' })),
    saveEditorSetting: vi.fn()
}))
vi.mock('../../../src/main/config/editor-setting', () => editorSettingMocks)

vi.mock('electron', () => ({
    app: {
        relaunch: treeMocks.relaunch,
        quit: treeMocks.quit,
        isPackaged: false,
        getAppPath: () => process.cwd()
    },
    shell: { openExternal: treeMocks.openExternal, openPath: treeMocks.openPath }
}))

vi.mock('../../../src/main/utils/file-utils/file-operations', () => ({
    OpenFile: treeMocks.openFile,
    OpenDirectory: treeMocks.openDirectory,
    SaveActiveFile: treeMocks.saveActiveFile,
    SaveActiveFileAs: treeMocks.saveActiveFileAs,
    ReloadDirFromDisk: treeMocks.reloadDirFromDisk
}))

vi.mock('../../../src/main/utils/file-utils/import', () => ({
    InsertImportFormFile: treeMocks.insertImportFormFile
}))

vi.mock('../../../src/main/utils/file-utils/export', () => ({
    ExportToFile: treeMocks.exportToFile,
    PrintActiveFile: treeMocks.printActiveFile
}))

vi.mock('../../../src/main/dialogs/dialogs', () => ({
    RequestReleaseNotesDialog: treeMocks.requestReleaseNotesDialog,
    RequestUpdateLogDialog: treeMocks.requestUpdateLogDialog,
    RequestShortcutKeysDialog: treeMocks.requestShortcutKeysDialog,
    // task-50：AI 导航 handler 树叶子的末跳统一为 OpenOnlineWebPage(url)
    OpenOnlineWebPage: treeMocks.openOnlineWebPage
}))

vi.mock('../../../src/main/utils/storage/auto-updater.js', () => ({
    checkForUpdatesAndNotify: treeMocks.checkForUpdatesAndNotify
}))

// P2-7：重启意图协调模块单独 mock（行为由 app-relaunch.test.ts / main-index.test.ts 覆盖）
vi.mock('../../../src/main/utils/app/app-relaunch', () => ({
    requestRelaunch: treeMocks.requestRelaunch
}))

// 1.5.7 菜单可配置化批次 B：在线 / AI 导航 / GitHub handler 改为动态节点，点击时内部
// 动态 import 配置 store 与安全工具。这里用替身提供默认配置并记录 URL 安全校验结果，
// 避免测试环境触碰 electron/app-paths 与真实文件系统（存储/校验逻辑由各自测试覆盖）。
const dynamicMenuMocks = vi.hoisted(() => ({
    getMenuBarConfig: vi.fn(),
    loggerWarn: vi.fn()
}))

vi.mock('../../../src/main/config/menu-config-store', () => ({
    getMenuConfigStore: () => ({ getMenuBarConfig: dynamicMenuMocks.getMenuBarConfig })
}))

// 安全工具保留真实实现（本文件已 mock electron，可像 menu-online-sites.test 一样直接加载
// 真实协议白名单纯函数）；动态 handler 打开前会再经 normalizeSafeExternalUrl 复核。

vi.mock('../../../src/main/utils/logger', () => ({
    logger: {
        debug: vi.fn(),
        info: vi.fn(),
        log: vi.fn(),
        warn: dynamicMenuMocks.loggerWarn,
        error: vi.fn()
    }
}))

import { IPC } from '../../../src/shared/ipc-channels'
import { DEFAULT_MENU_CONFIGS } from '../../../src/shared/constants/ui/default-menu-configs'
import type { MenuBarConfigKey } from '../../../src/shared/constants/ui/default-menu-configs'
import { fileMenuHandlers, codingMenuHandlers } from '../../../src/main/ipc/menu/menu-file'
import { editMenuHandlers } from '../../../src/main/ipc/menu/menu-edit'
import { viewMenuHandlers, insertMenuHandlers } from '../../../src/main/ipc/menu/menu-view'
import { helpMenuHandlers } from '../../../src/main/ipc/menu/menu-help'
import { aiMenuHandlers, aiMenuUrlMaps } from '../../../src/main/ipc/menu/menu-tools'
import type { DynamicMenuHandlerNode } from '../../../src/main/ipc/menu/menu-handle'
import { menuMap } from '../../../src/renderer/src/components/MenuBar/menu-config'

// 构造最小主窗口 mock
function makeWindow(): {
    webContents: { send: ReturnType<typeof vi.fn>; toggleDevTools: ReturnType<typeof vi.fn> }
} {
    return { webContents: { send: vi.fn(), toggleDevTools: vi.fn() } }
}

beforeEach(() => {
    for (const mock of Object.values(treeMocks)) {
        mock.mockClear()
    }
    toolkitState.is.dev = true
    editorSettingMocks.getEditorSetting.mockClear()
    editorSettingMocks.saveEditorSetting.mockClear()
    // 动态菜单域：默认返回各菜单的内置默认配置（与生产 store 缺失/损坏回退口径一致）
    dynamicMenuMocks.getMenuBarConfig.mockReset()
    dynamicMenuMocks.getMenuBarConfig.mockImplementation(async (key: MenuBarConfigKey) => ({
        ok: true,
        config: DEFAULT_MENU_CONFIGS[key],
        source: 'default'
    }))
    dynamicMenuMocks.loggerWarn.mockClear()
})

describe('fileMenuHandlers', () => {
    // 2026-11-19（第 2 批契约重构）：原实现发送 `{ isFolder: true/false }`，但渲染层
    // CreateFileFolderDialog 的 props 只有 title/dirPath，isFolder 无任何消费方，
    // 已作为死字段删除；新建文件/文件夹均以「无 data」打开同一对话框（类型由对话框内部选择）。
    it('should open the create dialog for new-file without dead isFolder payload', () => {
        const win = makeWindow()
        ;(fileMenuHandlers['new-file'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'createFileFolder'
        )
    })

    it('should open the create dialog for new-folder without dead isFolder payload', () => {
        const win = makeWindow()
        ;(fileMenuHandlers['new-folder'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'createFileFolder'
        )
    })

    it('should delegate save to SaveActiveFile', async () => {
        treeMocks.saveActiveFile.mockResolvedValue(undefined)
        // 生产实现返回 Promise<boolean>，测试只关心保存被调用，此处放宽返回值类型
        await (fileMenuHandlers['save'] as () => Promise<unknown>)()
        expect(treeMocks.saveActiveFile).toHaveBeenCalled()
    })

    it('should delegate open-file to OpenFile with the window', async () => {
        const win = makeWindow()
        await (fileMenuHandlers['open-file'] as (w: never) => Promise<void>)(win as never)
        expect(treeMocks.openFile).toHaveBeenCalledWith(win)
    })

    it('should delegate open-folder to OpenDirectory with the window', async () => {
        const win = makeWindow()
        await (fileMenuHandlers['open-folder'] as (w: never) => Promise<void>)(win as never)
        expect(treeMocks.openDirectory).toHaveBeenCalledWith(win)
    })

    it('should register a relaunch intent instead of calling app.relaunch immediately (P2-7)', () => {
        ;(fileMenuHandlers['relaunch'] as () => void)()
        // 重启意图交给 before-quit：用户取消退出时不会遗留 app.relaunch()
        expect(treeMocks.requestRelaunch).toHaveBeenCalledTimes(1)
        expect(treeMocks.relaunch).not.toHaveBeenCalled()
    })

    it('should quit the app for exit', () => {
        ;(fileMenuHandlers['exit'] as () => void)()
        expect(treeMocks.quit).toHaveBeenCalled()
        expect(treeMocks.relaunch).not.toHaveBeenCalled()
    })

    it('should insert word import via InsertImportFormFile with insert flag', () => {
        const win = makeWindow()
        const handler = (fileMenuHandlers.import as Record<string, unknown>)['word'] as (
            w: never
        ) => void
        handler(win as never)
        expect(treeMocks.insertImportFormFile).toHaveBeenCalledWith(win, 'word', true)
    })

    it('should export to pdf via ExportToFile', () => {
        const win = makeWindow()
        const handler = (fileMenuHandlers.export as Record<string, unknown>)['pdf'] as (
            w: never
        ) => void
        handler(win as never)
        expect(treeMocks.exportToFile).toHaveBeenCalledWith(win, 'pdf')
    })
})

describe('codingMenuHandlers', () => {
    it('should send open-with-encoding for each encoding entry', () => {
        const win = makeWindow()
        const handler = (codingMenuHandlers.encoding as Record<string, unknown>)['gbk'] as (
            w: never
        ) => void
        handler(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith('baize:file:open-with-encoding', 'gbk')
    })

    it('should send convert-to-encoding for each switch entry', () => {
        const win = makeWindow()
        const handler = (codingMenuHandlers.switch as Record<string, unknown>)['utf16-le'] as (
            w: never
        ) => void
        handler(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:file:convert-to-encoding',
            'utf16-le'
        )
    })
})

describe('editMenuHandlers', () => {
    it('should trigger undo and redo via the undo-redo channel', () => {
        const win = makeWindow()
        ;(editMenuHandlers['undo'] as (w: never) => void)(win as never)
        ;(editMenuHandlers['redo'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith('baize:monaco:undo-redo', 'undo')
        expect(win.webContents.send).toHaveBeenCalledWith('baize:monaco:undo-redo', 'redo')
    })

    it('should trigger Monaco clipboard actions for cut/copy/paste (FUN-09)', () => {
        const win = makeWindow()
        ;(editMenuHandlers['cut'] as (w: never) => void)(win as never)
        ;(editMenuHandlers['copy'] as (w: never) => void)(win as never)
        ;(editMenuHandlers['paste'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:monaco:undo-redo',
            'editor.action.clipboardCutAction'
        )
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:monaco:undo-redo',
            'editor.action.clipboardCopyAction'
        )
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:monaco:undo-redo',
            'editor.action.clipboardPasteAction'
        )
    })

    it('should expose no go-line/find/replace handlers (FUN-09 removed)', () => {
        // FUN-09：go-line/find-in-file/replace-in-file 已移交渲染层 menu_actions.ts
        // 已删除的键不在类型定义中，用索引签名视图断言其确实不存在（TS7053）
        const handlers = editMenuHandlers as unknown as Record<string, unknown>
        expect(handlers['go-line']).toBeUndefined()
        expect(handlers['find-in-file']).toBeUndefined()
        expect(handlers['replace-in-file']).toBeUndefined()
        expect(handlers['find-in-dir']).toBeUndefined()
        expect(handlers['replace-in-dir']).toBeUndefined()
    })
})

describe('viewMenuHandlers', () => {
    it('should toggle dev tools for dev-tools in dev mode', () => {
        const win = makeWindow()
        ;(viewMenuHandlers['dev-tools'] as (w: never) => void)(win as never)
        expect(win.webContents.toggleDevTools).toHaveBeenCalled()
    })

    // AS-12：生产包不得通过菜单打开 DevTools（与 F12 全局热键仅开发环境注册一致）
    it('should NOT toggle dev tools in production mode (AS-12)', () => {
        toolkitState.is.dev = false
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const win = makeWindow()
        expect(() =>
            (viewMenuHandlers['dev-tools'] as (w: never) => void)(win as never)
        ).not.toThrow()
        expect(win.webContents.toggleDevTools).not.toHaveBeenCalled()
        expect(warnSpy).toHaveBeenCalledWith(
            '[Menu] 开发人员工具仅在开发环境可用，生产包已忽略该操作'
        )
        warnSpy.mockRestore()
    })

    it('should send editor options updates for toggle-line-number', () => {
        const win = makeWindow()
        ;(viewMenuHandlers['toggle-line-number'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:editor:update-options',
            'lineNumbers'
        )
    })

    it('should send the whitespace option update for toggle-whitespace', () => {
        const win = makeWindow()
        ;(viewMenuHandlers['toggle-whitespace'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(
            'baize:editor:update-options',
            'renderWhitespace'
        )
    })

    it('should expose no fold/toggle-outline handlers (FUN-09 removed)', () => {
        // FUN-09：折叠树与大纲开关已移交渲染层 menu_actions.ts（EventBus 事件）
        const handlers = viewMenuHandlers as unknown as Record<string, unknown>
        expect(handlers.fold).toBeUndefined()
        expect(handlers['toggle-outline']).toBeUndefined()
    })

    it('should expose no special-text handler (P2：渲染层 menu_actions 接管)', () => {
        // 特殊文字/字体选择对话框由渲染层 menu_actions.ts 接管（configStore.showDialog('fontSelect')），
        // 主进程 handler 与对应 JSDOM 对话框已删除；已删除的键用索引签名视图断言（TS7053）。
        const handlers = insertMenuHandlers as unknown as Record<string, unknown>
        expect(handlers['special-text']).toBeUndefined()
    })

    it('should still expose the reachable material admonition handler', () => {
        const win = makeWindow()
        ;(
            (insertMenuHandlers.material as Record<string, unknown>)['admonition'] as (
                w: never
            ) => void
        )(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith('baize:dialog:open-vue', 'admonition')
    })

    it('should insert from a csv file without the insert flag', () => {
        const win = makeWindow()
        const handler = (insertMenuHandlers['from-file'] as Record<string, unknown>)['csv'] as (
            w: never
        ) => void
        handler(win as never)
        expect(treeMocks.insertImportFormFile).toHaveBeenCalledWith(win, 'csv', false)
    })
})

describe('helpMenuHandlers', () => {
    it('should open the usage page externally', () => {
        ;(helpMenuHandlers['usage'] as () => void)()
        expect(treeMocks.openExternal).toHaveBeenCalledWith('https://hemy08.github.io/')
    })

    it('should open the packaged PDF guide from fixed resources path', async () => {
        treeMocks.openPath.mockResolvedValue('')
        ;(helpMenuHandlers['guide-pdf'] as () => void)()
        await vi.waitFor(() => {
            expect(treeMocks.openPath).toHaveBeenCalledWith(
                path.join(process.cwd(), 'resources', 'help', 'usage-guide.pdf')
            )
        })
    })

    it('should open the issues page externally', () => {
        ;(helpMenuHandlers['issues'] as () => void)()
        expect(treeMocks.openExternal).toHaveBeenCalledWith(
            'https://github.com/hemy08/BaiZeNotesByVue/issues'
        )
    })

    it('should open the home page externally', () => {
        ;(helpMenuHandlers['home'] as () => void)()
        expect(treeMocks.openExternal).toHaveBeenCalledWith(
            'https://github.com/hemy08/BaiZeNotesByVue'
        )
    })

    it('should request the update log Vue dialog', () => {
        const win = makeWindow()
        ;(helpMenuHandlers['update-log'] as (w: never) => void)(win as never)
        expect(treeMocks.requestUpdateLogDialog).toHaveBeenCalledWith(win)
    })

    it('should not expose the deleted tech-stack/about/contact-us handlers (P2：渲染层接管)', () => {
        // 渲染层 menu_actions.ts 对 help:tech-stack / help:about / help:contact-us
        // 优先拦截并打开 Vue 对话框，主进程 JSDOM 对话框已删除（CQ-4：联系对话框
        // 连同不可达的 contact-us handler 一并删除）；update-log / release-notes
        // 仍在主进程可达（渲染层未拦截），第 2 批 2.1 起改为主进程请求渲染层 Vue 对话框。
        const handlers = helpMenuHandlers as unknown as Record<string, unknown>
        expect(handlers['tech-stack']).toBeUndefined()
        expect(handlers['about']).toBeUndefined()
        expect(handlers['contact-us']).toBeUndefined()
        expect(handlers['update-log']).toBeDefined()
        expect(handlers['release-notes']).toBeDefined()
    })

    it('should request the release notes Vue dialog for each version', () => {
        const win = makeWindow()
        const handler = (helpMenuHandlers['release-notes'] as Record<string, unknown>)[
            'v1.2.2'
        ] as (w: never) => void
        handler(win as never)
        expect(treeMocks.requestReleaseNotesDialog).toHaveBeenCalledWith(win, '1.2.2')
    })

    // REL-16：CHANGELOG → RELEASE-NOTES → 应用内版本发布三段链路，最新两个版本
    // 必须能经帮助菜单 handler 打开（与下方 RELEASE_NOTE_VERSIONS 参数化用例互补）。
    it('should request the release notes Vue dialog for the newest versions (REL-16)', () => {
        const win = makeWindow()
        const handlers = helpMenuHandlers['release-notes'] as Record<string, (w: never) => void>
        for (const version of ['1.5.6', '1.5.5']) {
            handlers[`v${version}`](win as never)
            expect(treeMocks.requestReleaseNotesDialog).toHaveBeenCalledWith(win, version)
        }
    })

    // FE-07：快捷键说明由空实现（console.warn）改为真实对话框（第 2 批 2.1 起为渲染层 Vue 对话框）
    it('should request the shortcut keys Vue dialog (FE-07)', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const win = makeWindow()
        ;(helpMenuHandlers['shortkeys'] as (w: never) => void)(win as never)
        expect(treeMocks.requestShortcutKeysDialog).toHaveBeenCalledTimes(1)
        expect(treeMocks.requestShortcutKeysDialog).toHaveBeenCalledWith(win)
        expect(warnSpy).not.toHaveBeenCalledWith('[Menu] Shortcut keys help not implemented yet')
        warnSpy.mockRestore()
    })
})

/**
 * ET-7：菜单 handler 全量覆盖。
 *
 * 背景：扫描报告 ET-7 指出 menu-file / menu-view / menu-help 行覆盖仅 26%~36%——
 * 原有用例每个 handler 家族只抽测 1~2 个叶子，其余叶子（菜单动作的最后一跳）从未执行。
 * 本段以「handler 树按路径取叶子 + 参数化」逐项执行并断言「通道 → 参数」契约，
 * 覆盖菜单三跳链路（menu_config → menu_actions 拦截 → 主进程 handler）的主进程末跳。
 */

/** 从 handler 树按路径取叶子函数；路径不存在/非函数时直接失败，避免用例静默跳过缺口 */
function pickHandler(tree: unknown, ...keys: string[]): (...args: never[]) => unknown {
    let current: unknown = tree
    for (const key of keys) {
        if (current === null || typeof current !== 'object') {
            throw new Error(`handler 树节点缺失：${keys.join('.')}`)
        }
        current = (current as Record<string, unknown>)[key]
    }
    if (typeof current !== 'function') {
        throw new Error(`handler 叶子不是函数：${keys.join('.')}`)
    }
    return current as (...args: never[]) => unknown
}

const IMPORT_FILE_TYPES = ['word', 'html', 'json', 'yaml', 'xml', 'text'] as const
const EXPORT_FILE_TYPES = ['word', 'json', 'xml', 'yaml', 'html', 'pdf', 'epub', 'slides'] as const
const FILE_ENCODINGS = [
    'utf8',
    'utf16-le',
    'utf16-be',
    'gbk',
    'gb2312',
    'gb18030',
    'big5',
    'big5-hkscs',
    'hex'
] as const
const FROM_FILE_TYPES = ['json', 'text', 'ini', 'yaml', 'xml', 'html', 'csv', 'excel'] as const
const RELEASE_NOTE_VERSIONS = [
    '1.3.5',
    '1.3.0',
    '1.2.2',
    '1.2.1',
    '1.2.0',
    '1.1.5',
    '1.1.3',
    '1.1.2',
    '1.1.1',
    '1.1.0',
    '1.0.2',
    '1.0.1',
    '1.0.0'
] as const

describe('fileMenuHandlers 全量 handler（ET-7）', () => {
    it('should delegate save-as, close-file and reload to the corresponding file operations', async () => {
        const win = makeWindow()
        await pickHandler(fileMenuHandlers, 'save-as')(win as never)
        await pickHandler(fileMenuHandlers, 'close-file')(win as never)
        await pickHandler(fileMenuHandlers, 'reload')(win as never)
        expect(treeMocks.saveActiveFileAs).toHaveBeenCalledTimes(1)
        expect(treeMocks.saveActiveFile).toHaveBeenCalledTimes(1)
        expect(treeMocks.reloadDirFromDisk).toHaveBeenCalledTimes(1)
    })

    it.each(IMPORT_FILE_TYPES)('should insert %s import with the insert flag true', (fileType) => {
        const win = makeWindow()
        pickHandler(fileMenuHandlers, 'import', fileType)(win as never)
        expect(treeMocks.insertImportFormFile).toHaveBeenCalledWith(win, fileType, true)
    })

    it.each(EXPORT_FILE_TYPES)('should export to %s via ExportToFile', (fileType) => {
        const win = makeWindow()
        pickHandler(fileMenuHandlers, 'export', fileType)(win as never)
        expect(treeMocks.exportToFile).toHaveBeenCalledWith(win, fileType)
    })

    it('should trigger print preview and print via PrintActiveFile', () => {
        const handlers = fileMenuHandlers as unknown as Record<string, () => void>
        handlers['print-preview']()
        expect(treeMocks.printActiveFile).toHaveBeenCalledWith('preview')
        handlers['print']()
        expect(treeMocks.printActiveFile).toHaveBeenCalledWith('print')
    })

    it.each(FILE_ENCODINGS)('should request reopening with encoding %s', (encoding) => {
        const win = makeWindow()
        pickHandler(codingMenuHandlers, 'encoding', encoding)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(IPC.FILE.OPEN_WITH_ENCODING, encoding)
    })

    it.each(FILE_ENCODINGS)('should request converting to encoding %s', (encoding) => {
        const win = makeWindow()
        pickHandler(codingMenuHandlers, 'switch', encoding)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(IPC.FILE.CONVERT_TO_ENCODING, encoding)
    })
})

describe('viewMenuHandlers 全量 handler（ET-7）', () => {
    const viewChannels = [
        ['edit-mode', IPC.VIEW.EDIT_MODE],
        ['preview-mode', IPC.VIEW.PREVIEW_MODE],
        ['edit-preview-mode', IPC.VIEW.EDIT_PREVIEW_MODE],
        ['toggle-resource-manager', IPC.VIEW.TOGGLE_RES_MANAGER]
    ] as const

    it.each(viewChannels)('should send %s with a null payload', (action, channel) => {
        const win = makeWindow()
        pickHandler(viewMenuHandlers, action)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(channel, null)
    })

    const insertDialogs = [
        ['math', 'mathText'],
        ['md-table', 'mdSheet'],
        ['web-link', 'insertLink']
    ] as const

    it.each(insertDialogs)('should open the %s Vue dialog', (action, dialog) => {
        const win = makeWindow()
        pickHandler(insertMenuHandlers, action)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith(IPC.DIALOG.OPEN_VUE_DIALOG, dialog)
    })

    it.each(FROM_FILE_TYPES)('should insert from %s file without the insert flag', (fileType) => {
        const win = makeWindow()
        pickHandler(insertMenuHandlers, 'from-file', fileType)(win as never)
        expect(treeMocks.insertImportFormFile).toHaveBeenCalledWith(win, fileType, false)
    })
})

describe('helpMenuHandlers 全量 handler（ET-7）', () => {
    it.each(RELEASE_NOTE_VERSIONS)(
        'should request the release notes Vue dialog for v%s',
        (version) => {
            const win = makeWindow()
            pickHandler(helpMenuHandlers, 'release-notes', `v${version}`)(win as never)
            expect(treeMocks.requestReleaseNotesDialog).toHaveBeenCalledWith(win, version)
        }
    )

    // 结构优化第 2 批 2.1：快捷键/更新日志改为主进程请求渲染层 Vue 对话框（不再创建 JSDOM 窗口）
    it('should request the shortcut-keys Vue dialog', () => {
        const win = makeWindow()
        pickHandler(helpMenuHandlers, 'shortkeys')(win as never)
        expect(treeMocks.requestShortcutKeysDialog).toHaveBeenCalledWith(win)
    })

    it('should request the update-log Vue dialog', () => {
        const win = makeWindow()
        pickHandler(helpMenuHandlers, 'update-log')(win as never)
        expect(treeMocks.requestUpdateLogDialog).toHaveBeenCalledWith(win)
    })

    it('should warn for the unimplemented change-log entry', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        pickHandler(helpMenuHandlers, 'change-log')()
        expect(warnSpy).toHaveBeenCalledWith('[Menu] Change log not implemented yet')
        warnSpy.mockRestore()
    })

    // FUN-10/CMP-21：检查更新经动态 import 调用 auto-updater，结果由对话框反馈
    it('should delegate the update check to the auto-updater module with the main window', async () => {
        treeMocks.checkForUpdatesAndNotify.mockResolvedValue(undefined)
        const win = makeWindow()
        pickHandler(helpMenuHandlers, 'update')(win as never)
        await vi.waitFor(() => {
            expect(treeMocks.checkForUpdatesAndNotify).toHaveBeenCalledWith(win)
        })
    })

    // CQ-10：动态 import 失败必须有兜底，否则打包产物缺依赖时点击"检查更新"无任何反馈
    it('should surface auto-updater module failures as a console warning', async () => {
        const updaterError = new Error('updater module unavailable')
        treeMocks.checkForUpdatesAndNotify.mockRejectedValue(updaterError)
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
        pickHandler(helpMenuHandlers, 'update')(makeWindow() as never)
        await vi.waitFor(() => {
            expect(warnSpy).toHaveBeenCalledWith('[Menu] 检查更新模块加载失败:', updaterError)
        })
        warnSpy.mockRestore()
        treeMocks.checkForUpdatesAndNotify.mockReset()
    })
})

/**
 * 1.5.7 菜单可配置化批次 B：AI 导航菜单动态 URL 查询（原 task-50 静态 handler 树改造）。
 *
 * 数据真源演进：
 * - 批次 A 起菜单条目（id/labelKey/顺序/URL）唯一真源是 shared/constants/ui/default-menu-configs.ts；
 * - 批次 B 起主进程 aiMenuHandlers 不再是逐项静态树，而是动态节点：按**完整动作 id** 从
 *   当前用户配置查 URL（menu-tools.openConfiguredMenuUrl），默认配置下等价于旧静态映射。
 *
 * 断言：① 渲染层菜单 70 个 AI 动作在动态节点均可解析为可执行 handler；
 *      ② 每个动作执行后打开与 aiMenuUrlMaps 一致的 https URL（无推广/跟踪参数、唯一）；
 *      ③ 默认值参考映射 aiMenuUrlMaps 与 shared 默认配置 70 项一一对应。
 */
describe('aiMenuHandlers（AI 导航，批次 B 动态查询）', () => {
    /** 递归收集菜单树中指定前缀的 menuAction */
    function collectAiActions(items: unknown[], prefix: string): string[] {
        const actions: string[] = []
        for (const item of items as Array<{ menuAction?: string; submenu?: unknown[] }>) {
            if (item.menuAction?.startsWith(prefix)) {
                actions.push(item.menuAction)
            }
            if (item.submenu) {
                actions.push(...collectAiActions(item.submenu, prefix))
            }
        }
        return actions
    }

    /** 取动态节点（三域节点都带 dynamicMenuHandlers 标记） */
    function dynamicAiNode(): DynamicMenuHandlerNode {
        expect((aiMenuHandlers as DynamicMenuHandlerNode).dynamicMenuHandlers).toBe(true)
        return aiMenuHandlers as unknown as DynamicMenuHandlerNode
    }

    /** 执行一次 AI 菜单动作（动态 handler 异步读配置，返回 Promise） */
    async function runAiAction(node: DynamicMenuHandlerNode, action: string): Promise<unknown> {
        const handler = node.resolve(action)
        expect(typeof handler).toBe('function')
        return await (handler(makeWindow() as never) as Promise<unknown>)
    }

    it('should keep every AI menu action resolvable in the dynamic handler node', () => {
        const node = dynamicAiNode()
        const actions = collectAiActions(menuMap.value, 'baize:menu:ai:')
        expect(actions).toHaveLength(70)
        for (const action of actions) {
            expect(typeof node.resolve(action), `AI 动作不可解析：${action}`).toBe('function')
        }
        // 动态节点不再暴露固定叶子数量：解析未知 id 也只是「执行时不打开」（见 menu-tools 测试）
    })

    it('should execute every AI action and open the mapped https URL', async () => {
        const node = dynamicAiNode()
        const actions = collectAiActions(menuMap.value, 'baize:menu:ai:')
        const openedUrls: string[] = []
        for (const action of actions) {
            treeMocks.openOnlineWebPage.mockClear()
            const opened = await runAiAction(node, action)
            expect(opened, `AI 动作应打开网页：${action}`).toBe(true)
            expect(treeMocks.openOnlineWebPage).toHaveBeenCalledTimes(1)
            const [, group, toolId] = action.split(':').slice(2)
            const expectedUrl = aiMenuUrlMaps[group][toolId]
            expect(expectedUrl, `默认值参考映射缺失：${action}`).toBeTruthy()
            expect(treeMocks.openOnlineWebPage).toHaveBeenCalledWith(expectedUrl)
            // https + 无 query/hash（官方干净地址，不带任何推广或跟踪参数）
            expect(expectedUrl).toMatch(/^https:\/\/[^\s?#]+$/)
            expect(expectedUrl).not.toMatch(/utm_|cps_key|invitecode|redirect|spm_|userCode/i)
            openedUrls.push(expectedUrl)
        }
        // 全菜单 URL 唯一（AI 导航内部无重复）
        expect(new Set(openedUrls).size).toBe(openedUrls.length)
    })

    it('should keep aiMenuUrlMaps in one-to-one correspondence with the menu actions', () => {
        const urlMapPaths = Object.entries(aiMenuUrlMaps).flatMap(([group, tools]) =>
            Object.keys(tools).map((toolId) => `baize:menu:ai:${group}:${toolId}`)
        )
        const menuActions = collectAiActions(menuMap.value, 'baize:menu:ai:')
        expect(urlMapPaths.sort()).toEqual(menuActions.sort())
        // 9 个分组与默认配置分组 id 一致
        expect(Object.keys(aiMenuUrlMaps).sort()).toEqual(
            DEFAULT_MENU_CONFIGS['ai-nav'].groups.map((group) => group.id).sort()
        )
    })
})

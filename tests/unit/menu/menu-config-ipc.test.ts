/**
 * 1.5.7 菜单可配置化批次 A/C：菜单配置 IPC 单测（src/main/ipc/menu/menu-config-ipc.ts）
 *
 * 覆盖：
 * 1. 注册形状：7 个 invoke 通道经 `ipcListenerManager.registerHandleOnce` 注册
 *    （withSenderCheck 包装），componentId 透传（缺省 `global-menu-config-ipc`）；
 * 2. payload 校验：目标载荷只接受固定菜单键（online / ai-nav / github）、SAVE 要求 config；
 * 3. 业务链路：GET/SAVE/RESET/RELOAD 委托 store（参数/返回值透传），异常返回结构化错误；
 * 4. sender 校验：受信主窗口可调用，不受信发送方返回统一拒绝对象且不触达 store；
 * 5. EXPORT：读取当前配置 → 系统保存对话框 → 写 JSON（取消/成功/写失败/损坏配置拒绝导出）；
 * 6. IMPORT：系统打开对话框 → 文件大小/类型/JSON/结构校验 → store 保存（取消/失败/异常）；
 * 7. OPEN_DIR（批次 C）：确保配置目录存在（mkdir 递归）→ shell.openPath 打开；
 *    忽略渲染层实参、失败（openPath 返回错误/异常）结构化返回。
 *
 * 说明：store / app-state / app-paths / logger / 监听台账 / electron dialog+shell 均为替身，
 * 不读写真实用户目录、不弹出真实系统对话框、不打开真实文件管理器。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fsp } from 'fs'
import * as os from 'os'
import * as path from 'path'

/** electron dialog + shell 替身 */
const electronMocks = vi.hoisted(() => ({
    showSaveDialog: vi.fn(),
    showOpenDialog: vi.fn(),
    openPath: vi.fn()
}))

vi.mock('electron', () => ({
    app: { getPath: () => '', isPackaged: false, getAppPath: () => process.cwd() },
    dialog: {
        showSaveDialog: electronMocks.showSaveDialog,
        showOpenDialog: electronMocks.showOpenDialog
    },
    shell: {
        openPath: electronMocks.openPath
    },
    BrowserWindow: class {}
}))

/** 主窗口替身（对话框父窗口） */
const stateMocks = vi.hoisted(() => ({ getLiveMainWindow: vi.fn(() => null) }))

vi.mock('../../../src/main/utils/app/app-state', () => ({
    getLiveMainWindow: stateMocks.getLiveMainWindow
}))

/** 配置目录替身 */
const pathMocks = vi.hoisted(() => ({ configDir: '', resourcesDir: '' }))

vi.mock('../../../src/main/utils/app/app-paths', () => ({
    getConfigPath: () => pathMocks.configDir,
    getAppResourcesPath: () => pathMocks.resourcesDir
}))

/** store 替身（保留真实纯函数/常量） */
const storeMocks = vi.hoisted(() => ({
    getMenuBarConfig: vi.fn(),
    saveMenuBarConfig: vi.fn(),
    resetMenuBarConfig: vi.fn(),
    reloadMenuBarConfig: vi.fn(),
    getDefaultMenuBarConfig: vi.fn(),
    getConfigFilePath: vi.fn()
}))

vi.mock('../../../src/main/config/menu-config-store', async (importOriginal) => {
    const actual =
        await importOriginal<typeof import('../../../src/main/config/menu-config-store.ts')>()
    return {
        ...actual,
        getMenuConfigStore: () => storeMocks
    }
})

/** 监听台账替身：记录 registerHandleOnce 的通道/监听器/组件 ID */
const registers = vi.hoisted(() => ({
    calls: [] as Array<{ channel: string; listener: (...args: unknown[]) => unknown; id?: string }>
}))

vi.mock('../../../src/main/ipc/ipc-listener-manager', () => ({
    ipcListenerManager: {
        registerHandleOnce: (
            channel: string,
            listener: (...args: unknown[]) => unknown,
            id?: string
        ): string => {
            registers.calls.push({ channel, listener, id })
            return `${channel}:handle`
        }
    }
}))

const loggerMocks = vi.hoisted(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: loggerMocks }))

import { IPC } from '../../../src/shared/ipc-channels'
import {
    createEmptyMenuBarConfig,
    MENU_CONFIG_MAX_IMPORT_BYTES
} from '../../../src/main/config/menu-config-store'
import {
    handleMenuConfigExport,
    handleMenuConfigGet,
    handleMenuConfigImport,
    handleMenuConfigOpenDir,
    handleMenuConfigReload,
    handleMenuConfigReset,
    handleMenuConfigSave,
    MENU_CONFIG_IPC_COMPONENT_ID,
    parseMenuConfigSavePayload,
    parseMenuConfigTargetPayload,
    registerMenuConfigIpc
} from '../../../src/main/ipc/menu/menu-config-ipc'
import type { MenuBarConfig } from '../../../src/shared/constants/ui/default-menu-configs'
import {
    isUntrustedSenderResult,
    resetTrustedSenderRegistry,
    setTrustedMainWindow
} from '../../../src/main/utils/ipc/ipc-security'

const mainWindow = {
    webContents: { id: 101, send: vi.fn() },
    isDestroyed: () => false
}
const trustedEvent = { sender: mainWindow.webContents }
const untrustedEvent = { sender: { id: 999 } }

let tempDir = ''

/** 取注册的 handler（找不到直接失败，避免空断言） */
function registeredListener(channel: string): (...args: unknown[]) => Promise<unknown> {
    const call = registers.calls.find((item) => item.channel === channel)
    expect(call, `应注册 ${channel} handle`).toBeDefined()
    return call!.listener as (...args: unknown[]) => Promise<unknown>
}

/** 构造合法配置 */
function makeConfig(): MenuBarConfig {
    return {
        version: 1,
        mergeDefaults: false,
        groups: [
            {
                id: 'g1',
                labelKey: 'menu.group.g1',
                order: 1,
                items: [
                    {
                        id: 'baize:menu:online:g1:a',
                        labelKey: 'menu.g1.a',
                        url: 'https://example.com/',
                        order: 1
                    }
                ]
            }
        ]
    }
}

/** 让 store.getMenuBarConfig 返回用户配置 */
function stubStoredConfig(config: MenuBarConfig = makeConfig()): void {
    storeMocks.getMenuBarConfig.mockResolvedValue({
        ok: true,
        config,
        source: 'user'
    })
}

beforeEach(async () => {
    vi.clearAllMocks()
    registers.calls.length = 0
    resetTrustedSenderRegistry()
    setTrustedMainWindow(mainWindow as never)
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'baize-menu-config-ipc-'))
    pathMocks.configDir = tempDir
    pathMocks.resourcesDir = path.join(tempDir, 'resources')
    stateMocks.getLiveMainWindow.mockReturnValue(null)
    electronMocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined })
    electronMocks.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    electronMocks.openPath.mockResolvedValue('')
})

afterEach(async () => {
    await fsp.rm(tempDir, { recursive: true, force: true })
    resetTrustedSenderRegistry()
    vi.restoreAllMocks()
})

describe('registerMenuConfigIpc：注册形状', () => {
    it('缺省 componentId 时注册 7 个 invoke 通道', () => {
        registerMenuConfigIpc()

        expect(registers.calls.map((item) => item.channel)).toEqual([
            IPC.MENU_CONFIG.GET,
            IPC.MENU_CONFIG.SAVE,
            IPC.MENU_CONFIG.RESET,
            IPC.MENU_CONFIG.RELOAD,
            IPC.MENU_CONFIG.EXPORT,
            IPC.MENU_CONFIG.IMPORT,
            IPC.MENU_CONFIG.OPEN_DIR
        ])
        for (const call of registers.calls) {
            expect(call.id).toBe('global-menu-config-ipc')
        }
        expect(MENU_CONFIG_IPC_COMPONENT_ID).toBe('global-menu-config-ipc')
    })

    it('显式传入 componentId 时透传（registry 编排口径）', () => {
        registerMenuConfigIpc('global-test-menu-config')
        expect(registers.calls.map((call) => call.id)).toEqual(
            Array.from({ length: 7 }, () => 'global-test-menu-config')
        )
    })
})

describe('payload 校验', () => {
    it.each(['online', 'ai-nav', 'github'] as const)('目标载荷接受合法菜单键 %s', (menu) => {
        expect(parseMenuConfigTargetPayload({ menu })).toEqual({
            ok: true,
            value: { menu }
        })
    })

    it.each([
        null,
        undefined,
        'online',
        [],
        {},
        { menu: 'evil' },
        { menu: '' },
        { menu: 123 },
        { menu: ['online'] }
    ])('目标载荷拒绝非法输入：%s', (payload) => {
        const parsed = parseMenuConfigTargetPayload(payload)
        expect(parsed.ok).toBe(false)
        expect(!parsed.ok && parsed.error).toBeTruthy()
    })

    it('SAVE 载荷：要求合法菜单键 + config 字段', () => {
        const config = makeConfig()
        expect(parseMenuConfigSavePayload({ menu: 'online', config })).toEqual({
            ok: true,
            value: { menu: 'online', config }
        })
        for (const payload of [
            null,
            {},
            { menu: 'evil', config },
            { menu: 'online' },
            { menu: 'online', config: null }
        ]) {
            expect(parseMenuConfigSavePayload(payload).ok).toBe(false)
        }
    })
})

describe('GET / SAVE / RESET / RELOAD 业务链路', () => {
    it('GET 委托 store（参数与返回值透传）', async () => {
        stubStoredConfig()
        const result = await handleMenuConfigGet({ menu: 'ai-nav' })
        expect(storeMocks.getMenuBarConfig).toHaveBeenCalledWith('ai-nav')
        expect(result).toMatchObject({ ok: true, source: 'user' })
    })

    it('GET 非法载荷返回 ok=false 空配置占位（不触达 store）', async () => {
        const result = await handleMenuConfigGet({ menu: 'evil' })
        expect(result.ok).toBe(false)
        expect(result.config).toEqual(createEmptyMenuBarConfig())
        expect(storeMocks.getMenuBarConfig).not.toHaveBeenCalled()
    })

    it('GET store 抛异常时返回结构化错误并记日志', async () => {
        storeMocks.getMenuBarConfig.mockRejectedValue(new Error('boom'))
        const result = await handleMenuConfigGet({ menu: 'online' })
        expect(result).toMatchObject({ ok: false, error: '读取菜单配置失败' })
        expect(loggerMocks.error).toHaveBeenCalledWith(expect.stringContaining('读取菜单配置异常'))
    })

    it('SAVE 委托 store 并透传规范化配置/warnings', async () => {
        const config = makeConfig()
        storeMocks.saveMenuBarConfig.mockResolvedValue({
            ok: true,
            config,
            warnings: ['已跳过 1 项']
        })
        const result = await handleMenuConfigSave({ menu: 'online', config })
        expect(storeMocks.saveMenuBarConfig).toHaveBeenCalledWith('online', config)
        expect(result).toEqual({ ok: true, config, warnings: ['已跳过 1 项'] })
    })

    it('SAVE 非法载荷不触达 store', async () => {
        const result = await handleMenuConfigSave({ menu: 'evil', config: makeConfig() })
        expect(result.ok).toBe(false)
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
    })

    it('SAVE store 抛异常时返回结构化错误', async () => {
        storeMocks.saveMenuBarConfig.mockRejectedValue(new Error('boom'))
        const result = await handleMenuConfigSave({ menu: 'online', config: makeConfig() })
        expect(result).toMatchObject({ ok: false, error: '保存菜单配置失败' })
        expect(loggerMocks.error).toHaveBeenCalledWith(expect.stringContaining('保存菜单配置异常'))
    })

    it('RESET 委托 store；非法载荷/异常返回结构化错误', async () => {
        storeMocks.resetMenuBarConfig.mockResolvedValue({ ok: true, config: makeConfig() })
        await expect(handleMenuConfigReset({ menu: 'github' })).resolves.toMatchObject({
            ok: true
        })
        expect(storeMocks.resetMenuBarConfig).toHaveBeenCalledWith('github')

        await expect(handleMenuConfigReset({ menu: 'evil' })).resolves.toMatchObject({
            ok: false
        })
        storeMocks.resetMenuBarConfig.mockRejectedValue(new Error('boom'))
        await expect(handleMenuConfigReset({ menu: 'github' })).resolves.toMatchObject({
            ok: false,
            error: '重置菜单配置失败'
        })
    })

    it('RELOAD 委托 store；非法载荷返回 ok=false 空配置；异常结构化错误', async () => {
        storeMocks.reloadMenuBarConfig.mockResolvedValue({
            ok: true,
            config: makeConfig(),
            source: 'user'
        })
        await expect(handleMenuConfigReload({ menu: 'ai-nav' })).resolves.toMatchObject({
            ok: true,
            source: 'user'
        })
        expect(storeMocks.reloadMenuBarConfig).toHaveBeenCalledWith('ai-nav')

        const invalid = await handleMenuConfigReload({})
        expect(invalid.ok).toBe(false)
        expect(invalid.config).toEqual(createEmptyMenuBarConfig())

        storeMocks.reloadMenuBarConfig.mockRejectedValue(new Error('boom'))
        await expect(handleMenuConfigReload({ menu: 'online' })).resolves.toMatchObject({
            ok: false,
            error: '重读菜单配置失败'
        })
        expect(loggerMocks.error).toHaveBeenCalledWith(expect.stringContaining('重读菜单配置异常'))
    })
})

describe('sender 校验（仅主窗口可信）', () => {
    it('受信主窗口可调用全部 7 个通道（withSenderCheck 透传业务 handler）', async () => {
        stubStoredConfig()
        storeMocks.saveMenuBarConfig.mockResolvedValue({ ok: true, config: makeConfig() })
        storeMocks.resetMenuBarConfig.mockResolvedValue({ ok: true, config: makeConfig() })
        storeMocks.reloadMenuBarConfig.mockResolvedValue({
            ok: true,
            config: makeConfig(),
            source: 'user'
        })
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: true })
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
        electronMocks.openPath.mockResolvedValue('')
        registerMenuConfigIpc()

        const results = [
            await registeredListener(IPC.MENU_CONFIG.GET)(trustedEvent, { menu: 'online' }),
            await registeredListener(IPC.MENU_CONFIG.SAVE)(trustedEvent, {
                menu: 'online',
                config: makeConfig()
            }),
            await registeredListener(IPC.MENU_CONFIG.RESET)(trustedEvent, { menu: 'online' }),
            await registeredListener(IPC.MENU_CONFIG.RELOAD)(trustedEvent, { menu: 'online' }),
            await registeredListener(IPC.MENU_CONFIG.EXPORT)(trustedEvent, { menu: 'online' }),
            await registeredListener(IPC.MENU_CONFIG.IMPORT)(trustedEvent, { menu: 'online' }),
            await registeredListener(IPC.MENU_CONFIG.OPEN_DIR)(trustedEvent)
        ]
        for (const result of results) {
            expect(result).toMatchObject({ ok: true })
        }
        expect(storeMocks.getMenuBarConfig).toHaveBeenCalledTimes(2) // GET + EXPORT 读取
        expect(storeMocks.saveMenuBarConfig).toHaveBeenCalledTimes(1)
        expect(storeMocks.resetMenuBarConfig).toHaveBeenCalledTimes(1)
        expect(storeMocks.reloadMenuBarConfig).toHaveBeenCalledTimes(1)
        expect(electronMocks.showSaveDialog).toHaveBeenCalledTimes(1)
        expect(electronMocks.showOpenDialog).toHaveBeenCalledTimes(1)
        expect(electronMocks.openPath).toHaveBeenCalledTimes(1)
        expect(electronMocks.openPath).toHaveBeenCalledWith(tempDir)
    })

    it('不受信发送方返回统一拒绝对象且不触达 store/对话框', async () => {
        stubStoredConfig()
        registerMenuConfigIpc()

        for (const channel of [
            IPC.MENU_CONFIG.GET,
            IPC.MENU_CONFIG.SAVE,
            IPC.MENU_CONFIG.RESET,
            IPC.MENU_CONFIG.RELOAD,
            IPC.MENU_CONFIG.EXPORT,
            IPC.MENU_CONFIG.IMPORT,
            IPC.MENU_CONFIG.OPEN_DIR
        ]) {
            const result = await registeredListener(channel)(untrustedEvent, { menu: 'online' })
            expect(isUntrustedSenderResult(result), `${channel} 应拒绝不受信发送方`).toBe(true)
        }
        expect(storeMocks.getMenuBarConfig).not.toHaveBeenCalled()
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
        expect(storeMocks.resetMenuBarConfig).not.toHaveBeenCalled()
        expect(storeMocks.reloadMenuBarConfig).not.toHaveBeenCalled()
        expect(electronMocks.showSaveDialog).not.toHaveBeenCalled()
        expect(electronMocks.showOpenDialog).not.toHaveBeenCalled()
        expect(electronMocks.openPath).not.toHaveBeenCalled()
    })
})

describe('EXPORT：读取当前配置 → 保存对话框 → 写 JSON', () => {
    it('用户取消保存时返回 canceled', async () => {
        stubStoredConfig()
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined })
        const result = await handleMenuConfigExport({ menu: 'online' })
        expect(result).toEqual({ ok: true, canceled: true })
        expect(electronMocks.showSaveDialog).toHaveBeenCalledWith(
            expect.objectContaining({
                title: '导出菜单配置',
                defaultPath: path.join(tempDir, 'online-menu-config.json')
            })
        )
    })

    it('保存成功时写 JSON 文件并返回路径', async () => {
        const config = makeConfig()
        stubStoredConfig(config)
        const target = path.join(tempDir, 'exported-online.json')
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target })
        const result = await handleMenuConfigExport({ menu: 'online' })
        expect(result).toEqual({ ok: true, canceled: false, filePath: target })
        expect(JSON.parse(await fsp.readFile(target, 'utf-8'))).toEqual(config)
    })

    it('有主窗口时以主窗口为对话框父窗口；无主窗口时省略父窗口', async () => {
        stubStoredConfig()
        stateMocks.getLiveMainWindow.mockReturnValue(mainWindow as never)
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: true })
        await handleMenuConfigExport({ menu: 'online' })
        expect(electronMocks.showSaveDialog).toHaveBeenCalledWith(
            mainWindow,
            expect.objectContaining({ title: '导出菜单配置' })
        )

        stateMocks.getLiveMainWindow.mockReturnValue(null)
        await handleMenuConfigExport({ menu: 'online' })
        expect(electronMocks.showSaveDialog).toHaveBeenLastCalledWith(
            expect.objectContaining({ title: '导出菜单配置' })
        )
    })

    it('用户配置损坏回退默认（source=default + error）时拒绝导出', async () => {
        storeMocks.getMenuBarConfig.mockResolvedValue({
            ok: true,
            config: makeConfig(),
            source: 'default',
            error: '菜单配置文件不是合法 JSON（已回退默认配置）'
        })
        const result = await handleMenuConfigExport({ menu: 'online' })
        expect(result.ok).toBe(false)
        expect(result.error).toContain('已回退默认配置')
        expect(electronMocks.showSaveDialog).not.toHaveBeenCalled()
    })

    it('写文件失败返回结构化错误并记日志', async () => {
        stubStoredConfig()
        const dirPath = path.join(tempDir, 'not-a-file')
        await fsp.mkdir(dirPath, { recursive: true })
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath: dirPath })
        const result = await handleMenuConfigExport({ menu: 'online' })
        expect(result.ok).toBe(false)
        expect(result.error).toBe('导出菜单配置失败')
        expect(loggerMocks.error).toHaveBeenCalledWith(expect.stringContaining('导出菜单配置异常'))
    })

    it('非法载荷直接拒绝', async () => {
        const result = await handleMenuConfigExport({ menu: 'evil' })
        expect(result.ok).toBe(false)
        expect(electronMocks.showSaveDialog).not.toHaveBeenCalled()
    })
})

describe('IMPORT：打开对话框 → 读取 → 校验 → 保存', () => {
    it('用户取消时返回 canceled', async () => {
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
        const result = await handleMenuConfigImport({ menu: 'ai-nav' })
        expect(result).toEqual({ ok: true, canceled: true })
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
    })

    it('未取消但未选择文件时按取消处理', async () => {
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [] })
        await expect(handleMenuConfigImport({ menu: 'ai-nav' })).resolves.toEqual({
            ok: true,
            canceled: true
        })
    })

    it('有主窗口时以主窗口为对话框父窗口；无主窗口时省略父窗口', async () => {
        stateMocks.getLiveMainWindow.mockReturnValue(mainWindow as never)
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
        await handleMenuConfigImport({ menu: 'github' })
        expect(electronMocks.showOpenDialog).toHaveBeenCalledWith(
            mainWindow,
            expect.objectContaining({ title: '导入菜单配置', properties: ['openFile'] })
        )

        stateMocks.getLiveMainWindow.mockReturnValue(null)
        await handleMenuConfigImport({ menu: 'github' })
        expect(electronMocks.showOpenDialog).toHaveBeenLastCalledWith(
            expect.objectContaining({ title: '导入菜单配置' })
        )
    })

    it('合法 JSON 配置：先规范化再由 store 保存，返回保存结果', async () => {
        const filePath = path.join(tempDir, 'import.json')
        await fsp.writeFile(filePath, JSON.stringify(makeConfig()), 'utf-8')
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        storeMocks.saveMenuBarConfig.mockResolvedValue({ ok: true, config: makeConfig() })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result).toMatchObject({ ok: true, canceled: false, config: makeConfig() })
        expect(storeMocks.saveMenuBarConfig).toHaveBeenCalledWith(
            'online',
            expect.objectContaining({ version: 1 })
        )
    })

    it('非法 JSON / 结构非法 / 全部分组非法均拒绝且不保存', async () => {
        const cases: Array<[string, string]> = [
            ['broken.json', '{not json'],
            ['version.json', JSON.stringify({ version: 99, groups: [] })],
            [
                'all-invalid.json',
                JSON.stringify({
                    version: 1,
                    groups: [{ id: 'g1', labelKey: 'k', items: [{ id: 'x', url: 'javascript:1' }] }]
                })
            ]
        ]
        for (const [fileName, content] of cases) {
            const filePath = path.join(tempDir, fileName)
            await fsp.writeFile(filePath, content, 'utf-8')
            electronMocks.showOpenDialog.mockResolvedValue({
                canceled: false,
                filePaths: [filePath]
            })
            const result = await handleMenuConfigImport({ menu: 'online' })
            expect(result.ok, `${fileName} 应被拒绝`).toBe(false)
            expect(result.error).toBeTruthy()
        }
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
    })

    it('结构非法但含部分非法条目时返回 warnings 提示', async () => {
        const filePath = path.join(tempDir, 'partial.json')
        await fsp.writeFile(
            filePath,
            JSON.stringify({
                version: 1,
                groups: [{ id: '', items: [] }]
            }),
            'utf-8'
        )
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result.ok).toBe(false)
        expect(result.warnings?.length).toBeGreaterThan(0)
    })

    it('文件超过 2 MiB 拒绝（不读入内存）', async () => {
        const filePath = path.join(tempDir, 'huge.json')
        await fsp.writeFile(filePath, Buffer.alloc(MENU_CONFIG_MAX_IMPORT_BYTES + 1, 0x20))
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result).toMatchObject({ ok: false, error: '导入文件过大（上限 2 MiB）' })
    })

    it('选中的路径不是普通文件（目录）时拒绝', async () => {
        const dirPath = path.join(tempDir, 'a-directory')
        await fsp.mkdir(dirPath, { recursive: true })
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [dirPath] })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result).toMatchObject({ ok: false, error: '导入目标不是普通文件' })
    })

    it('读取文件失败（文件已被删除）返回结构化错误并记日志', async () => {
        const filePath = path.join(tempDir, 'missing.json')
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result).toMatchObject({ ok: false, error: '读取导入文件失败' })
        expect(loggerMocks.warn).toHaveBeenCalledWith(expect.stringContaining('读取导入文件失败'))
    })

    it('store 保存失败时透传错误/warnings', async () => {
        const filePath = path.join(tempDir, 'import.json')
        await fsp.writeFile(filePath, JSON.stringify(makeConfig()), 'utf-8')
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        storeMocks.saveMenuBarConfig.mockResolvedValue({
            ok: false,
            error: '写入菜单配置文件失败（请检查配置目录权限）',
            warnings: ['已跳过 1 项']
        })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result).toMatchObject({
            ok: false,
            error: '写入菜单配置文件失败（请检查配置目录权限）',
            warnings: ['已跳过 1 项']
        })
    })

    it('保存无 warnings 时不返回空 warnings 字段', async () => {
        const filePath = path.join(tempDir, 'import.json')
        await fsp.writeFile(filePath, JSON.stringify(makeConfig()), 'utf-8')
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        storeMocks.saveMenuBarConfig.mockResolvedValue({ ok: true, config: makeConfig() })
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result.warnings).toBeUndefined()
    })

    it('store 抛异常时返回结构化错误并记日志', async () => {
        const filePath = path.join(tempDir, 'import.json')
        await fsp.writeFile(filePath, JSON.stringify(makeConfig()), 'utf-8')
        electronMocks.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [filePath] })
        storeMocks.saveMenuBarConfig.mockRejectedValue(new Error('boom'))
        const result = await handleMenuConfigImport({ menu: 'online' })
        expect(result).toMatchObject({ ok: false, error: '导入菜单配置失败' })
        expect(loggerMocks.error).toHaveBeenCalledWith(expect.stringContaining('导入菜单配置异常'))
    })

    it('非法载荷直接拒绝（不弹对话框）', async () => {
        const result = await handleMenuConfigImport({ menu: 'evil' })
        expect(result.ok).toBe(false)
        expect(electronMocks.showOpenDialog).not.toHaveBeenCalled()
    })
})

describe('OPEN_DIR：确保配置目录存在 → 交给系统文件管理器打开', () => {
    it('目录已存在时直接打开并返回目录路径', async () => {
        await fsp.mkdir(tempDir, { recursive: true })
        electronMocks.openPath.mockResolvedValue('')
        const result = await handleMenuConfigOpenDir()
        expect(result).toEqual({ ok: true, dir: tempDir })
        expect(electronMocks.openPath).toHaveBeenCalledWith(tempDir)
    })

    it('目录不存在时先 mkdir -p 再打开（首装用户无配置文件也可用）', async () => {
        const nestedConfigDir = path.join(tempDir, 'not-created-yet', 'config')
        pathMocks.configDir = nestedConfigDir
        const result = await handleMenuConfigOpenDir()
        expect(result).toEqual({ ok: true, dir: nestedConfigDir })
        const stat = await fsp.stat(nestedConfigDir)
        expect(stat.isDirectory()).toBe(true)
        expect(electronMocks.openPath).toHaveBeenCalledWith(nestedConfigDir)
    })

    it('忽略渲染层实参（不接受任何路径/菜单键）', async () => {
        electronMocks.openPath.mockResolvedValue('')
        const listener = (): Promise<unknown> =>
            (
                registeredListener(IPC.MENU_CONFIG.OPEN_DIR) as unknown as (
                    event: unknown,
                    payload?: unknown
                ) => Promise<unknown>
            )(trustedEvent, { menu: 'online', path: 'C:/evil' })
        registerMenuConfigIpc()
        const result = (await listener()) as { ok: boolean; dir?: string }
        expect(result.ok).toBe(true)
        expect(electronMocks.openPath).toHaveBeenCalledWith(tempDir)
        expect(electronMocks.openPath).not.toHaveBeenCalledWith('C:/evil')
    })

    it('shell.openPath 返回错误描述时结构化失败（保留目录路径便于排障）', async () => {
        electronMocks.openPath.mockResolvedValue('无法找到文件管理器')
        const result = await handleMenuConfigOpenDir()
        expect(result).toMatchObject({ ok: false, dir: tempDir })
        expect(result.error).toContain('无法找到文件管理器')
        expect(loggerMocks.warn).toHaveBeenCalledWith(
            expect.stringContaining('打开菜单配置目录失败')
        )
    })

    it('mkdir / openPath 抛异常时结构化失败并记日志（不向上抛）', async () => {
        // 让配置目录路径被一个普通文件占用 → mkdir 递归必然失败
        const blockedDir = path.join(tempDir, 'blocked-dir')
        await fsp.writeFile(blockedDir, 'not a directory', 'utf-8')
        pathMocks.configDir = blockedDir
        const result = await handleMenuConfigOpenDir()
        expect(result).toMatchObject({ ok: false, dir: blockedDir })
        expect(result.error).toBe('打开菜单配置文件目录失败')
        expect(loggerMocks.error).toHaveBeenCalledWith(
            expect.stringContaining('打开菜单配置目录异常')
        )

        pathMocks.configDir = tempDir
        electronMocks.openPath.mockRejectedValue(new Error('shell broken'))
        const thrown = await handleMenuConfigOpenDir()
        expect(thrown).toMatchObject({ ok: false, dir: tempDir })
        expect(thrown.error).toBe('打开菜单配置文件目录失败')
    })
})

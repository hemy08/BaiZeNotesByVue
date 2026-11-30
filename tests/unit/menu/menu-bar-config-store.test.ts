// @vitest-environment jsdom
/**
 * 1.5.7 菜单可配置化批次 B：渲染层菜单配置 store 单测。
 *
 * 覆盖：
 * 1. 加载成功（三份并行 GET，state 字段/loaded/loading/error 状态）；
 * 2. 失败回退（ipc 不可用 / invoke 异常 / 返回非 ok / 结构非法 → 默认值 + error，不阻塞）；
 * 3. 幂等与并发（首次加载只请求一次，并发调用共享 in-flight Promise；loaded 后直接返回）；
 * 4. refresh 强制重读并刷新 state（SAVE/RESET/RELOAD/IMPORT 后的统一入口）；
 * 5. 七个 IPC 操作的封装（SAVE/RESET/RELOAD/EXPORT/IMPORT/OPEN_DIR 的载荷、成功刷新语义、
 *    失败不刷新、取消导入不刷新、ipc 不可用/异常归一化；OPEN_DIR 不触发配置刷新）；
 * 6. 快照/默认值读取（未加载回退默认值且默认值常量不被调用方修改）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../../../src/shared/ipc-channels'
import { DEFAULT_MENU_CONFIGS } from '../../../src/shared/constants/ui/default-menu-configs'
import type { MenuBarConfig } from '../../../src/shared/constants/ui/default-menu-configs'
import {
    exportMenuBarConfig,
    getMenuBarConfigOrDefault,
    getMenuBarConfigSnapshot,
    importMenuBarConfig,
    loadMenuBarConfigs,
    menuBarConfigState,
    openMenuBarConfigDir,
    refreshMenuBarConfigs,
    reloadMenuBarConfig,
    resetMenuBarConfig,
    resetMenuBarConfigStoreForTesting,
    saveMenuBarConfig
} from '../../../src/renderer/src/components/MenuBar/menu-bar-config-store'

const invokeMock = vi.fn()

/** 三份测试配置（结构与默认值同 schema，URL 唯一可辨识） */
function makeConfig(marker: string): MenuBarConfig {
    return {
        version: 1,
        groups: [
            {
                id: `${marker}-group`,
                labelKey: 'menu.online.group.docs',
                items: [
                    {
                        id: `baize:menu:online:${marker}:item`,
                        labelKey: 'menu.online.docs.docsmall',
                        url: `https://${marker}.example/`
                    }
                ]
            }
        ]
    }
}

const onlineConfig = makeConfig('online')
const aiConfig = makeConfig('ai')
const githubConfig = makeConfig('github')

/** 安装 electron 受限 ipcRenderer 替身 */
function stubIpcRenderer(invoke: ReturnType<typeof vi.fn> = invokeMock): void {
    vi.stubGlobal('electron', { ipcRenderer: { invoke } })
}

/** 让 GET 返回指定配置、其余菜单操作返回成功 */
function mockIpcSuccess(): void {
    invokeMock.mockImplementation(async (channel: string, payload?: { menu?: string }) => {
        if (channel === IPC.MENU_CONFIG.GET) {
            const menu = payload?.menu
            const config =
                menu === 'online'
                    ? onlineConfig
                    : menu === 'ai-nav'
                      ? aiConfig
                      : menu === 'github'
                        ? githubConfig
                        : DEFAULT_MENU_CONFIGS[menu as 'online']
            return { ok: true, config, source: 'user' }
        }
        if (channel === IPC.MENU_CONFIG.EXPORT) {
            return { ok: true, canceled: false, filePath: 'C:/export.json' }
        }
        if (channel === IPC.MENU_CONFIG.IMPORT) {
            return { ok: true, canceled: false, config: onlineConfig }
        }
        return { ok: true, config: onlineConfig }
    })
}

beforeEach(() => {
    invokeMock.mockReset()
    stubIpcRenderer()
    resetMenuBarConfigStoreForTesting()
    // 回退路径会经 logger.warn 输出告警；单测静默以免污染输出
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    resetMenuBarConfigStoreForTesting()
    vi.unstubAllGlobals()
})

describe('loadMenuBarConfigs：加载成功', () => {
    it('should load the three menu configs in parallel and fill the state', async () => {
        mockIpcSuccess()
        expect(menuBarConfigState.loaded).toBe(false)
        expect(menuBarConfigState.online).toBeUndefined()

        await loadMenuBarConfigs()

        expect(menuBarConfigState.loaded).toBe(true)
        expect(menuBarConfigState.loading).toBe(false)
        expect(menuBarConfigState.error).toBeUndefined()
        expect(menuBarConfigState.online).toEqual(onlineConfig)
        expect(menuBarConfigState.aiNav).toEqual(aiConfig)
        expect(menuBarConfigState.github).toEqual(githubConfig)
        // 三份配置各一次 GET，载荷只含固定菜单键
        expect(invokeMock).toHaveBeenCalledTimes(3)
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.GET, { menu: 'online' })
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.GET, { menu: 'ai-nav' })
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.GET, { menu: 'github' })
    })

    it('should not request again once loaded (幂等)', async () => {
        mockIpcSuccess()
        await loadMenuBarConfigs()
        await loadMenuBarConfigs()
        expect(invokeMock).toHaveBeenCalledTimes(3)
    })

    it('should share one in-flight load between concurrent calls (避免重复请求)', async () => {
        mockIpcSuccess()
        await Promise.all([loadMenuBarConfigs(), loadMenuBarConfigs()])
        expect(invokeMock).toHaveBeenCalledTimes(3)
        expect(menuBarConfigState.loaded).toBe(true)
    })
})

describe('loadMenuBarConfigs：失败回退默认值（不阻塞菜单）', () => {
    it('should fall back to defaults when the restricted ipcRenderer is unavailable', async () => {
        vi.stubGlobal('electron', {})
        await loadMenuBarConfigs()
        expect(menuBarConfigState.loaded).toBe(true)
        expect(menuBarConfigState.online).toEqual(DEFAULT_MENU_CONFIGS.online)
        expect(menuBarConfigState.aiNav).toEqual(DEFAULT_MENU_CONFIGS['ai-nav'])
        expect(menuBarConfigState.github).toEqual(DEFAULT_MENU_CONFIGS.github)
        expect(menuBarConfigState.error).toContain('受限 ipcRenderer 不可用')
        expect(invokeMock).not.toHaveBeenCalled()
    })

    it('should fall back per config when a GET throws', async () => {
        invokeMock.mockImplementation(async (channel: string, payload?: { menu?: string }) => {
            if (channel !== IPC.MENU_CONFIG.GET) {
                return { ok: true }
            }
            if (payload?.menu === 'ai-nav') {
                throw new Error('ipc broken')
            }
            return { ok: true, config: onlineConfig, source: 'user' }
        })
        await loadMenuBarConfigs()
        expect(menuBarConfigState.online).toEqual(onlineConfig)
        expect(menuBarConfigState.aiNav).toEqual(DEFAULT_MENU_CONFIGS['ai-nav'])
        expect(menuBarConfigState.github).toEqual(onlineConfig)
        expect(menuBarConfigState.error).toContain('ai-nav')
        expect(menuBarConfigState.error).toContain('ipc broken')
    })

    it('should fall back when the main process reports not-ok or an invalid shape', async () => {
        invokeMock.mockImplementation(async (channel: string, payload?: { menu?: string }) => {
            if (payload?.menu === 'online') {
                return {
                    ok: false,
                    config: { version: 1, groups: [] },
                    source: 'default',
                    error: '读取失败'
                }
            }
            if (payload?.menu === 'ai-nav') {
                // 结构非法（version 不符）
                return { ok: true, config: { version: 2, groups: [] }, source: 'user' }
            }
            return undefined
        })
        await loadMenuBarConfigs()
        expect(menuBarConfigState.online).toEqual(DEFAULT_MENU_CONFIGS.online)
        expect(menuBarConfigState.aiNav).toEqual(DEFAULT_MENU_CONFIGS['ai-nav'])
        expect(menuBarConfigState.github).toEqual(DEFAULT_MENU_CONFIGS.github)
        expect(menuBarConfigState.error).toContain('读取失败')
    })

    it('should keep a warning error when a corrupt file fell back to defaults (source=default + error)', async () => {
        invokeMock.mockImplementation(async (channel: string, payload?: { menu?: string }) => {
            if (payload?.menu === 'online') {
                return {
                    ok: true,
                    config: DEFAULT_MENU_CONFIGS.online,
                    source: 'default',
                    error: '菜单配置文件不是合法 JSON（已回退默认配置）'
                }
            }
            return { ok: true, config: onlineConfig, source: 'user' }
        })
        await loadMenuBarConfigs()
        expect(menuBarConfigState.online).toEqual(DEFAULT_MENU_CONFIGS.online)
        expect(menuBarConfigState.error).toContain('不是合法 JSON')
        expect(menuBarConfigState.loaded).toBe(true)
    })
})

describe('refreshMenuBarConfigs：强制重读', () => {
    it('should re-read all three configs and apply the new state', async () => {
        mockIpcSuccess()
        await loadMenuBarConfigs()
        const updatedOnline = makeConfig('updated')
        invokeMock.mockImplementation(async (channel: string, payload?: { menu?: string }) => {
            if (channel !== IPC.MENU_CONFIG.GET) {
                return { ok: true }
            }
            return {
                ok: true,
                config: payload?.menu === 'online' ? updatedOnline : onlineConfig,
                source: 'user'
            }
        })

        await refreshMenuBarConfigs()

        expect(invokeMock).toHaveBeenCalledTimes(6)
        expect(menuBarConfigState.online).toEqual(updatedOnline)
        expect(menuBarConfigState.loaded).toBe(true)
    })
})

describe('配置快照与默认值读取', () => {
    it('should expose undefined snapshot before load and the loaded snapshot after', async () => {
        expect(getMenuBarConfigSnapshot()).toEqual({
            online: undefined,
            aiNav: undefined,
            github: undefined
        })
        mockIpcSuccess()
        await loadMenuBarConfigs()
        expect(getMenuBarConfigSnapshot()).toEqual({
            online: onlineConfig,
            aiNav: aiConfig,
            github: githubConfig
        })
    })

    it('should return a default config fallback that consumers cannot use to mutate the constant', () => {
        const before = getMenuBarConfigOrDefault('online')
        expect(before).toEqual(DEFAULT_MENU_CONFIGS.online)
        before.groups[0].items[0].url = 'https://mutated.example/'
        expect(DEFAULT_MENU_CONFIGS.online.groups[0].items[0].url).not.toBe(
            'https://mutated.example/'
        )
        // 未加载时每次读取得到独立副本
        expect(getMenuBarConfigOrDefault('online')).not.toBe(before)
    })

    it('should prefer the loaded config for getMenuBarConfigOrDefault', async () => {
        mockIpcSuccess()
        await loadMenuBarConfigs()
        expect(getMenuBarConfigOrDefault('ai-nav')).toEqual(aiConfig)
        expect(getMenuBarConfigOrDefault('github')).toEqual(githubConfig)
    })
})

describe('SAVE / RESET / RELOAD / EXPORT / IMPORT / OPEN_DIR 封装', () => {
    it('should save then refresh the menu', async () => {
        mockIpcSuccess()
        const result = await saveMenuBarConfig('online', onlineConfig)
        expect(result.ok).toBe(true)
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.SAVE, {
            menu: 'online',
            config: onlineConfig
        })
        // SAVE 成功后刷新菜单：再 GET 三份
        expect(invokeMock).toHaveBeenCalledTimes(4)
        expect(menuBarConfigState.online).toEqual(onlineConfig)
    })

    it('should not refresh when save fails', async () => {
        invokeMock.mockResolvedValue({ ok: false, error: '校验失败' })
        const result = await saveMenuBarConfig('online', onlineConfig)
        expect(result).toEqual({ ok: false, error: '校验失败' })
        expect(invokeMock).toHaveBeenCalledTimes(1)
        expect(menuBarConfigState.loaded).toBe(false)
    })

    it('should reset then refresh', async () => {
        mockIpcSuccess()
        const result = await resetMenuBarConfig('ai-nav')
        expect(result.ok).toBe(true)
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.RESET, { menu: 'ai-nav' })
        expect(invokeMock).toHaveBeenCalledTimes(4)
        expect(menuBarConfigState.aiNav).toEqual(aiConfig)
    })

    it('should reload then refresh', async () => {
        mockIpcSuccess()
        const result = await reloadMenuBarConfig('github')
        expect(result.ok).toBe(true)
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.RELOAD, { menu: 'github' })
        expect(invokeMock).toHaveBeenCalledTimes(4)
        expect(menuBarConfigState.github).toEqual(githubConfig)
    })

    it('should export without refreshing the menu', async () => {
        mockIpcSuccess()
        const result = await exportMenuBarConfig('online')
        expect(result).toEqual({ ok: true, canceled: false, filePath: 'C:/export.json' })
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.EXPORT, { menu: 'online' })
        expect(invokeMock).toHaveBeenCalledTimes(1)
    })

    it('should import then refresh the menu', async () => {
        mockIpcSuccess()
        const result = await importMenuBarConfig('online')
        expect(result.ok).toBe(true)
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.IMPORT, { menu: 'online' })
        expect(invokeMock).toHaveBeenCalledTimes(4)
        expect(menuBarConfigState.online).toEqual(onlineConfig)
    })

    it('should not refresh when the import dialog is canceled', async () => {
        invokeMock.mockResolvedValue({ ok: true, canceled: true })
        const result = await importMenuBarConfig('online')
        expect(result.canceled).toBe(true)
        expect(invokeMock).toHaveBeenCalledTimes(1)
        expect(menuBarConfigState.loaded).toBe(false)
    })

    it('should normalize unavailable ipc / thrown invoke / invalid result into ok:false', async () => {
        vi.stubGlobal('electron', {})
        await expect(saveMenuBarConfig('online', onlineConfig)).resolves.toMatchObject({
            ok: false,
            error: expect.stringContaining('受限 ipcRenderer 不可用')
        })

        stubIpcRenderer()
        invokeMock.mockRejectedValue(new Error('ipc down'))
        await expect(resetMenuBarConfig('online')).resolves.toMatchObject({
            ok: false,
            error: expect.stringContaining('ipc down')
        })

        invokeMock.mockResolvedValue('not-an-object')
        await expect(reloadMenuBarConfig('online')).resolves.toMatchObject({
            ok: false,
            error: expect.stringContaining('重读菜单配置失败')
        })
        await expect(exportMenuBarConfig('online')).resolves.toMatchObject({ ok: false })
        await expect(importMenuBarConfig('online')).resolves.toMatchObject({ ok: false })
    })

    // 1.5.7 批次 C：打开配置文件目录（无参通道；只打开目录，不刷新配置）
    it('should open the config directory without refreshing the menu', async () => {
        mockIpcSuccess()
        invokeMock.mockResolvedValue({ ok: true, dir: 'C:/Users/me/.baizenotes/config' })
        const result = await openMenuBarConfigDir()
        expect(result).toEqual({ ok: true, dir: 'C:/Users/me/.baizenotes/config' })
        // 无参通道：不传任何载荷（目录由主进程固定生成）
        expect(invokeMock).toHaveBeenCalledWith(IPC.MENU_CONFIG.OPEN_DIR)
        expect(invokeMock).toHaveBeenCalledTimes(1)
    })

    it('should normalize OPEN_DIR failures (unavailable ipc / thrown / invalid result)', async () => {
        vi.stubGlobal('electron', {})
        await expect(openMenuBarConfigDir()).resolves.toMatchObject({
            ok: false,
            error: expect.stringContaining('打开菜单配置文件目录失败')
        })

        stubIpcRenderer()
        invokeMock.mockRejectedValue(new Error('shell down'))
        await expect(openMenuBarConfigDir()).resolves.toMatchObject({
            ok: false,
            error: expect.stringContaining('shell down')
        })

        invokeMock.mockResolvedValue('not-an-object')
        await expect(openMenuBarConfigDir()).resolves.toMatchObject({ ok: false })
    })
})

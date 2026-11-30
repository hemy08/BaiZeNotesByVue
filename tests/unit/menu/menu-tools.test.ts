/**
 * menu-tools.ts 单元测试（1.5.7 菜单可配置化批次 B：动态 URL 查询）
 *
 * 覆盖：
 * 1. tools 菜单 handler 的 open-vue-dialog send 通道与参数（其余菜单不受批次 B 影响）；
 * 2. 在线 / AI 导航 / GitHub 三域改为动态节点后：默认配置逐项命中、用户配置优先、
 *    自定义条目、未知 id / 禁用条目不打开、配置读取失败回退内置默认值、
 *    危险协议 URL 被安全层拦截（OpenOnlineWebPage 之前的二次校验）；
 * 3. 默认值参考映射（onlineSiteUrlMaps / aiMenuUrlMaps）与 shared 默认配置逐项一致
 *    （防止默认 URL 在上移到配置真源后被误改）。
 *
 * 说明：动态节点内部「动态 import 配置 store / 安全工具」在测试中替换为替身，避免触碰
 * electron/app-paths 与真实文件系统；OpenOnlineWebPage 由 mock 记录 URL（其内部协议白名单
 * 校验由 open-online-web-pages 测试覆盖，本文件只断言传参与二次校验路径）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const toolsMocks = vi.hoisted(() => ({
    openOnlineWebPage: vi.fn(),
    getMenuBarConfig: vi.fn(),
    loggerWarn: vi.fn(),
    loggerError: vi.fn()
}))

vi.mock('../../../src/main/dialogs/dialogs', () => ({
    OpenOnlineWebPage: toolsMocks.openOnlineWebPage
}))

// 批次 B：handler 内部动态 import 配置 store（主进程权威校验/落盘逻辑由 menu-config-store 测试覆盖）
vi.mock('../../../src/main/config/menu-config-store', () => ({
    getMenuConfigStore: () => ({
        getMenuBarConfig: toolsMocks.getMenuBarConfig
    })
}))

// 批次 B：handler 内部动态 import 安全工具（真实实现复用 normalizeSafeExternalUrl，
// 这里用同语义替身：仅 http/https 通过）——安全模块加载失败的降级分支见代码注释。
vi.mock('../../../src/main/utils/security/security', () => ({
    normalizeSafeExternalUrl: (url: string): string | null =>
        /^https?:\/\//i.test(url) ? url : null
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: {
        debug: vi.fn(),
        info: vi.fn(),
        log: vi.fn(),
        warn: toolsMocks.loggerWarn,
        error: toolsMocks.loggerError
    }
}))

import * as menuToolsModule from '../../../src/main/ipc/menu/menu-tools'
import {
    toolsMenuHandlers,
    onlineMenuHandlers,
    aiMenuHandlers,
    githubMenuHandlers,
    onlineSiteUrlMaps,
    aiMenuUrlMaps,
    findMenuItemByActionId,
    DYNAMIC_MENU_CONFIG_KEYS
} from '../../../src/main/ipc/menu/menu-tools'
import type { DynamicMenuHandlerNode } from '../../../src/main/ipc/menu/menu-handle'
import { DEFAULT_MENU_CONFIGS } from '../../../src/shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuItemConfig
} from '../../../src/shared/constants/ui/default-menu-configs'

function makeWindow(): { webContents: { send: ReturnType<typeof vi.fn> } } {
    return { webContents: { send: vi.fn() } }
}

/** 断言并取出动态节点（三域节点必须都带 dynamicMenuHandlers 标记） */
function asDynamicNode(node: unknown): DynamicMenuHandlerNode {
    expect((node as DynamicMenuHandlerNode).dynamicMenuHandlers).toBe(true)
    expect(typeof (node as DynamicMenuHandlerNode).resolve).toBe('function')
    return node as DynamicMenuHandlerNode
}

/** 执行一次动态菜单动作（返回 handler 的 Promise 结果） */
async function runDynamicAction(node: DynamicMenuHandlerNode, action: string): Promise<unknown> {
    const handler = node.resolve(action)
    expect(typeof handler).toBe('function')
    return await (handler(makeWindow() as never) as Promise<unknown>)
}

/** 让配置 store 替身返回指定菜单的配置（其它菜单键返回各自默认值） */
function mockConfig(configs: Partial<Record<MenuBarConfigKey, MenuBarConfig>>): void {
    toolsMocks.getMenuBarConfig.mockImplementation(async (key: MenuBarConfigKey) => ({
        ok: true,
        config: configs[key] ?? DEFAULT_MENU_CONFIGS[key],
        source: configs[key] ? 'user' : 'default'
    }))
}

/** 取出默认配置中的全部条目（动作 id 唯一） */
function collectDefaultItems(key: MenuBarConfigKey): MenuItemConfig[] {
    return DEFAULT_MENU_CONFIGS[key].groups.flatMap((group) => group.items)
}

/** 按动作 id 从默认配置取条目（找不到直接失败，避免用例静默漏项） */
function defaultItem(key: MenuBarConfigKey, action: string): MenuItemConfig {
    const item = collectDefaultItems(key).find((candidate) => candidate.id === action)
    expect(item, `默认配置缺少条目：${action}`).toBeDefined()
    return item as MenuItemConfig
}

beforeEach(() => {
    toolsMocks.openOnlineWebPage.mockClear()
    toolsMocks.getMenuBarConfig.mockReset()
    toolsMocks.loggerWarn.mockClear()
    toolsMocks.loggerError.mockClear()
    mockConfig({})
})

describe('toolsMenuHandlers（其它菜单不受批次 B 影响）', () => {
    it('should open the corresponding Vue dialog for each tool', () => {
        const win = makeWindow()
        ;(toolsMenuHandlers['mermaid'] as (w: never) => void)(win as never)
        ;(toolsMenuHandlers['katex'] as (w: never) => void)(win as never)
        ;(toolsMenuHandlers['table'] as (w: never) => void)(win as never)
        ;(toolsMenuHandlers['images'] as (w: never) => void)(win as never)
        expect(win.webContents.send).toHaveBeenCalledWith('baize:dialog:open-vue', 'mermaidEdit')
        expect(win.webContents.send).toHaveBeenCalledWith('baize:dialog:open-vue', 'mathText')
        expect(win.webContents.send).toHaveBeenCalledWith('baize:dialog:open-vue', 'mdSheet')
        expect(win.webContents.send).toHaveBeenCalledWith('baize:dialog:open-vue', 'insertImage')
    })

    it('should expose no drawing handler (FUN-09 removed)', () => {
        // FUN-09：drawing 的 'OpenFile' 通道全库零监听，handler 已删除
        expect((toolsMenuHandlers as unknown as Record<string, unknown>).drawing).toBeUndefined()
    })

    it('should keep only the four reachable tool handlers (integrity)', () => {
        expect(Object.keys(toolsMenuHandlers).sort()).toEqual([
            'images',
            'katex',
            'mermaid',
            'table'
        ])
        for (const handler of Object.values(toolsMenuHandlers)) {
            expect(typeof handler).toBe('function')
        }
    })
})

describe('pluginsMenuHandlers（P2 已删除）', () => {
    it('should not export the retired plugins handler tree', () => {
        // 渲染层 menu_actions.ts 拦截全部 plugins:* 动作（EventBus PLUGIN_TOOL_SHOW），
        // 主进程 pluginsMenuHandlers 唯一实现是向无监听的 OPEN_PLUGIN_TOOL 通道 send，
        // 属"主进程菜单树不可达 + 通道无监听"双死路径，已整体删除。
        expect('pluginsMenuHandlers' in menuToolsModule).toBe(false)
        expect(toolsMocks.openOnlineWebPage).not.toHaveBeenCalled()
    })
})

describe('动态菜单节点（在线 / AI 导航 / GitHub）', () => {
    it('should expose dynamic handler nodes bound to the matching config keys', () => {
        expect(asDynamicNode(onlineMenuHandlers)).toBeDefined()
        expect(asDynamicNode(aiMenuHandlers)).toBeDefined()
        expect(asDynamicNode(githubMenuHandlers)).toBeDefined()
        expect(DYNAMIC_MENU_CONFIG_KEYS).toEqual({
            online: 'online',
            ai: 'ai-nav',
            github: 'github'
        })
    })

    it('should open every default online item URL from the shared default config', async () => {
        const node = asDynamicNode(onlineMenuHandlers)
        for (const item of collectDefaultItems('online')) {
            toolsMocks.openOnlineWebPage.mockClear()
            const opened = await runDynamicAction(node, item.id)
            expect(opened, `在线菜单应打开：${item.id}`).toBe(true)
            expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledTimes(1)
            expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith(item.url)
        }
        expect(collectDefaultItems('online')).toHaveLength(59)
    })

    it('should open every default AI navigation item URL', async () => {
        const node = asDynamicNode(aiMenuHandlers)
        for (const item of collectDefaultItems('ai-nav')) {
            toolsMocks.openOnlineWebPage.mockClear()
            const opened = await runDynamicAction(node, item.id)
            expect(opened, `AI 导航应打开：${item.id}`).toBe(true)
            expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith(item.url)
        }
        expect(collectDefaultItems('ai-nav')).toHaveLength(70)
    })

    it('should open every default GitHub item URL', async () => {
        const node = asDynamicNode(githubMenuHandlers)
        for (const item of collectDefaultItems('github')) {
            toolsMocks.openOnlineWebPage.mockClear()
            const opened = await runDynamicAction(node, item.id)
            expect(opened, `GitHub 菜单应打开：${item.id}`).toBe(true)
            expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith(item.url)
        }
        expect(collectDefaultItems('github')).toHaveLength(5)
    })

    it('should prefer the user-configured URL over the built-in default', async () => {
        const targetId = 'baize:menu:online:tools:cainiao-tools'
        const customUrl = 'https://example.com/custom-online'
        const config: MenuBarConfig = {
            version: 1,
            mergeDefaults: false,
            groups: [
                {
                    id: 'station',
                    labelKey: 'menu.online.group.station',
                    items: [
                        {
                            id: targetId,
                            labelKey: 'menu.online.station.cainiaoTools',
                            url: customUrl
                        }
                    ]
                }
            ]
        }
        mockConfig({ online: config })
        const opened = await runDynamicAction(asDynamicNode(onlineMenuHandlers), targetId)
        expect(opened).toBe(true)
        expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith(customUrl)
    })

    it('should support user-added custom item ids (配置可新增条目)', async () => {
        const customId = 'baize:menu:ai:custom:my-tool'
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'custom',
                    label: 'Custom',
                    items: [{ id: customId, label: 'My Tool', url: 'https://example.com/tool' }]
                }
            ]
        }
        mockConfig({ 'ai-nav': config })
        const opened = await runDynamicAction(asDynamicNode(aiMenuHandlers), customId)
        expect(opened).toBe(true)
        expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith('https://example.com/tool')
    })

    it('should ignore unknown action ids without opening a window', async () => {
        const opened = await runDynamicAction(
            asDynamicNode(onlineMenuHandlers),
            'baize:menu:online:removed:gone'
        )
        expect(opened).toBe(false)
        expect(toolsMocks.openOnlineWebPage).not.toHaveBeenCalled()
        expect(toolsMocks.loggerWarn).toHaveBeenCalled()
    })

    it('should ignore disabled items (enabled === false)', async () => {
        const targetId = 'baize:menu:github:it-tools'
        const item = defaultItem('github', targetId)
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'github',
                    label: 'GitHub',
                    items: [{ ...item, enabled: false }]
                }
            ]
        }
        mockConfig({ github: config })
        const opened = await runDynamicAction(asDynamicNode(githubMenuHandlers), targetId)
        expect(opened).toBe(false)
        expect(toolsMocks.openOnlineWebPage).not.toHaveBeenCalled()
    })

    it('should not route actions from another menu domain to the wrong config', async () => {
        // AI 动作交给在线节点：在线配置里不存在该 id → 不打开
        const opened = await runDynamicAction(
            asDynamicNode(onlineMenuHandlers),
            'baize:menu:ai:hot:chatgpt'
        )
        expect(opened).toBe(false)
        expect(toolsMocks.openOnlineWebPage).not.toHaveBeenCalled()
    })

    it('should fall back to built-in defaults when the config store returns not-ok', async () => {
        toolsMocks.getMenuBarConfig.mockResolvedValue({
            ok: false,
            config: { version: 1, groups: [] },
            source: 'default',
            error: '读取失败'
        })
        const targetId = 'baize:menu:online:docs:docsmall'
        const opened = await runDynamicAction(asDynamicNode(onlineMenuHandlers), targetId)
        expect(opened).toBe(true)
        expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith(
            defaultItem('online', targetId).url
        )
    })

    it('should fall back to built-in defaults when the config store throws', async () => {
        toolsMocks.getMenuBarConfig.mockRejectedValue(new Error('store boom'))
        const targetId = 'baize:menu:ai:hot:chatgpt'
        const opened = await runDynamicAction(asDynamicNode(aiMenuHandlers), targetId)
        expect(opened).toBe(true)
        expect(toolsMocks.openOnlineWebPage).toHaveBeenCalledWith(
            defaultItem('ai-nav', targetId).url
        )
        expect(toolsMocks.loggerWarn).toHaveBeenCalled()
    })

    it('should block non-http(s) configured URLs (安全校验仍生效)', async () => {
        const targetId = 'baize:menu:online:docs:docsmall'
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'docs',
                    labelKey: 'menu.online.group.docs',
                    items: [
                        {
                            id: targetId,
                            labelKey: 'menu.online.docs.docsmall',
                            url: 'javascript:alert(1)'
                        }
                    ]
                }
            ]
        }
        mockConfig({ online: config })
        const opened = await runDynamicAction(asDynamicNode(onlineMenuHandlers), targetId)
        expect(opened).toBe(false)
        expect(toolsMocks.openOnlineWebPage).not.toHaveBeenCalled()
        expect(toolsMocks.loggerWarn).toHaveBeenCalled()
    })
})

describe('findMenuItemByActionId', () => {
    it('should find an item by full action id across groups', () => {
        const item = findMenuItemByActionId(
            DEFAULT_MENU_CONFIGS['ai-nav'],
            'baize:menu:ai:more:jyshare-ai'
        )
        expect(item?.url).toBe('https://www.jyshare.com/ai/')
    })

    it('should return null for malformed configs or unknown ids', () => {
        expect(findMenuItemByActionId(null, 'baize:menu:online:x')).toBeNull()
        expect(findMenuItemByActionId(undefined, 'baize:menu:online:x')).toBeNull()
        expect(findMenuItemByActionId({ version: 1, groups: [] }, 'baize:menu:online:x')).toBeNull()
        // 结构异常（脏数据）不抛异常，安全跳过
        const malformed = {
            version: 1,
            groups: [null, { id: 'bad' }]
        } as unknown as MenuBarConfig
        expect(findMenuItemByActionId(malformed, 'baize:menu:online:x')).toBeNull()
    })
})

describe('默认值参考映射与 shared 默认配置一致', () => {
    it('onlineSiteUrlMaps 的 14 个新站点与默认配置逐项一致', () => {
        const entries = Object.entries(onlineSiteUrlMaps).flatMap(([group, sites]) =>
            Object.entries(sites).map(([slug, url]) => ({
                action: `baize:menu:online:${group}:${slug}`,
                url
            }))
        )
        expect(entries).toHaveLength(14)
        for (const { action, url } of entries) {
            expect(defaultItem('online', action).url, `默认配置 URL 不一致：${action}`).toBe(url)
        }
    })

    it('aiMenuUrlMaps 的 9 组 70 项与默认配置逐项一致', () => {
        const entries = Object.entries(aiMenuUrlMaps).flatMap(([group, tools]) =>
            Object.entries(tools).map(([toolId, url]) => ({
                action: `baize:menu:ai:${group}:${toolId}`,
                url
            }))
        )
        expect(entries).toHaveLength(70)
        for (const { action, url } of entries) {
            expect(defaultItem('ai-nav', action).url, `默认配置 URL 不一致：${action}`).toBe(url)
        }
    })
})

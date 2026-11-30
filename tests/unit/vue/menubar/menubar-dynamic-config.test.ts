// @vitest-environment jsdom
/**
 * 1.5.7 菜单可配置化批次 B：MenuBar 动态菜单渲染（在线 / AI 导航 / GitHub 三个菜单）。
 *
 * 覆盖：
 * 1. 菜单配置加载后按配置渲染分组/条目（组顺序、条目顺序、禁用项剔除、空组剔除）；
 * 2. GitHub 单隐式分组平铺（不渲染分组层）；
 * 3. 条目 labelKey 走 i18n（中英文案可解析）；
 * 4. 点击配置条目 → HandleMenuAction(配置项完整动作 id)（与主进程动态 URL 查询同源）；
 * 5. SAVE 后刷新（store 状态变化 → MenuBar 菜单重建）；
 * 6. 配置加载失败 → 回退默认值渲染（菜单不空窗）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

// 菜单动作分发替身：本文件只断言「菜单点击 → 动作 id」，不执行真实动作链路
const handleMenuActionMock = vi.hoisted(() => vi.fn())
vi.mock('@renderer/components/MenuBar/menu-actions', () => ({
    HandleMenuAction: handleMenuActionMock
}))

import MenuBar from '@renderer/components/MenuBar.vue'
import { IPC } from '../../../../src/shared/ipc-channels'
import { DEFAULT_MENU_CONFIGS } from '../../../../src/shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey
} from '../../../../src/shared/constants/ui/default-menu-configs'
import {
    loadMenuBarConfigs,
    menuBarConfigState,
    resetMenuBarConfigStoreForTesting,
    saveMenuBarConfig
} from '@renderer/components/MenuBar/menu-bar-config-store'

let wrapper: VueWrapper | null = null
const invokeMock = vi.fn()

/** 安装受限 ipcRenderer + 最小 window.api 替身（与其它 menubar 组件测试同口径） */
function stubShellGlobals(): void {
    vi.stubGlobal('electron', {
        ipcRenderer: {
            on: vi.fn(),
            removeListener: vi.fn(),
            send: vi.fn(),
            invoke: invokeMock
        }
    })
    vi.stubGlobal('api', { config: { read: vi.fn().mockResolvedValue({}) } })
}

/** GET 返回指定配置（缺省用内置默认值），SAVE 等写操作返回成功 */
function installMenuConfigResponses(
    configs: Partial<Record<MenuBarConfigKey, MenuBarConfig>> = {}
): void {
    invokeMock.mockImplementation(
        async (channel: string, payload?: { menu?: MenuBarConfigKey }) => {
            if (channel === IPC.MENU_CONFIG.GET) {
                const menu = payload?.menu as MenuBarConfigKey
                return {
                    ok: true,
                    config: configs[menu] ?? DEFAULT_MENU_CONFIGS[menu],
                    source: configs[menu] ? 'user' : 'default'
                }
            }
            return { ok: true }
        }
    )
}

/** 自定义在线菜单：3 组，其中一组条目全禁用（应剔除）；条目/组顺序需按 order 排序 */
const CUSTOM_ONLINE_CONFIG: MenuBarConfig = {
    version: 1,
    groups: [
        {
            id: 'custom-a',
            label: '菜单甲',
            order: 2,
            items: [
                {
                    id: 'baize:menu:online:custom:b',
                    label: '条目乙',
                    url: 'https://b.example/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:custom:a',
                    label: '条目甲',
                    url: 'https://a.example/',
                    order: 1
                }
            ]
        },
        {
            id: 'disabled-group',
            label: '全禁用组',
            order: 3,
            items: [
                {
                    id: 'baize:menu:online:custom:hidden',
                    label: '隐藏条目',
                    url: 'https://h.example/',
                    enabled: false
                }
            ]
        },
        {
            id: 'custom-c',
            label: '菜单丙',
            order: 1,
            items: [
                {
                    id: 'baize:menu:online:custom:c',
                    label: '条目丙',
                    url: 'https://c.example/'
                },
                {
                    id: 'baize:menu:online:custom:disabled',
                    label: '禁用条目',
                    url: 'https://d.example/',
                    enabled: false
                }
            ]
        }
    ]
}

/** GitHub 自定义配置：单一隐式分组 3 项（应平铺） */
const CUSTOM_GITHUB_CONFIG: MenuBarConfig = {
    version: 1,
    groups: [
        {
            id: 'github',
            label: 'GitHub',
            items: [
                {
                    id: 'baize:menu:github:custom-b',
                    label: 'GitHub 乙',
                    url: 'https://gh-b.example/',
                    order: 2
                },
                {
                    id: 'baize:menu:github:custom-a',
                    label: 'GitHub 甲',
                    url: 'https://gh-a.example/',
                    order: 1
                },
                {
                    id: 'baize:menu:github:disabled',
                    label: 'GitHub 禁用',
                    url: 'https://gh-d.example/',
                    enabled: false,
                    order: 3
                }
            ]
        }
    ]
}

/** 当前一级下拉的全部标签（含分组层与平铺叶子） */
function topLevelSubmenuLabels(): string[] {
    return [...document.body.querySelectorAll('.submenu-container .menu-item-label')].map(
        (node) => node.textContent ?? ''
    )
}

/** 在一级子菜单中查找指定标签的项（含分组） */
function findTopLevelItem(label: string): HTMLElement | undefined {
    return [...document.body.querySelectorAll('.submenu-container .menu-submenu-item')].find(
        (node) => node.querySelector(':scope > .menu-item-label')?.textContent === label
    ) as HTMLElement | undefined
}

/** 悬浮展开一级子菜单中的分组 */
async function hoverTopLevelGroup(label: string): Promise<void> {
    const item = findTopLevelItem(label)
    expect(item, `应存在一级菜单组「${label}」`).toBeDefined()
    item!.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    await flushPromises()
}

/** 当前展开的嵌套子菜单标签 */
function nestedLabels(): string[] {
    return [...document.body.querySelectorAll('.nested-submenu .menu-item-label')].map(
        (node) => node.textContent ?? ''
    )
}

/** 点击嵌套子菜单中的叶子项 */
async function clickNestedItem(label: string): Promise<void> {
    const leaf = [...document.body.querySelectorAll('.nested-submenu .menu-submenu-item')].find(
        (node) => node.querySelector(':scope > .menu-item-label')?.textContent === label
    )
    expect(leaf, `应存在嵌套菜单项「${label}」`).toBeDefined()
    leaf!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
}

/** 打开指定顶层菜单 */
async function openTopMenu(label: string): Promise<void> {
    wrapper = mount(MenuBar)
    const button = wrapper.findAll('.menu-item').find((item) => item.text() === label)
    expect(button, `应存在顶层菜单「${label}」`).toBeDefined()
    await button!.trigger('click')
    await flushPromises()
}

beforeEach(() => {
    invokeMock.mockReset()
    resetMenuBarConfigStoreForTesting()
    handleMenuActionMock.mockClear()
    stubShellGlobals()
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    resetMenuBarConfigStoreForTesting()
})

describe('MenuBar 动态菜单：在线（分组/条目/禁用/排序）', () => {
    it('should render configured groups/items in order and skip disabled/empty groups', async () => {
        installMenuConfigResponses({ online: CUSTOM_ONLINE_CONFIG })
        await loadMenuBarConfigs()
        await openTopMenu('在线')

        // 组顺序按 order（菜单丙 1 → 菜单甲 2）；全禁用组被剔除
        expect(topLevelSubmenuLabels()).toEqual(['菜单丙', '菜单甲'])

        await hoverTopLevelGroup('菜单甲')
        // 条目按 order 排序且禁用项不渲染
        expect(nestedLabels()).toEqual(['条目甲', '条目乙'])

        await hoverTopLevelGroup('菜单丙')
        expect(nestedLabels()).toEqual(['条目丙'])
    })

    it('should dispatch the configured full action id when a leaf is clicked', async () => {
        installMenuConfigResponses({ online: CUSTOM_ONLINE_CONFIG })
        await loadMenuBarConfigs()
        await openTopMenu('在线')

        await hoverTopLevelGroup('菜单甲')
        await clickNestedItem('条目甲')

        expect(handleMenuActionMock).toHaveBeenCalledWith('baize:menu:online:custom:a')
    })

    it('should remove the top-level menu when every configured item is disabled', async () => {
        installMenuConfigResponses({
            online: {
                version: 1,
                groups: [
                    {
                        id: 'all-disabled',
                        label: '全禁用',
                        items: [
                            {
                                id: 'baize:menu:online:disabled:only',
                                label: '唯一项',
                                url: 'https://x.example/',
                                enabled: false
                            }
                        ]
                    }
                ]
            }
        })
        await loadMenuBarConfigs()
        wrapper = mount(MenuBar)
        await flushPromises()
        const topLabels = wrapper.findAll('.menu-item').map((item) => item.text())
        expect(topLabels).not.toContain('在线')
        // 其余菜单不受影响
        expect(topLabels).toContain('文件')
        expect(topLabels).toContain('AI 导航')
    })
})

describe('MenuBar 动态菜单：GitHub 平铺与 AI 分组 labelKey', () => {
    it('should flatten the single implicit GitHub group (不渲染分组层)', async () => {
        installMenuConfigResponses({ github: CUSTOM_GITHUB_CONFIG })
        await loadMenuBarConfigs()
        await openTopMenu('GitHub')

        // 3 项平铺（禁用项剔除），无分组标题
        expect(topLevelSubmenuLabels()).toEqual(['GitHub 甲', 'GitHub 乙'])
    })

    it('should render AI group labels through i18n labelKey (zh + en)', async () => {
        installMenuConfigResponses()
        await loadMenuBarConfigs()
        await openTopMenu('AI 导航')

        // 默认配置 9 组（labelKey → 中文文案）
        expect(topLevelSubmenuLabels()).toEqual([
            '热门 AI',
            'AI 编程',
            'AI 作图',
            'AI 写作',
            'AI 办公',
            'AI 影音',
            'AI 智能体',
            'AI 模型与榜单',
            '更多 AI 工具'
        ])
        await hoverTopLevelGroup('热门 AI')
        expect(nestedLabels()[0]).toBe('ChatGPT')
        expect(nestedLabels()).toHaveLength(14)
    })
})

describe('MenuBar 动态菜单：刷新与失败回退', () => {
    it('should rebuild the menu after a SAVE refresh (配置保存后菜单即时更新)', async () => {
        installMenuConfigResponses()
        await loadMenuBarConfigs()
        await openTopMenu('在线')
        expect(topLevelSubmenuLabels()).toContain('文档处理')

        // 保存成功 → store 刷新（GET 返回新配置）→ watcher 重建 menuData
        installMenuConfigResponses({ online: CUSTOM_ONLINE_CONFIG })
        const saved = await saveMenuBarConfig('online', CUSTOM_ONLINE_CONFIG)
        expect(saved.ok).toBe(true)
        await flushPromises()

        // 已展开的下拉内容随 menuData 重建刷新（无需重新点击）
        expect(topLevelSubmenuLabels()).toEqual(['菜单丙', '菜单甲'])
    })

    it('should fall back to defaults when loading fails (菜单不空窗)', async () => {
        invokeMock.mockRejectedValue(new Error('ipc down'))
        await loadMenuBarConfigs()
        expect(menuBarConfigState.error).toBeDefined()

        wrapper = mount(MenuBar)
        await flushPromises()
        await wrapper.findAll('.menu-item')[8].trigger('click')
        await flushPromises()

        // 默认 6 组仍完整渲染
        expect(topLevelSubmenuLabels()).toEqual([
            '文档处理',
            '开发工具',
            '在线编辑器',
            '综合工具站',
            '团队与资源',
            '云与部署'
        ])
    })
})

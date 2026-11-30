/**
 * 1.5.7 菜单可配置化批次 B：菜单配置 → 渲染层菜单树投影单测（纯函数）。
 *
 * 覆盖：
 * 1. 分组/条目投影（labelKey/label 原样、menuAction 直接等于配置项完整 id，不拼前缀）；
 * 2. 排序（order 优先、缺省按数组下标）、启用过滤（条目 enabled=false 跳过、空组不渲染）；
 * 3. GitHub 单隐式分组平铺（不渲染分组层）与多分组不误平铺；
 * 4. 配置未加载（undefined）时 applyMenuBarConfigs 回退默认值（首帧不空窗）；
 * 5. 默认配置投影 == menu-config.ts 静态菜单树（两个消费方同源一致，防投影漂移）；
 * 6. 非可配置菜单保持原对象引用（不被复制/改结构）。
 */
import { describe, it, expect } from 'vitest'
import {
    applyMenuBarConfigs,
    buildMenuBarConfigSubmenu,
    DYNAMIC_MENU_TOP_LEVEL_IDS
} from '../../../src/renderer/src/components/MenuBar/menu-bar-config-to-menu'
import { menuMap } from '../../../src/renderer/src/components/MenuBar/menu-config'
import type { BaiZeMenuEntry } from '../../../src/renderer/src/components/MenuBar/menu-config'
import { DEFAULT_MENU_CONFIGS } from '../../../src/shared/constants/ui/default-menu-configs'
import type { MenuBarConfig } from '../../../src/shared/constants/ui/default-menu-configs'

/** 构造最小配置（默认单分组两项，便于按用例覆盖字段） */
function makeConfig(overrides: Partial<MenuBarConfig> = {}): MenuBarConfig {
    return {
        version: 1,
        groups: [
            {
                id: 'group-a',
                labelKey: 'menu.online.group.docs',
                order: 1,
                items: [
                    {
                        id: 'baize:menu:online:docs:first',
                        labelKey: 'menu.online.docs.docsmall',
                        url: 'https://first.example/',
                        order: 1
                    },
                    {
                        id: 'baize:menu:online:docs:second',
                        label: 'Second',
                        url: 'https://second.example/',
                        order: 2
                    }
                ]
            }
        ],
        ...overrides
    }
}

/** 递归统计叶子数（含 menuAction 的项） */
function countLeaves(items: BaiZeMenuEntry[]): number {
    let count = 0
    for (const item of items) {
        if (item.menuAction) {
            count += 1
        }
        if (item.submenu) {
            count += countLeaves(item.submenu)
        }
    }
    return count
}

describe('buildMenuBarConfigSubmenu：分组/条目投影', () => {
    it('should project groups/items with labelKey/label and full action ids', () => {
        const submenu = buildMenuBarConfigSubmenu(makeConfig())
        expect(submenu).toEqual([
            {
                labelKey: 'menu.online.group.docs',
                submenu: [
                    {
                        labelKey: 'menu.online.docs.docsmall',
                        menuAction: 'baize:menu:online:docs:first'
                    },
                    { label: 'Second', menuAction: 'baize:menu:online:docs:second' }
                ]
            }
        ])
        // 动作 id 直接使用配置项 id（完整 baize:menu:* 前缀），不重复拼前缀
        expect(submenu[0].submenu![0].menuAction).toBe('baize:menu:online:docs:first')
    })

    it('should return an empty array for missing/malformed config', () => {
        expect(buildMenuBarConfigSubmenu(undefined)).toEqual([])
        expect(buildMenuBarConfigSubmenu(null)).toEqual([])
        expect(
            buildMenuBarConfigSubmenu({ version: 1, groups: null } as unknown as MenuBarConfig)
        ).toEqual([])
    })

    it('should not mutate the input config', () => {
        const config = makeConfig()
        const snapshot = JSON.parse(JSON.stringify(config))
        buildMenuBarConfigSubmenu(config)
        expect(config).toEqual(snapshot)
    })
})

describe('buildMenuBarConfigSubmenu：排序与启用过滤', () => {
    it('should sort groups and items by order, falling back to array index', () => {
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'first',
                    label: 'First',
                    // 缺少 order → 使用数组下标（0 + 1 = 1），排在 order:5 的分组之前
                    items: [{ id: 'c', label: 'C', url: 'https://c.example/' }]
                },
                {
                    id: 'later',
                    label: 'Later',
                    order: 5,
                    items: [
                        { id: 'b', label: 'B', url: 'https://b.example/', order: 2 },
                        { id: 'a', label: 'A', url: 'https://a.example/', order: 1 }
                    ]
                }
            ]
        }
        const submenu = buildMenuBarConfigSubmenu(config)
        expect(submenu.map((group) => group.label)).toEqual(['First', 'Later'])
        expect(submenu[1].submenu!.map((item) => item.menuAction)).toEqual(['a', 'b'])
    })

    it('should skip disabled items and prune groups that become empty', () => {
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'empty-after-filter',
                    label: 'Empty',
                    items: [
                        {
                            id: 'disabled-only',
                            label: 'Disabled',
                            url: 'https://x.example/',
                            enabled: false
                        }
                    ]
                },
                {
                    id: 'kept',
                    label: 'Kept',
                    items: [
                        { id: 'visible', label: 'Visible', url: 'https://v.example/' },
                        {
                            id: 'hidden',
                            label: 'Hidden',
                            url: 'https://h.example/',
                            enabled: false
                        }
                    ]
                }
            ]
        }
        const submenu = buildMenuBarConfigSubmenu(config)
        expect(submenu).toHaveLength(1)
        expect(submenu[0].label).toBe('Kept')
        expect(submenu[0].submenu!.map((item) => item.menuAction)).toEqual(['visible'])
    })

    it('should treat enabled 缺省 as enabled (only explicit false skipped)', () => {
        const config = makeConfig()
        const submenu = buildMenuBarConfigSubmenu(config)
        expect(submenu[0].submenu).toHaveLength(2)
    })

    it('should defensively skip a group marked enabled: false (预留字段)', () => {
        const config = makeConfig()
        ;(config.groups[0] as { enabled?: boolean }).enabled = false
        expect(buildMenuBarConfigSubmenu(config)).toEqual([])
    })
})

describe('buildMenuBarConfigSubmenu：GitHub 单隐式分组平铺', () => {
    it('should flatten a single group when flattenSingleGroup is true', () => {
        const submenu = buildMenuBarConfigSubmenu(DEFAULT_MENU_CONFIGS.github, {
            flattenSingleGroup: true
        })
        expect(submenu).toHaveLength(5)
        // 平铺后不出现分组层：每项都是带 menuAction 的叶子
        for (const item of submenu) {
            expect(item.menuAction).toBeDefined()
            expect(item.submenu).toBeUndefined()
        }
        expect(submenu.map((item) => item.menuAction)).toEqual(
            DEFAULT_MENU_CONFIGS.github.groups[0].items.map((item) => item.id)
        )
    })

    it('should keep the group layer when flattenSingleGroup is false', () => {
        const submenu = buildMenuBarConfigSubmenu(DEFAULT_MENU_CONFIGS.github)
        expect(submenu).toHaveLength(1)
        expect(submenu[0].submenu).toHaveLength(5)
    })

    it('should not flatten when there are multiple renderable groups', () => {
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'g1',
                    label: 'G1',
                    items: [{ id: 'a', label: 'A', url: 'https://a.example/' }]
                },
                {
                    id: 'g2',
                    label: 'G2',
                    items: [{ id: 'b', label: 'B', url: 'https://b.example/' }]
                }
            ]
        }
        const submenu = buildMenuBarConfigSubmenu(config, { flattenSingleGroup: true })
        expect(submenu).toHaveLength(2)
        expect(submenu[0].label).toBe('G1')
    })

    it('should return an empty array when a single group has no renderable items', () => {
        const config: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'github',
                    label: 'GitHub',
                    items: [{ id: 'x', label: 'X', url: 'https://x.example/', enabled: false }]
                }
            ]
        }
        expect(buildMenuBarConfigSubmenu(config, { flattenSingleGroup: true })).toEqual([])
    })
})

describe('applyMenuBarConfigs：顶层替换与默认值回退', () => {
    it('should replace the three configurable menus using the configured snapshot', () => {
        const customOnline: MenuBarConfig = {
            version: 1,
            groups: [
                {
                    id: 'custom',
                    label: 'Custom Group',
                    items: [
                        { id: 'baize:menu:online:custom:only', label: 'Only', url: 'https://x/' }
                    ]
                }
            ]
        }
        const result = applyMenuBarConfigs(menuMap.value, { online: customOnline })
        const online = result.find(
            (item) => item.labelKey === DYNAMIC_MENU_TOP_LEVEL_IDS.online.labelKey
        )!
        expect(online.submenu).toEqual([
            {
                label: 'Custom Group',
                submenu: [{ label: 'Only', menuAction: 'baize:menu:online:custom:only' }]
            }
        ])
        // 顶层身份字段（labelKey/accessKey）沿用静态骨架
        expect(online.accessKey).toBe('O')
        // 其它配置未提供 → 回退默认值（GitHub/AI 仍为默认项数）
        const ai = result.find((item) => item.labelKey === 'menu.ai.label')!
        const github = result.find((item) => item.label === 'GitHub')!
        expect(countLeaves(ai.submenu!)).toBe(70)
        expect(github.submenu).toHaveLength(5)
    })

    it('should fall back to default configs when the snapshot is empty (配置未加载)', () => {
        const result = applyMenuBarConfigs(menuMap.value, {})
        const online = result.find((item) => item.labelKey === 'menu.online.label')!
        const ai = result.find((item) => item.labelKey === 'menu.ai.label')!
        const github = result.find((item) => item.label === 'GitHub')!
        expect(online.submenu).toHaveLength(6)
        expect(countLeaves(online.submenu!)).toBe(59)
        expect(ai.submenu).toHaveLength(9)
        expect(countLeaves(ai.submenu!)).toBe(70)
        expect(github.submenu!.map((item) => item.menuAction)).toEqual(
            DEFAULT_MENU_CONFIGS.github.groups[0].items.map((item) => item.id)
        )
    })

    it('should keep the default projection identical to the static menu tree (同源一致)', () => {
        // menu-config.ts 的静态 submenu 与运行时投影同一份默认配置 → 逐项结构一致
        const result = applyMenuBarConfigs(menuMap.value, {})
        for (let index = 0; index < menuMap.value.length; index++) {
            expect(result[index].submenu, `顶层菜单 ${index} 投影不一致`).toEqual(
                menuMap.value[index].submenu
            )
        }
    })

    it('should return non-configurable menus by reference (不改动其余菜单)', () => {
        const result = applyMenuBarConfigs(menuMap.value, {})
        const fileMenu = result[0]
        expect(fileMenu).toBe(menuMap.value[0])
        expect(fileMenu.labelKey).toBe('menu.file.label')
    })

    it('should render an empty submenu when a configured menu is emptied (空组不渲染)', () => {
        const result = applyMenuBarConfigs(menuMap.value, {
            online: { version: 1, groups: [] }
        })
        const online = result.find((item) => item.labelKey === 'menu.online.label')!
        expect(online.submenu).toEqual([])
    })
})

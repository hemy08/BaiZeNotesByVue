/**
 * 1.5.7 菜单可配置化批次 C：菜单栏配置对话框纯数据模型单测
 * （`dialogs/complex/menu-bar-config/model.ts`）。
 *
 * 覆盖：
 * 1. 深拷贝 / 条目统计 / 新增上限（组 20、组内 100、总 500）；
 * 2. 自定义 id 生成（动作 id 域前缀、短随机、冲突重试与兜底、组 id 不与默认分组冲突）；
 * 3. 名称模型：labelKey ↔ label 切换（自定义名称 / 恢复默认名称）、展示文本解析；
 * 4. 分组/条目全部草稿操作（新增/改名/删除/上下移/启用开关/URL 编辑）与越界安全；
 * 5. 校验：名称必填/超长/分组重名、URL 必填/协议/超长/同组重复、组内与总数上限；
 * 6. 保存用配置：order 按数组顺序重排、URL trim、enabled 精简、mergeDefaults 保留；
 * 7. 三个 tab 顺序 / i18n key / 动作 id 前缀契约。
 */
import { describe, it, expect } from 'vitest'
import {
    addGroup,
    addItem,
    buildMenuBarConfigForSave,
    canAddGroup,
    canAddItem,
    cloneMenuBarConfig,
    collectMenuItemIds,
    countMenuBarItems,
    createCustomGroupId,
    createCustomItemId,
    deleteGroup,
    deleteItem,
    findDefaultGroup,
    findDefaultItem,
    hasCustomName,
    isBlockingIssue,
    isHttpUrl,
    MENU_BAR_CONFIG_LIMITS,
    MENU_BAR_CONFIG_TABS,
    MENU_BAR_CONFIG_TAB_LABEL_KEYS,
    MENU_ITEM_ID_PREFIX_BY_KEY,
    moveGroup,
    moveItem,
    resolveEntryDisplayName,
    restoreGroupDefaultName,
    restoreItemDefaultName,
    setGroupCustomName,
    setItemCustomName,
    setItemEnabled,
    setItemUrl,
    validateGroupName,
    validateItemName,
    validateItemUrl,
    validateMenuBarConfigDraft
} from '../../../src/renderer/src/components/dialogs/complex/menu-bar-config/model'
import type {
    MenuBarConfig,
    MenuBarConfigKey
} from '../../../src/shared/constants/ui/default-menu-configs'
import { DEFAULT_MENU_CONFIGS } from '../../../src/shared/constants/ui/default-menu-configs'

/** 深拷贝默认配置作为可变草稿 */
function draftOf(key: MenuBarConfigKey = 'online'): MenuBarConfig {
    return cloneMenuBarConfig(DEFAULT_MENU_CONFIGS[key])
}

/** 生成指定数量条目的分组（URL 唯一，名称合法，id 稳定） */
function makeGroup(
    index: number,
    itemCount = 1,
    overrides: Partial<{ id: string; label: string; labelKey: string; items: unknown[] }> = {}
): Record<string, unknown> {
    return {
        id: overrides.id ?? `group-${index}`,
        order: index + 1,
        label: overrides.label ?? `分组 ${index}`,
        ...(overrides.labelKey ? { labelKey: overrides.labelKey } : {}),
        items:
            overrides.items ??
            Array.from({ length: itemCount }, (_, itemIndex) => ({
                id: `baize:menu:online:group-${index}:item-${itemIndex}`,
                label: `条目 ${index}-${itemIndex}`,
                url: `https://example.com/${index}/${itemIndex}`,
                order: itemIndex + 1
            }))
    }
}

/** 用给定分组构造在线配置 */
function configWithGroups(groups: unknown[]): MenuBarConfig {
    return { version: 1, groups: groups as MenuBarConfig['groups'] }
}

/** 固定随机源（返回固定序列，用于 id 断言） */
function fixedRandom(values: number[]): () => number {
    let index = 0
    return () => values[index++ % values.length]
}

describe('基础操作：深拷贝 / 统计 / 上限判断', () => {
    it('cloneMenuBarConfig 深拷贝且不修改默认值常量', () => {
        const draft = draftOf('online')
        expect(draft).toEqual(DEFAULT_MENU_CONFIGS.online)
        expect(draft).not.toBe(DEFAULT_MENU_CONFIGS.online)
        draft.groups[0].labelKey = 'hacked'
        draft.groups[0].items[0].url = 'https://hacked.example/'
        expect(DEFAULT_MENU_CONFIGS.online.groups[0].labelKey).not.toBe('hacked')
        expect(DEFAULT_MENU_CONFIGS.online.groups[0].items[0].url).not.toBe(
            'https://hacked.example/'
        )
    })

    it('countMenuBarItems 统计所有分组条目总和', () => {
        expect(countMenuBarItems(configWithGroups([makeGroup(1, 2), makeGroup(2, 3)]))).toBe(5)
        expect(countMenuBarItems(configWithGroups([]))).toBe(0)
    })

    it('canAddGroup / canAddItem 按上限判断（组 20 / 组内 100 / 总 500）', () => {
        expect(MENU_BAR_CONFIG_LIMITS).toEqual({
            maxGroups: 20,
            maxItemsPerGroup: 100,
            maxTotalItems: 500,
            maxNameLength: 80,
            maxUrlLength: 2048
        })

        const groups19 = configWithGroups(
            Array.from({ length: 19 }, (_, index) => makeGroup(index, 1))
        )
        expect(canAddGroup(groups19)).toBe(true)
        expect(canAddGroup(configWithGroups([...groups19.groups, makeGroup(19, 1)]))).toBe(false)

        const oneFullGroup = configWithGroups([makeGroup(0, 100)])
        expect(canAddItem(oneFullGroup, 0)).toBe(false)
        expect(canAddItem(configWithGroups([makeGroup(0, 99)]), 0)).toBe(true)
        // 越界分组下标返回 false
        expect(canAddItem(oneFullGroup, 99)).toBe(false)

        // 总数上限：5 组各 100 条（500 条）时不再允许新增
        const total500 = configWithGroups(
            Array.from({ length: 5 }, (_, index) => makeGroup(index, 100))
        )
        expect(countMenuBarItems(total500)).toBe(500)
        expect(canAddItem(total500, 0)).toBe(false)
        expect(canAddGroup(total500)).toBe(true)
    })
})

describe('自定义 id 生成', () => {
    it('按菜单域生成 baize:menu:<域>:custom-<6 位短随机> 动作 id', () => {
        const random = fixedRandom([0, 0, 0, 0, 0, 0])
        expect(createCustomItemId('online', new Set(), random)).toBe(
            'baize:menu:online:custom-aaaaaa'
        )
        expect(createCustomItemId('ai-nav', new Set(), random)).toBe('baize:menu:ai:custom-aaaaaa')
        expect(createCustomItemId('github', new Set(), random)).toBe(
            'baize:menu:github:custom-aaaaaa'
        )
        // 前缀常量与动作域契约一致
        expect(MENU_ITEM_ID_PREFIX_BY_KEY).toEqual({
            online: 'baize:menu:online:',
            'ai-nav': 'baize:menu:ai:',
            github: 'baize:menu:github:'
        })
    })

    it('随机段符合 6 位小写字母/数字，且与已有 id 冲突时自动重试', () => {
        const existing = new Set(['baize:menu:online:custom-aaaaaa'])
        const random = fixedRandom([0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
        const id = createCustomItemId('online', existing, random)
        // 第 1 次候选 aaaaaa 冲突 → 第 2 次候选 ssssss（0.5 * 36 = 18 → 's'）
        expect(id).toBe('baize:menu:online:custom-ssssss')
        expect(id).toMatch(/^baize:menu:online:custom-[a-z0-9]{6}$/)
        expect(existing.has(id)).toBe(false)
    })

    it('随机源固定且全部候选冲突时走确定性兜底（不会死循环）', () => {
        const existing = new Set(['baize:menu:online:custom-aaaaaa'])
        const id = createCustomItemId('online', existing, () => 0)
        expect(id).toBe('baize:menu:online:custom-0001')
    })

    it('分组 id 使用 custom- 前缀且不与当前/默认分组 id 冲突', () => {
        const draft = draftOf('online')
        draft.groups.push({
            id: 'custom-aaaaaa',
            label: '自定义',
            items: []
        })
        const random = fixedRandom([0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
        const id = createCustomGroupId('online', draft, random)
        // 第 1 次候选 aaaaaa 与当前分组冲突 → 第 2 次候选 ssssss
        expect(id).toBe('custom-ssssss')
        // 默认分组 id（docs/dev/...）不会被复用
        expect(DEFAULT_MENU_CONFIGS.online.groups.some((group) => group.id === id)).toBe(false)
    })

    it('collectMenuItemIds 收集全部条目 id；findDefaultGroup/Item 按 id 回查默认配置', () => {
        const draft = draftOf('online')
        const ids = collectMenuItemIds(draft)
        expect(ids.size).toBe(countMenuBarItems(draft))
        expect(ids.has('baize:menu:online:docs:docsmall')).toBe(true)

        const defaultGroup = findDefaultGroup('online', 'docs')
        expect(defaultGroup?.labelKey).toBe('menu.online.group.docs')
        expect(findDefaultGroup('online', 'not-exist')).toBeUndefined()

        const defaultItem = findDefaultItem('ai-nav', 'baize:menu:ai:hot:chatgpt')
        expect(defaultItem?.url).toBe('https://chat.openai.com/')
        expect(findDefaultItem('ai-nav', 'not-exist')).toBeUndefined()
    })
})

describe('名称模型：labelKey ↔ label', () => {
    it('resolveEntryDisplayName 优先翻译 labelKey，其次 label；hasCustomName 判断自定义模式', () => {
        const translate = (key: string): string => `T:${key}`
        expect(
            resolveEntryDisplayName(
                { labelKey: 'menu.online.group.docs', label: '覆盖' },
                translate
            )
        ).toBe('T:menu.online.group.docs')
        expect(resolveEntryDisplayName({ labelKey: 'menu.online.group.docs' })).toBe(
            'menu.online.group.docs'
        )
        expect(resolveEntryDisplayName({ label: '自定义名称' })).toBe('自定义名称')
        expect(resolveEntryDisplayName({})).toBe('')

        expect(hasCustomName({ labelKey: 'menu.x' })).toBe(false)
        expect(hasCustomName({ label: '自定义' })).toBe(true)
        expect(hasCustomName({ labelKey: '', label: '自定义' })).toBe(true)
    })

    it('setGroupCustomName 写入 label 并清掉 labelKey；restoreGroupDefaultName 按 id 恢复默认名称', () => {
        const draft = draftOf('online')
        const customized = setGroupCustomName(draft, 0, '  我的文档  ')
        expect(customized.groups[0].label).toBe('我的文档')
        expect(customized.groups[0].labelKey).toBeUndefined()
        // 纯函数：原草稿不被修改
        expect(draft.groups[0].labelKey).toBe('menu.online.group.docs')

        const restored = restoreGroupDefaultName('online', customized, 0)
        expect(restored.groups[0].labelKey).toBe('menu.online.group.docs')
        expect(restored.groups[0].label).toBeUndefined()

        // GitHub 默认分组是品牌名 label（无 labelKey），恢复时写回 label 原文
        const github = draftOf('github')
        const githubCustom = setGroupCustomName(github, 0, '我的 GitHub')
        expect(githubCustom.groups[0].label).toBe('我的 GitHub')
        const githubRestored = restoreGroupDefaultName('github', githubCustom, 0)
        expect(githubRestored.groups[0].label).toBe('GitHub')
        expect(githubRestored.groups[0].labelKey).toBeUndefined()
    })

    it('setItemCustomName / restoreItemDefaultName 同一规则（越界下标安全返回新配置）', () => {
        const draft = draftOf('online')
        const customized = setItemCustomName(draft, 0, 0, '我的文档站')
        expect(customized.groups[0].items[0].label).toBe('我的文档站')
        expect(customized.groups[0].items[0].labelKey).toBeUndefined()

        const restored = restoreItemDefaultName('online', customized, 0, 0)
        expect(restored.groups[0].items[0].labelKey).toBe('menu.online.docs.docsmall')

        // 越界下标：返回值等于原配置（深拷贝），不抛异常
        expect(setItemCustomName(draft, 99, 0, 'x')).toEqual(draft)
        expect(restoreItemDefaultName('online', draft, 0, 999)).toEqual(draft)
    })
})

describe('分组草稿操作', () => {
    it('addGroup 追加默认名「新分组」并选中新分组；达到上限时 added=false', () => {
        const draft = draftOf('github')
        const result = addGroup('github', draft, '新分组', fixedRandom([0, 0, 0, 0, 0, 0]))
        expect(result.added).toBe(true)
        expect(result.groupIndex).toBe(1)
        expect(result.config.groups).toHaveLength(2)
        expect(result.config.groups[1]).toMatchObject({ label: '新分组', items: [] })
        expect(result.config.groups[1].id).toMatch(/^custom-[a-z0-9]{6}$/)
        // 原草稿不被修改
        expect(draft.groups).toHaveLength(1)

        const full = configWithGroups(Array.from({ length: 20 }, (_, index) => makeGroup(index)))
        expect(addGroup('online', full, '新分组').added).toBe(false)
    })

    it('deleteGroup / moveGroup 含边界安全', () => {
        const draft = draftOf('online')
        const firstId = draft.groups[0].id
        const secondId = draft.groups[1].id

        const deleted = deleteGroup(draft, 0)
        expect(deleted.groups).toHaveLength(draft.groups.length - 1)
        expect(deleted.groups[0].id).toBe(secondId)
        expect(deleteGroup(draft, 99).groups).toHaveLength(draft.groups.length)
        expect(deleteGroup(draft, -1).groups).toHaveLength(draft.groups.length)

        const moved = moveGroup(draft, 0, 1)
        expect(moved.groups[0].id).toBe(secondId)
        expect(moved.groups[1].id).toBe(firstId)
        // 越界移动保持原位
        expect(moveGroup(draft, 0, -1).groups[0].id).toBe(firstId)
        expect(moveGroup(draft, draft.groups.length - 1, 1).groups.at(-1)?.id).toBe(
            draft.groups.at(-1)?.id
        )
        expect(draft.groups[0].id).toBe(firstId)
    })
})

describe('条目草稿操作', () => {
    it('addItem 生成域内自定义 id、追加到分组末尾；上限时 added=false', () => {
        const draft = draftOf('ai-nav')
        const result = addItem(
            'ai-nav',
            draft,
            0,
            { name: '我的 AI', url: 'https://my-ai.example/' },
            fixedRandom([0, 0, 0, 0, 0, 0])
        )
        expect(result.added).toBe(true)
        expect(result.itemIndex).toBe(draft.groups[0].items.length)
        const item = result.config.groups[0].items[result.itemIndex]
        expect(item.id).toBe('baize:menu:ai:custom-aaaaaa')
        expect(item).toMatchObject({
            label: '我的 AI',
            url: 'https://my-ai.example/'
        })
        expect(item.labelKey).toBeUndefined()

        const fullGroup = configWithGroups([makeGroup(0, 100)])
        expect(
            addItem('online', fullGroup, 0, { name: 'x', url: 'https://x.example/' }).added
        ).toBe(false)
    })

    it('deleteItem / moveItem / setItemEnabled / setItemUrl 含 trim 与边界安全', () => {
        const draft = draftOf('online')
        const group = draft.groups[0]
        const firstId = group.items[0].id
        const secondId = group.items[1].id

        const deleted = deleteItem(draft, 0, 0)
        expect(deleted.groups[0].items[0].id).toBe(secondId)
        expect(deleteItem(draft, 0, 999).groups[0].items).toHaveLength(group.items.length)

        const moved = moveItem(draft, 0, 0, 1)
        expect(moved.groups[0].items[0].id).toBe(secondId)
        expect(moved.groups[0].items[1].id).toBe(firstId)
        expect(moveItem(draft, 0, 0, -1).groups[0].items[0].id).toBe(firstId)

        const disabled = setItemEnabled(draft, 0, 0, false)
        expect(disabled.groups[0].items[0].enabled).toBe(false)
        expect(setItemEnabled(draft, 0, 0, true).groups[0].items[0].enabled).toBe(true)

        const urlUpdated = setItemUrl(draft, 0, 0, '  https://trim.example/  ')
        expect(urlUpdated.groups[0].items[0].url).toBe('https://trim.example/')
        // 原草稿不变
        expect(group.items[0].url).toBe('https://docsmall.com/')
    })
})

describe('URL 协议校验', () => {
    it('仅接受 http/https（拒绝 javascript/file/data/ftp/空/含空白）', () => {
        expect(isHttpUrl('https://example.com/')).toBe(true)
        expect(isHttpUrl('http://example.com/a?b=1')).toBe(true)
        expect(isHttpUrl('  https://example.com  ')).toBe(true)
        expect(isHttpUrl('javascript:alert(1)')).toBe(false)
        expect(isHttpUrl('file:///C:/a.txt')).toBe(false)
        expect(isHttpUrl('data:text/html,1')).toBe(false)
        expect(isHttpUrl('ftp://example.com')).toBe(false)
        expect(isHttpUrl('https://exa mple.com')).toBe(false)
        expect(isHttpUrl('')).toBe(false)
        expect(isHttpUrl('not-a-url')).toBe(false)
    })
})

describe('校验函数', () => {
    const translate = (key: string): string => key

    it('validateGroupName：必填 / 超长 / 重名 / 合法', () => {
        const draft = configWithGroups([
            makeGroup(0, 1, { id: 'a', label: '分组甲' }),
            makeGroup(1, 1, { id: 'b', label: '分组乙' })
        ])
        expect(validateGroupName(draft, 0)).toBeNull()
        expect(validateGroupName(draft, 9)).toBeNull()

        const emptyName = configWithGroups([makeGroup(0, 1, { id: 'a', label: '   ' })])
        expect(validateGroupName(emptyName, 0)?.code).toBe('groupNameRequired')

        const longName = configWithGroups([makeGroup(0, 1, { id: 'a', label: 'x'.repeat(81) })])
        expect(validateGroupName(longName, 0)?.code).toBe('groupNameTooLong')
        expect(validateGroupName(longName, 0)?.params?.max).toBe(80)

        const duplicate = configWithGroups([
            makeGroup(0, 1, { id: 'a', label: '同名' }),
            makeGroup(1, 1, { id: 'b', label: '同名' })
        ])
        expect(validateGroupName(duplicate, 1)?.code).toBe('groupNameDuplicate')
        expect(validateGroupName(duplicate, 1)?.params?.name).toBe('同名')

        // 内置 labelKey 通过翻译器比较展示名（不同 key 翻译成同名也算重复）
        const builtinDuplicate = configWithGroups([
            makeGroup(0, 1, { id: 'a', labelKey: 'key.one' }),
            makeGroup(1, 1, { id: 'b', labelKey: 'key.two' })
        ])
        expect(validateGroupName(builtinDuplicate, 0, translate)).toBeNull()
        const sameTranslation = (): string => '同名'
        expect(validateGroupName(builtinDuplicate, 0, sameTranslation)?.code).toBe(
            'groupNameDuplicate'
        )
    })

    it('validateItemName：必填 / 超长 / 合法（labelKey 走翻译器）', () => {
        const draft = configWithGroups([makeGroup(0, 3, { id: 'a' })])
        expect(validateItemName(draft, 0, 0)).toBeNull()
        expect(validateItemName(draft, 0, 99)).toBeNull()

        const emptyName = configWithGroups([
            makeGroup(0, 1, {
                id: 'a',
                items: [{ id: 'i', label: ' ', url: 'https://x.example/' }]
            })
        ])
        expect(validateItemName(emptyName, 0, 0)?.code).toBe('itemNameRequired')

        const longName = configWithGroups([
            makeGroup(0, 1, {
                id: 'a',
                items: [{ id: 'i', label: 'x'.repeat(81), url: 'https://x.example/' }]
            })
        ])
        expect(validateItemName(longName, 0, 0)?.code).toBe('itemNameTooLong')

        const builtin = configWithGroups([
            makeGroup(0, 1, {
                id: 'a',
                items: [
                    { id: 'i', labelKey: 'menu.online.docs.docsmall', url: 'https://x.example/' }
                ]
            })
        ])
        expect(validateItemName(builtin, 0, 0, translate)).toBeNull()
    })

    it('validateItemUrl：必填 / 超长 / 协议 / 同组重复（不同组允许相同 URL）', () => {
        const draft = configWithGroups([makeGroup(0, 2, { id: 'a' }), makeGroup(1, 1, { id: 'b' })])
        expect(validateItemUrl(draft, 0, 0)).toBeNull()
        expect(validateItemUrl(draft, 9, 0)).toBeNull()

        const required = configWithGroups([
            makeGroup(0, 1, { id: 'a', items: [{ id: 'i', label: 'x', url: '  ' }] })
        ])
        expect(validateItemUrl(required, 0, 0)?.code).toBe('itemUrlRequired')

        const invalid = configWithGroups([
            makeGroup(0, 1, {
                id: 'a',
                items: [{ id: 'i', label: 'x', url: 'javascript:alert(1)' }]
            })
        ])
        expect(validateItemUrl(invalid, 0, 0)?.code).toBe('itemUrlInvalid')

        const tooLong = configWithGroups([
            makeGroup(0, 1, {
                id: 'a',
                items: [{ id: 'i', label: 'x', url: `https://x.example/${'a'.repeat(2048)}` }]
            })
        ])
        expect(validateItemUrl(tooLong, 0, 0)?.code).toBe('itemUrlTooLong')

        const duplicate = configWithGroups([
            makeGroup(0, 2, {
                id: 'a',
                items: [
                    { id: 'i1', label: 'x', url: 'https://same.example/' },
                    { id: 'i2', label: 'y', url: ' https://same.example/ ' }
                ]
            }),
            makeGroup(1, 1, {
                id: 'b',
                items: [{ id: 'i3', label: 'z', url: 'https://same.example/' }]
            })
        ])
        expect(validateItemUrl(duplicate, 0, 0)?.code).toBe('itemUrlDuplicate')
        expect(validateItemUrl(duplicate, 0, 1)?.code).toBe('itemUrlDuplicate')
        // 不同分组同 URL 允许
        expect(validateItemUrl(duplicate, 1, 0)).toBeNull()
    })

    it('validateMenuBarConfigDraft：默认三份配置无阻断问题；同 URL 重复仅 warning', () => {
        for (const key of MENU_BAR_CONFIG_TABS) {
            const blocking = validateMenuBarConfigDraft(draftOf(key)).filter(isBlockingIssue)
            expect(blocking, `${key} 默认配置不应有阻断保存的问题`).toEqual([])
        }
        // 内置在线默认配置本身含 1 组同 URL 重复（box3 二维码解码站两个入口），仅提示不阻断
        const onlineIssues = validateMenuBarConfigDraft(draftOf('online'))
        expect(onlineIssues.length).toBeGreaterThan(0)
        expect(onlineIssues.every((issue) => !isBlockingIssue(issue))).toBe(true)
        expect(onlineIssues.every((issue) => issue.code === 'itemUrlDuplicate')).toBe(true)

        const invalid = configWithGroups([
            makeGroup(0, 1, { id: 'a', label: '重复名' }),
            makeGroup(1, 1, {
                id: 'b',
                label: '重复名',
                items: [{ id: 'i', label: '', url: 'ftp://x.example/' }]
            })
        ])
        const issues = validateMenuBarConfigDraft(invalid)
        const codes = issues.map((issue) => issue.code)
        expect(codes).toEqual(
            expect.arrayContaining(['groupNameDuplicate', 'itemNameRequired', 'itemUrlInvalid'])
        )
        const duplicateIssues = issues.filter((issue) => issue.code === 'groupNameDuplicate')
        // 两个分组都命中重名（warning，不阻断保存）
        expect(duplicateIssues.map((issue) => issue.groupIndex)).toEqual([0, 1])
        expect(duplicateIssues.every((issue) => issue.severity === 'warning')).toBe(true)
        // 必填/协议问题为 error（阻断保存）
        expect(
            issues
                .filter(
                    (issue) => issue.code === 'itemNameRequired' || issue.code === 'itemUrlInvalid'
                )
                .every((issue) => issue.severity === 'error')
        ).toBe(true)
    })

    it('validateMenuBarConfigDraft：超上限返回 groupsExceeded / groupItemsExceeded / totalItemsExceeded', () => {
        const tooManyGroups = configWithGroups(
            Array.from({ length: 21 }, (_, index) => makeGroup(index, 1))
        )
        expect(
            validateMenuBarConfigDraft(tooManyGroups).some(
                (issue) => issue.code === 'groupsExceeded'
            )
        ).toBe(true)

        const tooManyInGroup = configWithGroups([makeGroup(0, 101)])
        const groupIssue = validateMenuBarConfigDraft(tooManyInGroup).find(
            (issue) => issue.code === 'groupItemsExceeded'
        )
        expect(groupIssue?.params?.max).toBe(100)
        expect(groupIssue?.params?.name).toBe('分组 0')

        const total501 = configWithGroups([
            ...Array.from({ length: 5 }, (_, index) => makeGroup(index, 100)),
            makeGroup(5, 1)
        ])
        expect(
            validateMenuBarConfigDraft(total501).some(
                (issue) => issue.code === 'totalItemsExceeded'
            )
        ).toBe(true)
    })
})

describe('保存用配置与 tab 契约', () => {
    it('buildMenuBarConfigForSave 按数组顺序重排 order、trim URL、精简 enabled、保留 mergeDefaults', () => {
        const draft: MenuBarConfig = {
            version: 1,
            mergeDefaults: true,
            groups: [
                {
                    id: 'g2',
                    label: '第二组',
                    order: 99,
                    items: [
                        {
                            id: 'i2',
                            label: '第二项',
                            url: '  https://second.example/  ',
                            order: 42,
                            enabled: true
                        },
                        {
                            id: 'i1',
                            labelKey: 'menu.online.docs.docsmall',
                            url: 'https://first.example/',
                            enabled: false,
                            order: 7
                        }
                    ]
                },
                {
                    id: 'g1',
                    labelKey: 'menu.online.group.docs',
                    items: [{ id: 'i3', label: '', url: 'https://third.example/', order: 1 }]
                }
            ]
        }
        const saved = buildMenuBarConfigForSave(draft)
        expect(saved.mergeDefaults).toBe(true)
        expect(saved.groups.map((group) => [group.id, group.order])).toEqual([
            ['g2', 1],
            ['g1', 2]
        ])
        expect(saved.groups[0].items.map((item) => [item.id, item.order])).toEqual([
            ['i2', 1],
            ['i1', 2]
        ])
        expect(saved.groups[0].items[0].url).toBe('https://second.example/')
        // enabled === true 视为默认值，不写盘（与服务端精简口径一致）；false 保留
        expect(saved.groups[0].items[0].enabled).toBeUndefined()
        expect(saved.groups[0].items[1].enabled).toBe(false)
        // label 为空字符串时不写该字段（避免服务端把空 label 当非法）
        expect(saved.groups[1].items[0].label).toBeUndefined()
        // 深拷贝：不修改传入草稿
        expect(draft.groups[0].order).toBe(99)
        expect(draft.groups[0].items[0].url).toBe('  https://second.example/  ')
    })

    it('三个 tab 顺序与 i18n key / 动作 id 前缀契约', () => {
        expect(MENU_BAR_CONFIG_TABS).toEqual(['online', 'ai-nav', 'github'])
        expect(MENU_BAR_CONFIG_TAB_LABEL_KEYS).toEqual({
            online: 'dialogRenderer.menuBarConfig.tabOnline',
            'ai-nav': 'dialogRenderer.menuBarConfig.tabAiNav',
            github: 'dialogRenderer.menuBarConfig.tabGithub'
        })
    })
})

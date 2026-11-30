/**
 * 1.5.7 菜单可配置化批次 C：菜单栏配置对话框的纯数据模型（草稿操作 / 校验 / id 生成）。
 *
 * ## 定位
 * 本模块只包含**纯函数**（不 import Vue / 不访问 IPC / 不读 DOM），供：
 * 1. `useMenuBarConfigDialog.ts` 的草稿编排复用（每个操作返回新配置，避免原地修改共享快照）；
 * 2. 单测直接覆盖全部分组/条目操作、边界与校验分支（无需挂载组件）。
 *
 * ## 与主进程 store 的关系（双保险）
 * - 渲染层校验只用于「保存前尽早提示 + 阻止明显非法草稿落盘」；
 * - 主进程 `config/menu-config-store.ts` 才是权威校验（schema/URL 协议/上限/原子写），
 *   保存失败时对话框展示主进程返回的 error，两层职责不重复、不互相替代；
 * - 上限常量与主进程 store 对齐（组 20 / 组内 100 / 总 500 / 名称 80 字符 / URL 2048），
 *   由 `tests/unit/vue2/ai-dialogs/menu-bar-config-dialog.test.ts` 与 store 常量交叉断言。
 *
 * ## 名称模型（labelKey ↔ label）
 * - 内置默认项/默认分组带 `labelKey`（随界面语言变化）；用户点「自定义名称」后改为
 *   `label` 原文并清掉 `labelKey`（主进程同样要求两者至少存在一个）；
 * - 「恢复默认名称」按 id 回查 `DEFAULT_MENU_CONFIGS`，恢复默认 labelKey（GitHub 分组
 *   这类品牌名默认值为 `label`，恢复为默认 label 原文）；
 * - 新增分组/条目没有默认值，始终使用 `label`。
 */
import { DEFAULT_MENU_CONFIGS } from '../../../../../../shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuGroupConfig,
    MenuItemConfig
} from '../../../../../../shared/constants/ui/default-menu-configs'

/** 三个可配置菜单 tab（顺序即对话框 tab 顺序） */
export const MENU_BAR_CONFIG_TABS: readonly MenuBarConfigKey[] = ['online', 'ai-nav', 'github']

/** tab 的 i18n key（标签文案唯一真源：dialogRenderer.menuBarConfig.*） */
export const MENU_BAR_CONFIG_TAB_LABEL_KEYS: Readonly<Record<MenuBarConfigKey, string>> = {
    online: 'dialogRenderer.menuBarConfig.tabOnline',
    'ai-nav': 'dialogRenderer.menuBarConfig.tabAiNav',
    github: 'dialogRenderer.menuBarConfig.tabGithub'
}

/**
 * 新增条目的动作 id 前缀（按菜单域）。
 *
 * 动作 id 契约：新增项 = `<prefix>custom-<短随机>`（如 `baize:menu:online:custom-a1b2c3`），
 * 主进程按完整 id 查 URL 动态分发（见 `main/ipc/menu-tools.ts`），因此前缀必须与菜单域一致。
 * ai-nav 菜单复用既有 `baize:menu:ai:` 动作域（与默认项一致）。
 */
export const MENU_ITEM_ID_PREFIX_BY_KEY: Readonly<Record<MenuBarConfigKey, string>> = {
    online: 'baize:menu:online:',
    'ai-nav': 'baize:menu:ai:',
    github: 'baize:menu:github:'
}

/** 与主进程 `menu-config-store.ts` 对齐的硬上限（客户端提前拦截；服务端仍权威校验） */
export const MENU_BAR_CONFIG_LIMITS = {
    /** 最大分组数（MENU_CONFIG_MAX_GROUPS） */
    maxGroups: 20,
    /** 每组最大条目数（MENU_CONFIG_MAX_ITEMS_PER_GROUP） */
    maxItemsPerGroup: 100,
    /** 总条目上限（MENU_CONFIG_MAX_TOTAL_ITEMS） */
    maxTotalItems: 500,
    /** 名称最大字符数（MENU_CONFIG_MAX_LABEL_CHARS） */
    maxNameLength: 80,
    /** URL 最大字符数（MENU_CONFIG_MAX_URL_CHARS） */
    maxUrlLength: 2048
} as const

/** 随机源（默认 Math.random；单测可注入固定序列保证 id 可预期） */
export type RandomSource = () => number

/** 名称解析器：把 labelKey 翻译为当前界面语言文本（对话框传 `t`；纯逻辑测试可省略） */
export type LabelTranslator = (labelKey: string) => string

/** 自定义 id 的随机段字符集（小写字母 + 数字，符合动作 id 三段式/通道命名口径） */
const CUSTOM_TOKEN_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
/** 自定义 id 随机段长度（6 位 36 进制，冲突概率可忽略；碰撞时自动重试） */
const CUSTOM_TOKEN_LENGTH = 6
/** 随机 id 生成的最大重试次数（超出后走确定性递增兜底，保证不会死循环） */
const CUSTOM_ID_MAX_ATTEMPTS = 20

/**
 * 深拷贝菜单配置（草稿与 store 快照隔离；默认值常量绝不被原地修改）。
 *
 * @param config 待拷贝配置
 */
export function cloneMenuBarConfig(config: MenuBarConfig): MenuBarConfig {
    return JSON.parse(JSON.stringify(config)) as MenuBarConfig
}

/** 统计配置内条目总数 */
export function countMenuBarItems(config: MenuBarConfig): number {
    return config.groups.reduce((sum, group) => sum + group.items.length, 0)
}

/** 是否还能新增分组（达到上限后 UI 禁用新增按钮并提示） */
export function canAddGroup(config: MenuBarConfig): boolean {
    return config.groups.length < MENU_BAR_CONFIG_LIMITS.maxGroups
}

/** 指定分组是否还能新增条目（组内上限 + 总数上限双重限制） */
export function canAddItem(config: MenuBarConfig, groupIndex: number): boolean {
    const group = config.groups[groupIndex]
    if (!group) {
        return false
    }
    return (
        group.items.length < MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup &&
        countMenuBarItems(config) < MENU_BAR_CONFIG_LIMITS.maxTotalItems
    )
}

/** 收集配置内全部条目 id（新增自定义条目生成 id 时防冲突） */
export function collectMenuItemIds(config: MenuBarConfig): Set<string> {
    const ids = new Set<string>()
    for (const group of config.groups) {
        for (const item of group.items) {
            ids.add(item.id)
        }
    }
    return ids
}

/** 生成随机短 token（长度固定；random 越界时按 0 处理，保持纯函数可预期） */
function randomToken(random: RandomSource): string {
    let token = ''
    for (let index = 0; index < CUSTOM_TOKEN_LENGTH; index += 1) {
        const value = random()
        const normalized = Number.isFinite(value) ? Math.abs(value) % 1 : 0
        token += CUSTOM_TOKEN_ALPHABET.charAt(
            Math.floor(normalized * CUSTOM_TOKEN_ALPHABET.length) % CUSTOM_TOKEN_ALPHABET.length
        )
    }
    return token
}

/**
 * 生成新增条目的动作 id：`<域前缀>custom-<6 位短随机>`，并保证在配置内全局唯一。
 *
 * @param menuKey 菜单键（决定动作 id 域前缀）
 * @param existingIds 当前配置内已存在的全部条目 id（含三个菜单域的默认项）
 * @param random 随机源（单测注入固定值）
 */
export function createCustomItemId(
    menuKey: MenuBarConfigKey,
    existingIds: ReadonlySet<string>,
    random: RandomSource = Math.random
): string {
    const prefix = MENU_ITEM_ID_PREFIX_BY_KEY[menuKey]
    for (let attempt = 0; attempt < CUSTOM_ID_MAX_ATTEMPTS; attempt += 1) {
        const candidate = `${prefix}custom-${randomToken(random)}`
        if (!existingIds.has(candidate)) {
            return candidate
        }
    }
    // 兜底：随机源固定/极端碰撞时用确定性后缀递增（仍保持 `custom-` 形态）
    let suffix = 1
    while (existingIds.has(`${prefix}custom-${String(suffix).padStart(4, '0')}`)) {
        suffix += 1
    }
    return `${prefix}custom-${String(suffix).padStart(4, '0')}`
}

/**
 * 生成新分组 id（`custom-<6 位短随机>`），与当前配置分组 id 及该菜单默认分组 id 都不冲突。
 *
 * 说明：store 对分组 id 只做「全局唯一 / 非空 / 无控制字符」校验；使用 `custom-` 前缀
 * 与内置分组（docs/dev/hot/github…）天然区分，便于用户排查磁盘 JSON。
 */
export function createCustomGroupId(
    menuKey: MenuBarConfigKey,
    config: MenuBarConfig,
    random: RandomSource = Math.random
): string {
    const reserved = new Set<string>(config.groups.map((group) => group.id))
    for (const group of DEFAULT_MENU_CONFIGS[menuKey].groups) {
        reserved.add(group.id)
    }
    for (let attempt = 0; attempt < CUSTOM_ID_MAX_ATTEMPTS; attempt += 1) {
        const candidate = `custom-${randomToken(random)}`
        if (!reserved.has(candidate)) {
            return candidate
        }
    }
    let suffix = 1
    while (reserved.has(`custom-group-${suffix}`)) {
        suffix += 1
    }
    return `custom-group-${suffix}`
}

/** 按 id 在默认配置中查找分组（「恢复默认名称」使用） */
export function findDefaultGroup(
    menuKey: MenuBarConfigKey,
    groupId: string
): MenuGroupConfig | undefined {
    return DEFAULT_MENU_CONFIGS[menuKey].groups.find((group) => group.id === groupId)
}

/** 按 id 在默认配置中查找条目（「恢复默认名称」使用） */
export function findDefaultItem(
    menuKey: MenuBarConfigKey,
    itemId: string
): MenuItemConfig | undefined {
    for (const group of DEFAULT_MENU_CONFIGS[menuKey].groups) {
        const item = group.items.find((candidate) => candidate.id === itemId)
        if (item) {
            return item
        }
    }
    return undefined
}

/** 名称型字段（分组/条目共用 labelKey + label 的组合） */
interface NameFields {
    labelKey?: string
    label?: string
}

/**
 * 解析名称展示文本：优先 labelKey 翻译值，其次 label 原文，都没有时返回空串。
 *
 * @param entry 分组或条目
 * @param translate labelKey 翻译器（对话框传 `t`；省略时回退显示 labelKey 本身）
 */
export function resolveEntryDisplayName(entry: NameFields, translate?: LabelTranslator): string {
    if (typeof entry.labelKey === 'string' && entry.labelKey.length > 0) {
        return translate ? translate(entry.labelKey) : entry.labelKey
    }
    return entry.label ?? ''
}

/** 是否处于「自定义名称」模式（内置项清掉 labelKey 后为 true；新增项恒为 true） */
export function hasCustomName(entry: NameFields): boolean {
    return !(typeof entry.labelKey === 'string' && entry.labelKey.length > 0)
}

/**
 * 设置分组自定义名称（`label` 原文 + 清掉 `labelKey`）。
 *
 * 返回新配置；下标非法时原样返回深拷贝（调用方无需先行判空）。
 */
export function setGroupCustomName(
    config: MenuBarConfig,
    groupIndex: number,
    name: string
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const group = next.groups[groupIndex]
    if (!group) {
        return next
    }
    delete group.labelKey
    group.label = name.trim()
    return next
}

/** 恢复分组默认名称（按 id 回查默认配置，恢复默认 labelKey 或品牌 label） */
export function restoreGroupDefaultName(
    menuKey: MenuBarConfigKey,
    config: MenuBarConfig,
    groupIndex: number
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const group = next.groups[groupIndex]
    if (!group) {
        return next
    }
    const defaultGroup = findDefaultGroup(menuKey, group.id)
    if (!defaultGroup) {
        return next
    }
    if (defaultGroup.labelKey) {
        group.labelKey = defaultGroup.labelKey
        delete group.label
    } else if (defaultGroup.label) {
        group.label = defaultGroup.label
        delete group.labelKey
    }
    return next
}

/** 设置条目自定义名称（`label` 原文 + 清掉 `labelKey`） */
export function setItemCustomName(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number,
    name: string
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const item = next.groups[groupIndex]?.items[itemIndex]
    if (!item) {
        return next
    }
    delete item.labelKey
    item.label = name.trim()
    return next
}

/** 恢复条目默认名称（按 id 回查默认配置） */
export function restoreItemDefaultName(
    menuKey: MenuBarConfigKey,
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const item = next.groups[groupIndex]?.items[itemIndex]
    if (!item) {
        return next
    }
    const defaultItem = findDefaultItem(menuKey, item.id)
    if (!defaultItem) {
        return next
    }
    if (defaultItem.labelKey) {
        item.labelKey = defaultItem.labelKey
        delete item.label
    } else if (defaultItem.label) {
        item.label = defaultItem.label
        delete item.labelKey
    }
    return next
}

/** 新增分组（默认名「新分组」，追加到末尾；达到上限时原样返回并告知） */
export function addGroup(
    menuKey: MenuBarConfigKey,
    config: MenuBarConfig,
    name: string,
    random: RandomSource = Math.random
): { config: MenuBarConfig; groupIndex: number; added: boolean } {
    const next = cloneMenuBarConfig(config)
    if (!canAddGroup(config)) {
        return { config: next, groupIndex: -1, added: false }
    }
    next.groups.push({
        id: createCustomGroupId(menuKey, config, random),
        label: name.trim(),
        items: []
    })
    return { config: next, groupIndex: next.groups.length - 1, added: true }
}

/** 删除分组（返回新配置；下标非法时原样返回） */
export function deleteGroup(config: MenuBarConfig, groupIndex: number): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    if (groupIndex >= 0 && groupIndex < next.groups.length) {
        next.groups.splice(groupIndex, 1)
    }
    return next
}

/** 移动分组（delta = -1 上移 / +1 下移；越界时保持原位并返回新配置） */
export function moveGroup(config: MenuBarConfig, groupIndex: number, delta: -1 | 1): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const targetIndex = groupIndex + delta
    if (
        groupIndex < 0 ||
        groupIndex >= next.groups.length ||
        targetIndex < 0 ||
        targetIndex >= next.groups.length
    ) {
        return next
    }
    const [moved] = next.groups.splice(groupIndex, 1)
    next.groups.splice(targetIndex, 0, moved)
    return next
}

/** 新增条目（追加到指定分组末尾；超过组内/总数上限时原样返回并告知） */
export function addItem(
    menuKey: MenuBarConfigKey,
    config: MenuBarConfig,
    groupIndex: number,
    item: { name: string; url: string },
    random: RandomSource = Math.random
): { config: MenuBarConfig; itemIndex: number; added: boolean } {
    const next = cloneMenuBarConfig(config)
    const group = next.groups[groupIndex]
    if (!group || !canAddItem(config, groupIndex)) {
        return { config: next, itemIndex: -1, added: false }
    }
    group.items.push({
        id: createCustomItemId(menuKey, collectMenuItemIds(config), random),
        label: item.name.trim(),
        url: item.url.trim(),
        order: group.items.length + 1
    })
    return { config: next, itemIndex: group.items.length - 1, added: true }
}

/** 删除条目（返回新配置；下标非法时原样返回） */
export function deleteItem(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const group = next.groups[groupIndex]
    if (group && itemIndex >= 0 && itemIndex < group.items.length) {
        group.items.splice(itemIndex, 1)
    }
    return next
}

/** 移动条目（delta = -1 上移 / +1 下移；越界时保持原位） */
export function moveItem(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number,
    delta: -1 | 1
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const group = next.groups[groupIndex]
    if (!group) {
        return next
    }
    const targetIndex = itemIndex + delta
    if (
        itemIndex < 0 ||
        itemIndex >= group.items.length ||
        targetIndex < 0 ||
        targetIndex >= group.items.length
    ) {
        return next
    }
    const [moved] = group.items.splice(itemIndex, 1)
    group.items.splice(targetIndex, 0, moved)
    return next
}

/** 设置条目启用状态（复选框；显式写 boolean，缺省 true 的语义由 store 归一化） */
export function setItemEnabled(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number,
    enabled: boolean
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const item = next.groups[groupIndex]?.items[itemIndex]
    if (item) {
        item.enabled = enabled
    }
    return next
}

/** 设置条目 URL（trim 后写入；格式校验由校验函数负责） */
export function setItemUrl(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number,
    url: string
): MenuBarConfig {
    const next = cloneMenuBarConfig(config)
    const item = next.groups[groupIndex]?.items[itemIndex]
    if (item) {
        item.url = url.trim()
    }
    return next
}

/** 是否合法 http/https URL（与服务端 `normalizeSafeExternalUrl` 同口径：仅这两种协议） */
export function isHttpUrl(value: string): boolean {
    const trimmed = value.trim()
    if (trimmed === '' || /\s/.test(trimmed)) {
        return false
    }
    try {
        const parsed = new URL(trimmed)
        return (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname !== ''
        )
    } catch {
        return false
    }
}

/** 校验问题编码（文案 key 由对话框映射到 dialogRenderer.menuBarConfig.*） */
export type MenuConfigIssueCode =
    | 'groupsExceeded'
    | 'groupNameRequired'
    | 'groupNameTooLong'
    | 'groupNameDuplicate'
    | 'groupItemsExceeded'
    | 'totalItemsExceeded'
    | 'itemNameRequired'
    | 'itemNameTooLong'
    | 'itemUrlRequired'
    | 'itemUrlInvalid'
    | 'itemUrlTooLong'
    | 'itemUrlDuplicate'

/**
 * 校验问题严重级别：
 * - `error`：阻断保存（名称/URL 必填与格式、超长、上限）；
 * - `warning`：仅提示、不阻断保存（分组重名 / 同组内 URL 重复）。
 *
 * 为什么重复类问题不阻断：内置默认配置本身允许同组同 URL（例如在线「开发工具」组内的
 * 二维码解码站同时作为 box3 与通用入口），阻断会让用户无法保存未改动的默认配置；
 * 需求口径也是「提示」而非「禁止」。
 */
export type MenuConfigIssueSeverity = 'error' | 'warning'

/** 单条校验问题（带定位下标，便于内联定位与顶部汇总） */
export interface MenuConfigValidationIssue {
    code: MenuConfigIssueCode
    severity: MenuConfigIssueSeverity
    /** 命中的分组下标（分组级问题或条目所在分组） */
    groupIndex?: number
    /** 命中的条目下标（条目级问题） */
    itemIndex?: number
    /** 文案参数（max / name / url 等） */
    params?: Record<string, string | number>
}

/** 是否为阻断保存的错误（warning 只提示不阻断） */
export function isBlockingIssue(issue: MenuConfigValidationIssue): boolean {
    return issue.severity === 'error'
}

/** 校验分组名称（空 / 超长 → error；与其它分组重名 → warning） */
export function validateGroupName(
    config: MenuBarConfig,
    groupIndex: number,
    translate?: LabelTranslator
): MenuConfigValidationIssue | null {
    const group = config.groups[groupIndex]
    if (!group) {
        return null
    }
    const name = resolveEntryDisplayName(group, translate).trim()
    if (name === '') {
        return { code: 'groupNameRequired', severity: 'error', groupIndex }
    }
    if (name.length > MENU_BAR_CONFIG_LIMITS.maxNameLength) {
        return {
            code: 'groupNameTooLong',
            severity: 'error',
            groupIndex,
            params: { max: MENU_BAR_CONFIG_LIMITS.maxNameLength }
        }
    }
    const duplicated = config.groups.some((other, index) => {
        if (index === groupIndex) {
            return false
        }
        return resolveEntryDisplayName(other, translate).trim() === name
    })
    if (duplicated) {
        return { code: 'groupNameDuplicate', severity: 'warning', groupIndex, params: { name } }
    }
    return null
}

/** 校验条目名称（空 / 超长） */
export function validateItemName(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number,
    translate?: LabelTranslator
): MenuConfigValidationIssue | null {
    const item = config.groups[groupIndex]?.items[itemIndex]
    if (!item) {
        return null
    }
    const name = resolveEntryDisplayName(item, translate).trim()
    if (name === '') {
        return { code: 'itemNameRequired', severity: 'error', groupIndex, itemIndex }
    }
    if (name.length > MENU_BAR_CONFIG_LIMITS.maxNameLength) {
        return {
            code: 'itemNameTooLong',
            severity: 'error',
            groupIndex,
            itemIndex,
            params: { max: MENU_BAR_CONFIG_LIMITS.maxNameLength }
        }
    }
    return null
}

/** 校验条目 URL（空 / 超长 / 非 http(s) → error；同组内重复 → warning） */
export function validateItemUrl(
    config: MenuBarConfig,
    groupIndex: number,
    itemIndex: number
): MenuConfigValidationIssue | null {
    const group = config.groups[groupIndex]
    const item = group?.items[itemIndex]
    if (!group || !item) {
        return null
    }
    const url = item.url.trim()
    if (url === '') {
        return { code: 'itemUrlRequired', severity: 'error', groupIndex, itemIndex }
    }
    if (url.length > MENU_BAR_CONFIG_LIMITS.maxUrlLength) {
        return {
            code: 'itemUrlTooLong',
            severity: 'error',
            groupIndex,
            itemIndex,
            params: { max: MENU_BAR_CONFIG_LIMITS.maxUrlLength }
        }
    }
    if (!isHttpUrl(url)) {
        return { code: 'itemUrlInvalid', severity: 'error', groupIndex, itemIndex }
    }
    const duplicated = group.items.some(
        (other, index) => index !== itemIndex && other.url.trim() === url
    )
    if (duplicated) {
        return {
            code: 'itemUrlDuplicate',
            severity: 'warning',
            groupIndex,
            itemIndex,
            params: { url }
        }
    }
    return null
}

/**
 * 全量校验草稿（保存前调用）：上限 → 逐分组名称 → 逐条目名称/URL。
 *
 * @returns 问题列表（顺序稳定：分组顺序 + 组内顺序）；同时含 error（阻断）与
 *          warning（仅提示），保存判断由 {@link isBlockingIssue} 过滤。
 */
export function validateMenuBarConfigDraft(
    config: MenuBarConfig,
    translate?: LabelTranslator
): MenuConfigValidationIssue[] {
    const issues: MenuConfigValidationIssue[] = []
    if (config.groups.length > MENU_BAR_CONFIG_LIMITS.maxGroups) {
        issues.push({
            code: 'groupsExceeded',
            severity: 'error',
            params: { max: MENU_BAR_CONFIG_LIMITS.maxGroups }
        })
    }
    const totalItems = countMenuBarItems(config)
    if (totalItems > MENU_BAR_CONFIG_LIMITS.maxTotalItems) {
        issues.push({
            code: 'totalItemsExceeded',
            severity: 'error',
            params: { max: MENU_BAR_CONFIG_LIMITS.maxTotalItems }
        })
    }
    config.groups.forEach((group, groupIndex) => {
        if (group.items.length > MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup) {
            issues.push({
                code: 'groupItemsExceeded',
                severity: 'error',
                groupIndex,
                params: {
                    name: resolveEntryDisplayName(group, translate),
                    max: MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup
                }
            })
        }
        const groupIssue = validateGroupName(config, groupIndex, translate)
        if (groupIssue) {
            issues.push(groupIssue)
        }
        group.items.forEach((_item, itemIndex) => {
            const nameIssue = validateItemName(config, groupIndex, itemIndex, translate)
            if (nameIssue) {
                issues.push(nameIssue)
            }
            const urlIssue = validateItemUrl(config, groupIndex, itemIndex)
            if (urlIssue) {
                issues.push(urlIssue)
            }
        })
    })
    return issues
}

/**
 * 生成保存用配置：按数组顺序重写组/条目 `order`（1-based），并只保留 schema 字段。
 *
 * 说明：草稿数组即用户当前顺序（上移/下移直接重排数组），因此保存时一次性重写 order
 * 比每次移动都改 order 更简单且不会出现跳号；主进程保存后仍会排序/重排并重新校验。
 */
export function buildMenuBarConfigForSave(config: MenuBarConfig): MenuBarConfig {
    const clone = cloneMenuBarConfig(config)
    return {
        version: 1,
        ...(clone.mergeDefaults === true ? { mergeDefaults: true } : {}),
        groups: clone.groups.map((group, groupIndex) => ({
            id: group.id,
            ...(group.labelKey ? { labelKey: group.labelKey } : {}),
            ...(group.label ? { label: group.label } : {}),
            order: groupIndex + 1,
            items: group.items.map((item, itemIndex) => ({
                id: item.id,
                ...(item.labelKey ? { labelKey: item.labelKey } : {}),
                ...(item.label ? { label: item.label } : {}),
                url: item.url.trim(),
                ...(item.enabled === false ? { enabled: false } : {}),
                order: itemIndex + 1
            }))
        }))
    }
}

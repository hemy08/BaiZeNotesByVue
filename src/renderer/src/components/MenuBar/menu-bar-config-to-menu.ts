/**
 * 1.5.7 菜单可配置化批次 B：菜单配置 → 渲染层菜单树（纯函数，可单测）。
 *
 * ## 职责
 * 把 `MenuBarConfig`（shared 默认值/主进程返回的用户配置）投影成 MenuBar 消费的
 * `BaiZeMenuEntry[]` 子菜单结构；本模块不读 store、不碰 IPC、不做 i18n（labelKey 原样
 * 交给 MenuBar.vue 渲染时 `t(labelKey)`），保证「配置 → 菜单」投影规则可独立回归。
 *
 * ## 投影规则（与批次 A 配置契约一一对应）
 * 1. 分组 → `{ labelKey?/label, submenu: 条目[] }`；条目 → `{ labelKey?/label, menuAction }`；
 * 2. `menuAction` **直接使用配置项 id**——批次 A 已把「完整菜单动作 id」
 *    （`baize:menu:online:...` / `baize:menu:ai:...` / `baize:menu:github:...`）写进配置 id，
 *    主进程 menu-handle 按同一 id 路由；此处**不得再拼前缀**（否则主进程查不到配置项）；
 * 3. 排序按 `order`（缺省按数组原下标，与主进程 normalize 的「order ?? 下标」口径一致）；
 * 4. `enabled === false` 的条目跳过（分组层 `enabled` 为预留字段，同样防御性过滤）；
 * 5. 空分组（条目全部被过滤/本身为空）不渲染；渲染前再由 `pruneEmptySubmenus` 统一兜底；
 * 6. GitHub 为单一隐式分组：`flattenSingleGroup` 时直接平铺该组条目，不渲染分组层；
 * 7. 配置未加载（undefined）时回退 `DEFAULT_MENU_CONFIGS`——MenuBar 首帧不空窗；
 * 8. 顶层菜单的身份（labelKey/label/accessKey/accelerator 等）沿用 menu-config.ts 的静态
 *    结构定义，本模块只替换三个可配置菜单的 `submenu`，其余菜单原样返回（不复制）。
 */
import { DEFAULT_MENU_CONFIGS } from '../../../../shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuGroupConfig,
    MenuItemConfig
} from '../../../../shared/constants/ui/default-menu-configs'
import type { BaiZeMenuEntry } from './menu-config'

/** 三个可配置顶层菜单在 menu-config.ts 静态结构中的定位标识（唯一真源） */
export const DYNAMIC_MENU_TOP_LEVEL_IDS = {
    online: { labelKey: 'menu.online.label' },
    aiNav: { labelKey: 'menu.ai.label' },
    github: { label: 'GitHub' }
} as const

/** 渲染层持有的三份配置快照（未加载/加载失败时字段为 undefined，投影时回退默认值） */
export interface MenuBarConfigSnapshot {
    online?: MenuBarConfig
    aiNav?: MenuBarConfig
    github?: MenuBarConfig
}

/** 取配置项/分组的展示文案：labelKey 优先（可翻译），否则用原文 label（品牌名） */
function resolveDisplayLabel(source: {
    labelKey?: string
    label?: string
}): Pick<BaiZeMenuEntry, 'labelKey' | 'label'> {
    return source.labelKey ? { labelKey: source.labelKey } : { label: source.label ?? '' }
}

/** 按 order 稳定排序（缺省 order 取数组原下标 + 1，与主进程 normalize 口径一致） */
function sortByOrder<T extends { order?: number }>(entries: readonly T[]): T[] {
    return entries
        .map((value, index) => ({ value, index }))
        .sort((left, right) => {
            const leftOrder = left.value.order ?? left.index + 1
            const rightOrder = right.value.order ?? right.index + 1
            if (leftOrder !== rightOrder) {
                return leftOrder - rightOrder
            }
            return left.index - right.index
        })
        .map((entry) => entry.value)
}

/** 分组是否启用（MenuGroupConfig 目前没有 enabled 字段，这里防御未来脏数据） */
function isGroupEnabled(group: MenuGroupConfig): boolean {
    return (group as MenuGroupConfig & { enabled?: boolean }).enabled !== false
}

/** 条目是否启用（enabled 缺省 true，仅显式 false 跳过） */
function isItemEnabled(item: MenuItemConfig): boolean {
    return item.enabled !== false
}

/** 配置项 → 菜单叶子（menuAction 直接取配置项 id，不拼前缀） */
function toMenuLeaf(item: MenuItemConfig): BaiZeMenuEntry {
    return {
        ...resolveDisplayLabel(item),
        menuAction: item.id
    }
}

/**
 * 把单份菜单配置投影为菜单项数组。
 *
 * @param config 菜单配置（调用方保证非空；undefined 由 applyMenuBarConfigs 回退默认值）
 * @param options.flattenSingleGroup 仅渲染一个隐式分组时是否平铺条目（GitHub 菜单）
 */
export function buildMenuBarConfigSubmenu(
    config: MenuBarConfig | null | undefined,
    options: { flattenSingleGroup?: boolean } = {}
): BaiZeMenuEntry[] {
    if (!config || !Array.isArray(config.groups)) {
        return []
    }
    // 分组/条目排序 + 启用过滤，并剔除过滤后为空的分组（空组不渲染）
    const renderableGroups = sortByOrder(config.groups)
        .filter((group) => group && isGroupEnabled(group) && Array.isArray(group.items))
        .map((group) => ({
            group,
            items: sortByOrder(group.items).filter((item) => item && isItemEnabled(item))
        }))
        .filter((entry) => entry.items.length > 0)

    if (renderableGroups.length === 0) {
        return []
    }
    // GitHub：单一隐式分组直接平铺条目（不渲染分组层）
    if (options.flattenSingleGroup && renderableGroups.length === 1) {
        return renderableGroups[0].items.map(toMenuLeaf)
    }
    return renderableGroups.map(({ group, items }) => ({
        ...resolveDisplayLabel(group),
        submenu: items.map(toMenuLeaf)
    }))
}

/**
 * 用配置替换菜单树中「在线 / AI 导航 / GitHub」三个顶层菜单的 submenu。
 *
 * 其余菜单项原样返回（同一对象引用，不做无意义深拷贝）；未加载的配置回退默认值，
 * 因此 MenuBar 首帧（配置尚未返回）与加载失败（回退）两种情况都能渲染完整默认菜单。
 *
 * @param items menu-config.ts 的静态顶层菜单树（调用方可先 structuredClone 得到可写副本）
 * @param snapshot 渲染层配置快照（字段缺省 = 使用默认值）
 */
export function applyMenuBarConfigs(
    items: BaiZeMenuEntry[],
    snapshot: MenuBarConfigSnapshot
): BaiZeMenuEntry[] {
    const configs = {
        online: snapshot.online ?? DEFAULT_MENU_CONFIGS.online,
        aiNav: snapshot.aiNav ?? DEFAULT_MENU_CONFIGS['ai-nav'],
        github: snapshot.github ?? DEFAULT_MENU_CONFIGS.github
    }
    return items.map((item) => {
        if (item.labelKey === DYNAMIC_MENU_TOP_LEVEL_IDS.online.labelKey) {
            return { ...item, submenu: buildMenuBarConfigSubmenu(configs.online) }
        }
        if (item.labelKey === DYNAMIC_MENU_TOP_LEVEL_IDS.aiNav.labelKey) {
            return { ...item, submenu: buildMenuBarConfigSubmenu(configs.aiNav) }
        }
        if (item.label === DYNAMIC_MENU_TOP_LEVEL_IDS.github.label) {
            return {
                ...item,
                submenu: buildMenuBarConfigSubmenu(configs.github, { flattenSingleGroup: true })
            }
        }
        return item
    })
}

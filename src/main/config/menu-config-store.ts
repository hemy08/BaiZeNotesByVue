/**
 * 1.5.7 菜单可配置化批次 A：在线 / AI 导航 / GitHub 菜单配置存储（主进程）
 *
 * ## 存储形态（用户确认方案）
 * - 三个**独立配置文件**（配置目录 = `getUserDataPath()/CONFIG_DIR_NAME`，即
 *   `~/.baizenotes/config`，与 quick-link-config.json 等同目录）：
 *   `online-menu-config.json` / `ai-nav-menu-config.json` / `github-menu-config.json`；
 * - 默认值真源：`src/shared/constants/ui/default-menu-configs.ts`（与现有硬编码菜单数据
 *   逐项一致，由单测守护）。构建脚本把同一份默认值生成到安装包内
 *   `resources/config-defaults/*.json`；本模块优先读取打包默认 JSON，不可用时回退
 *   编译进主进程的 TS 常量；
 * - **首次生成**：GET/RELOAD 时若用户文件缺失，GET 会把默认配置写入配置目录
 *   （失败仅记日志，不阻塞返回默认值 + `source: 'default'`）；已存在则**不覆盖**；
 * - **用户配置优先、不自动合并**默认（升级新增站点不自动追加）。预留可选开关
 *   `mergeDefaults`（缺省 false）：SAVE 时若为 true，把默认配置中缺失的组/条目按原顺序
 *   追加到保存结果（id 冲突以用户配置为准），再原子写盘；
 * - 路径安全：只允许固定 3 个菜单键 → 固定文件名，不接受任何外部路径。
 *
 * ## 校验（主进程权威；批次 C 的可视化对话框只做即时提示，最终以本模块为准）
 * - 结构/类型/必填：顶层必须是对象、version === 1、groups 为数组；分组/条目必须为对象；
 *   labelKey 与 label 至少一个（label ≤80 字符，labelKey ≤200 且为 i18n 键字符集）；
 * - id 唯一：分组 id 全局唯一，条目 id 组内唯一；缺失/含控制字符/超长 → 跳过；
 * - URL：仅 http/https，复用 `normalizeSafeExternalUrl`（拒绝 javascript:/file:/data:/
 *   vbscript:/app:// 等），落盘存规范化后的 href，url ≤2048 字符；
 * - 上限：分组 ≤20、每组条目 ≤100、总条目 ≤500；超上限的结构视为**致命错误**
 *   （保存返回 ok=false，不静默截断用户数据）；
 * - 非法条目/分组**跳过并记录日志**（不整体崩溃）；若输入非空但全部组非法，保存返回
 *   ok=false（避免把用户配置整体清空）；
 * - 脏文件（JSON 解析失败/结构非法）→ 回退默认并在 GET/RELOAD 结果带 `error` 提示；
 *   不覆盖损坏文件（保留现场，用户可 RESET 或手工修复）。
 *
 * ## 写入
 * - `mkdir -p` + 临时文件 + `rename` 原子替换；写入前深拷贝/校验，写入后**重新读取校验**；
 * - 保存成功后返回规范化配置（组/条目按 order 稳定排序并重排为 1-based 连续序号）。
 *
 * ## 可测试性
 * 本模块用 `createMenuConfigStore({ configDir, defaultsDir, defaults })` 工厂创建实例，
 * 单测注入临时目录与内置默认值替身，不读写真实用户目录（与 ai-config-store 同款口径）。
 * 生产单例 `getMenuConfigStore()` 延迟创建，避免测试环境在 import 期触碰 electron/app-paths。
 */
import { promises as fs } from 'fs'
import * as path from 'path'
import { isFiniteNumber, hasControlChars, isPlainObject } from '../../shared/utils/validate'
import {
    DEFAULT_MENU_CONFIGS,
    DEFAULT_MENU_CONFIG_KEYS,
    MENU_CONFIG_FILE_NAMES
} from '../../shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuGroupConfig,
    MenuItemConfig
} from '../../shared/constants/ui/default-menu-configs'
import type {
    MenuConfigGetResult,
    MenuConfigReloadResult,
    MenuConfigResetResult,
    MenuConfigSaveResult
} from '../../shared/types/ipc'
import { getAppResourcesPath, getConfigPath } from '../utils/app/app-paths'
import { logger } from '../utils/logger'
import { normalizeSafeExternalUrl } from '../utils/security/security'

/* ============================================================================
 * 上限 / 校验常量（同时供批次 C 对话框即时校验与测试引用）
 * ========================================================================== */

/** 配置结构版本（仅支持 1；版本不符按脏文件回退默认） */
export const MENU_CONFIG_VERSION = 1

/** 单个菜单最多分组数 */
export const MENU_CONFIG_MAX_GROUPS = 20

/** 单个分组最多条目数 */
export const MENU_CONFIG_MAX_ITEMS_PER_GROUP = 100

/** 单个菜单最多条目数（所有分组之和） */
export const MENU_CONFIG_MAX_TOTAL_ITEMS = 500

/** label 最大字符数 */
export const MENU_CONFIG_MAX_LABEL_CHARS = 80

/** labelKey 最大字符数 */
export const MENU_CONFIG_MAX_LABEL_KEY_CHARS = 200

/** id 最大字符数（分组 id / 条目 id） */
export const MENU_CONFIG_MAX_ID_CHARS = 200

/** url 最大字符数 */
export const MENU_CONFIG_MAX_URL_CHARS = 2048

/** 单条配置的 order 允许的最大值（防异常大数） */
export const MENU_CONFIG_MAX_ORDER = 10000

/** 返回给调用方的问题提示最多条数（日志同口径，避免异常 payload 造成超长消息） */
export const MENU_CONFIG_MAX_WARNINGS = 20

/** 导入文件大小上限（2 MiB；500 条目配置远小于该值，防异常大文件一次性读入内存） */
export const MENU_CONFIG_MAX_IMPORT_BYTES = 2 * 1024 * 1024

/** labelKey 允许的字符集（i18n 键：字母/数字/下划线/点/连字符） */
const LABEL_KEY_PATTERN = /^[A-Za-z0-9_.-]+$/

/** 是否为受支持的菜单键（运行时白名单，防任意文件名/路径注入） */
export function isMenuBarConfigKey(value: unknown): value is MenuBarConfigKey {
    return (
        typeof value === 'string' && (DEFAULT_MENU_CONFIG_KEYS as readonly string[]).includes(value)
    )
}

/** 空配置占位（菜单键非法等安全失败时返回，避免调用方拿到 undefined） */
export function createEmptyMenuBarConfig(): MenuBarConfig {
    return { version: MENU_CONFIG_VERSION, mergeDefaults: false, groups: [] }
}

/** 深拷贝纯 JSON 配置（默认值常量禁止被消费方原地修改） */
function cloneConfig<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

/** 归一化字符串字段：非字符串返回空串并去除首尾空白 */
function normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : ''
}

/** 校验并归一化 order：非整数/越界返回 null（由调用方回退数组顺序） */
function normalizeOrder(value: unknown): number | null {
    if (!isFiniteNumber(value) || !Number.isInteger(value) || value < 0) {
        return null
    }
    return value > MENU_CONFIG_MAX_ORDER ? MENU_CONFIG_MAX_ORDER : value
}

/** 统计配置内条目总数 */
function countConfigItems(config: MenuBarConfig): number {
    return config.groups.reduce((sum, group) => sum + group.items.length, 0)
}

/** 统计分组/条目数（日志摘要用，不记录 URL 列表） */
function describeConfigCounts(config: MenuBarConfig): string {
    return `${config.groups.length} 组 / ${countConfigItems(config)} 条目`
}

/* ============================================================================
 * 配置校验 / 归一化（纯函数，导出便于单测与批次 C 复用）
 * ========================================================================== */

/** 归一化上下文：问题提示（截断）+ 跳过计数 */
export interface MenuConfigNormalizeContext {
    warnings: string[]
    warningCount: number
    skipped: number
}

/** 归一化结果 */
export interface MenuConfigNormalizeResult {
    /** 顶层结构是否合法（false 时 config 为空配置占位、error 为致命原因） */
    ok: boolean
    config: MenuBarConfig
    /** 致命错误（ok=false 时） */
    error?: string
    /** 被跳过/降级内容的问题提示（最多 MENU_CONFIG_MAX_WARNINGS 条） */
    warnings: string[]
    /** 被跳过的分组/条目总数 */
    skipped: number
}

/** 记录一条问题提示；skipped 表示该问题对应的组/条目被整体跳过 */
function addWarning(ctx: MenuConfigNormalizeContext, message: string, skipped = true): void {
    ctx.warningCount += 1
    if (skipped) {
        ctx.skipped += 1
    }
    if (ctx.warnings.length < MENU_CONFIG_MAX_WARNINGS) {
        ctx.warnings.push(message)
    }
}

/** 收尾问题提示（超出上限时追加省略说明） */
function finalizeWarnings(ctx: MenuConfigNormalizeContext): string[] {
    if (ctx.warningCount > ctx.warnings.length) {
        return [
            ...ctx.warnings,
            `其余 ${ctx.warningCount - ctx.warnings.length} 处问题已省略（共 ${ctx.warningCount} 处）`
        ]
    }
    return [...ctx.warnings]
}

/**
 * 归一化 labelKey/label 字段：
 * - 非法非空值降级为忽略该字段（记 warning，但不跳过条目本身）；
 * - 两者均缺失 → 返回 null（调用方跳过该条目/分组）。
 */
function normalizeLabels(
    raw: Record<string, unknown>,
    position: string,
    ctx: MenuConfigNormalizeContext
): Pick<MenuItemConfig, 'labelKey' | 'label'> | null {
    let labelKey = normalizeText(raw.labelKey)
    if (
        labelKey !== '' &&
        (labelKey.length > MENU_CONFIG_MAX_LABEL_KEY_CHARS ||
            hasControlChars(labelKey) ||
            !LABEL_KEY_PATTERN.test(labelKey))
    ) {
        addWarning(ctx, `${position}：labelKey 非法，已忽略该字段`, false)
        labelKey = ''
    }
    let label = normalizeText(raw.label)
    if (label !== '' && (label.length > MENU_CONFIG_MAX_LABEL_CHARS || hasControlChars(label))) {
        addWarning(
            ctx,
            `${position}：label 超过 ${MENU_CONFIG_MAX_LABEL_CHARS} 字符或含控制字符，已忽略该字段`,
            false
        )
        label = ''
    }
    if (labelKey === '' && label === '') {
        addWarning(ctx, `${position}：labelKey 与 label 至少需要一个`, true)
        return null
    }
    return {
        ...(labelKey === '' ? {} : { labelKey }),
        ...(label === '' ? {} : { label })
    }
}

/**
 * 归一化单个条目：非法返回 null（记 warning），合法返回规范化条目。
 *
 * @param raw 渲染层/磁盘来的条目（不信任）
 * @param groupId 所属分组 id（仅用于问题提示定位）
 * @param index 条目在原始数组中的下标（用于提示与缺省 order）
 */
export function normalizeMenuItemConfig(
    raw: unknown,
    groupId: string,
    index: number,
    ctx: MenuConfigNormalizeContext = createMenuConfigNormalizeContext()
): MenuItemConfig | null {
    const position = `分组「${groupId}」第 ${index + 1} 项`
    if (!isPlainObject(raw)) {
        addWarning(ctx, `${position}：条目必须是对象，已跳过`)
        return null
    }
    const id = normalizeText(raw.id)
    if (id === '' || id.length > MENU_CONFIG_MAX_ID_CHARS || hasControlChars(id)) {
        addWarning(ctx, `${position}：条目 id 缺失或非法，已跳过`)
        return null
    }
    const labels = normalizeLabels(raw, position, ctx)
    if (labels === null) {
        return null
    }
    const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : ''
    if (rawUrl === '') {
        addWarning(ctx, `${position}：缺少 url，已跳过`)
        return null
    }
    if (rawUrl.length > MENU_CONFIG_MAX_URL_CHARS) {
        addWarning(ctx, `${position}：url 超过 ${MENU_CONFIG_MAX_URL_CHARS} 字符，已跳过`)
        return null
    }
    const safeUrl = normalizeSafeExternalUrl(rawUrl)
    if (safeUrl === null) {
        // 安全边界：只允许 http/https，拒绝 javascript:/file:/data:/vbscript:/app:// 等
        addWarning(ctx, `${position}：url 仅允许 http/https，已跳过`)
        return null
    }
    const order = normalizeOrder(raw.order)
    return {
        id,
        ...labels,
        url: safeUrl,
        // 缺省 true：只有显式 false 才写 enabled，保持磁盘配置精简
        ...(raw.enabled === false ? { enabled: false } : {}),
        order: order === null ? index + 1 : order
    }
}

/**
 * 归一化单个分组：结构非法返回 null（记 warning）。
 *
 * @param raw 渲染层/磁盘来的分组（不信任）
 * @param index 分组在原始数组中的下标
 * @param seenGroupIds 已出现的分组 id（全局唯一校验）
 */
export function normalizeMenuGroupConfig(
    raw: unknown,
    index: number,
    seenGroupIds: Set<string>,
    ctx: MenuConfigNormalizeContext = createMenuConfigNormalizeContext()
): MenuGroupConfig | null {
    const position = `第 ${index + 1} 组`
    if (!isPlainObject(raw)) {
        addWarning(ctx, `${position}：分组必须是对象，已跳过`)
        return null
    }
    const id = normalizeText(raw.id)
    if (id === '' || id.length > MENU_CONFIG_MAX_ID_CHARS || hasControlChars(id)) {
        addWarning(ctx, `${position}：分组 id 缺失或非法，已跳过`)
        return null
    }
    if (seenGroupIds.has(id)) {
        addWarning(ctx, `${position}：分组 id「${id}」重复，已跳过`)
        return null
    }
    const labels = normalizeLabels(raw, `分组「${id}」`, ctx)
    if (labels === null) {
        // normalizeLabels 已记录「labelKey 与 label 至少需要一个」的问题提示
        return null
    }
    if (!Array.isArray(raw.items)) {
        addWarning(ctx, `${position}：items 必须是数组，已跳过`)
        return null
    }
    seenGroupIds.add(id)
    const seenItemIds = new Set<string>()
    const items: MenuItemConfig[] = []
    raw.items.forEach((rawItem, itemIndex) => {
        const item = normalizeMenuItemConfig(rawItem, id, itemIndex, ctx)
        if (item === null) {
            return
        }
        if (seenItemIds.has(item.id)) {
            addWarning(
                ctx,
                `分组「${id}」第 ${itemIndex + 1} 项：条目 id「${item.id}」重复，已跳过`
            )
            return
        }
        seenItemIds.add(item.id)
        items.push(item)
    })
    if (raw.items.length > 0 && items.length === 0) {
        addWarning(ctx, `分组「${id}」：全部条目均非法，已跳过该分组`)
        return null
    }
    const order = normalizeOrder(raw.order)
    return {
        id,
        ...labels,
        ...(order === null ? {} : { order }),
        items
    }
}

/** 创建空的归一化上下文 */
function createMenuConfigNormalizeContext(): MenuConfigNormalizeContext {
    return { warnings: [], warningCount: 0, skipped: 0 }
}

/** 按 order（缺省原下标）稳定排序并重排为 1-based 连续序号 */
function sortAndRenumber<T extends { order?: number }>(
    entries: Array<{ value: T; index: number }>
): T[] {
    return entries
        .slice()
        .sort((left, right) => {
            const leftOrder = left.value.order ?? left.index
            const rightOrder = right.value.order ?? right.index
            if (leftOrder !== rightOrder) {
                return leftOrder - rightOrder
            }
            return left.index - right.index
        })
        .map((entry, sortedIndex) => ({ ...entry.value, order: sortedIndex + 1 }))
}

/**
 * 校验并归一化完整菜单配置（主进程权威校验入口）。
 *
 * 行为：顶层结构非法（非对象 / version≠1 / groups 非数组 / 超上限）返回 ok=false；
 * 单个分组/条目非法跳过并记 warning（不整体崩溃）；若输入非空但全部组非法，
 * 返回 ok=false 避免把用户配置整体清空。
 */
export function normalizeMenuBarConfig(raw: unknown): MenuConfigNormalizeResult {
    const ctx = createMenuConfigNormalizeContext()
    const empty = createEmptyMenuBarConfig()
    const fail = (error: string): MenuConfigNormalizeResult => ({
        ok: false,
        config: empty,
        error,
        warnings: finalizeWarnings(ctx),
        skipped: ctx.skipped
    })

    if (!isPlainObject(raw)) {
        return fail('菜单配置必须是 JSON 对象')
    }
    if (raw.version !== MENU_CONFIG_VERSION) {
        return fail(`不支持的菜单配置版本（仅支持 ${MENU_CONFIG_VERSION}）`)
    }
    if (!Array.isArray(raw.groups)) {
        return fail('菜单配置的 groups 必须是数组')
    }
    const rawGroups = raw.groups
    if (rawGroups.length > MENU_CONFIG_MAX_GROUPS) {
        return fail(`分组数量超过上限 ${MENU_CONFIG_MAX_GROUPS}`)
    }
    let rawTotalItems = 0
    for (const [index, rawGroup] of rawGroups.entries()) {
        if (!isPlainObject(rawGroup) || !Array.isArray(rawGroup.items)) {
            continue
        }
        if (rawGroup.items.length > MENU_CONFIG_MAX_ITEMS_PER_GROUP) {
            return fail(`第 ${index + 1} 组条目数超过上限 ${MENU_CONFIG_MAX_ITEMS_PER_GROUP}`)
        }
        rawTotalItems += rawGroup.items.length
    }
    if (rawTotalItems > MENU_CONFIG_MAX_TOTAL_ITEMS) {
        return fail(`条目总数超过上限 ${MENU_CONFIG_MAX_TOTAL_ITEMS}`)
    }

    const seenGroupIds = new Set<string>()
    const groups: Array<{ value: MenuGroupConfig; index: number }> = []
    for (const [index, rawGroup] of rawGroups.entries()) {
        const group = normalizeMenuGroupConfig(rawGroup, index, seenGroupIds, ctx)
        if (group !== null) {
            groups.push({
                value: {
                    ...group,
                    items: sortAndRenumber(
                        group.items.map((item, itemIndex) => ({ value: item, index: itemIndex }))
                    )
                },
                index
            })
        }
    }
    if (rawGroups.length > 0 && groups.length === 0) {
        // 保留逐项问题提示（warnings），便于调用方/批次 C 解释「为什么拒绝」
        return fail('菜单配置的所有分组均非法（已拒绝保存，避免清空既有配置）')
    }

    const sortedGroups = sortAndRenumber(groups)
    // 分组数/条目总数上限已在前置检查（原始输入）与逐组归一化（只减不增）中保证，
    // 此处的输出必然满足上限，无需重复校验（重复分支不可达）。
    const config: MenuBarConfig = {
        version: MENU_CONFIG_VERSION,
        mergeDefaults: raw.mergeDefaults === true,
        groups: sortedGroups
    }
    return {
        ok: true,
        config,
        warnings: finalizeWarnings(ctx),
        skipped: ctx.skipped
    }
}

/**
 * 把默认配置中缺失的分组/条目按原顺序追加到用户配置（`mergeDefaults: true` 语义）。
 *
 * 规则：
 * - 用户已存在的分组：只在该分组末尾追加缺失条目（同 id 条目不追加，用户配置优先）；
 * - 用户不存在的分组：整组追加到末尾（保持默认配置中的相对顺序）；
 * - 追加受上限保护（分组 ≤20 / 每组 ≤100 / 总条目 ≤500），超限跳过并记 warning；
 * - 返回新的配置对象（不修改入参），结果已按顺序重排为连续 order。
 */
export function mergeMissingDefaults(
    userConfig: MenuBarConfig,
    defaults: MenuBarConfig
): { config: MenuBarConfig; warnings: string[] } {
    const warnings: string[] = []
    const warn = (message: string): void => {
        if (warnings.length < MENU_CONFIG_MAX_WARNINGS) {
            warnings.push(message)
        }
    }
    const groups: MenuGroupConfig[] = userConfig.groups.map((group) => ({
        ...group,
        items: group.items.map((item) => ({ ...item }))
    }))
    const groupById = new Map(groups.map((group) => [group.id, group]))
    let totalItems = countConfigItems({ ...userConfig, groups })
    let appendedGroupOrder = groups.length

    for (const defaultGroup of defaults.groups) {
        const existing = groupById.get(defaultGroup.id)
        if (!existing) {
            if (groups.length >= MENU_CONFIG_MAX_GROUPS) {
                warn(
                    `合并默认站点：分组数已达上限 ${MENU_CONFIG_MAX_GROUPS}，跳过默认分组「${defaultGroup.id}」`
                )
                continue
            }
            if (totalItems + defaultGroup.items.length > MENU_CONFIG_MAX_TOTAL_ITEMS) {
                warn(
                    `合并默认站点：条目总数将超过上限 ${MENU_CONFIG_MAX_TOTAL_ITEMS}，跳过默认分组「${defaultGroup.id}」`
                )
                continue
            }
            appendedGroupOrder += 1
            const appended: MenuGroupConfig = {
                ...defaultGroup,
                order: appendedGroupOrder,
                items: defaultGroup.items.map((item, itemIndex) => ({
                    ...item,
                    order: itemIndex + 1
                }))
            }
            groups.push(appended)
            groupById.set(appended.id, appended)
            totalItems += appended.items.length
            continue
        }
        const existingIds = new Set(existing.items.map((item) => item.id))
        for (const defaultItem of defaultGroup.items) {
            if (existingIds.has(defaultItem.id)) {
                continue
            }
            if (existing.items.length >= MENU_CONFIG_MAX_ITEMS_PER_GROUP) {
                warn(
                    `合并默认站点：分组「${existing.id}」条目数已达上限 ${MENU_CONFIG_MAX_ITEMS_PER_GROUP}，停止追加`
                )
                break
            }
            if (totalItems >= MENU_CONFIG_MAX_TOTAL_ITEMS) {
                warn(`合并默认站点：条目总数已达上限 ${MENU_CONFIG_MAX_TOTAL_ITEMS}，停止追加`)
                break
            }
            existing.items.push({ ...defaultItem, order: existing.items.length + 1 })
            existingIds.add(defaultItem.id)
            totalItems += 1
        }
    }

    const normalized = normalizeMenuBarConfig({
        version: MENU_CONFIG_VERSION,
        mergeDefaults: true,
        groups
    })
    // 合并结果理论上必然合法（追加内容均来自已校验的默认值/用户配置，且受上限保护）；
    // 此处保留兜底：极端情况下校验失败则返回用户原配置（不写盘由调用方处理）
    return { config: normalized.ok ? normalized.config : userConfig, warnings }
}

/* ============================================================================
 * 存储实例（工厂 + 生产单例）
 * ========================================================================== */

/** 存储依赖（生产用默认值；单测注入临时目录与默认值替身） */
export interface MenuConfigStoreDeps {
    /** 用户配置目录绝对路径（生产：`getConfigPath()`，即 `~/.baizenotes/config`） */
    configDir: string
    /** 打包默认值目录（生产：`<resourcesPath>/config-defaults`；缺失时回退内置常量） */
    defaultsDir?: string
    /** 内置默认值（缺省使用 shared 常量；单测可注入替身验证回退逻辑） */
    defaults?: Readonly<Record<MenuBarConfigKey, MenuBarConfig>>
}

/** 磁盘读取结果（内部） */
type ReadUserConfigResult =
    | { status: 'missing' }
    | { status: 'ok'; config: MenuBarConfig; warnings: string[]; skipped: number }
    | { status: 'invalid'; error: string; warnings: string[] }

/** 写入结果（内部） */
type WriteConfigResult = { ok: true } | { ok: false; error: string }

/** 菜单配置存储实例接口（主进程内部 API；IPC 层在此基础上包装存在性/对话框逻辑） */
export interface MenuConfigStore {
    /** 读取配置（缺失 → 默认 + 首次落盘；损坏 → 默认 + error） */
    getMenuBarConfig: (key: MenuBarConfigKey) => Promise<MenuConfigGetResult>
    /** 保存配置（校验 → mergeDefaults → 原子写 → 保存后重新校验） */
    saveMenuBarConfig: (key: MenuBarConfigKey, config: unknown) => Promise<MenuConfigSaveResult>
    /** 重置为默认配置（写回默认值） */
    resetMenuBarConfig: (key: MenuBarConfigKey) => Promise<MenuConfigResetResult>
    /** 从磁盘重读配置（不落盘；缺失/损坏回退默认 + error） */
    reloadMenuBarConfig: (key: MenuBarConfigKey) => Promise<MenuConfigReloadResult>
    /** 读取默认配置（优先打包 JSON，回退内置常量；返回深拷贝） */
    getDefaultMenuBarConfig: (key: MenuBarConfigKey) => Promise<MenuBarConfig>
    /** 固定配置文件路径（仅诊断/测试；仅接受合法菜单键） */
    getConfigFilePath: (key: MenuBarConfigKey) => string
}

/** 时间戳 + 随机串生成唯一临时文件名（同目录 rename 原子替换） */
function createTempFilePath(filePath: string): string {
    const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    return `${filePath}.tmp-${suffix}`
}

/**
 * 创建菜单配置存储实例。
 *
 * @param deps 存储依赖（配置目录/默认值目录/内置默认值）
 */
export function createMenuConfigStore(deps: MenuConfigStoreDeps): MenuConfigStore {
    const defaults = deps.defaults ?? DEFAULT_MENU_CONFIGS

    /** 固定配置文件路径：仅允许白名单键 → 固定文件名（不接受外部路径） */
    function getConfigFilePath(key: MenuBarConfigKey): string {
        if (!isMenuBarConfigKey(key)) {
            throw new Error('无效的菜单配置键')
        }
        return path.join(deps.configDir, MENU_CONFIG_FILE_NAMES[key])
    }

    /** 读取并校验用户配置文件（不存在/损坏/结构非法均不抛异常） */
    async function readUserConfig(key: MenuBarConfigKey): Promise<ReadUserConfigResult> {
        const filePath = getConfigFilePath(key)
        let text: string
        try {
            text = await fs.readFile(filePath, 'utf-8')
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                return { status: 'missing' }
            }
            logger.warn(
                `[MenuConfig] 读取用户菜单配置失败（key=${key}）：${
                    error instanceof Error ? error.message : String(error)
                }`
            )
            return { status: 'invalid', error: '读取菜单配置文件失败', warnings: [] }
        }
        let parsed: unknown
        try {
            parsed = JSON.parse(text) as unknown
        } catch {
            return { status: 'invalid', error: '菜单配置文件不是合法 JSON', warnings: [] }
        }
        const normalized = normalizeMenuBarConfig(parsed)
        if (!normalized.ok) {
            return {
                status: 'invalid',
                error: normalized.error ?? '菜单配置结构非法',
                warnings: normalized.warnings
            }
        }
        return {
            status: 'ok',
            config: normalized.config,
            warnings: normalized.warnings,
            skipped: normalized.skipped
        }
    }

    /** 原子写入配置：目录自动创建 + 临时文件 + rename；失败清理临时文件并返回错误 */
    async function writeUserConfig(
        key: MenuBarConfigKey,
        config: MenuBarConfig
    ): Promise<WriteConfigResult> {
        const filePath = getConfigFilePath(key)
        const tempPath = createTempFilePath(filePath)
        try {
            await fs.mkdir(path.dirname(filePath), { recursive: true })
            await fs.writeFile(tempPath, `${JSON.stringify(config, null, 2)}\n`, {
                encoding: 'utf-8',
                mode: 0o600
            })
            await fs.rename(tempPath, filePath)
            return { ok: true }
        } catch (error) {
            try {
                await fs.unlink(tempPath)
            } catch {
                // 临时文件不存在/无法清理：忽略（不覆盖原始错误）
            }
            logger.error(
                `[MenuConfig] 写入菜单配置失败（key=${key}）：${
                    error instanceof Error ? error.message : String(error)
                }`
            )
            return { ok: false, error: '写入菜单配置文件失败（请检查配置目录权限）' }
        }
    }

    /** 读取默认配置：优先打包 JSON（校验通过才用），回退内置常量（深拷贝） */
    async function getDefaultMenuBarConfig(key: MenuBarConfigKey): Promise<MenuBarConfig> {
        const fallback = normalizeMenuBarConfig(cloneConfig(defaults[key]))
        const fallbackConfig = fallback.ok ? fallback.config : cloneConfig(defaults[key])
        if (!deps.defaultsDir) {
            return fallbackConfig
        }
        const packagedFile = path.join(deps.defaultsDir, MENU_CONFIG_FILE_NAMES[key])
        try {
            const text = await fs.readFile(packagedFile, 'utf-8')
            const normalized = normalizeMenuBarConfig(JSON.parse(text) as unknown)
            if (normalized.ok) {
                return normalized.config
            }
            logger.warn(
                `[MenuConfig] 打包默认配置无效（key=${key}），回退内置默认值：${
                    normalized.error ?? '结构非法'
                }`
            )
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                logger.warn(
                    `[MenuConfig] 读取打包默认配置失败（key=${key}），回退内置默认值：${
                        error instanceof Error ? error.message : String(error)
                    }`
                )
            }
        }
        return fallbackConfig
    }

    /** 读取配置；缺失时（GET）尝试把默认配置写入配置目录（失败仅日志，不阻塞） */
    async function getMenuBarConfig(key: MenuBarConfigKey): Promise<MenuConfigGetResult> {
        if (!isMenuBarConfigKey(key)) {
            return {
                ok: false,
                config: createEmptyMenuBarConfig(),
                source: 'default',
                error: '无效的菜单配置键'
            }
        }
        const read = await readUserConfig(key)
        if (read.status === 'ok') {
            if (read.skipped > 0 || read.warnings.length > 0) {
                // 用户配置存在非法条目时记录日志（只记组/条目级问题摘要，不含完整 URL 列表）
                logger.warn(
                    `[MenuConfig] 读取用户菜单配置时跳过 ${read.skipped} 处非法内容（key=${key}）：` +
                        read.warnings.slice(0, 3).join('；')
                )
            }
            return {
                ok: true,
                config: read.config,
                source: 'user',
                ...(read.warnings.length > 0 ? { warnings: read.warnings } : {})
            }
        }
        const defaultConfig = await getDefaultMenuBarConfig(key)
        if (read.status === 'missing') {
            // 首次启动：把默认配置复制到用户配置目录；失败不阻塞（返回默认值即可）
            const written = await writeUserConfig(key, defaultConfig)
            if (written.ok) {
                logger.info(
                    `[MenuConfig] 已生成默认菜单配置（key=${key}，${describeConfigCounts(defaultConfig)}）`
                )
            } else {
                logger.warn(
                    `[MenuConfig] 首次生成默认菜单配置失败（key=${key}，不影响使用）：${written.error}`
                )
            }
            return { ok: true, config: defaultConfig, source: 'default' }
        }
        logger.warn(`[MenuConfig] 用户菜单配置无效（key=${key}）：${read.error}，已回退默认配置`)
        return {
            ok: true,
            config: defaultConfig,
            source: 'default',
            error: `${read.error}（已回退默认配置）`,
            ...(read.warnings.length > 0 ? { warnings: read.warnings } : {})
        }
    }

    /** 保存配置：校验 → mergeDefaults → 原子写 → 保存后重新校验（读取回执） */
    async function saveMenuBarConfig(
        key: MenuBarConfigKey,
        config: unknown
    ): Promise<MenuConfigSaveResult> {
        if (!isMenuBarConfigKey(key)) {
            return { ok: false, error: '无效的菜单配置键' }
        }
        const normalized = normalizeMenuBarConfig(config)
        if (!normalized.ok) {
            logger.warn(
                `[MenuConfig] 拒绝保存非法菜单配置（key=${key}）：${normalized.error ?? '校验失败'}`
            )
            return {
                ok: false,
                error: normalized.error ?? '菜单配置校验失败',
                ...(normalized.warnings.length > 0 ? { warnings: normalized.warnings } : {})
            }
        }
        const warnings = [...normalized.warnings]
        if (normalized.skipped > 0) {
            // 非法条目/分组跳过并记录日志（只记组/条目级问题摘要，不含完整 URL 列表）
            logger.warn(
                `[MenuConfig] 保存菜单配置时跳过 ${normalized.skipped} 处非法内容（key=${key}）：` +
                    normalized.warnings.slice(0, 3).join('；')
            )
        }
        let finalConfig = normalized.config
        if (finalConfig.mergeDefaults === true) {
            const defaultConfig = await getDefaultMenuBarConfig(key)
            const merged = mergeMissingDefaults(finalConfig, defaultConfig)
            warnings.push(...merged.warnings)
            finalConfig = merged.config
            if (warnings.length > MENU_CONFIG_MAX_WARNINGS) {
                warnings.length = MENU_CONFIG_MAX_WARNINGS
            }
        }
        const written = await writeUserConfig(key, finalConfig)
        if (!written.ok) {
            return {
                ok: false,
                error: written.error,
                ...(warnings.length > 0 ? { warnings } : {})
            }
        }
        // 保存后重新校验：从磁盘重读，确保原子写落盘内容完整且可被校验器接受
        const verified = await readUserConfig(key)
        if (verified.status !== 'ok') {
            logger.error(
                `[MenuConfig] 菜单配置写入后校验失败（key=${key}）：${
                    verified.status === 'invalid' ? verified.error : '文件缺失'
                }`
            )
            return {
                ok: false,
                error: '菜单配置写入后校验失败，请重试',
                ...(warnings.length > 0 ? { warnings } : {})
            }
        }
        logger.info(
            `[MenuConfig] 已保存菜单配置（key=${key}，${describeConfigCounts(verified.config)}，mergeDefaults=${finalConfig.mergeDefaults === true}）`
        )
        return {
            ok: true,
            config: verified.config,
            ...(warnings.length > 0 ? { warnings } : {})
        }
    }

    /** 重置为默认配置：写回默认值并校验 */
    async function resetMenuBarConfig(key: MenuBarConfigKey): Promise<MenuConfigResetResult> {
        if (!isMenuBarConfigKey(key)) {
            return { ok: false, error: '无效的菜单配置键' }
        }
        const defaultConfig = await getDefaultMenuBarConfig(key)
        const written = await writeUserConfig(key, defaultConfig)
        if (!written.ok) {
            return { ok: false, error: written.error }
        }
        const verified = await readUserConfig(key)
        if (verified.status !== 'ok') {
            logger.error(`[MenuConfig] 重置后校验失败（key=${key}）`)
            return { ok: false, error: '重置菜单配置后校验失败，请重试' }
        }
        logger.info(`[MenuConfig] 已重置菜单配置为默认值（key=${key}）`)
        return { ok: true, config: verified.config }
    }

    /** 从磁盘重读配置（不落盘；缺失/损坏回退默认 + error） */
    async function reloadMenuBarConfig(key: MenuBarConfigKey): Promise<MenuConfigReloadResult> {
        if (!isMenuBarConfigKey(key)) {
            return {
                ok: false,
                config: createEmptyMenuBarConfig(),
                source: 'default',
                error: '无效的菜单配置键'
            }
        }
        const read = await readUserConfig(key)
        if (read.status === 'ok') {
            if (read.skipped > 0 || read.warnings.length > 0) {
                // 用户配置存在非法条目时记录日志（只记组/条目级问题摘要，不含完整 URL 列表）
                logger.warn(
                    `[MenuConfig] 读取用户菜单配置时跳过 ${read.skipped} 处非法内容（key=${key}）：` +
                        read.warnings.slice(0, 3).join('；')
                )
            }
            return {
                ok: true,
                config: read.config,
                source: 'user',
                ...(read.warnings.length > 0 ? { warnings: read.warnings } : {})
            }
        }
        const defaultConfig = await getDefaultMenuBarConfig(key)
        if (read.status === 'missing') {
            return {
                ok: true,
                config: defaultConfig,
                source: 'default',
                error: '用户配置文件不存在（已回退默认配置）'
            }
        }
        logger.warn(`[MenuConfig] 重读菜单配置失败（key=${key}）：${read.error}，已回退默认配置`)
        return {
            ok: true,
            config: defaultConfig,
            source: 'default',
            error: `${read.error}（已回退默认配置）`,
            ...(read.warnings.length > 0 ? { warnings: read.warnings } : {})
        }
    }

    return {
        getMenuBarConfig,
        saveMenuBarConfig,
        resetMenuBarConfig,
        reloadMenuBarConfig,
        getDefaultMenuBarConfig,
        getConfigFilePath
    }
}

/** 生产单例（延迟创建：避免 import 期触碰 electron/app-paths，便于单测隔离） */
let singletonStore: MenuConfigStore | null = null

/**
 * 获取主进程菜单配置存储单例。
 *
 * 配置目录：`getConfigPath()`（= `~/.baizenotes/config`）；
 * 打包默认值目录：`<resourcesPath>/config-defaults`（开发环境为 `<appPath>/resources/config-defaults`，
 * 不存在时回退内置常量）。
 */
export function getMenuConfigStore(): MenuConfigStore {
    if (singletonStore === null) {
        singletonStore = createMenuConfigStore({
            configDir: getConfigPath(),
            defaultsDir: path.join(getAppResourcesPath(), 'config-defaults')
        })
    }
    return singletonStore
}

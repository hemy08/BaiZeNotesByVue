/**
 * 1.5.7 菜单可配置化批次 A：菜单配置存储单测（src/main/config/menu-config-store.ts）
 *
 * 覆盖：
 * 1. 默认值：打包 JSON 优先 / 缺失回退内置常量 / 损坏回退 / 深拷贝隔离；
 * 2. GET：文件缺失 → 默认 + 首次落盘（失败仅日志）、已存在不覆盖、部分非法 → warnings、
 *    损坏 JSON/结构非法/超上限/全部分组非法 → 回退默认 + error（不覆盖损坏文件）；
 * 3. 校验：必填/label/labelKey/url 协议（javascript:/file:/data: 等拒绝）/上限/重复 id/
 *    跳过并记录 warnings、order 归一化、enabled=false 保留、warning 数量截断；
 * 4. SAVE：原子写 + 保存后重新校验、失败不落盘、mergeDefaults 追加（id 冲突用户优先、
 *    上限保护）、写入失败/回写校验失败的结构化错误；
 * 5. RESET：写回默认值；RELOAD：从磁盘重读（缺失/损坏回退默认 + error，不落盘）；
 * 6. 路径安全：只允许固定 3 个菜单键 → 固定文件名（不接受外部路径）；
 * 7. 日志：只记组/条目数与摘要，不记录完整 URL 列表。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fsp } from 'fs'
import * as os from 'os'
import * as path from 'path'

/** app-paths 替身（生产单例路径可控；工厂实例显式传路径） */
const pathMocks = vi.hoisted(() => ({ configDir: '', resourcesDir: '' }))

vi.mock('electron', () => ({
    app: { getPath: () => pathMocks.configDir, isPackaged: false, getAppPath: () => process.cwd() },
    shell: { openExternal: vi.fn(), openPath: vi.fn() },
    BrowserWindow: class {}
}))

vi.mock('../../../src/main/utils/app/app-paths', () => ({
    getConfigPath: () => pathMocks.configDir,
    getAppResourcesPath: () => pathMocks.resourcesDir
}))

const loggerMocks = vi.hoisted(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn()
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: loggerMocks }))

import {
    createEmptyMenuBarConfig,
    createMenuConfigStore,
    getMenuConfigStore,
    isMenuBarConfigKey,
    MENU_CONFIG_MAX_GROUPS,
    MENU_CONFIG_MAX_ITEMS_PER_GROUP,
    MENU_CONFIG_MAX_LABEL_CHARS,
    MENU_CONFIG_MAX_WARNINGS,
    MENU_CONFIG_VERSION,
    mergeMissingDefaults,
    normalizeMenuBarConfig,
    normalizeMenuGroupConfig,
    normalizeMenuItemConfig
} from '../../../src/main/config/menu-config-store'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuGroupConfig,
    MenuItemConfig
} from '../../../src/shared/constants/ui/default-menu-configs'
import { MENU_CONFIG_FILE_NAMES } from '../../../src/shared/constants/ui/default-menu-configs'

/** 构造条目（默认合法；order 由所属分组按数组顺序重排） */
function item(id: string, overrides: Partial<MenuItemConfig> = {}): MenuItemConfig {
    return { id, labelKey: `menu.test.${id}`, url: 'https://example.com/', order: 1, ...overrides }
}

/** 构造分组（默认合法；order 由 config 按数组顺序重排） */
function group(id: string, items: MenuItemConfig[] = [item(`${id}-a`)]): MenuGroupConfig {
    return {
        id,
        labelKey: `menu.group.${id}`,
        order: 1,
        items: items.map((entry, index) => ({ ...entry, order: index + 1 }))
    }
}

/** 构造配置（默认已规范化：order 连续 1-based，便于与 store 返回值深度比较） */
function config(groups: MenuGroupConfig[] = [group('g1')], mergeDefaults = false): MenuBarConfig {
    return {
        version: MENU_CONFIG_VERSION,
        mergeDefaults,
        groups: groups.map((entry, index) => ({ ...entry, order: index + 1 }))
    }
}

/** 构造注入默认值（三个菜单键；内容可辨识，便于断言是否回退内置常量） */
function makeDefaults(): Record<MenuBarConfigKey, MenuBarConfig> {
    return {
        online: config([group('builtin-online')]),
        'ai-nav': config([group('builtin-ai')]),
        github: config([group('builtin-github')])
    }
}

let tempDir = ''
let configDir = ''
let defaultsDir = ''
let defaults: Record<MenuBarConfigKey, MenuBarConfig>

beforeEach(async () => {
    vi.clearAllMocks()
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'baize-menu-config-'))
    configDir = path.join(tempDir, 'config')
    defaultsDir = path.join(tempDir, 'config-defaults')
    await fsp.mkdir(configDir, { recursive: true })
    await fsp.mkdir(defaultsDir, { recursive: true })
    defaults = makeDefaults()
    pathMocks.configDir = path.join(tempDir, 'singleton-config')
    pathMocks.resourcesDir = path.join(tempDir, 'resources')
})

afterEach(async () => {
    await fsp.rm(tempDir, { recursive: true, force: true })
    vi.restoreAllMocks()
})

/** 创建 store（默认注入小型默认值；可覆盖） */
function makeStore(
    overrides: { defaultsDir?: string | undefined; defaults?: typeof defaults } = {}
) {
    return createMenuConfigStore({
        configDir,
        defaultsDir: 'defaultsDir' in overrides ? overrides.defaultsDir : defaultsDir,
        defaults: overrides.defaults ?? defaults
    })
}

/** 写用户配置文件（父目录已存在） */
async function writeUserFile(
    key: MenuBarConfigKey,
    raw: unknown,
    dir = configDir
): Promise<string> {
    const file = path.join(dir, MENU_CONFIG_FILE_NAMES[key])
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, typeof raw === 'string' ? raw : JSON.stringify(raw), 'utf-8')
    return file
}

/** 写打包默认 JSON */
async function writePackagedDefault(key: MenuBarConfigKey, value: unknown): Promise<void> {
    await fsp.writeFile(
        path.join(defaultsDir, MENU_CONFIG_FILE_NAMES[key]),
        JSON.stringify(value),
        'utf-8'
    )
}

/** 读用户配置文件 JSON（不存在返回 null） */
async function readUserFile(key: MenuBarConfigKey): Promise<MenuBarConfig | null> {
    try {
        const text = await fsp.readFile(path.join(configDir, MENU_CONFIG_FILE_NAMES[key]), 'utf-8')
        return JSON.parse(text) as MenuBarConfig
    } catch {
        return null
    }
}

describe('默认值：打包 JSON 优先 / 回退内置常量', () => {
    it('缺少 defaultsDir 时返回内置默认值深拷贝（修改返回对象不影响真源）', async () => {
        const store = makeStore({ defaultsDir: undefined })
        const first = await store.getDefaultMenuBarConfig('online')
        expect(first).toEqual(defaults.online)
        first.groups[0].items.push(item('injected'))
        const second = await store.getDefaultMenuBarConfig('online')
        expect(second.groups[0].items.map((entry) => entry.id)).toEqual(['builtin-online-a'])
    })

    it('打包默认 JSON 有效时优先使用（可与内置常量不同）', async () => {
        const packaged = config([group('packaged')])
        await writePackagedDefault('online', packaged)
        const store = makeStore()
        await expect(store.getDefaultMenuBarConfig('online')).resolves.toEqual(packaged)
    })

    it('打包默认 JSON 结构非法时回退内置常量并记录 warning', async () => {
        await writePackagedDefault('online', { version: 99, groups: [] })
        const store = makeStore()
        await expect(store.getDefaultMenuBarConfig('online')).resolves.toEqual(defaults.online)
        expect(loggerMocks.warn).toHaveBeenCalledWith(expect.stringContaining('打包默认配置无效'))
    })

    it('打包默认 JSON 缺失时静默回退内置常量（不告警）', async () => {
        const store = makeStore()
        await expect(store.getDefaultMenuBarConfig('github')).resolves.toEqual(defaults.github)
        expect(loggerMocks.warn).not.toHaveBeenCalled()
    })

    it('打包默认目录不可读（文件路径是目录）时回退内置常量并记录 warning', async () => {
        // 让打包默认 JSON 的路径成为目录：readFile 抛 EISDIR（非 ENOENT）→ 走告警回退分支
        await fsp.mkdir(path.join(defaultsDir, MENU_CONFIG_FILE_NAMES.online), { recursive: true })
        const store = makeStore()
        await expect(store.getDefaultMenuBarConfig('online')).resolves.toEqual(defaults.online)
        expect(loggerMocks.warn).toHaveBeenCalledWith(
            expect.stringContaining('读取打包默认配置失败')
        )
    })

    it('注入的内置默认值自身非法时仍回退原始深拷贝（不抛异常）', async () => {
        const broken = {
            ...makeDefaults(),
            online: { version: MENU_CONFIG_VERSION, groups: 'broken' } as unknown as MenuBarConfig
        }
        const store = makeStore({ defaultsDir: undefined, defaults: broken })
        const result = await store.getDefaultMenuBarConfig('online')
        expect(result).toEqual(broken.online)
    })
})

describe('路径安全：固定菜单键 → 固定文件名', () => {
    it.each(['online', 'ai-nav', 'github'] as const)('%s 文件路径固定', (key) => {
        const store = makeStore()
        expect(store.getConfigFilePath(key)).toBe(path.join(configDir, MENU_CONFIG_FILE_NAMES[key]))
    })

    it('非法菜单键直接拒绝（不接受外部路径）', () => {
        const store = makeStore()
        expect(isMenuBarConfigKey('online')).toBe(true)
        expect(isMenuBarConfigKey('../evil')).toBe(false)
        expect(isMenuBarConfigKey('')).toBe(false)
        expect(isMenuBarConfigKey(null)).toBe(false)
        expect(() => store.getConfigFilePath('../../evil' as MenuBarConfigKey)).toThrow()
    })
})

describe('GET：首次生成 / 用户配置 / 损坏回退', () => {
    it('文件缺失时返回默认值（source=default）并首次落盘；再次 GET 返回用户配置', async () => {
        const store = makeStore()
        const first = await store.getMenuBarConfig('online')
        expect(first).toMatchObject({ ok: true, source: 'default' })
        expect(first.config).toEqual(defaults.online)
        expect(await readUserFile('online')).toEqual(defaults.online)

        const second = await store.getMenuBarConfig('online')
        expect(second).toMatchObject({ ok: true, source: 'user' })
        expect(loggerMocks.info).toHaveBeenCalledWith(expect.stringContaining('已生成默认菜单配置'))
    })

    it('首次落盘失败不阻塞（仍返回默认值，仅记录 warning）', async () => {
        // 让配置目录路径成为一个文件：mkdir/write 必然失败
        await fsp.rm(configDir, { recursive: true, force: true })
        await fsp.writeFile(configDir, 'blocked', 'utf-8')
        const store = makeStore()
        const result = await store.getMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'default' })
        expect(result.config).toEqual(defaults.online)
        expect(loggerMocks.warn).toHaveBeenCalledWith(
            expect.stringContaining('首次生成默认菜单配置失败')
        )
    })

    it('已存在合法用户配置时返回 source=user（不覆盖用户配置）', async () => {
        const userConfig = config([group('custom')])
        await writeUserFile('online', userConfig)
        const store = makeStore()
        const result = await store.getMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'user' })
        expect(result.config).toEqual(userConfig)
        expect(loggerMocks.info).not.toHaveBeenCalledWith(
            expect.stringContaining('已生成默认菜单配置')
        )
    })

    it('用户文件部分条目非法时返回合法子集 + warnings（不重写文件）', async () => {
        const raw = {
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'menu.group.g1',
                    items: [
                        item('ok'),
                        { id: 'bad', labelKey: 'k', url: 'javascript:alert(1)' },
                        { id: 'nourl', labelKey: 'k2' }
                    ]
                }
            ]
        }
        const before = JSON.stringify(raw)
        await writeUserFile('online', raw)
        const store = makeStore()
        const result = await store.getMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'user' })
        expect(result.config?.groups[0].items.map((entry) => entry.id)).toEqual(['ok'])
        expect(result.warnings?.length).toBeGreaterThan(0)
        expect(
            await fsp.readFile(path.join(configDir, MENU_CONFIG_FILE_NAMES.online), 'utf-8')
        ).toBe(before)
        // 非法条目被跳过时记录日志（只记条目级摘要，不含完整 URL）
        expect(loggerMocks.warn).toHaveBeenCalledWith(
            expect.stringContaining('读取用户菜单配置时跳过')
        )
    })

    it.each([
        ['非法 JSON', '{ broken json'],
        ['版本不支持', { version: 99, groups: [] }],
        ['groups 非数组', { version: 1, groups: {} }],
        [
            '分组数超上限',
            { version: 1, groups: Array.from({ length: 21 }, (_, i) => group(`g${i}`)) }
        ],
        ['全部分组非法', { version: 1, groups: [{ id: '', items: [] }] }]
    ])('脏文件（%s）回退默认 + error，且不覆盖损坏文件', async (_label, raw) => {
        const before = typeof raw === 'string' ? raw : JSON.stringify(raw)
        await writeUserFile('online', raw)
        const store = makeStore()
        const result = await store.getMenuBarConfig('online')
        expect(result.ok).toBe(true)
        expect(result.source).toBe('default')
        expect(result.config).toEqual(defaults.online)
        expect(result.error).toContain('已回退默认配置')
        expect(
            await fsp.readFile(path.join(configDir, MENU_CONFIG_FILE_NAMES.online), 'utf-8')
        ).toBe(before)
        expect(loggerMocks.warn).toHaveBeenCalledWith(expect.stringContaining('已回退默认配置'))
    })

    it('配置文件路径是目录（读取失败）时回退默认 + error', async () => {
        const file = path.join(configDir, MENU_CONFIG_FILE_NAMES.online)
        await fsp.mkdir(file, { recursive: true })
        const store = makeStore()
        const result = await store.getMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'default' })
        expect(result.error).toContain('读取菜单配置文件失败')
    })

    it('非法菜单键（绕过类型）返回 ok=false 空配置占位', async () => {
        const store = makeStore()
        const result = await store.getMenuBarConfig('evil' as MenuBarConfigKey)
        expect(result.ok).toBe(false)
        expect(result.config).toEqual(createEmptyMenuBarConfig())
    })
})

describe('校验：结构 / 上限 / URL / 重复 / 归一化', () => {
    it('顶层结构非法返回 ok=false（不整体崩溃）', () => {
        for (const raw of [null, 'x', 42, [], {}]) {
            const result = normalizeMenuBarConfig(raw)
            expect(result.ok, `输入应被拒绝: ${JSON.stringify(raw)}`).toBe(false)
            expect(result.error).toBeTruthy()
        }
        expect(normalizeMenuBarConfig({ version: 2, groups: [] }).error).toContain('版本')
        expect(normalizeMenuBarConfig({ version: 1, groups: {} }).error).toContain('groups')
        expect(normalizeMenuBarConfig({ version: 1, groups: [] })).toMatchObject({ ok: true })
    })

    it('上限：分组 >20 / 每组条目 >100 / 总条目 >500 均拒绝（不静默截断）', () => {
        const tooManyGroups = {
            version: 1,
            groups: Array.from({ length: MENU_CONFIG_MAX_GROUPS + 1 }, (_, i) => group(`g${i}`))
        }
        expect(normalizeMenuBarConfig(tooManyGroups).error).toContain('分组数量超过上限')

        const tooManyItems = {
            version: 1,
            groups: [
                group(
                    'g1',
                    Array.from({ length: MENU_CONFIG_MAX_ITEMS_PER_GROUP + 1 }, (_, i) =>
                        item(`i${i}`)
                    )
                )
            ]
        }
        expect(normalizeMenuBarConfig(tooManyItems).error).toContain('条目数超过上限')

        // 6 组 × 100 条 = 600 > 500（单组不超限，但总量超限）
        const tooManyTotal = {
            version: 1,
            groups: Array.from({ length: 6 }, (_, groupIndex) =>
                group(
                    `g${groupIndex}`,
                    Array.from({ length: 100 }, (_, itemIndex) =>
                        item(`g${groupIndex}-i${itemIndex}`)
                    )
                )
            )
        }
        expect(normalizeMenuBarConfig(tooManyTotal).error).toContain('条目总数超过上限')
    })

    it('URL 协议白名单：仅 http/https，拒绝 javascript/file/data/vbscript/app 等', () => {
        const unsafeUrls = [
            'javascript:alert(1)',
            'file:///C:/Windows/System32/calc.exe',
            'data:text/html,<script>alert(1)</script>',
            'vbscript:msgbox(1)',
            'app://baize/index.html',
            'chrome://settings',
            '//evil.example.com'
        ]
        for (const url of unsafeUrls) {
            const result = normalizeMenuBarConfig({
                version: 1,
                groups: [
                    {
                        id: 'g1',
                        labelKey: 'k',
                        items: [{ id: 'x', labelKey: 'x', url }]
                    }
                ]
            })
            // 全部分组非法（条目被跳过）→ 整体拒绝，且提示命中 url 规则
            expect(result.ok).toBe(false)
            expect(result.warnings.join('')).toContain('url 仅允许 http/https')
        }
    })

    it('URL 规范化：存 href（协议/主机大小写归一），超长拒绝', () => {
        const result = normalizeMenuBarConfig({
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'k',
                    items: [
                        { id: 'upper', labelKey: 'k1', url: 'HTTPS://Example.COM/Path' },
                        {
                            id: 'long',
                            labelKey: 'k2',
                            url: `https://example.com/${'a'.repeat(2100)}`
                        }
                    ]
                }
            ]
        })
        expect(result.ok).toBe(true)
        expect(result.config.groups[0].items.map((entry) => entry.id)).toEqual(['upper'])
        expect(result.config.groups[0].items[0].url).toBe('https://example.com/Path')
        expect(result.warnings.join('')).toContain('url 超过')
    })

    it('label/labelKey：至少一个；label >80 字符或 labelKey 非法时降级为忽略该字段', () => {
        const result = normalizeMenuBarConfig({
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'key-ok',
                    items: [
                        // label 超长但 labelKey 合法 → 保留条目、丢弃 label
                        {
                            id: 'long-label',
                            labelKey: 'k1',
                            label: 'a'.repeat(81),
                            url: 'https://a.com/'
                        },
                        // labelKey 非法但 label 合法 → 保留条目、丢弃 labelKey
                        {
                            id: 'bad-key',
                            labelKey: 'bad key with spaces',
                            label: '品牌名',
                            url: 'https://b.com/'
                        },
                        // 两者都缺失/非法 → 跳过
                        { id: 'no-label', label: 'b'.repeat(81), url: 'https://c.com/' },
                        // label 合法（边界 80 字符）
                        { id: 'boundary', label: 'b'.repeat(80), url: 'https://d.com/' }
                    ]
                }
            ]
        })
        expect(result.ok).toBe(true)
        const items = result.config.groups[0].items
        expect(items.map((entry) => entry.id)).toEqual(['long-label', 'bad-key', 'boundary'])
        expect(items[0].label).toBeUndefined()
        expect(items[1].labelKey).toBeUndefined()
        expect(items[1].label).toBe('品牌名')
        expect(items[2].label).toHaveLength(MENU_CONFIG_MAX_LABEL_CHARS)
        expect(result.skipped).toBeGreaterThan(0)
    })

    it('分组结构非法被跳过：非对象 / id 非法 / id 重复 / items 非数组 / 全部条目非法', () => {
        const result = normalizeMenuBarConfig({
            version: 1,
            groups: [
                group('valid'),
                'not-an-object',
                { id: '', labelKey: 'k', items: [] },
                { id: 'no-items-array', labelKey: 'k', items: 'x' },
                group('valid'), // id 重复
                {
                    id: 'all-bad-items',
                    labelKey: 'k',
                    items: [{ id: 'x', labelKey: 'k', url: 'javascript:1' }]
                },
                // 无条件空 items 的合法分组保留
                { id: 'empty', labelKey: 'menu.group.empty', items: [] }
            ]
        })
        expect(result.ok).toBe(true)
        expect(result.config.groups.map((entry) => entry.id)).toEqual(['valid', 'empty'])
        expect(result.warnings.length).toBeGreaterThan(0)
    })

    it('条目重复 id 跳过后者；控制字符 id 跳过；enabled=false 保留；order 归一化', () => {
        const result = normalizeMenuBarConfig({
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'k',
                    order: 2,
                    items: [
                        item('b', { order: 5 }),
                        item('a', { order: 1 }),
                        item('a', { order: 2 }), // 重复 id
                        { id: 'bad\u0000id', labelKey: 'k2', url: 'https://e.com/' },
                        item('disabled', { enabled: false, order: 6 })
                    ]
                },
                { id: 'g2', labelKey: 'k3', order: 1, items: [item('g2-item')] }
            ]
        })
        expect(result.ok).toBe(true)
        expect(result.config.groups.map((entry) => entry.id)).toEqual(['g2', 'g1'])
        expect(result.config.groups[0].order).toBe(1)
        expect(result.config.groups[1].order).toBe(2)
        expect(result.config.groups[1].items.map((entry) => entry.id)).toEqual([
            'a',
            'b',
            'disabled'
        ])
        expect(result.config.groups[1].items.map((entry) => entry.order)).toEqual([1, 2, 3])
        expect(result.config.groups[1].items[2].enabled).toBe(false)
        expect(result.warnings.join('')).toContain('重复')
    })

    it('危险 order（非整数/负数/超大）被忽略或钳制，不破坏排序', () => {
        const result = normalizeMenuBarConfig({
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'k',
                    items: [
                        item('a', { order: 1.5 }),
                        item('b', { order: -1 }),
                        item('c', { order: 999999 }),
                        { id: 'd', labelKey: 'menu.test.d', url: 'https://example.com/' }
                    ]
                }
            ]
        })
        expect(result.ok).toBe(true)
        // 1.5/负值回退数组顺序；999999 钳制为上限 10000；d 缺省为下标 4
        expect(result.config.groups[0].items.map((entry) => entry.id)).toEqual(['a', 'b', 'd', 'c'])
    })

    it('warnings 超过上限时截断并追加省略说明', () => {
        const items = Array.from({ length: MENU_CONFIG_MAX_WARNINGS + 5 }, (_, index) => ({
            id: `bad-${index}`,
            labelKey: 'k',
            url: 'javascript:alert(1)'
        }))
        const result = normalizeMenuBarConfig({
            version: 1,
            groups: [{ id: 'g1', labelKey: 'k', items }]
        })
        expect(result.ok).toBe(false)
        expect(result.warnings).toHaveLength(MENU_CONFIG_MAX_WARNINGS + 1)
        expect(result.warnings[result.warnings.length - 1]).toContain('已省略')
    })

    it('空分组数组是合法配置（用户清空菜单）', () => {
        const result = normalizeMenuBarConfig({ version: 1, groups: [] })
        expect(result).toMatchObject({ ok: true, skipped: 0, warnings: [] })
        expect(result.config.groups).toEqual([])
    })

    it('归一化辅助函数可直接使用（批次 C 即时校验复用）', () => {
        const ctx = { warnings: [], warningCount: 0, skipped: 0 }
        const normalizedItem = normalizeMenuItemConfig(item('x'), 'g1', 0, ctx)
        expect(normalizedItem).toMatchObject({ id: 'x', order: 1 })
        // 非对象条目/条目缺 label 均被跳过（记 warning，不抛异常）
        expect(normalizeMenuItemConfig('not-an-object', 'g1', 1, ctx)).toBeNull()
        expect(normalizeMenuItemConfig({ id: 'y', url: 'https://a.com/' }, 'g1', 2, ctx)).toBeNull()
        const seen = new Set<string>()
        const normalizedGroup = normalizeMenuGroupConfig(group('g1'), 0, seen, ctx)
        expect(normalizedGroup?.items).toHaveLength(1)
        expect(seen.has('g1')).toBe(true)
        // 分组缺 labelKey/label 时跳过（attributes 均缺失）
        expect(normalizeMenuGroupConfig({ id: 'no-label', items: [] }, 1, seen, ctx)).toBeNull()
        expect(ctx.warnings.length).toBeGreaterThan(0)
    })
})

describe('SAVE：原子写 / 保存后重新校验 / 跳过非法条目', () => {
    it('保存合法配置：返回规范化配置并落盘，往返读取一致', async () => {
        const store = makeStore()
        const input = config([group('g1', [item('a'), item('b')])])
        const result = await store.saveMenuBarConfig('online', input)
        expect(result.ok).toBe(true)
        expect(result.config).toEqual(input)
        expect(await readUserFile('online')).toEqual(input)
        expect(result.warnings).toBeUndefined()
        // 原子写：目录内不残留临时文件（临时文件已 rename 为正式配置）
        await expect(fsp.readdir(configDir)).resolves.toEqual([MENU_CONFIG_FILE_NAMES.online])
    })

    it('顶层结构非法时拒绝保存且不落盘', async () => {
        const store = makeStore()
        const result = await store.saveMenuBarConfig('online', { version: 99, groups: 'x' })
        expect(result.ok).toBe(false)
        expect(result.error).toBeTruthy()
        expect(await readUserFile('online')).toBeNull()
        expect(loggerMocks.warn).toHaveBeenCalledWith(
            expect.stringContaining('拒绝保存非法菜单配置')
        )
    })

    it('部分条目非法时保存合法子集并返回 warnings（不整体崩溃）', async () => {
        const store = makeStore()
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'k',
                    items: [
                        item('ok'),
                        { id: 'bad', labelKey: 'k', url: 'file:///C:/x' },
                        { id: 'no-label', url: 'https://ok.com/' }
                    ]
                }
            ]
        })
        expect(result.ok).toBe(true)
        expect(result.config?.groups[0].items.map((entry) => entry.id)).toEqual(['ok'])
        expect(result.warnings?.length).toBeGreaterThan(0)
        expect((await readUserFile('online'))?.groups[0].items).toHaveLength(1)
        // 非法条目被跳过时记录日志（只记条目级摘要，不含完整 URL）
        expect(loggerMocks.warn).toHaveBeenCalledWith(expect.stringContaining('保存菜单配置时跳过'))
    })

    it('输入非空但全部分组非法时拒绝保存（避免清空用户配置）', async () => {
        const store = makeStore()
        await store.saveMenuBarConfig('online', config([group('keep')]))
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            groups: [{ id: '', items: [] }]
        })
        expect(result.ok).toBe(false)
        expect(result.error).toContain('避免清空')
        // 既有配置保持不变
        expect((await readUserFile('online'))?.groups.map((entry) => entry.id)).toEqual(['keep'])
    })

    it('写入失败返回结构化错误（不抛异常）', async () => {
        await fsp.rm(configDir, { recursive: true, force: true })
        await fsp.writeFile(configDir, 'blocked', 'utf-8')
        const store = makeStore()
        const result = await store.saveMenuBarConfig('online', config())
        expect(result.ok).toBe(false)
        expect(result.error).toContain('写入菜单配置文件失败')
        expect(loggerMocks.error).toHaveBeenCalledWith(expect.stringContaining('写入菜单配置失败'))
    })

    it('保存后重新校验失败时返回结构化错误（模拟读回失败）', async () => {
        const store = makeStore()
        const readSpy = vi.spyOn(fsp, 'readFile').mockRejectedValueOnce(new Error('EACCES'))
        const result = await store.saveMenuBarConfig('online', config())
        expect(result.ok).toBe(false)
        expect(result.error).toContain('写入后校验失败')
        expect(readSpy).toHaveBeenCalled()
        readSpy.mockRestore()
    })

    it('非法菜单键（绕过类型）拒绝保存', async () => {
        const store = makeStore()
        const result = await store.saveMenuBarConfig('evil' as MenuBarConfigKey, config())
        expect(result).toMatchObject({ ok: false, error: '无效的菜单配置键' })
    })

    it('日志只记录组/条目数，不记录完整 URL 列表', async () => {
        const store = makeStore()
        await store.saveMenuBarConfig('online', config([group('g1', [item('a'), item('b')])]))
        const logged = [
            ...loggerMocks.info.mock.calls,
            ...loggerMocks.warn.mock.calls,
            ...loggerMocks.error.mock.calls
        ]
            .flat()
            .map((entry) => String(entry))
            .join('\n')
        expect(logged).toContain('1 组 / 2 条目')
        expect(logged).not.toContain('https://example.com/')
    })
})

describe('mergeDefaults：合并新增默认站点（用户配置优先）', () => {
    it('mergeDefaults=false 时不合并默认站点', async () => {
        const store = makeStore()
        const userConfig = config([group('g1', [item('only')])])
        const result = await store.saveMenuBarConfig('online', userConfig)
        expect(result.ok).toBe(true)
        expect(result.config?.groups).toHaveLength(1)
        expect(result.config?.groups[0].items.map((entry) => entry.id)).toEqual(['only'])
    })

    it('mergeDefaults=true 时按默认顺序追加缺失分组/条目，id 冲突用户优先', async () => {
        const store = makeStore()
        const userConfig = config(
            [
                group('g1', [item('g1-a', { url: 'https://user.example.com/' })]),
                {
                    id: 'g2',
                    labelKey: 'menu.group.g2',
                    items: [item('g2-a')]
                }
            ],
            true
        )
        // 默认值：g1 含 g1-a（冲突，用户优先）与 g1-b（缺失追加）；g2 全缺失追加；g3 整组追加
        await writePackagedDefault('online', {
            version: 1,
            groups: [
                group('g1', [
                    item('g1-a', { url: 'https://default-a.example.com/' }),
                    item('g1-b')
                ]),
                group('g2', [item('g2-a'), item('g2-b')]),
                group('g3')
            ]
        })
        const result = await store.saveMenuBarConfig('online', userConfig)
        expect(result.ok).toBe(true)
        const groups = result.config?.groups ?? []
        expect(groups.map((entry) => entry.id)).toEqual(['g1', 'g2', 'g3'])
        expect(groups[0].items.map((entry) => entry.id)).toEqual(['g1-a', 'g1-b'])
        // id 冲突以用户配置为准（保留用户 URL）
        expect(groups[0].items[0].url).toBe('https://user.example.com/')
        expect(groups[1].items.map((entry) => entry.id)).toEqual(['g2-a', 'g2-b'])
        expect(result.config?.mergeDefaults).toBe(true)
        expect(result.warnings).toBeUndefined()
    })

    it('合并受上限保护：分组数达上限时跳过新增分组并提示', async () => {
        const store = makeStore()
        const userGroups = Array.from({ length: MENU_CONFIG_MAX_GROUPS }, (_, index) =>
            group(`u${index}`, [])
        )
        await writePackagedDefault('online', config([group('extra')]))
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            mergeDefaults: true,
            groups: userGroups
        })
        expect(result.ok).toBe(true)
        expect(result.config?.groups).toHaveLength(MENU_CONFIG_MAX_GROUPS)
        expect((result.warnings ?? []).join('')).toContain('分组数已达上限')
    })

    it('合并受上限保护：分组条目数达上限时停止追加并提示', async () => {
        const store = makeStore()
        const fullItems = Array.from({ length: MENU_CONFIG_MAX_ITEMS_PER_GROUP }, (_, index) =>
            item(`full-${index}`)
        )
        await writePackagedDefault(
            'online',
            config([
                {
                    id: 'g1',
                    labelKey: 'menu.group.g1',
                    items: [item('extra-1'), item('extra-2')]
                }
            ])
        )
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            mergeDefaults: true,
            groups: [group('g1', fullItems)]
        })
        expect(result.ok).toBe(true)
        expect(result.config?.groups[0].items).toHaveLength(MENU_CONFIG_MAX_ITEMS_PER_GROUP)
        expect((result.warnings ?? []).join('')).toContain('条目数已达上限')
    })

    it('合并受上限保护：总条目数达上限时停止追加并提示', async () => {
        const store = makeStore()
        // 5 组 × 100 条 = 500（总上限），默认配置再新增一条 → 总上限保护生效
        const userGroups = Array.from({ length: 5 }, (_, groupIndex) =>
            group(
                `u${groupIndex}`,
                Array.from({ length: 100 }, (_, itemIndex) => item(`u${groupIndex}-${itemIndex}`))
            )
        )
        await writePackagedDefault('online', config([group('extra', [item('extra-item')])]))
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            mergeDefaults: true,
            groups: userGroups
        })
        expect(result.ok).toBe(true)
        expect((result.warnings ?? []).join('')).toContain('条目总数将超过上限')
    })

    it('合并受上限保护：已有分组追加时总条目数达上限则停止并提示', async () => {
        const store = makeStore()
        // 总条目 = 50 + 100×4 + 50 = 500（恰好总上限）；u0 仅 50 条（未到每组上限）
        const userGroups = [
            group(
                'u0',
                Array.from({ length: 50 }, (_, itemIndex) => item(`u0-${itemIndex}`))
            ),
            ...Array.from({ length: 4 }, (_, groupIndex) =>
                group(
                    `u${groupIndex + 1}`,
                    Array.from({ length: 100 }, (_, itemIndex) =>
                        item(`u${groupIndex + 1}-${itemIndex}`)
                    )
                )
            ),
            group(
                'u5',
                Array.from({ length: 50 }, (_, itemIndex) => item(`u5-${itemIndex}`))
            )
        ]
        await writePackagedDefault('online', config([group('u0', [item('u0-extra')])]))
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            mergeDefaults: true,
            groups: userGroups
        })
        expect(result.ok).toBe(true)
        expect((result.warnings ?? []).join('')).toContain('条目总数已达上限')
    })

    it('合并提示与校验提示合并后超过上限时截断', async () => {
        const store = makeStore()
        const userGroups = [
            // g0 含 20 个非法条目 + 1 个合法条目（保留分组，产生 20 条校验提示）
            {
                id: 'g0',
                labelKey: 'menu.group.g0',
                items: [
                    ...Array.from({ length: MENU_CONFIG_MAX_WARNINGS }, (_, index) => ({
                        id: `bad-${index}`,
                        labelKey: 'k',
                        url: 'javascript:alert(1)'
                    })),
                    item('ok')
                ]
            },
            ...Array.from({ length: MENU_CONFIG_MAX_GROUPS - 1 }, (_, index) => group(`u${index}`))
        ]
        // 默认配置含一个用户没有的分组 → 合并时因分组数已达上限产生合并提示
        await writePackagedDefault('online', config([group('default-extra')]))
        const result = await store.saveMenuBarConfig('online', {
            version: 1,
            mergeDefaults: true,
            groups: userGroups
        })
        expect(result.ok).toBe(true)
        expect(result.warnings).toHaveLength(MENU_CONFIG_MAX_WARNINGS)
    })

    it('mergeMissingDefaults 纯函数：不修改入参，冲突与追加语义稳定', () => {
        const user = config([group('g1', [item('a')])], true)
        const defaultConfig = config([
            group('g1', [item('a'), item('b')]),
            group('g2', [item('c')])
        ])
        const result = mergeMissingDefaults(user, defaultConfig)
        expect(result.warnings).toEqual([])
        expect(user.groups[0].items.map((entry) => entry.id)).toEqual(['a'])
        expect(result.config.groups.map((entry) => entry.id)).toEqual(['g1', 'g2'])
        expect(result.config.groups[0].items.map((entry) => entry.id)).toEqual(['a', 'b'])
        expect(result.config.mergeDefaults).toBe(true)
    })
})

describe('RESET / RELOAD', () => {
    it('RESET 写回默认配置并返回，覆盖用户自定义内容', async () => {
        const store = makeStore()
        await store.saveMenuBarConfig('online', config([group('custom')]))
        const result = await store.resetMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, config: defaults.online })
        expect(await readUserFile('online')).toEqual(defaults.online)
        expect(loggerMocks.info).toHaveBeenCalledWith(
            expect.stringContaining('已重置菜单配置为默认值')
        )
    })

    it('RESET 写入失败返回结构化错误', async () => {
        await fsp.rm(configDir, { recursive: true, force: true })
        await fsp.writeFile(configDir, 'blocked', 'utf-8')
        const store = makeStore()
        const result = await store.resetMenuBarConfig('online')
        expect(result.ok).toBe(false)
        expect(result.error).toContain('写入菜单配置文件失败')
    })

    it('RESET 后校验失败返回结构化错误（模拟读回失败）', async () => {
        // defaultsDir 缺省时 reset 不读默认 JSON，首个 readFile 即写回校验
        const store = makeStore({ defaultsDir: undefined })
        const readSpy = vi.spyOn(fsp, 'readFile').mockRejectedValueOnce(new Error('EACCES'))
        const result = await store.resetMenuBarConfig('online')
        expect(result.ok).toBe(false)
        expect(result.error).toContain('重置菜单配置后校验失败')
        readSpy.mockRestore()
    })

    it('RESET 非法菜单键拒绝', async () => {
        const store = makeStore()
        await expect(store.resetMenuBarConfig('evil' as MenuBarConfigKey)).resolves.toMatchObject({
            ok: false
        })
    })

    it('RELOAD 从磁盘重读用户配置（不落盘）', async () => {
        const userConfig = config([group('reloaded')])
        await writeUserFile('online', userConfig)
        const store = makeStore()
        const result = await store.reloadMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'user' })
        expect(result.config).toEqual(userConfig)
    })

    it('RELOAD 文件缺失时回退默认 + error，且不创建文件', async () => {
        const store = makeStore()
        const result = await store.reloadMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'default' })
        expect(result.error).toContain('用户配置文件不存在')
        expect(await readUserFile('online')).toBeNull()
    })

    it('RELOAD 用户文件部分条目非法时返回合法子集 + warnings 并记录日志', async () => {
        await writeUserFile('online', {
            version: 1,
            groups: [
                {
                    id: 'g1',
                    labelKey: 'k',
                    items: [item('ok'), { id: 'bad', labelKey: 'k2', url: 'file:///C:/x' }]
                }
            ]
        })
        const store = makeStore()
        const result = await store.reloadMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'user' })
        expect(result.config?.groups[0].items.map((entry) => entry.id)).toEqual(['ok'])
        expect(result.warnings?.length).toBeGreaterThan(0)
        expect(loggerMocks.warn).toHaveBeenCalledWith(
            expect.stringContaining('读取用户菜单配置时跳过')
        )
    })

    it('RELOAD 损坏文件回退默认 + error', async () => {
        await writeUserFile('online', '{broken')
        const store = makeStore()
        const result = await store.reloadMenuBarConfig('online')
        expect(result).toMatchObject({ ok: true, source: 'default' })
        expect(result.error).toContain('不是合法 JSON')
        expect(loggerMocks.warn).toHaveBeenCalledWith(expect.stringContaining('重读菜单配置失败'))
    })

    it('RELOAD 非法菜单键返回 ok=false', async () => {
        const store = makeStore()
        await expect(store.reloadMenuBarConfig('evil' as MenuBarConfigKey)).resolves.toMatchObject({
            ok: false
        })
    })
})

describe('生产单例：getMenuConfigStore', () => {
    it('返回同一实例，配置目录取自 app-paths（固定文件名）', () => {
        const first = getMenuConfigStore()
        const second = getMenuConfigStore()
        expect(first).toBe(second)
        expect(first.getConfigFilePath('online')).toBe(
            path.join(pathMocks.configDir, MENU_CONFIG_FILE_NAMES.online)
        )
        expect(first.getConfigFilePath('ai-nav')).toBe(
            path.join(pathMocks.configDir, MENU_CONFIG_FILE_NAMES['ai-nav'])
        )
    })
})

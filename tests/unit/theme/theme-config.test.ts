/**
 * theme-config.ts 单元测试
 * 覆盖：主题注册表完整性、按类型取样式、当前主题读写、独立编辑器主题开关、
 * Monaco 主题读写、fallback、createConfigStoreSafely 损坏备份重建、Monaco 主题列表委托；
 * 2026-11-30 配色批次追加「卡片面唯一 / 浅色组卡片面 RGB 距离 / hover 与卡片面不同色」
 * 回归断言（防卡片面又改回近白不可辨）。
 * 1.6.1 主题精简：注册表 34 → 26 套；已删除主题（warm / light / coral / mint / icon /
 * baize-beast / baize-mirror-*）的旧配置统一回退默认主题 baize（不做逐项映射）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as path from 'path'
import * as fs from 'fs'

// 顶层 mock：electron（app-paths 需要 getPath('home')）
const electronState = vi.hoisted(() => {
    const base = process.env.TEMP || process.env.TMP || '/tmp'
    return {
        paths: { home: `${base}/baize-vitest-theme-config/home` } as Record<string, string>,
        packaged: false,
        appPath: `${base}/baize-vitest-theme-config/app`
    }
})

vi.mock('electron', () => ({
    app: {
        getPath: vi.fn((name: string) => electronState.paths[name]),
        getAppPath: vi.fn(() => electronState.appPath),
        get isPackaged() {
            return electronState.packaged
        }
    },
    BrowserWindow: class {}
}))

vi.mock('electron-store', async () => {
    const { FakeStore } = await import('../helpers/fake-store')
    return { default: FakeStore }
})

// theme-registry 依赖：is.dev 恒为 true；目录扫描返回空列表（不依赖磁盘主题文件）
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: true } }))

const registryFs = vi.hoisted(() => ({
    readdirSync: vi.fn(),
    // 保存真实 fs 模块引用：mock 会覆盖 readdirSync，测试内部校验备份文件时需走真实实现
    realFs: null as unknown as typeof import('fs')
}))

vi.mock('fs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fs')>()
    registryFs.realFs = actual
    return { ...actual, readdirSync: registryFs.readdirSync }
})

vi.mock('node:fs', async (importOriginal) => {
    const actual = await importOriginal<typeof import('node:fs')>()
    registryFs.realFs = actual
    return { ...actual, readdirSync: registryFs.readdirSync }
})

import { FakeStore } from '../helpers/fake-store'
import { DARK_THEME_TYPES, LIGHT_THEME_TYPES } from '../../../src/shared/constants/ui/theme'
import {
    themes,
    getAllThemes,
    getCurrentTheme,
    getCurrentThemeStyles,
    getThemeStylesByType,
    normalizeThemeType,
    setTheme,
    getAllMonacoThemes,
    getSeparateEditorTheme,
    setSeparateEditorTheme,
    getMonacoTheme,
    setMonacoTheme,
    createConfigStoreSafely,
    type ThemeType
} from '../../../src/main/config/theme-config'

/** RGB 三元组（0~255） */
type Rgb = [number, number, number]

/** 六位十六进制颜色 → RGB；支持 #rgb 缩写（主题真源当前均为十六进制，其他格式直接抛错） */
function toRgb(color: string): Rgb {
    const hex = color.trim().replace(/^#/, '')
    if (hex.length === 3) {
        const channels = [...hex].map((digit) => parseInt(digit + digit, 16))
        return [channels[0], channels[1], channels[2]]
    }
    return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16)
    ]
}

/** 两个颜色的 RGB 欧氏距离（0~441，越大越可辨识） */
function rgbDistance(a: Rgb, b: Rgb): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

// 主题样式必填字段
const STYLE_KEYS = [
    'name',
    'description',
    'titleBarGradient',
    'backgroundColor',
    'cardBackground',
    'textColor',
    'secondaryTextColor',
    'borderColor',
    'accentColor',
    'buttonBackground',
    'buttonTextColor',
    'hoverBackground'
] as const

describe('theme-config', () => {
    beforeEach(() => {
        FakeStore.resetAll()
        registryFs.readdirSync.mockReset()
        registryFs.readdirSync.mockReturnValue([])
    })

    describe('themes registry', () => {
        it('should contain 26 themes', () => {
            expect(Object.keys(themes)).toHaveLength(26)
        })

        it('should give every theme complete non-empty style fields', () => {
            for (const [type, styles] of Object.entries(themes)) {
                for (const key of STYLE_KEYS) {
                    expect(typeof styles[key], `${type}.${key}`).toBe('string')
                    expect((styles[key] as string).length, `${type}.${key}`).toBeGreaterThan(0)
                }
            }
        })

        it('should expose known theme values', () => {
            expect(themes.baize.name).toBe('白泽紫韵')
            expect(themes.baize.accentColor).toBe('#764ba2')
            expect(themes.deepdark.backgroundColor).toBe('#000000')
            expect(themes.deepdark.cardBackground).toBe('#121212')
            // 1.5.6 REQ-01：accentColor 为满足「按钮文字/按钮底 ≥4.5」「强调/页面底 ≥3」已压暗
            // （保持色相，原 #4caf50 白字仅 2.78；详见 src/main/config/theme-config.ts 注册表注释）
            expect(themes['eyecare-green'].accentColor).toBe('#3a853d')
            expect(themes['baize-data-dark'].backgroundColor).toBe('#020617')
        })
    })

    // 2026-11-30 配色批次：浅色主题卡片面可辨识治理的回归护栏。
    // 背景：14 套浅色主题 cardBackground 原值多为近白（#ffffff / #f5f2fa / #fef5f5 …），
    // 彼此几乎不可辨，编辑器跟随应用主题时与页面底也没有层次；本批次统一改为同色相高辨识度
    // 浅色卡片面并同步加深 hover。以下断言防「又改回近白 / 互相重复」。
    describe('配色可辨识度（2026-11-30 批次）', () => {
        it('26 套主题的 cardBackground（小写归一化）两两唯一', () => {
            const entries = Object.entries(themes).map(
                ([type, styles]) => [type, styles.cardBackground.trim().toLowerCase()] as const
            )
            expect(entries).toHaveLength(26)
            const firstOwner = new Map<string, string>()
            const duplicates: string[] = []
            for (const [type, card] of entries) {
                const owner = firstOwner.get(card)
                if (owner) duplicates.push(`${type} 与 ${owner} 同为 ${card}`)
                else firstOwner.set(card, type)
            }
            expect(duplicates).toEqual([])
            expect(firstOwner.size).toBe(26)
            // 深色组 8 套同样要求卡片面唯一（baize-text 曾与已删除的 icon 卡片面完全重复）
            const darkCards = DARK_THEME_TYPES.map((type) =>
                themes[type].cardBackground.toLowerCase()
            )
            expect(new Set(darkCards).size).toBe(DARK_THEME_TYPES.length)
        })

        it('11 套浅色主题 cardBackground 两两 RGB 欧氏距离 ≥ 8（防回退近白不可辨）', () => {
            const cards = LIGHT_THEME_TYPES.map((type) => ({
                type,
                rgb: toRgb(themes[type].cardBackground)
            }))
            expect(cards).toHaveLength(11)
            let closest = { distance: Number.POSITIVE_INFINITY, pair: '' }
            for (let i = 0; i < cards.length; i += 1) {
                for (let j = i + 1; j < cards.length; j += 1) {
                    const distance = rgbDistance(cards[i].rgb, cards[j].rgb)
                    if (distance < closest.distance) {
                        closest = { distance, pair: `${cards[i].type} ↔ ${cards[j].type}` }
                    }
                }
            }
            // 删除 6 套浅色重叠主题后候选最小距离仍约 8.60（warm-sand ↔ mist-pine）；
            // 阈值 8 留出微调余量，但能拦住「多套主题改回 #ffffff 一类近白」导致的不可辨回归。
            expect(closest.distance, `最接近的浅色卡片面：${closest.pair}`).toBeGreaterThanOrEqual(
                8
            )
        })

        it('已删除主题的旧 id 读取回退默认主题 baize（1.6.1 主题精简）', () => {
            // 1.6.1 删除 8 套重叠主题：注册表不再包含这些 id，旧配置/旧调用方读取时
            // 统一回退默认主题 baize（不做逐项映射）。
            const deletedThemeIds = [
                'warm',
                'light',
                'baize-beast',
                'baize-mirror-light',
                'baize-mirror-dark',
                'icon',
                'coral',
                'mint'
            ]
            for (const type of deletedThemeIds) {
                expect(themes, `${type} 不应再存在于主题注册表`).not.toHaveProperty(type)
                expect(getThemeStylesByType(type as ThemeType), type).toBe(themes.baize)
            }
            expect(getThemeStylesByType('warm' as ThemeType).name).toBe('白泽紫韵')
        })

        it('normalizeThemeType：已删除主题与未知值回退 baize，保留主题原样返回', () => {
            for (const type of ['warm', 'light', 'coral', 'mint', 'icon', 'not-exist']) {
                expect(normalizeThemeType(type), type).toBe('baize')
            }
            expect(normalizeThemeType('night-voyage')).toBe('night-voyage')
            expect(normalizeThemeType('baize-data-dark')).toBe('baize-data-dark')
            expect(normalizeThemeType(undefined)).toBe('baize')
        })

        it('每套主题 hoverBackground 与 cardBackground 不同色（悬停态可见）', () => {
            for (const [type, styles] of Object.entries(themes)) {
                expect(styles.hoverBackground.trim().toLowerCase(), type).not.toBe(
                    styles.cardBackground.trim().toLowerCase()
                )
            }
        })
    })

    describe('getAllThemes / getThemeStylesByType', () => {
        it('should list all themes with type and styles', () => {
            const all = getAllThemes()
            expect(all).toHaveLength(26)
            const baize = all.find((t) => t.type === 'baize')
            expect(baize).toBeDefined()
            expect(baize!.styles).toBe(themes.baize)
        })

        it('should return styles for a known theme type', () => {
            expect(getThemeStylesByType('warm-sand').name).toBe('暖沙纸感')
            expect(getThemeStylesByType('dark').accentColor).toBe('#4fc3f7')
        })

        it('should fall back to the default theme for an unknown theme type (AS-4)', () => {
            // AS-4：非法主题值不再返回 undefined（会让 HTML 对话框模板抛 TypeError）
            expect(getThemeStylesByType('not-exist' as ThemeType)).toBe(themes.baize)
        })
    })

    describe('current theme', () => {
        it('should default the current theme to baize', () => {
            expect(getCurrentTheme()).toBe('baize')
        })

        it('should update and persist the current theme', () => {
            setTheme('dark')
            expect(getCurrentTheme()).toBe('dark')
            expect(getCurrentThemeStyles()).toBe(themes.dark)
        })

        it('should keep other config fields when switching theme', () => {
            setSeparateEditorTheme(true)
            setMonacoTheme('hc-black')
            setTheme('chengzhi')
            expect(getCurrentTheme()).toBe('chengzhi')
            expect(getSeparateEditorTheme()).toBe(true)
            expect(getMonacoTheme()).toBe('hc-black')
        })

        it('should fall back to baize when the persisted currentTheme is invalid (AS-4)', () => {
            // 模拟历史损坏配置：theme-config.json 被写入未知主题名
            FakeStore.data.set(
                'theme-config',
                new Map<string, unknown>([
                    ['themeConfig', { currentTheme: 'no-such-theme', separateEditorTheme: false }]
                ])
            )
            expect(getCurrentTheme()).toBe('baize')
            expect(getCurrentThemeStyles()).toBe(themes.baize)
        })
    })

    describe('separate editor theme', () => {
        it('should default separateEditorTheme to false', () => {
            expect(getSeparateEditorTheme()).toBe(false)
        })

        it('should roundtrip true and false', () => {
            setSeparateEditorTheme(true)
            expect(getSeparateEditorTheme()).toBe(true)
            setSeparateEditorTheme(false)
            expect(getSeparateEditorTheme()).toBe(false)
        })

        it('should fall back to false when the field is missing (and normalize a deleted theme)', () => {
            // 构造缺少 separateEditorTheme 的旧配置：currentTheme 为 1.6.1 已删除的 warm，
            // 读取时统一回退默认主题 baize（不做逐项映射）。
            FakeStore.data.set(
                'theme-config',
                new Map<string, unknown>([['themeConfig', { currentTheme: 'warm' }]])
            )
            expect(getSeparateEditorTheme()).toBe(false)
            expect(getCurrentTheme()).toBe('baize')
            expect(getCurrentThemeStyles()).toBe(themes.baize)
        })
    })

    describe('monaco theme', () => {
        it('should default the monaco theme to vs', () => {
            expect(getMonacoTheme()).toBe('vs')
        })

        it('should roundtrip a custom monaco theme', () => {
            setMonacoTheme('vs-dark')
            expect(getMonacoTheme()).toBe('vs-dark')
        })

        it('should fall back to vs when the field is missing', () => {
            FakeStore.data.set(
                'theme-config',
                new Map<string, unknown>([
                    ['themeConfig', { currentTheme: 'baize', separateEditorTheme: false }]
                ])
            )
            expect(getMonacoTheme()).toBe('vs')
        })
    })

    describe('getAllMonacoThemes delegation', () => {
        it('should return built-in monaco themes when the theme directory is empty', () => {
            registryFs.readdirSync.mockReturnValue([])
            const result = getAllMonacoThemes()
            expect(result.map((t) => t.type)).toEqual(['vs', 'vs-dark', 'hc-black'])
            expect(result[0].config.isDark).toBe(false)
            expect(result[1].config.isDark).toBe(true)
            expect(result[2].config.isDark).toBe(true)
        })
    })

    describe('createConfigStoreSafely', () => {
        it('should return a working store with defaults in the normal path', () => {
            const store = createConfigStoreSafely(
                'safely-normal',
                { hello: 'world' },
                '/unused/path.json'
            )
            expect(store.get('hello')).toBe('world')
            expect(store.get('missing', 'fallback')).toBe('fallback')
        })

        it('should back up the corrupt file and rebuild the store', () => {
            const configDir = path.join(electronState.paths.home, '.baizenotes', 'config')
            const filePath = path.join(configDir, 'safely-corrupt.json')
            fs.mkdirSync(configDir, { recursive: true })
            fs.writeFileSync(filePath, '{ corrupt', 'utf-8')

            FakeStore.failOnceFor = 'safely-corrupt'
            const store = createConfigStoreSafely('safely-corrupt', { ok: 1 }, filePath)

            expect(store.get('ok')).toBe(1)
            // 使用真实 fs 读取目录（registryFs.readdirSync 已被 mock 覆盖）
            const files = registryFs.realFs.readdirSync(configDir)
            const backup = files.find((f) => /^safely-corrupt\.json\.corrupt-\d+$/.test(f))
            expect(backup).toBeDefined()
            expect(fs.existsSync(filePath)).toBe(false)
        })

        it('should rebuild without backup when the corrupt file does not exist', () => {
            const configDir = path.join(electronState.paths.home, '.baizenotes', 'config')
            fs.mkdirSync(configDir, { recursive: true })

            FakeStore.failOnceFor = 'safely-no-file'
            const store = createConfigStoreSafely(
                'safely-no-file',
                { ok: 2 },
                path.join(configDir, 'safely-no-file.json')
            )
            expect(store.get('ok')).toBe(2)
            // 只检查本次测试目标的备份文件（其他用例的备份可能残留在同一目录）
            const corruptBackups = registryFs.realFs
                .readdirSync(configDir)
                .filter((f) => f.includes('safely-no-file') && f.includes('.corrupt-'))
            expect(corruptBackups).toEqual([])
        })
    })
})

/**
 * 1.5.7 菜单可配置化默认值真源一致性测试（批次 A：数据提取；批次 B：消费方切换后的回归）
 *
 * 批次 B 起渲染层菜单与主进程跳转都改为消费 `src/shared/constants/ui/default-menu-configs.ts`
 * （`menu-config.ts` 的静态 submenu 由默认配置投影生成；主进程 handler 按完整动作 id 从
 * 用户配置查 URL）。因此本文件从「与旧硬编码 handler 树逐项执行比对」改为：
 *
 * 1. 默认配置与渲染层投影一致：组数/组序/组 labelKey、条目 id 顺序、条目数
 *    （在线 6 组 59 项 / AI 9 组 70 项 / GitHub 1 组 5 项）；
 * 2. URL 回归锁定：在线既有 45 项对照 `src/main/constants/urls.ts` 常量、新增 14 项对照
 *    `menu-tools.onlineSiteUrlMaps`；AI 70 项对照 `menu-tools.aiMenuUrlMaps`（默认值参考映射）；
 *    GitHub 5 项对照 urls.ts 常量——防止默认 URL 在真源迁移后被误改；
 * 3. 结构约束：组 ≤20 / 每组条目 ≤100 / 总条目 ≤500 / label ≤80 字符 / url ≤2048、
 *    id 唯一（组内条目、全局组）、labelKey+label 至少一个、URL 仅 http/https 且已规范化；
 * 4. 主进程校验器接受默认值：`normalizeMenuBarConfig(DEFAULT_MENU_CONFIGS[key])` 通过，
 *    且规范化结果与真源深度相等（含 order 顺序稳定）；
 * 5. 构建产物：`resources/config-defaults/*.json` 与真源逐字节一致、生成器 --check 通过、
 *    重复生成幂等；`package.json` 构建链与 `electron-builder.yml` extraResources 已接入。
 */
import { describe, it, expect, vi } from 'vitest'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'

vi.mock('electron', () => ({
    app: {
        relaunch: vi.fn(),
        quit: vi.fn(),
        isPackaged: false,
        getAppPath: () => process.cwd()
    },
    shell: { openExternal: vi.fn(), openPath: vi.fn() }
}))

vi.mock('../../../src/main/dialogs/dialogs', () => ({
    OpenOnlineWebPage: vi.fn(),
    RequestReleaseNotesDialog: vi.fn(),
    RequestUpdateLogDialog: vi.fn(),
    RequestShortcutKeysDialog: vi.fn()
}))

vi.mock('../../../src/main/config/editor-setting', () => ({
    getEditorSetting: vi.fn(() => ({})),
    saveEditorSetting: vi.fn()
}))

vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))

import { menuMap } from '../../../src/renderer/src/components/MenuBar/menu-config'
import type { BaiZeMenuEntry } from '../../../src/renderer/src/components/MenuBar/menu-config'
import { aiMenuUrlMaps, onlineSiteUrlMaps } from '../../../src/main/ipc/menu/menu-tools'
import {
    DEFAULT_MENU_CONFIGS,
    DEFAULT_MENU_CONFIG_KEYS,
    MENU_CONFIG_FILE_NAMES
} from '../../../src/shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfigKey,
    MenuItemConfig
} from '../../../src/shared/constants/ui/default-menu-configs'
import {
    MENU_CONFIG_MAX_GROUPS,
    MENU_CONFIG_MAX_ITEMS_PER_GROUP,
    MENU_CONFIG_MAX_LABEL_CHARS,
    MENU_CONFIG_MAX_TOTAL_ITEMS,
    MENU_CONFIG_MAX_URL_CHARS,
    normalizeMenuBarConfig
} from '../../../src/main/config/menu-config-store'
import { normalizeSafeExternalUrl } from '../../../src/main/utils/security/security'
import {
    TOOLS_JYSHARE,
    TOOLS_W3CSCHOOL,
    TOOLS_TOOLNB,
    TOOLS_TOOLFK,
    TOOLS_BEJSON,
    TOOLS_67TOOL,
    TOOLS_TOOLLU,
    TOOLS_SOJSON,
    TOOLS_LATEX,
    TOOLS_MERMAID_LIVE,
    TOOLS_PLANTTEXT,
    TOOLS_MINDMAP,
    TOOLS_DIAGRAMS,
    TOOLS_PLANTUML,
    TOOLS_TOOLSHI,
    CAINIAO_SVG_EDITOR,
    CAINIAO_DRAW,
    CAINIAO_OFFICE,
    CAINIAO_TABLE,
    ENCODE_CSV_TO_HTML,
    ENCODE_SQL_FORMATTER,
    ENCODE_FULLWIDTH_HALFWIDTH,
    ENCODE_QRCODE_GENERATOR,
    ENCODE_QRCODE_DECODER,
    ENCODE_CONVERTER,
    IDE_CODEPEN,
    IDE_CODEPEN_PEN,
    IDE_PYTHON,
    IDE_C,
    IDE_GO,
    DEV_QRCODEDESIGNER,
    DEV_IMG_CONVERT,
    DEV_CRONTAB,
    DEV_JWT,
    TEAM_TAOBAO_FED,
    TEAM_TMALL_FE,
    TEAM_THX,
    TEAM_ALIYUN_NODEJS,
    TEAM_BAIDU_FEX,
    CLOUD_ALIYUN,
    CLOUD_TENCENT,
    CLOUD_HUAWEI,
    CLOUD_CTYUN,
    CLOUD_KSYUN,
    GITHUB_IT_TOOLS,
    GITHUB_GHOST,
    GITHUB_PRIOSPACE,
    GITHUB_PLANE,
    GITHUB_OPENPROJECT
} from '../../../src/main/constants/urls'

const ROOT = path.resolve(__dirname, '../../..')
const DEFAULTS_DIR = path.join(ROOT, 'resources', 'config-defaults')
const GENERATOR_FILE = path.join(ROOT, 'build', 'generate', 'generate-default-menu-configs.mjs')

/**
 * 在线菜单既有 45 项的 URL 回归快照（1.5.7 重构前主进程静态 handler 的末跳 URL 常量）。
 *
 * 批次 B 把 URL 真源收敛到 shared 默认配置后，主进程不再保留逐项静态映射，
 * 故在此以「动作 id → urls.ts 常量」快照继续锁定既有站点地址不被误改；
 * 新增 14 项由 `onlineSiteUrlMaps` 锁定（见下方用例）。
 */
const LEGACY_ONLINE_URL_BY_ACTION_ID: Readonly<Record<string, string>> = {
    // tools（综合工具站）
    'baize:menu:online:tools:cainiao-tools': TOOLS_JYSHARE,
    'baize:menu:online:tools:w3cschool-tools': TOOLS_W3CSCHOOL,
    'baize:menu:online:tools:baibaoxiang': TOOLS_TOOLNB,
    'baize:menu:online:tools:toolfk': TOOLS_TOOLFK,
    'baize:menu:online:tools:json-bejson': TOOLS_BEJSON,
    'baize:menu:online:tools:67tool': TOOLS_67TOOL,
    'baize:menu:online:tools:toollu': TOOLS_TOOLLU,
    'baize:menu:online:tools:sojson-parser': TOOLS_SOJSON,
    'baize:menu:online:tools:latex-editor': TOOLS_LATEX,
    'baize:menu:online:tools:mermaid-editor': TOOLS_MERMAID_LIVE,
    'baize:menu:online:tools:planttext-editor': TOOLS_PLANTTEXT,
    'baize:menu:online:tools:mindmap-tool': TOOLS_MINDMAP,
    'baize:menu:online:tools:diagrams-tool': TOOLS_DIAGRAMS,
    'baize:menu:online:tools:plantuml-server': TOOLS_PLANTUML,
    'baize:menu:online:tools:chuizi-tools': TOOLS_TOOLSHI,
    // cainiao（文档处理 + 在线编辑器）
    'baize:menu:online:cainiao:svg-editor': CAINIAO_SVG_EDITOR,
    'baize:menu:online:cainiao:draw-tool': CAINIAO_DRAW,
    'baize:menu:online:cainiao:office-tools': CAINIAO_OFFICE,
    'baize:menu:online:cainiao:table-generator': CAINIAO_TABLE,
    // encode（开发工具）
    'baize:menu:online:encode:csv-to-html': ENCODE_CSV_TO_HTML,
    'baize:menu:online:encode:sql-formatter': ENCODE_SQL_FORMATTER,
    'baize:menu:online:encode:fullwidth-halfwidth-converter': ENCODE_FULLWIDTH_HALFWIDTH,
    'baize:menu:online:encode:qrcode-generator': ENCODE_QRCODE_GENERATOR,
    'baize:menu:online:encode:qrcode-decoder': ENCODE_QRCODE_DECODER,
    'baize:menu:online:encode:encoding-converter': ENCODE_CONVERTER,
    // ide（在线编辑器）
    'baize:menu:online:ide:webide-online': IDE_CODEPEN,
    'baize:menu:online:ide:html-lang': IDE_CODEPEN_PEN,
    'baize:menu:online:ide:python-lang': IDE_PYTHON,
    'baize:menu:online:ide:c-lang': IDE_C,
    'baize:menu:online:ide:go-lang': IDE_GO,
    // dev（开发工具）
    'baize:menu:online:dev:pretty-qrcode-generator': DEV_QRCODEDESIGNER,
    'baize:menu:online:dev:qrcode-decoder-box3': ENCODE_QRCODE_DECODER,
    'baize:menu:online:dev:image-format-converter': DEV_IMG_CONVERT,
    'baize:menu:online:dev:linux-crontab': DEV_CRONTAB,
    'baize:menu:online:dev:jwt-decoder': DEV_JWT,
    // team（团队与资源）
    'baize:menu:online:team:taobao-fed': TEAM_TAOBAO_FED,
    'baize:menu:online:team:tmall-fe': TEAM_TMALL_FE,
    'baize:menu:online:team:thx-alimama-fe': TEAM_THX,
    'baize:menu:online:team:ali-nodejs-platform': TEAM_ALIYUN_NODEJS,
    'baize:menu:online:team:baidu-fex': TEAM_BAIDU_FEX,
    // cloud（云与部署）
    'baize:menu:online:cloud:aliyun': CLOUD_ALIYUN,
    'baize:menu:online:cloud:tencent-cloud': CLOUD_TENCENT,
    'baize:menu:online:cloud:huawei-cloud': CLOUD_HUAWEI,
    'baize:menu:online:cloud:tianyi-cloud': CLOUD_CTYUN,
    'baize:menu:online:cloud:jinshan-cloud': CLOUD_KSYUN
}

/** GitHub 菜单 5 项的 URL 回归快照（urls.ts 常量；菜单栏平铺） */
const GITHUB_URL_BY_ACTION_ID: Readonly<Record<string, string>> = {
    'baize:menu:github:it-tools': GITHUB_IT_TOOLS,
    'baize:menu:github:ghost-website': GITHUB_GHOST,
    'baize:menu:github:priospace': GITHUB_PRIOSPACE,
    'baize:menu:github:plane-project': GITHUB_PLANE,
    'baize:menu:github:openproject': GITHUB_OPENPROJECT
}

/** 递归收集菜单树中全部 menuAction（与渲染层投影顺序一致） */
function collectMenuActions(items: BaiZeMenuEntry[]): string[] {
    const actions: string[] = []
    for (const item of items) {
        if (item.menuAction) {
            actions.push(item.menuAction)
        }
        if (item.submenu) {
            actions.push(...collectMenuActions(item.submenu))
        }
    }
    return actions
}

/** 取默认配置中某菜单的全部条目（动作 id 即配置项 id） */
function collectItems(key: MenuBarConfigKey): MenuItemConfig[] {
    return DEFAULT_MENU_CONFIGS[key].groups.flatMap((group) => group.items)
}

/** 只读当前生成产物内容（用于幂等断言） */
function readDefaultFileContents(): Record<string, string> {
    const contents: Record<string, string> = {}
    for (const fileName of Object.values(MENU_CONFIG_FILE_NAMES)) {
        contents[fileName] = fs.readFileSync(path.join(DEFAULTS_DIR, fileName), 'utf-8')
    }
    return contents
}

describe('默认值真源：与渲染层投影/既有 URL 逐项一致', () => {
    it('在线菜单：6 组 59 项，组序/labelKey/id 与渲染层投影一致，URL 与既有常量/新增映射一致', () => {
        const config = DEFAULT_MENU_CONFIGS.online
        expect(config.groups.map((group) => group.id)).toEqual([
            'docs',
            'dev',
            'editor',
            'station',
            'team',
            'cloud'
        ])
        expect(config.groups.map((group) => group.items.length)).toEqual([8, 15, 16, 7, 6, 7])

        const onlineTop = menuMap.value.find((item) => item.labelKey === 'menu.online.label')
        expect(onlineTop?.submenu).toBeDefined()
        // 组序 + 组 labelKey：默认配置 ↔ 渲染层投影一致
        expect(config.groups.map((group) => group.labelKey)).toEqual(
            onlineTop!.submenu!.map((group) => group.labelKey)
        )
        // 条目 id 顺序：默认配置 ↔ 渲染层投影一致（59 项）
        const actions = collectMenuActions(onlineTop!.submenu!)
        expect(actions).toHaveLength(59)
        expect(config.groups.flatMap((group) => group.items.map((item) => item.id))).toEqual(
            actions
        )

        // URL 回归：既有 45 项对照 urls.ts 常量快照，新增 14 项对照 onlineSiteUrlMaps
        const expectedUrls: Record<string, string> = { ...LEGACY_ONLINE_URL_BY_ACTION_ID }
        for (const [group, sites] of Object.entries(onlineSiteUrlMaps)) {
            for (const [slug, url] of Object.entries(sites)) {
                expectedUrls[`baize:menu:online:${group}:${slug}`] = url
            }
        }
        expect(Object.keys(expectedUrls)).toHaveLength(59)
        for (const item of collectItems('online')) {
            expect(expectedUrls[item.id], `在线菜单 URL 缺失：${item.id}`).toBe(item.url)
        }
        expect(new Set(collectItems('online').map((item) => item.id)).size).toBe(59)
    })

    it('AI 导航：9 组 70 项，组序/labelKey/id 与渲染层投影一致，URL 与 aiMenuUrlMaps 一致', () => {
        const config = DEFAULT_MENU_CONFIGS['ai-nav']
        expect(config.groups.map((group) => group.id)).toEqual([
            'hot',
            'coding',
            'image',
            'writing',
            'office',
            'media',
            'agent',
            'model',
            'more'
        ])
        // 14 / 9 / 10 / 7 / 3 / 8 / 10 / 5 / 4 = 70
        expect(config.groups.map((group) => group.items.length)).toEqual([
            14, 9, 10, 7, 3, 8, 10, 5, 4
        ])

        const aiTop = menuMap.value.find((item) => item.labelKey === 'menu.ai.label')
        expect(aiTop?.submenu).toBeDefined()
        expect(config.groups.map((group) => group.labelKey)).toEqual(
            aiTop!.submenu!.map((group) => group.labelKey)
        )
        const actions = collectMenuActions(aiTop!.submenu!)
        expect(actions).toHaveLength(70)
        expect(config.groups.flatMap((group) => group.items.map((item) => item.id))).toEqual(
            actions
        )

        // URL 回归：aiMenuUrlMaps（默认值参考映射）↔ 默认配置逐项一致
        const expectedUrls: Record<string, string> = {}
        for (const [group, tools] of Object.entries(aiMenuUrlMaps)) {
            for (const [toolId, url] of Object.entries(tools)) {
                expectedUrls[`baize:menu:ai:${group}:${toolId}`] = url
            }
        }
        expect(Object.keys(expectedUrls)).toHaveLength(70)
        for (const item of collectItems('ai-nav')) {
            expect(expectedUrls[item.id], `AI 导航 URL 缺失：${item.id}`).toBe(item.url)
        }
        const urls = collectItems('ai-nav').map((item) => item.url)
        expect(new Set(urls).size).toBe(urls.length)
    })

    it('GitHub：1 个隐式分组 5 项（菜单栏平铺），URL 与 urls.ts 常量一致', () => {
        const config = DEFAULT_MENU_CONFIGS.github
        expect(config.groups).toHaveLength(1)
        expect(config.groups[0].id).toBe('github')
        expect(config.groups[0].items).toHaveLength(5)
        // URL 回归：5 项对照 urls.ts 常量快照
        for (const item of config.groups[0].items) {
            expect(GITHUB_URL_BY_ACTION_ID[item.id], `GitHub URL 缺失：${item.id}`).toBe(item.url)
        }
        // 渲染层 GitHub 为平铺结构（不渲染分组层），动作顺序与配置一致
        const githubTop = menuMap.value.find((item) => item.label === 'GitHub')
        expect(githubTop?.submenu).toHaveLength(5)
        expect(collectMenuActions(githubTop!.submenu!)).toEqual(
            config.groups[0].items.map((item) => item.id)
        )
    })

    it('配置键与文件名映射一一对应', () => {
        expect([...DEFAULT_MENU_CONFIG_KEYS]).toEqual(['online', 'ai-nav', 'github'])
        expect(Object.keys(MENU_CONFIG_FILE_NAMES).sort()).toEqual(
            [...DEFAULT_MENU_CONFIG_KEYS].sort()
        )
        expect(MENU_CONFIG_FILE_NAMES.online).toBe('online-menu-config.json')
        expect(MENU_CONFIG_FILE_NAMES['ai-nav']).toBe('ai-nav-menu-config.json')
        expect(MENU_CONFIG_FILE_NAMES.github).toBe('github-menu-config.json')
    })
})

describe('默认值真源：结构与安全约束', () => {
    it.each(DEFAULT_MENU_CONFIG_KEYS)('%s 配置满足上限/唯一性/label/URL 约束', (key) => {
        const config = DEFAULT_MENU_CONFIGS[key]
        expect(config.version).toBe(1)
        expect(config.groups.length).toBeLessThanOrEqual(MENU_CONFIG_MAX_GROUPS)
        const groupIds = config.groups.map((group) => group.id)
        expect(new Set(groupIds).size, '分组 id 应全局唯一').toBe(groupIds.length)
        let totalItems = 0
        for (const group of config.groups) {
            expect(group.items.length, `分组 ${group.id} 条目数`).toBeLessThanOrEqual(
                MENU_CONFIG_MAX_ITEMS_PER_GROUP
            )
            expect(Boolean(group.labelKey || group.label), '分组 labelKey/label 至少一个').toBe(
                true
            )
            expect((group.label ?? '').length).toBeLessThanOrEqual(MENU_CONFIG_MAX_LABEL_CHARS)
            const itemIds = group.items.map((item) => item.id)
            expect(new Set(itemIds).size, `分组 ${group.id} 条目 id 应唯一`).toBe(itemIds.length)
            for (const item of group.items) {
                expect(Boolean(item.labelKey || item.label), '条目 labelKey/label 至少一个').toBe(
                    true
                )
                expect((item.label ?? '').length).toBeLessThanOrEqual(MENU_CONFIG_MAX_LABEL_CHARS)
                expect(item.url.length).toBeLessThanOrEqual(MENU_CONFIG_MAX_URL_CHARS)
                // URL 仅 http/https，且存的是规范化后的 href（复用既有安全工具）
                expect(normalizeSafeExternalUrl(item.url), `不安全的 URL：${item.id}`).toBe(
                    item.url
                )
            }
            totalItems += group.items.length
        }
        expect(totalItems).toBeLessThanOrEqual(MENU_CONFIG_MAX_TOTAL_ITEMS)
    })

    it.each(DEFAULT_MENU_CONFIG_KEYS)('%s 默认值可通过主进程权威校验且规范化结果不变', (key) => {
        const normalized = normalizeMenuBarConfig(DEFAULT_MENU_CONFIGS[key])
        expect(normalized.ok, normalized.error).toBe(true)
        expect(normalized.warnings).toEqual([])
        expect(normalized.skipped).toBe(0)
        expect(normalized.config).toEqual(DEFAULT_MENU_CONFIGS[key])
    })
})

describe('构建产物：resources/config-defaults 与构建链接入', () => {
    it.each(DEFAULT_MENU_CONFIG_KEYS)('%s 生成 JSON 与真源深度相等', (key) => {
        const fileName = MENU_CONFIG_FILE_NAMES[key]
        const filePath = path.join(DEFAULTS_DIR, fileName)
        expect(fs.existsSync(filePath), `${fileName} 应已生成（2 空格缩进、末尾换行）`).toBe(true)
        const text = fs.readFileSync(filePath, 'utf-8')
        expect(text.endsWith('\n'), '生成产物应以换行结尾').toBe(true)
        expect(text).not.toContain('\r\n')
        expect(text).toBe(`${JSON.stringify(DEFAULT_MENU_CONFIGS[key], null, 2)}\n`)
        expect(JSON.parse(text)).toEqual(DEFAULT_MENU_CONFIGS[key])
    })

    it('生成器 --check 通过（产物与真源不一致时失败）', () => {
        const output = execFileSync(process.execPath, [GENERATOR_FILE, '--check'], {
            cwd: ROOT,
            encoding: 'utf8',
            timeout: 120_000
        })
        expect(output).toContain('默认菜单配置产物与真源一致')
    }, 120_000)

    it('生成器幂等：重复生成内容不变', () => {
        const before = readDefaultFileContents()
        execFileSync(process.execPath, [GENERATOR_FILE], {
            cwd: ROOT,
            encoding: 'utf8',
            timeout: 120_000
        })
        const after = readDefaultFileContents()
        expect(after).toEqual(before)
    }, 120_000)

    it('package.json 构建链均在 electron-vite build 前生成默认配置', () => {
        const packageJson = JSON.parse(
            fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8')
        ) as { scripts: Record<string, string> }
        const generate = 'npm run generate:default-menu-configs'
        const buildScripts = [
            'build',
            'build:win',
            'build:mac',
            'build:linux',
            'build:unpack',
            'verify:pack',
            'build:win:all',
            'build:win:portable',
            'build:win:zip',
            'build:win:nsis'
        ]
        for (const script of buildScripts) {
            expect(packageJson.scripts[script], `${script} 应存在`).toBeTruthy()
            expect(packageJson.scripts[script], `${script} 应包含 ${generate}`).toContain(generate)
            expect(
                packageJson.scripts[script].indexOf(generate),
                `${script} 应在 electron-vite build 之前生成`
            ).toBeLessThan(packageJson.scripts[script].indexOf('electron-vite build'))
        }
        expect(packageJson.scripts['generate:default-menu-configs']).toBe(
            'node build/generate/generate-default-menu-configs.mjs'
        )
    })

    it('electron-builder.yml 将默认配置目录打入 extraResources', () => {
        const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf-8')
        expect(yml).toContain("from: 'resources/config-defaults'")
        expect(yml).toContain("to: 'config-defaults'")
    })
})

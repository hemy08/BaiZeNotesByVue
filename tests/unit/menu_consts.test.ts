import { describe, it, expect } from 'vitest'
import { translate } from '../../src/shared/i18n'
import {
    CHANNEL_PLUGIN_TOOL_SHOW,
    DocsUrlMaps,
    DevUrlMaps,
    EditorUrlMaps,
    StationUrlMaps,
    TeamUrlMaps,
    CloudUrlMaps,
    GitHubUrlMaps,
    OnlineUrlMaps
} from '../../src/renderer/src/components/MenuBar/menu-consts'

// M3（结构优化收尾）：menu-consts.ts 原有 14 张 Plugin*Maps 插件菜单映射表已删除，
// 38 项插件菜单统一由 shared/constants/plugin-tools-manifest.ts 生成；插件菜单 ↔ 懒加载
// 注册表 ↔ i18n 的一致性断言见 tests/unit/plugin_tools_manifest.test.ts。
// 本文件只保留「在线工具用用途域映射表」与通道常量的结构断言。
//
// 1.5.7（用户需求）：在线菜单按用途域重构为 6 组（docs / dev / editor / station / team / cloud），
// 既有 45 个站点动作 id 全部保持不变（只调整归属映射表与 labelKey 命名空间）；
// 新增 14 个站点（文档处理 6 / 开发工具 2 / 在线编辑器 3 / 团队与资源 1 / 云与部署 2）。

// CMP-30：菜单常量数据只存 labelKey（menu 命名空间），渲染时由 MenuBar.vue 调 t(labelKey) 输出；
// 纯英文工具名保持原样 label。测试辅助：还原「渲染后文本」。
interface MenuLabelLike {
    label?: string
    labelKey?: string
}

function displayText(item: MenuLabelLike, locale: 'zh-CN' | 'en-US' = 'zh-CN'): string {
    return item.labelKey ? translate(item.labelKey, locale) : (item.label ?? '')
}

// 汇总各在线工具映射表，用于统一的结构校验。
// 2026-11-19 重构：映射项已删除死数据 url 字段（渲染层只消费 id/labelKey，
// URL 真源在 shared/constants/urls.ts 与主进程 menu-tools.ts，由主进程按 id 命中）。
const urlMaps: Array<{
    name: string
    /** labelKey 命名空间前缀（既有动作 id 的分组段可能仍是 tools/cainiao/encode/ide） */
    labelPrefix: string
    table: Array<MenuLabelLike & { id: string }>
}> = [
    { name: 'DocsUrlMaps', labelPrefix: 'menu.online.docs.', table: DocsUrlMaps },
    { name: 'DevUrlMaps', labelPrefix: 'menu.online.dev.', table: DevUrlMaps },
    { name: 'EditorUrlMaps', labelPrefix: 'menu.online.editor.', table: EditorUrlMaps },
    { name: 'StationUrlMaps', labelPrefix: 'menu.online.station.', table: StationUrlMaps },
    { name: 'TeamUrlMaps', labelPrefix: 'menu.online.team.', table: TeamUrlMaps },
    { name: 'CloudUrlMaps', labelPrefix: 'menu.online.cloud.', table: CloudUrlMaps },
    { name: 'GitHubUrlMaps', labelPrefix: 'menu.github.', table: GitHubUrlMaps }
]

// 1.5.7 重构前既有的 45 个动作 id（逐字锁定，防止重构误改 id 导致主进程 URL 映射回归）。
const LEGACY_ONLINE_ACTION_IDS = [
    // tools（综合工具站 + 开发工具 + 在线编辑器）
    'baize:menu:online:tools:cainiao-tools',
    'baize:menu:online:tools:w3cschool-tools',
    'baize:menu:online:tools:baibaoxiang',
    'baize:menu:online:tools:toolfk',
    'baize:menu:online:tools:json-bejson',
    'baize:menu:online:tools:67tool',
    'baize:menu:online:tools:toollu',
    'baize:menu:online:tools:sojson-parser',
    'baize:menu:online:tools:latex-editor',
    'baize:menu:online:tools:mermaid-editor',
    'baize:menu:online:tools:planttext-editor',
    'baize:menu:online:tools:mindmap-tool',
    'baize:menu:online:tools:diagrams-tool',
    'baize:menu:online:tools:plantuml-server',
    'baize:menu:online:tools:chuizi-tools',
    // cainiao（文档处理 + 在线编辑器）
    'baize:menu:online:cainiao:svg-editor',
    'baize:menu:online:cainiao:draw-tool',
    'baize:menu:online:cainiao:office-tools',
    'baize:menu:online:cainiao:table-generator',
    // encode（开发工具）
    'baize:menu:online:encode:csv-to-html',
    'baize:menu:online:encode:sql-formatter',
    'baize:menu:online:encode:fullwidth-halfwidth-converter',
    'baize:menu:online:encode:qrcode-generator',
    'baize:menu:online:encode:qrcode-decoder',
    'baize:menu:online:encode:encoding-converter',
    // ide（在线编辑器）
    'baize:menu:online:ide:webide-online',
    'baize:menu:online:ide:html-lang',
    'baize:menu:online:ide:python-lang',
    'baize:menu:online:ide:c-lang',
    'baize:menu:online:ide:go-lang',
    // dev（开发工具）
    'baize:menu:online:dev:pretty-qrcode-generator',
    'baize:menu:online:dev:qrcode-decoder-box3',
    'baize:menu:online:dev:image-format-converter',
    'baize:menu:online:dev:linux-crontab',
    'baize:menu:online:dev:jwt-decoder',
    // team（团队与资源）
    'baize:menu:online:team:taobao-fed',
    'baize:menu:online:team:tmall-fe',
    'baize:menu:online:team:thx-alimama-fe',
    'baize:menu:online:team:ali-nodejs-platform',
    'baize:menu:online:team:baidu-fex',
    // cloud（云与部署）
    'baize:menu:online:cloud:aliyun',
    'baize:menu:online:cloud:tencent-cloud',
    'baize:menu:online:cloud:huawei-cloud',
    'baize:menu:online:cloud:tianyi-cloud',
    'baize:menu:online:cloud:jinshan-cloud'
]

// 1.5.7 新增的 14 个站点动作 id（按用途域）。
const NEW_SITE_ACTION_IDS = [
    'baize:menu:online:docs:docsmall',
    'baize:menu:online:docs:ilovepdf',
    'baize:menu:online:docs:smallpdf',
    'baize:menu:online:docs:pdf24',
    'baize:menu:online:docs:tinypng',
    'baize:menu:online:docs:cloudconvert',
    'baize:menu:online:dev:json-cn',
    'baize:menu:online:dev:regex101',
    'baize:menu:online:editor:excalidraw',
    'baize:menu:online:editor:drawio',
    'baize:menu:online:editor:codesandbox',
    'baize:menu:online:team:aotu',
    'baize:menu:online:cloud:baidu-cloud',
    'baize:menu:online:cloud:volcengine'
]

describe('menu-consts', () => {
    describe('CHANNEL_PLUGIN_TOOL_SHOW', () => {
        it('should be plugin-tools-show', () => {
            expect(CHANNEL_PLUGIN_TOOL_SHOW).toBe('plugin-tools-show')
        })
    })

    describe('url maps', () => {
        for (const { name, labelPrefix, table } of urlMaps) {
            it(`${name} should not be empty and keep fields complete`, () => {
                expect(table.length).toBeGreaterThan(0)
                for (const item of table) {
                    expect(item.id.length).toBeGreaterThan(0)
                    // CMP-30：可见文案改为 labelKey（可解析到中英文），英文工具名保留 label
                    expect(displayText(item).length).toBeGreaterThan(0)
                    if (item.labelKey) {
                        expect(translate(item.labelKey, 'en-US')).not.toBe(item.labelKey)
                    } else {
                        expect(item.label).not.toMatch(/[\u4e00-\u9fff]/)
                    }
                    // 2026-11-19 重构：渲染层菜单项不得再携带 url 死数据
                    // （URL 单一真源在 shared/constants/urls.ts，由主进程命中）
                    expect('url' in item).toBe(false)
                }
            })

            it(`${name} should keep ids unique`, () => {
                const ids = table.map((item) => item.id)
                expect(new Set(ids).size).toBe(ids.length)
            })

            it(`${name} labelKey 前缀应与用途域一致（品牌 label 豁免）`, () => {
                for (const item of table) {
                    if (!item.labelKey) {
                        continue
                    }
                    expect(item.labelKey.startsWith(labelPrefix)).toBe(true)
                }
            })
        }
    })

    it('OnlineUrlMaps should merge all seven url maps', () => {
        const total = urlMaps.reduce((sum, { table }) => sum + table.length, 0)
        expect(OnlineUrlMaps.length).toBe(total)
        // 45 个既有站点 + 14 个新增站点 + 5 个 GitHub 条目 = 64
        expect(OnlineUrlMaps.length).toBe(64)
    })

    it('OnlineUrlMaps should keep merged ids unique', () => {
        const ids = OnlineUrlMaps.map((item) => item.id)
        expect(new Set(ids).size).toBe(ids.length)
    })

    it('six online purpose-domain maps should keep expected sizes', () => {
        expect(DocsUrlMaps).toHaveLength(8)
        expect(DevUrlMaps).toHaveLength(15)
        expect(EditorUrlMaps).toHaveLength(16)
        expect(StationUrlMaps).toHaveLength(7)
        expect(TeamUrlMaps).toHaveLength(6)
        // 45 个既有站点 = 8 + 15 + 16 + 7 + 6 + 7 - 14（新增）
        expect(
            DocsUrlMaps.length +
                DevUrlMaps.length +
                EditorUrlMaps.length +
                StationUrlMaps.length +
                TeamUrlMaps.length +
                CloudUrlMaps.length -
                NEW_SITE_ACTION_IDS.length
        ).toBe(45)
    })

    it('should keep every legacy (1.5.7 前) online action id unchanged', () => {
        const ids = new Set(OnlineUrlMaps.map((item) => item.id))
        expect(LEGACY_ONLINE_ACTION_IDS).toHaveLength(45)
        for (const id of LEGACY_ONLINE_ACTION_IDS) {
            expect(ids.has(id), `既有动作 id 不得变更/删除：${id}`).toBe(true)
        }
    })

    it('should add exactly the fourteen new sites with expected labelKeys', () => {
        const byId = (id: string) => OnlineUrlMaps.find((item) => item.id === id)
        expect(NEW_SITE_ACTION_IDS).toHaveLength(14)
        for (const id of NEW_SITE_ACTION_IDS) {
            expect(byId(id), `新增站点缺失：${id}`).toBeDefined()
        }
        // 新增站点 labelKey 前缀与用途域一致
        expect(byId('baize:menu:online:docs:docsmall')?.labelKey).toBe('menu.online.docs.docsmall')
        expect(byId('baize:menu:online:dev:json-cn')?.labelKey).toBe('menu.online.dev.jsonCn')
        expect(byId('baize:menu:online:editor:codesandbox')?.labelKey).toBe(
            'menu.online.editor.codesandbox'
        )
        expect(byId('baize:menu:online:team:aotu')?.labelKey).toBe('menu.online.team.aotu')
        expect(byId('baize:menu:online:cloud:volcengine')?.labelKey).toBe(
            'menu.online.cloud.volcengine'
        )
        // 品牌名不翻译（中英同文），docsmall 使用中文名「小文档」
        expect(displayText(byId('baize:menu:online:docs:docsmall')!)).toBe('小文档')
        expect(displayText(byId('baize:menu:online:docs:docsmall')!, 'en-US')).toBe('docsmall')
        for (const id of [
            'baize:menu:online:docs:ilovepdf',
            'baize:menu:online:docs:cloudconvert',
            'baize:menu:online:dev:regex101',
            'baize:menu:online:editor:excalidraw',
            'baize:menu:online:editor:drawio'
        ]) {
            expect(displayText(byId(id)!)).toBe(displayText(byId(id)!, 'en-US'))
        }
    })

    it('should sample key online tools', () => {
        const byId = (id: string) => OnlineUrlMaps.find((item) => item.id === id)
        // URL 字段已删除（真源在 shared/constants/urls.ts、主进程 menu-tools.ts 消费），
        // 渲染层菜单只保留 id + labelKey；此处锁死代表性条目的 id 与 i18n 键。
        expect(byId('baize:menu:online:tools:cainiao-tools')?.labelKey).toBe(
            'menu.online.station.cainiaoTools'
        )
        expect(byId('baize:menu:online:cainiao:svg-editor')?.labelKey).toBe(
            'menu.online.editor.svgEditor'
        )
        expect(byId('baize:menu:online:cloud:aliyun')?.labelKey).toBe('menu.online.cloud.aliyun')
        // 中文工具名经 labelKey 还原为原文案；英文工具名原样展示
        expect(displayText(byId('baize:menu:online:tools:cainiao-tools')!)).toBe('菜鸟工具')
        expect(displayText(byId('baize:menu:online:tools:toolfk')!)).toBe('ToolFK')
    })

    // FE-28：此前硬编码的菜单 label 全部改走 menu 命名空间 labelKey，
    // 中英词典可解析；品牌名保留原文（中英同文）。
    describe('FE-28 i18n 硬编码标签收口', () => {
        it('ToolFK / Linux Crontab 改走 labelKey（ToolFK 品牌名中英同文）', () => {
            const byId = (id: string) => OnlineUrlMaps.find((item) => item.id === id)!
            expect(byId('baize:menu:online:tools:toolfk').labelKey).toBe(
                'menu.online.station.toolfk'
            )
            expect(displayText(byId('baize:menu:online:tools:toolfk'), 'zh-CN')).toBe('ToolFK')
            expect(displayText(byId('baize:menu:online:tools:toolfk'), 'en-US')).toBe('ToolFK')
            expect(byId('baize:menu:online:dev:linux-crontab').labelKey).toBe(
                'menu.online.dev.linuxCrontab'
            )
            expect(displayText(byId('baize:menu:online:dev:linux-crontab'), 'zh-CN')).toBe(
                'Linux 定时任务'
            )
            expect(displayText(byId('baize:menu:online:dev:linux-crontab'), 'en-US')).toBe(
                'Linux Crontab'
            )
        })

        it('保留原文的品牌名仍只使用 label 且不含中文', () => {
            const byId = (id: string): MenuLabelLike =>
                OnlineUrlMaps.find((item) => item.id === id)!
            for (const id of [
                'baize:menu:online:ide:webide-online',
                'baize:menu:online:team:thx-alimama-fe'
            ]) {
                const item = byId(id)
                expect(item.labelKey).toBeUndefined()
                expect(item.label).not.toMatch(/[\u4e00-\u9fff]/)
            }
        })
    })
})

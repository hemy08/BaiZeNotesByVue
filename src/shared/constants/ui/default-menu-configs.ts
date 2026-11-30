/**
 * 1.5.7 新功能：在线 / AI 导航 / GitHub 三个菜单的默认配置（唯一真源）
 *
 * ## 定位
 * 本文件是三个可配置菜单的「默认值唯一真源」：
 * 1. 构建脚本 `build/generate/generate-default-menu-configs.mjs` 读取本文件，生成安装包内的
 *    `resources/config-defaults/{online,ai-nav,github}-menu-config.json`（electron-builder
 *    extraResources 映射到 `process.resourcesPath/config-defaults`）；
 * 2. 主进程 `src/main/config/menu-config-store.ts` 首次启动时把默认配置复制到
 *    `~/.baizenotes/config/<key>-menu-config.json`；用户文件缺失/损坏时回退本文件；
 * 3. 批次 B 起渲染层菜单改为消费该配置（本批不改动现有硬编码菜单数据）。
 *
 * ## 数据来源（逐项与现状一致，由 tests/unit/menu/menu-config-defaults.test.ts 守护）
 * - 在线（6 组 59 项）：`src/renderer/src/components/MenuBar/menu-consts.ts` 的 6 张用途域
 *   映射表（docs / dev / editor / station / team / cloud）提供 id/labelKey/顺序；
 *   URL 来自主进程 `src/main/ipc/menu/menu-tools.ts` 的 onlineSiteUrlMaps 与
 *   `src/shared/constants/app/urls.ts`（既有 45 个站点），以 OpenOnlineWebPage 末跳地址为准；
 * - AI 导航（9 组 70 项）：`src/renderer/src/components/MenuBar/menu-config.ts` 的
 *   aiMenuGroups（labelKey/顺序）+ `src/main/ipc/menu/menu-tools.ts` 的 aiMenuUrlMaps（URL）；
 * - GitHub（1 个隐式分组 5 项）：`menu-consts.ts` 的 GitHubUrlMaps（labelKey/顺序）+
 *   `menu-tools.ts` 的 githubMenuHandlers（URL）。GitHub 菜单在导航栏中为平铺结构、
 *   不显示分组标题，这里用单一隐式分组承载（批次 B 渲染时单分组直接平铺条目）。
 *
 * ## 约束
 * - 本文件只放纯数据与类型，不 import 任何模块（shared 层纯数据硬门禁）；
 * - id 即菜单动作 id（`baize:menu:<域>:...`）；内置项用 labelKey（i18n 中英切换），
 *   品牌名用 label 原文（不翻译），与现有渲染层菜单数据逐字一致；
 * - order 为 1-based 展示顺序（数组顺序与 order 一致，避免消费方歧义）。
 */

/** 可配置菜单键（与配置文件 <key>-menu-config.json 一一对应） */
export type MenuBarConfigKey = 'online' | 'ai-nav' | 'github'

/** 菜单配置键的运行时白名单（供主进程校验 IPC 入参；顺序即默认文件产出顺序） */
export const DEFAULT_MENU_CONFIG_KEYS: readonly MenuBarConfigKey[] = ['online', 'ai-nav', 'github']

/**
 * 菜单键 → 配置文件名（唯一真源：构建脚本产物名、用户配置目录文件名、
 * 导出/导入默认文件名共用；主进程只允许这三个固定文件名，不接受外部路径）。
 */
export const MENU_CONFIG_FILE_NAMES: Readonly<Record<MenuBarConfigKey, string>> = {
    online: 'online-menu-config.json',
    'ai-nav': 'ai-nav-menu-config.json',
    github: 'github-menu-config.json'
}

/** 单个菜单条目配置 */
export interface MenuItemConfig {
    /** 条目唯一 id（组内唯一；内置项即菜单动作 id） */
    id: string
    /** 内置默认项的 i18n 键（labelKey 与 label 至少存在一个） */
    labelKey?: string
    /** 自定义项/品牌名的原文文案（不翻译；labelKey 与 label 至少存在一个） */
    label?: string
    /** 跳转地址（主进程校验仅允许 http/https） */
    url: string
    /** 是否启用（缺省 true） */
    enabled?: boolean
    /** 展示顺序（1-based；缺省按数组顺序） */
    order?: number
}

/** 单个菜单分组配置 */
export interface MenuGroupConfig {
    /** 分组 id（全局唯一） */
    id: string
    /** 内置分组的 i18n 键（labelKey 与 label 至少存在一个） */
    labelKey?: string
    /** 自定义分组/品牌名原文（不翻译） */
    label?: string
    /** 展示顺序（1-based；缺省按数组顺序） */
    order?: number
    /** 分组内条目（≤100） */
    items: MenuItemConfig[]
}

/** 单个菜单的完整配置（三份配置文件统一 schema） */
export interface MenuBarConfig {
    /** 配置结构版本（当前仅 1；版本不符按脏文件回退默认） */
    version: 1
    /**
     * 可选「合并新增默认站点」开关（缺省 false）：
     * true 时保存会把默认配置里缺失的组/条目按原顺序追加（id 冲突以用户配置为准）。
     */
    mergeDefaults?: boolean
    /** 分组列表（≤20 组、总条目 ≤500） */
    groups: MenuGroupConfig[]
}

/** 在线菜单默认配置（6 组 59 项；URL 与末跳 OpenOnlineWebPage 一致） */
const onlineMenuDefault: MenuBarConfig = {
    version: 1,
    mergeDefaults: false,
    groups: [
        {
            id: 'docs',
            labelKey: 'menu.online.group.docs',
            order: 1,
            items: [
                {
                    id: 'baize:menu:online:docs:docsmall',
                    labelKey: 'menu.online.docs.docsmall',
                    url: 'https://docsmall.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:online:docs:ilovepdf',
                    labelKey: 'menu.online.docs.ilovepdf',
                    url: 'https://www.ilovepdf.com/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:docs:smallpdf',
                    labelKey: 'menu.online.docs.smallpdf',
                    url: 'https://smallpdf.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:online:docs:pdf24',
                    labelKey: 'menu.online.docs.pdf24',
                    url: 'https://tools.pdf24.org/',
                    order: 4
                },
                {
                    id: 'baize:menu:online:docs:tinypng',
                    labelKey: 'menu.online.docs.tinypng',
                    url: 'https://tinypng.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:online:docs:cloudconvert',
                    labelKey: 'menu.online.docs.cloudconvert',
                    url: 'https://cloudconvert.com/',
                    order: 6
                },
                {
                    id: 'baize:menu:online:cainiao:office-tools',
                    labelKey: 'menu.online.docs.officeTools',
                    url: 'https://www.jyshare.com/office/',
                    order: 7
                },
                {
                    id: 'baize:menu:online:cainiao:table-generator',
                    labelKey: 'menu.online.docs.tableGenerator',
                    url: 'https://www.jyshare.com/front-end/7688/',
                    order: 8
                }
            ]
        },
        {
            id: 'dev',
            labelKey: 'menu.online.group.dev',
            order: 2,
            items: [
                {
                    id: 'baize:menu:online:tools:json-bejson',
                    labelKey: 'menu.online.dev.bejson',
                    url: 'https://www.bejson.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:online:tools:sojson-parser',
                    labelKey: 'menu.online.dev.sojson',
                    url: 'https://www.sojson.com/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:dev:json-cn',
                    labelKey: 'menu.online.dev.jsonCn',
                    url: 'https://www.json.cn/',
                    order: 3
                },
                {
                    id: 'baize:menu:online:dev:regex101',
                    labelKey: 'menu.online.dev.regex101',
                    url: 'https://regex101.com/',
                    order: 4
                },
                {
                    id: 'baize:menu:online:encode:encoding-converter',
                    labelKey: 'menu.online.dev.encodingConverter',
                    url: 'https://www.branah.com/encoding',
                    order: 5
                },
                {
                    id: 'baize:menu:online:encode:sql-formatter',
                    labelKey: 'menu.online.dev.sqlFormatter',
                    url: 'https://www.w3cschool.cn/tools/index?name=sql_formatter',
                    order: 6
                },
                {
                    id: 'baize:menu:online:encode:csv-to-html',
                    labelKey: 'menu.online.dev.csvToHtml',
                    url: 'https://www.w3cschool.cn/tools/index?name=csv2tb',
                    order: 7
                },
                {
                    id: 'baize:menu:online:encode:fullwidth-halfwidth-converter',
                    labelKey: 'menu.online.dev.fullwidthHalfwidth',
                    url: 'https://www.w3cschool.cn/tools/index?name=fullhalfcode',
                    order: 8
                },
                {
                    id: 'baize:menu:online:dev:jwt-decoder',
                    labelKey: 'menu.online.dev.jwtDecoder',
                    url: 'https://tool.box3.cn/jwt.html',
                    order: 9
                },
                {
                    id: 'baize:menu:online:dev:linux-crontab',
                    labelKey: 'menu.online.dev.linuxCrontab',
                    url: 'https://tool.box3.cn/crontab.html',
                    order: 10
                },
                {
                    id: 'baize:menu:online:dev:image-format-converter',
                    labelKey: 'menu.online.dev.imageFormatConverter',
                    url: 'https://www.box3.cn/tool/img/convert.html',
                    order: 11
                },
                {
                    id: 'baize:menu:online:dev:pretty-qrcode-generator',
                    labelKey: 'menu.online.dev.prettyQrcode',
                    url: 'https://www.seventhqueen.com/product/qrdesigner',
                    order: 12
                },
                {
                    id: 'baize:menu:online:dev:qrcode-decoder-box3',
                    labelKey: 'menu.online.dev.qrcodeDecoderBox3',
                    url: 'https://www.box3.cn/tool/qrcode/decode.html',
                    order: 13
                },
                {
                    id: 'baize:menu:online:encode:qrcode-generator',
                    labelKey: 'menu.online.dev.qrcodeGenerator',
                    url: 'https://cli.im/',
                    order: 14
                },
                {
                    id: 'baize:menu:online:encode:qrcode-decoder',
                    labelKey: 'menu.online.dev.qrcodeDecoder',
                    url: 'https://www.box3.cn/tool/qrcode/decode.html',
                    order: 15
                }
            ]
        },
        {
            id: 'editor',
            labelKey: 'menu.online.group.editor',
            order: 3,
            items: [
                {
                    id: 'baize:menu:online:tools:latex-editor',
                    labelKey: 'menu.online.editor.latexEditor',
                    url: 'https://www.latex-project.org/',
                    order: 1
                },
                {
                    id: 'baize:menu:online:tools:mermaid-editor',
                    labelKey: 'menu.online.editor.mermaidEditor',
                    url: 'https://mermaid.live/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:tools:planttext-editor',
                    labelKey: 'menu.online.editor.planttextEditor',
                    url: 'https://www.planttext.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:online:tools:plantuml-server',
                    labelKey: 'menu.online.editor.plantumlServer',
                    url: 'https://www.plantuml.com/plantuml',
                    order: 4
                },
                {
                    id: 'baize:menu:online:tools:mindmap-tool',
                    labelKey: 'menu.online.editor.mindmapTool',
                    url: 'https://www.mindmapmaker.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:online:tools:diagrams-tool',
                    labelKey: 'menu.online.editor.diagramsTool',
                    url: 'https://www.diagrams.net/',
                    order: 6
                },
                {
                    id: 'baize:menu:online:cainiao:svg-editor',
                    labelKey: 'menu.online.editor.svgEditor',
                    url: 'https://www.jyshare.com/more/svgeditor/',
                    order: 7
                },
                {
                    id: 'baize:menu:online:cainiao:draw-tool',
                    labelKey: 'menu.online.editor.drawTool',
                    url: 'https://www.jyshare.com/more/shapefly-diagram/',
                    order: 8
                },
                {
                    id: 'baize:menu:online:ide:webide-online',
                    label: 'WebIDE Online',
                    url: 'https://codepen.io/',
                    order: 9
                },
                {
                    id: 'baize:menu:online:ide:html-lang',
                    labelKey: 'menu.online.editor.html',
                    url: 'https://codepen.io/pen/',
                    order: 10
                },
                {
                    id: 'baize:menu:online:ide:python-lang',
                    labelKey: 'menu.online.editor.python',
                    url: 'https://www.mycompiler.io/new/python',
                    order: 11
                },
                {
                    id: 'baize:menu:online:ide:c-lang',
                    labelKey: 'menu.online.editor.c',
                    url: 'https://www.mycompiler.io/new/c',
                    order: 12
                },
                {
                    id: 'baize:menu:online:ide:go-lang',
                    labelKey: 'menu.online.editor.go',
                    url: 'https://www.mycompiler.io/new/go',
                    order: 13
                },
                {
                    id: 'baize:menu:online:editor:excalidraw',
                    labelKey: 'menu.online.editor.excalidraw',
                    url: 'https://excalidraw.com/',
                    order: 14
                },
                {
                    id: 'baize:menu:online:editor:drawio',
                    labelKey: 'menu.online.editor.drawio',
                    url: 'https://app.diagrams.net/',
                    order: 15
                },
                {
                    id: 'baize:menu:online:editor:codesandbox',
                    labelKey: 'menu.online.editor.codesandbox',
                    url: 'https://codesandbox.io/',
                    order: 16
                }
            ]
        },
        {
            id: 'station',
            labelKey: 'menu.online.group.station',
            order: 4,
            items: [
                {
                    id: 'baize:menu:online:tools:cainiao-tools',
                    labelKey: 'menu.online.station.cainiaoTools',
                    url: 'https://www.jyshare.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:online:tools:w3cschool-tools',
                    labelKey: 'menu.online.station.w3cschoolTools',
                    url: 'https://www.w3cschool.cn/tools/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:tools:baibaoxiang',
                    labelKey: 'menu.online.station.baibaoxiang',
                    url: 'https://www.toolnb.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:online:tools:toolfk',
                    labelKey: 'menu.online.station.toolfk',
                    url: 'https://www.toolfk.com/',
                    order: 4
                },
                {
                    id: 'baize:menu:online:tools:67tool',
                    labelKey: 'menu.online.station.tool67',
                    url: 'http://www.67tool.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:online:tools:toollu',
                    labelKey: 'menu.online.station.toollu',
                    url: 'http://www.toollu.com/',
                    order: 6
                },
                {
                    id: 'baize:menu:online:tools:chuizi-tools',
                    labelKey: 'menu.online.station.chuiziTools',
                    url: 'http://www.toolshi.com/',
                    order: 7
                }
            ]
        },
        {
            id: 'team',
            labelKey: 'menu.online.group.team',
            order: 5,
            items: [
                {
                    id: 'baize:menu:online:team:taobao-fed',
                    labelKey: 'menu.online.team.taobaoFed',
                    url: 'https://fed.taobao.org/',
                    order: 1
                },
                {
                    id: 'baize:menu:online:team:tmall-fe',
                    labelKey: 'menu.online.team.tmallFe',
                    url: 'https://tmallfe.github.io/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:team:thx-alimama-fe',
                    label: 'THX from Alimama FE',
                    url: 'https://thx.github.io/',
                    order: 3
                },
                {
                    id: 'baize:menu:online:team:ali-nodejs-platform',
                    labelKey: 'menu.online.team.aliNodejs',
                    url: 'https://www.aliyun.com/product/nodejs',
                    order: 4
                },
                {
                    id: 'baize:menu:online:team:baidu-fex',
                    labelKey: 'menu.online.team.baiduFex',
                    url: 'https://fex-team.github.io/',
                    order: 5
                },
                {
                    id: 'baize:menu:online:team:aotu',
                    labelKey: 'menu.online.team.aotu',
                    url: 'https://aotu.io/',
                    order: 6
                }
            ]
        },
        {
            id: 'cloud',
            labelKey: 'menu.online.group.cloud',
            order: 6,
            items: [
                {
                    id: 'baize:menu:online:cloud:aliyun',
                    labelKey: 'menu.online.cloud.aliyun',
                    url: 'https://www.aliyun.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:online:cloud:tencent-cloud',
                    labelKey: 'menu.online.cloud.tencent',
                    url: 'https://cloud.tencent.com/',
                    order: 2
                },
                {
                    id: 'baize:menu:online:cloud:huawei-cloud',
                    labelKey: 'menu.online.cloud.huawei',
                    url: 'https://activity.huaweicloud.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:online:cloud:tianyi-cloud',
                    labelKey: 'menu.online.cloud.tianyi',
                    url: 'https://www.ctyun.cn/',
                    order: 4
                },
                {
                    id: 'baize:menu:online:cloud:jinshan-cloud',
                    labelKey: 'menu.online.cloud.jinshan',
                    url: 'https://www.ksyun.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:online:cloud:baidu-cloud',
                    labelKey: 'menu.online.cloud.baiduCloud',
                    url: 'https://cloud.baidu.com/',
                    order: 6
                },
                {
                    id: 'baize:menu:online:cloud:volcengine',
                    labelKey: 'menu.online.cloud.volcengine',
                    url: 'https://www.volcengine.com/',
                    order: 7
                }
            ]
        }
    ]
}

/** AI 导航菜单默认配置（9 组 70 项；URL 与末跳 OpenOnlineWebPage 一致） */
const aiNavMenuDefault: MenuBarConfig = {
    version: 1,
    mergeDefaults: false,
    groups: [
        {
            id: 'hot',
            labelKey: 'menu.ai.group.hot',
            order: 1,
            items: [
                {
                    id: 'baize:menu:ai:hot:chatgpt',
                    labelKey: 'menu.ai.hot.chatgpt',
                    url: 'https://chat.openai.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:hot:deepseek',
                    labelKey: 'menu.ai.hot.deepseek',
                    url: 'https://www.deepseek.com/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:hot:doubao',
                    labelKey: 'menu.ai.hot.doubao',
                    url: 'https://www.doubao.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:hot:kimi',
                    labelKey: 'menu.ai.hot.kimi',
                    url: 'https://www.kimi.com/',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:hot:tongyi',
                    labelKey: 'menu.ai.hot.tongyi',
                    url: 'https://www.tongyi.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:ai:hot:wenxin',
                    labelKey: 'menu.ai.hot.wenxin',
                    url: 'https://yiyan.baidu.com/',
                    order: 6
                },
                {
                    id: 'baize:menu:ai:hot:yuanbao',
                    labelKey: 'menu.ai.hot.yuanbao',
                    url: 'https://yuanbao.tencent.com/',
                    order: 7
                },
                {
                    id: 'baize:menu:ai:hot:claude',
                    labelKey: 'menu.ai.hot.claude',
                    url: 'https://claude.ai/',
                    order: 8
                },
                {
                    id: 'baize:menu:ai:hot:gemini',
                    labelKey: 'menu.ai.hot.gemini',
                    url: 'https://gemini.google.com/',
                    order: 9
                },
                {
                    id: 'baize:menu:ai:hot:grok',
                    labelKey: 'menu.ai.hot.grok',
                    url: 'https://grok.com/',
                    order: 10
                },
                {
                    id: 'baize:menu:ai:hot:copilot',
                    labelKey: 'menu.ai.hot.copilot',
                    url: 'https://copilot.microsoft.com/',
                    order: 11
                },
                {
                    id: 'baize:menu:ai:hot:perplexity',
                    labelKey: 'menu.ai.hot.perplexity',
                    url: 'https://www.perplexity.ai/',
                    order: 12
                },
                {
                    id: 'baize:menu:ai:hot:chatglm',
                    labelKey: 'menu.ai.hot.chatglm',
                    url: 'https://chatglm.cn/',
                    order: 13
                },
                {
                    id: 'baize:menu:ai:hot:tiangong',
                    labelKey: 'menu.ai.hot.tiangong',
                    url: 'https://www.tiangong.cn/',
                    order: 14
                }
            ]
        },
        {
            id: 'coding',
            labelKey: 'menu.ai.group.coding',
            order: 2,
            items: [
                {
                    id: 'baize:menu:ai:coding:cursor',
                    labelKey: 'menu.ai.coding.cursor',
                    url: 'https://www.cursor.so/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:coding:trae',
                    labelKey: 'menu.ai.coding.trae',
                    url: 'https://www.trae.cn/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:coding:qoder',
                    labelKey: 'menu.ai.coding.qoder',
                    url: 'https://qoder.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:coding:github-copilot',
                    labelKey: 'menu.ai.coding.githubCopilot',
                    url: 'https://github.com/features/copilot',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:coding:opencode',
                    labelKey: 'menu.ai.coding.opencode',
                    url: 'https://opencode.ai/',
                    order: 5
                },
                {
                    id: 'baize:menu:ai:coding:google-ai-studio',
                    labelKey: 'menu.ai.coding.googleAiStudio',
                    url: 'https://aistudio.google.com/',
                    order: 6
                },
                {
                    id: 'baize:menu:ai:coding:coding-plan',
                    labelKey: 'menu.ai.coding.codingPlan',
                    url: 'https://www.volcengine.com/activity/codingplan',
                    order: 7
                },
                {
                    id: 'baize:menu:ai:coding:zcode',
                    labelKey: 'menu.ai.coding.zcode',
                    url: 'https://zcode.z.ai/',
                    order: 8
                },
                {
                    id: 'baize:menu:ai:coding:deepseek-harness',
                    labelKey: 'menu.ai.coding.deepseekHarness',
                    url: 'https://www.deepseek.com/harness',
                    order: 9
                }
            ]
        },
        {
            id: 'image',
            labelKey: 'menu.ai.group.image',
            order: 3,
            items: [
                {
                    id: 'baize:menu:ai:image:midjourney',
                    labelKey: 'menu.ai.image.midjourney',
                    url: 'https://www.midjourney.com/home',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:image:stable-diffusion',
                    labelKey: 'menu.ai.image.stableDiffusion',
                    url: 'https://stability.ai/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:image:leonardo',
                    labelKey: 'menu.ai.image.leonardo',
                    url: 'https://leonardo.ai/',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:image:adobe-firefly',
                    labelKey: 'menu.ai.image.adobeFirefly',
                    url: 'https://firefly.adobe.com/',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:image:runway',
                    labelKey: 'menu.ai.image.runway',
                    url: 'https://runwayml.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:ai:image:canva',
                    labelKey: 'menu.ai.image.canva',
                    url: 'https://www.canva.com/',
                    order: 6
                },
                {
                    id: 'baize:menu:ai:image:figma',
                    labelKey: 'menu.ai.image.figma',
                    url: 'https://www.figma.com/',
                    order: 7
                },
                {
                    id: 'baize:menu:ai:image:remove-bg',
                    labelKey: 'menu.ai.image.removeBg',
                    url: 'https://www.remove.bg/',
                    order: 8
                },
                {
                    id: 'baize:menu:ai:image:clipdrop',
                    labelKey: 'menu.ai.image.clipdrop',
                    url: 'https://clipdrop.co/',
                    order: 9
                },
                {
                    id: 'baize:menu:ai:image:civitai',
                    labelKey: 'menu.ai.image.civitai',
                    url: 'https://civitai.com/',
                    order: 10
                }
            ]
        },
        {
            id: 'writing',
            labelKey: 'menu.ai.group.writing',
            order: 4,
            items: [
                {
                    id: 'baize:menu:ai:writing:notion-ai',
                    labelKey: 'menu.ai.writing.notionAi',
                    url: 'https://www.notion.so/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:writing:grammarly',
                    labelKey: 'menu.ai.writing.grammarly',
                    url: 'https://www.grammarly.com/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:writing:quillbot',
                    labelKey: 'menu.ai.writing.quillbot',
                    url: 'https://quillbot.com/',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:writing:gamma',
                    labelKey: 'menu.ai.writing.gamma',
                    url: 'https://gamma.app/',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:writing:notebooklm',
                    labelKey: 'menu.ai.writing.notebooklm',
                    url: 'https://notebooklm.google.com/',
                    order: 5
                },
                {
                    id: 'baize:menu:ai:writing:metaso',
                    labelKey: 'menu.ai.writing.metaso',
                    url: 'https://metaso.cn/',
                    order: 6
                },
                {
                    id: 'baize:menu:ai:writing:poe',
                    labelKey: 'menu.ai.writing.poe',
                    url: 'https://poe.com/',
                    order: 7
                }
            ]
        },
        {
            id: 'office',
            labelKey: 'menu.ai.group.office',
            order: 5,
            items: [
                {
                    id: 'baize:menu:ai:office:miro',
                    labelKey: 'menu.ai.office.miro',
                    url: 'https://miro.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:office:ima-copilot',
                    labelKey: 'menu.ai.office.imaCopilot',
                    url: 'https://ima.qq.com/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:office:manus',
                    labelKey: 'menu.ai.office.manus',
                    url: 'https://manus.im/',
                    order: 3
                }
            ]
        },
        {
            id: 'media',
            labelKey: 'menu.ai.group.media',
            order: 6,
            items: [
                {
                    id: 'baize:menu:ai:media:suno',
                    labelKey: 'menu.ai.media.suno',
                    url: 'https://suno.com/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:media:elevenlabs',
                    labelKey: 'menu.ai.media.elevenlabs',
                    url: 'https://elevenlabs.io/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:media:veed',
                    labelKey: 'menu.ai.media.veed',
                    url: 'https://www.veed.io/',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:media:reccloud',
                    labelKey: 'menu.ai.media.reccloud',
                    url: 'https://reccloud.com/',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:media:turboscribe',
                    labelKey: 'menu.ai.media.turboscribe',
                    url: 'https://turboscribe.ai/',
                    order: 5
                },
                {
                    id: 'baize:menu:ai:media:genmo',
                    labelKey: 'menu.ai.media.genmo',
                    url: 'https://www.genmo.ai/',
                    order: 6
                },
                {
                    id: 'baize:menu:ai:media:kling',
                    labelKey: 'menu.ai.media.kling',
                    url: 'https://klingai.kuaishou.com/',
                    order: 7
                },
                {
                    id: 'baize:menu:ai:media:hailuo',
                    labelKey: 'menu.ai.media.hailuo',
                    url: 'https://hailuoai.com/',
                    order: 8
                }
            ]
        },
        {
            id: 'agent',
            labelKey: 'menu.ai.group.agent',
            order: 7,
            items: [
                {
                    id: 'baize:menu:ai:agent:openclaw',
                    labelKey: 'menu.ai.agent.openclaw',
                    url: 'https://openclaw.ai/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:agent:kimiclaw',
                    labelKey: 'menu.ai.agent.kimiclaw',
                    url: 'https://www.kimi.com/bot',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:agent:autoclaw',
                    labelKey: 'menu.ai.agent.autoclaw',
                    url: 'https://autoglm.zhipuai.cn/autoclaw/',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:agent:maxclaw',
                    labelKey: 'menu.ai.agent.maxclaw',
                    url: 'https://agent.minimaxi.com/max-claw',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:agent:arkclaw',
                    labelKey: 'menu.ai.agent.arkclaw',
                    url: 'https://www.volcengine.com/product/arkclaw',
                    order: 5
                },
                {
                    id: 'baize:menu:ai:agent:easyclaw',
                    labelKey: 'menu.ai.agent.easyclaw',
                    url: 'https://easyclaw.cn/',
                    order: 6
                },
                {
                    id: 'baize:menu:ai:agent:qoderwork',
                    labelKey: 'menu.ai.agent.qoderwork',
                    url: 'https://qwenwork.cn/',
                    order: 7
                },
                {
                    id: 'baize:menu:ai:agent:miaoda',
                    labelKey: 'menu.ai.agent.miaoda',
                    url: 'https://www.miaoda.cn/',
                    order: 8
                },
                {
                    id: 'baize:menu:ai:agent:agent-skills',
                    labelKey: 'menu.ai.agent.agentSkills',
                    url: 'https://skills.sh/',
                    order: 9
                },
                {
                    id: 'baize:menu:ai:agent:skillhub-qq',
                    labelKey: 'menu.ai.agent.skillhubQq',
                    url: 'https://skillhub.tencent.com/',
                    order: 10
                }
            ]
        },
        {
            id: 'model',
            labelKey: 'menu.ai.group.model',
            order: 8,
            items: [
                {
                    id: 'baize:menu:ai:model:hugging-face',
                    labelKey: 'menu.ai.model.huggingFace',
                    url: 'https://huggingface.co/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:model:openrouter',
                    labelKey: 'menu.ai.model.openrouter',
                    url: 'https://openrouter.ai/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:model:arena',
                    labelKey: 'menu.ai.model.arena',
                    url: 'https://arena.ai/leaderboard/agent',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:model:artificial-analysis',
                    labelKey: 'menu.ai.model.artificialAnalysis',
                    url: 'https://artificialanalysis.ai/',
                    order: 4
                },
                {
                    id: 'baize:menu:ai:model:swe-bench',
                    labelKey: 'menu.ai.model.sweBench',
                    url: 'https://www.swebench.com/',
                    order: 5
                }
            ]
        },
        {
            id: 'more',
            labelKey: 'menu.ai.group.more',
            order: 9,
            items: [
                {
                    id: 'baize:menu:ai:more:jyshare-ai',
                    labelKey: 'menu.ai.more.jyshareAi',
                    url: 'https://www.jyshare.com/ai/',
                    order: 1
                },
                {
                    id: 'baize:menu:ai:more:google-labs',
                    labelKey: 'menu.ai.more.googleLabs',
                    url: 'https://labs.google/',
                    order: 2
                },
                {
                    id: 'baize:menu:ai:more:skillsmp',
                    labelKey: 'menu.ai.more.skillsmp',
                    url: 'https://skillsmp.com/zh',
                    order: 3
                },
                {
                    id: 'baize:menu:ai:more:character-ai',
                    labelKey: 'menu.ai.more.characterAi',
                    url: 'https://character.ai/',
                    order: 4
                }
            ]
        }
    ]
}

/** GitHub 菜单默认配置（单一隐式分组 5 项；菜单栏中平铺展示） */
const gitHubMenuDefault: MenuBarConfig = {
    version: 1,
    mergeDefaults: false,
    groups: [
        {
            id: 'github',
            label: 'GitHub',
            order: 1,
            items: [
                {
                    id: 'baize:menu:github:it-tools',
                    labelKey: 'menu.github.itTools',
                    url: 'https://it-tools.tech/',
                    order: 1
                },
                {
                    id: 'baize:menu:github:ghost-website',
                    labelKey: 'menu.github.ghost',
                    url: 'https://ghost.org/',
                    order: 2
                },
                {
                    id: 'baize:menu:github:priospace',
                    labelKey: 'menu.github.priospace',
                    url: 'https://github.com/AnoyRC/priospace',
                    order: 3
                },
                {
                    id: 'baize:menu:github:plane-project',
                    labelKey: 'menu.github.plane',
                    url: 'https://github.com/makeplane/plane',
                    order: 4
                },
                {
                    id: 'baize:menu:github:openproject',
                    labelKey: 'menu.github.openproject',
                    url: 'https://github.com/opf/openproject',
                    order: 5
                }
            ]
        }
    ]
}

/** 三个菜单的默认配置（消费方须深拷贝后再修改，禁止原地改动本常量） */
export const DEFAULT_MENU_CONFIGS: Readonly<Record<MenuBarConfigKey, MenuBarConfig>> = {
    online: onlineMenuDefault,
    'ai-nav': aiNavMenuDefault,
    github: gitHubMenuDefault
}

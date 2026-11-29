// 渲染层菜单常量（在线工具菜单数据源）。
// 2026-11-19 更新：PDF 预览已改 pdf.js（pdfjs-dist）渲染并恢复菜单入口
// （misc:pdf-preview，见 src/shared/constants/plugin-tools-manifest.ts 与 MenuBar 插件菜单）；
// HemyTools 工具面板仍不提供菜单入口（模板仅"返回编辑器"按钮，属未完成空壳，
// 其容器开关由 WorkSpace.vue 事件控制）。
//
// 2026-11-19 重构：在线工具映射项中的 url 字段属死数据——渲染层 generateMenuItems
// （menu-config.ts）只消费 id/labelKey，url 从未被读取；且该副本与主进程真源已漂移约 40%
// （w3cschool、tool.lu、latexlive 等地址不一致）。现全部删除（共 50 项），
// URL 单一真源收敛到 src/shared/constants/urls.ts，由主进程
// src/main/ipc/menu-tools.ts 按菜单动作 id 命中真正的跳转地址。
// 注意：下列映射表为兼容既有消费方仍保留 *UrlMaps 历史导出名，但已不含任何 URL 数据。
//
// M3（结构优化收尾）：38 项插件工具的 14 张 Plugin*Maps 映射表已删除，菜单数据统一由
// src/shared/constants/plugin-tools-manifest.ts 的 PLUGIN_TOOL_MENU 单一 manifest 生成；
// 本文件现仅保留「在线工具」菜单映射表。
//
// 1.5.7（用户需求）：在线菜单按「用途域」重构为 6 组——文档处理 / 开发工具 / 在线编辑器 /
// 综合工具站 / 团队与资源 / 云与部署。既有 45 个站点的动作 id 全部保持不变（主进程 URL 映射
// 零改动，仅调整所属分组）；同时按用途域补充 14 个同类站点（含 docsmall），新增站点动作 id
// 使用新分组段：docs / editor（dev/team/cloud 沿用既有段，仅新增 slug）。
// 分组映射表由原来的 7 张（OnlineToolMaps/CaiNiao/W3School/EncDec/Ide/Develop/Team/Cloud）
// 合并重组为 6 张用途域映射表；labelKey 前缀与所属用途域一致（menu.online.<domain>.<slug>）。

// ARC-14：插件工具显示事件名收敛至 EventBus 集中常量文件（字符串不变），
// 此处 re-export 保持历史调用方（menu-actions.ts / PluginTools.vue / 测试）兼容。
export { CHANNEL_PLUGIN_TOOL_SHOW } from '../../common/event-bus/event-bus-events'

const DocsUrlMaps = [
    // ==================== 文档处理（PDF / 图片 / 格式转换） ====================
    // 1.5.7 新增站点（品牌名按 i18n 约定不翻译，中英同文）
    {
        id: 'baize:menu:online:docs:docsmall',
        labelKey: 'menu.online.docs.docsmall'
    },
    {
        id: 'baize:menu:online:docs:ilovepdf',
        labelKey: 'menu.online.docs.ilovepdf'
    },
    {
        id: 'baize:menu:online:docs:smallpdf',
        labelKey: 'menu.online.docs.smallpdf'
    },
    {
        id: 'baize:menu:online:docs:pdf24',
        labelKey: 'menu.online.docs.pdf24'
    },
    {
        id: 'baize:menu:online:docs:tinypng',
        labelKey: 'menu.online.docs.tinypng'
    },
    {
        id: 'baize:menu:online:docs:cloudconvert',
        labelKey: 'menu.online.docs.cloudconvert'
    },
    // 既有条目：菜鸟在线办公工具 / 在线表格生成（动作 id 不变，仅归属改为文档处理）
    {
        id: 'baize:menu:online:cainiao:office-tools',
        labelKey: 'menu.online.docs.officeTools'
    },
    {
        id: 'baize:menu:online:cainiao:table-generator',
        labelKey: 'menu.online.docs.tableGenerator'
    }
]

const DevUrlMaps = [
    // ==================== 开发工具（编码 / JSON / 校验 / 格式化 / 转换） ====================
    // 既有条目（id 不变，仅归属调整）
    {
        id: 'baize:menu:online:tools:json-bejson',
        labelKey: 'menu.online.dev.bejson'
    },
    {
        id: 'baize:menu:online:tools:sojson-parser',
        labelKey: 'menu.online.dev.sojson'
    },
    // 1.5.7 新增站点
    {
        id: 'baize:menu:online:dev:json-cn',
        labelKey: 'menu.online.dev.jsonCn'
    },
    {
        id: 'baize:menu:online:dev:regex101',
        labelKey: 'menu.online.dev.regex101'
    },
    {
        id: 'baize:menu:online:encode:encoding-converter',
        labelKey: 'menu.online.dev.encodingConverter'
    },
    {
        id: 'baize:menu:online:encode:sql-formatter',
        labelKey: 'menu.online.dev.sqlFormatter'
    },
    {
        id: 'baize:menu:online:encode:csv-to-html',
        labelKey: 'menu.online.dev.csvToHtml'
    },
    {
        id: 'baize:menu:online:encode:fullwidth-halfwidth-converter',
        labelKey: 'menu.online.dev.fullwidthHalfwidth'
    },
    {
        id: 'baize:menu:online:dev:jwt-decoder',
        labelKey: 'menu.online.dev.jwtDecoder'
    },
    {
        id: 'baize:menu:online:dev:linux-crontab',
        labelKey: 'menu.online.dev.linuxCrontab'
    },
    {
        id: 'baize:menu:online:dev:image-format-converter',
        labelKey: 'menu.online.dev.imageFormatConverter'
    },
    // 二维码：美化生成 / 解码（box3）/ 生成 / 解码
    {
        id: 'baize:menu:online:dev:pretty-qrcode-generator',
        labelKey: 'menu.online.dev.prettyQrcode'
    },
    {
        id: 'baize:menu:online:dev:qrcode-decoder-box3',
        labelKey: 'menu.online.dev.qrcodeDecoderBox3'
    },
    {
        id: 'baize:menu:online:encode:qrcode-generator',
        labelKey: 'menu.online.dev.qrcodeGenerator'
    },
    {
        id: 'baize:menu:online:encode:qrcode-decoder',
        labelKey: 'menu.online.dev.qrcodeDecoder'
    }
]

const EditorUrlMaps = [
    // ==================== 在线编辑器（图表 / 公式 / 代码） ====================
    {
        id: 'baize:menu:online:tools:latex-editor',
        labelKey: 'menu.online.editor.latexEditor'
    },
    {
        id: 'baize:menu:online:tools:mermaid-editor',
        labelKey: 'menu.online.editor.mermaidEditor'
    },
    {
        id: 'baize:menu:online:tools:planttext-editor',
        labelKey: 'menu.online.editor.planttextEditor'
    },
    {
        id: 'baize:menu:online:tools:plantuml-server',
        labelKey: 'menu.online.editor.plantumlServer'
    },
    {
        id: 'baize:menu:online:tools:mindmap-tool',
        labelKey: 'menu.online.editor.mindmapTool'
    },
    {
        id: 'baize:menu:online:tools:diagrams-tool',
        labelKey: 'menu.online.editor.diagramsTool'
    },
    {
        id: 'baize:menu:online:cainiao:svg-editor',
        labelKey: 'menu.online.editor.svgEditor'
    },
    {
        id: 'baize:menu:online:cainiao:draw-tool',
        labelKey: 'menu.online.editor.drawTool'
    },
    // FE-28：WebIDE Online 为产品品牌名，按 i18n 约定保留原文 label（不翻译）
    {
        id: 'baize:menu:online:ide:webide-online',
        label: 'WebIDE Online'
    },
    {
        id: 'baize:menu:online:ide:html-lang',
        labelKey: 'menu.online.editor.html'
    },
    {
        id: 'baize:menu:online:ide:python-lang',
        labelKey: 'menu.online.editor.python'
    },
    {
        id: 'baize:menu:online:ide:c-lang',
        labelKey: 'menu.online.editor.c'
    },
    {
        id: 'baize:menu:online:ide:go-lang',
        labelKey: 'menu.online.editor.go'
    },
    // 1.5.7 新增站点
    {
        id: 'baize:menu:online:editor:excalidraw',
        labelKey: 'menu.online.editor.excalidraw'
    },
    {
        id: 'baize:menu:online:editor:drawio',
        labelKey: 'menu.online.editor.drawio'
    },
    {
        id: 'baize:menu:online:editor:codesandbox',
        labelKey: 'menu.online.editor.codesandbox'
    }
]

const StationUrlMaps = [
    // ==================== 综合工具站 ====================
    {
        id: 'baize:menu:online:tools:cainiao-tools',
        labelKey: 'menu.online.station.cainiaoTools'
    },
    {
        id: 'baize:menu:online:tools:w3cschool-tools',
        labelKey: 'menu.online.station.w3cschoolTools'
    },
    {
        id: 'baize:menu:online:tools:baibaoxiang',
        labelKey: 'menu.online.station.baibaoxiang'
    },
    {
        id: 'baize:menu:online:tools:toolfk',
        labelKey: 'menu.online.station.toolfk'
    },
    {
        id: 'baize:menu:online:tools:67tool',
        labelKey: 'menu.online.station.tool67'
    },
    {
        id: 'baize:menu:online:tools:toollu',
        labelKey: 'menu.online.station.toollu'
    },
    {
        id: 'baize:menu:online:tools:chuizi-tools',
        labelKey: 'menu.online.station.chuiziTools'
    }
]

const TeamUrlMaps = [
    // ==================== 团队与资源 ====================
    {
        id: 'baize:menu:online:team:taobao-fed',
        labelKey: 'menu.online.team.taobaoFed'
    },
    {
        id: 'baize:menu:online:team:tmall-fe',
        labelKey: 'menu.online.team.tmallFe'
    },
    // FE-28：THX from Alimama FE 为团队/品牌名，按 i18n 约定保留原文 label（不翻译）
    {
        id: 'baize:menu:online:team:thx-alimama-fe',
        label: 'THX from Alimama FE'
    },
    {
        id: 'baize:menu:online:team:ali-nodejs-platform',
        labelKey: 'menu.online.team.aliNodejs'
    },
    {
        id: 'baize:menu:online:team:baidu-fex',
        labelKey: 'menu.online.team.baiduFex'
    },
    // 1.5.7 新增：京东凹凸实验室
    {
        id: 'baize:menu:online:team:aotu',
        labelKey: 'menu.online.team.aotu'
    }
]

const CloudUrlMaps = [
    // ==================== 云与部署 ====================
    {
        id: 'baize:menu:online:cloud:aliyun',
        labelKey: 'menu.online.cloud.aliyun'
    },
    {
        id: 'baize:menu:online:cloud:tencent-cloud',
        labelKey: 'menu.online.cloud.tencent'
    },
    {
        id: 'baize:menu:online:cloud:huawei-cloud',
        labelKey: 'menu.online.cloud.huawei'
    },
    {
        id: 'baize:menu:online:cloud:tianyi-cloud',
        labelKey: 'menu.online.cloud.tianyi'
    },
    {
        id: 'baize:menu:online:cloud:jinshan-cloud',
        labelKey: 'menu.online.cloud.jinshan'
    },
    // 1.5.7 新增：百度智能云 / 火山引擎
    {
        id: 'baize:menu:online:cloud:baidu-cloud',
        labelKey: 'menu.online.cloud.baiduCloud'
    },
    {
        id: 'baize:menu:online:cloud:volcengine',
        labelKey: 'menu.online.cloud.volcengine'
    }
]

const GitHubUrlMaps = [
    // ==================== GitHub 开源项目 ====================
    {
        id: 'baize:menu:github:it-tools',
        labelKey: 'menu.github.itTools'
    },
    {
        id: 'baize:menu:github:ghost-website',
        labelKey: 'menu.github.ghost'
    },
    {
        id: 'baize:menu:github:priospace',
        labelKey: 'menu.github.priospace'
    },
    {
        id: 'baize:menu:github:plane-project',
        labelKey: 'menu.github.plane'
    },
    {
        id: 'baize:menu:github:openproject',
        labelKey: 'menu.github.openproject'
    }
]

const OnlineUrlMaps = [
    ...DocsUrlMaps,
    ...DevUrlMaps,
    ...EditorUrlMaps,
    ...StationUrlMaps,
    ...TeamUrlMaps,
    ...CloudUrlMaps,
    ...GitHubUrlMaps
]

export {
    DocsUrlMaps,
    DevUrlMaps,
    EditorUrlMaps,
    StationUrlMaps,
    TeamUrlMaps,
    CloudUrlMaps,
    GitHubUrlMaps,
    OnlineUrlMaps
}

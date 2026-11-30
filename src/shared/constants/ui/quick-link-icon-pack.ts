/**
 * 快捷链接内置图标包（2.0 · 104 枚）
 *
 * - 26 字母 / 20 汉字 / 18 AI / 16 IDE / 18 办公 / 6 常用工具；
 * - 图标以结构化 SVG 元素描述（path/rect/circle/text），渲染时不使用 v-html；
 * - 未知 key 回落 l-?；配置只存 builtin:<key> 字符串，不写 SVG 原文。
 */
export type QuickLinkIconCategory = 'letter' | 'hanzi' | 'ai' | 'ide' | 'office' | 'tool'

export interface QuickLinkIconElement {
    tag: 'path' | 'rect' | 'circle' | 'text'
    attrs: Record<string, string>
    text?: string
}

export interface QuickLinkIcon {
    key: string
    label: string
    category: QuickLinkIconCategory
    elements: readonly QuickLinkIconElement[]
}

export const QUICK_LINK_ICONS: readonly QuickLinkIcon[] = [
    {
        key: 'l-a',
        label: 'A',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M6.5 20L12 4.5 17.5 20M8.6 14.5h6.8' } }]
    },
    {
        key: 'l-b',
        label: 'B',
        category: 'letter',
        elements: [
            {
                tag: 'path',
                attrs: {
                    d: 'M7 4.5v15M7 4.5h6a3.9 3.9 0 0 1 0 7.8H7M7 12.3h6.6a3.6 3.6 0 0 1 0 7.2H7'
                }
            }
        ]
    },
    {
        key: 'l-c',
        label: 'C',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M18 7.5A7.5 7.5 0 1 0 18 16.5' } }]
    },
    {
        key: 'l-d',
        label: 'D',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 4.5h5a7.5 7.5 0 0 1 0 15H7z' } }]
    },
    {
        key: 'l-e',
        label: 'E',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M18 4.5H7v15h11M7 12h8' } }]
    },
    {
        key: 'l-f',
        label: 'F',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M18 4.5H7v15M7 12h8' } }]
    },
    {
        key: 'l-g',
        label: 'G',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M18 7.5A7.5 7.5 0 1 0 18 16.5v-4H13' } }]
    },
    {
        key: 'l-h',
        label: 'H',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 4.5v15M17 4.5v15M7 12h10' } }]
    },
    {
        key: 'l-i',
        label: 'I',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M12 4.5v15M8.5 4.5h7M8.5 19.5h7' } }]
    },
    {
        key: 'l-j',
        label: 'J',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M15 4.5v11a4 4 0 0 1-8 0' } }]
    },
    {
        key: 'l-k',
        label: 'K',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 4.5v15M17 4.5L8 12.5M11 11.5l7 8' } }]
    },
    {
        key: 'l-l',
        label: 'L',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 4.5v15h11' } }]
    },
    {
        key: 'l-m',
        label: 'M',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M6.5 19.5v-15L12 14l5.5-9.5v15' } }]
    },
    {
        key: 'l-n',
        label: 'N',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 19.5v-15l10 15v-15' } }]
    },
    {
        key: 'l-o',
        label: 'O',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M12 4.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15z' } }]
    },
    {
        key: 'l-p',
        label: 'P',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 19.5v-15h6.5a4.5 4.5 0 0 1 0 9H7' } }]
    },
    {
        key: 'l-q',
        label: 'Q',
        category: 'letter',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M12 4.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM15.5 16.5l4 4' }
            }
        ]
    },
    {
        key: 'l-r',
        label: 'R',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 19.5v-15h6.5a4.5 4.5 0 0 1 0 9H7M13 13.5l5 6' } }]
    },
    {
        key: 'l-s',
        label: 'S',
        category: 'letter',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M18 7A6 6 0 0 0 6.5 7.8C6.5 14 18 12 18 18c0 2.5-10.5 3-11.8-.5' }
            }
        ]
    },
    {
        key: 'l-t',
        label: 'T',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M4.5 4.5h15M12 4.5v15' } }]
    },
    {
        key: 'l-u',
        label: 'U',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M7 4.5V14a5 5 0 0 0 10 0V4.5' } }]
    },
    {
        key: 'l-v',
        label: 'V',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M5.5 4.5L12 19.5 18.5 4.5' } }]
    },
    {
        key: 'l-w',
        label: 'W',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M4.5 4.5l3.7 15L12 9.5l3.8 10 3.7-15' } }]
    },
    {
        key: 'l-x',
        label: 'X',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M6 4.5l12 15M18 4.5L6 19.5' } }]
    },
    {
        key: 'l-y',
        label: 'Y',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M6 4.5L12 12l6-7.5M12 12v7.5' } }]
    },
    {
        key: 'l-z',
        label: 'Z',
        category: 'letter',
        elements: [{ tag: 'path', attrs: { d: 'M6 4.5h12L6 19.5h12' } }]
    },
    {
        key: 'c-bai',
        label: '白',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '白'
            }
        ]
    },
    {
        key: 'c-ze',
        label: '泽',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '泽'
            }
        ]
    },
    {
        key: 'c-bi',
        label: '笔',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '笔'
            }
        ]
    },
    {
        key: 'c-ji',
        label: '记',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '记'
            }
        ]
    },
    {
        key: 'c-wen',
        label: '文',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '文'
            }
        ]
    },
    {
        key: 'c-dang',
        label: '档',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '档'
            }
        ]
    },
    {
        key: 'c-she',
        label: '设',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '设'
            }
        ]
    },
    {
        key: 'c-zhi',
        label: '置',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '置'
            }
        ]
    },
    {
        key: 'c-gong',
        label: '工',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '工'
            }
        ]
    },
    {
        key: 'c-ju',
        label: '具',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '具'
            }
        ]
    },
    {
        key: 'c-sou',
        label: '搜',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '搜'
            }
        ]
    },
    {
        key: 'c-suo',
        label: '索',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '索'
            }
        ]
    },
    {
        key: 'c-tu',
        label: '图',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '图'
            }
        ]
    },
    {
        key: 'c-pu',
        label: '谱',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '谱'
            }
        ]
    },
    {
        key: 'c-zhong',
        label: '终',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '终'
            }
        ]
    },
    {
        key: 'c-duan',
        label: '端',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '端'
            }
        ]
    },
    {
        key: 'c-cha',
        label: '插',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '插'
            }
        ]
    },
    {
        key: 'c-jian',
        label: '件',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '件'
            }
        ]
    },
    {
        key: 'c-zhu',
        label: '主',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '主'
            }
        ]
    },
    {
        key: 'c-ti',
        label: '题',
        category: 'hanzi',
        elements: [
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.9',
                    'text-anchor': 'middle',
                    'font-size': '13',
                    'font-weight': '700',
                    'font-family': 'Microsoft YaHei,Segoe UI,sans-serif',
                    fill: 'currentColor',
                    stroke: 'none'
                },
                text: '题'
            }
        ]
    },
    {
        key: 'ai-chat',
        label: 'AI 对话',
        category: 'ai',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M4 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-5 4z' }
            },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-agent',
        label: '智能体',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '4', y: '7', width: '13', height: '10', rx: '3' } },
            { tag: 'path', attrs: { d: 'M10.5 5v2M7 11h.01M14 11h.01M8 14h5' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-code',
        label: 'AI 编程',
        category: 'ai',
        elements: [
            { tag: 'path', attrs: { d: 'M9 8L5 12l4 4M15 8l4 4-4 4' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-image',
        label: 'AI 绘图',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '4', y: '6', width: '12', height: '11', rx: '2' } },
            { tag: 'circle', attrs: { cx: '8', cy: '10', r: '1.2' } },
            { tag: 'path', attrs: { d: 'M4 15l4-4 3 3 3-3 2 2' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-video',
        label: 'AI 视频',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '4', y: '6', width: '12', height: '11', rx: '2' } },
            { tag: 'path', attrs: { d: 'M9 9.5l4 2.5-4 2.5z' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-audio',
        label: 'AI 音频',
        category: 'ai',
        elements: [
            { tag: 'path', attrs: { d: 'M5 11v4M9 7v10M13 4v16M17 8v8' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-search',
        label: 'AI 搜索',
        category: 'ai',
        elements: [
            { tag: 'circle', attrs: { cx: '10', cy: '10', r: '5.5' } },
            { tag: 'path', attrs: { d: 'M14.5 14.5L18 18' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-local',
        label: '本地模型',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '5', y: '8', width: '9', height: '9', rx: '2' } },
            {
                tag: 'path',
                attrs: { d: 'M8 8V6M11 8V6M8 20v-3M11 20v-3M5 11H3M5 14H3M14 11h2M14 14h2' }
            },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-api',
        label: 'API 平台',
        category: 'ai',
        elements: [
            { tag: 'path', attrs: { d: 'M8 4v5M14 4v5M6 9h10v3a5 5 0 0 1-10 0z' } },
            { tag: 'path', attrs: { d: 'M11 17v4' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-model',
        label: '模型广场',
        category: 'ai',
        elements: [
            { tag: 'path', attrs: { d: 'M12 4l7 4v8l-7 4-7-4V8z' } },
            { tag: 'path', attrs: { d: 'M12 12l7-4M12 12l-7-4M12 12v8' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-writing',
        label: 'AI 写作',
        category: 'ai',
        elements: [
            { tag: 'path', attrs: { d: 'M4 20l1-4 9-9 3 3-9 9z' } },
            { tag: 'path', attrs: { d: 'M13 7l3 3' } },
            { tag: 'path', attrs: { d: 'M18.4 3.4l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z' } }
        ]
    },
    {
        key: 'ai-translate',
        label: 'AI 翻译',
        category: 'ai',
        elements: [
            { tag: 'path', attrs: { d: 'M4 7h8M8 7c0 4-2 7-4 8M6 11c1 2 3 4 5 5' } },
            { tag: 'path', attrs: { d: 'M12.5 20l3.5-9 3.5 9M14 17h4' } }
        ]
    },
    {
        key: 'ide-window',
        label: '编辑器窗口',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
            { tag: 'path', attrs: { d: 'M3 9h18M9 9v11M12 13h5M12 16h3' } }
        ]
    },
    {
        key: 'ide-brackets',
        label: '代码括号',
        category: 'ide',
        elements: [{ tag: 'path', attrs: { d: 'M8 8l-4 4 4 4M16 8l4 4-4 4' } }]
    },
    {
        key: 'ide-terminal',
        label: '内置终端',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
            { tag: 'path', attrs: { d: 'M7 9l3 3-3 3M13 15h4' } }
        ]
    },
    {
        key: 'ide-bug',
        label: '调试',
        category: 'ide',
        elements: [
            { tag: 'circle', attrs: { cx: '12', cy: '13', r: '4' } },
            {
                tag: 'path',
                attrs: {
                    d: 'M12 9V6M9 9L7 7M15 9l2-2M8 13H5M19 13h-3M8 16l-2 2M16 16l2 2M10 6L9 4M14 6l1-2'
                }
            }
        ]
    },
    {
        key: 'ide-branch',
        label: '版本分支',
        category: 'ide',
        elements: [
            { tag: 'circle', attrs: { cx: '7', cy: '6', r: '2' } },
            { tag: 'circle', attrs: { cx: '7', cy: '18', r: '2' } },
            { tag: 'circle', attrs: { cx: '17', cy: '8', r: '2' } },
            { tag: 'path', attrs: { d: 'M7 8v8M17 10c0 4-4 4-8 4' } }
        ]
    },
    {
        key: 'ide-chip',
        label: '嵌入式 IDE',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '7', y: '7', width: '10', height: '10', rx: '2' } },
            {
                tag: 'path',
                attrs: {
                    d: 'M9 7V4M12 7V4M15 7V4M9 20v-3M12 20v-3M15 20v-3M7 9H4M7 12H4M7 15H4M20 9h-3M20 12h-3M20 15h-3'
                }
            }
        ]
    },
    {
        key: 'ide-layers',
        label: '分层工程',
        category: 'ide',
        elements: [
            { tag: 'path', attrs: { d: 'M12 3l9 5-9 5-9-5z' } },
            { tag: 'path', attrs: { d: 'M3 13l9 5 9-5M3 17l9 5 9-5' } }
        ]
    },
    {
        key: 'ide-cube',
        label: '构建工具',
        category: 'ide',
        elements: [
            { tag: 'path', attrs: { d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z' } },
            { tag: 'path', attrs: { d: 'M12 12l8-4.5M12 12L4 7.5M12 12v9' } }
        ]
    },
    {
        key: 'ide-cursor',
        label: 'AI 编辑器',
        category: 'ide',
        elements: [
            { tag: 'path', attrs: { d: 'M6 4l12 8-5 1-2 5z' } },
            { tag: 'path', attrs: { d: 'M15 15l4 4' } }
        ]
    },
    {
        key: 'ide-grid',
        label: '低代码',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '4', y: '4', width: '7', height: '7', rx: '1.5' } },
            { tag: 'rect', attrs: { x: '13', y: '4', width: '7', height: '7', rx: '1.5' } },
            { tag: 'rect', attrs: { x: '4', y: '13', width: '7', height: '7', rx: '1.5' } },
            { tag: 'rect', attrs: { x: '13', y: '13', width: '7', height: '7', rx: '1.5' } }
        ]
    },
    {
        key: 'of-doc',
        label: '文档',
        category: 'office',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' }
            },
            { tag: 'path', attrs: { d: 'M14 3v6h6M8 13h8M8 16h5' } }
        ]
    },
    {
        key: 'of-sheet',
        label: '表格',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
            { tag: 'path', attrs: { d: 'M3 9h18M3 14h18M9 4v16M15 4v16' } }
        ]
    },
    {
        key: 'of-slides',
        label: '演示',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '12', rx: '2' } },
            { tag: 'path', attrs: { d: 'M12 16v4M8 20h8M10 8l4 2-4 2z' } }
        ]
    },
    {
        key: 'of-pdf',
        label: 'PDF',
        category: 'office',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z' }
            },
            { tag: 'path', attrs: { d: 'M14 3v6h6M8 14h8M8 17h5' } }
        ]
    },
    {
        key: 'of-mail',
        label: '邮件',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '5', width: '18', height: '14', rx: '2' } },
            { tag: 'path', attrs: { d: 'M3 7l9 6 9-6' } }
        ]
    },
    {
        key: 'of-note',
        label: '笔记',
        category: 'office',
        elements: [
            { tag: 'path', attrs: { d: 'M5 4h11l3 3v13H5z' } },
            { tag: 'path', attrs: { d: 'M16 4v3h3M8 10h8M8 13h8M8 16h5' } }
        ]
    },
    {
        key: 'of-calendar',
        label: '日历',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '5', width: '18', height: '16', rx: '2' } },
            {
                tag: 'path',
                attrs: {
                    d: 'M3 10h18M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01'
                }
            }
        ]
    },
    {
        key: 'of-chat',
        label: '团队沟通',
        category: 'office',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 4z' }
            }
        ]
    },
    {
        key: 'of-table',
        label: '数据表',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
            { tag: 'path', attrs: { d: 'M3 9h18M9 9v11M15 9v11' } }
        ]
    },
    {
        key: 'of-cloud',
        label: '云盘',
        category: 'office',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M7 18a4 4 0 0 1 .6-8 5.5 5.5 0 0 1 10.6 1.4A3.5 3.5 0 0 1 17.5 18z' }
            }
        ]
    },
    {
        key: 'of-wiki',
        label: '知识库',
        category: 'office',
        elements: [
            { tag: 'path', attrs: { d: 'M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z' } },
            { tag: 'path', attrs: { d: 'M8 3v18M11 9h5M11 13h5' } }
        ]
    },
    {
        key: 'of-mindmap',
        label: '思维导图',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '9', width: '6', height: '6', rx: '1.5' } },
            { tag: 'rect', attrs: { x: '15', y: '3', width: '6', height: '6', rx: '1.5' } },
            { tag: 'rect', attrs: { x: '15', y: '15', width: '6', height: '6', rx: '1.5' } },
            { tag: 'path', attrs: { d: 'M9 12h3V6h3M12 12v6h3' } }
        ]
    },
    {
        key: 'ai-claude',
        label: 'Claude',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'CL'
            }
        ]
    },
    {
        key: 'ai-chatgpt',
        label: 'ChatGPT',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '8',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'GPT'
            }
        ]
    },
    {
        key: 'ai-gemini',
        label: 'Gemini',
        category: 'ai',
        elements: [
            {
                tag: 'path',
                attrs: { d: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z' }
            }
        ]
    },
    {
        key: 'ai-deepseek',
        label: 'DeepSeek',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'DS'
            }
        ]
    },
    {
        key: 'ai-copilot',
        label: 'Copilot',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'CP'
            }
        ]
    },
    {
        key: 'ai-ollama',
        label: 'Ollama',
        category: 'ai',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'OL'
            }
        ]
    },
    {
        key: 'ide-vscode',
        label: 'VS Code',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'VS'
            }
        ]
    },
    {
        key: 'ide-jetbrains',
        label: 'JetBrains',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'JB'
            }
        ]
    },
    {
        key: 'ide-intellij',
        label: 'IntelliJ IDEA',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'IJ'
            }
        ]
    },
    {
        key: 'ide-pycharm',
        label: 'PyCharm',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'PC'
            }
        ]
    },
    {
        key: 'ide-webstorm',
        label: 'WebStorm',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'WS'
            }
        ]
    },
    {
        key: 'ide-xcode',
        label: 'Xcode',
        category: 'ide',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'XC'
            }
        ]
    },
    {
        key: 'of-word',
        label: 'Word',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'W'
            }
        ]
    },
    {
        key: 'of-excel',
        label: 'Excel',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'X'
            }
        ]
    },
    {
        key: 'of-powerpoint',
        label: 'PowerPoint',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'P'
            }
        ]
    },
    {
        key: 'of-outlook',
        label: 'Outlook',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'O'
            }
        ]
    },
    {
        key: 'of-teams',
        label: 'Teams',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'T'
            }
        ]
    },
    {
        key: 'of-notion',
        label: 'Notion',
        category: 'office',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'N'
            }
        ]
    },
    {
        key: 'tool-github',
        label: 'GitHub',
        category: 'tool',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'GH'
            }
        ]
    },
    {
        key: 'tool-gitlab',
        label: 'GitLab',
        category: 'tool',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'GL'
            }
        ]
    },
    {
        key: 'tool-docker',
        label: 'Docker',
        category: 'tool',
        elements: [
            { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5' } },
            {
                tag: 'text',
                attrs: {
                    x: '12',
                    y: '16.2',
                    'text-anchor': 'middle',
                    'font-size': '9',
                    'font-weight': '700',
                    fill: 'currentColor'
                },
                text: 'DK'
            }
        ]
    },
    {
        key: 'tool-figma',
        label: 'Figma',
        category: 'tool',
        elements: [
            { tag: 'circle', attrs: { cx: '9', cy: '7', r: '2.6' } },
            { tag: 'circle', attrs: { cx: '15', cy: '7', r: '2.6' } },
            { tag: 'circle', attrs: { cx: '9', cy: '13', r: '2.6' } },
            { tag: 'circle', attrs: { cx: '15', cy: '13', r: '2.6' } },
            { tag: 'circle', attrs: { cx: '9', cy: '19', r: '2.6' } }
        ]
    },
    {
        key: 'tool-slack',
        label: 'Slack',
        category: 'tool',
        elements: [{ tag: 'path', attrs: { d: 'M9 4v16M15 4v16M4 9h16M4 15h16' } }]
    },
    {
        key: 'tool-chrome',
        label: 'Chrome',
        category: 'tool',
        elements: [
            { tag: 'circle', attrs: { cx: '12', cy: '12', r: '8' } },
            { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
            { tag: 'path', attrs: { d: 'M12 4h8M6.5 17.5L12 12M17.5 17.5L12 12' } }
        ]
    },
    {
        key: 'l-?',
        label: '未知',
        category: 'letter',
        elements: [
            { tag: 'path', attrs: { d: 'M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1-1.5 2.4' } },
            { tag: 'path', attrs: { d: 'M12 17.5h.01' } }
        ]
    }
]

export const QUICK_LINK_ICON_SECTIONS: ReadonlyArray<{
    category: QuickLinkIconCategory
    title: string
}> = [
    { category: 'letter', title: '26 个字母 · 几何字标' },
    { category: 'hanzi', title: '20 个常用汉字 · 印章字' },
    { category: 'ai', title: '18 个 AI Agent / 工具 · 品牌简图' },
    { category: 'ide', title: '16 个 IDE / 编辑器 · 品牌简图' },
    { category: 'office', title: '18 个办公软件 · 品牌简图' },
    { category: 'tool', title: '6 个常用工具 · 品牌简图' }
]

const ICON_MAP = new Map(QUICK_LINK_ICONS.map((icon) => [icon.key, icon]))

export const QUICK_LINK_ICON_FALLBACK_KEY = 'l-?'

export function getQuickLinkIcon(key: string): QuickLinkIcon {
    return ICON_MAP.get(key) ?? ICON_MAP.get(QUICK_LINK_ICON_FALLBACK_KEY)!
}

/** 解析配置值：接受 'builtin:l-g' 或裸 key；非内置返回 null */
export function resolveBuiltinQuickLinkIcon(value: string): QuickLinkIcon | null {
    if (typeof value !== 'string') return null
    const key = value.startsWith('builtin:') ? value.slice('builtin:'.length) : value
    return ICON_MAP.get(key) ?? null
}

export function toBuiltinQuickLinkIconValue(key: string): string {
    return `builtin:${key}`
}

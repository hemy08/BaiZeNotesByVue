/**
 * 2.0 布局 / 字号令牌单一真源测试（P0）
 *
 * 校验 `src/shared/constants/ui/ui-style.ts` 的 UI_LAYOUT_TOKENS / UI_LAYOUT_DENSITY_TOKENS /
 * UI_FONT_SCALE_TOKENS 与 `src/renderer/src/styles/ui-style.css` 的变量块逐项一致。
 * 改一处不另一处时本测试失败。
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import {
    UI_FONT_SCALE_TOKENS,
    UI_LAYOUT_DENSITY_TOKENS,
    UI_LAYOUT_TOKENS
} from '../../../src/shared/constants/ui/ui-style'

const ROOT = path.resolve(__dirname, '../../..')
const CSS = fs
    .readFileSync(path.join(ROOT, 'src', 'renderer', 'src', 'styles', 'ui-style.css'), 'utf8')
    .replace(/\r\n/g, '\n')

function block(selector: string): string {
    const start = CSS.indexOf(selector)
    expect(start, `缺少选择器 ${selector}`).toBeGreaterThanOrEqual(0)
    const open = CSS.indexOf('{', start)
    const close = CSS.indexOf('}', open)
    return CSS.slice(open + 1, close)
}

function cssVar(blockText: string, name: string): string | null {
    const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(blockText)
    return match ? match[1].trim() : null
}

const ROOT_BLOCK = block(':root')

describe('2.0 布局令牌：TS ↔ CSS 逐项一致', () => {
    const map: Array<[string, number]> = [
        ['ui-toolbar-height', UI_LAYOUT_TOKENS.toolbarHeight],
        ['ui-panel-header-height', UI_LAYOUT_TOKENS.panelHeaderHeight],
        ['ui-resource-width', UI_LAYOUT_TOKENS.resourceWidth],
        ['ui-side-panel-width', UI_LAYOUT_TOKENS.sidePanelWidth],
        ['ui-dialog-head-height', UI_LAYOUT_TOKENS.dialogHeadHeight],
        ['ui-dialog-foot-height', UI_LAYOUT_TOKENS.dialogFootHeight],
        ['ui-icon-size-sm', UI_LAYOUT_TOKENS.iconSm],
        ['ui-icon-size-md', UI_LAYOUT_TOKENS.iconMd],
        ['ui-icon-size-lg', UI_LAYOUT_TOKENS.iconLg]
    ]

    it.each(map)('%s 与 TS 常量一致', (name, value) => {
        expect(cssVar(ROOT_BLOCK, name)).toBe(`${value}px`)
    })

    it('字号阶梯 7 档齐全', () => {
        const fontMap: Array<[string, string]> = [
            ['ui-font-size-2xs', UI_FONT_SCALE_TOKENS['2xs']],
            ['ui-font-size-xs', UI_FONT_SCALE_TOKENS.xs],
            ['ui-font-size-sm', UI_FONT_SCALE_TOKENS.sm],
            ['ui-font-size-md', UI_FONT_SCALE_TOKENS.md],
            ['ui-font-size-lg', UI_FONT_SCALE_TOKENS.lg],
            ['ui-font-size-xl', UI_FONT_SCALE_TOKENS.xl],
            ['ui-font-size-code', UI_FONT_SCALE_TOKENS.code]
        ]
        for (const [name, value] of fontMap) {
            expect(cssVar(ROOT_BLOCK, name), name).toBe(value)
        }
    })
})

describe('2.0 壳层密度令牌：3 档与 TS 一致', () => {
    const densities = ['compact', 'default', 'spacious'] as const
    for (const density of densities) {
        it(`${density} 档：标题栏 / 状态栏 / 标签栏 / 活动栏`, () => {
            const text = block(`[data-density='${density}']`)
            const token = UI_LAYOUT_DENSITY_TOKENS[density]
            expect(cssVar(text, 'ui-titlebar-shell-height')).toBe(`${token.titlebarShellHeight}px`)
            expect(cssVar(text, 'ui-statusbar-height')).toBe(`${token.statusbarHeight}px`)
            expect(cssVar(text, 'ui-tab-height')).toBe(`${token.tabHeight}px`)
            expect(cssVar(text, 'ui-rail-width')).toBe(`${token.railWidth}px`)
        })
    }
})

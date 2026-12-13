// @vitest-environment jsdom
/**
 * 并排图片行（bz-image-row）端到端回归：
 *
 * 需求：图片支持水平方向并排渲染（一行展示多张图片），用「特殊格式 + 可调宽度」实现，
 * 此前连续插入两张图片只能上下换行渲染。
 *
 * 格式契约（插入入口 / 预览样式共用，禁止改名）：
 *   <div class="bz-image-row">
 *       <figure style="width:48%"><img src="…" alt="image"><figcaption>图注</figcaption></figure>
 *       <figure style="width:48%"><img src="…" alt="image"></figure>
 *   </div>
 *
 * 本文件覆盖两条链路（jsdom 环境，真实 markdown-it + 真实 DOMPurify + 真实预处理）：
 * 1. 渲染链路：HemyRenderPreLocal（原始 HTML img 相对 src 绝对化）→ md.render → DOMPurify
 *    消毒 → 远程图片隐私策略，确认容器 class / figure / figcaption / 内联宽度全部保留，
 *    相对 src 在 app:// 模式下转为 app://local/<绝对路径>，且默认策略下远程图片被替换为占位；
 * 2. 样式交付：读取 md-media.css 静态断言并排图片行规则存在且走主题变量（UI-01），
 *    main.ts 仍唯一引入该 CSS 文件。
 */
import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import {
    ApplyRemoteImagePolicy,
    HemyRenderPreLocal,
    REMOTE_IMAGE_BLOCKED_CLASS,
    resetPreviewLocalRenderState,
    setPreviewActiveFilePath
} from '../../../src/renderer/src/components/Markdown/preview/preview-local-render'
import { createPreviewMarkdownIt } from '../../../src/renderer/src/components/Markdown/preview/preview-markdown-it'
import { SanitizePreviewHtml } from '../../../src/renderer/src/components/Markdown/preview/preview-sanitize'
import {
    resetAppProtocolStateForTesting,
    setAppProtocolActive
} from '../../../src/shared/protocol/app-protocol'

/** 与插入图片入口约定的并排图片行同构原始 HTML（容器 class 固定 bz-image-row） */
const IMAGE_ROW_HTML =
    '<div class="bz-image-row">' +
    '<figure style="width:48%"><img src="./images/a.png" alt="image">' +
    '<figcaption>图A</figcaption></figure>' +
    '<figure style="width:48%"><img src="./images/b.png" alt="image"></figure>' +
    '</div>'

/** 远程图片被拦截时的占位提示文案（与预览组件传入的 i18n 文案同语义） */
const BLOCKED_LABEL = '远程图片已拦截（可在设置中开启加载）'

const MD_MEDIA_CSS_PATH = path.join(process.cwd(), 'src/renderer/src/styles/material/md-media.css')
const MAIN_TS_PATH = path.join(process.cwd(), 'src/renderer/src/main.ts')

/** 读取文本文件并统一 CRLF → LF（避免 Windows 换行影响正则断言） */
function readSource(filePath: string): string {
    return fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n')
}

/** 去掉 CSS 注释，避免注释文字参与样式断言 */
function stripCssComments(css: string): string {
    return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** 取指定选择器的规则体（去注释后压平空白）；规则不存在时返回空串 */
function cssRuleBody(css: string, selector: string): string {
    const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = css.match(new RegExp(`${escapedSelector}\\s*\\{([\\s\\S]*?)\\}`))
    return match?.[1]?.replace(/\s+/g, ' ').trim() ?? ''
}

afterEach(() => {
    resetPreviewLocalRenderState()
    resetAppProtocolStateForTesting()
})

describe('并排图片行端到端（preRender → md.render → DOMPurify → 远程图片策略）', () => {
    it('容器/figure/figcaption/figure 内联宽度保留，两个 img 的 src 均转为 app://local 绝对路径', () => {
        setPreviewActiveFilePath('C:\\notes\\dir\\file.md')
        setAppProtocolActive(true)
        const md = createPreviewMarkdownIt()

        const sanitized = SanitizePreviewHtml(md.render(HemyRenderPreLocal(IMAGE_ROW_HTML)))

        // 特殊格式结构未被 markdown-it / DOMPurify 删除（消毒配置零改动）
        expect(sanitized).toContain('<div class="bz-image-row">')
        expect(sanitized.match(/<figure style="width:48%">/g)?.length).toBe(2)
        expect(sanitized).toContain('<figcaption>图A</figcaption>')
        // 可调宽度：两张图的 figure 内联 width:48% 均保留（img 不带内联宽度，由 CSS 填满 figure）
        expect(sanitized.match(/style="width:48%"/g)?.length).toBe(2)
        // 相对 src 在 app:// 模式下转为 app://local/<绝对路径>（既有原始 HTML img 绝对化链路）
        expect(sanitized).toContain('src="app://local/C:/notes/dir/images/a.png"')
        expect(sanitized).toContain('src="app://local/C:/notes/dir/images/b.png"')
        expect(sanitized).not.toContain('src="./images/')
    })

    it('无活动文件时不改相对 src（与 Markdown 图片口径一致）', () => {
        const md = createPreviewMarkdownIt()

        const sanitized = SanitizePreviewHtml(md.render(HemyRenderPreLocal(IMAGE_ROW_HTML)))

        expect(sanitized).toContain('src="./images/a.png"')
        expect(sanitized).toContain('src="./images/b.png"')
        // 结构同样完整保留
        expect(sanitized).toContain('<div class="bz-image-row">')
        expect(sanitized.match(/<figure style="width:48%">/g)?.length).toBe(2)
        expect(sanitized).toContain('<figcaption>图A</figcaption>')
    })

    it('远程图片按默认隐私策略替换为占位：不出现远程 URL，本地图与容器结构不受影响', () => {
        setPreviewActiveFilePath('C:\\notes\\dir\\file.md')
        setAppProtocolActive(true)
        const md = createPreviewMarkdownIt()
        const mixedRow =
            '<div class="bz-image-row">' +
            '<figure style="width:48%"><img src="./images/local.png" alt="本地图">' +
            '<figcaption>本地</figcaption></figure>' +
            '<figure style="width:48%"><img src="https://tracking.example/pixel.png" ' +
            'alt="远程图"><figcaption>远程</figcaption></figure>' +
            '</div>'

        const sanitized = SanitizePreviewHtml(md.render(HemyRenderPreLocal(mixedRow)))
        const output = ApplyRemoteImagePolicy(sanitized, { blockedLabel: BLOCKED_LABEL })

        // 默认策略（allowRemoteImages=false）：远程 img 替换为占位块，且原始 URL 不落任何属性
        expect(REMOTE_IMAGE_BLOCKED_CLASS).toBe('remote-image-blocked')
        expect(output).toContain(REMOTE_IMAGE_BLOCKED_CLASS)
        expect(output).not.toContain('https://tracking.example')
        expect(output).not.toContain('<img src="https://')
        // 容器与图注结构保留，本地图仍按 app://local 绝对化并可正常显示
        expect(output).toContain('<div class="bz-image-row">')
        expect(output.match(/<figure style="width:48%">/g)?.length).toBe(2)
        expect(output).toContain('src="app://local/C:/notes/dir/images/local.png"')
        expect(output).toContain('<figcaption>远程</figcaption>')
    })
})

describe('md-media.css 并排图片行样式交付', () => {
    const cssSource = readSource(MD_MEDIA_CSS_PATH)
    const css = stripCssComments(cssSource)

    it('容器规则：flex 横向排列 + 自动换行 + 居中 + 4px 基准间距', () => {
        const body = cssRuleBody(css, '.md-typeset .bz-image-row')
        expect(body).toContain('display: flex')
        expect(body).toContain('flex-wrap: wrap')
        expect(body).toContain('align-items: flex-start')
        expect(body).toContain('justify-content: center')
        expect(body).toContain('gap: 12px')
        expect(body).toContain('margin: 1em 0')
    })

    it('figure 重置浏览器默认 margin（否则并排间距过大），并限制不超出正文宽度', () => {
        const body = cssRuleBody(css, '.md-typeset .bz-image-row > figure')
        expect(body).toContain('margin: 0')
        expect(body).toContain('max-width: 100%')
        expect(body).toContain('flex: 0 1 auto')
    })

    it('img 块级显示、高度自适应、宽度不超出容器', () => {
        const body = cssRuleBody(css, '.md-typeset .bz-image-row img')
        expect(body).toContain('display: block')
        expect(body).toContain('height: auto')
        expect(body).toContain('max-width: 100%')
        // 宽度由 figure 控制：img 填满 figure（百分比宽度写在 figure 上才相对行容器解析）
        expect(body).toContain('width: 100%')
    })

    it('figcaption 使用主题次要文字色变量，居中显示', () => {
        const body = cssRuleBody(css, '.md-typeset .bz-image-row figcaption')
        expect(body).toContain('color: var(--mdx-media-muted-color)')
        expect(body).toContain('text-align: center')
        expect(body).toContain('font-size: 0.85em')
        expect(body).toContain('line-height: 1.5')
        expect(body).toContain('margin-top: 0.4em')
    })

    it('窄屏（max-width: 600px）收窄图间距，允许自动换行', () => {
        const narrowStart = css.indexOf('@media screen and (max-width: 600px)')
        expect(narrowStart).toBeGreaterThan(-1)
        const narrowBlock = css.slice(narrowStart)
        expect(narrowBlock).toContain('.md-typeset .bz-image-row')
        expect(narrowBlock).toContain('gap: 8px')
        // flex-wrap 已在容器规则开启：窄屏继续自动换行
        expect(cssRuleBody(css, '.md-typeset .bz-image-row')).toContain('flex-wrap: wrap')
    })

    it('class 驱动的特殊格式：不写死主题色、不新增消毒白名单', () => {
        // 节标题在注释里：先在原始文本定位节起点，再去注释后断言规则体
        const sectionStart = cssSource.indexOf('六、并排图片行')
        expect(sectionStart).toBeGreaterThan(-1)
        const section = stripCssComments(cssSource.slice(sectionStart))
        // UI-01：颜色只走主题/mkdocs 变量，不出现硬编码 hex / rgb 色值
        expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
        expect(section).not.toMatch(/rgba?\(/)
        expect(section).toContain('var(--')
        // 样式只作用在既有消毒白名单结构上（div/figure/figcaption/img 的 class 与内联 style），
        // 不引用任何脚本/事件/远程资源，安全边界不放宽
        expect(section).not.toContain('url(')
        expect(section).not.toContain('<script')
    })

    it('main.ts 仍唯一引入 md-media.css（样式交付入口未丢失）', () => {
        const mainTs = readSource(MAIN_TS_PATH)
        expect(mainTs).toContain("import '@renderer/styles/material/md-media.css'")
    })
})

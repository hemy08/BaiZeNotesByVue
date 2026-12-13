// @vitest-environment jsdom
/**
 * 原始 HTML <img>（figure 格式插入图片）端到端回归：
 *
 * 缺陷：插入图片对话框（InsertImageDialog.vue）在设置宽度/对齐/图注时插入原始 HTML
 * `<figure style="…"><img src="./images/…" …><figcaption>…</figcaption></figure>`；
 * 预览 preRender 以前只转换 Markdown 图片语法，app:// 页面下原始 HTML 的相对 src 被解析为
 * app://baize/images/… → 404，图片不显示。
 *
 * 本文件覆盖「preRender 绝对化 → md.render → DOMPurify 消毒」完整链路（jsdom 环境，
 * 真实 markdown-it + 真实 DOMPurify），确认：
 * 1. figure/figcaption/img/style 在消毒后完整保留（排除「消毒把结构删掉」的假设）；
 * 2. src 为 app://local/<绝对路径>（app:// 模式下可经协议 handler 读取 → 图片可见）；
 * 3. 无活动文件时不误改原始相对 src（与 Markdown 图片口径一致）。
 */
import { describe, it, expect, afterEach } from 'vitest'
import {
    HemyRenderPreLocal,
    resetPreviewLocalRenderState,
    setPreviewActiveFilePath
} from '../../../src/renderer/src/components/Markdown/preview/preview-local-render'
import { createPreviewMarkdownIt } from '../../../src/renderer/src/components/Markdown/preview/preview-markdown-it'
import { SanitizePreviewHtml } from '../../../src/renderer/src/components/Markdown/preview/preview-sanitize'
import {
    resetAppProtocolStateForTesting,
    setAppProtocolActive
} from '../../../src/shared/protocol/app-protocol'

/** 与 InsertImageDialog 生成的 figure HTML 同构（对齐/宽度样式 + 图注） */
const FIGURE_HTML =
    '<figure style="text-align:center">' +
    '<img src="./images/pic.png" alt="image" title="" style="max-width:100%;height:auto">' +
    '<figcaption>图注</figcaption>' +
    '</figure>'

afterEach(() => {
    resetPreviewLocalRenderState()
    resetAppProtocolStateForTesting()
})

describe('原始 HTML <img> figure 端到端（preRender → md.render → DOMPurify）', () => {
    it('消毒后 figure/figcaption/img/style 保留，src 为 app://local/<绝对路径>', () => {
        setPreviewActiveFilePath('C:\\notes\\dir\\file.md')
        setAppProtocolActive(true)
        const md = createPreviewMarkdownIt()

        const sanitized = SanitizePreviewHtml(md.render(HemyRenderPreLocal(FIGURE_HTML)))

        // 结构未被消毒层删除（DOMPurify 默认 HTML profile 保留 figure/figcaption/img/style）
        expect(sanitized).toContain('<figure style="text-align:center">')
        expect(sanitized).toContain('<figcaption>图注</figcaption>')
        expect(sanitized).toContain('style="max-width:100%;height:auto"')
        // 相对 src 已绝对化为 app://local（app:// 模式），图片可被协议 handler 加载
        expect(sanitized).toContain('src="app://local/C:/notes/dir/images/pic.png"')
        expect(sanitized).not.toContain('src="./images/pic.png"')
    })

    it('无活动文件时保留原始相对 src（不误改）', () => {
        const md = createPreviewMarkdownIt()

        const sanitized = SanitizePreviewHtml(md.render(HemyRenderPreLocal(FIGURE_HTML)))

        expect(sanitized).toContain('src="./images/pic.png"')
        expect(sanitized).toContain('<figure')
        expect(sanitized).toContain('<figcaption>图注</figcaption>')
    })
})

/**
 * A8 粘贴 / 复制增强（默认开启，不受能力开关控制）中可复用、可测试的核心实现。
 *
 * 能力拆解：
 * 1. 粘贴 HTML → Markdown：剪贴板存在 `text/html` 时，优先判定「纯文本等价」——HTML 仅由
 *    div/span/br/p 等无格式语义标签构成、且文本内容与 text/plain 一致时，按纯文本原样插入
 *    （不走 turndown，避免 Monaco 语法高亮 HTML 被转成空行/硬换行并追加转义反斜杠）；
 *    其余 HTML 经 DOMParser 白名单清洗（剥离 script/style 等危险节点、事件属性与不安全
 *    URL 协议）后由 turndown 转 Markdown，且转换关闭文本转义（不新增任何 `\`）；
 *    图片剪贴板与纯文本剪贴板保持既有粘贴路径（Ctrl+V 命令 / 原生 paste 事件各自回退）。
 * 2. 复制为 Markdown / 复制为 HTML：HTML 输出对文本做转义并保留段落/换行基本结构；
 *    优先 `navigator.clipboard.write`，失败回退 `document.execCommand('copy')`。
 * 3. 粘贴图片手动命名（opt-in，2026-12-13 用户需求）：系统设置「功能 → 粘贴图片时手动命名」
 *    （feature flag `imagePasteNamePrompt`）开启且注入 `requestImageFileName` 回调时，图片分支
 *    先弹文件名输入框（默认建议名 `image-YYYYMMDD-HHmmss`，不含扩展名、由主进程按 MIME 补全）；
 *    用户取消则不插入图片。开关关闭/未注入回调时保持既有自动随机文件名行为。
 *
 * 设计约束：
 * - 纯函数（htmlToMarkdown / 纯文本等价判定 / selectionToHtml / sanitizeClipboardHtml）不依赖
 *   Monaco、可单测；无 DOMParser 时安全降级为既有回退路径；
 * - 编辑器写入统一走 hemy-editor-common 的既有 insert/replace 能力，不新开编辑通道；
 * - 剪贴板 HTML 大小上限 1 MiB，超限直接放弃转换（回退默认粘贴），避免卡顿。
 */
import type * as monaco from 'monaco-editor'
import TurndownService from 'turndown'
import { logger } from '../../../common/logger'
import { useFeatureFlags } from '../../../composables/useFeatureFlags'
import { EventHandleMaps, OnInsertAfterCursor, replaceSelection } from '../hemy/hemy-editor-common'

/** 剪贴板 HTML 转 Markdown 的最大字节数（UTF-8）；超限放弃转换 */
export const HTML_TO_MARKDOWN_MAX_BYTES = 1024 * 1024

/** 清洗保留的标签白名单（覆盖粘贴常见富文本结构，其余标签脱壳保留文本） */
const ALLOWED_TAGS = new Set([
    'a',
    'b',
    'blockquote',
    'br',
    'code',
    'dd',
    'del',
    'div',
    'dl',
    'dt',
    'em',
    'figcaption',
    'figure',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'img',
    'kbd',
    'li',
    'mark',
    'ol',
    'p',
    'pre',
    's',
    'span',
    'strike',
    'strong',
    'sub',
    'sup',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'tr',
    'u',
    'ul'
])

/** 危险/交互节点：整棵移除（不是脱壳），避免脚本、样式、表单、媒体资源进入转换 */
const DANGEROUS_TAGS = new Set([
    'applet',
    'audio',
    'base',
    'button',
    'canvas',
    'embed',
    'frame',
    'frameset',
    'iframe',
    'input',
    'link',
    'math',
    'meta',
    'noscript',
    'object',
    'option',
    'script',
    'select',
    'source',
    'style',
    'svg',
    'template',
    'textarea',
    'track',
    'video'
])

/** 允许保留的属性（其余属性一律移除，含 on* 事件属性与 style） */
const ALLOWED_ATTRIBUTES = new Set(['alt', 'class', 'colspan', 'href', 'rowspan', 'src', 'title'])

/** 代码语言 class（turndown 的围栏代码块按 `language-*` 识别语言） */
const CODE_LANGUAGE_CLASS_PATTERN = /^(?:language|lang)-[\w-]+$/i

/** href 允许的协议（相对路径/锚点不在此列表，按相对 URL 放行） */
const SAFE_HREF_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/** 统计 UTF-8 字节数（网页剪贴板 HTML 可能很大，仅用于上限判断） */
function utf8ByteLength(text: string): number {
    if (typeof TextEncoder !== 'undefined') {
        return new TextEncoder().encode(text).length
    }
    let bytes = 0
    for (const character of text) {
        const codePoint = character.codePointAt(0) ?? 0
        bytes += codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4
    }
    return bytes
}

/** 校验并归一化 URL 属性；不安全协议返回 null（调用方移除该属性） */
function sanitizeUrlAttribute(
    tagName: string,
    attributeName: string,
    rawValue: string
): string | null {
    const value = rawValue.trim()
    if (!value) {
        return null
    }
    const schemeMatch = value.match(/^([a-z][a-z0-9+.-]*):/i)
    if (!schemeMatch) {
        // 相对路径 / 锚点 / 协议相对（`//host`）
        return value
    }
    const scheme = `${schemeMatch[1].toLowerCase()}:`
    if (attributeName === 'src') {
        if (tagName !== 'img') {
            return null
        }
        if (scheme === 'data:') {
            return /^data:image\//i.test(value) ? value : null
        }
        return scheme === 'http:' || scheme === 'https:' ? value : null
    }
    // href：仅 http/https/mailto，禁止 data:/javascript: 等
    return SAFE_HREF_PROTOCOLS.has(scheme) ? value : null
}

/** 递归清洗容器内节点（危险节点整棵移除；非白名单标签脱壳保留文本） */
function sanitizeContainer(container: ParentNode): void {
    const elements = Array.from(container.querySelectorAll('*'))
    for (const element of elements) {
        if (!element.parentNode) {
            // 父节点已被整棵移除，跳过悬挂的子树节点
            continue
        }
        const tagName = element.tagName.toLowerCase()
        if (DANGEROUS_TAGS.has(tagName)) {
            element.remove()
            continue
        }
        if (!ALLOWED_TAGS.has(tagName)) {
            element.replaceWith(...Array.from(element.childNodes))
            continue
        }
        for (const attribute of Array.from(element.attributes)) {
            const attributeName = attribute.name.toLowerCase()
            if (!ALLOWED_ATTRIBUTES.has(attributeName)) {
                element.removeAttribute(attribute.name)
                continue
            }
            if (attributeName === 'class') {
                // class 仅保留代码语言标记（避免样式类进入 Markdown；turndown 依赖它识别语言）
                const languageClass = attribute.value
                    .split(/\s+/)
                    .find((token) => CODE_LANGUAGE_CLASS_PATTERN.test(token))
                if (tagName === 'code' && languageClass) {
                    element.setAttribute('class', languageClass)
                } else {
                    element.removeAttribute('class')
                }
                continue
            }
            if (attributeName === 'href' || attributeName === 'src') {
                const safeValue = sanitizeUrlAttribute(tagName, attributeName, attribute.value)
                if (safeValue === null) {
                    element.removeAttribute(attribute.name)
                } else if (safeValue !== attribute.value) {
                    element.setAttribute(attribute.name, safeValue)
                }
            }
        }
    }
}

/**
 * 清洗剪贴板 HTML：白名单标签 + 白名单属性 + URL 协议校验 + 危险节点移除。
 *
 * @returns 清洗后的 body 内 HTML；输入为空/超限/无 DOMParser 环境时返回空串
 */
export function sanitizeClipboardHtml(
    html: string,
    maxBytes: number = HTML_TO_MARKDOWN_MAX_BYTES
): string {
    if (!html || !html.trim() || utf8ByteLength(html) > maxBytes) {
        return ''
    }
    if (typeof DOMParser === 'undefined') {
        return ''
    }
    let document: Document
    try {
        document = new DOMParser().parseFromString(html, 'text/html')
    } catch (error) {
        logger.warn('[paste-enhance] 剪贴板 HTML 解析失败，已回退默认粘贴:', error)
        return ''
    }
    const body = document.body
    if (!body) {
        return ''
    }
    sanitizeContainer(body)
    return body.innerHTML
}

/**
 * 关闭文本转义所需的 turndown 实例扩展。
 *
 * 共享声明 turndown.d.ts 只声明本项目此前用到的构造与 `turndown()` 方法；`escape`
 * （实例方法，可覆盖为恒等）与 `addRule`（新规则内部前插、优先于内置规则）均存在于
 * turndown 运行时实现，本文件就地声明以避免改动作用域外的共享类型文件。
 */
interface EscapeFreeTurndownService extends TurndownService {
    /** 文本节点的 Markdown 转义函数（本文件覆盖为恒等，不再产生 `\`） */
    escape(text: string): string
    /** 注册转换规则（内部前插，优先于内置规则） */
    addRule(
        key: string,
        rule: { filter: string; replacement(content: string, node: Element): string }
    ): void
}

/** turndown 转换器（惰性单例：避免启动期创建与无 DOM 环境的构造失败） */
let turndownService: TurndownService | null = null

/** 取（或创建）配置好的 turndown 转换器；创建失败返回 null */
function getTurndownService(): TurndownService | null {
    if (turndownService) {
        return turndownService
    }
    try {
        const service = new TurndownService({
            headingStyle: 'atx',
            codeBlockStyle: 'fenced',
            bulletListMarker: '-',
            emDelimiter: '*',
            strongDelimiter: '**',
            linkStyle: 'inlined',
            hr: '---'
        }) as EscapeFreeTurndownService
        // 关闭文本转义：粘贴内容原样进入 Markdown，不再插入 `\#`、`\*`、`\[`、`` \` `` 等。
        // turndown 选项中没有对应配置项，唯一入口是实例方法 escape（process 内部以 self.escape 调用）。
        service.escape = (text: string): string => text
        // 内置图片规则在模块内部直接调用 escapeMarkdown（不经实例 escape），需整条覆盖：
        // alt/title 属文本，保持原样不转义；src 属链接目标词法，保留内置地址转义以保证合法。
        service.addRule('image', {
            filter: 'img',
            replacement(_content: string, node: Element): string {
                const rawSrc = node.getAttribute('src') ?? ''
                if (!rawSrc) {
                    return ''
                }
                const alt = (node.getAttribute('alt') ?? '').replace(/(\n+\s*)+/g, '\n')
                const title = (node.getAttribute('title') ?? '').replace(/(\n+\s*)+/g, '\n')
                const escapedSrc = rawSrc.replace(/([<>()])/g, '\\$1')
                const destination = escapedSrc.includes(' ') ? `<${escapedSrc}>` : escapedSrc
                const titlePart = title ? ` "${title}"` : ''
                return `![${alt}](${destination}${titlePart})`
            }
        })
        turndownService = service
        return turndownService
    } catch (error) {
        logger.warn('[paste-enhance] turndown 初始化失败，已回退默认粘贴:', error)
        return null
    }
}

/** 归一化 Markdown 换行与连续空行，去掉首尾空白 */
function normalizeMarkdown(markdown: string): string {
    return markdown
        .replace(/\r\n?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

/**
 * 剪贴板 HTML → Markdown。
 *
 * @param html 剪贴板 `text/html` 数据
 * @param maxBytes 大小上限（默认 1 MiB）
 * @returns Markdown 文本；空输入/超限/清洗后无内容/转换失败时返回空串（调用方回退默认粘贴）
 */
export function htmlToMarkdown(
    html: string,
    maxBytes: number = HTML_TO_MARKDOWN_MAX_BYTES
): string {
    if (!html || utf8ByteLength(html) > maxBytes) {
        return ''
    }
    const sanitizedHtml = sanitizeClipboardHtml(html, maxBytes)
    if (!sanitizedHtml.trim()) {
        return ''
    }
    const service = getTurndownService()
    if (!service) {
        return ''
    }
    try {
        return normalizeMarkdown(service.turndown(sanitizedHtml))
    } catch (error) {
        logger.warn('[paste-enhance] HTML 转 Markdown 失败，已回退默认粘贴:', error)
        return ''
    }
}

/* ==================== 纯文本等价判定 ====================
 * 背景：Monaco 默认「复制时保留语法高亮」，Ctrl+C 会同时写入 text/html（外层样式 div +
 * 每行 div/span + 空行 br）与等价的 text/plain。若把这类 HTML 交给 turndown，`<div>`
 * 边界会被重建为段落（多出空行）、文本还会被追加 Markdown 转义反斜杠。
 * 因此：仅由无格式语义标签构成、且文本内容与 text/plain 等价的 HTML 视为纯文本，
 * 直接插入 text/plain 原文（完全保真）。标签上的 style/class 等属性不参与判定，
 * 也不会进入插入内容（本路径只提取文本、从不插入 HTML），因此不影响安全边界。
 */

/** 「纯文本等价」允许的无格式语义标签：br/div/p 只表达换行，span 只表达行内分组 */
const PLAIN_TEXT_EQUIVALENT_TAGS = new Set(['br', 'div', 'p', 'span'])

/** DOM 节点类型常量（不依赖全局 Node 构造器，便于无 DOM 环境安全降级） */
const DOM_NODE_TYPE_ELEMENT = 1
const DOM_NODE_TYPE_TEXT = 3

/**
 * 从剪贴板 HTML 提取等价纯文本（`<br>` 与 div/p 块级边界视为换行）。
 *
 * 只接受无格式语义标签；出现其它标签（标题/列表/链接/图片/脚本等）时返回 null，
 * 由调用方改走「HTML 清洗 + turndown」路径。无 DOMParser 或解析失败同样返回 null。
 *
 * @returns 逐行拼接的文本；不符合纯文本等价前提时返回 null
 */
export function extractPlainTextFromClipboardHtml(html: string): string | null {
    if (!html || !html.trim() || typeof DOMParser === 'undefined') {
        return null
    }
    let document: Document
    try {
        document = new DOMParser().parseFromString(html, 'text/html')
    } catch {
        return null
    }
    const body = document.body
    if (!body) {
        return null
    }
    const lines: string[] = []
    let currentLine = ''
    /** 递归遍历单个节点；返回 false 表示出现非纯文本等价标签 */
    const appendNode = (node: Node): boolean => {
        if (node.nodeType === DOM_NODE_TYPE_TEXT) {
            currentLine += node.nodeValue ?? ''
            return true
        }
        if (node.nodeType !== DOM_NODE_TYPE_ELEMENT) {
            // 注释等节点不含可见文本，忽略
            return true
        }
        const element = node as Element
        const tagName = element.tagName.toLowerCase()
        if (!PLAIN_TEXT_EQUIVALENT_TAGS.has(tagName)) {
            return false
        }
        if (tagName === 'br') {
            lines.push(currentLine)
            currentLine = ''
            return true
        }
        const isBlock = tagName === 'div' || tagName === 'p'
        if (isBlock && currentLine) {
            // 块级元素开始：先结束前一段行内文本
            lines.push(currentLine)
            currentLine = ''
        }
        for (const child of Array.from(element.childNodes)) {
            if (!appendNode(child)) {
                return false
            }
        }
        if (isBlock && currentLine) {
            // 块级元素结束：非空内容单独成行；空块（如 `<div><br></div>`）的换行已由 br 表达
            lines.push(currentLine)
            currentLine = ''
        }
        return true
    }
    for (const child of Array.from(body.childNodes)) {
        if (!appendNode(child)) {
            return null
        }
    }
    if (currentLine) {
        lines.push(currentLine)
    }
    return lines.join('\n')
}

/**
 * 归一化剪贴板纯文本（仅用于「纯文本等价」比较，插入时仍用 text/plain 原文）：
 * - `\r\n`/`\r` → `\n`：Windows 剪贴板换行；
 * - `\u00a0` → 普通空格：Windows 下 Monaco 把行内连续空格写成 `&#160;`；
 * - 去掉行尾空白与首尾空行：块级边界/末尾 br 可能多出空行，归一化后不影响真实内容。
 */
export function normalizeClipboardPlainText(text: string): string {
    return text
        .replace(/\r\n?/g, '\n')
        .replace(/\u00a0/g, ' ')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/, ''))
        .join('\n')
        .replace(/^\n+/, '')
        .replace(/\n+$/, '')
}

/**
 * 判断剪贴板 HTML 是否可等价表示为纯文本：
 * 仅由无格式语义标签构成，且按 `br`/块级边界还原的文本与 text/plain 归一化后一致。
 */
export function isPlainTextEquivalentHtml(
    html: string,
    plainText: string,
    maxBytes: number = HTML_TO_MARKDOWN_MAX_BYTES
): boolean {
    if (!html || !plainText || utf8ByteLength(html) > maxBytes) {
        return false
    }
    const extractedText = extractPlainTextFromClipboardHtml(html)
    if (extractedText === null) {
        return false
    }
    return normalizeClipboardPlainText(extractedText) === normalizeClipboardPlainText(plainText)
}

/** 剪贴板 HTML 的插入方式：纯文本等价（原样插入）或 Markdown（turndown 转换） */
export type ClipboardInsertable =
    { kind: 'text'; text: string } | { kind: 'markdown'; markdown: string }

/**
 * 统一的剪贴板 HTML 解析（Ctrl+V 命令路径与原生 paste 事件路径共用同一判定/转换逻辑）：
 * 纯文本等价 → 返回 text/plain 原文；其余 HTML → 经清洗后转 Markdown（不做文本转义）。
 *
 * @param plainText 与 HTML 同源的 text/plain；缺失（undefined）时跳过纯文本等价判定
 * @returns 插入方式；空/超限/清洗后无内容/转换失败时返回 null（调用方回退默认粘贴）
 */
export function resolveClipboardInsertable(
    html: string,
    plainText?: string,
    maxBytes: number = HTML_TO_MARKDOWN_MAX_BYTES
): ClipboardInsertable | null {
    if (!html || utf8ByteLength(html) > maxBytes) {
        return null
    }
    if (plainText && isPlainTextEquivalentHtml(html, plainText, maxBytes)) {
        return { kind: 'text', text: plainText }
    }
    const markdown = htmlToMarkdown(html, maxBytes)
    return markdown ? { kind: 'markdown', markdown } : null
}

/** HTML 文本转义（复制为 HTML 时防止 Markdown 源码被当作标签解析） */
export function escapeHtmlText(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/**
 * 选区文本 → HTML（复制为 HTML）。
 *
 * 输出语义：文本全部转义（不解释 Markdown/HTML），空行分段为 `<p>`、段内换行为 `<br>`，
 * 既保证粘贴到富文本编辑器时保留基本段落结构，又不引入任何可执行内容。
 */
export function selectionToHtml(text: string): string {
    if (!text) {
        return ''
    }
    const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n{2,}/)
    const htmlParts: string[] = []
    for (const paragraph of paragraphs) {
        if (!paragraph.trim()) {
            continue
        }
        const lines = paragraph.split('\n').map((line) => escapeHtmlText(line))
        htmlParts.push(`<p>${lines.join('<br>')}</p>`)
    }
    return htmlParts.join('\n')
}

/** 剪贴板写入载荷：text/plain 与 text/html 任选其一或同时提供 */
export interface ClipboardPayload {
    text?: string
    html?: string
}

/** execCommand 回退：临时 copy 监听写入剪贴板（异步 Clipboard API 不可用/被拒时使用） */
function writeClipboardWithExecCommand(payload: ClipboardPayload): boolean {
    if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
        return false
    }
    const handleCopy = (event: ClipboardEvent): void => {
        const data = event.clipboardData
        if (!data) {
            return
        }
        if (payload.text !== undefined) {
            data.setData('text/plain', payload.text)
        }
        if (payload.html !== undefined) {
            data.setData('text/html', payload.html)
        }
        event.preventDefault()
    }
    document.addEventListener('copy', handleCopy, true)
    try {
        return document.execCommand('copy')
    } catch (error) {
        logger.warn('[paste-enhance] execCommand 复制失败:', error)
        return false
    } finally {
        document.removeEventListener('copy', handleCopy, true)
    }
}

/**
 * 写入剪贴板：优先异步 Clipboard API（可同时写 text/plain + text/html），
 * 失败（含权限拒绝、ClipboardItem 不可用）回退 `execCommand('copy')`。
 */
export async function writeClipboardPayload(payload: ClipboardPayload): Promise<boolean> {
    if (payload.text === undefined && payload.html === undefined) {
        return false
    }
    if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.write === 'function' &&
        typeof ClipboardItem === 'function'
    ) {
        try {
            const entries: Record<string, Blob> = {}
            if (payload.text !== undefined) {
                entries['text/plain'] = new Blob([payload.text], { type: 'text/plain' })
            }
            if (payload.html !== undefined) {
                entries['text/html'] = new Blob([payload.html], { type: 'text/html' })
            }
            await navigator.clipboard.write([new ClipboardItem(entries)])
            return true
        } catch (error) {
            logger.warn('[paste-enhance] Clipboard API 写入失败，回退 execCommand:', error)
        }
    }
    return writeClipboardWithExecCommand(payload)
}

/** 把 Markdown 插入当前选区（有选区替换、无选区插入光标处），换行按模型 EOL 归一化 */
export function insertMarkdownAtSelection(
    editor: monaco.editor.IStandaloneCodeEditor,
    markdown: string
): boolean {
    if (!markdown) {
        return false
    }
    const model = editor.getModel()
    if (!model) {
        return false
    }
    const eol = typeof model.getEOL === 'function' ? model.getEOL() : '\n'
    const text = markdown.replace(/\r\n?|\n/g, eol)
    const selection = editor.getSelection()
    if (selection && !selection.isEmpty()) {
        replaceSelection(editor, text, true, selection)
    } else {
        OnInsertAfterCursor(editor, text)
    }
    return true
}

/**
 * 把剪贴板解析结果写入编辑器，两条粘贴路径共用：
 * - 纯文本等价：走既有 EventHandleMaps.paste 通道（与既有纯文本粘贴一致，不做换行归一化）；
 * - Markdown：走既有 insertMarkdownAtSelection 通道（按模型 EOL 归一化）。
 *
 * @returns 是否已写入（Markdown 通道无 model 等失败时返回 false，调用方继续回退）
 */
export function applyClipboardInsertable(
    editor: monaco.editor.IStandaloneCodeEditor,
    insertable: ClipboardInsertable
): boolean {
    if (insertable.kind === 'text') {
        EventHandleMaps.paste(editor, insertable.text)
        return true
    }
    return insertMarkdownAtSelection(editor, insertable.markdown)
}

/* ==================== 键盘粘贴会话守卫 ====================
 * 应用既有行为：Ctrl+V 由编辑器命令接管（自定义命令读取剪贴板后插入），
 * 键盘粘贴通常不会触发原生 paste 事件；但个别运行时/输入法仍会触发。
 * 键盘命令开始到结束的短暂窗口内忽略原生 paste 监听，避免同一次粘贴插入两遍。
 */
/** 防止重复插入的守卫窗口（毫秒） */
export const KEYBOARD_PASTE_GUARD_MS = 1500
let keyboardPasteSessionDeadline = 0

/** 标记键盘粘贴开始（守卫窗口内忽略原生 paste 事件） */
export function beginKeyboardPasteSession(): void {
    keyboardPasteSessionDeadline = Date.now() + KEYBOARD_PASTE_GUARD_MS
}

/** 标记键盘粘贴结束（恢复原生 paste 事件处理） */
export function endKeyboardPasteSession(): void {
    keyboardPasteSessionDeadline = 0
}

/** 当前是否处于键盘粘贴守卫窗口 */
export function isKeyboardPasteSessionActive(): boolean {
    return Date.now() < keyboardPasteSessionDeadline
}

/** 读取剪贴板条目；不可用/被拒时返回空数组（调用方继续走纯文本回退） */
async function readClipboardItems(): Promise<readonly ClipboardItem[]> {
    if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.read !== 'function'
    ) {
        return []
    }
    try {
        return await navigator.clipboard.read()
    } catch (error) {
        // 权限被拒/安全策略下 read() 会抛错，此时仍可尝试 readText()
        logger.warn('[paste-enhance] 读取剪贴板条目失败，回退纯文本:', error)
        return []
    }
}

/**
 * 读取剪贴板条目内与 text/html 同源的 text/plain，供「纯文本等价」判定使用。
 *
 * @returns text/plain 原文；条目不含该类型或读取失败时返回 undefined（跳过等价判定）
 */
export async function readClipboardItemPlainText(item: ClipboardItem): Promise<string | undefined> {
    if (!item.types.includes('text/plain')) {
        return undefined
    }
    try {
        return await (await item.getType('text/plain')).text()
    } catch (error) {
        logger.warn('[paste-enhance] 剪贴板纯文本读取失败，按 HTML 处理:', error)
        return undefined
    }
}

/** Blob → data URL（图片粘贴仍复用既有 INSERT_IMAGE 通道，需要 data URL） */
function blobToDataUrl(blob: Blob): Promise<string | null> {
    if (typeof FileReader !== 'function') {
        return Promise.resolve(null)
    }
    return new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = () => {
            resolve(typeof reader.result === 'string' ? reader.result : null)
        }
        reader.onerror = () => {
            logger.warn('[paste-enhance] 图片剪贴板读取失败:', reader.error)
            resolve(null)
        }
        reader.readAsDataURL(blob)
    })
}

/** 剪贴板读取结果的归属（便于调用方/单测断言走了哪条粘贴路径） */
export type ClipboardPasteKind = 'html' | 'image' | 'text' | 'none'

/** 数字补零为两位（时间戳格式使用） */
function pad2(value: number): string {
    return String(value).padStart(2, '0')
}

/**
 * 生成粘贴图片的默认建议文件名（2026-12-13 用户需求：粘贴图片手动命名）。
 *
 * 形如 `image-20261213-113500`（`image-YYYYMMDD-HHmmss`，本地时间）：
 * - **不含扩展名**：扩展名统一由主进程按 data URL MIME 在图片扩展名白名单内补全
 *   （x-icon / 未知 MIME 回落 .png），渲染层不再重复 MIME→扩展名映射，避免两处口径漂移；
 * - `dataUrl` 参数保留为调用契约（正常调用方已保证是图片 data URL），便于后续按 MIME 扩展；
 * - `now` 可注入，便于单测固定时间断言格式。
 *
 * @param dataUrl 剪贴板图片的 data URL（当前仅作为契约参数）
 * @param now 生成时间戳参考时间（默认当前时间）
 * @returns 不含扩展名的建议文件名
 */
export function buildDefaultImagePasteFileName(dataUrl: string, now: Date = new Date()): string {
    // 扩展名由主进程补全，这里只生成「image-日期-时间」可读主体；显式声明参数为契约保留
    void dataUrl
    const datePart = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
    const timePart = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
    return `image-${datePart}-${timePart}`
}

/**
 * 键盘 Ctrl+V 粘贴的可选扩展（2026-12-13 用户需求：粘贴图片手动命名）。
 *
 * 图片手动命名仅在系统设置「功能 → 粘贴图片时手动命名」（feature flag
 * `imagePasteNamePrompt`）开启**且**注入了 {@link PasteFromSystemClipboardOptions.requestImageFileName}
 * 时生效；两者缺一时保持既有自动随机文件名行为（调用方无需关心开关状态）。
 */
export interface PasteFromSystemClipboardOptions {
    /**
     * 图片命名回调：传入默认建议文件名，返回用户确认的文件名（可含扩展名）；
     * 返回 null / 空串表示用户取消，本次粘贴不插入图片。
     */
    requestImageFileName?: (suggestedName: string) => Promise<string | null>
}

/**
 * 图片分支的手动命名决策（pasteFromSystemClipboard 内部使用）。
 *
 * @param dataUrl 剪贴板图片 data URL（用于生成默认建议名）
 * @param options 可选回调集合
 * @returns null=用户取消（不插入）；undefined=未启用/未注入回调（保持既有自动命名）；
 *          非空字符串=用户确认的文件名
 */
async function resolveImagePasteFileName(
    dataUrl: string,
    options: PasteFromSystemClipboardOptions
): Promise<string | null | undefined> {
    const { flags } = useFeatureFlags()
    // 开关关闭：保持既有自动随机文件名路径（零行为变化）
    if (flags.imagePasteNamePrompt !== true) {
        return undefined
    }
    const requestImageFileName = options.requestImageFileName
    // 开关开启但调用方未注入回调（其他编辑器/测试替身）：安全降级为既有自动命名，不丢粘贴能力
    if (typeof requestImageFileName !== 'function') {
        return undefined
    }
    const suggestedName = buildDefaultImagePasteFileName(dataUrl)
    const confirmedName = await requestImageFileName(suggestedName)
    const trimmedName = typeof confirmedName === 'string' ? confirmedName.trim() : ''
    return trimmedName.length > 0 ? trimmedName : null
}

/**
 * 键盘 Ctrl+V 粘贴入口：图片 → 既有 INSERT_IMAGE 通道；HTML → Markdown；
 * 其余 → 既有纯文本插入。任何一步失败都回退到后续通道，不静默吞掉整次粘贴。
 *
 * @param editor 目标编辑器
 * @param options 可选扩展：图片手动命名回调（开关由 feature flag 控制，见上）
 */
export async function pasteFromSystemClipboard(
    editor: monaco.editor.IStandaloneCodeEditor,
    options: PasteFromSystemClipboardOptions = {}
): Promise<ClipboardPasteKind> {
    beginKeyboardPasteSession()
    try {
        if (typeof navigator === 'undefined' || !navigator.clipboard) {
            return 'none'
        }
        const clipboard = navigator.clipboard
        const items = await readClipboardItems()

        // 1) 图片优先：与原 Ctrl+V 行为一致（图片不进入文本/Markdown 通道）
        for (const item of items) {
            const imageType = item.types.find(
                (type) => type === 'image/png' || type === 'image/jpeg'
            )
            if (!imageType) {
                continue
            }
            let dataUrl: string | null = null
            try {
                dataUrl = await blobToDataUrl(await item.getType(imageType))
            } catch (error) {
                logger.warn('[paste-enhance] 图片剪贴板读取失败，继续尝试文本:', error)
            }
            if (dataUrl) {
                // 2026-12-13（用户需求）：手动命名开关开启且注入回调时先弹文件名输入框。
                // 用户在对话框取消 → 本次粘贴不插入图片、也不回退文本通道，直接返回 'none'。
                const requestedName = await resolveImagePasteFileName(dataUrl, options)
                if (requestedName === null) {
                    return 'none'
                }
                if (requestedName) {
                    // 用户确认命名：随既有 INSERT_IMAGE 通道携带文件名（主进程补全/校验扩展名）
                    EventHandleMaps.insertimage(dataUrl, requestedName)
                } else {
                    // 未启用/未注入回调：保持既有自动随机文件名行为
                    EventHandleMaps.insertimage(dataUrl)
                }
                return 'image'
            }
        }

        // 2) HTML：纯文本等价优先（原样插入 text/plain），其余 HTML → Markdown
        //    （转换失败/超限时继续走纯文本，保持既有行为）
        for (const item of items) {
            if (!item.types.includes('text/html')) {
                continue
            }
            try {
                const html = await (await item.getType('text/html')).text()
                const plainText = await readClipboardItemPlainText(item)
                const insertable = resolveClipboardInsertable(html, plainText)
                if (!insertable || !applyClipboardInsertable(editor, insertable)) {
                    continue
                }
                return insertable.kind === 'text' ? 'text' : 'html'
            } catch (error) {
                logger.warn('[paste-enhance] 剪贴板 HTML 读取失败，回退纯文本:', error)
            }
        }

        // 3) 纯文本：与原 Ctrl+V 行为一致
        if (typeof clipboard.readText === 'function') {
            const text = await clipboard.readText()
            EventHandleMaps.paste(editor, text)
            return 'text'
        }
        return 'none'
    } catch (error) {
        logger.warn('[paste-enhance] 粘贴失败，已取消本次粘贴:', error)
        return 'none'
    } finally {
        endKeyboardPasteSession()
    }
}

/** 粘贴增强监听句柄 */
export interface PasteEnhanceDisposable {
    dispose(): void
}

/** 剪贴板 DataTransfer 中是否含图片文件（含图片时保持既有图片粘贴路径，不拦截） */
function hasImageFile(data: DataTransfer): boolean {
    for (let index = 0; index < data.items.length; index++) {
        const item = data.items[index]
        if (item && item.kind === 'file' && item.type.startsWith('image/')) {
            return true
        }
    }
    return false
}

/**
 * 处理原生 paste 事件（DOM capture）：剪贴板有 HTML 且成功转换插入时拦截默认粘贴。
 *
 * @returns 是否已拦截（true 表示调用方不应再执行默认粘贴）
 */
export function handleNativePasteEvent(
    editor: monaco.editor.IStandaloneCodeEditor,
    event: ClipboardEvent
): boolean {
    if (isKeyboardPasteSessionActive()) {
        // 键盘命令正在处理同一次粘贴，避免重复插入
        return false
    }
    const clipboardData = event.clipboardData
    if (!clipboardData) {
        return false
    }
    if (hasImageFile(clipboardData)) {
        // 图片粘贴保持既有路径
        return false
    }
    let html: string
    let plainText: string | undefined
    try {
        html = clipboardData.getData('text/html')
        plainText = clipboardData.getData('text/plain') || undefined
    } catch {
        return false
    }
    if (!html) {
        // 纯文本走默认粘贴
        return false
    }
    const insertable = resolveClipboardInsertable(html, plainText)
    if (!insertable || !applyClipboardInsertable(editor, insertable)) {
        // 无法转换/插入时放行默认粘贴（保持既有回退语义）
        return false
    }
    event.preventDefault()
    event.stopPropagation()
    return true
}

/**
 * 给编辑器 DOM 根节点注册原生 paste 捕获监听（覆盖右键菜单/原生菜单粘贴等非 Ctrl+V 命令路径）。
 *
 * @returns 监听句柄；编辑器无 DOM 根节点时返回 null
 */
export function attachPasteEnhance(
    editor: monaco.editor.IStandaloneCodeEditor
): PasteEnhanceDisposable | null {
    if (!editor || typeof editor.getDomNode !== 'function') {
        return null
    }
    const domNode = editor.getDomNode()
    if (!domNode || typeof domNode.addEventListener !== 'function') {
        return null
    }
    const handler = (event: ClipboardEvent): void => {
        handleNativePasteEvent(editor, event)
    }
    domNode.addEventListener('paste', handler, true)
    return {
        dispose(): void {
            domNode.removeEventListener('paste', handler, true)
        }
    }
}

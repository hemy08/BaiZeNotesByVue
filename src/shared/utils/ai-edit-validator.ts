/**
 * 1.5.8 Wave 4a：AI 编辑输出通用校验器（4 类 + 无校验，UI 提示「重试 / 取消」）
 *
 * ## 背景（REQ-AI-EDIT-02 风险缓解）
 * 小模型对 Mermaid / Markdown 表格 / front matter 的格式输出不稳定，直接应用会破坏文档。
 * 因此在「模型输出」与「diff 预览」之间加一道**确定性校验**：
 * - markdown：非空 + 代码围栏配平（整段被代码围栏包裹时自动脱壳）；
 * - table：至少 2 列 + 表头 + 分隔行（`|---|`），并只保留表格本身（丢弃解释文字）；
 * - mermaid：首行必须为 diagram 关键字（graph / flowchart / sequenceDiagram / mindmap 等），
 *   统一补齐 ```mermaid 围栏；
 * - yaml-front-matter：`---` 包裹 + 可解析的键值行（模型漏包裹但内容全是键值时自动补包裹）；
 * - none：仅非空校验。
 *
 * ## 边界
 * - 纯函数：shared 叶子层，不依赖 node/electron/vue/DOM，也不依赖 i18n 词典；
 * - 失败返回**结构化 code + i18n messageKey**，由渲染层 `t(messageKey)` 展示（I18N-08）；
 * - 校验只做「形状」判定，不做语义/事实正确性判断（由用户在 diff 预览中确认）。
 */
import type { AiEditValidatorKind } from '../constants/ai/ai-edit-actions'

/** 校验失败码（UI/测试断言共用） */
export type AiEditValidationCode =
    'EMPTY' | 'MARKDOWN_FENCE_UNBALANCED' | 'TABLE_INVALID' | 'MERMAID_INVALID' | 'YAML_INVALID'

/** 校验成功：text 为归一化后的可应用文本 */
export interface AiEditValidationSuccess {
    ok: true
    text: string
}

/** 校验失败：code 稳定、messageKey 由 UI 解析为可读提示 */
export interface AiEditValidationFailure {
    ok: false
    code: AiEditValidationCode
    /** 可读提示 i18n key（`editorUi.aiEdit.validation.*`） */
    messageKey: string
    /** 失败定位细节（英文/中性描述，只用于日志与调试，不直接展示） */
    detail?: string
}

/** 校验结果 */
export type AiEditValidationResult = AiEditValidationSuccess | AiEditValidationFailure

/** 失败码 → i18n 提示 key（两语言词典同键） */
export const AI_EDIT_VALIDATION_MESSAGE_KEYS: Record<AiEditValidationCode, string> = {
    EMPTY: 'editorUi.aiEdit.validation.empty',
    MARKDOWN_FENCE_UNBALANCED: 'editorUi.aiEdit.validation.markdownFence',
    TABLE_INVALID: 'editorUi.aiEdit.validation.tableInvalid',
    MERMAID_INVALID: 'editorUi.aiEdit.validation.mermaidInvalid',
    YAML_INVALID: 'editorUi.aiEdit.validation.yamlInvalid'
}

/** 校验失败构造 */
function validationFailure(code: AiEditValidationCode, detail?: string): AiEditValidationFailure {
    return {
        ok: false,
        code,
        messageKey: AI_EDIT_VALIDATION_MESSAGE_KEYS[code],
        ...(detail ? { detail } : {})
    }
}

/** 归一化模型输出：非字符串按空串；统一换行并去掉首尾空白（保留内部结构） */
export function normalizeAiEditOutput(rawOutput: unknown): string {
    if (typeof rawOutput !== 'string') {
        return ''
    }
    return rawOutput.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim()
}

/** 拆分为行（不丢弃末尾空行，由调用方按需 trim） */
function splitOutputLines(text: string): string[] {
    return text.split('\n')
}

/** 代码围栏行匹配（``` 开头，允许语言标识与行尾空白） */
const FENCE_OPEN_PATTERN = /^```([A-Za-z0-9_+-]*)\s*$/

/** 代码围栏关闭行匹配（``` 后可跟空白） */
const FENCE_CLOSE_PATTERN = /^```\s*$/

/** 解析「整段被一个代码围栏包裹」的情况（首行为围栏、末尾非空行为关闭围栏） */
function parseWholeFence(text: string): { info: string; inner: string } | null {
    const lines = splitOutputLines(text)
    if (lines.length < 2) {
        return null
    }
    const openMatch = FENCE_OPEN_PATTERN.exec(lines[0].trim())
    if (!openMatch) {
        return null
    }
    let lastIndex = lines.length - 1
    while (lastIndex > 0 && lines[lastIndex].trim().length === 0) {
        lastIndex -= 1
    }
    if (lastIndex <= 0 || !FENCE_CLOSE_PATTERN.test(lines[lastIndex].trim())) {
        return null
    }
    return { info: openMatch[1], inner: lines.slice(1, lastIndex).join('\n') }
}

/** 提取首个语言标识命中白名单的代码围栏块内容 */
function extractFenceBlock(text: string, allowedInfos: ReadonlySet<string>): string | null {
    const lines = splitOutputLines(text)
    for (let index = 0; index < lines.length; index += 1) {
        const openMatch = FENCE_OPEN_PATTERN.exec(lines[index].trim())
        if (!openMatch || !allowedInfos.has(openMatch[1].toLowerCase())) {
            continue
        }
        for (let closeIndex = index + 1; closeIndex < lines.length; closeIndex += 1) {
            if (FENCE_CLOSE_PATTERN.test(lines[closeIndex].trim())) {
                return lines.slice(index + 1, closeIndex).join('\n')
            }
        }
        return null
    }
    return null
}

/**
 * 脱掉「整段输出被代码围栏包裹」的外壳（语言标识命中白名单时）。
 *
 * 说明：小模型常把整篇结果包进 ```markdown … ``` 或裸 ``` 中；不脱壳会导致应用后
 * 文档里出现多余围栏。若围栏语言不在白名单（如 ```json 代码块本身就是结果）则原样保留。
 */
function unwrapWholeFence(text: string, allowedInfos: ReadonlySet<string>): string {
    const fenced = parseWholeFence(text)
    if (!fenced || !allowedInfos.has(fenced.info.toLowerCase())) {
        return text
    }
    const inner = fenced.inner.trim()
    return inner.length > 0 ? inner : text
}

/** 代码围栏配平统计（行首 ``` 逐个切换开/关；奇数 = 不配平） */
function hasBalancedFences(text: string): boolean {
    let depth = 0
    for (const line of splitOutputLines(text)) {
        if (line.trim().startsWith('```')) {
            depth += 1
        }
    }
    return depth % 2 === 0
}

/** Markdown 校验：非空 + 围栏配平（整段 ```markdown / 裸 ``` 自动脱壳） */
function validateMarkdown(text: string): AiEditValidationResult {
    if (text.length === 0) {
        return validationFailure('EMPTY')
    }
    const unwrapped = unwrapWholeFence(text, new Set(['', 'markdown', 'md']))
    if (!hasBalancedFences(unwrapped)) {
        return validationFailure('MARKDOWN_FENCE_UNBALANCED', 'odd number of ``` fences')
    }
    return { ok: true, text: unwrapped }
}

/** 解析表格行：去掉首尾竖线后按 | 拆分并 trim；不含竖线返回 null */
function parseTableRow(line: string): string[] | null {
    const trimmed = line.trim()
    if (!trimmed.includes('|')) {
        return null
    }
    const withoutEdges = trimmed.replace(/^\|/, '').replace(/\|$/, '')
    return withoutEdges.split('|').map((cell) => cell.trim())
}

/** 表格分隔行单元格（允许 :--- / ---: / :---: 与任意数量 -） */
const TABLE_SEPARATOR_CELL_PATTERN = /^:?-+:?$/

/**
 * Markdown 表格校验：至少 2 列 + 表头行 + 分隔行；只返回表格区块（丢弃解释文字）。
 */
function validateTable(text: string): AiEditValidationResult {
    if (text.length === 0) {
        return validationFailure('EMPTY')
    }
    const unwrapped = unwrapWholeFence(text, new Set(['', 'markdown', 'md', 'table']))
    const lines = splitOutputLines(unwrapped)
    const startIndex = lines.findIndex((line) => line.includes('|'))
    if (startIndex < 0) {
        return validationFailure('TABLE_INVALID', 'no table row found')
    }
    const block: string[] = []
    for (let index = startIndex; index < lines.length; index += 1) {
        const line = lines[index]
        if (line.trim().length === 0 || !line.includes('|')) {
            break
        }
        block.push(line.trim())
    }
    if (block.length < 2) {
        return validationFailure('TABLE_INVALID', 'missing header or separator row')
    }
    const headerCells = parseTableRow(block[0])
    const separatorCells = parseTableRow(block[1])
    if (!headerCells || !separatorCells) {
        return validationFailure('TABLE_INVALID', 'invalid header/separator row')
    }
    if (headerCells.length < 2) {
        return validationFailure('TABLE_INVALID', 'table needs at least 2 columns')
    }
    if (separatorCells.length !== headerCells.length) {
        return validationFailure('TABLE_INVALID', 'separator column count mismatch')
    }
    if (!separatorCells.every((cell) => TABLE_SEPARATOR_CELL_PATTERN.test(cell))) {
        return validationFailure('TABLE_INVALID', 'separator row is not a valid alignment row')
    }
    if (headerCells.some((cell) => cell.length === 0)) {
        return validationFailure('TABLE_INVALID', 'empty header cell')
    }
    // 只保留列数与表头一致的数据行，避免半截行破坏表格
    const dataRows = block
        .slice(2)
        .filter((row) => (parseTableRow(row) ?? []).length === headerCells.length)
    return { ok: true, text: [block[0], block[1], ...dataRows].join('\n') }
}

/** Mermaid diagram 首行关键字（大小写敏感：驼峰类型按官方写法） */
const MERMAID_DIAGRAM_KEYWORDS: readonly string[] = [
    'graph',
    'flowchart',
    'sequenceDiagram',
    'classDiagram',
    'classDiagram-v2',
    'stateDiagram',
    'stateDiagram-v2',
    'erDiagram',
    'journey',
    'gantt',
    'pie',
    'quadrantChart',
    'requirementDiagram',
    'gitGraph',
    'mindmap',
    'timeline',
    'sankey-beta',
    'xychart-beta',
    'block-beta',
    'packet-beta',
    'architecture-beta',
    'C4Context',
    'C4Container',
    'C4Component',
    'C4Dynamic',
    'C4Deployment'
]

/** 是否为合法 Mermaid 图首行（允许前后空白；`%%` 注释/指令行跳过） */
function isMermaidDiagramStart(line: string): boolean {
    const trimmed = line.trim()
    return MERMAID_DIAGRAM_KEYWORDS.some(
        (keyword) => trimmed === keyword || trimmed.startsWith(`${keyword} `)
    )
}

/**
 * Mermaid 校验：首行 diagram 关键字；结果统一输出 ```mermaid 围栏代码块。
 */
function validateMermaid(text: string): AiEditValidationResult {
    if (text.length === 0) {
        return validationFailure('EMPTY')
    }
    let diagram: string
    const fenced = extractFenceBlock(text, new Set(['mermaid']))
    if (fenced !== null) {
        diagram = fenced.trim()
    } else if (!text.includes('```')) {
        diagram = text.trim()
    } else {
        return validationFailure('MERMAID_INVALID', 'mermaid fenced block not found')
    }
    const firstLine = splitOutputLines(diagram).find(
        (line) => line.trim().length > 0 && !line.trim().startsWith('%%')
    )
    if (!firstLine || !isMermaidDiagramStart(firstLine)) {
        return validationFailure('MERMAID_INVALID', 'missing diagram keyword on first line')
    }
    return { ok: true, text: `\`\`\`mermaid\n${diagram}\n\`\`\`` }
}

/** front matter 顶层键（字母/下划线开头，允许数字/点/连字符） */
const YAML_TOP_LEVEL_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*:\s*\S?/

/** front matter 嵌套键（缩进后的 key:） */
const YAML_NESTED_KEY_PATTERN = /^\s+[A-Za-z_][A-Za-z0-9_.-]*:/

/** front matter 列表项（缩进后的 `- `） */
const YAML_LIST_ITEM_PATTERN = /^\s*-\s+\S/

/** YAML front matter 分隔行 */
const FRONT_MATTER_DELIMITER = '---'

/** 判断一组行是否全部是合法的 front matter 键值内容（允许空行与 # 注释） */
function isFrontMatterBody(lines: readonly string[]): boolean {
    let entryCount = 0
    for (const line of lines) {
        const trimmed = line.trim()
        if (trimmed.length === 0 || trimmed.startsWith('#')) {
            continue
        }
        if (
            YAML_TOP_LEVEL_KEY_PATTERN.test(line) ||
            YAML_NESTED_KEY_PATTERN.test(line) ||
            YAML_LIST_ITEM_PATTERN.test(line)
        ) {
            entryCount += 1
            continue
        }
        return false
    }
    return entryCount > 0
}

/**
 * YAML front matter 校验：`---` 包裹 + 可解析键值行；模型漏包裹但内容全是键值时自动补包裹。
 */
function validateYamlFrontMatter(text: string): AiEditValidationResult {
    if (text.length === 0) {
        return validationFailure('EMPTY')
    }
    let body = text
    const wholeFenced = parseWholeFence(text)
    if (
        wholeFenced &&
        ['yaml', 'yml', 'front-matter', 'markdown', 'md', ''].includes(
            wholeFenced.info.toLowerCase()
        )
    ) {
        body = wholeFenced.inner.trim()
    } else {
        const fenced = extractFenceBlock(text, new Set(['yaml', 'yml']))
        if (fenced !== null) {
            body = fenced.trim()
        }
    }
    const lines = splitOutputLines(body)
    if (lines.length > 0 && lines[0].trim() === FRONT_MATTER_DELIMITER) {
        let closeIndex = -1
        for (let index = 1; index < lines.length; index += 1) {
            if (lines[index].trim() === FRONT_MATTER_DELIMITER) {
                closeIndex = index
                break
            }
        }
        if (closeIndex < 0) {
            return validationFailure('YAML_INVALID', 'front matter delimiter not closed')
        }
        const trailing = lines.slice(closeIndex + 1).filter((line) => line.trim().length > 0)
        if (trailing.length > 0) {
            return validationFailure('YAML_INVALID', 'unexpected content after front matter')
        }
        const innerLines = lines.slice(1, closeIndex)
        if (!isFrontMatterBody(innerLines)) {
            return validationFailure('YAML_INVALID', 'invalid front matter key/value lines')
        }
        return {
            ok: true,
            text: `${FRONT_MATTER_DELIMITER}\n${innerLines.join('\n').trim()}\n${FRONT_MATTER_DELIMITER}`
        }
    }
    // 无 --- 包裹：内容全部是键值行时自动补包裹（提升小模型输出可用率）
    if (!isFrontMatterBody(lines)) {
        return validationFailure('YAML_INVALID', 'front matter delimiters missing')
    }
    return {
        ok: true,
        text: `${FRONT_MATTER_DELIMITER}\n${lines.join('\n').trim()}\n${FRONT_MATTER_DELIMITER}`
    }
}

/** 无校验：仅要求非空（保留原文，不做任何格式改写） */
function validateNone(text: string): AiEditValidationResult {
    if (text.length === 0) {
        return validationFailure('EMPTY')
    }
    return { ok: true, text }
}

/**
 * 按动作 `validator` 校验并归一化模型输出。
 *
 * @param validator 校验器类型（动作定义中的 `validator` 字段）
 * @param rawOutput 模型原始输出
 */
export function validateAiEditOutput(
    validator: AiEditValidatorKind,
    rawOutput: unknown
): AiEditValidationResult {
    const text = normalizeAiEditOutput(rawOutput)
    switch (validator) {
        case 'markdown':
            return validateMarkdown(text)
        case 'table':
            return validateTable(text)
        case 'mermaid':
            return validateMermaid(text)
        case 'yaml-front-matter':
            return validateYamlFrontMatter(text)
        case 'none':
        default:
            return validateNone(text)
    }
}

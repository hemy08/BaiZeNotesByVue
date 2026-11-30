/**
 * 1.5.8 Wave 2：AI 写工具的「渲染层编辑器执行」实现（apply_edit / insert_generated）
 *
 * ## 职责
 * `apply_edit` 与 `insert_generated`（target=current-document）**不写盘**：用户在审批框
 * 点击「应用」后，由本模块通过 Monaco 编辑事务（`pushUndoStop` + `executeEdits`）修改
 * 当前文档，可被用户 Ctrl+Z 撤销（与「AI 编辑动作」链路口径一致）。
 *
 * ## 安全/精确性
 * - apply_edit 要求 `oldText` 在当前文档中**恰好出现一次**（0 次 = 未找到；多次 = 歧义），
 *   避免误改；失败返回结构化 code，不修改文档；
 * - 只允许操作**当前打开的文档**（`path` 必须与当前文档相对路径匹配）；
 * - 编辑器不可用（未打开/未挂载 Monaco）时返回 EDITOR_UNAVAILABLE，不做任何降级写盘；
 * - 本模块只依赖一个最小 editor 接口，单测可注入替身，不拉起真实 Monaco。
 *
 * ## 与主进程边界
 * 主进程 `agent-tools.ts` 对 apply_edit / insert_generated(current-document) 返回
 * `UNSUPPORTED_TOOL`（不写盘）；写入完全发生在渲染层编辑器事务中。
 */
import type { LlmAiEditorExecutionResult } from './llm-ai-agent'
import { t } from '../../../common/i18n'

/** Monaco 折叠选区（IRange 子集） */
export interface AiEditorRange {
    startLineNumber: number
    startColumn: number
    endLineNumber: number
    endColumn: number
}

/** Monaco 位置（IPosition 子集） */
export interface AiEditorPosition {
    lineNumber: number
    column: number
}

/** Monaco 文本模型最小接口（单测替身只需实现这些方法） */
export interface AiEditorModelLike {
    getValue: () => string
    getPositionAt: (offset: number) => AiEditorPosition
    getLineCount: () => number
    getLineMaxColumn: (lineNumber: number) => number
}

/** Monaco 独立编辑器最小接口 */
export interface AiEditorLike {
    getModel: () => AiEditorModelLike | null
    getPosition: () => AiEditorPosition | null
    pushUndoStop: () => void
    executeEdits: (
        source: string,
        edits: Array<{ range: AiEditorRange; text: string; forceMoveMarkers?: boolean }>
    ) => unknown
}

/** 编辑器执行选项 */
export interface AiEditorToolOptions {
    /** 当前活动编辑器（`getActiveEditor()`；未挂载为 null） */
    editor: AiEditorLike | null
    /** 当前文档绝对路径（`llmWikiEditorContext.documentPath`；空 = 未打开文档） */
    currentDocumentPath: string
}

/** 统一失败结构 */
function editorFailure(code: string, error: string): LlmAiEditorExecutionResult {
    return { ok: false, code, error }
}

/** 归一化路径为 posix（比较用） */
function toPosix(value: string): string {
    return value.replace(/\\/g, '/')
}

/**
 * 判断 apply_edit 的 path 是否指向当前文档。
 *
 * 工作区相对路径（如 `wiki/topics/a.md`）与当前文档绝对路径（`E:/ws/wiki/topics/a.md`）
 * 通过「后缀匹配 + 段边界」比较，兼容 Windows 分隔符与大小写差异（Windows 下小写比较）。
 */
export function isCurrentDocumentPath(relativePath: string, currentDocumentPath: string): boolean {
    const relative = toPosix(relativePath).trim()
    const absolute = toPosix(currentDocumentPath).trim()
    if (relative.length === 0 || absolute.length === 0) {
        return false
    }
    const caseInsensitive = /^[A-Za-z]:/.test(absolute)
    const normalizedRelative = caseInsensitive ? relative.toLowerCase() : relative
    const normalizedAbsolute = caseInsensitive ? absolute.toLowerCase() : absolute
    if (normalizedAbsolute === normalizedRelative) {
        return true
    }
    return normalizedAbsolute.endsWith(`/${normalizedRelative}`)
}

/** 输入字段读取（非字符串按空串处理；长度上限由主进程 schema 保证） */
function readString(input: Record<string, unknown>, key: string): string {
    return typeof input[key] === 'string' ? (input[key] as string) : ''
}

/** `apply_edit`：精确替换当前文档中的一段文本（Monaco 可撤销事务） */
function executeApplyEdit(
    input: Record<string, unknown>,
    options: AiEditorToolOptions,
    model: AiEditorModelLike,
    editor: AiEditorLike
): LlmAiEditorExecutionResult {
    const targetPath = readString(input, 'path').trim()
    const oldText = readString(input, 'oldText')
    const newText = readString(input, 'newText')
    if (targetPath.length === 0 || oldText.length === 0) {
        return editorFailure('INVALID_INPUT', t('editorUi.aiAgent.approval.invalidEditPayload'))
    }
    if (!isCurrentDocumentPath(targetPath, options.currentDocumentPath)) {
        return editorFailure(
            'TARGET_NOT_CURRENT_DOCUMENT',
            t('editorUi.aiAgent.approval.targetNotCurrentDocument')
        )
    }
    const content = model.getValue()
    const occurrences = content.split(oldText).length - 1
    if (occurrences === 0) {
        return editorFailure('OLD_TEXT_NOT_FOUND', t('editorUi.aiAgent.approval.oldTextNotFound'))
    }
    if (occurrences > 1) {
        return editorFailure('OLD_TEXT_AMBIGUOUS', t('editorUi.aiAgent.approval.oldTextAmbiguous'))
    }
    const startOffset = content.indexOf(oldText)
    if (startOffset < 0) {
        return editorFailure('OLD_TEXT_NOT_FOUND', t('editorUi.aiAgent.approval.oldTextNotFound'))
    }
    const start = model.getPositionAt(startOffset)
    const end = model.getPositionAt(startOffset + oldText.length)
    const range: AiEditorRange = {
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column
    }
    editor.pushUndoStop()
    editor.executeEdits('ai-apply-edit', [{ range, text: newText, forceMoveMarkers: true }])
    editor.pushUndoStop()
    return {
        ok: true,
        result: JSON.stringify({
            ok: true,
            toolId: 'apply_edit',
            target: 'editor',
            path: targetPath,
            replacements: 1
        })
    }
}

/** 计算插入文本（文档末尾插入时自动补分隔换行，不破坏既有 Markdown 结构） */
export function buildInsertionText(
    existingContent: string,
    content: string,
    position: 'end' | 'cursor'
): string {
    if (position !== 'end' || existingContent.length === 0) {
        return content
    }
    return existingContent.endsWith('\n') ? content : `\n${content}`
}

/** `insert_generated`（current-document）：在当前文档末尾/光标处插入生成内容 */
function executeInsertGenerated(
    input: Record<string, unknown>,
    model: AiEditorModelLike,
    editor: AiEditorLike
): LlmAiEditorExecutionResult {
    const content = readString(input, 'content')
    if (content.length === 0) {
        return editorFailure('INVALID_INPUT', t('editorUi.aiAgent.approval.invalidInsertPayload'))
    }
    const position = input.position === 'cursor' ? 'cursor' : 'end'
    const existing = model.getValue()
    const insertion = buildInsertionText(existing, content, position)
    let range: AiEditorRange
    if (position === 'cursor') {
        const cursor = editor.getPosition()
        if (cursor === null) {
            return editorFailure(
                'EDITOR_UNAVAILABLE',
                t('editorUi.aiAgent.approval.editorUnavailable')
            )
        }
        range = {
            startLineNumber: cursor.lineNumber,
            startColumn: cursor.column,
            endLineNumber: cursor.lineNumber,
            endColumn: cursor.column
        }
    } else {
        const lastLine = model.getLineCount()
        const lastColumn = model.getLineMaxColumn(lastLine)
        range = {
            startLineNumber: lastLine,
            startColumn: lastColumn,
            endLineNumber: lastLine,
            endColumn: lastColumn
        }
    }
    editor.pushUndoStop()
    editor.executeEdits('ai-insert-generated', [{ range, text: insertion, forceMoveMarkers: true }])
    editor.pushUndoStop()
    return {
        ok: true,
        result: JSON.stringify({
            ok: true,
            toolId: 'insert_generated',
            target: 'current-document',
            position,
            chars: insertion.length
        })
    }
}

/**
 * 执行「编辑器内写工具」（apply_edit / insert_generated current-document）。
 *
 * @param toolId 工具 id（只接受 apply_edit / insert_generated）
 * @param input 工具入参（主进程 schema 已校验；本函数再做编辑器侧精确校验）
 * @param options 当前编辑器与当前文档路径
 */
export function executeEditorTool(
    toolId: string,
    input: Record<string, unknown>,
    options: AiEditorToolOptions
): LlmAiEditorExecutionResult {
    const editor = options.editor
    const model = editor?.getModel() ?? null
    if (editor === null || model === null) {
        return editorFailure('EDITOR_UNAVAILABLE', t('editorUi.aiAgent.approval.editorUnavailable'))
    }
    if (toolId === 'apply_edit') {
        return executeApplyEdit(input, options, model, editor)
    }
    if (toolId === 'insert_generated') {
        return executeInsertGenerated(input, model, editor)
    }
    return editorFailure(
        'UNSUPPORTED_TOOL',
        t('editorUi.aiAgent.approval.unsupportedEditorTool', { toolId })
    )
}

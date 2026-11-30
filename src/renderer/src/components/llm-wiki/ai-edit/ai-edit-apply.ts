/**
 * 1.5.8 Wave 4a：AI 编辑结果的应用计划与 Monaco 编辑事务
 *
 * ## 职责
 * - 把「动作 + 模型输出」转换为可预览、可应用的**应用计划**（替换选区 / 插入文档）；
 * - 计算 diff 预览（复用 `ai-tool-diff.ts` 的 LCS 行级 diff，与审批框同一展示口径）；
 * - 用户确认后经 Monaco 编辑事务（`pushUndoStop` + `executeEdits`）写回编辑器，
 *   可用 Ctrl+Z 整体撤销（与 Wave 2 `ai-editor-tools.ts` 的 apply_edit 同一撤销语义）。
 *
 * ## 精确性/安全
 * - 替换选区：优先使用生成时捕获的选区范围（应用时校验范围文本仍等于原文），否则要求
 *   原文片段在文档中**恰好出现一次**；0 次 = 未找到、多次 = 歧义，均不修改文档并返回
 *   结构化失败（UI 提示重新生成或手动处理）；
 * - 插入：应用时**按当前文档实时计算插入位置**（开头 = front matter 之后；末尾 = 文末），
 *   即使对话框打开期间用户继续编辑也不会错位；
 * - 编辑器不可用（未挂载 Monaco）时返回 EDITOR_UNAVAILABLE，不做降级写盘；
 * - 不依赖真实 Monaco：只依赖最小 editor/model 接口，单测可注入替身。
 */
import type { AiDiffLine } from '../../../../../shared/types/ai'
import type { AiEditInsertPosition } from '../../../../../shared/constants/ai/ai-edit-actions'
import { buildLineDiff, type AiToolDiffResult } from '../ai/ai-tool-diff'
import type { AiEditorModelLike, AiEditorPosition, AiEditorRange } from '../ai/ai-editor-tools'

/** 编辑器选区最小接口（Monaco IRange 子集） */
export type AiEditSelectionRange = AiEditorRange

/** 应用计划：替换选区 / 插入文档 */
export type AiEditApplyPlan =
    | {
          kind: 'replace-selection'
          /** 被替换的原文（= 生成时的选区文本） */
          oldText: string
          /** 替换后的新文本（= 校验归一化后的模型输出） */
          newText: string
          /** 生成时捕获的选区范围（应用时优先使用；可缺省） */
          selectionRange?: AiEditSelectionRange
      }
    | {
          kind: 'insert'
          /** 插入位置：start = 文档开头（front matter 之后）/ end = 文档末尾 */
          position: AiEditInsertPosition
          /** 要插入的文本（模型输出） */
          text: string
      }

/** 应用成功结果 */
export interface AiEditApplySuccess {
    ok: true
    /** 实际应用的编辑类型（便于测试/日志） */
    applied: 'replace-selection' | 'insert-start' | 'insert-end'
    /** 应用的字符数 */
    chars: number
}

/** 应用失败码 */
export type AiEditApplyErrorCode =
    'EDITOR_UNAVAILABLE' | 'EMPTY_PLAN' | 'OLD_TEXT_NOT_FOUND' | 'OLD_TEXT_AMBIGUOUS'

/** 应用失败结果（messageKey 由 UI 解析为可读提示） */
export interface AiEditApplyFailure {
    ok: false
    code: AiEditApplyErrorCode
    messageKey: string
}

/** 应用结果 */
export type AiEditApplyResult = AiEditApplySuccess | AiEditApplyFailure

/** Monaco 行号/列号位置（与 `ai-editor-tools.ts` 同构的模型最小接口扩展） */
export interface AiEditEditorModelLike extends AiEditorModelLike {
    /** 读取范围内文本（Monaco 模型原生方法；单测替身可选实现） */
    getValueInRange?: (range: AiEditorRange) => string
}

/** Monaco 独立编辑器最小接口（在 `ai-editor-tools.ts` 基础上补充选区读取） */
export interface AiEditEditorLike {
    getModel: () => AiEditEditorModelLike | null
    getPosition: () => AiEditorPosition | null
    pushUndoStop: () => void
    executeEdits: (
        source: string,
        edits: Array<{ range: AiEditorRange; text: string; forceMoveMarkers?: boolean }>
    ) => unknown
    /** 当前选区（Monaco 原生方法；单测替身可选实现） */
    getSelection?: () => AiEditSelectionRange | null
}

/** 创建应用失败结果 */
function applyFailure(code: AiEditApplyErrorCode, messageKey: string): AiEditApplyFailure {
    return { ok: false, code, messageKey }
}

/** 失败提示 i18n key（与中英词典 `editorUi.aiEdit.status.*` 同键） */
export const AI_EDIT_APPLY_MESSAGE_KEYS: Record<AiEditApplyErrorCode, string> = {
    EDITOR_UNAVAILABLE: 'editorUi.aiEdit.status.editorUnavailable',
    EMPTY_PLAN: 'editorUi.aiEdit.status.invalidInput',
    OLD_TEXT_NOT_FOUND: 'editorUi.aiEdit.status.oldTextNotFound',
    OLD_TEXT_AMBIGUOUS: 'editorUi.aiEdit.status.oldTextAmbiguous'
}

/** 空行分隔（插入内容与既有正文之间保证至少一个空行） */
const BLANK_LINE = '\n\n'

/** front matter 完整块匹配（从文档开头到闭合分隔行，含其后的换行） */
const FRONT_MATTER_BLOCK_PATTERN = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/**
 * 计算「插入到文档开头」的字符偏移：有 front matter 时插到 front matter 之后，
 * 否则插到文档最开头（不破坏 YAML front matter）。
 */
export function resolveDocumentStartOffset(documentContent: string): number {
    const match = FRONT_MATTER_BLOCK_PATTERN.exec(documentContent)
    return match ? match[0].length : 0
}

/**
 * 计算插入片段（位置 + 实际写入文本）。
 *
 * 统一规则：
 * - `start`：offset 为 front matter 结束位置；插入文本后保证与后续正文之间有一个空行；
 * - `end`：offset 为文档末尾；插入文本前保证与既有正文之间有一个空行（文档为空时直接插入）。
 *
 * 纯函数：diff 预览与应用事务共用同一实现，保证「预览 = 实际写入」。
 */
export function resolveInsertion(
    documentContent: string,
    position: AiEditInsertPosition,
    text: string
): { offset: number; insertion: string } {
    const content = typeof documentContent === 'string' ? documentContent : ''
    const value = typeof text === 'string' ? text : ''
    if (value.length === 0) {
        return {
            offset: position === 'start' ? resolveDocumentStartOffset(content) : content.length,
            insertion: ''
        }
    }
    if (position === 'start') {
        const offset = resolveDocumentStartOffset(content)
        const rest = content.slice(offset)
        if (rest.length === 0) {
            return { offset, insertion: value }
        }
        return { offset, insertion: rest.startsWith('\n') ? `${value}\n` : `${value}${BLANK_LINE}` }
    }
    if (content.length === 0) {
        return { offset: 0, insertion: value }
    }
    if (content.endsWith(BLANK_LINE)) {
        return { offset: content.length, insertion: value }
    }
    if (content.endsWith('\n')) {
        return { offset: content.length, insertion: `\n${value}` }
    }
    return { offset: content.length, insertion: `${BLANK_LINE}${value}` }
}

/** 计算插入后的完整文档文本（diff 预览用；与应用事务结果一致） */
export function insertTextIntoDocument(
    documentContent: string,
    position: AiEditInsertPosition,
    text: string
): string {
    const content = typeof documentContent === 'string' ? documentContent : ''
    const { offset, insertion } = resolveInsertion(content, position, text)
    return `${content.slice(0, offset)}${insertion}${content.slice(offset)}`
}

/** 替换选区的 diff 预览（旧片段 → 新文本） */
export function buildAiEditReplaceDiff(oldText: string, newText: string): AiToolDiffResult {
    return buildLineDiff(oldText, newText)
}

/** 插入文档的 diff 预览（当前文档 → 插入后的文档） */
export function buildAiEditInsertDiff(
    documentContent: string,
    position: AiEditInsertPosition,
    text: string
): AiToolDiffResult {
    return buildLineDiff(documentContent, insertTextIntoDocument(documentContent, position, text))
}

/** 偏移 → Monaco 位置 */
function toPosition(model: AiEditEditorModelLike, offset: number): AiEditorPosition {
    return model.getPositionAt(Math.max(0, Math.min(offset, Number.MAX_SAFE_INTEGER)))
}

/** 偏移区间 → Monaco 范围 */
function toRange(model: AiEditEditorModelLike, start: number, end: number): AiEditorRange {
    const startPosition = toPosition(model, start)
    const endPosition = toPosition(model, end)
    return {
        startLineNumber: startPosition.lineNumber,
        startColumn: startPosition.column,
        endLineNumber: endPosition.lineNumber,
        endColumn: endPosition.column
    }
}

/** 判断选区范围是否仍精确对应原文（模型/编辑器提供 getValueInRange 时校验） */
function isRangeMatchingText(
    model: AiEditEditorModelLike,
    range: AiEditorRange | undefined,
    text: string
): range is AiEditorRange {
    if (!range || typeof model.getValueInRange !== 'function') {
        return false
    }
    try {
        return model.getValueInRange(range) === text
    } catch {
        return false
    }
}

/** 统计子串出现次数（不含重叠） */
function countOccurrences(content: string, text: string): number {
    if (text.length === 0) {
        return 0
    }
    let count = 0
    let index = content.indexOf(text)
    while (index >= 0) {
        count += 1
        index = content.indexOf(text, index + text.length)
    }
    return count
}

/** 执行「替换选区」事务 */
function executeReplaceSelection(
    plan: Extract<AiEditApplyPlan, { kind: 'replace-selection' }>,
    editor: AiEditEditorLike,
    model: AiEditEditorModelLike
): AiEditApplyResult {
    if (plan.oldText.length === 0) {
        return applyFailure('EMPTY_PLAN', AI_EDIT_APPLY_MESSAGE_KEYS.EMPTY_PLAN)
    }
    const content = model.getValue()
    let range: AiEditorRange
    if (isRangeMatchingText(model, plan.selectionRange, plan.oldText)) {
        range = plan.selectionRange
    } else {
        const occurrences = countOccurrences(content, plan.oldText)
        if (occurrences === 0) {
            return applyFailure('OLD_TEXT_NOT_FOUND', AI_EDIT_APPLY_MESSAGE_KEYS.OLD_TEXT_NOT_FOUND)
        }
        if (occurrences > 1) {
            return applyFailure('OLD_TEXT_AMBIGUOUS', AI_EDIT_APPLY_MESSAGE_KEYS.OLD_TEXT_AMBIGUOUS)
        }
        const startOffset = content.indexOf(plan.oldText)
        range = toRange(model, startOffset, startOffset + plan.oldText.length)
    }
    editor.pushUndoStop()
    editor.executeEdits('ai-edit-action', [{ range, text: plan.newText, forceMoveMarkers: true }])
    editor.pushUndoStop()
    return { ok: true, applied: 'replace-selection', chars: plan.newText.length }
}

/** 执行「插入文档」事务（按当前文档实时计算位置） */
function executeInsert(
    plan: Extract<AiEditApplyPlan, { kind: 'insert' }>,
    editor: AiEditEditorLike,
    model: AiEditEditorModelLike
): AiEditApplyResult {
    if (plan.text.length === 0) {
        return applyFailure('EMPTY_PLAN', AI_EDIT_APPLY_MESSAGE_KEYS.EMPTY_PLAN)
    }
    const content = model.getValue()
    const { offset, insertion } = resolveInsertion(content, plan.position, plan.text)
    const range = toRange(model, offset, offset)
    editor.pushUndoStop()
    editor.executeEdits('ai-edit-action', [{ range, text: insertion, forceMoveMarkers: true }])
    editor.pushUndoStop()
    return {
        ok: true,
        applied: plan.position === 'start' ? 'insert-start' : 'insert-end',
        chars: insertion.length
    }
}

/**
 * 应用 AI 编辑结果（Monaco 编辑事务，可撤销）。
 *
 * @param plan 应用计划（由执行链路按动作定义构造）
 * @param editor 当前活动编辑器（未挂载为 null）
 */
export function applyAiEditPlan(
    plan: AiEditApplyPlan,
    editor: AiEditEditorLike | null
): AiEditApplyResult {
    const model = editor?.getModel() ?? null
    if (!editor || !model) {
        return applyFailure('EDITOR_UNAVAILABLE', AI_EDIT_APPLY_MESSAGE_KEYS.EDITOR_UNAVAILABLE)
    }
    if (plan.kind === 'replace-selection') {
        return executeReplaceSelection(plan, editor, model)
    }
    return executeInsert(plan, editor, model)
}

/** diff 预览结果（行 + 统计 + 截断标记 + 应用方式） */
export interface AiEditPreview {
    /** 应用计划（用户确认后执行） */
    plan: AiEditApplyPlan
    /** diff 行（复用 `AiToolDiffView` 展示） */
    diff: AiDiffLine[]
    /** diff 是否被截断 */
    truncated: boolean
    /** 新增行数 */
    additions: number
    /** 删除行数 */
    deletions: number
    /** 应用方式标签：replace-selection / insert-start / insert-end */
    applyMode: 'replace-selection' | 'insert-start' | 'insert-end'
}

/**
 * 构造 diff 预览（应用计划 + 行级 diff）。
 *
 * @param plan 应用计划
 * @param documentContent 当前文档内容（插入 diff 需要）
 */
export function buildAiEditPreview(plan: AiEditApplyPlan, documentContent: string): AiEditPreview {
    if (plan.kind === 'replace-selection') {
        const result = buildAiEditReplaceDiff(plan.oldText, plan.newText)
        return {
            plan,
            diff: result.lines,
            truncated: result.truncated,
            additions: result.additions,
            deletions: result.deletions,
            applyMode: 'replace-selection'
        }
    }
    const result = buildAiEditInsertDiff(documentContent, plan.position, plan.text)
    return {
        plan,
        diff: result.lines,
        truncated: result.truncated,
        additions: result.additions,
        deletions: result.deletions,
        applyMode: plan.position === 'start' ? 'insert-start' : 'insert-end'
    }
}

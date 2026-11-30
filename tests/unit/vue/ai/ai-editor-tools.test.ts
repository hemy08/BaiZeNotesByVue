/**
 * 1.5.8 Wave 2：AI 编辑器写工具执行器单测（`ai-editor-tools.ts`）
 *
 * 覆盖（注入 Monaco 编辑器最小替身，不拉起真实 Monaco）：
 * 1. apply_edit：唯一片段替换（executeEdits 范围/文本、pushUndoStop 两次）；
 * 2. apply_edit 安全校验：目标非当前文档 / 片段未找到 / 片段出现多次 / 参数为空；
 * 3. insert_generated：末尾插入（自动补分隔换行）与光标处插入（范围 = 光标折叠选区）；
 * 4. 编辑器不可用 / 不支持的编辑器工具 → 结构化失败；
 * 5. 纯函数：isCurrentDocumentPath（Windows/相对路径后缀匹配）与 buildInsertionText。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    buildInsertionText,
    executeEditorTool,
    isCurrentDocumentPath,
    type AiEditorLike,
    type AiEditorModelLike
} from '../../../../src/renderer/src/components/llm-wiki/ai/ai-editor-tools'
import type { LlmAiEditorExecutionResult } from '../../../../src/renderer/src/components/llm-wiki/ai/llm-ai-agent'

/** 构造 Monaco 文本模型替身（按 offset 计算行列） */
function makeModel(content: string): {
    model: AiEditorModelLike
    setContent: (next: string) => void
} {
    let value = content
    const computePosition = (offset: number): { lineNumber: number; column: number } => {
        const before = value.slice(0, Math.max(0, Math.min(offset, value.length)))
        const lines = before.split('\n')
        return { lineNumber: lines.length, column: (lines[lines.length - 1] ?? '').length + 1 }
    }
    const model: AiEditorModelLike = {
        getValue: () => value,
        getPositionAt: (offset) => computePosition(offset),
        getLineCount: () => value.split('\n').length,
        getLineMaxColumn: (lineNumber) => {
            const line = value.split('\n')[lineNumber - 1]
            return (line?.length ?? 0) + 1
        }
    }
    return {
        model,
        setContent: (next) => {
            value = next
        }
    }
}

/** 构造编辑器替身（记录 executeEdits / pushUndoStop 调用） */
function makeEditor(options: {
    content: string
    cursor?: { lineNumber: number; column: number } | null
}): {
    editor: AiEditorLike
    executeEdits: ReturnType<typeof vi.fn>
    pushUndoStop: ReturnType<typeof vi.fn>
} {
    const { model } = makeModel(options.content)
    const executeEdits = vi.fn()
    const pushUndoStop = vi.fn()
    const editor: AiEditorLike = {
        getModel: () => model,
        getPosition: () => options.cursor ?? null,
        pushUndoStop,
        executeEdits
    }
    return { editor, executeEdits, pushUndoStop }
}

/** 断言成功并解析结果 JSON */
function parseSuccess(result: LlmAiEditorExecutionResult): Record<string, unknown> {
    expect(result.ok, `期望成功，实际：${JSON.stringify(result)}`).toBe(true)
    return JSON.parse(String(result.result)) as Record<string, unknown>
}

const CURRENT_DOCUMENT = 'E:/workspace/wiki/current.md'

describe('ai-editor-tools：isCurrentDocumentPath / buildInsertionText', () => {
    it('相对路径按段边界匹配当前文档绝对路径（Windows 盘符大小写不敏感）', () => {
        expect(isCurrentDocumentPath('wiki/current.md', CURRENT_DOCUMENT)).toBe(true)
        expect(isCurrentDocumentPath('wiki/current.md', 'e:/WORKSPACE/wiki/current.md')).toBe(true)
        expect(isCurrentDocumentPath('wiki/current.md', 'E:/workspace/wiki/other.md')).toBe(false)
        // 段边界：`rent.md` 不能匹配 `current.md`
        expect(isCurrentDocumentPath('wiki/current.md', 'E:/workspace/wiki/xcurrent.md')).toBe(
            false
        )
        expect(isCurrentDocumentPath('', CURRENT_DOCUMENT)).toBe(false)
        expect(isCurrentDocumentPath('wiki/current.md', '')).toBe(false)
    })

    it('buildInsertionText：末尾插入自动补换行，光标插入原样', () => {
        expect(buildInsertionText('line1', '摘要', 'end')).toBe('\n摘要')
        expect(buildInsertionText('line1\n', '摘要', 'end')).toBe('摘要')
        expect(buildInsertionText('', '摘要', 'end')).toBe('摘要')
        expect(buildInsertionText('line1', '摘要', 'cursor')).toBe('摘要')
    })
})

describe('ai-editor-tools：apply_edit', () => {
    it('唯一片段替换：executeEdits 覆盖原文范围 + 前后 undo stop', () => {
        const { editor, executeEdits, pushUndoStop } = makeEditor({
            content: 'hello old world'
        })
        const result = executeEditorTool(
            'apply_edit',
            { path: 'wiki/current.md', oldText: 'old', newText: 'new' },
            { editor, currentDocumentPath: CURRENT_DOCUMENT }
        )
        const payload = parseSuccess(result)
        expect(payload).toMatchObject({
            ok: true,
            toolId: 'apply_edit',
            target: 'editor',
            path: 'wiki/current.md',
            replacements: 1
        })
        expect(executeEdits).toHaveBeenCalledTimes(1)
        const [source, edits] = executeEdits.mock.calls[0] as [
            string,
            Array<{ range: Record<string, number>; text: string }>
        ]
        expect(source).toBe('ai-apply-edit')
        expect(edits[0].text).toBe('new')
        expect(edits[0].range).toEqual({
            startLineNumber: 1,
            startColumn: 7,
            endLineNumber: 1,
            endColumn: 10
        })
        expect(pushUndoStop).toHaveBeenCalledTimes(2)
    })

    it('目标不是当前文档 → TARGET_NOT_CURRENT_DOCUMENT（不修改文档）', () => {
        const { editor, executeEdits } = makeEditor({ content: 'hello old world' })
        const result = executeEditorTool(
            'apply_edit',
            { path: 'wiki/other.md', oldText: 'old', newText: 'new' },
            { editor, currentDocumentPath: CURRENT_DOCUMENT }
        )
        expect(result).toMatchObject({ ok: false, code: 'TARGET_NOT_CURRENT_DOCUMENT' })
        expect(executeEdits).not.toHaveBeenCalled()
    })

    it('片段未找到 / 出现多次 → 结构化失败（不修改文档）', () => {
        const missing = makeEditor({ content: 'hello world' })
        expect(
            executeEditorTool(
                'apply_edit',
                { path: 'wiki/current.md', oldText: 'old', newText: 'new' },
                { editor: missing.editor, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'OLD_TEXT_NOT_FOUND' })
        expect(missing.executeEdits).not.toHaveBeenCalled()

        const ambiguous = makeEditor({ content: 'old old' })
        expect(
            executeEditorTool(
                'apply_edit',
                { path: 'wiki/current.md', oldText: 'old', newText: 'new' },
                { editor: ambiguous.editor, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'OLD_TEXT_AMBIGUOUS' })
        expect(ambiguous.executeEdits).not.toHaveBeenCalled()
    })

    it('参数为空 → INVALID_INPUT；编辑器/模型不可用 → EDITOR_UNAVAILABLE', () => {
        const { editor } = makeEditor({ content: 'old' })
        expect(
            executeEditorTool(
                'apply_edit',
                { path: 'wiki/current.md', oldText: '', newText: 'new' },
                { editor, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'INVALID_INPUT' })
        expect(
            executeEditorTool(
                'apply_edit',
                { path: 'wiki/current.md', oldText: 'old', newText: 'new' },
                { editor: null, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'EDITOR_UNAVAILABLE' })
        const noModel: AiEditorLike = {
            getModel: () => null,
            getPosition: () => null,
            pushUndoStop: vi.fn(),
            executeEdits: vi.fn()
        }
        expect(
            executeEditorTool(
                'apply_edit',
                { path: 'wiki/current.md', oldText: 'old', newText: 'new' },
                { editor: noModel, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'EDITOR_UNAVAILABLE' })
    })
})

describe('ai-editor-tools：insert_generated', () => {
    it('末尾插入（无尾部换行 → 自动补换行）：范围在最后一行末尾', () => {
        const { editor, executeEdits, pushUndoStop } = makeEditor({
            content: 'line1\nline2'
        })
        const result = executeEditorTool(
            'insert_generated',
            { content: '摘要' },
            { editor, currentDocumentPath: CURRENT_DOCUMENT }
        )
        const payload = parseSuccess(result)
        expect(payload).toMatchObject({
            ok: true,
            toolId: 'insert_generated',
            target: 'current-document',
            position: 'end'
        })
        const [, edits] = executeEdits.mock.calls[0] as [
            string,
            Array<{ range: Record<string, number>; text: string }>
        ]
        expect(edits[0].text).toBe('\n摘要')
        expect(edits[0].range).toEqual({
            startLineNumber: 2,
            startColumn: 6,
            endLineNumber: 2,
            endColumn: 6
        })
        expect(pushUndoStop).toHaveBeenCalledTimes(2)
    })

    it('光标处插入：范围为光标折叠选区', () => {
        const { editor, executeEdits } = makeEditor({
            content: 'line1\nline2',
            cursor: { lineNumber: 2, column: 3 }
        })
        const result = executeEditorTool(
            'insert_generated',
            { content: '摘要', position: 'cursor' },
            { editor, currentDocumentPath: CURRENT_DOCUMENT }
        )
        const payload = parseSuccess(result)
        expect(payload).toMatchObject({ position: 'cursor' })
        const [, edits] = executeEdits.mock.calls[0] as [
            string,
            Array<{ range: Record<string, number>; text: string }>
        ]
        expect(edits[0].text).toBe('摘要')
        expect(edits[0].range).toEqual({
            startLineNumber: 2,
            startColumn: 3,
            endLineNumber: 2,
            endColumn: 3
        })
    })

    it('空内容 → INVALID_INPUT；光标不可用 → EDITOR_UNAVAILABLE', () => {
        const { editor } = makeEditor({ content: 'line1', cursor: { lineNumber: 1, column: 1 } })
        expect(
            executeEditorTool(
                'insert_generated',
                { content: '' },
                { editor, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'INVALID_INPUT' })
        const noCursor = makeEditor({ content: 'line1', cursor: null })
        expect(
            executeEditorTool(
                'insert_generated',
                { content: '摘要', position: 'cursor' },
                { editor: noCursor.editor, currentDocumentPath: CURRENT_DOCUMENT }
            )
        ).toMatchObject({ ok: false, code: 'EDITOR_UNAVAILABLE' })
    })

    it('不支持的编辑器工具 → UNSUPPORTED_TOOL', () => {
        const { editor } = makeEditor({ content: 'x' })
        expect(
            executeEditorTool('write_file', {}, { editor, currentDocumentPath: CURRENT_DOCUMENT })
        ).toMatchObject({ ok: false, code: 'UNSUPPORTED_TOOL' })
    })
})

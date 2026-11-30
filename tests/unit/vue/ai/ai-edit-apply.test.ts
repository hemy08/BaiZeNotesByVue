// @vitest-environment node
/**
 * 1.5.8 Wave 4a：AI 编辑应用计划与 Monaco 编辑事务单测（`ai-edit-apply.ts`）
 *
 * 覆盖：
 * 1. front matter 起点偏移与插入片段计算（开头/末尾 × 空文档/普通结尾/单换行/双换行/
 *    有 front matter 等边界），并验证「diff 预览文本 = 实际插入后文本」的同一实现；
 * 2. diff 预览：替换选区（旧片段 → 新文本）/ 插入文档（当前文档 → 插入后文档）+
 *    applyMode 标签 + 行统计；
 * 3. 编辑器事务：选区范围仍匹配时精确替换 / 范围失效时回退唯一搜索 / 未找到 / 多次歧义 /
 *    空计划 / 编辑器不可用；
 * 4. 插入事务：插入到 front matter 之后 / 文档末尾，pushUndoStop + executeEdits 调用顺序。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    applyAiEditPlan,
    buildAiEditInsertDiff,
    buildAiEditPreview,
    buildAiEditReplaceDiff,
    insertTextIntoDocument,
    resolveDocumentStartOffset,
    resolveInsertion,
    type AiEditApplyPlan,
    type AiEditEditorLike
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-apply'
import { AI_EDIT_APPLY_MESSAGE_KEYS } from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-apply'

/* ==================== 模型/编辑器替身 ==================== */

/** 按行号/列号把偏移映射为位置（1-based；仅单行/多行文本，足够本批测试） */
function createFakeModel(content: string) {
    const lines = content.split('\n')
    return {
        getValue: () => content,
        getLineCount: () => lines.length,
        getLineMaxColumn: (lineNumber: number) => (lines[lineNumber - 1] ?? '').length + 1,
        getPositionAt: (offset: number) => {
            let remaining = Math.max(0, offset)
            for (let index = 0; index < lines.length; index += 1) {
                const lineLength = lines[index].length
                if (remaining <= lineLength) {
                    return { lineNumber: index + 1, column: remaining + 1 }
                }
                remaining -= lineLength + 1
            }
            const lastLine = lines.length
            return { lineNumber: lastLine, column: (lines[lastLine - 1] ?? '').length + 1 }
        },
        getValueInRange: (range: {
            startLineNumber: number
            startColumn: number
            endLineNumber: number
            endColumn: number
        }) => {
            const lineAt = (lineNumber: number) => lines[lineNumber - 1] ?? ''
            if (range.startLineNumber === range.endLineNumber) {
                return lineAt(range.startLineNumber).slice(
                    range.startColumn - 1,
                    range.endColumn - 1
                )
            }
            const parts: string[] = [lineAt(range.startLineNumber).slice(range.startColumn - 1)]
            for (let line = range.startLineNumber + 1; line < range.endLineNumber; line += 1) {
                parts.push(lineAt(line))
            }
            parts.push(lineAt(range.endLineNumber).slice(0, range.endColumn - 1))
            return parts.join('\n')
        }
    }
}

/** 编辑器替身：记录 undo stop 与 edit 调用 */
function createFakeEditor(content: string, selection?: { start: number; end: number }) {
    const model = createFakeModel(content)
    const undoStops: number[] = []
    const edits: Array<{ range: unknown; text: string }> = []
    const selectionRange = selection
        ? (() => {
              const start = model.getPositionAt(selection.start)
              const end = model.getPositionAt(selection.end)
              return {
                  startLineNumber: start.lineNumber,
                  startColumn: start.column,
                  endLineNumber: end.lineNumber,
                  endColumn: end.column
              }
          })()
        : null
    const editor: AiEditEditorLike = {
        getModel: () => model,
        getPosition: () => ({ lineNumber: 1, column: 1 }),
        pushUndoStop: () => {
            undoStops.push(undoStops.length)
        },
        executeEdits: (_source, editList) => {
            for (const edit of editList) {
                edits.push({ range: edit.range, text: edit.text })
            }
        },
        getSelection: () => selectionRange
    }
    return { editor, model, undoStops, edits, selectionRange }
}

/* ==================== front matter 起点与插入片段 ==================== */

describe('resolveDocumentStartOffset', () => {
    it('无 front matter 返回 0', () => {
        expect(resolveDocumentStartOffset('# 标题\n正文')).toBe(0)
        expect(resolveDocumentStartOffset('')).toBe(0)
    })

    it('有 front matter 返回闭合分隔行之后的偏移（含换行）', () => {
        const content = '---\ntitle: 标题\n---\n\n正文'
        expect(resolveDocumentStartOffset(content)).toBe('---\ntitle: 标题\n---\n'.length)
    })

    it('front matter 未闭合时按无 front matter 处理（不在文档中间乱插）', () => {
        expect(resolveDocumentStartOffset('---\ntitle: 标题\n正文')).toBe(0)
    })
})

describe('resolveInsertion / insertTextIntoDocument', () => {
    it('空文档：开头/末尾都直接插入', () => {
        expect(resolveInsertion('', 'start', '内容')).toEqual({ offset: 0, insertion: '内容' })
        expect(resolveInsertion('', 'end', '内容')).toEqual({ offset: 0, insertion: '内容' })
        expect(insertTextIntoDocument('', 'end', '内容')).toBe('内容')
    })

    it('末尾插入：普通结尾补空行、单换行补换行、已双换行直接追加', () => {
        expect(resolveInsertion('正文', 'end', '新增')).toEqual({
            offset: 2,
            insertion: '\n\n新增'
        })
        expect(resolveInsertion('正文\n', 'end', '新增')).toEqual({
            offset: 3,
            insertion: '\n新增'
        })
        expect(resolveInsertion('正文\n\n', 'end', '新增')).toEqual({
            offset: 4,
            insertion: '新增'
        })
        expect(insertTextIntoDocument('# 标题', 'end', '摘要')).toBe('# 标题\n\n摘要')
    })

    it('开头插入：无 front matter 时插入文档最前（与正文之间空行）', () => {
        expect(insertTextIntoDocument('# 标题\n正文', 'start', '摘要')).toBe('摘要\n\n# 标题\n正文')
    })

    it('开头插入：有 front matter 时插入 front matter 之后', () => {
        const content = '---\ntitle: t\n---\n\n正文'
        expect(insertTextIntoDocument(content, 'start', '摘要')).toBe(
            '---\ntitle: t\n---\n摘要\n\n正文'
        )
    })

    it('空插入文本不改动文档', () => {
        expect(insertTextIntoDocument('正文', 'end', '')).toBe('正文')
    })
})

/* ==================== diff 预览 ==================== */

describe('diff 预览', () => {
    it('替换选区：产出删除/新增行与统计', () => {
        const result = buildAiEditReplaceDiff('旧内容', '新内容')
        expect(result.lines.some((line) => line.type === 'del')).toBe(true)
        expect(result.lines.some((line) => line.type === 'add')).toBe(true)
        expect(result.additions).toBe(1)
        expect(result.deletions).toBe(1)
    })

    it('插入文档：diff 为「当前文档 → 插入后文档」', () => {
        const result = buildAiEditInsertDiff('# 标题', 'end', '摘要')
        expect(result.lines.some((line) => line.type === 'add' && line.content === '摘要')).toBe(
            true
        )
        expect(result.additions).toBeGreaterThan(0)
    })

    it('buildAiEditPreview：替换选区 applyMode=replace-selection', () => {
        const plan: AiEditApplyPlan = {
            kind: 'replace-selection',
            oldText: '旧',
            newText: '新'
        }
        const preview = buildAiEditPreview(plan, '旧')
        expect(preview.applyMode).toBe('replace-selection')
        expect(preview.plan).toBe(plan)
        expect(preview.diff.length).toBeGreaterThan(0)
    })

    it('buildAiEditPreview：插入开头/末尾 applyMode 标签', () => {
        const startPreview = buildAiEditPreview(
            { kind: 'insert', position: 'start', text: '摘要' },
            '# 标题\n正文'
        )
        expect(startPreview.applyMode).toBe('insert-start')
        const endPreview = buildAiEditPreview(
            { kind: 'insert', position: 'end', text: '摘要' },
            '# 标题\n正文'
        )
        expect(endPreview.applyMode).toBe('insert-end')
    })
})

/* ==================== 编辑器事务：替换选区 ==================== */

describe('applyAiEditPlan：替换选区', () => {
    it('选区范围仍匹配时用范围精确替换（一次 undo stop 对）', () => {
        const { editor, undoStops, edits, selectionRange } = createFakeEditor('原文内容', {
            start: 0,
            end: 2
        })
        const result = applyAiEditPlan(
            {
                kind: 'replace-selection',
                oldText: '原文',
                newText: '改写',
                selectionRange: selectionRange ?? undefined
            },
            editor
        )
        expect(result).toEqual({ ok: true, applied: 'replace-selection', chars: 2 })
        expect(undoStops).toHaveLength(2)
        expect(edits).toHaveLength(1)
        expect(edits[0].text).toBe('改写')
        expect(edits[0].range).toEqual(selectionRange)
    })

    it('选区范围失效时回退为唯一子串搜索', () => {
        const { editor, edits } = createFakeEditor('前缀原文后缀', { start: 0, end: 2 })
        const result = applyAiEditPlan(
            {
                kind: 'replace-selection',
                oldText: '原文',
                newText: '改写',
                // 故意给一个不匹配的范围（模拟对话框期间用户改动前面内容）
                selectionRange: {
                    startLineNumber: 1,
                    startColumn: 1,
                    endLineNumber: 1,
                    endColumn: 3
                }
            },
            editor
        )
        expect(result.ok).toBe(true)
        expect(edits[0].text).toBe('改写')
        expect(edits[0].range).toMatchObject({ startColumn: 3, endColumn: 5 })
    })

    it('原文在文档中不存在 → OLD_TEXT_NOT_FOUND（不修改文档）', () => {
        const { editor, edits, undoStops } = createFakeEditor('完全不同的内容')
        const result = applyAiEditPlan(
            { kind: 'replace-selection', oldText: '找不到', newText: '新' },
            editor
        )
        expect(result).toEqual({
            ok: false,
            code: 'OLD_TEXT_NOT_FOUND',
            messageKey: AI_EDIT_APPLY_MESSAGE_KEYS.OLD_TEXT_NOT_FOUND
        })
        expect(edits).toHaveLength(0)
        expect(undoStops).toHaveLength(0)
    })

    it('原文出现多次且无匹配范围 → OLD_TEXT_AMBIGUOUS（避免误改）', () => {
        const { editor, edits } = createFakeEditor('重复 重复')
        const result = applyAiEditPlan(
            { kind: 'replace-selection', oldText: '重复', newText: '新' },
            editor
        )
        expect(result).toMatchObject({ ok: false, code: 'OLD_TEXT_AMBIGUOUS' })
        expect(edits).toHaveLength(0)
    })

    it('原文出现多次但选区范围仍匹配 → 用范围消除歧义', () => {
        const { editor, edits, selectionRange } = createFakeEditor('重复 重复', {
            start: 0,
            end: 2
        })
        const result = applyAiEditPlan(
            {
                kind: 'replace-selection',
                oldText: '重复',
                newText: '新',
                selectionRange: selectionRange ?? undefined
            },
            editor
        )
        expect(result.ok).toBe(true)
        expect(edits).toHaveLength(1)
    })

    it('空原文（空计划）→ EMPTY_PLAN', () => {
        const { editor } = createFakeEditor('内容')
        const result = applyAiEditPlan(
            { kind: 'replace-selection', oldText: '', newText: '新' },
            editor
        )
        expect(result).toMatchObject({ ok: false, code: 'EMPTY_PLAN' })
    })

    it('编辑器不可用 → EDITOR_UNAVAILABLE', () => {
        const result = applyAiEditPlan(
            { kind: 'replace-selection', oldText: 'a', newText: 'b' },
            null
        )
        expect(result).toEqual({
            ok: false,
            code: 'EDITOR_UNAVAILABLE',
            messageKey: AI_EDIT_APPLY_MESSAGE_KEYS.EDITOR_UNAVAILABLE
        })
    })

    it('模型无 getValueInRange 时不使用范围，走唯一搜索', () => {
        const model = createFakeModel('原文')
        const modelWithoutRange = {
            getValue: model.getValue,
            getLineCount: model.getLineCount,
            getLineMaxColumn: model.getLineMaxColumn,
            getPositionAt: model.getPositionAt
        }
        const edits: Array<{ text: string }> = []
        const editor: AiEditEditorLike = {
            getModel: () => modelWithoutRange,
            getPosition: () => null,
            pushUndoStop: () => undefined,
            executeEdits: (_source, editList) => {
                edits.push(...editList)
            },
            getSelection: () => ({
                startLineNumber: 1,
                startColumn: 1,
                endLineNumber: 1,
                endColumn: 2
            })
        }
        const result = applyAiEditPlan(
            { kind: 'replace-selection', oldText: '原文', newText: '新' },
            editor
        )
        expect(result.ok).toBe(true)
        expect(edits[0].text).toBe('新')
    })
})

/* ==================== 编辑器事务：插入文档 ==================== */

describe('applyAiEditPlan：插入文档', () => {
    it('末尾插入：position 为文档最后一行末尾并补空行', () => {
        const { editor, edits, undoStops } = createFakeEditor('# 标题\n正文')
        const result = applyAiEditPlan({ kind: 'insert', position: 'end', text: '摘要' }, editor)
        expect(result).toEqual({ ok: true, applied: 'insert-end', chars: 4 })
        expect(undoStops).toHaveLength(2)
        expect(edits[0].range).toMatchObject({
            startLineNumber: 2,
            endLineNumber: 2
        })
        expect(edits[0].text).toBe('\n\n摘要')
    })

    it('开头插入（有 front matter）：插入到 front matter 之后', () => {
        const content = '---\ntitle: t\n---\n\n正文'
        const { editor, edits } = createFakeEditor(content)
        const result = applyAiEditPlan({ kind: 'insert', position: 'start', text: '摘要' }, editor)
        expect(result).toMatchObject({ ok: true, applied: 'insert-start' })
        // front matter 结束于第 4 行（--- 行 + 换行后的空行起点）
        expect(edits[0].range).toMatchObject({ startLineNumber: 4, startColumn: 1 })
        expect(edits[0].text).toBe('摘要\n')
    })

    it('空插入文本 → EMPTY_PLAN', () => {
        const { editor } = createFakeEditor('内容')
        expect(
            applyAiEditPlan({ kind: 'insert', position: 'end', text: '' }, editor)
        ).toMatchObject({ ok: false, code: 'EMPTY_PLAN' })
    })
})

/* ==================== 事务失败防御 ==================== */

describe('编辑事务异常防御', () => {
    it('executeEdits 抛异常时异常向上传播（由调用方兜底），不吞错', () => {
        const { editor } = createFakeEditor('原文')
        const throwingEditor: AiEditEditorLike = {
            ...editor,
            executeEdits: vi.fn(() => {
                throw new Error('editor disposed')
            })
        }
        expect(() =>
            applyAiEditPlan(
                { kind: 'replace-selection', oldText: '原文', newText: '新' },
                throwingEditor
            )
        ).toThrow('editor disposed')
    })
})

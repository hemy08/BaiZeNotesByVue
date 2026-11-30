/**
 * 1.5.8 Wave 4a：AI 编辑输出通用校验器单测（`src/shared/utils/ai-edit-validator.ts`）
 *
 * 覆盖 4 类校验器（markdown / table / mermaid / yaml-front-matter）+ none：
 * 1. 合法输出：原样/归一化通过，并给出去噪后的可应用文本（脱围栏 / 抽取表格 / 补围栏）；
 * 2. 非法输出：空输出、围栏不配平、单列表格、缺分隔行、Mermaid 关键字缺失、
 *    front matter 未闭合/键值非法/尾随内容 → 结构化失败 code + i18n messageKey；
 * 3. 边界：CRLF、代码围栏内本身是代码块（不误脱壳）、表格含解释文字、Mermaid 前有说明、
 *    front matter 无 --- 包裹但内容全是键值（自动补包裹）、注释/空行。
 */
import { describe, expect, it } from 'vitest'
import {
    AI_EDIT_VALIDATION_MESSAGE_KEYS,
    normalizeAiEditOutput,
    validateAiEditOutput
} from '../../../src/shared/utils/ai-edit-validator'
import type { AiEditValidationCode } from '../../../src/shared/utils/ai-edit-validator'

/** 断言校验失败并返回 code（便于逐项断言） */
function expectFailure(result: ReturnType<typeof validateAiEditOutput>): AiEditValidationCode {
    expect(result.ok).toBe(false)
    if (result.ok) {
        throw new Error('expected validation failure')
    }
    expect(result.messageKey).toBe(AI_EDIT_VALIDATION_MESSAGE_KEYS[result.code])
    return result.code
}

describe('normalizeAiEditOutput', () => {
    it('统一 CRLF / CR 并去除首尾空白', () => {
        expect(normalizeAiEditOutput('  a\r\nb\rc  ')).toBe('a\nb\nc')
    })

    it('非字符串输入返回空串', () => {
        expect(normalizeAiEditOutput(undefined)).toBe('')
        expect(normalizeAiEditOutput(null)).toBe('')
        expect(normalizeAiEditOutput(123)).toBe('')
    })
})

describe('markdown 校验器', () => {
    it('普通 Markdown 通过并按 trim 归一化', () => {
        const result = validateAiEditOutput('markdown', '\n# 标题\n\n- 列表\n')
        expect(result).toEqual({ ok: true, text: '# 标题\n\n- 列表' })
    })

    it('空输出失败（EMPTY）', () => {
        expect(expectFailure(validateAiEditOutput('markdown', '   \n '))).toBe('EMPTY')
        expect(expectFailure(validateAiEditOutput('markdown', ''))).toBe('EMPTY')
    })

    it('整段被 ```markdown / 裸 ``` 包裹时自动脱壳', () => {
        expect(validateAiEditOutput('markdown', '```markdown\n# 标题\n正文\n```')).toEqual({
            ok: true,
            text: '# 标题\n正文'
        })
        expect(validateAiEditOutput('markdown', '```\n# 标题\n正文\n```')).toEqual({
            ok: true,
            text: '# 标题\n正文'
        })
    })

    it('代码块输出（带语言标识）不被误脱壳', () => {
        const result = validateAiEditOutput('markdown', '```json\n{"a": 1}\n```')
        expect(result).toEqual({ ok: true, text: '```json\n{"a": 1}\n```' })
    })

    it('围栏不配平失败（MARKDOWN_FENCE_UNBALANCED）', () => {
        expect(expectFailure(validateAiEditOutput('markdown', '```js\nconst a = 1'))).toBe(
            'MARKDOWN_FENCE_UNBALANCED'
        )
        expect(expectFailure(validateAiEditOutput('markdown', '正文\n```\n代码'))).toBe(
            'MARKDOWN_FENCE_UNBALANCED'
        )
    })

    it('配平的多代码块通过', () => {
        const text = '```js\na()\n```\n\n```ts\nb()\n```'
        expect(validateAiEditOutput('markdown', text)).toEqual({ ok: true, text })
    })
})

describe('table 校验器', () => {
    const validTable = '| 名称 | 说明 |\n| --- | --- |\n| A | 第一项 |\n| B | 第二项 |'

    it('合法表格原样通过', () => {
        expect(validateAiEditOutput('table', validTable)).toEqual({ ok: true, text: validTable })
    })

    it('忽略表格外的解释文字，只保留表格区块', () => {
        const result = validateAiEditOutput(
            'table',
            `以下是对照表：\n\n${validTable}\n\n希望有帮助。`
        )
        expect(result).toEqual({ ok: true, text: validTable })
    })

    it('整段被 ``` 包裹时脱壳后校验', () => {
        expect(validateAiEditOutput('table', `\`\`\`\n${validTable}\n\`\`\``)).toEqual({
            ok: true,
            text: validTable
        })
    })

    it('过滤列数不一致的半截数据行（保留合法行）', () => {
        const result = validateAiEditOutput(
            'table',
            '| A | B |\n| - | - |\n| 1 | 2 |\n| 只有一列 |'
        )
        expect(result).toEqual({
            ok: true,
            text: '| A | B |\n| - | - |\n| 1 | 2 |'
        })
    })

    it('缺少分隔行失败（TABLE_INVALID）', () => {
        expect(expectFailure(validateAiEditOutput('table', '| A | B |\n| 1 | 2 |'))).toBe(
            'TABLE_INVALID'
        )
    })

    it('单列表格失败（至少 2 列）', () => {
        expect(expectFailure(validateAiEditOutput('table', '| A |\n| - |\n| 1 |'))).toBe(
            'TABLE_INVALID'
        )
    })

    it('分隔行列数与表头不一致失败', () => {
        expect(expectFailure(validateAiEditOutput('table', '| A | B |\n| --- |\n| 1 | 2 |'))).toBe(
            'TABLE_INVALID'
        )
    })

    it('分隔行内容非法（非对齐行）失败', () => {
        expect(
            expectFailure(validateAiEditOutput('table', '| A | B |\n| xxx | yyy |\n| 1 | 2 |'))
        ).toBe('TABLE_INVALID')
    })

    it('空表头单元格失败', () => {
        expect(expectFailure(validateAiEditOutput('table', '|  | B |\n| --- | --- |'))).toBe(
            'TABLE_INVALID'
        )
    })

    it('无任何竖线内容失败', () => {
        expect(expectFailure(validateAiEditOutput('table', '这不是表格'))).toBe('TABLE_INVALID')
    })

    it('空输出失败', () => {
        expect(expectFailure(validateAiEditOutput('table', ''))).toBe('EMPTY')
    })

    it('对齐标记（:---:）合法', () => {
        const text = '| 左 | 右 |\n| :--- | ---: |\n| a | b |'
        expect(validateAiEditOutput('table', text)).toEqual({ ok: true, text })
    })
})

describe('mermaid 校验器', () => {
    it('```mermaid 围栏（flowchart）通过并原样返回', () => {
        const text = '```mermaid\nflowchart TD\n  A[开始] --> B[结束]\n```'
        expect(validateAiEditOutput('mermaid', text)).toEqual({ ok: true, text })
    })

    it('裸图（无围栏）自动补 ```mermaid 围栏', () => {
        expect(validateAiEditOutput('mermaid', 'graph TD\nA-->B')).toEqual({
            ok: true,
            text: '```mermaid\ngraph TD\nA-->B\n```'
        })
    })

    it('从带说明文字的回复中提取 mermaid 围栏块', () => {
        const result = validateAiEditOutput(
            'mermaid',
            '以下是流程图：\n\n```mermaid\nsequenceDiagram\nA->>B: hi\n```\n\n希望有帮助'
        )
        expect(result).toEqual({
            ok: true,
            text: '```mermaid\nsequenceDiagram\nA->>B: hi\n```'
        })
    })

    it('mindmap / 时序图关键字（含 %% 指令注释行）通过', () => {
        expect(
            validateAiEditOutput('mermaid', '```mermaid\n%%{init: {}}%%\nmindmap\n  root\n```')
        ).toEqual({
            ok: true,
            text: '```mermaid\n%%{init: {}}%%\nmindmap\n  root\n```'
        })
    })

    it('首行不是 diagram 关键字失败（MERMAID_INVALID）', () => {
        expect(expectFailure(validateAiEditOutput('mermaid', '```mermaid\nA --> B\n```'))).toBe(
            'MERMAID_INVALID'
        )
        expect(expectFailure(validateAiEditOutput('mermaid', 'just text'))).toBe('MERMAID_INVALID')
    })

    it('围栏语言不是 mermaid 时失败', () => {
        expect(expectFailure(validateAiEditOutput('mermaid', '```json\n{"a":1}\n```'))).toBe(
            'MERMAID_INVALID'
        )
    })

    it('mermaid 围栏未闭合失败', () => {
        expect(expectFailure(validateAiEditOutput('mermaid', '```mermaid\nflowchart TD'))).toBe(
            'MERMAID_INVALID'
        )
    })

    it('空输出失败', () => {
        expect(expectFailure(validateAiEditOutput('mermaid', ''))).toBe('EMPTY')
    })
})

describe('yaml-front-matter 校验器', () => {
    const validFrontMatter = '---\ntitle: 测试页面\ntags:\n  - a\n  - b\n---'

    it('合法 front matter 原样通过', () => {
        expect(validateAiEditOutput('yaml-front-matter', validFrontMatter)).toEqual({
            ok: true,
            text: validFrontMatter
        })
    })

    it('模型用 ```yaml 包裹时脱壳并通过', () => {
        expect(
            validateAiEditOutput('yaml-front-matter', `\`\`\`yaml\n${validFrontMatter}\n\`\`\``)
        ).toEqual({ ok: true, text: validFrontMatter })
    })

    it('缺少 --- 包裹但内容全是键值时自动补包裹', () => {
        expect(validateAiEditOutput('yaml-front-matter', 'title: 标题\ntags: [a, b]')).toEqual({
            ok: true,
            text: '---\ntitle: 标题\ntags: [a, b]\n---'
        })
    })

    it('未闭合 --- 失败（YAML_INVALID）', () => {
        expect(expectFailure(validateAiEditOutput('yaml-front-matter', '---\ntitle: 标题'))).toBe(
            'YAML_INVALID'
        )
    })

    it('front matter 后存在内容失败（不覆盖正文）', () => {
        expect(
            expectFailure(
                validateAiEditOutput('yaml-front-matter', '---\ntitle: 标题\n---\n\n正文内容')
            )
        ).toBe('YAML_INVALID')
    })

    it('键值行非法失败', () => {
        expect(
            expectFailure(validateAiEditOutput('yaml-front-matter', '---\n这不是键值对\n---'))
        ).toBe('YAML_INVALID')
    })

    it('空 front matter（无任何键）失败', () => {
        expect(expectFailure(validateAiEditOutput('yaml-front-matter', '---\n\n---'))).toBe(
            'YAML_INVALID'
        )
    })

    it('注释行与空行允许', () => {
        expect(validateAiEditOutput('yaml-front-matter', '---\n# 注释\ntitle: x\n\n---')).toEqual({
            ok: true,
            text: '---\n# 注释\ntitle: x\n---'
        })
    })

    it('空输出失败', () => {
        expect(expectFailure(validateAiEditOutput('yaml-front-matter', ''))).toBe('EMPTY')
    })
})

describe('none 校验器', () => {
    it('非空文本通过且不做格式改写', () => {
        expect(validateAiEditOutput('none', '  纯文本结果  ')).toEqual({
            ok: true,
            text: '纯文本结果'
        })
    })

    it('空输出失败', () => {
        expect(expectFailure(validateAiEditOutput('none', '   '))).toBe('EMPTY')
    })
})

describe('校验失败提示 key 完整性', () => {
    it('5 个失败码都有对应 i18n key', () => {
        expect(Object.keys(AI_EDIT_VALIDATION_MESSAGE_KEYS).sort()).toEqual(
            [
                'EMPTY',
                'MARKDOWN_FENCE_UNBALANCED',
                'MERMAID_INVALID',
                'TABLE_INVALID',
                'YAML_INVALID'
            ].sort()
        )
        for (const key of Object.values(AI_EDIT_VALIDATION_MESSAGE_KEYS)) {
            expect(key.startsWith('editorUi.aiEdit.validation.')).toBe(true)
        }
    })
})

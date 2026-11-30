/**
 * 1.5.8 Wave 4a：AI 编辑动作配置化框架单测（`src/shared/constants/ai/ai-edit-actions.ts`）
 *
 * 覆盖：
 * 1. 30 项动作不变量：总数 / id 唯一 / 分类覆盖与分布 / 优先级分布 / 默认启用集合；
 * 2. 动作定义形态：i18n key 前缀、提示词 `{input}` 占位且恰好一次、输出形态与校验器匹配、
 *    文档级动作插入位置合法；
 * 3. 查询函数：按 id / 分类 / 默认启用集合 / 分类名 key；
 * 4. 提示词拼装：占位符替换（含 `$` 等特殊字符安全）+ 输出约束追加；
 * 5. 输入解析：选区必填 / 全文 / 文档动作存在选区时按选区处理 / 空输入 / 超长截断；
 * 6. i18n 键可达性：30 动作名称/描述、5 分类名、状态/对话框/校验提示在中英词典均存在
 *    （动态 key 不被 i18n-dict 静态扫描覆盖，这里显式守护）。
 */
import { describe, expect, it } from 'vitest'
import {
    AI_EDIT_ACTION_CATEGORIES,
    AI_EDIT_ACTION_COUNT,
    AI_EDIT_ACTION_IDS,
    AI_EDIT_ACTIONS,
    AI_EDIT_INPUT_MAX_CHARS,
    AI_EDIT_INPUT_PLACEHOLDER,
    AI_EDIT_OUTPUT_CONSTRAINTS,
    AI_EDIT_PRIORITY_COUNTS,
    AI_EDIT_SYSTEM_PROMPT,
    buildAiEditUserPrompt,
    getAiEditActionById,
    getAiEditActionsByCategory,
    getAiEditCategoryNameKey,
    getDefaultEnabledAiEditActions,
    isAiEditActionId,
    resolveAiEditInput,
    type AiEditActionDefinition,
    type AiEditActionId,
    type AiEditActionCategory,
    type AiEditPriority
} from '../../../src/shared/constants/ai/ai-edit-actions'
import { AI_EDIT_VALIDATION_MESSAGE_KEYS } from '../../../src/shared/utils/ai-edit-validator'
import { MESSAGES, SUPPORTED_LOCALES } from '../../../src/shared/i18n'

/** 从词典节点按点分 key 解析字符串（缺失返回空串） */
function resolveMessage(locale: 'zh-CN' | 'en-US', key: string): string {
    let node: unknown = MESSAGES[locale]
    for (const segment of key.split('.')) {
        if (!node || typeof node !== 'object') {
            return ''
        }
        node = (node as Record<string, unknown>)[segment]
    }
    return typeof node === 'string' ? node : ''
}

/** 期望的 P0 默认启用集合（需求确认的 8 项） */
const EXPECTED_DEFAULT_ENABLED: readonly AiEditActionId[] = [
    'rewrite',
    'polish',
    'proofread',
    'translate-en',
    'translate-zh',
    'table',
    'flowchart',
    'summary'
]

/** 各分类动作数（需求 §2.6 清单） */
const EXPECTED_CATEGORY_COUNTS: Record<AiEditActionCategory, number> = {
    rewrite: 7,
    translate: 4,
    structure: 7,
    generate: 6,
    analyze: 6
}

describe('AI 编辑动作清单不变量', () => {
    it('共 30 项动作，id 唯一且与 id 联合类型清单一致', () => {
        expect(AI_EDIT_ACTION_COUNT).toBe(30)
        expect(AI_EDIT_ACTIONS).toHaveLength(30)
        expect(AI_EDIT_ACTION_IDS).toHaveLength(30)
        const ids = AI_EDIT_ACTIONS.map((action) => action.id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(ids).toEqual([...AI_EDIT_ACTION_IDS])
        // 需求清单中的 30 个 kebab-case id 全部登记（顺序抽查首尾与关键项）
        expect(ids[0]).toBe('rewrite')
        expect(ids[29]).toBe('style-check')
        expect(ids).toContain('remove-redundancy')
        expect(ids).toContain('sequence-mindmap')
        expect(ids).toContain('front-matter')
        expect(ids).toContain('continue-writing')
        expect(ids).toContain('reading-outline')
    })

    it('5 个分类全覆盖，且各分类动作数为 7/4/7/6/6', () => {
        expect(AI_EDIT_ACTION_CATEGORIES).toEqual([
            'rewrite',
            'translate',
            'structure',
            'generate',
            'analyze'
        ])
        for (const category of AI_EDIT_ACTION_CATEGORIES) {
            expect(getAiEditActionsByCategory(category)).toHaveLength(
                EXPECTED_CATEGORY_COUNTS[category]
            )
            expect(getAiEditActionsByCategory(category).every((a) => a.category === category)).toBe(
                true
            )
        }
        const counted = AI_EDIT_ACTION_CATEGORIES.reduce(
            (sum, category) => sum + EXPECTED_CATEGORY_COUNTS[category],
            0
        )
        expect(counted).toBe(30)
    })

    it('优先级分布 P0 8 / P1 10 / P2 12，且优先级取值仅在 P0/P1/P2', () => {
        expect(AI_EDIT_PRIORITY_COUNTS).toEqual({ P0: 8, P1: 10, P2: 12 })
        for (const priority of ['P0', 'P1', 'P2'] as const) {
            expect(AI_EDIT_ACTIONS.filter((action) => action.priority === priority)).toHaveLength(
                AI_EDIT_PRIORITY_COUNTS[priority satisfies AiEditPriority]
            )
        }
        expect(
            AI_EDIT_ACTIONS.every((action) => ['P0', 'P1', 'P2'].includes(action.priority))
        ).toBe(true)
    })

    it('默认启用集合 = P0 8 项（30 项全部实现，但默认启用子集受 defaultEnabled 控制）', () => {
        const enabled = getDefaultEnabledAiEditActions().map((action) => action.id)
        expect(enabled).toEqual([...EXPECTED_DEFAULT_ENABLED])
        expect(enabled).toHaveLength(8)
        expect(
            AI_EDIT_ACTIONS.filter((action) => action.defaultEnabled).every(
                (action) => action.priority === 'P0'
            )
        ).toBe(true)
    })

    it('动作定义形态合法：i18n key 前缀 + 输出形态与校验器匹配 + 插入位置合法', () => {
        for (const action of AI_EDIT_ACTIONS) {
            expect(action.nameKey).toBe(`editorUi.aiEdit.actions.${action.id}.name`)
            expect(action.descriptionKey).toBe(`editorUi.aiEdit.actions.${action.id}.description`)
            expect(['selection', 'document']).toContain(action.inputScope)
            expect(['start', 'end']).toContain(action.insertPosition)
            expect(['none', 'markdown', 'table', 'mermaid', 'yaml-front-matter']).toContain(
                action.validator
            )
            // 输出形态 ↔ 校验器一致性（避免配置错位导致校验器不生效）
            if (action.outputKind === 'table') {
                expect(action.validator).toBe('table')
            }
            if (action.outputKind === 'mermaid') {
                expect(action.validator).toBe('mermaid')
            }
            if (action.outputKind === 'yaml-front-matter') {
                expect(action.validator).toBe('yaml-front-matter')
            }
            if (action.outputKind === 'markdown') {
                expect(action.validator).toBe('markdown')
            }
        }
    })

    it('提示词模板：每项包含且仅包含一个 {input} 占位符，且都有专门指令', () => {
        const inputs = AI_EDIT_ACTIONS.filter((action) =>
            action.promptTemplate.includes(AI_EDIT_INPUT_PLACEHOLDER)
        )
        expect(inputs).toHaveLength(30)
        for (const action of AI_EDIT_ACTIONS) {
            const occurrences = action.promptTemplate.split(AI_EDIT_INPUT_PLACEHOLDER).length - 1
            expect(occurrences, action.id).toBe(1)
            expect(action.promptTemplate.length, action.id).toBeGreaterThan(10)
        }
        // 专门指令：不同动作的提示词互不相同（防止复制粘贴后忘记改写）
        const templates = new Set(AI_EDIT_ACTIONS.map((action) => action.promptTemplate))
        expect(templates.size).toBe(AI_EDIT_ACTIONS.length)
    })

    it('系统提示包含中文输出约束（不输出解释 / 保持 Markdown / 不编造事实）', () => {
        expect(AI_EDIT_SYSTEM_PROMPT).toContain('Markdown')
        expect(AI_EDIT_SYSTEM_PROMPT).toContain('不要输出解释')
        expect(AI_EDIT_SYSTEM_PROMPT).toContain('不要编造')
    })
})

describe('查询函数', () => {
    it('getAiEditActionById / isAiEditActionId', () => {
        const action = getAiEditActionById('rewrite')
        expect(action?.id).toBe('rewrite')
        expect(action?.priority).toBe('P0')
        expect(getAiEditActionById('not-exists')).toBeUndefined()
        expect(getAiEditActionById('')).toBeUndefined()
        expect(getAiEditActionById(123)).toBeUndefined()
        expect(isAiEditActionId('summary')).toBe(true)
        expect(isAiEditActionId('nope')).toBe(false)
    })

    it('分类名 i18n key 生成', () => {
        expect(getAiEditCategoryNameKey('rewrite')).toBe('editorUi.aiEdit.categories.rewrite')
        expect(getAiEditCategoryNameKey('analyze')).toBe('editorUi.aiEdit.categories.analyze')
    })
})

describe('提示词拼装', () => {
    const rewrite = getAiEditActionById('rewrite') as AiEditActionDefinition

    it('替换 {input} 为待处理内容并追加输出约束', () => {
        const prompt = buildAiEditUserPrompt(rewrite, '原始内容 ABC')
        expect(prompt).toContain('原始内容 ABC')
        expect(prompt).not.toContain(AI_EDIT_INPUT_PLACEHOLDER)
        expect(prompt).toContain(AI_EDIT_OUTPUT_CONSTRAINTS.markdown)
        // 模板中的专门指令仍在
        expect(prompt).toContain('改写')
    })

    it('输入中的 $& / $1 等替换特殊字符不被当作替换模式', () => {
        const prompt = buildAiEditUserPrompt(rewrite, '价格 $& 与 $1 与 $`')
        expect(prompt).toContain('价格 $& 与 $1 与 $`')
    })

    it('table / mermaid / front-matter 动作追加对应输出约束', () => {
        const table = getAiEditActionById('table') as AiEditActionDefinition
        const mermaid = getAiEditActionById('flowchart') as AiEditActionDefinition
        const yaml = getAiEditActionById('front-matter') as AiEditActionDefinition
        expect(buildAiEditUserPrompt(table, 'x')).toContain(AI_EDIT_OUTPUT_CONSTRAINTS.table)
        expect(buildAiEditUserPrompt(mermaid, 'x')).toContain(AI_EDIT_OUTPUT_CONSTRAINTS.mermaid)
        expect(buildAiEditUserPrompt(yaml, 'x')).toContain(
            AI_EDIT_OUTPUT_CONSTRAINTS['yaml-front-matter']
        )
    })

    it('全部输出形态都有约束文案（Record 完整性）', () => {
        expect(Object.keys(AI_EDIT_OUTPUT_CONSTRAINTS)).toEqual([
            'text',
            'markdown',
            'table',
            'mermaid',
            'yaml-front-matter',
            'json'
        ])
    })
})

describe('输入范围解析（resolveAiEditInput）', () => {
    const selectionAction = getAiEditActionById('rewrite') as AiEditActionDefinition
    const documentAction = getAiEditActionById('summary') as AiEditActionDefinition

    it('选区型动作：无选区返回 NO_SELECTION；有选区取选区', () => {
        expect(
            resolveAiEditInput(selectionAction, { selection: '   ', documentContent: '全文' })
        ).toEqual({ ok: false, code: 'NO_SELECTION' })
        const resolved = resolveAiEditInput(selectionAction, {
            selection: '选中内容',
            documentContent: '整篇文档'
        })
        expect(resolved).toEqual({
            ok: true,
            scope: 'selection',
            text: '选中内容',
            truncated: false,
            totalChars: 4
        })
    })

    it('文档型动作：无选区取全文；有选区按选区局部处理', () => {
        expect(
            resolveAiEditInput(documentAction, { selection: '', documentContent: '整篇文档' })
        ).toMatchObject({ ok: true, scope: 'document', text: '整篇文档' })
        expect(
            resolveAiEditInput(documentAction, {
                selection: '局部段落',
                documentContent: '整篇文档'
            })
        ).toMatchObject({ ok: true, scope: 'selection', text: '局部段落' })
    })

    it('文档型动作：选区与全文都为空返回 INPUT_EMPTY', () => {
        expect(
            resolveAiEditInput(documentAction, {
                selection: '',
                documentContent: '   '
            })
        ).toEqual({ ok: false, code: 'INPUT_EMPTY' })
    })

    it('超长输入按 AI_EDIT_INPUT_MAX_CHARS 截断并标记', () => {
        const longText = 'a'.repeat(AI_EDIT_INPUT_MAX_CHARS + 50)
        const resolved = resolveAiEditInput(documentAction, {
            selection: '',
            documentContent: longText
        })
        expect(resolved.ok).toBe(true)
        if (!resolved.ok) {
            return
        }
        expect(resolved.truncated).toBe(true)
        expect(resolved.totalChars).toBe(AI_EDIT_INPUT_MAX_CHARS + 50)
        expect(resolved.text).toHaveLength(AI_EDIT_INPUT_MAX_CHARS)
        // 恰好等于上限时不截断（边界）
        const exact = resolveAiEditInput(documentAction, {
            selection: '',
            documentContent: 'b'.repeat(AI_EDIT_INPUT_MAX_CHARS)
        })
        expect(exact.ok).toBe(true)
        if (exact.ok) {
            expect(exact.truncated).toBe(false)
        }
    })

    it('非字符串输入按空串处理（防御性）', () => {
        const resolved = resolveAiEditInput(documentAction, {
            selection: undefined as unknown as string,
            documentContent: undefined as unknown as string
        })
        expect(resolved).toEqual({ ok: false, code: 'INPUT_EMPTY' })
    })
})

describe('i18n 键可达性（30 动作 + 分类 + 状态/对话框/校验提示）', () => {
    /** 动态解析的 i18n key 集合（静态扫描覆盖不到，这里逐个校验词典） */
    const dynamicKeys: string[] = [
        'editorUi.aiEdit.menuTitle',
        'editorUi.aiEdit.dialog.title',
        'editorUi.aiEdit.dialog.genericTitle',
        'editorUi.aiEdit.dialog.actionLabel',
        'editorUi.aiEdit.dialog.inputSelection',
        'editorUi.aiEdit.dialog.inputDocument',
        'editorUi.aiEdit.dialog.attempt',
        'editorUi.aiEdit.dialog.inputTruncated',
        'editorUi.aiEdit.dialog.outputTruncated',
        'editorUi.aiEdit.dialog.generating',
        'editorUi.aiEdit.dialog.generatingHint',
        'editorUi.aiEdit.dialog.replaceSelection',
        'editorUi.aiEdit.dialog.insertAtStart',
        'editorUi.aiEdit.dialog.insertAtEnd',
        'editorUi.aiEdit.dialog.applyHint',
        'editorUi.aiEdit.dialog.invalidHint',
        'editorUi.aiEdit.dialog.applying',
        'editorUi.aiEdit.dialog.cancel',
        'editorUi.aiEdit.dialog.retry',
        'editorUi.aiEdit.dialog.apply',
        'editorUi.aiEdit.dialog.close',
        'editorUi.aiEdit.dialog.success',
        'editorUi.aiEdit.status.busy',
        'editorUi.aiEdit.status.rawReadonly',
        'editorUi.aiEdit.status.noModel',
        'editorUi.aiEdit.status.openAiSettings',
        'editorUi.aiEdit.status.noSelection',
        'editorUi.aiEdit.status.inputEmpty',
        'editorUi.aiEdit.status.editorUnavailable',
        'editorUi.aiEdit.status.timeout',
        'editorUi.aiEdit.status.canceled',
        'editorUi.aiEdit.status.requestFailed',
        'editorUi.aiEdit.status.unknownAction',
        'editorUi.aiEdit.status.retryLimit',
        'editorUi.aiEdit.status.invalidInput',
        'editorUi.aiEdit.status.oldTextNotFound',
        'editorUi.aiEdit.status.oldTextAmbiguous',
        ...Object.values(AI_EDIT_VALIDATION_MESSAGE_KEYS),
        ...AI_EDIT_ACTIONS.flatMap((action) => [action.nameKey, action.descriptionKey]),
        ...AI_EDIT_ACTION_CATEGORIES.map((category) => getAiEditCategoryNameKey(category)),
        'editorUi.commandPalette.category.aiEdit'
    ]

    it('中英两语言词典全部可解析且非空', () => {
        expect(SUPPORTED_LOCALES).toEqual(['zh-CN', 'en-US'])
        for (const locale of SUPPORTED_LOCALES) {
            for (const key of dynamicKeys) {
                expect(resolveMessage(locale, key), `${locale} 缺少 ${key}`).not.toBe('')
            }
        }
    })

    it('en-US 词典无中日韩汉字（品牌「白泽」等白名单之外不允许）', () => {
        const cjk = /[\u3400-\u4dbf\u4e00-\u9fff]/
        for (const action of AI_EDIT_ACTIONS) {
            expect(resolveMessage('en-US', action.nameKey)).not.toMatch(cjk)
            expect(resolveMessage('en-US', action.descriptionKey)).not.toMatch(cjk)
        }
    })
})

/**
 * 1.5.8 Wave 1：AI 工具注册表不变量（`src/shared/constants/ai-tools.ts`）
 *
 * 覆盖：
 * 1. 首批 10 个只读工具（id 集合/顺序/权限矩阵/schema 结构）；
 * 2. 每个工具的 nameKey / descriptionKey / 属性 descriptionKey 在 zh-CN 与 en-US
 *    双语词典中均可解析（i18n 双语对称门禁之外的工具层守护）；
 * 3. schema 自洽：required ⊆ properties、属性类型合法、字符串属性 maxLength 为正整数；
 * 4. Agent 运行上限常量口径（8 步 / 60s / 5 分钟 / 8 KiB / 重复 2 次）；
 * 5. 查询函数：getAiToolById / isAiToolId / isReadOnlyAutoTool / getReadOnlyToolIds。
 */
import { describe, expect, it } from 'vitest'
import {
    AI_AGENT_MAX_DUPLICATE_CALLS,
    AI_AGENT_MAX_STEPS,
    AI_AGENT_MAX_TOOL_CALLS_PER_STEP,
    AI_AGENT_STEP_TIMEOUT_MS,
    AI_AGENT_TOTAL_TIMEOUT_MS,
    AI_EXEC_TOOLS,
    AI_READ_TOOLS,
    AI_TOOL_COUNT,
    AI_TOOL_DEFINITIONS,
    AI_TOOL_RESULT_MAX_BYTES,
    AI_WRITE_TOOLS,
    getAiToolById,
    getReadOnlyToolIds,
    isAiToolId,
    isReadOnlyAutoTool
} from '../../src/shared/constants/ai-tools'
import { translate } from '../../src/shared/i18n'

/** Wave 1 首批只读工具 id（与需求 REQ-AG-02 的 10 个一一对应） */
const EXPECTED_READ_TOOL_IDS = [
    'search_workspace',
    'read_file',
    'list_dir',
    'search_wiki',
    'read_wiki_page',
    'read_schema',
    'list_tags',
    'get_backlinks',
    'read_raw',
    'get_current_document'
] as const

/** 断言 key 在指定语言词典可解析（不用 zh 回退，防英文缺键） */
function expectTranslated(key: string, locale: 'zh-CN' | 'en-US'): string {
    const value = translate(key, locale)
    expect(value, `${locale} 缺少词典键：${key}`).not.toBe(key)
    expect(value.trim().length).toBeGreaterThan(0)
    return value
}

describe('AI 工具注册表：首批只读工具', () => {
    it('AI_READ_TOOLS 恰好 10 个且 id/顺序与需求一致', () => {
        expect(AI_TOOL_COUNT).toBe(10)
        expect(AI_READ_TOOLS.map((tool) => tool.id)).toEqual([...EXPECTED_READ_TOOL_IDS])
    })

    it('全部只读工具均为 category=read + permission=auto（无审批要求）', () => {
        for (const tool of AI_READ_TOOLS) {
            expect(tool.category, tool.id).toBe('read')
            expect(tool.permission, tool.id).toBe('auto')
        }
    })

    it('Wave 1 写工具/执行类工具为空占位（Wave 2/3 追加）', () => {
        expect(AI_WRITE_TOOLS).toHaveLength(0)
        expect(AI_EXEC_TOOLS).toHaveLength(0)
        expect(AI_TOOL_DEFINITIONS.map((tool) => tool.id)).toEqual([...EXPECTED_READ_TOOL_IDS])
    })

    it('工具 id 全局唯一、nameKey/descriptionKey 唯一且带 editorUi.aiAgent.tools 前缀', () => {
        const ids = AI_TOOL_DEFINITIONS.map((tool) => tool.id)
        expect(new Set(ids).size).toBe(ids.length)
        const keys = AI_TOOL_DEFINITIONS.flatMap((tool) => [tool.nameKey, tool.descriptionKey])
        expect(new Set(keys).size).toBe(keys.length)
        for (const tool of AI_TOOL_DEFINITIONS) {
            expect(tool.nameKey).toBe(`editorUi.aiAgent.tools.${tool.id}.name`)
            expect(tool.descriptionKey).toBe(`editorUi.aiAgent.tools.${tool.id}.description`)
        }
    })

    it('schema 自洽：object 类型、required ⊆ properties、属性类型/长度合法', () => {
        for (const tool of AI_TOOL_DEFINITIONS) {
            const schema = tool.inputSchema
            expect(schema.type, tool.id).toBe('object')
            const propertyNames = Object.keys(schema.properties)
            for (const required of schema.required) {
                expect(
                    propertyNames,
                    `${tool.id} required 未在 properties 中：${required}`
                ).toContain(required)
            }
            for (const [name, property] of Object.entries(schema.properties)) {
                expect(['string', 'number', 'boolean'], `${tool.id}.${name}`).toContain(
                    property.type
                )
                expect(property.descriptionKey.length).toBeGreaterThan(0)
                if (property.maxLength !== undefined) {
                    expect(Number.isInteger(property.maxLength)).toBe(true)
                    expect(property.maxLength).toBeGreaterThan(0)
                }
                expectTranslated(property.descriptionKey, 'zh-CN')
                expectTranslated(property.descriptionKey, 'en-US')
            }
            // 字符串必填参数必须有长度上限（防超长载荷进入执行器）
            for (const required of schema.required) {
                const property = schema.properties[required]
                if (property.type === 'string') {
                    expect(property.maxLength).toBeGreaterThan(0)
                }
            }
        }
    })

    it('每个工具的 nameKey/descriptionKey 在 zh-CN 与 en-US 词典中均可解析且互不相同', () => {
        for (const tool of AI_TOOL_DEFINITIONS) {
            const zhName = expectTranslated(tool.nameKey, 'zh-CN')
            const enName = expectTranslated(tool.nameKey, 'en-US')
            const zhDescription = expectTranslated(tool.descriptionKey, 'zh-CN')
            const enDescription = expectTranslated(tool.descriptionKey, 'en-US')
            expect(zhName).not.toBe(enName)
            expect(zhDescription).not.toBe(enDescription)
            expect(zhDescription.length).toBeGreaterThan(10)
        }
    })
})

describe('AI 工具注册表：运行上限常量', () => {
    it('Agent Loop 上限口径与需求一致（8 步 / 每步 60s / 总 5 分钟）', () => {
        expect(AI_AGENT_MAX_STEPS).toBe(8)
        expect(AI_AGENT_STEP_TIMEOUT_MS).toBe(60_000)
        expect(AI_AGENT_TOTAL_TIMEOUT_MS).toBe(5 * 60_000)
    })

    it('工具结果截断 8 KiB、重复调用上限 2、单步工具调用上限合理', () => {
        expect(AI_TOOL_RESULT_MAX_BYTES).toBe(8 * 1024)
        expect(AI_AGENT_MAX_DUPLICATE_CALLS).toBe(2)
        expect(AI_AGENT_MAX_TOOL_CALLS_PER_STEP).toBeGreaterThan(0)
        expect(AI_AGENT_MAX_TOOL_CALLS_PER_STEP).toBeLessThanOrEqual(16)
    })
})

describe('AI 工具注册表：查询函数', () => {
    it('getAiToolById 命中已登记工具；未知/非字符串返回 undefined', () => {
        expect(getAiToolById('read_file')?.id).toBe('read_file')
        expect(getAiToolById('write_file')).toBeUndefined()
        expect(getAiToolById(undefined)).toBeUndefined()
        expect(getAiToolById(123)).toBeUndefined()
    })

    it('isAiToolId 仅对已登记 id 返回 true', () => {
        for (const id of EXPECTED_READ_TOOL_IDS) {
            expect(isAiToolId(id)).toBe(true)
        }
        expect(isAiToolId('unknown_tool')).toBe(false)
        expect(isAiToolId(null)).toBe(false)
    })

    it('isReadOnlyAutoTool：只读工具 true；未知与（未来）写工具 false', () => {
        for (const id of EXPECTED_READ_TOOL_IDS) {
            expect(isReadOnlyAutoTool(id)).toBe(true)
        }
        expect(isReadOnlyAutoTool('delete_file')).toBe(false)
        expect(isReadOnlyAutoTool(undefined)).toBe(false)
    })

    it('getReadOnlyToolIds 返回全部 10 个只读工具 id', () => {
        expect(getReadOnlyToolIds()).toEqual([...EXPECTED_READ_TOOL_IDS])
    })
})

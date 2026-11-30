/**
 * 1.5.8 Wave 1/2：AI 工具注册表不变量（`src/shared/constants/ai/ai-tools.ts`）
 *
 * 覆盖：
 * 1. 10 个只读工具（id 集合/顺序/权限矩阵/schema 结构）；
 * 2. Wave 2：4 个写工具（approval + wiki 路径强约束）与 1 个执行类工具（confirm）；
 * 3. 每个工具的 nameKey / descriptionKey / 属性 descriptionKey 在 zh-CN 与 en-US
 *    双语词典中均可解析（i18n 双语对称门禁之外的工具层守护）；
 * 4. schema 自洽：required ⊆ properties、属性类型合法、字符串属性 maxLength 为正整数、
 *    写工具正文/片段长度上限与需求一致；
 * 5. Agent 运行上限常量口径（8 步 / 60s / 5 分钟 / 8 KiB / 重复 2 次）；
 * 6. 查询函数：getAiToolById / isAiToolId / isReadOnlyAutoTool / isWriteApprovalTool /
 *    isTerminalExecTool / isEditorOnlyWriteTool / getReadOnlyToolIds / getWriteToolIds /
 *    getExecToolIds / getAllToolIds；
 * 7. 跨进程纯内容拼装函数：buildCreatePageContent（title → front matter）/
 *    buildWikiAppendContent（追加内容分隔）/ normalizeInsertPosition。
 */
import { describe, expect, it } from 'vitest'
import {
    AI_AGENT_HISTORY_DEFAULT_LIMIT,
    AI_AGENT_HISTORY_MAX_LIMIT,
    AI_AGENT_MAX_DUPLICATE_CALLS,
    AI_AGENT_MAX_STEPS,
    AI_AGENT_MAX_TOOL_CALLS_PER_STEP,
    AI_AGENT_MCP_TOOLS_MAX,
    AI_AGENT_STEP_TIMEOUT_MS,
    AI_AGENT_TOOL_DEFINITIONS_MAX,
    AI_AGENT_TOTAL_TIMEOUT_MS,
    AI_EXEC_TOOLS,
    AI_MCP_CLIENT_LIMITS,
    AI_PLUGIN_FILE_BRIDGE_TOOLS,
    AI_PLUGIN_FILE_TOOL_COUNT,
    AI_PLUGIN_FILE_TOOLS,
    AI_PLUGIN_TOOL_COUNT,
    AI_PLUGIN_TOOLS,
    AI_READ_TOOLS,
    AI_TOOL_COUNT,
    AI_TOOL_CURRENT_DOCUMENT_TARGET,
    AI_TOOL_DEFINITIONS,
    AI_TOOL_EXEC_COMMAND_MAX_CHARS,
    AI_TOOL_RESULT_MAX_BYTES,
    AI_TOOL_SNAPSHOT_MAX_COUNT,
    AI_TOOL_TOTAL_COUNT,
    AI_TOOL_WRITE_CONTENT_MAX_CHARS,
    AI_TOOL_WRITE_OLD_TEXT_MAX_CHARS,
    AI_WRITE_TOOLS,
    buildCreatePageContent,
    buildMcpAgentToolId,
    buildWikiAppendContent,
    getAiToolById,
    getAllToolIds,
    getExecToolIds,
    getReadOnlyToolIds,
    getWriteToolIds,
    isAiToolId,
    isEditorOnlyWriteTool,
    isMcpAgentToolId,
    isPluginToolId,
    isReadOnlyAutoTool,
    isTerminalExecTool,
    isWriteApprovalTool,
    normalizeInsertPosition,
    parseMcpAgentToolId
} from '../../../src/shared/constants/ai/ai-tools'
import { PLUGIN_TOOL_RUNNER_DEFINITIONS } from '../../../src/shared/utils/plugin-tool-runner'
import { translate } from '../../../src/shared/i18n'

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

/** Wave 2 写工具 id（顺序即模型工具描述顺序） */
const EXPECTED_WRITE_TOOL_IDS = [
    'write_file',
    'create_page',
    'apply_edit',
    'insert_generated'
] as const

/** Wave 2 执行类工具 id */
const EXPECTED_EXEC_TOOL_IDS = ['run_terminal_command'] as const

/** Wave 3 插件 P0 纯计算工具 id（与 runner 元数据顺序一致） */
const EXPECTED_PLUGIN_TOOL_IDS = [
    'plugin.json-format',
    'plugin.sql-format',
    'plugin.csv-to-html',
    'plugin.text-fullwidth',
    'plugin.text-case',
    'plugin.line-sort',
    'plugin.url-encode',
    'plugin.base64',
    'plugin.hex',
    'plugin.timestamp',
    'plugin.hash',
    'plugin.uuid',
    'plugin.radix',
    'plugin.text-stats',
    'plugin.regex-test'
] as const

/** Wave 3 插件 P1 文件工具 id（渲染层执行桥） */
const EXPECTED_PLUGIN_FILE_TOOL_IDS = [
    'plugin-file.encrypt',
    'plugin-file.decrypt',
    'plugin-file.image-compress',
    'plugin-file.image-convert',
    'plugin-file.pdf-extract'
] as const

/** Wave 3 hidden 文件桥工具 id（模型不可见） */
const EXPECTED_HIDDEN_BRIDGE_TOOL_IDS = ['plugin-file.read', 'plugin-file.write'] as const

/** 断言 key 在指定语言词典可解析（不用 zh 回退，防英文缺键） */
function expectTranslated(key: string, locale: 'zh-CN' | 'en-US'): string {
    const value = translate(key, locale)
    expect(value, `${locale} 缺少词典键：${key}`).not.toBe(key)
    expect(value.trim().length).toBeGreaterThan(0)
    return value
}

describe('AI 工具注册表：只读工具（Wave 1）', () => {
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

    it('查询函数：getReadOnlyToolIds 返回全部 10 个只读工具 id', () => {
        expect(getReadOnlyToolIds()).toEqual([...EXPECTED_READ_TOOL_IDS])
    })
})

describe('AI 工具注册表：写工具（Wave 2，approval）', () => {
    it('AI_WRITE_TOOLS 恰好 4 个且 id/顺序与需求一致', () => {
        expect(AI_WRITE_TOOLS.map((tool) => tool.id)).toEqual([...EXPECTED_WRITE_TOOL_IDS])
    })

    it('全部写工具均为 category=write + permission=approval（必须 diff 审批）', () => {
        for (const tool of AI_WRITE_TOOLS) {
            expect(tool.category, tool.id).toBe('write')
            expect(tool.permission, tool.id).toBe('approval')
            expect(isWriteApprovalTool(tool.id), tool.id).toBe(true)
            expect(isReadOnlyAutoTool(tool.id), tool.id).toBe(false)
        }
        expect(getWriteToolIds()).toEqual([...EXPECTED_WRITE_TOOL_IDS])
    })

    it('写工具正文/片段长度上限与需求一致（content 32KB、oldText 4KB）', () => {
        const contentMax = AI_WRITE_TOOLS.map(
            (tool) => tool.inputSchema.properties.content?.maxLength
        ).filter((value): value is number => typeof value === 'number')
        expect(contentMax.length).toBeGreaterThanOrEqual(3)
        for (const maxLength of contentMax) {
            expect(maxLength).toBe(32 * 1024)
            expect(maxLength).toBe(AI_TOOL_WRITE_CONTENT_MAX_CHARS)
        }
        const applyEdit = getAiToolById('apply_edit')!
        expect(applyEdit.inputSchema.properties.oldText.maxLength).toBe(4 * 1024)
        expect(applyEdit.inputSchema.properties.oldText.maxLength).toBe(
            AI_TOOL_WRITE_OLD_TEXT_MAX_CHARS
        )
        // 正文允许换行（多行 Markdown），路径/标题保持单行
        expect(applyEdit.inputSchema.properties.newText.allowMultiline).toBe(true)
        expect(getAiToolById('write_file')!.inputSchema.properties.path.allowMultiline).toBe(
            undefined
        )
    })

    it('isEditorOnlyWriteTool：apply_edit 恒真；insert_generated 取决于 target', () => {
        expect(isEditorOnlyWriteTool('apply_edit')).toBe(true)
        expect(
            isEditorOnlyWriteTool('insert_generated', {
                target: AI_TOOL_CURRENT_DOCUMENT_TARGET
            })
        ).toBe(true)
        expect(isEditorOnlyWriteTool('insert_generated', { target: 'wiki/topics/a.md' })).toBe(
            false
        )
        expect(isEditorOnlyWriteTool('write_file')).toBe(false)
        expect(isEditorOnlyWriteTool(undefined)).toBe(false)
    })

    it('create_page 的 title 上限与 insert_generated 的 position/target 属性存在', () => {
        const createPage = getAiToolById('create_page')!
        expect(createPage.inputSchema.properties.title.maxLength).toBe(200)
        expect(createPage.inputSchema.required).toEqual(['path', 'content'])
        const insert = getAiToolById('insert_generated')!
        expect(insert.inputSchema.required).toEqual(['target', 'content'])
        expect(insert.inputSchema.properties.position.maxLength).toBeGreaterThan(0)
    })
})

describe('AI 工具注册表：执行类工具（Wave 2，confirm）', () => {
    it('AI_EXEC_TOOLS 恰好 1 个 run_terminal_command 且 permission=confirm', () => {
        expect(AI_EXEC_TOOLS.map((tool) => tool.id)).toEqual([...EXPECTED_EXEC_TOOL_IDS])
        const tool = AI_EXEC_TOOLS[0]
        expect(tool.category).toBe('exec')
        expect(tool.permission).toBe('confirm')
        expect(isTerminalExecTool(tool.id)).toBe(true)
        expect(getExecToolIds()).toEqual([...EXPECTED_EXEC_TOOL_IDS])
    })

    it('命令长度上限与 schema 一致（≤2KB、单行）', () => {
        const command = getAiToolById('run_terminal_command')!.inputSchema.properties.command
        expect(command.maxLength).toBe(2 * 1024)
        expect(command.maxLength).toBe(AI_TOOL_EXEC_COMMAND_MAX_CHARS)
        expect(command.allowMultiline).toBe(undefined)
    })
})

describe('AI 工具注册表：插件工具（Wave 3，REQ-AG-07）', () => {
    it('AI_PLUGIN_TOOLS 恰好 15 个，id/顺序与 runner 元数据一致且均为只读直通', () => {
        expect(AI_PLUGIN_TOOL_COUNT).toBe(15)
        expect(AI_PLUGIN_TOOLS.map((tool) => tool.id)).toEqual([...EXPECTED_PLUGIN_TOOL_IDS])
        expect(PLUGIN_TOOL_RUNNER_DEFINITIONS.map((definition) => definition.id)).toEqual([
            ...EXPECTED_PLUGIN_TOOL_IDS
        ])
        for (const tool of AI_PLUGIN_TOOLS) {
            expect(tool.category, tool.id).toBe('read')
            expect(tool.permission, tool.id).toBe('auto')
            expect(isReadOnlyAutoTool(tool.id), tool.id).toBe(true)
            expect(isPluginToolId(tool.id), tool.id).toBe(true)
        }
    })

    it('AI_PLUGIN_FILE_TOOLS 恰好 5 个（渲染层执行桥 + 审批；含 PDF 提取），hidden 桥工具不在模型可见列表', () => {
        expect(AI_PLUGIN_FILE_TOOL_COUNT).toBe(5)
        expect(AI_PLUGIN_FILE_TOOLS.map((tool) => tool.id)).toEqual([
            ...EXPECTED_PLUGIN_FILE_TOOL_IDS
        ])
        for (const tool of AI_PLUGIN_FILE_TOOLS) {
            // Wave 4b：PDF 提取为只读工具（category=read）但仍需审批；其余文件工具为写工具
            expect(tool.category, tool.id).toBe(
                tool.id === 'plugin-file.pdf-extract' ? 'read' : 'write'
            )
            expect(tool.permission, tool.id).toBe('approval')
            expect(tool.hidden, tool.id).toBeUndefined()
        }
        // hidden 桥工具：注册表可查（执行器/渲染层桥使用）但不进入模型工具列表
        expect(AI_PLUGIN_FILE_BRIDGE_TOOLS.map((tool) => tool.id)).toEqual([
            ...EXPECTED_HIDDEN_BRIDGE_TOOL_IDS
        ])
        for (const toolId of EXPECTED_HIDDEN_BRIDGE_TOOL_IDS) {
            const definition = getAiToolById(toolId)
            expect(definition, toolId).toBeDefined()
            expect(definition?.hidden, toolId).toBe(true)
            expect(
                AI_TOOL_DEFINITIONS.some((tool) => tool.id === toolId),
                toolId
            ).toBe(false)
        }
    })

    it('插件工具入参属性 i18n key 在中英词典均可解析（模型描述与轨迹 UI 共用）', () => {
        for (const tool of [...AI_PLUGIN_TOOLS, ...AI_PLUGIN_FILE_TOOLS]) {
            expectTranslated(tool.nameKey, 'zh-CN')
            expectTranslated(tool.nameKey, 'en-US')
            expectTranslated(tool.descriptionKey, 'zh-CN')
            expectTranslated(tool.descriptionKey, 'en-US')
            for (const property of Object.values(tool.inputSchema.properties)) {
                expectTranslated(property.descriptionKey, 'zh-CN')
                expectTranslated(property.descriptionKey, 'en-US')
            }
        }
    })
})

describe('AI 工具注册表：MCP 动态工具 id（Wave 3，REQ-AG-05）', () => {
    it('buildMcpAgentToolId / parseMcpAgentToolId / isMcpAgentToolId 双向一致', () => {
        const toolId = buildMcpAgentToolId('srv-abc_1', 'read_file')
        expect(toolId).toBe('mcp:srv-abc_1:read_file')
        expect(parseMcpAgentToolId(toolId)).toEqual({
            serverId: 'srv-abc_1',
            toolName: 'read_file'
        })
        expect(isMcpAgentToolId(toolId)).toBe(true)
    })

    it('非法形态拒绝：缺前缀/缺冒号/非法 serverId/非法工具名/非字符串', () => {
        expect(parseMcpAgentToolId('read_file')).toBeNull()
        expect(parseMcpAgentToolId('mcp:')).toBeNull()
        expect(parseMcpAgentToolId('mcp:srv')).toBeNull()
        expect(parseMcpAgentToolId('mcp:srv:')).toBeNull()
        expect(parseMcpAgentToolId('mcp:SRV:tool')).toBeNull()
        expect(parseMcpAgentToolId('mcp:srv:tool name')).toBeNull()
        expect(parseMcpAgentToolId(`mcp:srv:${'a'.repeat(129)}`)).toBeNull()
        expect(parseMcpAgentToolId(undefined)).toBeNull()
        expect(isMcpAgentToolId('plugin.json-format')).toBe(false)
    })

    it('MCP Client 上限口径（服务器 20 / 名称 80 / URL 2048 / 命令 512 / 参数 20×256 / env 20 / 结果 8 KiB）', () => {
        expect(AI_MCP_CLIENT_LIMITS.maxServers).toBe(20)
        expect(AI_MCP_CLIENT_LIMITS.maxNameChars).toBe(80)
        expect(AI_MCP_CLIENT_LIMITS.maxUrlChars).toBe(2048)
        expect(AI_MCP_CLIENT_LIMITS.maxCommandChars).toBe(512)
        expect(AI_MCP_CLIENT_LIMITS.maxArgs).toBe(20)
        expect(AI_MCP_CLIENT_LIMITS.maxArgChars).toBe(256)
        expect(AI_MCP_CLIENT_LIMITS.maxEnvItems).toBe(20)
        expect(AI_MCP_CLIENT_LIMITS.initTimeoutMs).toBe(15_000)
        expect(AI_MCP_CLIENT_LIMITS.toolCallTimeoutMs).toBe(60_000)
        expect(AI_MCP_CLIENT_LIMITS.toolResultMaxBytes).toBe(8 * 1024)
        // Wave 3 工具数量扩容：内置/插件 + MCP 动态工具总上限 64，MCP 单轮 24
        expect(AI_AGENT_TOOL_DEFINITIONS_MAX).toBe(64)
        expect(AI_AGENT_MCP_TOOLS_MAX).toBe(24)
    })
})

describe('AI 工具注册表：全局不变量', () => {
    it('全部工具 = 只读 10 + 插件 P0 15 + 写 4 + 执行 1 + 插件文件 5；id 全局唯一', () => {
        expect(AI_TOOL_TOTAL_COUNT).toBe(35)
        expect(AI_TOOL_DEFINITIONS).toHaveLength(35)
        const ids = AI_TOOL_DEFINITIONS.map((tool) => tool.id)
        expect(new Set(ids).size).toBe(ids.length)
        expect(getAllToolIds()).toEqual(ids)
        expect(ids).toEqual([
            ...EXPECTED_READ_TOOL_IDS,
            ...EXPECTED_PLUGIN_TOOL_IDS,
            ...EXPECTED_WRITE_TOOL_IDS,
            ...EXPECTED_EXEC_TOOL_IDS,
            ...EXPECTED_PLUGIN_FILE_TOOL_IDS
        ])
    })

    it('工具 id 全局唯一、nameKey/descriptionKey 唯一且 i18n 前缀按工具类型正确', () => {
        const keys = AI_TOOL_DEFINITIONS.flatMap((tool) => [tool.nameKey, tool.descriptionKey])
        expect(new Set(keys).size).toBe(keys.length)
        for (const tool of AI_TOOL_DEFINITIONS) {
            if (tool.id.startsWith('plugin-file.')) {
                const camelKey = tool.id
                    .slice('plugin-file.'.length)
                    .replace(/-([a-z])/g, (_match, char: string) => char.toUpperCase())
                expect(tool.nameKey).toBe(`editorUi.aiAgent.pluginFile.${camelKey}.name`)
                expect(tool.descriptionKey).toBe(
                    `editorUi.aiAgent.pluginFile.${camelKey}.description`
                )
                continue
            }
            if (tool.id.startsWith('plugin.')) {
                expect(tool.nameKey).toMatch(/^editorUi\.aiAgent\.pluginTools\.[A-Za-z0-9]+\.name$/)
                expect(tool.descriptionKey).toMatch(
                    /^editorUi\.aiAgent\.pluginTools\.[A-Za-z0-9]+\.description$/
                )
                continue
            }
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

    it('Wave 2 快照/历史上限口径（快照保留 100、历史默认 20 / 最大 100）', () => {
        expect(AI_TOOL_SNAPSHOT_MAX_COUNT).toBe(100)
        expect(AI_AGENT_HISTORY_DEFAULT_LIMIT).toBe(20)
        expect(AI_AGENT_HISTORY_MAX_LIMIT).toBe(100)
    })
})

describe('AI 工具注册表：查询函数', () => {
    it('getAiToolById 命中已登记工具；未知/非字符串返回 undefined', () => {
        expect(getAiToolById('read_file')?.id).toBe('read_file')
        expect(getAiToolById('write_file')?.id).toBe('write_file')
        expect(getAiToolById('run_terminal_command')?.id).toBe('run_terminal_command')
        expect(getAiToolById('delete_everything')).toBeUndefined()
        expect(getAiToolById(undefined)).toBeUndefined()
        expect(getAiToolById(123)).toBeUndefined()
    })

    it('isAiToolId 仅对已登记 id 返回 true（含 Wave 2 写/执行类 + Wave 3 插件工具）', () => {
        for (const id of [
            ...EXPECTED_READ_TOOL_IDS,
            ...EXPECTED_WRITE_TOOL_IDS,
            ...EXPECTED_EXEC_TOOL_IDS,
            ...EXPECTED_PLUGIN_TOOL_IDS,
            ...EXPECTED_PLUGIN_FILE_TOOL_IDS,
            ...EXPECTED_HIDDEN_BRIDGE_TOOL_IDS
        ]) {
            expect(isAiToolId(id), id).toBe(true)
        }
        expect(isAiToolId('unknown_tool')).toBe(false)
        expect(isAiToolId(null)).toBe(false)
    })

    it('isReadOnlyAutoTool：内置只读 + 插件 P0 工具 true；写工具/执行类/未知 false', () => {
        for (const id of [...EXPECTED_READ_TOOL_IDS, ...EXPECTED_PLUGIN_TOOL_IDS]) {
            expect(isReadOnlyAutoTool(id), id).toBe(true)
        }
        for (const id of [
            ...EXPECTED_WRITE_TOOL_IDS,
            ...EXPECTED_EXEC_TOOL_IDS,
            ...EXPECTED_PLUGIN_FILE_TOOL_IDS
        ]) {
            expect(isReadOnlyAutoTool(id), id).toBe(false)
        }
        expect(isReadOnlyAutoTool('delete_file')).toBe(false)
        expect(isReadOnlyAutoTool(undefined)).toBe(false)
    })

    it('isWriteApprovalTool / isTerminalExecTool 互斥且未知值 false', () => {
        expect(isWriteApprovalTool('write_file')).toBe(true)
        expect(isWriteApprovalTool('apply_edit')).toBe(true)
        expect(isWriteApprovalTool('read_file')).toBe(false)
        expect(isWriteApprovalTool(undefined)).toBe(false)
        expect(isTerminalExecTool('run_terminal_command')).toBe(true)
        expect(isTerminalExecTool('write_file')).toBe(false)
        expect(isTerminalExecTool(null)).toBe(false)
    })
})

describe('AI 工具注册表：跨进程纯内容拼装函数', () => {
    it('buildCreatePageContent：无标题/已有 front matter 原样返回；否则补 title', () => {
        expect(buildCreatePageContent('', '# 正文')).toBe('# 正文')
        expect(buildCreatePageContent(undefined, '# 正文')).toBe('# 正文')
        const existing = '---\ntitle: 旧标题\n---\n\n# 正文'
        expect(buildCreatePageContent('新标题', existing)).toBe(existing)
        expect(buildCreatePageContent('新标题', '# 正文')).toBe('---\ntitle: 新标题\n---\n\n# 正文')
        // 标题单行化（防御性清洗换行）
        expect(buildCreatePageContent('  标题\n二  ', '正文')).toContain('title: 标题 二')
    })

    it('buildWikiAppendContent：空内容直接返回；非空保证空行分隔且去尾部空白', () => {
        expect(buildWikiAppendContent('', '新内容')).toBe('新内容')
        expect(buildWikiAppendContent('# 旧\n\n', '新内容')).toBe('# 旧\n\n新内容')
        expect(buildWikiAppendContent('# 旧', '新内容')).toBe('# 旧\n\n新内容')
    })

    it('normalizeInsertPosition：cursor 保留，其余回落 end', () => {
        expect(normalizeInsertPosition('cursor')).toBe('cursor')
        expect(normalizeInsertPosition('end')).toBe('end')
        expect(normalizeInsertPosition('middle')).toBe('end')
        expect(normalizeInsertPosition(undefined)).toBe('end')
    })
})

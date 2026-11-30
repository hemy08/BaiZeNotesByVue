// @vitest-environment node
/**
 * 1.5.8 Wave 4a：AI 编辑右键分组菜单 + 命令面板集成单测
 *
 * 覆盖：
 * 1. 菜单结构：5 个分类二级菜单、动作总数 30、分类内 P0 优先排序、状态提示与分隔线；
 * 2. 可用性置灰：raw 只读 / 无模型 / 执行中三种阻塞态的提示项与动作 disabled；
 * 3. 点击动作 → onSelectAction 回调携带动作 id；
 * 4. 命令面板：注册 30 条 `ai-edit:<id>` 命令（labelKey 复用动作名真源 / 分类 AI 编辑 /
 *    关键词可搜索），且命令 id 全局唯一；
 * 5. 命令面板懒加载桥：转发动作 id、失败不抛异常（仅日志）。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    AI_EDIT_ACTIONS,
    getAiEditActionsByCategory,
    getAiEditCategoryNameKey,
    type AiEditActionId
} from '../../../../src/shared/constants/ai/ai-edit-actions'
import {
    buildAiEditMenuItems,
    canRunAiEditMenuAction,
    type AiEditMenuContext
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-menu'
import {
    buildAiEditPaletteCommands,
    buildPaletteCommands,
    AI_EDIT_PALETTE_COMMAND_ID_PREFIX,
    filterPaletteCommands,
    type PaletteCommandHandlers
} from '../../../../src/renderer/src/components/search/command-registry'
import { runAiEditActionFromCommandPalette } from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-command-bridge'
import { logger } from '../../../../src/renderer/src/common/logger'

/** 伪翻译：动作名 key 返回动作 id；分类/状态 key 返回最后一段（便于断言标签） */
const translate = (key: string): string => {
    const actionMatch = /^editorUi\.aiEdit\.actions\.(.+)\.(?:name|description)$/.exec(key)
    if (actionMatch) {
        return actionMatch[1]
    }
    return key.split('.').slice(-1)[0] ?? key
}

/** 可用上下文（已配置模型 / 非 raw / 无进行中动作） */
const READY_CONTEXT: AiEditMenuContext = {
    rawReadonly: false,
    modelConfigured: true,
    busy: false
}

/** 收集菜单动作项（有 onClick 的叶子项） */
function collectActionItems(items: ReturnType<typeof buildAiEditMenuItems>): Array<{
    label?: unknown
    onClick?: () => void
    disabled?: unknown
}> {
    const leaves: Array<{ label?: unknown; onClick?: () => void; disabled?: unknown }> = []
    for (const item of items) {
        if (Array.isArray(item.children)) {
            for (const child of item.children) {
                leaves.push(child as { label?: unknown; onClick?: () => void; disabled?: unknown })
            }
        } else if (typeof item.onClick === 'function') {
            leaves.push(item as { label?: unknown; onClick?: () => void; disabled?: unknown })
        }
    }
    return leaves
}

describe('buildAiEditMenuItems：五分类分组菜单', () => {
    it('默认上下文：5 个分类二级菜单，每个分类动作数与注册表一致（合计 30）', () => {
        const items = buildAiEditMenuItems(READY_CONTEXT, { onSelectAction: vi.fn(), translate })
        expect(items).toHaveLength(5)
        const expectedCounts = [7, 4, 7, 6, 6]
        const categories = ['rewrite', 'translate', 'structure', 'generate', 'analyze'] as const
        items.forEach((item, index) => {
            expect(item.label).toBe(categories[index])
            expect(item.children).toHaveLength(expectedCounts[index])
        })
        expect(items.flatMap((item) => item.children ?? [])).toHaveLength(30)
    })

    it('分类内按优先级排序（P0 → P1 → P2），同优先级保持注册表顺序', () => {
        const items = buildAiEditMenuItems(READY_CONTEXT, { onSelectAction: vi.fn(), translate })
        const rewrite = items[0].children ?? []
        // rewrite 分类：P0 rewrite/polish/proofread → P1 condense/expand/tone → P2 remove-redundancy
        expect(rewrite.map((item) => item.label)).toEqual([
            'rewrite',
            'polish',
            'proofread',
            'condense',
            'expand',
            'tone',
            'remove-redundancy'
        ])
        const structure = items[2].children ?? []
        // structure 分类：P0 table/flowchart 在前，P1 list-todo/format-snippet 次之，P2 其余
        expect(structure.map((item) => item.label)).toEqual([
            'table',
            'flowchart',
            'list-todo',
            'format-snippet',
            'sequence-mindmap',
            'code-block',
            'front-matter'
        ])
    })

    it('点击动作项回调携带动作 id', () => {
        const onSelectAction = vi.fn()
        const items = buildAiEditMenuItems(READY_CONTEXT, { onSelectAction, translate })
        const leaves = collectActionItems(items)
        expect(leaves).toHaveLength(30)
        leaves[0].onClick?.()
        expect(onSelectAction).toHaveBeenCalledTimes(1)
        const firstId = getAiEditActionsByCategory('rewrite')[0].id
        expect(onSelectAction).toHaveBeenCalledWith(firstId)
    })

    it('分类标签使用共享 i18n key 生成（可注入翻译）', () => {
        const translateSpy = vi.fn((key: string) => key)
        buildAiEditMenuItems(READY_CONTEXT, { onSelectAction: vi.fn(), translate: translateSpy })
        expect(translateSpy).toHaveBeenCalledWith(getAiEditCategoryNameKey('rewrite'))
        expect(translateSpy).toHaveBeenCalledWith(getAiEditCategoryNameKey('analyze'))
        expect(translateSpy).toHaveBeenCalledWith('editorUi.aiEdit.actions.rewrite.name')
    })
})

describe('buildAiEditMenuItems：可用性置灰', () => {
    it('raw 只读：顶部禁用提示 + 全部分类动作 disabled', () => {
        const items = buildAiEditMenuItems(
            { ...READY_CONTEXT, rawReadonly: true },
            { onSelectAction: vi.fn(), translate }
        )
        // 提示项 + 分隔线 + 5 分类
        expect(items).toHaveLength(7)
        expect(items[0].label).toBe('rawReadonly')
        expect(items[0].disabled).toBe(true)
        expect(items[1].divided).toBe('self')
        const leaves = collectActionItems(items)
        expect(leaves).toHaveLength(30)
        expect(leaves.every((item) => item.disabled === true)).toBe(true)
    })

    it('无模型配置：提示 noModel；执行中：提示 busy', () => {
        const noModelItems = buildAiEditMenuItems(
            { ...READY_CONTEXT, modelConfigured: false },
            { onSelectAction: vi.fn(), translate }
        )
        expect(noModelItems[0].label).toBe('noModel')
        const busyItems = buildAiEditMenuItems(
            { ...READY_CONTEXT, busy: true },
            { onSelectAction: vi.fn(), translate }
        )
        expect(busyItems[0].label).toBe('busy')
    })

    it('3 种阻塞态同时出现：3 条提示（raw / noModel / busy）', () => {
        const items = buildAiEditMenuItems(
            { rawReadonly: true, modelConfigured: false, busy: true },
            { onSelectAction: vi.fn(), translate }
        )
        expect(items.slice(0, 3).map((item) => item.label)).toEqual([
            'rawReadonly',
            'noModel',
            'busy'
        ])
        expect(items[3].divided).toBe('self')
        expect(items).toHaveLength(9)
    })

    it('canRunAiEditMenuAction 与置灰口径一致', () => {
        expect(canRunAiEditMenuAction(READY_CONTEXT)).toBe(true)
        expect(canRunAiEditMenuAction({ ...READY_CONTEXT, rawReadonly: true })).toBe(false)
        expect(canRunAiEditMenuAction({ ...READY_CONTEXT, modelConfigured: false })).toBe(false)
        expect(canRunAiEditMenuAction({ ...READY_CONTEXT, busy: true })).toBe(false)
    })
})

describe('命令面板：AI 编辑命令注册', () => {
    /** 最小命令处理器替身 */
    const handlers: PaletteCommandHandlers = {
        runMenuAction: () => {},
        openWorkspaceSearch: () => {},
        switchMode: () => {},
        openOrCreateCaptureEntry: () => {},
        captureClipToNote: () => {},
        captureClipToEditor: () => {},
        ocrClipboardToEditor: () => {},
        ocrClipboardToClipboard: () => {}
    }

    it('注册 30 条 ai-edit:<id> 命令，labelKey 复用动作名真源、分类为 AI 编辑', () => {
        const commands = buildAiEditPaletteCommands()
        expect(commands).toHaveLength(30)
        const ids = commands.map((command) => command.id)
        expect(new Set(ids).size).toBe(30)
        expect(ids).toEqual(
            AI_EDIT_ACTIONS.map((action) => `${AI_EDIT_PALETTE_COMMAND_ID_PREFIX}${action.id}`)
        )
        commands.forEach((command, index) => {
            const action = AI_EDIT_ACTIONS[index]
            expect(command.labelKey).toBe(action.nameKey)
            expect(command.categoryKey).toBe('editorUi.commandPalette.category.aiEdit')
            expect(command.keywords.length).toBeGreaterThan(0)
            expect(command.keywords).toContain(action.id)
            expect(typeof command.run).toBe('function')
        })
    })

    it('真实命令注册表包含全部 AI 编辑命令，且命令 id 唯一', () => {
        const commands = buildPaletteCommands(handlers)
        const ids = commands.map((command) => command.id)
        expect(new Set(ids).size).toBe(ids.length)
        const aiCommands = commands.filter((command) => command.id.startsWith('ai-edit:'))
        expect(aiCommands).toHaveLength(30)
        expect(aiCommands.map((command) => command.id)).toContain('ai-edit:rewrite')
        expect(aiCommands.map((command) => command.id)).toContain('ai-edit:style-check')
    })

    it('命令面板搜索：按动作 id / 关键词 / 翻译名均可命中', () => {
        const commands = buildPaletteCommands(handlers)
        const idOf = (query: string) =>
            filterPaletteCommands(commands, query, translate).map((command) => command.id)
        expect(idOf('rewrite')).toContain('ai-edit:rewrite')
        expect(idOf('style-check')).toContain('ai-edit:style-check')
        expect(idOf('ai')).toContain('ai-edit:rewrite')
        // 「ai 编辑」关键词覆盖全部 30 条命令
        expect(
            filterPaletteCommands(commands, 'ai 编辑', translate).filter((command) =>
                command.id.startsWith('ai-edit:')
            )
        ).toHaveLength(30)
    })

    it('命令执行经懒加载桥触发（不直接静态依赖执行链路）', () => {
        const commands = buildAiEditPaletteCommands()
        expect(commands.every((command) => typeof command.run === 'function')).toBe(true)
        // 运行不抛异常（桥内部动态 import；测试环境无 dialog host 时仅记录日志）
        expect(() => commands[0].run?.()).not.toThrow()
    })
})

describe('runAiEditActionFromCommandPalette：懒加载桥', () => {
    it('转发动作 id 给执行入口', async () => {
        const runner = vi.fn(async () => ({ ok: true }))
        const loader = vi.fn(async () => runner)
        await runAiEditActionFromCommandPalette('rewrite' as AiEditActionId, loader)
        expect(loader).toHaveBeenCalledTimes(1)
        expect(runner).toHaveBeenCalledWith('rewrite')
    })

    it('执行入口返回失败：记录警告但不抛异常', async () => {
        const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {})
        const loader = async () => vi.fn(async () => ({ ok: false, code: 'NOT_CONFIGURED' }))
        await expect(runAiEditActionFromCommandPalette('summary', loader)).resolves.toBeUndefined()
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('summary'))
        warnSpy.mockRestore()
    })

    it('加载/执行抛异常：捕获并记错误日志（命令面板不出现未处理拒绝）', async () => {
        const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
        const loader = async () => {
            throw new Error('chunk load failed')
        }
        await expect(runAiEditActionFromCommandPalette('table', loader)).resolves.toBeUndefined()
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })
})

// @vitest-environment jsdom
/**
 * 1.5.8 Wave 4a：AI 编辑对外入口与对话框宿主集成单测（`ai-edit/index.ts`）
 *
 * 覆盖：
 * 1. 对话框宿主：首次执行时动态挂载（body 独立容器）、可重复使用、卸载幂等；
 * 2. 右键分组菜单：读取模型配置后弹出 5 分类菜单（锚点透传）；模型配置读取失败时
 *    展示「无模型」提示；
 * 3. 动作执行（真实默认依赖 + 桩 IPC / 桩编辑器）：AI.CHAT 生成 → diff 对话框 →
 *    用户「应用」→ Monaco 编辑事务执行 → 成功关闭；模型未配置时错误对话框。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { IPC } from '../../../../src/shared/ipc-channels'
import {
    aiEditDialogState,
    resetAiEditDialogState,
    submitAiEditDialogDecision
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-dialog-state'
import {
    aiEditState,
    resetAiEditActionsForTesting,
    AI_EDIT_STATUS_KEYS
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/useAiEditActions'
import {
    refreshWorkspaceMode,
    resetWorkspaceModeForTesting
} from '../../../../src/renderer/src/composables/useWorkspaceMode'
import {
    closeAiEditDialog,
    disposeAiEditHost,
    isAiEditHostMounted,
    openAiEditContextMenu,
    runAiEditAction
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit'
import { llmWikiEditorContext } from '../../../../src/renderer/src/components/llm-wiki/wiki/llm-wiki-context'
import {
    setActiveEditor,
    clearActiveEditor
} from '../../../../src/renderer/src/common/active-editor'

/** 右键菜单库替身（只关心调用参数） */
const contextMenuMock = vi.hoisted(() => ({ showContextMenu: vi.fn() }))
vi.mock('@imengyu/vue3-context-menu', () => ({
    default: { showContextMenu: contextMenuMock.showContextMenu }
}))

/** 已配置模型快照（AI.GET_CONFIG 返回） */
const READY_CONFIG = {
    enabled: true,
    models: [{ id: 'model-1', name: 'Model 1' }],
    defaultModelId: 'model-1'
}

/** 安装桩 IPC：GET_CONFIG 与 CHAT 按用例注入 */
function installIpc(
    options: {
        config?: unknown
        configThrows?: boolean
        chat?: unknown
    } = {}
) {
    const invoke = vi.fn(async (channel: string) => {
        if (channel === IPC.AI.GET_CONFIG) {
            if (options.configThrows) {
                throw new Error('config ipc failed')
            }
            return options.config ?? READY_CONFIG
        }
        if (channel === IPC.AI.CHAT) {
            return options.chat ?? { ok: true, content: '改写结果' }
        }
        return null
    })
    vi.stubGlobal('electron', { ipcRenderer: { invoke, on: vi.fn(), removeListener: vi.fn() } })
    return invoke
}

/** 安装活动编辑器替身（内容「原文内容」，选区覆盖「原文」） */
function installFakeEditor(content = '原文内容') {
    const lines = content.split('\n')
    const model = {
        getValue: () => content,
        getLineCount: () => lines.length,
        getLineMaxColumn: (lineNumber: number) => (lines[lineNumber - 1] ?? '').length + 1,
        getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }),
        getValueInRange: (range: {
            startLineNumber: number
            startColumn: number
            endLineNumber: number
            endColumn: number
        }) => content.slice(range.startColumn - 1, range.endColumn - 1)
    }
    const executeEdits = vi.fn()
    const editor = {
        getModel: () => model,
        getPosition: () => ({ lineNumber: 1, column: 1 }),
        pushUndoStop: vi.fn(),
        executeEdits,
        getSelection: () => ({
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: 1,
            endColumn: 3
        }),
        getDomNode: () => document.getElementById('monaco-editor-container'),
        getScrolledVisiblePosition: () => ({ top: 10, left: 10, height: 18 })
    }
    setActiveEditor(editor as never)
    return { editor, executeEdits }
}

/** 轮询等待对话框阶段（异步链路：模型 → diff 决策） */
async function waitForDialogPhase(phase: string, timeoutMs = 3_000): Promise<void> {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
        await flushPromises()
        if (aiEditDialogState.phase === phase) {
            return
        }
        await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error(`waitForDialogPhase timeout: ${phase} (current=${aiEditDialogState.phase})`)
}

beforeEach(() => {
    resetAiEditActionsForTesting()
    resetAiEditDialogState()
    llmWikiEditorContext.documentPath = ''
    llmWikiEditorContext.documentName = ''
    contextMenuMock.showContextMenu.mockClear()
    document.body.innerHTML = ''
    const monacoContainer = document.createElement('div')
    monacoContainer.id = 'monaco-editor-container'
    document.body.appendChild(monacoContainer)
})

afterEach(() => {
    disposeAiEditHost()
    clearActiveEditor()
    resetAiEditActionsForTesting()
    resetAiEditDialogState()
    resetWorkspaceModeForTesting()
    llmWikiEditorContext.documentPath = ''
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

describe('对话框宿主生命周期', () => {
    it('首次执行前未挂载；执行后挂载宿主容器；卸载幂等', async () => {
        installIpc()
        installFakeEditor()
        llmWikiEditorContext.documentPath = '/ws/wiki/a.md'
        expect(isAiEditHostMounted()).toBe(false)
        const runPromise = runAiEditAction('rewrite', {
            selection: '原文',
            documentContent: '原文内容',
            documentPath: '/ws/wiki/a.md'
        })
        await waitForDialogPhase('diff')
        expect(isAiEditHostMounted()).toBe(true)
        expect(document.getElementById('baize-ai-edit-host')).not.toBeNull()
        submitAiEditDialogDecision('cancel')
        await runPromise
        disposeAiEditHost()
        expect(isAiEditHostMounted()).toBe(false)
        expect(document.getElementById('baize-ai-edit-host')).toBeNull()
        // 幂等：重复卸载不抛异常
        expect(() => disposeAiEditHost()).not.toThrow()
    })

    it('closeAiEditDialog 可关闭对话框（不修改文档）', async () => {
        installIpc()
        installFakeEditor()
        const runPromise = runAiEditAction('rewrite', {
            selection: '原文',
            documentContent: '原文内容',
            documentPath: '/ws/wiki/a.md'
        })
        await waitForDialogPhase('diff')
        closeAiEditDialog()
        expect(aiEditDialogState.visible).toBe(false)
        submitAiEditDialogDecision('cancel')
        await expect(runPromise).resolves.toMatchObject({ code: 'CANCELED' })
    })
})

describe('openAiEditContextMenu', () => {
    it('读取模型配置后按锚点弹出 5 分类菜单', async () => {
        installIpc()
        await openAiEditContextMenu({ x: 120, y: 240 })
        expect(contextMenuMock.showContextMenu).toHaveBeenCalledTimes(1)
        const options = contextMenuMock.showContextMenu.mock.calls[0][0] as {
            x: number
            y: number
            items: unknown[]
        }
        expect(options.x).toBe(120)
        expect(options.y).toBe(240)
        expect(options.items).toHaveLength(5)
    })

    it('模型配置读取失败 → 菜单展示「无模型」提示（分类仍保留但动作置灰）', async () => {
        installIpc({ configThrows: true })
        await openAiEditContextMenu({ x: 0, y: 0 })
        const options = contextMenuMock.showContextMenu.mock.calls[0][0] as {
            items: Array<{ label?: unknown; disabled?: unknown; children?: unknown[] }>
        }
        // 提示项 + 分隔线 + 5 分类
        expect(options.items).toHaveLength(7)
        expect(options.items[0].disabled).toBe(true)
        expect(options.items[2].children ?? []).toHaveLength(7)
    })
})

describe('runAiEditAction：真实默认依赖（桩 IPC + 桩编辑器）', () => {
    it('生成 → diff → 应用：编辑器事务执行并关闭对话框', async () => {
        const invoke = installIpc({ chat: { ok: true, content: '改写结果' } })
        const { executeEdits } = installFakeEditor()
        llmWikiEditorContext.documentPath = '/ws/wiki/a.md'
        const runPromise = runAiEditAction('rewrite', {
            selection: '原文',
            documentContent: '原文内容',
            documentPath: '/ws/wiki/a.md'
        })
        await waitForDialogPhase('diff')
        // 对话框已显示 diff 与应用方式
        expect(aiEditDialogState.applyMode).toBe('replace-selection')
        expect(aiEditDialogState.actionId).toBe('rewrite')
        submitAiEditDialogDecision('apply')
        const result = await runPromise
        expect(result).toEqual({ ok: true, code: 'OK', actionId: 'rewrite' })
        // AI.CHAT 已按 AI 编辑请求下发
        expect(invoke).toHaveBeenCalledWith(IPC.AI.CHAT, expect.any(Object))
        // 编辑器事务已执行（替换选区）
        expect(executeEdits).toHaveBeenCalledTimes(1)
        const [, edits] = executeEdits.mock.calls[0] as [string, Array<{ text: string }>]
        expect(edits[0].text).toBe('改写结果')
        // 成功关闭对话框
        expect(aiEditDialogState.visible).toBe(false)
    })

    it('无模型配置：错误对话框展示「前往 AI 设置」且不调用 AI.CHAT', async () => {
        const invoke = installIpc({ config: { enabled: false, models: [], defaultModelId: null } })
        installFakeEditor()
        const result = await runAiEditAction('rewrite', {
            selection: '原文',
            documentContent: '原文内容',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('NOT_CONFIGURED')
        expect(aiEditDialogState.visible).toBe(true)
        expect(aiEditDialogState.phase).toBe('error')
        expect(aiEditDialogState.showSettings).toBe(true)
        expect(invoke).not.toHaveBeenCalledWith(IPC.AI.CHAT, expect.any(Object))
        closeAiEditDialog()
    })

    it('traditional 模式下 raw 路径不拦截（与主进程工作区模式口径一致）', async () => {
        const invoke = installIpc()
        installFakeEditor()
        llmWikiEditorContext.documentPath = '/ws/raw/a.md'
        const runPromise = runAiEditAction('rewrite', {
            selection: '原文',
            documentContent: '原文内容',
            documentPath: '/ws/raw/a.md'
        })
        await waitForDialogPhase('diff')
        expect(invoke).toHaveBeenCalledWith(IPC.AI.CHAT, expect.any(Object))
        submitAiEditDialogDecision('cancel')
        const result = await runPromise
        expect(result.code).toBe('CANCELED')
        expect(aiEditState.running).toBe(false)
    })

    it('llm-wiki 模式下 raw 文档被拦截：错误对话框提示且不调用 AI.CHAT', async () => {
        const invoke = installIpc()
        installFakeEditor()
        // 注入运行时工作区模式（llm-wiki）后刷新渲染层模式单例
        vi.stubGlobal('api', {
            config: { read: vi.fn(async () => ({ workspaceMode: 'llm-wiki' })), write: vi.fn() }
        })
        await refreshWorkspaceMode()
        llmWikiEditorContext.documentPath = '/ws/raw/a.md'
        const result = await runAiEditAction('rewrite', {
            selection: '原文',
            documentContent: '原文内容',
            documentPath: '/ws/raw/a.md'
        })
        expect(result.code).toBe('RAW_READONLY')
        expect(aiEditDialogState.phase).toBe('error')
        expect(aiEditDialogState.errorKey).toBe(AI_EDIT_STATUS_KEYS.rawReadonly)
        expect(invoke).not.toHaveBeenCalledWith(IPC.AI.CHAT, expect.any(Object))
        closeAiEditDialog()
    })
})

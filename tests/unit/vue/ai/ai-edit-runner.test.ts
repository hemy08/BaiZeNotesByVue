// @vitest-environment node
/**
 * 1.5.8 Wave 4a：AI 编辑执行链路单测（`useAiEditActions.ts`，依赖全量注入）
 *
 * 覆盖：
 * 1. 成功链路：选区替换 / 文档插入 → 生成 → 校验 → diff → 应用 → 成功提示；
 * 2. 校验失败：返回重试提示（canRetry 与尝试次数）→ 重试成功 / 取消（不修改文档）；
 * 3. 取消 / 超时 / 请求失败（可重试）三条异常路径；
 * 4. 阻塞路径：无模型（前往 AI 设置）、raw 只读、空选区、空文档、未知动作、并发 BUSY；
 * 5. 输入范围：选区/全文、文档动作存在选区时按选区、超长截断；
 * 6. 应用失败（原文不存在/歧义）→ 可读错误且不提示成功；
 * 7. `AI.CHAT` 请求构造与默认 `complete` 实现（成功/失败/超时/取消）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../../../../src/shared/ipc-channels'
import {
    AI_EDIT_INPUT_MAX_CHARS,
    getAiEditActionById
} from '../../../../src/shared/constants/ai/ai-edit-actions'
import { AI_EDIT_VALIDATION_MESSAGE_KEYS } from '../../../../src/shared/utils/ai-edit-validator'
import {
    AI_EDIT_STATUS_KEYS,
    AiEditCanceledError,
    AiEditRequestError,
    AiEditTimeoutError,
    aiEditState,
    buildAiEditChatRequest,
    createDefaultAiEditDeps,
    requestAiEditCompletion,
    resetAiEditActionsForTesting,
    useAiEditActions,
    type AiEditDeps,
    type AiEditDecisionRequest
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/useAiEditActions'
import {
    aiEditDialogState,
    hasPendingAiEditDecision,
    resetAiEditDialogState,
    submitAiEditDialogDecision
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-dialog-state'
/* ==================== 测试替身 ==================== */

const VALID_TABLE = '| 名称 | 说明 |\n| --- | --- |\n| A | 第一项 |'

/** 最小成功模型目录 */
const READY_CATALOG = {
    status: 'ready' as const,
    catalog: {
        enabled: true,
        models: [{ id: 'model-1', name: 'Model 1' }],
        defaultModelId: 'model-1'
    }
}

/** 编辑器替身（应用计划只读取选区，真正的编辑事务由 applyEdit 替身断言） */
function createFakeEditor() {
    return {
        getModel: () => ({
            getValue: () => '原文',
            getPositionAt: () => ({ lineNumber: 1, column: 1 }),
            getLineCount: () => 1,
            getLineMaxColumn: () => 2
        }),
        getPosition: () => ({ lineNumber: 1, column: 1 }),
        pushUndoStop: vi.fn(),
        executeEdits: vi.fn(),
        getSelection: () => ({
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: 1,
            endColumn: 3
        })
    }
}

interface Harness {
    deps: AiEditDeps
    complete: ReturnType<typeof vi.fn>
    requestDecision: ReturnType<typeof vi.fn>
    applyEdit: ReturnType<typeof vi.fn>
    updateDialog: ReturnType<typeof vi.fn>
    openDialog: ReturnType<typeof vi.fn>
    closeDialog: ReturnType<typeof vi.fn>
    showSuccessToast: ReturnType<typeof vi.fn>
}

/** 构造全量注入的依赖替身 */
function createHarness(overrides: Partial<AiEditDeps> = {}): Harness {
    const complete = vi.fn(async () => '生成结果')
    const requestDecision = vi.fn(async () => 'apply' as const)
    const applyEdit = vi.fn(() => ({
        ok: true as const,
        applied: 'replace-selection' as const,
        chars: 4
    }))
    const updateDialog = vi.fn()
    const openDialog = vi.fn()
    const closeDialog = vi.fn()
    const showSuccessToast = vi.fn()
    const deps: AiEditDeps = {
        resolveDocument: vi.fn(async () => ({ content: '默认全文', path: '/ws/wiki/doc.md' })),
        readSelection: vi.fn(() => ''),
        getEditor: vi.fn(() => createFakeEditor()),
        readModelCatalog: vi.fn(async () => READY_CATALOG),
        isRawReadonly: vi.fn(() => false),
        complete,
        requestDecision,
        applyEdit,
        updateDialog,
        openDialog,
        closeDialog,
        showSuccessToast,
        ...overrides
    } as AiEditDeps
    return {
        deps,
        complete: complete as ReturnType<typeof vi.fn>,
        requestDecision: requestDecision as ReturnType<typeof vi.fn>,
        applyEdit: applyEdit as ReturnType<typeof vi.fn>,
        updateDialog,
        openDialog,
        closeDialog,
        showSuccessToast
    }
}

/** 取最近一次 diff 决策请求 */
function lastDiffRequest(harness: Harness): AiEditDecisionRequest | undefined {
    const calls = harness.requestDecision.mock.calls.map((call) => call[0] as AiEditDecisionRequest)
    return calls.filter((request) => request.phase === 'diff').pop()
}

beforeEach(() => {
    resetAiEditActionsForTesting()
    resetAiEditDialogState()
})

afterEach(() => {
    resetAiEditActionsForTesting()
    vi.useRealTimers()
})

/* ==================== 成功链路 ==================== */

describe('成功链路', () => {
    it('选区动作：生成 → 校验 → diff → 应用（替换选区）→ 成功提示', async () => {
        const harness = createHarness()
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文内容',
            documentContent: '原文内容',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result).toEqual({ ok: true, code: 'OK', actionId: 'rewrite' })
        // 模型请求：动作 id + 输入 + 默认模型
        expect(harness.complete).toHaveBeenCalledTimes(1)
        const completion = harness.complete.mock.calls[0][0] as {
            action: { id: string }
            input: string
            modelId: string | null
        }
        expect(completion.action.id).toBe('rewrite')
        expect(completion.input).toBe('原文内容')
        expect(completion.modelId).toBe('model-1')
        // diff 决策：替换选区 + 行级 diff + 无重试机会（maxAttempts 内第一次成功）
        const diffRequest = lastDiffRequest(harness)
        expect(diffRequest?.patch.applyMode).toBe('replace-selection')
        expect(diffRequest?.patch.diff?.length).toBeGreaterThan(0)
        expect(diffRequest?.canRetry).toBe(true)
        // 应用计划：替换选区，且携带生成时捕获的选区范围
        expect(harness.applyEdit).toHaveBeenCalledTimes(1)
        const [plan, editor] = harness.applyEdit.mock.calls[0] as [
            { kind: string; oldText: string; newText: string; selectionRange?: unknown },
            unknown
        ]
        expect(plan.kind).toBe('replace-selection')
        expect(plan.oldText).toBe('原文内容')
        expect(plan.newText).toBe('生成结果')
        expect(plan.selectionRange).toMatchObject({ startLineNumber: 1, startColumn: 1 })
        expect(editor).not.toBeNull()
        // 对话框阶段推进：generating → 关闭；diff 阶段经 requestDecision 的补丁驱动
        const phases = harness.updateDialog.mock.calls
            .map((call) => (call[0] as { phase?: string }).phase)
            .filter(Boolean)
        expect(phases).toContain('generating')
        expect(harness.requestDecision).toHaveBeenCalledWith(
            expect.objectContaining({ phase: 'diff' })
        )
        expect(harness.closeDialog).toHaveBeenCalled()
        expect(harness.showSuccessToast).toHaveBeenCalledTimes(1)
        // 运行状态复位
        expect(aiEditState.running).toBe(false)
    })

    it('文档动作：generating 阶段带输入范围，diff 为插入且应用计划为 insert-start', async () => {
        const harness = createHarness()
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('summary', {
            documentContent: '# 标题\n\n正文内容',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.ok).toBe(true)
        const generatingPatch = harness.updateDialog.mock.calls
            .map((call) => call[0] as { phase?: string; resolvedScope?: string })
            .find((patch) => patch.phase === 'generating')
        expect(generatingPatch?.resolvedScope).toBe('document')
        const diffRequest = lastDiffRequest(harness)
        expect(diffRequest?.patch.applyMode).toBe('insert-start')
        const [plan] = harness.applyEdit.mock.calls[0] as [{ kind: string; position: string }]
        expect(plan).toMatchObject({ kind: 'insert', position: 'start' })
        // 输入为整篇文档
        const completion = harness.complete.mock.calls[0][0] as { input: string }
        expect(completion.input).toBe('# 标题\n\n正文内容')
    })

    it('文档动作存在选区时按选区局部处理（输入=选区，输出仍插入文档）', async () => {
        const harness = createHarness()
        const controller = useAiEditActions(harness.deps)
        await controller.runAction('critique', {
            selection: '待审阅段落',
            documentContent: '全文内容',
            documentPath: '/ws/wiki/a.md'
        })
        const completion = harness.complete.mock.calls[0][0] as { input: string }
        expect(completion.input).toBe('待审阅段落')
        const diffRequest = lastDiffRequest(harness)
        expect(diffRequest?.patch.applyMode).toBe('insert-end')
    })
})

/* ==================== 校验失败与重试 ==================== */

describe('校验失败路径', () => {
    it('表格输出非法 → 提示重试（canRetry + 校验 messageKey）→ 重试成功并应用', async () => {
        const harness = createHarness()
        harness.complete.mockResolvedValueOnce('这不是表格').mockResolvedValueOnce(VALID_TABLE)
        harness.requestDecision.mockResolvedValueOnce('retry').mockResolvedValueOnce('apply')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('table', {
            selection: '字段描述',
            documentContent: '字段描述',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.ok).toBe(true)
        expect(harness.complete).toHaveBeenCalledTimes(2)
        const invalidRequest = harness.requestDecision.mock.calls[0][0] as AiEditDecisionRequest
        expect(invalidRequest.phase).toBe('invalid')
        expect(invalidRequest.canRetry).toBe(true)
        expect(invalidRequest.patch.errorKey).toBe(AI_EDIT_VALIDATION_MESSAGE_KEYS.TABLE_INVALID)
        expect(invalidRequest.patch.rawOutput).toBe('这不是表格')
        // 第二次生成后应用的是校验归一化后的表格文本
        const [plan] = harness.applyEdit.mock.calls[0] as [{ newText: string }]
        expect(plan.newText).toBe(VALID_TABLE)
    })

    it('校验失败且不重试 → 取消且不修改文档（VALIDATION_FAILED）', async () => {
        const harness = createHarness()
        harness.complete.mockResolvedValue('不是合法输出')
        harness.requestDecision.mockResolvedValue('cancel')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('table', {
            selection: '字段',
            documentContent: '字段',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('VALIDATION_FAILED')
        expect(harness.applyEdit).not.toHaveBeenCalled()
        expect(harness.closeDialog).toHaveBeenCalled()
    })

    it('尝试次数用尽时校验失败直接取消（不修改文档）', async () => {
        const harness = createHarness({ maxAttempts: 1 })
        harness.complete.mockResolvedValue('非法输出')
        harness.requestDecision.mockResolvedValue('cancel')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('table', {
            selection: '字段',
            documentContent: '字段',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('VALIDATION_FAILED')
        const invalidRequest = harness.requestDecision.mock.calls[0][0] as AiEditDecisionRequest
        expect(invalidRequest.canRetry).toBe(false)
        expect(harness.applyEdit).not.toHaveBeenCalled()
    })
})

/* ==================== 取消 / 超时 / 请求失败 ==================== */

describe('取消与异常路径', () => {
    it('diff 阶段用户取消 → CANCELED，不修改文档', async () => {
        const harness = createHarness()
        harness.requestDecision.mockResolvedValue('cancel')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result).toMatchObject({ ok: false, code: 'CANCELED' })
        expect(harness.applyEdit).not.toHaveBeenCalled()
        expect(harness.showSuccessToast).not.toHaveBeenCalled()
    })

    it('生成中用户取消（对话框取消按钮）→ 中断请求并返回 CANCELED', async () => {
        const harness = createHarness()
        harness.complete.mockImplementation(
            (request: { signal: AbortSignal }) =>
                new Promise<string>((_resolve, reject) => {
                    // 执行链路已注册「取消回调 → AbortController.abort」，
                    // 这里等待 cancel() 触发 signal 中止后以取消错误结束请求
                    request.signal.addEventListener('abort', () =>
                        reject(new AiEditCanceledError())
                    )
                })
        )
        const controller = useAiEditActions(harness.deps)
        const runPromise = controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        // 等待执行链路注册取消回调后触发取消
        await new Promise((resolve) => setTimeout(resolve, 0))
        controller.cancel()
        const result = await runPromise
        expect(result.code).toBe('CANCELED')
        expect(harness.applyEdit).not.toHaveBeenCalled()
    })

    it('超时 → 错误提示可重试；用户取消 → TIMEOUT', async () => {
        const harness = createHarness()
        harness.complete.mockRejectedValue(new AiEditTimeoutError())
        harness.requestDecision.mockResolvedValue('cancel')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('TIMEOUT')
        const errorRequest = harness.requestDecision.mock.calls[0][0] as AiEditDecisionRequest
        expect(errorRequest.phase).toBe('error')
        expect(errorRequest.patch.errorKey).toBe(AI_EDIT_STATUS_KEYS.timeout)
        expect(errorRequest.canRetry).toBe(true)
    })

    it('请求失败 → 重试后成功', async () => {
        const harness = createHarness()
        harness.complete
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValueOnce('生成结果')
        harness.requestDecision.mockResolvedValueOnce('retry').mockResolvedValueOnce('apply')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.ok).toBe(true)
        expect(harness.complete).toHaveBeenCalledTimes(2)
        const errorRequest = harness.requestDecision.mock.calls[0][0] as AiEditDecisionRequest
        expect(errorRequest.patch.errorKey).toBe(AI_EDIT_STATUS_KEYS.requestFailed)
        expect(errorRequest.patch.errorDetail).toContain('network down')
    })

    it('请求失败且不重试 → REQUEST_FAILED', async () => {
        const harness = createHarness()
        harness.complete.mockRejectedValue(new Error('boom'))
        harness.requestDecision.mockResolvedValue('cancel')
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('REQUEST_FAILED')
    })
})

/* ==================== 阻塞路径 ==================== */

describe('阻塞路径（不进入模型调用）', () => {
    it('无模型配置 → NOT_CONFIGURED + 前往 AI 设置按钮，不调用模型', async () => {
        const harness = createHarness({
            readModelCatalog: vi.fn(async () => ({
                status: 'ready' as const,
                catalog: { enabled: false, models: [], defaultModelId: null }
            }))
        })
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' })
        expect(harness.complete).not.toHaveBeenCalled()
        const errorPatch = harness.updateDialog.mock.calls
            .map((call) => call[0] as { phase?: string; showSettings?: boolean; errorKey?: string })
            .find((patch) => patch.phase === 'error')
        expect(errorPatch?.showSettings).toBe(true)
        expect(errorPatch?.errorKey).toBe(AI_EDIT_STATUS_KEYS.noModel)
    })

    it('配置读取失败按无模型处理', async () => {
        const harness = createHarness({
            readModelCatalog: vi.fn(async () => ({ status: 'error' as const }))
        })
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('NOT_CONFIGURED')
    })

    it('raw/ 文档 → RAW_READONLY，不调用模型', async () => {
        const harness = createHarness({ isRawReadonly: vi.fn(() => true) })
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/raw/a.md'
        })
        expect(result.code).toBe('RAW_READONLY')
        expect(harness.complete).not.toHaveBeenCalled()
        const errorPatch = harness.updateDialog.mock.calls
            .map((call) => call[0] as { phase?: string; errorKey?: string })
            .find((patch) => patch.phase === 'error')
        expect(errorPatch?.errorKey).toBe(AI_EDIT_STATUS_KEYS.rawReadonly)
    })

    it('选区动作无选区 → NO_SELECTION', async () => {
        const harness = createHarness()
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '   ',
            documentContent: '整篇文档',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('NO_SELECTION')
        expect(harness.complete).not.toHaveBeenCalled()
    })

    it('文档动作为空文档 → INPUT_EMPTY', async () => {
        const harness = createHarness()
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('summary', {
            selection: '',
            documentContent: '',
            documentPath: ''
        })
        expect(result.code).toBe('INPUT_EMPTY')
        expect(harness.complete).not.toHaveBeenCalled()
    })

    it('未知动作 → UNKNOWN_ACTION', async () => {
        const harness = createHarness()
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('not-an-action')
        expect(result).toMatchObject({ ok: false, code: 'UNKNOWN_ACTION' })
        expect(harness.complete).not.toHaveBeenCalled()
    })

    it('已有动作进行中 → BUSY（防重复触发）', async () => {
        const harness = createHarness()
        aiEditState.running = true
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result.code).toBe('BUSY')
        aiEditState.running = false
    })
})

/* ==================== 输入范围与截断 ==================== */

describe('输入范围与截断', () => {
    it('超长输入截断并提示（generating 阶段 inputTruncated=true）', async () => {
        const harness = createHarness()
        const longText = 'x'.repeat(AI_EDIT_INPUT_MAX_CHARS + 100)
        const controller = useAiEditActions(harness.deps)
        await controller.runAction('summary', {
            documentContent: longText,
            documentPath: '/ws/wiki/a.md'
        })
        const completion = harness.complete.mock.calls[0][0] as { input: string }
        expect(completion.input).toHaveLength(AI_EDIT_INPUT_MAX_CHARS)
        const generatingPatch = harness.updateDialog.mock.calls
            .map(
                (call) =>
                    call[0] as { phase?: string; inputTruncated?: boolean; inputChars?: number }
            )
            .find((patch) => patch.phase === 'generating')
        expect(generatingPatch?.inputTruncated).toBe(true)
        expect(generatingPatch?.inputChars).toBe(AI_EDIT_INPUT_MAX_CHARS + 100)
    })

    it('未提供快照时从依赖读取选区/文档（缺省路径）', async () => {
        const harness = createHarness({
            resolveDocument: vi.fn(async () => ({
                content: '来自编辑器的全文',
                path: '/ws/wiki/doc.md'
            })),
            readSelection: vi.fn(() => '来自编辑器的选区')
        })
        const controller = useAiEditActions(harness.deps)
        await controller.runAction('rewrite')
        const completion = harness.complete.mock.calls[0][0] as { input: string }
        expect(completion.input).toBe('来自编辑器的选区')
    })
})

/* ==================== 应用失败 ==================== */

describe('应用失败', () => {
    it('原文不存在 → APPLY_FAILED + 可读错误，不提示成功', async () => {
        const harness = createHarness({
            applyEdit: vi.fn(() => ({
                ok: false as const,
                code: 'OLD_TEXT_NOT_FOUND' as const,
                messageKey: AI_EDIT_STATUS_KEYS.oldTextNotFound
            }))
        })
        const controller = useAiEditActions(harness.deps)
        const result = await controller.runAction('rewrite', {
            selection: '原文',
            documentContent: '原文',
            documentPath: '/ws/wiki/a.md'
        })
        expect(result).toMatchObject({
            ok: false,
            code: 'APPLY_FAILED',
            messageKey: AI_EDIT_STATUS_KEYS.oldTextNotFound
        })
        expect(harness.showSuccessToast).not.toHaveBeenCalled()
        const errorPatch = harness.updateDialog.mock.calls
            .map((call) => call[0] as { phase?: string; errorKey?: string })
            .find((patch) => patch.phase === 'error')
        expect(errorPatch?.errorKey).toBe(AI_EDIT_STATUS_KEYS.oldTextNotFound)
    })
})

/* ==================== AI.CHAT 请求构造与默认 complete ==================== */

describe('buildAiEditChatRequest', () => {
    const action = getAiEditActionById('rewrite') as NonNullable<
        ReturnType<typeof getAiEditActionById>
    >

    it('包含中文 system 提示与 user 提示（占位符已替换、输出约束已追加）', () => {
        const request = buildAiEditChatRequest(action, '待处理原文', 'model-1')
        expect(request.messages).toHaveLength(2)
        expect(request.messages[0].role).toBe('system')
        expect(request.messages[0].content).toContain('Markdown')
        expect(request.messages[1].role).toBe('user')
        expect(request.messages[1].content).toContain('待处理原文')
        expect(request.messages[1].content).not.toContain('{input}')
        expect(request.modelId).toBe('model-1')
    })

    it('modelId 为空时不携带该字段（主进程使用 defaultModelId）', () => {
        const request = buildAiEditChatRequest(action, 'x', null)
        expect(request.modelId).toBeUndefined()
    })
})

describe('requestAiEditCompletion（默认 AI.CHAT 实现）', () => {
    const action = getAiEditActionById('rewrite') as NonNullable<
        ReturnType<typeof getAiEditActionById>
    >

    /** 构造请求（可控 signal / timeout） */
    function createRequest(
        overrides: {
            signal?: AbortSignal
            timeoutMs?: number
        } = {}
    ) {
        return {
            action,
            input: '原文',
            modelId: null,
            signal: overrides.signal ?? new AbortController().signal,
            timeoutMs: overrides.timeoutMs ?? 1_000
        }
    }

    it('成功返回模型输出（AI.CHAT 通道）', async () => {
        const invoke = vi.fn(async () => ({ ok: true, content: '润色结果' }))
        await expect(requestAiEditCompletion(createRequest(), invoke)).resolves.toBe('润色结果')
        expect(invoke).toHaveBeenCalledWith(IPC.AI.CHAT, expect.any(Object))
    })

    it('结构化失败 → AiEditRequestError（带主进程错误码）', async () => {
        const invoke = vi.fn(async () => ({
            ok: false,
            code: 'AI_NOT_CONFIGURED',
            message: '未配置模型'
        }))
        await expect(requestAiEditCompletion(createRequest(), invoke)).rejects.toMatchObject({
            name: 'AiEditRequestError',
            code: 'AI_NOT_CONFIGURED',
            message: '未配置模型'
        })
    })

    it('返回值结构非法 → AiEditRequestError', async () => {
        const invoke = vi.fn(async () => ({ ok: true, content: '   ' }))
        await expect(requestAiEditCompletion(createRequest(), invoke)).rejects.toBeInstanceOf(
            AiEditRequestError
        )
    })

    it('invoke 抛异常 → AiEditRequestError', async () => {
        const invoke = vi.fn(async () => {
            throw new Error('ipc broke')
        })
        await expect(requestAiEditCompletion(createRequest(), invoke)).rejects.toBeInstanceOf(
            AiEditRequestError
        )
    })

    it('超时 → AiEditTimeoutError（计时器释放）', async () => {
        vi.useFakeTimers()
        const invoke = vi.fn(() => new Promise<never>(() => undefined))
        const assertion = expect(
            requestAiEditCompletion(createRequest({ timeoutMs: 500 }), invoke)
        ).rejects.toBeInstanceOf(AiEditTimeoutError)
        await vi.advanceTimersByTimeAsync(500)
        await assertion
    })

    it('signal 取消 → AiEditCanceledError', async () => {
        const controller = new AbortController()
        const invoke = vi.fn(() => new Promise<never>(() => undefined))
        const request = createRequest({ signal: controller.signal })
        const promise = requestAiEditCompletion(request, invoke)
        controller.abort()
        await expect(promise).rejects.toBeInstanceOf(AiEditCanceledError)
    })

    it('signal 已取消 → 立即 AiEditCanceledError', async () => {
        const controller = new AbortController()
        controller.abort()
        const invoke = vi.fn(() => new Promise<never>(() => undefined))
        await expect(
            requestAiEditCompletion(createRequest({ signal: controller.signal }), invoke)
        ).rejects.toBeInstanceOf(AiEditCanceledError)
    })

    it('无可用 IPC invoke（非 Electron 环境）→ AiEditRequestError', async () => {
        await expect(requestAiEditCompletion(createRequest())).rejects.toBeInstanceOf(
            AiEditRequestError
        )
    })
})

describe('createDefaultAiEditDeps：对话框决策通道', () => {
    it('requestDecision 打开对话框并等待用户按钮决策', async () => {
        const deps = createDefaultAiEditDeps()
        const promise = deps.requestDecision({
            phase: 'diff',
            canRetry: true,
            patch: { phase: 'diff', actionId: 'rewrite', canRetry: true }
        })
        expect(aiEditDialogState.visible).toBe(true)
        expect(hasPendingAiEditDecision()).toBe(true)
        submitAiEditDialogDecision('apply')
        await expect(promise).resolves.toBe('apply')
    })
})

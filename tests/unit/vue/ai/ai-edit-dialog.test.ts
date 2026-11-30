// @vitest-environment jsdom
/**
 * 1.5.8 Wave 4a：AI 编辑 diff 对话框与决策通道单测
 *
 * 覆盖：
 * 1. 对话框状态模块：阶段补丁 / 打开关闭 / 重置 / 决策 Promise（apply/retry/cancel）/
 *    生成中取消优先于决策 / 悬挂决策被新决策替换为 cancel；
 * 2. 组件渲染：生成中（可取消）、diff 预览（应用/重试/取消）、校验失败（错误提示 +
 *    原始输出 + 重试/取消）、失败（错误 + 详情 + 前往 AI 设置）、输入截断/尝试次数/
 *    应用方式标签；
 * 3. 决策回传：应用 → apply、重试 → retry、取消 → cancel；关闭（×/取消按钮）不放行修改；
 * 4. 无模型错误 → 「前往 AI 设置」打开 AI 助手配置对话框。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { t } from '../../../../src/renderer/src/common/i18n'
import { buildLineDiff } from '../../../../src/renderer/src/components/llm-wiki/ai/ai-tool-diff'
import AiEditDiffDialog from '../../../../src/renderer/src/components/llm-wiki/ai-edit/AiEditDiffDialog.vue'
import {
    aiEditDialogState,
    applyAiEditDialogSession,
    closeAiEditDialogState,
    hasPendingAiEditDecision,
    openAiEditDialogState,
    resetAiEditDialogState,
    setAiEditGenerationCancelHandler,
    submitAiEditDialogCancel,
    submitAiEditDialogDecision,
    waitAiEditDialogDecision
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-dialog-state'
import { openAiAssistantDialogState } from '../../../../src/renderer/src/components/dialogs/complex/ai-assistant-dialog-state'
import { AI_EDIT_VALIDATION_MESSAGE_KEYS } from '../../../../src/shared/utils/ai-edit-validator'
import { AI_EDIT_STATUS_KEYS } from '../../../../src/renderer/src/components/llm-wiki/ai-edit/useAiEditActions'

/** BaseDialog 默认 Teleport 到 body；stub 成内联渲染便于断言与清理 */
const mountOptions = { global: { stubs: { teleport: true } }, attachTo: document.body }

let wrappers: VueWrapper[] = []

/** 打开对话框状态并挂载组件 */
async function mountDialog(patch: Record<string, unknown>): Promise<VueWrapper> {
    applyAiEditDialogSession({ visible: true, actionId: 'rewrite', ...patch })
    const wrapper = mount(AiEditDiffDialog, mountOptions)
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()
    return wrapper
}

beforeEach(() => {
    resetAiEditDialogState()
    closeAiEditDialogState()
    vi.stubGlobal('electron', {
        ipcRenderer: { on: vi.fn(), removeListener: vi.fn(), invoke: vi.fn() }
    })
    vi.stubGlobal('api', {
        config: { read: vi.fn().mockResolvedValue(null), write: vi.fn() }
    })
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
})

afterEach(async () => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) {
            wrapper.unmount()
        }
    }
    wrappers = []
    await nextTick()
    resetAiEditDialogState()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
})

/* ==================== 状态模块 ==================== */

describe('ai-edit-dialog-state：状态与决策通道', () => {
    it('applyAiEditDialogSession 合并补丁（undefined 忽略），open/close 切显隐', () => {
        openAiEditDialogState()
        expect(aiEditDialogState.visible).toBe(true)
        applyAiEditDialogSession({ phase: 'diff', actionId: 'summary', additions: 3 })
        expect(aiEditDialogState.phase).toBe('diff')
        expect(aiEditDialogState.additions).toBe(3)
        applyAiEditDialogSession({ additions: undefined })
        expect(aiEditDialogState.additions).toBe(3)
        closeAiEditDialogState()
        expect(aiEditDialogState.visible).toBe(false)
    })

    it('决策 Promise：apply / retry / cancel 均可回传', async () => {
        const applyPromise = waitAiEditDialogDecision()
        expect(hasPendingAiEditDecision()).toBe(true)
        expect(submitAiEditDialogDecision('apply')).toBe(true)
        await expect(applyPromise).resolves.toBe('apply')
        expect(hasPendingAiEditDecision()).toBe(false)

        const retryPromise = waitAiEditDialogDecision()
        submitAiEditDialogDecision('retry')
        await expect(retryPromise).resolves.toBe('retry')

        const cancelPromise = waitAiEditDialogDecision()
        expect(submitAiEditDialogCancel()).toBe(true)
        await expect(cancelPromise).resolves.toBe('cancel')
    })

    it('无待决策时提交返回 false（调用方自行关闭）', () => {
        expect(submitAiEditDialogDecision('apply')).toBe(false)
        expect(submitAiEditDialogCancel()).toBe(false)
    })

    it('生成中取消优先触发中断回调，不消费决策', async () => {
        const cancelHandler = vi.fn()
        setAiEditGenerationCancelHandler(cancelHandler)
        const decisionPromise = waitAiEditDialogDecision()
        expect(submitAiEditDialogCancel()).toBe(true)
        expect(cancelHandler).toHaveBeenCalledTimes(1)
        // 决策仍悬挂（生成链路会随后自行关闭/取消）
        expect(hasPendingAiEditDecision()).toBe(true)
        submitAiEditDialogDecision('cancel')
        await expect(decisionPromise).resolves.toBe('cancel')
        setAiEditGenerationCancelHandler(null)
    })

    it('新建决策时旧悬挂决策按 cancel 结束（防重试流程残留）', async () => {
        const first = waitAiEditDialogDecision()
        const second = waitAiEditDialogDecision()
        await expect(first).resolves.toBe('cancel')
        submitAiEditDialogDecision('apply')
        await expect(second).resolves.toBe('apply')
    })

    it('reset 清空全部状态与待决策', () => {
        applyAiEditDialogSession({ visible: true, phase: 'diff', actionId: 'table' })
        waitAiEditDialogDecision()
        resetAiEditDialogState()
        expect(aiEditDialogState.visible).toBe(false)
        expect(aiEditDialogState.phase).toBe('idle')
        expect(aiEditDialogState.actionId).toBe('')
        expect(hasPendingAiEditDecision()).toBe(false)
    })
})

/* ==================== 组件渲染与决策 ==================== */

describe('AiEditDiffDialog：生成中', () => {
    it('渲染生成中状态 + 取消按钮；点击取消关闭对话框', async () => {
        const wrapper = await mountDialog({ phase: 'generating', attempt: 1, maxAttempts: 3 })
        expect(wrapper.find('[data-testid="ai-edit-dialog-generating"]').text()).toContain(
            t('editorUi.aiEdit.dialog.generating')
        )
        expect(wrapper.find('[data-testid="ai-edit-dialog-cancel"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-edit-dialog-apply"]').exists()).toBe(false)
        await wrapper.find('[data-testid="ai-edit-dialog-cancel"]').trigger('click')
        expect(aiEditDialogState.visible).toBe(false)
    })

    it('生成中点击取消触发执行链路注册的中断回调（不直接关窗）', async () => {
        const cancelHandler = vi.fn()
        setAiEditGenerationCancelHandler(cancelHandler)
        const wrapper = await mountDialog({ phase: 'generating' })
        await wrapper.find('[data-testid="ai-edit-dialog-cancel"]').trigger('click')
        expect(cancelHandler).toHaveBeenCalledTimes(1)
        // 执行链路负责随后关闭（组件本身不关闭）
        expect(aiEditDialogState.visible).toBe(true)
        setAiEditGenerationCancelHandler(null)
    })
})

describe('AiEditDiffDialog：diff 预览', () => {
    const diff = buildLineDiff('旧内容\n第二行', '新内容\n第二行')

    it('渲染动作名 / 输入范围 / 应用方式 / diff，且应用按钮回传 apply', async () => {
        const decision = waitAiEditDialogDecision()
        const wrapper = await mountDialog({
            phase: 'diff',
            actionId: 'rewrite',
            resolvedScope: 'selection',
            inputChars: 12,
            diff: diff.lines,
            additions: diff.additions,
            deletions: diff.deletions,
            applyMode: 'replace-selection',
            canRetry: true,
            attempt: 1,
            maxAttempts: 3
        })
        // 标题「AI 编辑：改写」
        expect(wrapper.find('.title-text').text()).toBe(
            t('editorUi.aiEdit.dialog.title', { action: t('editorUi.aiEdit.actions.rewrite.name') })
        )
        expect(wrapper.find('[data-testid="ai-edit-dialog-action"]').text()).toContain(
            t('editorUi.aiEdit.actions.rewrite.name')
        )
        expect(wrapper.find('[data-testid="ai-edit-dialog-scope"]').text()).toContain('12')
        expect(wrapper.find('[data-testid="ai-edit-dialog-position"]').text()).toBe(
            t('editorUi.aiEdit.dialog.replaceSelection')
        )
        expect(wrapper.find('[data-testid="ai-edit-dialog-diff"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-edit-dialog-retry"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-edit-dialog-cancel"]').exists()).toBe(true)
        await wrapper.find('[data-testid="ai-edit-dialog-apply"]').trigger('click')
        await expect(decision).resolves.toBe('apply')
    })

    it('点击重试回传 retry', async () => {
        const decision = waitAiEditDialogDecision()
        const wrapper = await mountDialog({
            phase: 'diff',
            diff: diff.lines,
            applyMode: 'insert-end',
            canRetry: true
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-position"]').text()).toBe(
            t('editorUi.aiEdit.dialog.insertAtEnd')
        )
        await wrapper.find('[data-testid="ai-edit-dialog-retry"]').trigger('click')
        await expect(decision).resolves.toBe('retry')
    })

    it('点击取消回传 cancel（不修改文档）', async () => {
        const decision = waitAiEditDialogDecision()
        const wrapper = await mountDialog({ phase: 'diff', diff: diff.lines, canRetry: true })
        await wrapper.find('[data-testid="ai-edit-dialog-cancel"]').trigger('click')
        await expect(decision).resolves.toBe('cancel')
    })

    it('不可重试时不渲染重试按钮；插入开头标签正确', async () => {
        const wrapper = await mountDialog({
            phase: 'diff',
            diff: diff.lines,
            applyMode: 'insert-start',
            canRetry: false
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-retry"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="ai-edit-dialog-position"]').text()).toBe(
            t('editorUi.aiEdit.dialog.insertAtStart')
        )
    })
})

describe('AiEditDiffDialog：校验失败', () => {
    it('渲染校验错误 + 原始输出 + 重试/取消按钮，点击重试回传 retry', async () => {
        const decision = waitAiEditDialogDecision()
        const wrapper = await mountDialog({
            phase: 'invalid',
            errorKey: AI_EDIT_VALIDATION_MESSAGE_KEYS.TABLE_INVALID,
            rawOutput: '这不是表格',
            canRetry: true
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-invalid"]').text()).toBe(
            t(AI_EDIT_VALIDATION_MESSAGE_KEYS.TABLE_INVALID)
        )
        expect(wrapper.find('[data-testid="ai-edit-dialog-raw"]').text()).toContain('这不是表格')
        await wrapper.find('[data-testid="ai-edit-dialog-retry"]').trigger('click')
        await expect(decision).resolves.toBe('retry')
    })

    it('不可重试时仍可取消（不修改文档）', async () => {
        const decision = waitAiEditDialogDecision()
        const wrapper = await mountDialog({
            phase: 'invalid',
            errorKey: AI_EDIT_VALIDATION_MESSAGE_KEYS.MERMAID_INVALID,
            canRetry: false
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-retry"]').exists()).toBe(false)
        await wrapper.find('[data-testid="ai-edit-dialog-cancel"]').trigger('click')
        await expect(decision).resolves.toBe('cancel')
    })

    it('无原始输出时不渲染 pre 预览', async () => {
        const wrapper = await mountDialog({
            phase: 'invalid',
            errorKey: AI_EDIT_VALIDATION_MESSAGE_KEYS.EMPTY,
            canRetry: false
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-raw"]').exists()).toBe(false)
    })
})

describe('AiEditDiffDialog：失败与设置入口', () => {
    it('无模型错误：渲染提示/前往 AI 设置按钮，点击打开 AI 助手配置', async () => {
        openAiAssistantDialogState()
        // 关闭后重新打开由按钮触发
        const wrapper = await mountDialog({
            phase: 'error',
            errorKey: AI_EDIT_STATUS_KEYS.noModel,
            canRetry: false,
            showSettings: true
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-error"]').text()).toBe(
            t(AI_EDIT_STATUS_KEYS.noModel)
        )
        expect(wrapper.find('[data-testid="ai-edit-dialog-settings"]').text()).toBe(
            t('editorUi.aiEdit.status.openAiSettings')
        )
        await wrapper.find('[data-testid="ai-edit-dialog-settings"]').trigger('click')
        expect(aiEditDialogState.visible).toBe(false)
        const { aiAssistantDialogState } =
            await import('../../../../src/renderer/src/components/dialogs/complex/ai-assistant-dialog-state')
        expect(aiAssistantDialogState.visible).toBe(true)
        aiAssistantDialogState.visible = false
    })

    it('错误详情与关闭按钮（无待决策时点击关闭直接关窗）', async () => {
        const wrapper = await mountDialog({
            phase: 'error',
            errorKey: AI_EDIT_STATUS_KEYS.requestFailed,
            errorDetail: 'AI 请求失败：network down',
            canRetry: false
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-detail"]').text()).toContain(
            'network down'
        )
        await wrapper.find('[data-testid="ai-edit-dialog-close"]').trigger('click')
        expect(aiEditDialogState.visible).toBe(false)
    })
})

describe('AiEditDiffDialog：辅助信息', () => {
    it('输入超长截断提示 + 尝试次数', async () => {
        const wrapper = await mountDialog({
            phase: 'generating',
            inputChars: 30000,
            inputTruncated: true,
            attempt: 2,
            maxAttempts: 3
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-truncated"]').text()).toContain('28000')
        expect(wrapper.find('[data-testid="ai-edit-dialog-scope"]').text()).toContain('30000')
        expect(wrapper.find('[data-testid="ai-edit-dialog-scope"]').text()).toContain('2')
    })

    it('输出截断提示（diff 阶段）', async () => {
        const wrapper = await mountDialog({
            phase: 'diff',
            outputTruncated: true,
            diff: [],
            canRetry: false
        })
        expect(wrapper.find('[data-testid="ai-edit-dialog-truncated"]').text()).toBe(
            t('editorUi.aiEdit.dialog.outputTruncated')
        )
    })
})

// @vitest-environment jsdom
/**
 * 1.5.8 Wave 1：工具调用轨迹 UI 与面板集成单测
 *
 * 覆盖：
 * 1. `LlmAiToolTrace`：空轨迹不渲染；工具名/步数/状态/耗时；运行中/完成/失败/已停止文案；
 *    失败错误摘要；点击展开参数与结果详情（纯文本渲染）；
 * 2. `LlmAiPanel` 集成 Agent Loop 事件：transport 经 `payload.onAgentEvent` 回传事件 →
 *    轨迹实时更新（running→done）；停止按钮把运行中条目标记「已停止」并显示取消提示；
 *    循环提示（降级/步数上限）可见；无结果时不再追加「AI 未返回内容」气泡；
 * 3. 发送载荷携带 Agent 上下文（当前文档路径）与事件回调（1.5.8 Wave 1 联调口径）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import LlmAiToolTrace from '../../../../src/renderer/src/components/llm-wiki/ai/LlmAiToolTrace.vue'
import LlmAiPanel from '../../../../src/renderer/src/components/llm-wiki/ai/LlmAiPanel.vue'
import type {
    LlmAiAgentEvent,
    LlmAiToolTraceEntry
} from '../../../../src/renderer/src/components/llm-wiki/ai/llm-ai-agent'
import type {
    LlmAiSendPayload,
    LlmAiTransport
} from '../../../../src/renderer/src/components/llm-wiki/ai/llm-ai-transport'
import {
    llmWikiEditorContext,
    setLlmWikiActiveDocument
} from '../../../../src/renderer/src/components/llm-wiki/wiki/llm-wiki-context'
import { getConfigStore } from '../../../../src/renderer/src/common/useConfigStore'
import { t } from '../../../../src/renderer/src/common/i18n'
import { IPC } from '../../../../src/shared/ipc-channels'
import * as workspaceModeModule from '@renderer/composables/useWorkspaceMode'

// ============ 工作区模式 mock（验证 Agent 上下文用真实运行时模式，不再硬编码 llm-wiki） ============
vi.mock('@renderer/composables/useWorkspaceMode', async () => {
    const { computed, reactive } = await import('vue')
    const state = reactive({ llmWiki: false })
    return {
        // 仅测试可见的开关（业务代码不消费）
        __testWorkspaceModeState: state,
        useWorkspaceMode: () => ({
            workspaceMode: computed(() => (state.llmWiki ? 'llm-wiki' : 'traditional')),
            isLlmWikiMode: computed(() => state.llmWiki)
        })
    }
})

/** 测试用工作区模式开关（与 mock 工厂共享同一 reactive state） */
const testWorkspaceModeState = (
    workspaceModeModule as unknown as { __testWorkspaceModeState: { llmWiki: boolean } }
).__testWorkspaceModeState

/** 构造轨迹条目 */
function makeEntry(overrides: Partial<LlmAiToolTraceEntry> = {}): LlmAiToolTraceEntry {
    return {
        id: 'call-1',
        step: 1,
        toolId: 'read_file',
        toolName: t('editorUi.aiAgent.tools.read_file.name'),
        status: 'running',
        argumentSummary: '{"path":"notes/a.md"}',
        argumentsText: '{"path":"notes/a.md"}',
        resultSummary: '',
        resultDetail: '',
        ...overrides
    }
}

let invokeMock: ReturnType<typeof vi.fn>

/** 用给定 AI.GET_CONFIG 返回替换 electron 桥 */
function stubAiConfig(result: unknown): void {
    invokeMock = vi.fn().mockResolvedValue(result)
    vi.stubGlobal('electron', {
        ipcRenderer: {
            invoke: invokeMock,
            on: vi.fn(),
            removeListener: vi.fn()
        }
    })
}

/** 已配置快照（单模型） */
function configuredSnapshot(): Record<string, unknown> {
    return {
        enabled: true,
        models: [
            {
                id: 'model-local',
                name: '本地 Qwen',
                provider: 'local',
                localProvider: 'ollama',
                baseUrl: '',
                model: 'qwen2.5:7b'
            }
        ],
        defaultModelId: 'model-local',
        apiKeyStorage: 'memory'
    }
}

beforeEach(() => {
    getConfigStore().hideDialog('systemSettings')
    stubAiConfig(configuredSnapshot())
    // 工作区模式 mock 状态复位：默认传统模式（与真实配置默认值一致）
    testWorkspaceModeState.llmWiki = false
})

afterEach(() => {
    setLlmWikiActiveDocument('')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('LlmAiToolTrace：轨迹卡片渲染', () => {
    it('空轨迹不渲染容器（零占位）', () => {
        const wrapper = mount(LlmAiToolTrace, { props: { entries: [] } })
        expect(wrapper.find('[data-testid="llm-ai-tool-trace"]').exists()).toBe(false)
    })

    it('渲染工具名/步数/状态/耗时与结果摘要', () => {
        const wrapper = mount(LlmAiToolTrace, {
            props: {
                entries: [
                    makeEntry({ status: 'done', durationMs: 12, resultSummary: '已读取 1 个文件' })
                ]
            }
        })
        expect(wrapper.find('[data-testid="llm-ai-tool-trace"]').exists()).toBe(true)
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.title'))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.tools.read_file.name'))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.step', { step: 1 }))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.done'))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.duration', { ms: 12 }))
        expect(wrapper.text()).toContain('已读取 1 个文件')
        expect(wrapper.find('[data-status="done"]').exists()).toBe(true)
    })

    it('运行中/失败/已停止状态文案与失败原因可见', () => {
        const wrapper = mount(LlmAiToolTrace, {
            props: {
                entries: [
                    makeEntry({ id: 'a', status: 'running' }),
                    makeEntry({
                        id: 'b',
                        status: 'failed',
                        error: '文件不存在',
                        code: 'NOT_FOUND'
                    }),
                    makeEntry({ id: 'c', status: 'stopped' })
                ]
            }
        })
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.running'))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.failed'))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.stopped'))
        expect(wrapper.text()).toContain('文件不存在')
    })

    it('1.5.8 Wave 2：已拒绝状态文案 + 审批/确认权限徽标', () => {
        const wrapper = mount(LlmAiToolTrace, {
            props: {
                entries: [
                    makeEntry({
                        id: 'rejected',
                        toolId: 'write_file',
                        toolName: t('editorUi.aiAgent.tools.write_file.name'),
                        status: 'rejected',
                        permission: 'approval',
                        error: '用户拒绝执行该工具调用，未做任何修改。',
                        rejected: true
                    }),
                    makeEntry({
                        id: 'confirm',
                        toolId: 'run_terminal_command',
                        toolName: t('editorUi.aiAgent.tools.run_terminal_command.name'),
                        status: 'running',
                        permission: 'confirm'
                    })
                ]
            }
        })
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.rejected'))
        expect(wrapper.find('[data-status="rejected"]').exists()).toBe(true)
        const badges = wrapper.findAll('[data-testid="llm-ai-tool-trace-permission"]')
        expect(badges).toHaveLength(2)
        expect(badges[0].text()).toBe(t('editorUi.aiAgent.trace.approvalBadge'))
        expect(badges[0].attributes('data-permission')).toBe('approval')
        expect(badges[1].text()).toBe(t('editorUi.aiAgent.trace.confirmBadge'))
        // 只读工具（auto）不渲染权限徽标
        const readOnly = mount(LlmAiToolTrace, {
            props: { entries: [makeEntry({ status: 'done' })] }
        })
        expect(readOnly.find('[data-testid="llm-ai-tool-trace-permission"]').exists()).toBe(false)
    })

    it('点击展开显示参数与结果详情（<pre> 纯文本，不解析 HTML）', async () => {
        const wrapper = mount(LlmAiToolTrace, {
            props: {
                entries: [
                    makeEntry({
                        status: 'done',
                        resultDetail: '<script>alert(1)</script>'
                    })
                ]
            }
        })
        expect(wrapper.find('.llm-ai-tool-trace-detail').exists()).toBe(false)
        const toggle = wrapper.find('.llm-ai-tool-trace-toggle')
        expect(toggle.attributes('aria-expanded')).toBe('false')
        await toggle.trigger('click')
        expect(wrapper.find('.llm-ai-tool-trace-detail').exists()).toBe(true)
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.arguments'))
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.trace.result'))
        const detailTexts = wrapper.findAll('.llm-ai-tool-trace-detail-text')
        expect(detailTexts).toHaveLength(2)
        expect(detailTexts[1].text()).toContain('<script>alert(1)</script>')
        // 未解析为真实 DOM script
        expect(wrapper.element.querySelector('script')).toBeNull()
        await wrapper.find('.llm-ai-tool-trace-toggle').trigger('click')
        expect(wrapper.find('.llm-ai-tool-trace-detail').exists()).toBe(false)
    })
})

describe('LlmAiPanel：Agent Loop 事件与轨迹集成', () => {
    /** 在输入框输入并回车发送 */
    async function typeAndSend(wrapper: ReturnType<typeof mount>, text: string): Promise<void> {
        const textarea = wrapper.find('textarea')
        await textarea.setValue(text)
        await textarea.trigger('keydown', { key: 'Enter' })
        await flushPromises()
    }

    it('发送载荷携带事件回调与 Agent 上下文（当前文档路径 + 真实运行时工作区模式）', async () => {
        testWorkspaceModeState.llmWiki = true
        setLlmWikiActiveDocument('C:\\workspace\\notes\\a.md')
        const transport = vi.fn<LlmAiTransport>().mockResolvedValue('回复')
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '查看文档')

        const payload = transport.mock.calls[0][0] as LlmAiSendPayload
        expect(typeof payload.onAgentEvent).toBe('function')
        expect(payload.agentContext).toMatchObject({
            documentPath: 'C:\\workspace\\notes\\a.md',
            workspaceMode: 'llm-wiki'
        })
        expect(llmWikiEditorContext.documentPath).toBe('C:\\workspace\\notes\\a.md')
    })

    it('传统模式下面板同样可用：Agent 上下文 workspaceMode=traditional（不硬编码 llm-wiki）', async () => {
        // 传统模式也能经右侧边栏入口打开 AI 面板；上下文必须携带真实模式，
        // 供主进程按模式决定 raw/ 只读等策略（修复「打开 AI 助手触发模式切换」时发现）
        expect(testWorkspaceModeState.llmWiki).toBe(false)
        setLlmWikiActiveDocument('C:\\workspace\\notes\\b.md')
        const transport = vi.fn<LlmAiTransport>().mockResolvedValue('回复')
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '查看文档')

        const payload = transport.mock.calls[0][0] as LlmAiSendPayload
        expect(payload.agentContext).toMatchObject({
            documentPath: 'C:\\workspace\\notes\\b.md',
            workspaceMode: 'traditional'
        })
    })

    it('工具调用事件 → 轨迹卡片实时更新（running → done）', async () => {
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            payload.onAgentEvent?.({
                type: 'step',
                step: 1
            })
            payload.onAgentEvent?.({
                type: 'tool-call-start',
                step: 1,
                toolCallId: 'call-1',
                toolId: 'read_file',
                toolName: t('editorUi.aiAgent.tools.read_file.name'),
                argumentSummary: '{"path":"notes/a.md"}',
                argumentsText: '{"path":"notes/a.md"}'
            })
            await Promise.resolve()
            payload.onAgentEvent?.({
                type: 'tool-call-result',
                step: 1,
                toolCallId: 'call-1',
                toolId: 'read_file',
                toolName: t('editorUi.aiAgent.tools.read_file.name'),
                ok: true,
                resultSummary: '文件内容摘要',
                resultDetail: '文件内容摘要完整文本',
                durationMs: 5
            })
            return '最终回答'
        })
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '读取文件')

        const trace = wrapper.find('[data-testid="llm-ai-tool-trace"]')
        expect(trace.exists()).toBe(true)
        expect(trace.text()).toContain(t('editorUi.aiAgent.tools.read_file.name'))
        expect(trace.text()).toContain(t('editorUi.aiAgent.trace.done'))
        expect(trace.text()).toContain('文件内容摘要')
        expect(wrapper.find('.llm-ai-message--assistant').text()).toContain('最终回答')
    })

    it('运行中点击停止 → 轨迹标记已停止 + 取消提示 + 迟到回复丢弃', async () => {
        let resolveTransport: (value: string) => void = () => undefined
        const captured: { payload: LlmAiSendPayload | null } = { payload: null }
        const transport = vi.fn<LlmAiTransport>(
            (payload) =>
                new Promise<string>((resolve) => {
                    captured.payload = payload
                    resolveTransport = resolve
                    payload.onAgentEvent?.({
                        type: 'tool-call-start',
                        step: 1,
                        toolCallId: 'call-1',
                        toolId: 'search_workspace',
                        toolName: t('editorUi.aiAgent.tools.search_workspace.name'),
                        argumentSummary: '{"query":"needle"}',
                        argumentsText: '{"query":"needle"}'
                    })
                })
        )
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '搜索')

        // 运行中：轨迹 running + 停止按钮
        expect(wrapper.find('.llm-ai-tool-trace-item').attributes('data-status')).toBe('running')
        expect(wrapper.find('.llm-ai-stop').exists()).toBe(true)

        await wrapper.find('.llm-ai-stop').trigger('click')
        await flushPromises()
        expect(wrapper.find('.llm-ai-tool-trace-item').attributes('data-status')).toBe('stopped')
        expect(wrapper.find('[data-testid="llm-ai-agent-note"]').text()).toBe(
            t('editorUi.aiAgent.notice.canceled')
        )
        // 停止后迟到的 Agent 事件一律丢弃（不新增轨迹卡片）
        const latePayload = captured.payload as LlmAiSendPayload | null
        latePayload?.onAgentEvent?.({
            type: 'tool-call-start',
            step: 1,
            toolCallId: 'call-late',
            toolId: 'read_file',
            toolName: t('editorUi.aiAgent.tools.read_file.name'),
            argumentSummary: '{}',
            argumentsText: '{}'
        })
        await flushPromises()
        expect(wrapper.findAll('.llm-ai-tool-trace-item')).toHaveLength(1)
        resolveTransport('迟到的回复')
        await flushPromises()
        expect(wrapper.text()).not.toContain('迟到的回复')
    })

    it('Agent 循环 error 事件 → 提示区展示可读错误原因', async () => {
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            payload.onAgentEvent?.({
                type: 'error',
                message: t('editorUi.aiAgent.error.noContent')
            })
            return ''
        })
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '触发错误')
        expect(wrapper.find('[data-testid="llm-ai-agent-note"]').text()).toBe(
            t('editorUi.aiAgent.error.noContent')
        )
    })

    it('循环提示（步数上限）可见；无结果时不追加「AI 未返回内容」气泡', async () => {
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            payload.onAgentEvent?.({
                type: 'notice',
                code: 'step-limit',
                message: t('editorUi.aiAgent.notice.stepLimit', { max: 8 })
            })
            payload.onAgentEvent?.({
                type: 'done',
                stoppedReason: 'step-limit',
                content: '',
                step: 8,
                toolsCalled: 3
            })
            return ''
        })
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '复杂任务')

        expect(wrapper.find('[data-testid="llm-ai-agent-note"]').text()).toBe(
            t('editorUi.aiAgent.notice.stepLimit', { max: 8 })
        )
        // 只有用户消息，不再追加「AI 未返回内容」
        expect(wrapper.findAll('.llm-ai-message')).toHaveLength(1)
        expect(wrapper.text()).not.toContain(t('editorUi.llmWikiPanel.emptyReply'))
    })

    it('降级提示可见且正常展示降级后的回答', async () => {
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            payload.onAgentEvent?.({
                type: 'notice',
                code: 'fallback',
                message: t('editorUi.aiAgent.notice.fallback')
            })
            return '降级回答'
        })
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '你好')
        expect(wrapper.find('[data-testid="llm-ai-agent-note"]').text()).toBe(
            t('editorUi.aiAgent.notice.fallback')
        )
        expect(wrapper.find('.llm-ai-message--assistant').text()).toContain('降级回答')
    })

    it('清空对话同时清空轨迹与循环提示', async () => {
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            payload.onAgentEvent?.({
                type: 'tool-call-start',
                step: 1,
                toolCallId: 'call-1',
                toolId: 'list_dir',
                toolName: t('editorUi.aiAgent.tools.list_dir.name'),
                argumentSummary: '{}',
                argumentsText: '{}'
            })
            payload.onAgentEvent?.({
                type: 'notice',
                code: 'fallback',
                message: t('editorUi.aiAgent.notice.fallback')
            })
            return '回答'
        })
        const wrapper = mount(LlmAiPanel, { props: { transport } })
        await flushPromises()
        await typeAndSend(wrapper, '列目录')
        expect(wrapper.find('[data-testid="llm-ai-tool-trace"]').exists()).toBe(true)

        await wrapper.find('.llm-ai-panel-clear').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="llm-ai-tool-trace"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="llm-ai-agent-note"]').exists()).toBe(false)
        expect(wrapper.findAll('.llm-ai-message')).toHaveLength(0)
    })
})

/* ============================ 1.5.8 Wave 2：审批矩阵面板集成 ============================ */

/** BaseDialog 默认 Teleport 到 body；stub 成内联渲染便于断言审批框内容 */
const DIALOG_MOUNT_OPTIONS = { global: { stubs: { teleport: true } } }

/** 构造写审批请求（面板回调入参） */
function makeWriteApprovalRequest(): Parameters<
    NonNullable<LlmAiSendPayload['requestToolApproval']>
>[0] {
    return {
        toolId: 'write_file',
        toolName: t('editorUi.aiAgent.tools.write_file.name'),
        permission: 'approval',
        targetPath: 'wiki/topics/topic.md',
        isNew: false,
        oldContent: '# 旧标题\n\n旧正文',
        newContent: '# 新标题\n\n新正文',
        input: { path: 'wiki/topics/topic.md', content: '# 新标题\n\n新正文' },
        contentChars: 12
    }
}

describe('LlmAiPanel：Wave 2 写工具审批 / 执行确认 / 操作历史入口', () => {
    /** 在输入框输入并回车发送 */
    async function typeAndSend(wrapper: ReturnType<typeof mount>, text: string): Promise<void> {
        const textarea = wrapper.find('textarea')
        await textarea.setValue(text)
        await textarea.trigger('keydown', { key: 'Enter' })
        await flushPromises()
    }

    it('写工具审批：打开「AI 请求写入」框（diff/目标/大小）→ 点击应用 resolve approved', async () => {
        const decisions: string[] = []
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            const decision = await payload.requestToolApproval!(makeWriteApprovalRequest())
            decisions.push(decision)
            return decision === 'approved' ? '已按审批应用写入' : '已拒绝写入'
        })
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        await typeAndSend(wrapper, '帮我写一个页面')

        const dialog = wrapper.find('[data-testid="ai-tool-approval"]')
        expect(dialog.exists()).toBe(true)
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.approval.writeTitle'))
        expect(wrapper.find('[data-testid="ai-tool-approval-target"]').text()).toBe(
            'wiki/topics/topic.md'
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-diff-view"]').exists()).toBe(true)
        await wrapper.find('[data-testid="ai-tool-approval-confirm"]').trigger('click')
        await flushPromises()
        expect(decisions).toEqual(['approved'])
        expect(wrapper.find('[data-testid="ai-tool-approval"]').exists()).toBe(false)
        expect(wrapper.find('.llm-ai-message--assistant').text()).toContain('已按审批应用写入')
    })

    it('写工具审批：点击拒绝 → resolve rejected，面板展示拒绝后的模型回复', async () => {
        const decisions: string[] = []
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            const decision = await payload.requestToolApproval!(makeWriteApprovalRequest())
            decisions.push(decision)
            return decision === 'approved' ? '已应用' : '已拒绝写入'
        })
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        await typeAndSend(wrapper, '写入')
        await wrapper.find('[data-testid="ai-tool-approval-cancel"]').trigger('click')
        await flushPromises()
        expect(decisions).toEqual(['rejected'])
        expect(wrapper.find('.llm-ai-message--assistant').text()).toContain('已拒绝写入')
    })

    it('执行类命令确认：打开「AI 请求执行命令」框（命令原文 + 风险提示）→ 点击执行 resolve true', async () => {
        const confirmations: boolean[] = []
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            const confirmed = await payload.requestExecConfirm!({
                toolId: 'run_terminal_command',
                toolName: t('editorUi.aiAgent.tools.run_terminal_command.name'),
                command: 'npm run typecheck'
            })
            confirmations.push(confirmed)
            return confirmed ? '命令已执行' : '命令已取消'
        })
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        await typeAndSend(wrapper, '执行构建')
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.approval.execTitle'))
        expect(wrapper.find('[data-testid="ai-tool-approval-command"]').text()).toBe(
            'npm run typecheck'
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-risk"]').text()).toBe(
            t('editorUi.aiAgent.approval.execRisk')
        )
        await wrapper.find('[data-testid="ai-tool-approval-confirm"]').trigger('click')
        await flushPromises()
        expect(confirmations).toEqual([true])
        expect(wrapper.find('.llm-ai-message--assistant').text()).toContain('命令已执行')
    })

    it('执行类命令确认：点击取消 → resolve false', async () => {
        const confirmations: boolean[] = []
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            const confirmed = await payload.requestExecConfirm!({
                toolId: 'run_terminal_command',
                toolName: t('editorUi.aiAgent.tools.run_terminal_command.name'),
                command: 'rm -rf build'
            })
            confirmations.push(confirmed)
            return ''
        })
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        await typeAndSend(wrapper, '删除构建产物')
        await wrapper.find('[data-testid="ai-tool-approval-cancel"]').trigger('click')
        await flushPromises()
        expect(confirmations).toEqual([false])
    })

    it('等待审批时点击停止 → 待审批 Promise 以 rejected 结束、审批框关闭', async () => {
        const decisions: string[] = []
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            const decision = await payload.requestToolApproval!(makeWriteApprovalRequest())
            decisions.push(decision)
            return '迟到的回复'
        })
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        await typeAndSend(wrapper, '写入页面')
        expect(wrapper.find('[data-testid="ai-tool-approval"]').exists()).toBe(true)
        await wrapper.find('.llm-ai-stop').trigger('click')
        await flushPromises()
        expect(decisions).toEqual(['rejected'])
        expect(wrapper.find('[data-testid="ai-tool-approval"]').exists()).toBe(false)
        expect(wrapper.text()).not.toContain('迟到的回复')
    })

    it('发送载荷携带 Wave 2 回调（审批/确认/编辑器/终端）；编辑器执行器在无编辑器时结构化失败', async () => {
        let captured: LlmAiSendPayload | null = null
        const transport = vi.fn<LlmAiTransport>(async (payload) => {
            captured = payload
            return '回复'
        })
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        await typeAndSend(wrapper, '你好')
        const payload = captured as LlmAiSendPayload | null
        expect(payload).not.toBeNull()
        expect(typeof payload!.requestToolApproval).toBe('function')
        expect(typeof payload!.requestExecConfirm).toBe('function')
        expect(typeof payload!.editorExecutor).toBe('function')
        expect(typeof payload!.terminalExecutor).toBe('function')
        // jsdom 环境未注册活动编辑器 → 结构化 EDITOR_UNAVAILABLE（不抛异常）
        const editorResult = await payload!.editorExecutor!({
            toolId: 'apply_edit',
            input: { path: 'wiki/a.md', oldText: 'a', newText: 'b' }
        })
        expect(editorResult).toMatchObject({ ok: false, code: 'EDITOR_UNAVAILABLE' })
    })

    it('头部「操作历史」入口打开历史面板并按通道查询', async () => {
        const historyActions = [
            {
                actionId: 'action-1',
                ts: '2026-11-29T02:00:00.000Z',
                toolId: 'write_file',
                target: 'wiki/history.md',
                bytes: 42,
                kind: 'updated' as const,
                rollbackable: true,
                rolledBack: false
            }
        ]
        invokeMock.mockImplementation(async (channel: string) => {
            if (channel === IPC.AI.QUERY_AGENT_HISTORY) {
                return { ok: true, actions: historyActions }
            }
            return configuredSnapshot()
        })
        const transport = vi.fn<LlmAiTransport>().mockResolvedValue('回复')
        const wrapper = mount(LlmAiPanel, {
            props: { transport },
            ...DIALOG_MOUNT_OPTIONS
        })
        await flushPromises()
        expect(wrapper.find('[data-testid="llm-ai-panel-history-open"]').exists()).toBe(true)
        await wrapper.find('[data-testid="llm-ai-panel-history-open"]').trigger('click')
        await flushPromises()
        const panel = wrapper.find('[data-testid="ai-agent-history"]')
        expect(panel.exists()).toBe(true)
        expect(panel.text()).toContain('wiki/history.md')
        expect(panel.text()).toContain('42')
        expect(invokeMock).toHaveBeenCalledWith(IPC.AI.QUERY_AGENT_HISTORY, { limit: 20 })
        // 关闭历史面板
        await wrapper.find('[data-testid="ai-agent-history-close"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-agent-history"]').exists()).toBe(false)
    })
})

/** 类型级：确认事件联合可被测试构造（避免实现漂移后测试静默失效） */
const _eventSample: LlmAiAgentEvent = { type: 'step', step: 1 }
void _eventSample

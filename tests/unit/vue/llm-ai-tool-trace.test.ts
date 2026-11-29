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
import LlmAiToolTrace from '../../../src/renderer/src/components/llm-wiki/LlmAiToolTrace.vue'
import LlmAiPanel from '../../../src/renderer/src/components/llm-wiki/LlmAiPanel.vue'
import type {
    LlmAiAgentEvent,
    LlmAiToolTraceEntry
} from '../../../src/renderer/src/components/llm-wiki/llm-ai-agent'
import type {
    LlmAiSendPayload,
    LlmAiTransport
} from '../../../src/renderer/src/components/llm-wiki/llm-ai-transport'
import {
    llmWikiEditorContext,
    setLlmWikiActiveDocument
} from '../../../src/renderer/src/components/llm-wiki/llm-wiki-context'
import { getConfigStore } from '../../../src/renderer/src/common/useConfigStore'
import { t } from '../../../src/renderer/src/common/i18n'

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

    it('发送载荷携带事件回调与 Agent 上下文（当前文档路径）', async () => {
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

/** 类型级：确认事件联合可被测试构造（避免实现漂移后测试静默失效） */
const _eventSample: LlmAiAgentEvent = { type: 'step', step: 1 }
void _eventSample

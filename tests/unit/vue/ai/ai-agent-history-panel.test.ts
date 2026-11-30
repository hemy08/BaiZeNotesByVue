// @vitest-environment jsdom
/**
 * 1.5.8 Wave 2：AI 操作历史与回滚面板（`AiAgentHistoryPanel.vue`）组件测试
 *
 * 覆盖：
 * 1. 打开时经 `AI.QUERY_AGENT_HISTORY` 拉取并渲染列表（时间/工具/目标/大小/类型/状态）；
 * 2. 撤销二次确认：第一次点击进入确认态 → 确认后调 `AI.ROLLBACK_AGENT_ACTION` →
 *    刷新列表 + 成功提示；取消确认不调用撤销；
 * 3. 撤销失败按错误码展示可读原因（快照缺失/已撤销/目标越界等）；
 * 4. 已撤销/不可回滚条目禁用撤销按钮；
 * 5. 空态 / 加载失败 / 刷新。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import AiAgentHistoryPanel from '../../../../src/renderer/src/components/llm-wiki/ai/AiAgentHistoryPanel.vue'
import { IPC } from '../../../../src/shared/ipc-channels'
import { t } from '../../../../src/renderer/src/common/i18n'
import type { AiAgentHistoryAction } from '../../../../src/shared/types/ai'

/** BaseDialog 默认 Teleport 到 body；stub 成内联渲染便于断言与清理 */
const mountOptions = { global: { stubs: { teleport: true } }, attachTo: document.body }

let wrappers: VueWrapper[] = []

/** 构造历史动作条目 */
function makeAction(overrides: Partial<AiAgentHistoryAction> = {}): AiAgentHistoryAction {
    return {
        actionId: 'action-1',
        ts: '2026-11-29T02:00:00.000Z',
        toolId: 'write_file',
        target: 'wiki/a.md',
        bytes: 128,
        kind: 'updated',
        rollbackable: true,
        rolledBack: false,
        ...overrides
    }
}

/** 构造可注入 invoke 替身（按通道返回脚本结果并记录调用） */
function makeInvoke(script: {
    query?: Array<{ ok: true; actions: AiAgentHistoryAction[] }>
    rollback?: Array<unknown>
}): ReturnType<typeof vi.fn> {
    const queryQueue = [...(script.query ?? [])]
    const rollbackQueue = [...(script.rollback ?? [])]
    return vi.fn(async (channel: string) => {
        if (channel === IPC.AI.QUERY_AGENT_HISTORY) {
            return queryQueue.length > 0 ? queryQueue.shift() : { ok: true, actions: [] }
        }
        if (channel === IPC.AI.ROLLBACK_AGENT_ACTION) {
            if (rollbackQueue.length === 0) {
                throw new Error('rollback 脚本已耗尽')
            }
            return rollbackQueue.shift()
        }
        throw new Error(`未预期通道：${channel}`)
    })
}

/** 挂载面板并等待首次加载 */
async function mountPanel(invoke: ReturnType<typeof vi.fn>, limit?: number): Promise<VueWrapper> {
    const wrapper = mount(AiAgentHistoryPanel, {
        ...mountOptions,
        props: { visible: true, invoke, ...(limit !== undefined ? { limit } : {}) }
    })
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()
    return wrapper
}

beforeEach(() => {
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
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
})

describe('AiAgentHistoryPanel：列表渲染', () => {
    it('打开时查询并渲染列表（时间/工具/目标/大小/类型/已撤销）', async () => {
        const invoke = makeInvoke({
            query: [
                {
                    ok: true,
                    actions: [
                        makeAction({
                            actionId: 'action-updated',
                            toolId: 'write_file',
                            target: 'wiki/a.md',
                            bytes: 128,
                            kind: 'updated'
                        }),
                        makeAction({
                            actionId: 'action-created',
                            toolId: 'create_page',
                            target: 'wiki/new.md',
                            bytes: 64,
                            kind: 'created'
                        }),
                        makeAction({
                            actionId: 'action-rolled',
                            target: 'wiki/old.md',
                            rolledBack: true,
                            rollbackable: false
                        })
                    ]
                }
            ]
        })
        const wrapper = await mountPanel(invoke, 5)
        expect(invoke).toHaveBeenCalledWith(IPC.AI.QUERY_AGENT_HISTORY, { limit: 5 })
        expect(wrapper.find('[data-testid="ai-agent-history-list"]').exists()).toBe(true)
        const items = wrapper.findAll('.ai-agent-history-item')
        expect(items).toHaveLength(3)
        // 第一条：write_file 工具名（i18n）+ 覆盖徽标 + 目标 + 字节数
        expect(items[0].text()).toContain(t('editorUi.aiAgent.tools.write_file.name'))
        expect(items[0].text()).toContain('wiki/a.md')
        expect(items[0].text()).toContain('128')
        expect(items[0].find('[data-testid="ai-agent-history-kind"]').text()).toBe(
            t('editorUi.aiAgent.history.kindUpdated')
        )
        // 第二条：新建
        expect(items[1].find('[data-testid="ai-agent-history-kind"]').text()).toBe(
            t('editorUi.aiAgent.history.kindCreated')
        )
        // 已撤销条目：标记 + 撤销按钮禁用
        expect(items[2].text()).toContain(t('editorUi.aiAgent.history.rolledBack'))
        const rollbackButtons = wrapper.findAll('[data-testid="ai-agent-history-rollback"]')
        expect(rollbackButtons[0].attributes('disabled')).toBeUndefined()
        expect(rollbackButtons[2].attributes('disabled')).toBeDefined()
    })

    it('空态与加载失败提示', async () => {
        const empty = await mountPanel(makeInvoke({ query: [{ ok: true, actions: [] }] }))
        expect(empty.find('[data-testid="ai-agent-history-empty"]').text()).toBe(
            t('editorUi.aiAgent.history.empty')
        )
        const failing = await mountPanel(
            vi.fn(async () => ({ ok: false, code: 'AI_INVALID_PAYLOAD' }))
        )
        expect(failing.find('[data-testid="ai-agent-history-error"]').exists()).toBe(true)
    })

    it('IPC 不可用（未注入且无 preload 桥）→ 错误态提示', async () => {
        vi.unstubAllGlobals()
        const wrapper = mount(AiAgentHistoryPanel, {
            ...mountOptions,
            props: { visible: true }
        })
        wrappers.push(wrapper)
        await flushPromises()
        await nextTick()
        expect(wrapper.find('[data-testid="ai-agent-history-notice"]').text()).toBe(
            t('editorUi.aiAgent.history.ipcUnavailable')
        )
    })
})

describe('AiAgentHistoryPanel：撤销流程', () => {
    it('二次确认后调用撤销通道 → 刷新列表并展示成功提示', async () => {
        const invoke = makeInvoke({
            query: [
                { ok: true, actions: [makeAction()] },
                { ok: true, actions: [makeAction({ rolledBack: true, rollbackable: false })] }
            ],
            rollback: [
                { ok: true, actionId: 'action-1', target: 'wiki/a.md', kind: 'updated', bytes: 32 }
            ]
        })
        const wrapper = await mountPanel(invoke)
        // 第一次点击：进入内联确认（不调用撤销）
        await wrapper.find('[data-testid="ai-agent-history-rollback"]').trigger('click')
        expect(wrapper.find('[data-testid="ai-agent-history-confirm"]').exists()).toBe(true)
        expect(
            invoke.mock.calls.filter((call) => call[0] === IPC.AI.ROLLBACK_AGENT_ACTION)
        ).toHaveLength(0)
        // 确认撤销 → 调用通道 + 刷新 + 成功提示
        await wrapper.find('[data-testid="ai-agent-history-confirm"]').trigger('click')
        await flushPromises()
        const rollbackCalls = invoke.mock.calls.filter(
            (call) => call[0] === IPC.AI.ROLLBACK_AGENT_ACTION
        )
        expect(rollbackCalls).toHaveLength(1)
        expect(rollbackCalls[0][1]).toEqual({ actionId: 'action-1' })
        expect(
            invoke.mock.calls.filter((call) => call[0] === IPC.AI.QUERY_AGENT_HISTORY)
        ).toHaveLength(2)
        expect(wrapper.find('[data-testid="ai-agent-history-notice"]').text()).toContain(
            'wiki/a.md'
        )
        expect(
            wrapper
                .find('[data-testid="ai-agent-history-list"] .ai-agent-history-item')
                .attributes('data-rolled-back')
        ).toBe('true')
    })

    it('取消内联确认不调用撤销通道', async () => {
        const invoke = makeInvoke({ query: [{ ok: true, actions: [makeAction()] }] })
        const wrapper = await mountPanel(invoke)
        await wrapper.find('[data-testid="ai-agent-history-rollback"]').trigger('click')
        await wrapper.find('[data-testid="ai-agent-history-confirm-cancel"]').trigger('click')
        expect(wrapper.find('[data-testid="ai-agent-history-confirm"]').exists()).toBe(false)
        expect(
            invoke.mock.calls.filter((call) => call[0] === IPC.AI.ROLLBACK_AGENT_ACTION)
        ).toHaveLength(0)
    })

    it('撤销失败按错误码展示可读原因（快照缺失）', async () => {
        const invoke = makeInvoke({
            query: [{ ok: true, actions: [makeAction()] }],
            rollback: [{ ok: false, code: 'SNAPSHOT_MISSING', error: '快照不存在' }]
        })
        const wrapper = await mountPanel(invoke)
        await wrapper.find('[data-testid="ai-agent-history-rollback"]').trigger('click')
        await wrapper.find('[data-testid="ai-agent-history-confirm"]').trigger('click')
        await flushPromises()
        const notice = wrapper.find('[data-testid="ai-agent-history-notice"]')
        expect(notice.attributes('data-status')).toBe('error')
        expect(notice.text()).toBe(t('editorUi.aiAgent.history.errorSnapshotMissing'))
    })

    it('刷新按钮重新查询历史', async () => {
        const invoke = makeInvoke({
            query: [
                { ok: true, actions: [makeAction()] },
                { ok: true, actions: [makeAction({ actionId: 'action-2' })] }
            ]
        })
        const wrapper = await mountPanel(invoke)
        await wrapper.find('[data-testid="ai-agent-history-refresh"]').trigger('click')
        await flushPromises()
        expect(
            invoke.mock.calls.filter((call) => call[0] === IPC.AI.QUERY_AGENT_HISTORY)
        ).toHaveLength(2)
        expect(wrapper.find('.ai-agent-history-count').text()).toContain('1')
    })
})

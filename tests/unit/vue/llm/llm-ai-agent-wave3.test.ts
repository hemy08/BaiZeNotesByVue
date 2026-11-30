/**
 * 1.5.8 Wave 3：Agent Loop 新能力集成测试（MCP 动态工具 / P1 文件工具 / 降级建议模式）
 *
 * 覆盖：
 * 1. MCP 动态工具：auto 权限直通；approval 权限需外部确认（含服务器/参数详情）；
 *    拒绝/缺失确认回调 → 结果回填 rejected/不可用（不执行主进程工具）；
 * 2. P1 插件文件工具：审批展示输入/输出路径 + 口令掩码；批准后渲染层执行器执行；
 *    执行器缺失 → FILE_EXECUTOR_UNAVAILABLE；
 * 3. 运行期钩子（`setLlmAiAgentRuntimeHooks`）：面板注入的 MCP 目录/权限/确认/文件执行器
 *    在未显式传 options 时生效；
 * 4. 降级「建议-确认」模式（REQ-AG-06）：解析→确认→执行→回填→下一轮；
 *    拒绝/解析失败/未知工具/轮次上限/写工具二次审批。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    getLlmAiAgentRuntimeHooks,
    runAgentLoop,
    setLlmAiAgentRuntimeHooks,
    type LlmAiAgentEvent,
    type LlmAiExternalToolConfirmRequest,
    type LlmAiInvoke
} from '../../../../src/renderer/src/components/llm-wiki/ai/llm-ai-agent'
import { IPC } from '../../../../src/shared/ipc-channels'
import type { AiToolDefinitionLite } from '../../../../src/shared/types/ai'
import { t } from '../../../../src/renderer/src/common/i18n'

/** 一条用户消息 */
const USER_MESSAGES = [{ id: 'm1', role: 'user' as const, content: '帮我处理文件' }]

/** 脚本化 invoke（记录全部通道调用） */
function makeInvoke(script: {
    chatWithTools?: unknown[]
    chat?: unknown[]
    executeTool?: (payload: Record<string, unknown>) => unknown
}): {
    invoke: LlmAiInvoke
    calls: Array<{ channel: string; payload: Record<string, unknown> }>
} {
    const calls: Array<{ channel: string; payload: Record<string, unknown> }> = []
    const chatWithTools = [...(script.chatWithTools ?? [])]
    const chat = [...(script.chat ?? [])]
    const invoke: LlmAiInvoke = async (channel, ...args) => {
        calls.push({ channel, payload: (args[0] ?? {}) as Record<string, unknown> })
        if (channel === IPC.AI.CHAT_WITH_TOOLS) {
            if (chatWithTools.length === 0) {
                throw new Error('chatWithTools 脚本已耗尽')
            }
            return chatWithTools.shift()
        }
        if (channel === IPC.AI.CHAT) {
            if (chat.length === 0) {
                throw new Error('chat 脚本已耗尽')
            }
            return chat.shift()
        }
        if (channel === IPC.AI.EXECUTE_TOOL) {
            return script.executeTool
                ? script.executeTool((args[0] ?? {}) as Record<string, unknown>)
                : { ok: true, toolId: 'x', result: JSON.stringify({ ok: true }) }
        }
        throw new Error(`未预期的通道：${channel}`)
    }
    return { invoke, calls }
}

/** 收集事件 */
function collectEvents(): { events: LlmAiAgentEvent[]; onEvent: (event: LlmAiAgentEvent) => void } {
    const events: LlmAiAgentEvent[] = []
    return { events, onEvent: (event) => events.push(event) }
}

/** MCP 工具描述（与面板从 CLIENT_LIST 装配的形态一致） */
function mcpTool(name: string, serverId = 'srv-1'): AiToolDefinitionLite {
    return {
        name: `mcp:${serverId}:${name}`,
        description: `MCP 工具 ${name}`,
        parameters: {
            type: 'object',
            properties: { query: { type: 'string', description: '查询' } },
            required: ['query']
        }
    }
}

afterEach(() => {
    setLlmAiAgentRuntimeHooks({})
})

describe('Agent Loop Wave 3：MCP 动态工具', () => {
    it('auto 权限（trustReadonly）：直接调用 AI.EXECUTE_TOOL，无需确认', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [
                        {
                            id: 'call-1',
                            name: 'mcp:srv-1:search',
                            arguments: '{"query":"x"}'
                        }
                    ]
                },
                { ok: true, content: '已查阅', model: 'm', supportsTools: true }
            ],
            executeTool: () => ({ ok: true, toolId: 'mcp:srv-1:search', result: '{"ok":true}' })
        })
        const requestExternalToolConfirm = vi.fn(async () => true)
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            mcpTools: [mcpTool('search')],
            mcpToolPermissions: { 'mcp:srv-1:search': 'auto' },
            requestExternalToolConfirm
        })
        expect(result).toMatchObject({ ok: true, content: '已查阅', stoppedReason: 'done' })
        expect(requestExternalToolConfirm).not.toHaveBeenCalled()
        const executeCall = calls.find((call) => call.channel === IPC.AI.EXECUTE_TOOL)!
        expect(executeCall.payload).toMatchObject({
            toolId: 'mcp:srv-1:search',
            input: { query: 'x' }
        })
        expect(executeCall.payload.approved).toBeUndefined()
        const trace = events.find(
            (event) => event.type === 'tool-call-start' && event.toolId === 'mcp:srv-1:search'
        )
        expect(trace && trace.type === 'tool-call-start' ? trace.permission : null).toBe('auto')
    })

    it('approval 权限：确认框详情含服务器/参数；批准后携带 approved:true', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [
                        { id: 'call-1', name: 'mcp:srv-1:write', arguments: '{"query":"q"}' }
                    ]
                },
                { ok: true, content: '完成', model: 'm', supportsTools: true }
            ],
            executeTool: () => ({ ok: true, toolId: 'mcp:srv-1:write', result: '{"ok":true}' })
        })
        const requests: LlmAiExternalToolConfirmRequest[] = []
        const requestExternalToolConfirm = vi.fn(
            async (request: LlmAiExternalToolConfirmRequest) => {
                requests.push(request)
                return true
            }
        )
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            mcpTools: [mcpTool('write')],
            requestExternalToolConfirm
        })
        expect(result.ok).toBe(true)
        expect(requests).toHaveLength(1)
        expect(requests[0].kind).toBe('mcp')
        expect(requests[0].toolId).toBe('mcp:srv-1:write')
        expect(requests[0].detailLines.join(' ')).toContain('srv-1')
        expect(requests[0].detailLines.join(' ')).toContain('query')
        expect(requests[0].warning.length).toBeGreaterThan(0)
        const executeCall = calls.find((call) => call.channel === IPC.AI.EXECUTE_TOOL)!
        expect(executeCall.payload.approved).toBe(true)
    })

    it('用户拒绝 → 不调用 EXECUTE_TOOL，结果回填 rejected 且循环继续', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [{ id: 'call-1', name: 'mcp:srv-1:write', arguments: '{}' }]
                },
                { ok: true, content: '已取消', model: 'm', supportsTools: true }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            mcpTools: [mcpTool('write')],
            requestExternalToolConfirm: async () => false
        })
        expect(result).toMatchObject({ ok: true, content: '已取消' })
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(false)
        const rejected = events.find(
            (event) => event.type === 'tool-call-result' && event.rejected === true
        )
        expect(rejected).toBeDefined()
    })

    it('缺失外部确认回调 → EXTERNAL_CONFIRM_UNAVAILABLE（安全默认不执行）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [{ id: 'call-1', name: 'mcp:srv-1:write', arguments: '{}' }]
                },
                { ok: true, content: '无法执行', model: 'm', supportsTools: true }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            mcpTools: [mcpTool('write')]
        })
        expect(result.ok).toBe(true)
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(false)
        const failed = events.find(
            (event) =>
                event.type === 'tool-call-result' && event.code === 'EXTERNAL_CONFIRM_UNAVAILABLE'
        )
        expect(failed).toBeDefined()
    })
})

describe('Agent Loop Wave 3：P1 插件文件工具', () => {
    it('审批展示输入/输出路径与口令掩码；批准后渲染层执行器执行并回填', async () => {
        const { invoke } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [
                        {
                            id: 'call-1',
                            name: 'plugin-file.encrypt',
                            arguments: JSON.stringify({
                                path: 'notes/a.md',
                                outputPath: 'notes/a.enc',
                                passphrase: 'secret'
                            })
                        }
                    ]
                },
                { ok: true, content: '已加密', model: 'm', supportsTools: true }
            ]
        })
        const requests: LlmAiExternalToolConfirmRequest[] = []
        const executed: Array<{ toolId: string; input: Record<string, unknown> }> = []
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            requestExternalToolConfirm: async (request) => {
                requests.push(request)
                return true
            },
            pluginFileExecutor: async (call) => {
                executed.push(call)
                return { ok: true, result: JSON.stringify({ ok: true, outputPath: 'notes/a.enc' }) }
            }
        })
        expect(result).toMatchObject({ ok: true, content: '已加密' })
        expect(requests).toHaveLength(1)
        expect(requests[0].kind).toBe('plugin-file')
        expect(requests[0].detailLines.join('\n')).toContain('notes/a.md')
        expect(requests[0].detailLines.join('\n')).toContain('notes/a.enc')
        expect(requests[0].detailLines.join('\n')).toContain('******')
        expect(requests[0].detailLines.join('\n')).not.toContain('secret')
        expect(executed).toHaveLength(1)
        expect(executed[0].toolId).toBe('plugin-file.encrypt')
    })

    it('执行器缺失 → FILE_EXECUTOR_UNAVAILABLE（审批通过也不静默）', async () => {
        const { invoke } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [
                        {
                            id: 'call-1',
                            name: 'plugin-file.image-compress',
                            arguments: JSON.stringify({ path: 'a.png', outputPath: 'b.png' })
                        }
                    ]
                },
                { ok: true, content: '无法处理', model: 'm', supportsTools: true }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            requestExternalToolConfirm: async () => true
        })
        expect(result.ok).toBe(true)
        const failed = events.find(
            (event) =>
                event.type === 'tool-call-result' && event.code === 'FILE_EXECUTOR_UNAVAILABLE'
        )
        expect(failed).toBeDefined()
    })
})

describe('Agent Loop Wave 3：运行期钩子', () => {
    it('面板注入的 MCP 工具目录/权限/确认/文件执行器在 options 缺省时生效', async () => {
        setLlmAiAgentRuntimeHooks({
            mcpTools: [mcpTool('search')],
            mcpToolPermissions: { 'mcp:srv-1:search': 'auto' },
            requestExternalToolConfirm: async () => true,
            pluginFileExecutor: async () => ({ ok: true, result: '{"ok":true}' })
        })
        expect(getLlmAiAgentRuntimeHooks().mcpTools).toHaveLength(1)
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [{ id: 'c1', name: 'mcp:srv-1:search', arguments: '{"query":"x"}' }]
                },
                { ok: true, content: '好', model: 'm', supportsTools: true }
            ]
        })
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke })
        expect(result.ok).toBe(true)
        // 工具列表包含钩子注入的 MCP 工具
        const firstRequest = calls.find((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)!
        const toolNames = (firstRequest.payload.tools as Array<{ name: string }>).map(
            (tool) => tool.name
        )
        expect(toolNames).toContain('mcp:srv-1:search')
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(true)
    })
})

describe('Agent Loop Wave 3：降级建议模式（REQ-AG-06）', () => {
    /** 首轮不支持 tools 的失败结构 */
    const UNSUPPORTED = {
        ok: false,
        supportsTools: false,
        code: 'AI_TOOLS_UNSUPPORTED',
        message: '模型不支持工具调用'
    }

    it('解析→确认→执行→回填→下一轮最终回答', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [
                {
                    ok: true,
                    content:
                        '我建议读取文件：\n```json\n{"tool":"read_file","input":{"path":"wiki/a.md"}}\n```',
                    model: 'm'
                },
                { ok: true, content: '文件内容是……', model: 'm' }
            ],
            executeTool: () => ({
                ok: true,
                toolId: 'read_file',
                result: JSON.stringify({ ok: true, path: 'wiki/a.md', content: '你好' })
            })
        })
        const { events, onEvent } = collectEvents()
        const confirms: LlmAiExternalToolConfirmRequest[] = []
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            requestExternalToolConfirm: async (request) => {
                confirms.push(request)
                return true
            }
        })
        expect(result).toMatchObject({
            ok: true,
            content: '文件内容是……',
            stoppedReason: 'fallback'
        })
        expect(events.some((event) => event.type === 'notice' && event.code === 'fallback')).toBe(
            true
        )
        expect(confirms).toHaveLength(1)
        expect(confirms[0].kind).toBe('suggestion')
        expect(confirms[0].toolId).toBe('read_file')
        const executeCall = calls.find((call) => call.channel === IPC.AI.EXECUTE_TOOL)!
        expect(executeCall.payload.toolId).toBe('read_file')
        const chatCalls = calls.filter((call) => call.channel === IPC.AI.CHAT)
        expect(chatCalls).toHaveLength(2)
        // 第二轮消息包含工具结果回填（user 角色）+ 系统提示
        const secondMessages = chatCalls[1].payload.messages as Array<{
            role: string
            content: string
        }>
        const readFileLabel = t('editorUi.aiAgent.tools.read_file.name')
        expect(secondMessages[0].role).toBe('system')
        expect(secondMessages[0].content).toContain('建议模式')
        expect(
            secondMessages.some(
                (message) =>
                    message.role === 'user' &&
                    message.content.includes(`工具 ${readFileLabel} 执行结果`) &&
                    message.content.includes('你好')
            )
        ).toBe(true)
        // 轨迹事件包含建议调用
        expect(
            events.some((event) => event.type === 'tool-call-start' && event.toolId === 'read_file')
        ).toBe(true)
    })

    it('用户拒绝建议 → 不执行工具，回填拒绝提示后下一轮回答', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [
                {
                    ok: true,
                    content: '```json\n{"tool":"read_file","input":{"path":"a.md"}}\n```',
                    model: 'm'
                },
                { ok: true, content: '好的，不读取了', model: 'm' }
            ]
        })
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            requestExternalToolConfirm: async () => false
        })
        expect(result).toMatchObject({ ok: true, content: '好的，不读取了' })
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(false)
        const chatCalls = calls.filter((call) => call.channel === IPC.AI.CHAT)
        const secondMessages = chatCalls[1].payload.messages as Array<{
            role: string
            content: string
        }>
        expect(
            secondMessages.some(
                (message) => message.role === 'user' && message.content.includes('用户拒绝执行工具')
            )
        ).toBe(true)
    })

    it('解析失败（无工具调用）→ 作为普通回复展示', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [{ ok: true, content: '这是一段普通回答', model: 'm' }]
        })
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke })
        expect(result).toMatchObject({ ok: true, content: '这是一段普通回答' })
        expect(calls.filter((call) => call.channel === IPC.AI.CHAT)).toHaveLength(1)
    })

    it('建议未知工具 → 回填提示，继续下一轮', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [
                {
                    ok: true,
                    content: '```json\n{"tool":"delete_everything","input":{}}\n```',
                    model: 'm'
                },
                { ok: true, content: '抱歉，换个方式回答', model: 'm' }
            ]
        })
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            requestExternalToolConfirm: async () => true
        })
        expect(result).toMatchObject({ ok: true, content: '抱歉，换个方式回答' })
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(false)
        const chatCalls = calls.filter((call) => call.channel === IPC.AI.CHAT)
        const secondMessages = chatCalls[1].payload.messages as Array<{
            role: string
            content: string
        }>
        expect(
            secondMessages.some(
                (message) =>
                    message.role === 'user' && message.content.includes('delete_everything')
            )
        ).toBe(true)
    })

    it('轮次上限：每轮都建议工具 → 3 轮后停止（step-limit + fallbackRoundsLimit）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [
                {
                    ok: true,
                    content: '```json\n{"tool":"read_file","input":{"path":"a.md"}}\n```',
                    model: 'm'
                },
                {
                    ok: true,
                    content: '```json\n{"tool":"read_file","input":{"path":"b.md"}}\n```',
                    model: 'm'
                },
                {
                    ok: true,
                    content: '```json\n{"tool":"read_file","input":{"path":"c.md"}}\n```',
                    model: 'm'
                }
            ],
            executeTool: (payload) => ({
                ok: true,
                toolId: String(payload.toolId),
                result: '{}'
            })
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            requestExternalToolConfirm: async () => true
        })
        expect(result.stoppedReason).toBe('step-limit')
        expect(calls.filter((call) => call.channel === IPC.AI.CHAT)).toHaveLength(3)
        expect(events.some((event) => event.type === 'notice' && event.code === 'step-limit')).toBe(
            true
        )
        const noticeText = events
            .filter((event) => event.type === 'notice')
            .map((event) => (event.type === 'notice' ? event.message : ''))
            .join('\n')
        expect(noticeText).toContain(t('editorUi.aiAgent.notice.fallbackRoundsLimit', { max: 3 }))
    })

    it('建议写工具：建议确认后仍走写审批矩阵（approved:true）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [
                {
                    ok: true,
                    content:
                        '```json\n{"tool":"write_file","input":{"path":"wiki/a.md","content":"# A"}}\n```',
                    model: 'm'
                },
                { ok: true, content: '已写入', model: 'm' }
            ],
            executeTool: () => ({ ok: true, toolId: 'write_file', result: '{"ok":true}' })
        })
        const approval = vi.fn(async () => 'approved' as const)
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            requestExternalToolConfirm: async () => true,
            requestToolApproval: approval
        })
        expect(result).toMatchObject({ ok: true, content: '已写入' })
        expect(approval).toHaveBeenCalledTimes(1)
        const executeCalls = calls.filter((call) => call.channel === IPC.AI.EXECUTE_TOOL)
        const writeCall = executeCalls.find((call) => call.payload.toolId === 'write_file')
        expect(writeCall).toBeDefined()
        expect(writeCall?.payload.approved).toBe(true)
    })

    it('缺失建议确认回调 → 按拒绝处理（不执行）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [UNSUPPORTED],
            chat: [
                {
                    ok: true,
                    content: '```json\n{"tool":"read_file","input":{"path":"a.md"}}\n```',
                    model: 'm'
                },
                { ok: true, content: '直接回答', model: 'm' }
            ]
        })
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke })
        expect(result).toMatchObject({ ok: true, content: '直接回答' })
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(false)
    })
})

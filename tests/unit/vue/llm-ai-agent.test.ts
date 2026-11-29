/**
 * 1.5.8 Wave 1：渲染层 Agent Loop 单测（`src/renderer/src/components/llm-wiki/llm-ai-agent.ts`）
 *
 * 覆盖：
 * 1. 多轮：CHAT_WITH_TOOLS 返回 toolCalls → EXECUTE_TOOL 执行 → tool 结果回填 → 下一轮
 *    返回最终文本；断言事件序列与二次请求消息结构（assistant.toolCalls + role:tool）；
 * 2. 首轮即返回文本（无工具调用）→ done；
 * 3. 8 步上限（注入 maxSteps 缩小）→ step-limit 提示 + done；
 * 4. 单步超时（可注入计时器手动触发）→ timeout；总超时检查；
 * 5. 取消：运行中 abort → canceled；已 abort 的信号 → 立即 canceled 且不发起请求；
 * 6. 重复调用检测：同工具同参数第 3 次 → duplicate 中止（前两次已执行）；
 * 7. 不支持 tools（supportsTools=false）→ 自动降级 AI.CHAT 并返回内容（notice.fallback）；
 * 8. 结构化失败 → error/done 事件 + 可读 error；工具失败结果回填模型后仍可继续；
 * 9. 工具描述构造（10 个只读工具 i18n 描述 + schema）与参数解析/摘要辅助函数。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    buildReadToolDefinitions,
    buildToolCallKey,
    parseToolCallArguments,
    runAgentLoop,
    summarizeText,
    type LlmAiAgentEvent,
    type LlmAiInvoke,
    type LlmAiAgentTimers
} from '../../../src/renderer/src/components/llm-wiki/llm-ai-agent'
import { IPC } from '../../../src/shared/ipc-channels'
import { AI_READ_TOOLS } from '../../../src/shared/constants/ai-tools'
import { t } from '../../../src/renderer/src/common/i18n'

/** 一条用户消息 */
const USER_MESSAGES = [{ id: 'm1', role: 'user' as const, content: '帮我看看工作区' }]

/** 构造脚本化 invoke：按通道返回队列中的响应，并记录全部请求 */
function makeInvoke(script: {
    chatWithTools?: unknown[]
    executeTool?: unknown[]
    chat?: unknown[]
}): {
    invoke: LlmAiInvoke
    calls: Array<{ channel: string; payload: Record<string, unknown> }>
} {
    const calls: Array<{ channel: string; payload: Record<string, unknown> }> = []
    const chatWithTools = [...(script.chatWithTools ?? [])]
    const executeTool = [...(script.executeTool ?? [])]
    const chat = [...(script.chat ?? [])]
    const invoke: LlmAiInvoke = async (channel, ...args) => {
        calls.push({ channel, payload: (args[0] ?? {}) as Record<string, unknown> })
        if (channel === IPC.AI.CHAT_WITH_TOOLS) {
            if (chatWithTools.length === 0) {
                throw new Error('chatWithTools 脚本已耗尽')
            }
            return chatWithTools.shift()
        }
        if (channel === IPC.AI.EXECUTE_TOOL) {
            if (executeTool.length === 0) {
                throw new Error('executeTool 脚本已耗尽')
            }
            return executeTool.shift()
        }
        if (channel === IPC.AI.CHAT) {
            if (chat.length === 0) {
                throw new Error('chat 脚本已耗尽')
            }
            return chat.shift()
        }
        throw new Error(`未预期的通道：${channel}`)
    }
    return { invoke, calls }
}

/** 可手动触发的计时器（模拟指定毫秒后超时） */
function makeManualTimers(): {
    timers: LlmAiAgentTimers
    fireAll: () => void
    clearCount: () => number
} {
    const pending = new Map<number, () => void>()
    let seq = 0
    let cleared = 0
    const timers: LlmAiAgentTimers = {
        setTimeout: (handler) => {
            seq += 1
            pending.set(seq, handler)
            return seq
        },
        clearTimeout: (handle) => {
            cleared += 1
            pending.delete(handle as number)
        }
    }
    return {
        timers,
        fireAll: () => {
            const handlers = [...pending.values()]
            pending.clear()
            handlers.forEach((handler) => handler())
        },
        clearCount: () => cleared
    }
}

/** 收集事件（按顺序） */
function collectEvents() {
    const events: LlmAiAgentEvent[] = []
    return { events, onEvent: (event: LlmAiAgentEvent) => events.push(event) }
}

/** 构造成功的 CHAT_WITH_TOOLS 响应（带一个工具调用） */
function chatWithToolCall(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        ok: true,
        content: '',
        model: 'qwen2.5',
        supportsTools: true,
        toolCalls: [{ id: 'call-1', name: 'read_file', arguments: '{"path":"notes/a.md"}' }],
        ...overrides
    }
}

describe('Agent Loop：多轮工具调用', () => {
    it('toolCalls → 执行 → 回填 → 下一轮最终文本；事件序列完整', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                chatWithToolCall(),
                { ok: true, content: '已经读取完毕', model: 'qwen2.5', supportsTools: true }
            ],
            executeTool: [{ ok: true, toolId: 'read_file', result: '{"ok":true,"content":"正文"}' }]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })

        expect(result).toMatchObject({
            ok: true,
            content: '已经读取完毕',
            stoppedReason: 'done',
            steps: 2,
            toolsCalled: 1
        })
        expect(events.map((event) => event.type)).toEqual([
            'step',
            'tool-call-start',
            'tool-call-result',
            'step',
            'done'
        ])
        const start = events[1]
        expect(start).toMatchObject({
            toolId: 'read_file',
            toolName: t('editorUi.aiAgent.tools.read_file.name'),
            toolCallId: 'call-1'
        })
        const toolResult = events[2]
        expect(toolResult).toMatchObject({ ok: true, step: 1 })
        // 二次 CHAT_WITH_TOOLS 请求：assistant.toolCalls + role:tool 回填
        const secondRequest = calls.filter((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)[1]
            .payload
        const messages = secondRequest.messages as Array<Record<string, unknown>>
        expect(messages[1]).toMatchObject({ role: 'assistant', toolCalls: expect.any(Array) })
        expect(messages[2]).toMatchObject({
            role: 'tool',
            content: '{"ok":true,"content":"正文"}',
            toolCallId: 'call-1',
            toolName: 'read_file'
        })
        // 工具执行请求：toolId + JSON 解析后的 input
        const executeRequest = calls.find((call) => call.channel === IPC.AI.EXECUTE_TOOL)!
        expect(executeRequest.payload).toMatchObject({
            toolId: 'read_file',
            input: { path: 'notes/a.md' }
        })
    })

    it('首轮直接返回文本（无工具调用）→ done，不调用 EXECUTE_TOOL', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                { ok: true, content: '直接回答', model: 'qwen2.5', supportsTools: true }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })
        expect(result).toMatchObject({ ok: true, content: '直接回答', steps: 1, toolsCalled: 0 })
        expect(calls.some((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toBe(false)
        expect(events.map((event) => event.type)).toEqual(['step', 'done'])
    })

    it('渲染层注入 tools 时按注入定义调用（单测可裁剪工具集）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [{ ok: true, content: 'ok', model: 'm', supportsTools: true }]
        })
        const tools = [
            {
                name: 'read_file',
                description: '读文件',
                parameters: { type: 'object' as const, properties: {}, required: ['path'] }
            }
        ]
        await runAgentLoop({ messages: USER_MESSAGES, invoke, tools })
        const request = calls[0].payload
        expect(request.tools).toEqual(tools)
    })

    it('同轮同时返回文本与 toolCalls：文本保留在 assistant 消息中（不丢模型输出）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                chatWithToolCall({ content: '我先读取文件' }),
                { ok: true, content: '最终回答', model: 'qwen2.5', supportsTools: true }
            ],
            executeTool: [{ ok: true, toolId: 'read_file', result: '内容' }]
        })
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke })
        expect(result).toMatchObject({ ok: true, content: '最终回答' })
        const secondRequest = calls.filter((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)[1]
            .payload
        const assistantMessage = (secondRequest.messages as Array<Record<string, unknown>>).find(
            (message) => message.role === 'assistant'
        )
        expect(assistantMessage).toMatchObject({
            role: 'assistant',
            content: '我先读取文件'
        })
    })

    it('模型调用未登记工具 → 以原名展示 + 执行失败回填后继续', async () => {
        const { invoke } = makeInvoke({
            chatWithTools: [
                {
                    ok: true,
                    content: '',
                    model: 'm',
                    supportsTools: true,
                    toolCalls: [{ id: 'x', name: 'not_a_real_tool', arguments: '{}' }]
                },
                { ok: true, content: '已重试', model: 'm', supportsTools: true }
            ],
            executeTool: [
                {
                    ok: false,
                    toolId: 'not_a_real_tool',
                    code: 'UNKNOWN_TOOL',
                    error: '未知工具：not_a_real_tool'
                }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })
        expect(result).toMatchObject({ ok: true, content: '已重试', toolsCalled: 1 })
        const start = events.find((event) => event.type === 'tool-call-start')
        expect(start).toMatchObject({ toolName: 'not_a_real_tool', toolId: 'not_a_real_tool' })
    })
})

describe('Agent Loop：步数上限 / 超时 / 取消', () => {
    it('达到步数上限 → step-limit 提示 + done（不再发起下一轮模型请求）', async () => {
        const { invoke, calls } = makeInvoke({
            // 每一步都要求再次调用工具；maxSteps=2 → 第 2 步执行后检查上限停止
            chatWithTools: [chatWithToolCall(), chatWithToolCall()],
            executeTool: [
                { ok: true, toolId: 'read_file', result: '{"ok":true}' },
                { ok: true, toolId: 'read_file', result: '{"ok":true}' }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            maxSteps: 2,
            onEvent
        })
        expect(result).toMatchObject({
            ok: false,
            stoppedReason: 'step-limit',
            steps: 2,
            toolsCalled: 2
        })
        const notice = events.find((event) => event.type === 'notice')
        expect(notice).toMatchObject({ code: 'step-limit' })
        expect(calls.filter((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)).toHaveLength(2)
    })

    it('单步超时（注入计时器触发）→ timeout 提示 + done', async () => {
        const manual = makeManualTimers()
        const neverResolves: LlmAiInvoke = () => new Promise(() => undefined)
        const { events, onEvent } = collectEvents()
        const runPromise = runAgentLoop({
            messages: USER_MESSAGES,
            invoke: neverResolves,
            onEvent,
            timers: manual.timers
        })
        // 等待首轮 CHAT_WITH_TOOLS 进入等待后触发计时器
        await Promise.resolve()
        await Promise.resolve()
        manual.fireAll()
        const result = await runPromise
        expect(result).toMatchObject({ ok: false, stoppedReason: 'timeout', steps: 1 })
        expect(events.some((event) => event.type === 'notice' && event.code === 'timeout')).toBe(
            true
        )
        // 超时后必须清理计时器监听（无句柄泄漏）
        expect(manual.clearCount()).toBeGreaterThan(0)
    })

    it('已中止的信号 → 立即 canceled 提示且不发起任何请求', async () => {
        const invoke = vi.fn<LlmAiInvoke>()
        const controller = new AbortController()
        controller.abort()
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            signal: controller.signal,
            onEvent
        })
        expect(result).toMatchObject({ ok: false, stoppedReason: 'canceled', content: '' })
        expect(invoke).not.toHaveBeenCalled()
        expect(events.some((event) => event.type === 'notice' && event.code === 'canceled')).toBe(
            true
        )
    })

    it('运行中取消 → canceled + 运行中轨迹在面板侧可标记停止（事件含 done canceled）', async () => {
        const controller = new AbortController()
        const releaseRef: { fn: ((value: unknown) => void) | null } = { fn: null }
        const invoke: LlmAiInvoke = () =>
            new Promise((resolve) => {
                releaseRef.fn = resolve
            })
        const { events, onEvent } = collectEvents()
        const runPromise = runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            signal: controller.signal,
            onEvent
        })
        await Promise.resolve()
        await Promise.resolve()
        controller.abort()
        ;(releaseRef.fn as ((value: unknown) => void) | null)?.({
            ok: true,
            content: '迟到回复',
            model: 'm',
            supportsTools: true
        })
        const result = await runPromise
        expect(result).toMatchObject({ stoppedReason: 'canceled' })
        const done = events.find((event) => event.type === 'done')
        expect(done).toMatchObject({ stoppedReason: 'canceled' })
    })

    it('总超时：步与步之间超过总时限 → timeout（不再发起下一轮模型请求）', async () => {
        let nowCalls = 0
        const now = (): number => {
            nowCalls += 1
            // 第 1 次（计算 deadline）与第 2 次（首轮循环检查）返回 0；之后模拟已超过总时限
            return nowCalls <= 2 ? 0 : 100_000
        }
        const { invoke, calls } = makeInvoke({
            chatWithTools: [chatWithToolCall()],
            executeTool: [{ ok: true, toolId: 'read_file', result: '内容' }]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            now,
            totalTimeoutMs: 1_000
        })
        expect(result).toMatchObject({ ok: false, stoppedReason: 'timeout', steps: 1 })
        expect(events.some((event) => event.type === 'notice' && event.code === 'timeout')).toBe(
            true
        )
        expect(calls.filter((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)).toHaveLength(1)
    })

    it('工具执行超时（注入计时器）→ timeout 且不再进入下一轮模型请求', async () => {
        const manual = makeManualTimers()
        const calls: Array<{ channel: string; payload: Record<string, unknown> }> = []
        const invoke: LlmAiInvoke = async (channel, ...args) => {
            calls.push({ channel, payload: (args[0] ?? {}) as Record<string, unknown> })
            if (channel === IPC.AI.CHAT_WITH_TOOLS) {
                return chatWithToolCall()
            }
            // EXECUTE_TOOL 永不返回 → 单步超时
            return new Promise(() => undefined)
        }
        const { events, onEvent } = collectEvents()
        const runPromise = runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            timers: manual.timers
        })
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
        manual.fireAll()
        const result = await runPromise
        expect(result).toMatchObject({ ok: false, stoppedReason: 'timeout', toolsCalled: 0 })
        expect(events.some((event) => event.type === 'tool-call-start')).toBe(true)
        expect(calls.filter((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)).toHaveLength(1)
    })

    it('工具执行期间取消 → canceled（运行中工具不会阻塞停止）', async () => {
        const controller = new AbortController()
        const invoke: LlmAiInvoke = async (channel) => {
            if (channel === IPC.AI.CHAT_WITH_TOOLS) {
                return chatWithToolCall()
            }
            return new Promise(() => undefined)
        }
        const runPromise = runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            signal: controller.signal
        })
        await Promise.resolve()
        await Promise.resolve()
        await Promise.resolve()
        controller.abort()
        const result = await runPromise
        expect(result).toMatchObject({ stoppedReason: 'canceled' })
    })
})

describe('Agent Loop：重复调用与降级/错误', () => {
    it('同工具同参数第 3 次 → duplicate 中止（前两次已执行）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [chatWithToolCall(), chatWithToolCall(), chatWithToolCall()],
            executeTool: [
                { ok: true, toolId: 'read_file', result: 'r1' },
                { ok: true, toolId: 'read_file', result: 'r2' }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })
        expect(result).toMatchObject({ ok: false, stoppedReason: 'duplicate', toolsCalled: 2 })
        expect(events.some((event) => event.type === 'notice' && event.code === 'duplicate')).toBe(
            true
        )
        expect(calls.filter((call) => call.channel === IPC.AI.EXECUTE_TOOL)).toHaveLength(2)
    })

    it('参数键顺序不同视为同一次调用（稳定序列化键）', () => {
        expect(buildToolCallKey('read_file', '{"path":"a","x":1}')).toBe(
            buildToolCallKey('read_file', '{"x":1,"path":"a"}')
        )
        expect(buildToolCallKey('read_file', '{"path":"a"}')).not.toBe(
            buildToolCallKey('read_file', '{"path":"b"}')
        )
        expect(buildToolCallKey('read_file', 'not-json')).toBe(
            buildToolCallKey('read_file', 'not-json')
        )
    })

    it('supportsTools=false → 降级 AI.CHAT 并返回内容（fallback notice + done fallback）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                {
                    ok: false,
                    supportsTools: false,
                    code: 'AI_TOOLS_UNSUPPORTED',
                    message: '模型不支持工具调用'
                }
            ],
            chat: [{ ok: true, content: '降级后的回答', model: 'qwen2.5' }]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({
            messages: USER_MESSAGES,
            invoke,
            onEvent,
            context: { documentPath: 'C:\\workspace\\notes\\a.md' }
        })
        expect(result).toMatchObject({
            ok: true,
            content: '降级后的回答',
            stoppedReason: 'fallback'
        })
        expect(events.some((event) => event.type === 'notice' && event.code === 'fallback')).toBe(
            true
        )
        const chatCall = calls.find((call) => call.channel === IPC.AI.CHAT)!
        const messages = chatCall.payload.messages as Array<{ role: string }>
        expect(
            messages.every((message) => message.role === 'user' || message.role === 'assistant')
        ).toBe(true)
        // 降级只把文件名作为上下文标题，不发送绝对路径
        expect(JSON.stringify(chatCall.payload.context)).not.toContain('C:\\\\workspace')
        expect(JSON.stringify(chatCall.payload.context)).toContain('a.md')
    })

    it('降级后普通对话也失败 → error（不阻塞在错误状态）', async () => {
        const { invoke } = makeInvoke({
            chatWithTools: [
                { ok: false, supportsTools: false, code: 'AI_TOOLS_UNSUPPORTED', message: '不支持' }
            ],
            chat: [{ ok: false, code: 'AI_HTTP_ERROR', message: '服务不可用' }]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })
        expect(result).toMatchObject({ ok: false, stoppedReason: 'error', error: '服务不可用' })
        expect(events.some((event) => event.type === 'notice' && event.code === 'fallback')).toBe(
            true
        )
    })

    it('降级普通对话返回空内容 → error（AI 未返回内容提示）', async () => {
        const { invoke } = makeInvoke({
            chatWithTools: [
                { ok: false, supportsTools: false, code: 'AI_TOOLS_UNSUPPORTED', message: '不支持' }
            ],
            chat: [{ ok: true, content: '   ', model: 'qwen2.5' }]
        })
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke })
        expect(result).toMatchObject({
            ok: false,
            stoppedReason: 'error',
            error: t('editorUi.aiAgent.error.noContent')
        })
    })

    it('结构化失败（非不支持 tools）→ error 事件 + done error + 可读原因', async () => {
        const { invoke } = makeInvoke({
            chatWithTools: [{ ok: false, code: 'AI_HTTP_ERROR', message: '服务不可用' }]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })
        expect(result).toMatchObject({
            ok: false,
            content: '',
            stoppedReason: 'error',
            error: '服务不可用'
        })
        expect(events.some((event) => event.type === 'error')).toBe(true)
        expect(events.filter((event) => event.type === 'done')).toHaveLength(1)
    })

    it('工具执行失败以错误结果回填模型，循环可继续并最终完成', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                chatWithToolCall(),
                { ok: true, content: '换一种方式回答', model: 'qwen2.5', supportsTools: true }
            ],
            executeTool: [
                { ok: false, toolId: 'read_file', code: 'NOT_FOUND', error: '文件不存在' }
            ]
        })
        const { events, onEvent } = collectEvents()
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke, onEvent })
        expect(result).toMatchObject({ ok: true, content: '换一种方式回答', toolsCalled: 1 })
        const failed = events.find(
            (event) => event.type === 'tool-call-result' && event.ok === false
        )
        expect(failed).toMatchObject({ code: 'NOT_FOUND' })
        const secondRequest = calls.filter((call) => call.channel === IPC.AI.CHAT_WITH_TOOLS)[1]
            .payload
        const messages = secondRequest.messages as Array<{ role: string; content: string }>
        const toolMessage = messages.find((message) => message.role === 'tool')
        expect(toolMessage?.content).toContain('NOT_FOUND')
    })

    it('非法 JSON 工具参数 → 以空对象执行（由主进程 schema 校验返回错误）', async () => {
        const { invoke, calls } = makeInvoke({
            chatWithTools: [
                chatWithToolCall({
                    toolCalls: [{ id: 'call-x', name: 'read_file', arguments: 'not-json' }]
                }),
                { ok: true, content: '完成', model: 'qwen2.5', supportsTools: true }
            ],
            executeTool: [
                { ok: false, toolId: 'read_file', code: 'INVALID_INPUT', error: '参数非法' }
            ]
        })
        const result = await runAgentLoop({ messages: USER_MESSAGES, invoke })
        expect(result.ok).toBe(true)
        const executeCall = calls.find((call) => call.channel === IPC.AI.EXECUTE_TOOL)!
        expect(executeCall.payload.input).toEqual({})
    })

    it('无可用 invoke（未注入且无 preload 桥）→ error（环境不可用）', async () => {
        const result = await runAgentLoop({ messages: USER_MESSAGES })
        expect(result.ok).toBe(false)
        expect(result.stoppedReason).toBe('error')
        expect(result.error).toBe(t('editorUi.llmWikiPanel.aiUnavailable'))
    })
})

describe('Agent Loop：工具描述与参数辅助', () => {
    it('buildReadToolDefinitions 按注册表生成 10 个工具描述（i18n 已解析 + schema）', () => {
        const tools = buildReadToolDefinitions()
        expect(tools).toHaveLength(10)
        expect(tools.map((tool) => tool.name)).toEqual(AI_READ_TOOLS.map((tool) => tool.id))
        for (const tool of tools) {
            expect(tool.description.length).toBeGreaterThan(0)
            expect(tool.description).not.toContain('editorUi.aiAgent')
            expect(tool.parameters.type).toBe('object')
        }
        const readFile = tools.find((tool) => tool.name === 'read_file')!
        expect(readFile.parameters.required).toEqual(['path'])
        expect(readFile.parameters.properties.path).toMatchObject({
            type: 'string',
            maxLength: 4096
        })
        expect(String(readFile.parameters.properties.path.description)).toContain('相对路径')
    })

    it('parseToolCallArguments：对象/空串/非法 JSON/数组', () => {
        expect(parseToolCallArguments('{"a":1}')).toEqual({ a: 1 })
        expect(parseToolCallArguments('')).toEqual({})
        expect(parseToolCallArguments('not-json')).toBeNull()
        expect(parseToolCallArguments('[1,2]')).toBeNull()
    })

    it('summarizeText：压缩空白 + 截断', () => {
        expect(summarizeText('  a \n b  ')).toBe('a b')
        const long = summarizeText('x'.repeat(200), 20)
        expect(long.endsWith('…')).toBe(true)
        expect(long.length).toBe(21)
    })
})

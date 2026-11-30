/**
 * 1.5.8 Wave 2：AI 执行类工具「用户可见终端」执行器单测
 * （`components/terminal/ai-terminal-exec.ts` + `terminal-session-bridge.ts`）
 *
 * 覆盖（注入可见会话/ipc/计时器，不启动真实 pty/Electron）：
 * 1. 打开终端面板 → 等待可见会话 → 写入命令（命令 + 回车）；
 * 2. 累积 `TERMINAL.DATA` 输出（按会话 id 过滤），输出空闲 800ms 收敛并清洗 ANSI；
 * 3. pty 退出（`TERMINAL.EXIT`）立即收敛；总超时 30s 收敛；
 * 4. 失败路径：命令非法 / 会话不可用 / IPC 不可用 / 写入失败；
 * 5. 事件监听与计时器在结束后成对清理（不常驻订阅）；
 * 6. 会话桥：登记/等待/注销/超时/测试重置。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    runTerminalCommand,
    sanitizeTerminalOutput,
    type TerminalExecIpcLike
} from '../../../../src/renderer/src/components/terminal/ai-terminal-exec'
import {
    getActiveTerminalSession,
    registerActiveTerminalSession,
    resetTerminalSessionBridgeForTesting,
    unregisterActiveTerminalSession,
    waitForActiveTerminalSession,
    type ActiveTerminalSessionHandle
} from '../../../../src/renderer/src/components/terminal/terminal-session-bridge'
import { IPC } from '../../../../src/shared/ipc-channels'

/** 构造受限 ipcRenderer 替身（记录监听并在测试中手动触发事件） */
function makeIpc(): {
    ipc: TerminalExecIpcLike
    emit: (channel: string, payload: unknown) => void
    listenerCount: () => number
} {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
    const ipc: TerminalExecIpcLike = {
        on: vi.fn((channel: string, listener: (...args: unknown[]) => void) => {
            const set = listeners.get(channel) ?? new Set()
            set.add(listener)
            listeners.set(channel, set)
        }),
        removeListener: vi.fn((channel: string, listener: (...args: unknown[]) => void) => {
            listeners.get(channel)?.delete(listener)
        })
    }
    return {
        ipc,
        emit: (channel, payload) => {
            for (const listener of listeners.get(channel) ?? []) {
                listener({}, payload)
            }
        },
        listenerCount: () => {
            let total = 0
            for (const set of listeners.values()) {
                total += set.size
            }
            return total
        }
    }
}

/** 构造可见终端会话替身 */
function makeSession(writeResult = true): {
    session: ActiveTerminalSessionHandle
    write: ReturnType<typeof vi.fn>
} {
    const write = vi.fn(async () => writeResult)
    return { session: { id: 'session-1', write }, write }
}

/** 真实计时器包装（配合 vi.useFakeTimers 控制） */
const timers = {
    setTimeout: (handler: () => void, ms: number): unknown => setTimeout(handler, ms),
    clearTimeout: (handle: unknown): void => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

/** 等待微任务队列排空（写入 Promise 的 then 链） */
async function flushMicrotasks(times = 4): Promise<void> {
    for (let index = 0; index < times; index += 1) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    vi.useFakeTimers()
    resetTerminalSessionBridgeForTesting()
})

afterEach(() => {
    vi.useRealTimers()
    resetTerminalSessionBridgeForTesting()
})

describe('ai-terminal-exec：成功路径', () => {
    it('打开面板 → 复用可见会话 → 写入命令并累积输出（ANSI 清洗、空闲收敛）', async () => {
        const openPanel = vi.fn()
        const { session, write } = makeSession()
        const { ipc, emit, listenerCount } = makeIpc()
        const promise = runTerminalCommand('echo hello', {
            openPanel,
            waitSession: async () => session,
            getIpc: () => ipc,
            timers
        })
        await flushMicrotasks()
        expect(openPanel).toHaveBeenCalledTimes(1)
        // 命令 + 回车写入可见会话
        expect(write).toHaveBeenCalledWith('echo hello\r')
        // 其他会话输出被忽略
        emit(IPC.TERMINAL.DATA, { id: 'other-session', data: '忽略' })
        emit(IPC.TERMINAL.DATA, { id: 'session-1', data: '\u001b[31mhello\u001b[0m\r\n' })
        emit(IPC.TERMINAL.DATA, { id: 'session-1', data: 'world\r\n' })
        vi.advanceTimersByTime(800)
        const result = await promise
        expect(result.ok).toBe(true)
        expect(result.output).toBe('hello\nworld\n')
        // 监听与计时器成对清理
        expect(listenerCount()).toBe(0)
    })

    it('pty 退出（TERMINAL.EXIT）立即收敛，不再等待空闲计时', async () => {
        const { session } = makeSession()
        const { ipc, emit } = makeIpc()
        const promise = runTerminalCommand('dir', {
            openPanel: vi.fn(),
            waitSession: async () => session,
            getIpc: () => ipc,
            timers
        })
        await flushMicrotasks()
        emit(IPC.TERMINAL.DATA, { id: 'session-1', data: 'output' })
        emit(IPC.TERMINAL.EXIT, { id: 'session-1', exitCode: 0 })
        const result = await promise
        expect(result).toMatchObject({ ok: true, output: 'output' })
    })

    it('总超时（30s）收敛并返回已捕获输出', async () => {
        const { session } = makeSession()
        const { ipc, emit } = makeIpc()
        const promise = runTerminalCommand('ping', {
            openPanel: vi.fn(),
            waitSession: async () => session,
            getIpc: () => ipc,
            timers,
            idleMs: 10_000,
            totalTimeoutMs: 30_000
        })
        await flushMicrotasks()
        emit(IPC.TERMINAL.DATA, { id: 'session-1', data: 'partial' })
        vi.advanceTimersByTime(30_000)
        const result = await promise
        expect(result).toMatchObject({ ok: true, output: 'partial' })
    })

    it('输出超过 8 KiB 时截断并带提示', async () => {
        const { session } = makeSession()
        const { ipc, emit } = makeIpc()
        const promise = runTerminalCommand('long', {
            openPanel: vi.fn(),
            waitSession: async () => session,
            getIpc: () => ipc,
            timers
        })
        await flushMicrotasks()
        emit(IPC.TERMINAL.DATA, { id: 'session-1', data: 'x'.repeat(9_000) })
        vi.advanceTimersByTime(800)
        const result = await promise
        expect(result.ok).toBe(true)
        expect(String(result.output)).toContain('已截断')
        expect((result.output as string).length).toBeLessThan(9_000)
    })
})

describe('ai-terminal-exec：失败路径', () => {
    it('命令为空/超长 → INVALID_COMMAND（不打开面板）', async () => {
        const openPanel = vi.fn()
        await expect(runTerminalCommand('   ', { openPanel, timers })).resolves.toMatchObject({
            ok: false,
            code: 'INVALID_COMMAND'
        })
        await expect(
            runTerminalCommand('x'.repeat(3_000), { openPanel, timers })
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_COMMAND' })
        expect(openPanel).not.toHaveBeenCalled()
    })

    it('可见终端会话不可用（超时）→ TERMINAL_UNAVAILABLE，不隐形执行', async () => {
        const result = await runTerminalCommand('echo hi', {
            openPanel: vi.fn(),
            waitSession: async () => null,
            timers
        })
        expect(result).toMatchObject({ ok: false, code: 'TERMINAL_UNAVAILABLE' })
    })

    it('IPC 不可用 → IPC_UNAVAILABLE；写入失败 → TERMINAL_WRITE_FAILED', async () => {
        const { session } = makeSession()
        const withoutIpc = await runTerminalCommand('echo hi', {
            openPanel: vi.fn(),
            waitSession: async () => session,
            getIpc: () => null,
            timers
        })
        expect(withoutIpc).toMatchObject({ ok: false, code: 'IPC_UNAVAILABLE' })

        const failed = makeSession(false)
        const { ipc } = makeIpc()
        const writeFailed = runTerminalCommand('echo hi', {
            openPanel: vi.fn(),
            waitSession: async () => failed.session,
            getIpc: () => ipc,
            timers
        })
        await flushMicrotasks()
        await expect(writeFailed).resolves.toMatchObject({
            ok: false,
            code: 'TERMINAL_WRITE_FAILED'
        })
    })
})

describe('ai-terminal-exec：输出清洗', () => {
    it('sanitizeTerminalOutput：去 ANSI 颜色/OSC、CRLF 归一、去行尾空白', () => {
        expect(sanitizeTerminalOutput('\u001b[31mred\u001b[0m\r\n')).toBe('red\n')
        expect(sanitizeTerminalOutput('a\r\nb\rc')).toBe('a\nb\nc')
        expect(sanitizeTerminalOutput('trailing   \nnext\t')).toBe('trailing\nnext')
        expect(sanitizeTerminalOutput('\u001b]0;title\u0007text')).toBe('text')
    })
})

describe('terminal-session-bridge：可见会话登记', () => {
    it('登记后可立即取到；注销仅匹配 id；测试重置清空', () => {
        const { session } = makeSession()
        expect(getActiveTerminalSession()).toBeNull()
        registerActiveTerminalSession(session)
        expect(getActiveTerminalSession()).toBe(session)
        // 不匹配的 id 不注销
        unregisterActiveTerminalSession('other')
        expect(getActiveTerminalSession()).toBe(session)
        unregisterActiveTerminalSession('session-1')
        expect(getActiveTerminalSession()).toBeNull()
        registerActiveTerminalSession(session)
        resetTerminalSessionBridgeForTesting()
        expect(getActiveTerminalSession()).toBeNull()
    })

    it('等待登记：已登记立即返回；后登记触发；超时返回 null', async () => {
        const first = makeSession()
        registerActiveTerminalSession(first.session)
        await expect(waitForActiveTerminalSession(1_000, timers)).resolves.toBe(first.session)

        resetTerminalSessionBridgeForTesting()
        const second = makeSession()
        const waiting = waitForActiveTerminalSession(1_000, timers)
        registerActiveTerminalSession(second.session)
        await expect(waiting).resolves.toBe(second.session)

        resetTerminalSessionBridgeForTesting()
        const timeout = waitForActiveTerminalSession(500, timers)
        vi.advanceTimersByTime(500)
        await expect(timeout).resolves.toBeNull()
    })
})

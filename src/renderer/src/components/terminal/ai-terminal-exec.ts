/**
 * 1.5.8 Wave 2：AI 执行类工具「用户可见终端」执行器（渲染层）
 *
 * ## 职责
 * Agent Loop 在用户确认 `run_terminal_command` 后调用本模块：
 * 1. 打开右侧终端面板（`terminalPanelState`：可见 + 展开 + active=terminal，**不隐形执行**）；
 * 2. 等待面板创建/复用 pty 会话（会话桥 `terminal-session-bridge.ts` 登记，超时 10s）；
 * 3. 向该可见会话写入「命令 + 回车」（`TERMINAL.WRITE`）；
 * 4. 监听 `TERMINAL.DATA` 累积输出，直到「输出空闲 800ms」或「总超时 30s」或 pty 退出；
 * 5. 清洗 ANSI 控制序列、截断到 8 KiB 后返回给 Agent Loop 回填模型。
 *
 * ## 安全/边界
 * - 主进程不执行命令（`AI.EXECUTE_TOOL` 对 exec 类返回 EXEC_UNSUPPORTED_BY_MAIN）；
 * - 命令必须是用户确认过的原文（本模块不拼接/不解析命令）；
 * - 只向**当前可见会话**写入（不创建隐藏会话）；终端不可用时返回可读失败，不降级隐形执行；
 * - 事件监听与计时器在每次执行结束（成功/超时/失败）后成对清理，不常驻订阅。
 */
import { IPC } from '../../../../shared/ipc-channels'
import {
    AI_AGENT_TERMINAL_EXEC_TIMEOUT_MS,
    AI_AGENT_TERMINAL_IDLE_MS,
    AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS,
    AI_AGENT_TERMINAL_READY_TIMEOUT_MS,
    AI_TOOL_EXEC_COMMAND_MAX_CHARS
} from '../../../../shared/constants/ai/ai-tools'
import type { LlmAiTerminalExecutionResult } from '../llm-wiki/ai/llm-ai-agent'
import { openTerminalPanel } from './terminal-panel-state'
import {
    waitForActiveTerminalSession,
    type ActiveTerminalSessionHandle
} from './terminal-session-bridge'

/** 终端事件接受的最小 ipcRenderer 面（单测注入替身） */
export interface TerminalExecIpcLike {
    on: (channel: string, listener: (...args: unknown[]) => void) => void
    removeListener: (channel: string, listener: (...args: unknown[]) => void) => void
}

/** 计时器注入接口（单测假计时器） */
export interface TerminalExecTimers {
    setTimeout: (handler: () => void, ms: number) => unknown
    clearTimeout: (handle: unknown) => void
}

/** 执行器可注入依赖 */
export interface TerminalExecDeps {
    /** 打开终端面板（缺省 `terminalPanelState.openTerminalPanel`） */
    openPanel?: () => void
    /** 等待可见终端会话（缺省会话桥；解析 null = 超时） */
    waitSession?: () => Promise<ActiveTerminalSessionHandle | null>
    /** 取受限 ipcRenderer（缺省 window.electron.ipcRenderer） */
    getIpc?: () => TerminalExecIpcLike | null
    /** 计时器注入（单测） */
    timers?: TerminalExecTimers
    /** 会话就绪超时（缺省 10s） */
    readyTimeoutMs?: number
    /** 输出空闲判定（缺省 800ms） */
    idleMs?: number
    /** 总超时（缺省 30s） */
    totalTimeoutMs?: number
}

/** 输出缓冲原始上限（字符；防止高频输出把渲染层内存打爆，超出立即结束） */
const RAW_OUTPUT_MAX_CHARS = 256 * 1024

/** ESC 控制符（运行时构造，避免正则字面量携带控制字符触发 lint no-control-regex） */
const ESC_CHAR = String.fromCharCode(0x1b)
const BEL_CHAR = String.fromCharCode(0x07)

/** ANSI 转义序列清洗（颜色/光标控制；CSI 与 OSC 两类） */
const ANSI_CSI_PATTERN = new RegExp(`${ESC_CHAR}\\[[0-?]*[ -/]*[@-~]`, 'g')
const ANSI_OSC_PATTERN = new RegExp(
    `${ESC_CHAR}\\][^${BEL_CHAR}]*(?:${BEL_CHAR}|${ESC_CHAR}\\\\)`,
    'g'
)
/** 其余单字符 ESC 序列（如 ESC(B 字符集切换） */
const ANSI_ESC_PATTERN = new RegExp(`${ESC_CHAR}[@-_]`, 'g')

/**
 * 清洗终端输出：去 ANSI 控制序列 + 统一换行 + 去行尾空白。
 *
 * 说明：保留原始换行结构（模型需要看到命令输出上下文），只清理不可读的控制字符。
 *
 * @param raw 终端原始输出
 */
export function sanitizeTerminalOutput(raw: string): string {
    const text = typeof raw === 'string' ? raw : ''
    return text
        .replace(ANSI_OSC_PATTERN, '')
        .replace(ANSI_CSI_PATTERN, '')
        .replace(ANSI_ESC_PATTERN, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .join('\n')
}

/** 截断输出到上限（含尾部提示） */
function truncateOutput(text: string): string {
    if (text.length <= AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS) {
        return text
    }
    return (
        text.slice(0, AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS) +
        `\n…（终端输出已截断：原始 ${text.length} 字符）`
    )
}

/** 默认计时器 */
function createDefaultTimers(): TerminalExecTimers {
    return {
        setTimeout: (handler, ms) => setTimeout(handler, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
    }
}

/** 取默认受限 ipcRenderer（测试/裁剪环境返回 null） */
function resolveDefaultIpc(): TerminalExecIpcLike | null {
    if (typeof window === 'undefined') {
        return null
    }
    const ipc = window.electron?.ipcRenderer
    if (!ipc || typeof ipc.on !== 'function' || typeof ipc.removeListener !== 'function') {
        return null
    }
    return ipc
}

/** `TERMINAL.DATA` / `TERMINAL.EXIT` 事件载荷（只读取需要的字段） */
interface TerminalDataLikePayload {
    id?: unknown
    data?: unknown
}

/**
 * 在用户可见终端面板中执行一条命令（Agent 执行类工具唯一入口）。
 *
 * @param command 用户已确认的命令原文（单行；长度由注册表 schema 限制）
 * @param deps 可注入依赖（面板/会话/ipc/计时器；单测可完全脱离 Electron）
 * @returns 成功：`{ ok:true, output }`；失败：结构化 code + 可读 error
 */
export async function runTerminalCommand(
    command: string,
    deps: TerminalExecDeps = {}
): Promise<LlmAiTerminalExecutionResult> {
    const trimmedCommand = typeof command === 'string' ? command.trim() : ''
    if (trimmedCommand.length === 0 || trimmedCommand.length > AI_TOOL_EXEC_COMMAND_MAX_CHARS) {
        return {
            ok: false,
            code: 'INVALID_COMMAND',
            error: `命令不能为空且长度不超过 ${AI_TOOL_EXEC_COMMAND_MAX_CHARS} 个字符。`
        }
    }
    const timers = deps.timers ?? createDefaultTimers()
    const openPanel = deps.openPanel ?? openTerminalPanel
    const waitSession = deps.waitSession
    const readyTimeoutMs = deps.readyTimeoutMs ?? AI_AGENT_TERMINAL_READY_TIMEOUT_MS
    const idleMs = deps.idleMs ?? AI_AGENT_TERMINAL_IDLE_MS
    const totalTimeoutMs = deps.totalTimeoutMs ?? AI_AGENT_TERMINAL_EXEC_TIMEOUT_MS

    // 1) 打开可见终端面板（用户在界面上能看到命令执行过程）
    try {
        openPanel()
    } catch {
        return { ok: false, code: 'TERMINAL_UNAVAILABLE', error: '无法打开终端面板。' }
    }
    // 2) 等待面板创建/复用会话
    const session = await (waitSession
        ? waitSession()
        : waitForActiveTerminalSession(readyTimeoutMs, timers))
    if (session === null) {
        return {
            ok: false,
            code: 'TERMINAL_UNAVAILABLE',
            error: '终端面板尚未就绪（会话创建超时），请先打开终端面板后重试。'
        }
    }
    const ipc = (deps.getIpc ?? resolveDefaultIpc)()
    if (ipc === null) {
        return {
            ok: false,
            code: 'IPC_UNAVAILABLE',
            error: '当前环境无法访问终端通道，命令未执行。'
        }
    }

    // 3) 监听输出 / 退出，写入命令，按「空闲 / 总超时 / 退出 / 缓冲上限」收敛
    return new Promise<LlmAiTerminalExecutionResult>((resolve) => {
        let output = ''
        let settled = false
        let idleHandle: unknown = null
        let totalHandle: unknown = null

        const cleanup = (): void => {
            timers.clearTimeout(idleHandle)
            timers.clearTimeout(totalHandle)
            idleHandle = null
            totalHandle = null
            ipc.removeListener(IPC.TERMINAL.DATA, onData)
            ipc.removeListener(IPC.TERMINAL.EXIT, onExit)
        }
        const finish = (result: LlmAiTerminalExecutionResult): void => {
            if (settled) {
                return
            }
            settled = true
            cleanup()
            resolve(result)
        }
        const finishWithOutput = (): void => {
            finish({ ok: true, output: truncateOutput(sanitizeTerminalOutput(output)) })
        }
        const scheduleIdle = (): void => {
            timers.clearTimeout(idleHandle)
            idleHandle = timers.setTimeout(
                () => {
                    idleHandle = null
                    finishWithOutput()
                },
                Math.max(1, idleMs)
            )
        }
        const onData = (_event: unknown, payload: unknown): void => {
            if (settled || payload === null || typeof payload !== 'object') {
                return
            }
            const dataPayload = payload as TerminalDataLikePayload
            if (dataPayload.id !== session.id || typeof dataPayload.data !== 'string') {
                return
            }
            output += dataPayload.data
            if (output.length >= RAW_OUTPUT_MAX_CHARS) {
                finishWithOutput()
                return
            }
            scheduleIdle()
        }
        const onExit = (_event: unknown, payload: unknown): void => {
            if (settled || payload === null || typeof payload !== 'object') {
                return
            }
            if ((payload as TerminalDataLikePayload).id !== session.id) {
                return
            }
            // 进程退出：主进程保证 EXIT 前已发出 DATA，这里立即收敛（不再等空闲计时）
            finishWithOutput()
        }

        ipc.on(IPC.TERMINAL.DATA, onData)
        ipc.on(IPC.TERMINAL.EXIT, onExit)
        totalHandle = timers.setTimeout(
            () => {
                totalHandle = null
                finishWithOutput()
            },
            Math.max(1, totalTimeoutMs)
        )

        // 4) 写入命令（回车符 \r 与 xterm 键盘 Enter 一致）
        void session.write(`${trimmedCommand}\r`).then(
            (written) => {
                if (!written) {
                    finish({
                        ok: false,
                        code: 'TERMINAL_WRITE_FAILED',
                        error: '命令写入终端失败（会话可能已关闭）。'
                    })
                    return
                }
                scheduleIdle()
            },
            () => {
                finish({
                    ok: false,
                    code: 'TERMINAL_WRITE_FAILED',
                    error: '命令写入终端失败（会话可能已关闭）。'
                })
            }
        )
    })
}

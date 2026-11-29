/**
 * 1.5.8 Wave 2：终端会话桥（渲染层）
 *
 * ## 背景
 * AI 助手执行类工具 `run_terminal_command` 必须**在用户可见终端面板中执行**（不隐形执行），
 * 但 pty 会话由 `TerminalPanel.vue` 在挂载时创建、卸载时回收，AI 侧无法直接取得会话 id。
 * 本模块是两者之间的最小桥：面板创建会话成功后登记一个「写入口」，AI 执行器等待登记后
 * 向同一个可见会话写入命令，命令输出经 `TERMINAL.DATA` 同时进入 xterm 与 AI 结果。
 *
 * ## 边界
 * - 只保存**一个**当前可见会话的引用（右侧终端面板单实例），不复制/不缓存输出；
 * - 不新增 IPC、不改变 pty 生命周期（会话创建/关闭仍归 `TerminalPanel.vue`）；
 * - 面板卸载/重启/退出时必须调用 `unregisterActiveTerminalSession` 释放引用
 *   （内存生命周期门禁要求：不允许模块级变量长期持有已卸载组件闭包）。
 */
/** 可见终端会话句柄（由 TerminalPanel 登记） */
export interface ActiveTerminalSessionHandle {
    /** pty 会话 id（与 `TERMINAL.*` 载荷一致） */
    id: string
    /** 向该会话写入原始输入（含换行符）；返回是否写入成功 */
    write: (data: string) => Promise<boolean>
}

/** 当前可见会话（null = 终端面板未打开/会话未就绪） */
let activeSession: ActiveTerminalSessionHandle | null = null

/** 等待登记的回调（AI 执行器在面板异步加载/创建会话期间等待） */
const pendingWaiters = new Set<(handle: ActiveTerminalSessionHandle | null) => void>()

/** 登记当前可见终端会话（面板创建成功后调用） */
export function registerActiveTerminalSession(handle: ActiveTerminalSessionHandle): void {
    activeSession = handle
    for (const waiter of pendingWaiters) {
        waiter(handle)
    }
    pendingWaiters.clear()
}

/** 注销当前可见终端会话（仅当 id 匹配时；面板退出/重启/卸载时调用） */
export function unregisterActiveTerminalSession(id: string): void {
    if (activeSession !== null && activeSession.id === id) {
        activeSession = null
    }
}

/** 取当前可见终端会话（无则 null） */
export function getActiveTerminalSession(): ActiveTerminalSessionHandle | null {
    return activeSession
}

/**
 * 等待可见终端会话就绪（面板异步 chunk 加载 + pty 创建期间调用）。
 *
 * @param timeoutMs 超时（缺省 10s；超时返回 null，由调用方给出可读失败）
 * @param timers 计时器注入（单测用假计时器）
 */
export function waitForActiveTerminalSession(
    timeoutMs = 10_000,
    timers: {
        setTimeout: (handler: () => void, ms: number) => unknown
        clearTimeout: (handle: unknown) => void
    } = {
        setTimeout: (handler, ms) => setTimeout(handler, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
    }
): Promise<ActiveTerminalSessionHandle | null> {
    if (activeSession !== null) {
        return Promise.resolve(activeSession)
    }
    return new Promise((resolve) => {
        let settled = false
        const finish = (handle: ActiveTerminalSessionHandle | null): void => {
            if (settled) {
                return
            }
            settled = true
            pendingWaiters.delete(onReady)
            timers.clearTimeout(handleId)
            resolve(handle)
        }
        const onReady = (handle: ActiveTerminalSessionHandle | null): void => {
            finish(handle)
        }
        const handleId = timers.setTimeout(
            () => {
                finish(null)
            },
            Math.max(1, Math.floor(timeoutMs))
        )
        pendingWaiters.add(onReady)
    })
}

/** 仅供单元测试：重置模块状态（清空会话引用与等待队列） */
export function resetTerminalSessionBridgeForTesting(): void {
    activeSession = null
    pendingWaiters.clear()
}

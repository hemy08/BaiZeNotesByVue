/**
 * 1.5.8 Wave 3：MCP Client IPC 单测（`src/main/ipc/llm/mcp-client-ipc.ts`，REQ-AG-05）
 *
 * 覆盖：
 * 1. 注册：5 个 invoke 通道经 `ipcListenerManager.registerHandleOnce` 注册（withSenderCheck
 *    包装，componentId 透传，缺省 `global-mcp-client-ipc`）；
 * 2. 业务入口参数校验：CLIENT_SAVE 缺 server / confirmedStdio 非布尔、CLIENT_DELETE 缺
 *    serverId、CLIENT_TEST_CONNECT 缺 serverId、CLIENT_REFRESH_TOOLS 非对象/字段类型非法；
 * 3. 管理器委托：LIST/SAVE/DELETE/TEST_CONNECT/REFRESH_TOOLS 透传并返回管理器结果；
 * 4. 管理器异常 → 结构化 INTERNAL_ERROR（不向渲染层抛堆栈）；
 * 5. sender 校验：受信主窗口可调用，非受信 sender 返回统一拒绝对象。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    registerHandleOnce: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('electron', () => ({
    app: { getPath: () => '', once: vi.fn(), getVersion: () => '1.5.8-test' },
    BrowserWindow: class {},
    shell: {}
}))

vi.mock('../../../src/main/ipc/ipc-listener-manager', () => ({
    ipcListenerManager: { registerHandleOnce: mocks.registerHandleOnce }
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: mocks.logger }))

import { IPC } from '../../../src/shared/ipc-channels'
import {
    MCP_CLIENT_IPC_COMPONENT_ID,
    deleteMcpClientServer,
    listMcpClientServers,
    refreshMcpClientTools,
    registerMcpClientIpc,
    saveMcpClientServer,
    testMcpClientConnection
} from '../../../src/main/ipc/llm/mcp-client-ipc'
import type { McpClientManager } from '../../../src/main/mcp/mcp-client'
import { mcpClientManager } from '../../../src/main/mcp/mcp-client'
import {
    isUntrustedSenderResult,
    resetTrustedSenderRegistry,
    setTrustedMainWindow
} from '../../../src/main/utils/ipc/ipc-security'

/** 已注册 handler 记录 */
interface RegisteredHandler {
    channel: string
    listener: (...args: unknown[]) => unknown
    componentId?: string
}

let registered: RegisteredHandler[] = []

/** 受信主窗口桩（sender 校验只用到 webContents 引用与 isDestroyed） */
const mainWindow = {
    webContents: { id: 1, send: vi.fn(), isDestroyed: () => false },
    isDestroyed: () => false
}
const trustedEvent = { sender: mainWindow.webContents }

/** 构造管理器替身（只实现被 IPC 调用的方法） */
function makeManager(overrides: Record<string, unknown> = {}): McpClientManager {
    const servers = [{ id: 'srv-1', name: 'S', status: 'connected', toolCount: 1, tools: [] }]
    return {
        listServers: vi.fn(async () => ({ ok: true, servers })),
        saveServer: vi.fn(async () => ({ ok: true, servers })),
        deleteServer: vi.fn(async () => ({ ok: true, servers: [] })),
        testConnect: vi.fn(async () => ({ ok: true, toolCount: 1, latencyMs: 5 })),
        refreshTools: vi.fn(async () => ({ ok: true, servers })),
        ...overrides
    } as unknown as McpClientManager
}

beforeEach(() => {
    vi.clearAllMocks()
    registered = []
    resetTrustedSenderRegistry()
    setTrustedMainWindow(mainWindow as never)
    mocks.registerHandleOnce.mockImplementation(
        (channel: string, listener: (...args: unknown[]) => unknown, componentId?: string) => {
            registered.push({ channel, listener, componentId })
            return channel
        }
    )
})

describe('MCP Client IPC：注册', () => {
    it('注册 5 个 invoke 通道（含新 5 个 CLIENT_*）且 componentId 透传', () => {
        registerMcpClientIpc('test-component')
        expect(registered.map((handler) => handler.channel)).toEqual([
            IPC.MCP.CLIENT_LIST,
            IPC.MCP.CLIENT_SAVE,
            IPC.MCP.CLIENT_DELETE,
            IPC.MCP.CLIENT_TEST_CONNECT,
            IPC.MCP.CLIENT_REFRESH_TOOLS
        ])
        for (const handler of registered) {
            expect(handler.componentId).toBe('test-component')
        }
        expect(MCP_CLIENT_IPC_COMPONENT_ID).toBe('global-mcp-client-ipc')
    })

    it('缺省 componentId = 本域常量', () => {
        registerMcpClientIpc()
        expect(
            registered.every((handler) => handler.componentId === MCP_CLIENT_IPC_COMPONENT_ID)
        ).toBe(true)
    })

    it('sender 校验：受信主窗口可调用 LIST，非受信 sender 返回统一拒绝对象且不执行', async () => {
        registerMcpClientIpc()
        const listHandler = registered.find((handler) => handler.channel === IPC.MCP.CLIENT_LIST)!
        await expect(listHandler.listener(trustedEvent)).resolves.toMatchObject({ ok: true })
        const untrusted = await listHandler.listener({ sender: { id: 999 } })
        expect(isUntrustedSenderResult(untrusted)).toBe(true)
    })

    it('全部 5 个注册 handler 可经受信事件调用（覆盖 handler 包装器分支）', async () => {
        registerMcpClientIpc()
        const serverSnapshot = { id: 'srv-1', name: 'S' }
        const listSpy = vi
            .spyOn(mcpClientManager, 'listServers')
            .mockResolvedValue({ ok: true, servers: [] })
        const saveSpy = vi
            .spyOn(mcpClientManager, 'saveServer')
            .mockResolvedValue({ ok: true, servers: [] })
        const deleteSpy = vi
            .spyOn(mcpClientManager, 'deleteServer')
            .mockResolvedValue({ ok: true, servers: [] })
        const testSpy = vi
            .spyOn(mcpClientManager, 'testConnect')
            .mockResolvedValue({ ok: true, toolCount: 0 })
        const refreshSpy = vi
            .spyOn(mcpClientManager, 'refreshTools')
            .mockResolvedValue({ ok: true, servers: [] })
        const invoke = (channel: string, payload?: unknown): Promise<unknown> => {
            const handler = registered.find((item) => item.channel === channel)!
            return handler.listener(trustedEvent, payload) as Promise<unknown>
        }
        await expect(invoke(IPC.MCP.CLIENT_LIST)).resolves.toMatchObject({ ok: true })
        await expect(
            invoke(IPC.MCP.CLIENT_SAVE, { server: serverSnapshot })
        ).resolves.toMatchObject({ ok: true })
        await expect(invoke(IPC.MCP.CLIENT_DELETE, { serverId: 'srv-1' })).resolves.toMatchObject({
            ok: true
        })
        await expect(
            invoke(IPC.MCP.CLIENT_TEST_CONNECT, { serverId: 'srv-1' })
        ).resolves.toMatchObject({ ok: true })
        await expect(invoke(IPC.MCP.CLIENT_REFRESH_TOOLS, {})).resolves.toMatchObject({ ok: true })
        expect(listSpy).toHaveBeenCalled()
        expect(saveSpy).toHaveBeenCalled()
        expect(deleteSpy).toHaveBeenCalled()
        expect(testSpy).toHaveBeenCalled()
        expect(refreshSpy).toHaveBeenCalled()
        vi.restoreAllMocks()
    })
})

describe('MCP Client IPC：业务入口校验与委托', () => {
    it('LIST：返回管理器列表；管理器异常 → 结构化失败', async () => {
        const manager = makeManager()
        expect(await listMcpClientServers({ manager })).toMatchObject({ ok: true })
        const failing = makeManager({
            listServers: vi.fn(async () => {
                throw new Error('boom')
            })
        })
        expect(await listMcpClientServers({ manager: failing })).toEqual({
            ok: false,
            servers: [],
            error: '读取 MCP 客户端配置失败'
        })
    })

    it('SAVE：非法载荷结构化拒绝；confirmedStdio 透传；管理器异常兜底', async () => {
        const manager = makeManager()
        expect((await saveMcpClientServer(undefined, { manager })).code).toBe('INVALID_PAYLOAD')
        expect((await saveMcpClientServer({ server: 'x' }, { manager })).code).toBe(
            'INVALID_PAYLOAD'
        )
        expect(
            (await saveMcpClientServer({ server: {}, confirmedStdio: 'yes' }, { manager })).code
        ).toBe('INVALID_PAYLOAD')
        const saved = await saveMcpClientServer(
            { server: { name: 'S', transport: 'stdio' }, confirmedStdio: true },
            { manager }
        )
        expect(saved.ok).toBe(true)
        expect((manager.saveServer as ReturnType<typeof vi.fn>).mock.calls[0][1]).toEqual({
            confirmedStdio: true
        })
        const failing = makeManager({
            saveServer: vi.fn(async () => {
                throw new Error('disk')
            })
        })
        expect(
            (await saveMcpClientServer({ server: { name: 'S' } }, { manager: failing })).code
        ).toBe('INTERNAL_ERROR')
    })

    it('DELETE：缺 serverId 拒绝；成功删除；异常兜底', async () => {
        const manager = makeManager()
        expect((await deleteMcpClientServer({}, { manager })).code).toBe('INVALID_PAYLOAD')
        expect((await deleteMcpClientServer({ serverId: 'srv-1' }, { manager })).ok).toBe(true)
        const failing = makeManager({
            deleteServer: vi.fn(async () => {
                throw new Error('disk')
            })
        })
        expect(
            (await deleteMcpClientServer({ serverId: 'srv-1' }, { manager: failing })).code
        ).toBe('INTERNAL_ERROR')
    })

    it('TEST_CONNECT：缺 serverId/非法 confirmedStdio 拒绝；成功返回工具数；异常兜底', async () => {
        const manager = makeManager()
        expect((await testMcpClientConnection(undefined, { manager })).code).toBe('INVALID_PAYLOAD')
        expect(
            (await testMcpClientConnection({ serverId: 'srv-1', confirmedStdio: 1 }, { manager }))
                .code
        ).toBe('INVALID_PAYLOAD')
        const result = await testMcpClientConnection(
            { serverId: 'srv-1', confirmedStdio: true },
            { manager }
        )
        expect(result).toMatchObject({ ok: true, toolCount: 1 })
        const failing = makeManager({
            testConnect: vi.fn(async () => {
                throw new Error('boom')
            })
        })
        expect(
            (await testMcpClientConnection({ serverId: 'srv-1' }, { manager: failing })).code
        ).toBe('CONNECT_FAILED')
    })

    it('REFRESH_TOOLS：载荷校验（null/非法 serverId/非法 confirmedStdio）+ 委托 + 异常兜底', async () => {
        const manager = makeManager()
        expect(await refreshMcpClientTools(undefined, { manager })).toMatchObject({ ok: true })
        expect(await refreshMcpClientTools(null, { manager })).toMatchObject({ ok: true })
        expect((await refreshMcpClientTools('x', { manager })).code).toBe('INVALID_PAYLOAD')
        expect((await refreshMcpClientTools({ serverId: 1 }, { manager })).code).toBe(
            'INVALID_PAYLOAD'
        )
        expect((await refreshMcpClientTools({ confirmedStdio: 'x' }, { manager })).code).toBe(
            'INVALID_PAYLOAD'
        )
        await refreshMcpClientTools({ serverId: 'srv-1', confirmedStdio: true }, { manager })
        const refreshCalls = (manager.refreshTools as ReturnType<typeof vi.fn>).mock.calls
        expect(refreshCalls[refreshCalls.length - 1][0]).toEqual({
            serverId: 'srv-1',
            confirmedStdio: true
        })
        const failing = makeManager({
            refreshTools: vi.fn(async () => {
                throw new Error('boom')
            })
        })
        expect((await refreshMcpClientTools({}, { manager: failing })).code).toBe('INTERNAL_ERROR')
    })
})

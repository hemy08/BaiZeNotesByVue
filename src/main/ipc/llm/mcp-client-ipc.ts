/**
 * 1.5.8 Wave 3：MCP Client IPC（主进程侧，REQ-AG-05）
 *
 * 链路（IPC-17 六步）：
 *   1. 常量：`IPC.MCP.CLIENT_LIST / CLIENT_SAVE / CLIENT_DELETE / CLIENT_TEST_CONNECT /
 *      CLIENT_REFRESH_TOOLS`（shared/ipc-channels.ts，MCP 组 5 个 invoke）；
 *   2. 契约：`McpClientServerConfig / McpClientServerInfo / McpClientToolInfo /
 *      McpClient*Request|Result`（shared/types/ipc.ts）+ IpcRequests / IpcResponses 登记；
 *   3. 白名单：build/generate/generate-preload-whitelist.js 生成（禁止手改）；
 *   4. 主进程：本模块注册 handler（withSenderCheck）→ mcp/mcp-client.ts
 *      （配置读写 + HTTP/stdio JSON-RPC + 工具缓存 + 工具调用）；
 *   5. 渲染层：设置 → AI 助手 → MCP 页「MCP 客户端」区；Agent 工具目录装配；
 *   6. 测试：mcp-client / mcp-client-ipc + 通道命名/契约/白名单/注册门禁。
 *
 * 安全边界：
 * - 全部通道仅主窗口可信（withSenderCheck，`kind: 'handle'` 拒绝返回统一错误对象）；
 * - 载荷由 mcp-client 的结构/上限校验器统一复核（本模块只做最外层形状检查）；
 * - stdio spawn 前必须 `confirmedStdio === true`（save/testConnect/重连 refresh）；
 * - 失败一律结构化返回（不向渲染层抛异常/堆栈）；日志不含环境变量值与命令全文。
 */
import { IPC } from '../../../shared/ipc-channels'
import type {
    McpClientDeleteResult,
    McpClientListResult,
    McpClientRefreshToolsRequest,
    McpClientRefreshToolsResult,
    McpClientSaveRequest,
    McpClientSaveResult,
    McpClientTestConnectRequest,
    McpClientTestConnectResult
} from '../../../shared/types/ipc'
import { mcpClientManager, type McpClientManager } from '../../mcp/mcp-client'
import { withSenderCheck } from '../../utils/ipc/ipc-security'
import { logger } from '../../utils/logger'
import { ipcListenerManager } from '../ipc-listener-manager'

/** 监听台账组件 ID（与各独立域模块口径一致：global-<domain>-ipc） */
export const MCP_CLIENT_IPC_COMPONENT_ID = 'global-mcp-client-ipc'

/** IPC 业务入口的可注入依赖（生产缺省走进程级单例；单测注入替身管理器） */
export interface McpClientIpcDeps {
    /** MCP Client 管理器（缺省 {@link mcpClientManager}） */
    manager?: McpClientManager
}

/** 取管理器（生产单例；单测注入） */
function resolveManager(deps: McpClientIpcDeps): McpClientManager {
    return deps.manager ?? mcpClientManager
}

/** 是否为普通对象（IPC 载荷最外层形状检查） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * `MCP.CLIENT_LIST` 业务入口：读取服务器列表（含实时连接状态与工具缓存）。
 *
 * 说明：本调用**不主动连接**服务器（避免打开设置页即触发网络/进程）；设置页在加载后
 * 调用 `CLIENT_REFRESH_TOOLS` 主动刷新启用服务器。
 */
export async function listMcpClientServers(
    deps: McpClientIpcDeps = {}
): Promise<McpClientListResult> {
    try {
        return await resolveManager(deps).listServers()
    } catch (error) {
        logger.warn('[IPC] 读取 MCP 客户端列表失败：', error)
        return { ok: false, servers: [], error: '读取 MCP 客户端配置失败' }
    }
}

/**
 * `MCP.CLIENT_SAVE` 业务入口：新增/更新服务器。
 *
 * - 载荷非法 → 结构化 `INVALID_PAYLOAD`；
 * - stdio 且 enabled=true 未携带 `confirmedStdio: true` → `STDIO_CONFIRM_REQUIRED`（不落盘）；
 * - 其余失败由 mcp-client 返回契约错误码。
 */
export async function saveMcpClientServer(
    payload: unknown,
    deps: McpClientIpcDeps = {}
): Promise<McpClientSaveResult> {
    if (!isPlainObject(payload) || !isPlainObject(payload.server)) {
        return {
            ok: false,
            code: 'INVALID_PAYLOAD',
            error: 'MCP.CLIENT_SAVE 载荷必须是 { server: object, confirmedStdio?: boolean }'
        }
    }
    if (
        payload.confirmedStdio !== undefined &&
        payload.confirmedStdio !== null &&
        typeof payload.confirmedStdio !== 'boolean'
    ) {
        return { ok: false, code: 'INVALID_PAYLOAD', error: 'confirmedStdio 必须是布尔值' }
    }
    const request: McpClientSaveRequest = {
        server: payload.server as McpClientSaveRequest['server'],
        ...(payload.confirmedStdio === true ? { confirmedStdio: true } : {})
    }
    try {
        return await resolveManager(deps).saveServer(request, {
            confirmedStdio: request.confirmedStdio === true
        })
    } catch (error) {
        logger.warn('[IPC] 保存 MCP 客户端服务器失败：', error)
        return { ok: false, code: 'INTERNAL_ERROR', error: '保存 MCP 服务器失败' }
    }
}

/**
 * `MCP.CLIENT_DELETE` 业务入口：删除服务器（断开连接 + 删除配置项）。
 */
export async function deleteMcpClientServer(
    payload: unknown,
    deps: McpClientIpcDeps = {}
): Promise<McpClientDeleteResult> {
    if (!isPlainObject(payload) || typeof payload.serverId !== 'string') {
        return { ok: false, code: 'INVALID_PAYLOAD', error: 'MCP.CLIENT_DELETE 需要 serverId' }
    }
    try {
        return await resolveManager(deps).deleteServer(payload)
    } catch (error) {
        logger.warn('[IPC] 删除 MCP 客户端服务器失败：', error)
        return { ok: false, code: 'INTERNAL_ERROR', error: '删除 MCP 服务器失败' }
    }
}

/**
 * `MCP.CLIENT_TEST_CONNECT` 业务入口：测试连接（stdio 每次真实 spawn，必须 confirmedStdio）。
 */
export async function testMcpClientConnection(
    payload: unknown,
    deps: McpClientIpcDeps = {}
): Promise<McpClientTestConnectResult> {
    if (!isPlainObject(payload) || typeof payload.serverId !== 'string') {
        return {
            ok: false,
            code: 'INVALID_PAYLOAD',
            error: 'MCP.CLIENT_TEST_CONNECT 载荷必须是 { serverId: string, confirmedStdio?: boolean }'
        }
    }
    if (
        payload.confirmedStdio !== undefined &&
        payload.confirmedStdio !== null &&
        typeof payload.confirmedStdio !== 'boolean'
    ) {
        return { ok: false, code: 'INVALID_PAYLOAD', error: 'confirmedStdio 必须是布尔值' }
    }
    const request: McpClientTestConnectRequest = {
        serverId: payload.serverId,
        ...(payload.confirmedStdio === true ? { confirmedStdio: true } : {})
    }
    try {
        return await resolveManager(deps).testConnect(request)
    } catch (error) {
        logger.warn('[IPC] 测试 MCP 连接失败：', error)
        return { ok: false, code: 'CONNECT_FAILED', error: '测试 MCP 连接失败' }
    }
}

/**
 * `MCP.CLIENT_REFRESH_TOOLS` 业务入口：刷新工具列表（serverId 缺省 = 全部启用服务器）。
 */
export async function refreshMcpClientTools(
    payload: unknown,
    deps: McpClientIpcDeps = {}
): Promise<McpClientRefreshToolsResult> {
    if (payload !== undefined && payload !== null && !isPlainObject(payload)) {
        return {
            ok: false,
            code: 'INVALID_PAYLOAD',
            error: 'MCP.CLIENT_REFRESH_TOOLS 载荷必须是对象'
        }
    }
    const record = isPlainObject(payload) ? payload : {}
    if (
        record.serverId !== undefined &&
        record.serverId !== null &&
        typeof record.serverId !== 'string'
    ) {
        return { ok: false, code: 'INVALID_PAYLOAD', error: 'serverId 必须是字符串' }
    }
    if (
        record.confirmedStdio !== undefined &&
        record.confirmedStdio !== null &&
        typeof record.confirmedStdio !== 'boolean'
    ) {
        return { ok: false, code: 'INVALID_PAYLOAD', error: 'confirmedStdio 必须是布尔值' }
    }
    const request: McpClientRefreshToolsRequest = {
        ...(typeof record.serverId === 'string' && record.serverId.length > 0
            ? { serverId: record.serverId }
            : {}),
        ...(record.confirmedStdio === true ? { confirmedStdio: true } : {})
    }
    try {
        return await resolveManager(deps).refreshTools(request)
    } catch (error) {
        logger.warn('[IPC] 刷新 MCP 客户端工具失败：', error)
        return { ok: false, code: 'INTERNAL_ERROR', error: '刷新 MCP 工具列表失败' }
    }
}

/**
 * 注册 MCP Client IPC（5 个 invoke 通道；仅主窗口可信）。
 *
 * @param componentId 监听台账组件 ID（来源 registry 编排；缺省本域常量）
 */
export function registerMcpClientIpc(componentId: string = MCP_CLIENT_IPC_COMPONENT_ID): void {
    ipcListenerManager.registerHandleOnce(
        IPC.MCP.CLIENT_LIST,
        withSenderCheck(IPC.MCP.CLIENT_LIST, async () => listMcpClientServers(), {
            kind: 'handle'
        }),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MCP.CLIENT_SAVE,
        withSenderCheck(
            IPC.MCP.CLIENT_SAVE,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                saveMcpClientServer(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MCP.CLIENT_DELETE,
        withSenderCheck(
            IPC.MCP.CLIENT_DELETE,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                deleteMcpClientServer(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MCP.CLIENT_TEST_CONNECT,
        withSenderCheck(
            IPC.MCP.CLIENT_TEST_CONNECT,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                testMcpClientConnection(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.MCP.CLIENT_REFRESH_TOOLS,
        withSenderCheck(
            IPC.MCP.CLIENT_REFRESH_TOOLS,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                refreshMcpClientTools(payload),
            { kind: 'handle' }
        ),
        componentId
    )
}

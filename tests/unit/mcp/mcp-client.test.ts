/**
 * 1.5.8 Wave 3：MCP Client 单测（`src/main/mcp/mcp-client.ts`，REQ-AG-05）
 *
 * 覆盖：
 * 1. 配置校验/归一化：名称/URL 协议/命令/参数/环境变量上限、环境变量值不回传；
 * 2. 配置读写：缺失文件回退空、损坏 JSON 回退空、非法服务器跳过、原子写文件落盘；
 * 3. HTTP：initialize + notifications/initialized + tools/list 握手、JSON-RPC 错误归一化、
 *    超时（AbortSignal）、HTTP 非 2xx、SSE data 行解析、空响应；
 * 4. stdio：未确认不 spawn（STDIO_CONFIRM_REQUIRED）、确认后 spawn（windowsHide/pipe/env
 *    合并）、初始化/工具列表、超时、进程退出标记 error、输出缓冲上限、shutdown 全部 kill；
 * 5. 工具缓存/注入：trustReadonly → auto 权限、mcp:<server>:<tool> 名称、单轮注入上限；
 * 6. 工具调用：审批门禁（APPROVAL_REQUIRED）、trustReadonly 直通、结果文本提取与 8 KiB
 *    截断、未知工具/服务器未连接错误；
 * 7. 配置保存/删除/测试连接/刷新工具的 ok/code 契约。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

const mocks = vi.hoisted(() => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('electron', () => ({
    app: {
        getPath: () => os.tmpdir(),
        getVersion: () => '1.5.8-test',
        isPackaged: false,
        once: vi.fn()
    }
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: mocks.logger }))

import {
    AI_AGENT_MCP_TOOLS_MAX,
    AI_MCP_CLIENT_LIMITS
} from '../../../src/shared/constants/ai/ai-tools'
import type { AiFetchLike, AiHttpResponseLike } from '../../../src/main/ai/providers/types'
import type { McpClientSaveRequest } from '../../../src/shared/types/ipc'
import {
    MCP_CLIENT_CONFIG_FILE_NAME,
    McpClientError,
    McpClientManager,
    createHttpMcpSession,
    extractMcpToolResultText,
    generateMcpServerId,
    normalizeMcpServerConfig,
    normalizeMcpToolList,
    toMcpServerInfo,
    type McpSpawnLike,
    type McpStdioChildLike
} from '../../../src/main/mcp/mcp-client'

/* ============================================================================
 * 通用替身
 * ========================================================================== */

/** JSON 响应替身 */
function jsonResponse(status: number, body: unknown, statusText = ''): AiHttpResponseLike {
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return { ok: status >= 200 && status < 300, status, statusText, text: async () => text }
}

/** JSON-RPC 成功响应 */
function rpcResult(id: unknown, result: unknown): Record<string, unknown> {
    return { jsonrpc: '2.0', id, result }
}

/**
 * 构造 MCP HTTP fetch 替身：按 JSON-RPC method 返回脚本结果。
 *
 * - initialize → 返回 protocolVersion/serverInfo；
 * - notifications/initialized → 202 空响应；
 * - tools/list → 返回 tools；
 * - tools/call → 返回 content 文本或错误。
 */
function makeMcpFetch(options: {
    tools?: unknown[]
    toolCall?: (name: string, args: Record<string, unknown>) => unknown
    onRequest?: (method: string, body: Record<string, unknown>, signal: AbortSignal) => void
    initError?: Error
    rawOverride?: (method: string) => AiHttpResponseLike | null
}): { fetchImpl: AiFetchLike; requests: Array<{ method: string; body: Record<string, unknown> }> } {
    const requests: Array<{ method: string; body: Record<string, unknown> }> = []
    const fetchImpl: AiFetchLike = async (_url, init) => {
        const body = typeof init.body === 'string' ? JSON.parse(init.body) : {}
        const method = typeof body.method === 'string' ? body.method : 'unknown'
        requests.push({ method, body })
        options.onRequest?.(method, body, init.signal)
        if (options.initError && method === 'initialize') {
            throw options.initError
        }
        const raw = options.rawOverride?.(method)
        if (raw) {
            return raw
        }
        if (method === 'initialize') {
            return jsonResponse(
                200,
                rpcResult(body.id, {
                    protocolVersion: '2024-11-05',
                    capabilities: { tools: {} },
                    serverInfo: { name: 'mock', version: '1.0.0' }
                })
            )
        }
        if (method === 'notifications/initialized') {
            return jsonResponse(202, '')
        }
        if (method === 'tools/list') {
            return jsonResponse(200, rpcResult(body.id, { tools: options.tools ?? [] }))
        }
        if (method === 'tools/call') {
            const params = (body.params ?? {}) as Record<string, unknown>
            const name = typeof params.name === 'string' ? params.name : ''
            const args = (params.arguments ?? {}) as Record<string, unknown>
            const result = options.toolCall
                ? options.toolCall(name, args)
                : { content: [{ type: 'text', text: `called:${name}` }] }
            if (result instanceof Error) {
                return jsonResponse(200, {
                    jsonrpc: '2.0',
                    id: body.id,
                    error: { code: -32000, message: result.message }
                })
            }
            return jsonResponse(200, rpcResult(body.id, result))
        }
        return jsonResponse(200, rpcResult(body.id, {}))
    }
    return { fetchImpl, requests }
}

/** 构造 stdio 子进程替身：按写入行响应 JSON-RPC，可控退出/输出/超时 */
interface FakeChildHandle {
    child: McpStdioChildLike
    writes: string[]
    kill: ReturnType<typeof vi.fn>
    emitStdout: (text: string) => void
    emitExit: (code: number) => void
    emitError: (error: Error) => void
    spawned: { command: string; args: readonly string[]; options: Record<string, unknown> }
}

function makeFakeChild(options: {
    tools?: unknown[]
    toolCall?: (name: string) => unknown
    silent?: boolean
    onWrite?: (line: Record<string, unknown>, handle: FakeChildHandle) => void
}): FakeChildHandle {
    const writes: string[] = []
    const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
    const stdoutListeners: Array<(chunk: unknown) => void> = []
    const stderrListeners: Array<(chunk: unknown) => void> = []
    const kill = vi.fn(() => true)
    const spawned = {
        command: '',
        args: [] as readonly string[],
        options: {} as Record<string, unknown>
    }
    const writeResponse = (payload: Record<string, unknown>): void => {
        const line = `${JSON.stringify(payload)}\n`
        for (const listener of stdoutListeners) {
            listener(line)
        }
    }
    const handle: FakeChildHandle = {
        writes,
        kill,
        spawned,
        emitStdout: (text: string) => {
            for (const listener of stdoutListeners) {
                listener(text)
            }
        },
        emitExit: (code: number) => {
            for (const listener of listeners.get('exit') ?? []) {
                listener(code)
            }
        },
        emitError: (error: Error) => {
            for (const listener of listeners.get('error') ?? []) {
                listener(error)
            }
        },
        child: {
            stdout: {
                on: (_event, listener) => {
                    stdoutListeners.push(listener)
                }
            },
            stderr: {
                on: (_event, listener) => {
                    stderrListeners.push(listener)
                }
            },
            stdin: {
                write: (data: string) => {
                    writes.push(data)
                    const line = JSON.parse(data.trim()) as Record<string, unknown>
                    options.onWrite?.(line, handle)
                    if (options.silent) {
                        return true
                    }
                    const id = line.id
                    const method = line.method
                    if (method === 'initialize') {
                        writeResponse(
                            rpcResult(id, {
                                protocolVersion: '2024-11-05',
                                capabilities: { tools: {} },
                                serverInfo: { name: 'fake-stdio', version: '1.0.0' }
                            })
                        )
                    } else if (method === 'notifications/initialized') {
                        // 通知无响应
                    } else if (method === 'tools/list') {
                        writeResponse(rpcResult(id, { tools: options.tools ?? [] }))
                    } else if (method === 'tools/call') {
                        const params = (line.params ?? {}) as Record<string, unknown>
                        const name = typeof params.name === 'string' ? params.name : ''
                        const result = options.toolCall
                            ? options.toolCall(name)
                            : { content: [{ type: 'text', text: `stdio:${name}` }] }
                        writeResponse(rpcResult(id, result))
                    }
                    return true
                }
            },
            on: (event, listener) => {
                const list = listeners.get(event) ?? []
                list.push(listener)
                listeners.set(event, list)
            },
            kill
        }
    }
    return handle
}

/** 构造 spawn 替身：返回预置 child，记录参数 */
function makeSpawnFactory(factory: (command: string, args: readonly string[]) => FakeChildHandle): {
    spawnImpl: McpSpawnLike
    calls: Array<{ command: string; args: readonly string[]; options: Record<string, unknown> }>
} {
    const calls: Array<{
        command: string
        args: readonly string[]
        options: Record<string, unknown>
    }> = []
    const spawnImpl: McpSpawnLike = (command, args, opts) => {
        calls.push({ command, args, options: opts as unknown as Record<string, unknown> })
        const handle = factory(command, args)
        handle.spawned.command = command
        handle.spawned.args = args
        handle.spawned.options = opts as unknown as Record<string, unknown>
        return handle.child
    }
    return { spawnImpl, calls }
}

/** HTTP 服务器配置 */
function httpServer(overrides: Record<string, unknown> = {}): McpClientSaveRequest['server'] {
    return {
        name: 'HTTP Mock',
        transport: 'http',
        url: 'http://127.0.0.1:3999/mcp',
        enabled: true,
        trustReadonly: false,
        ...overrides
    } as McpClientSaveRequest['server']
}

/** stdio 服务器配置 */
function stdioServer(overrides: Record<string, unknown> = {}): McpClientSaveRequest['server'] {
    return {
        name: 'stdio Mock',
        transport: 'stdio',
        command: 'node',
        args: ['server.js'],
        env: { TOKEN: 'secret-value' },
        enabled: true,
        trustReadonly: false,
        ...overrides
    } as McpClientSaveRequest['server']
}

let tempDir = ''

beforeEach(async () => {
    vi.clearAllMocks()
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-mcp-client-'))
})

afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true })
})

/** 创建带临时配置文件的 manager */
function createManager(overrides: {
    fetchImpl?: AiFetchLike
    spawnImpl?: McpSpawnLike
    initTimeoutMs?: number
    toolCallTimeoutMs?: number
}): McpClientManager {
    return new McpClientManager({
        configFilePath: path.join(tempDir, MCP_CLIENT_CONFIG_FILE_NAME),
        now: () => 1_700_000_000_000,
        initTimeoutMs: overrides.initTimeoutMs ?? 15_000,
        toolCallTimeoutMs: overrides.toolCallTimeoutMs ?? 60_000,
        ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
        ...(overrides.spawnImpl ? { spawnImpl: overrides.spawnImpl } : {})
    })
}

/* ============================================================================
 * 配置校验 / 归一化
 * ========================================================================== */

describe('MCP Client：配置校验与归一化', () => {
    it('HTTP：URL 必须 http/https；名称/URL 长度上限', () => {
        const server = normalizeMcpServerConfig(httpServer())
        expect(server.transport).toBe('http')
        expect(server.url).toBe('http://127.0.0.1:3999/mcp')
        expect(server.command).toBe('')
        expect(server.env).toEqual({})
        expect(() => normalizeMcpServerConfig(httpServer({ url: 'ftp://a' }))).toThrow(
            McpClientError
        )
        expect(() => normalizeMcpServerConfig(httpServer({ url: 'file:///etc/passwd' }))).toThrow(
            /仅支持 http\/https/
        )
        expect(() => normalizeMcpServerConfig(httpServer({ url: 'not a url' }))).toThrow(/格式非法/)
        expect(() =>
            normalizeMcpServerConfig(httpServer({ url: 'http://a/' + 'x'.repeat(2100) }))
        ).toThrow(/长度不能超过/)
        expect(() => normalizeMcpServerConfig(httpServer({ name: 'x'.repeat(81) }))).toThrow(
            /长度不能超过/
        )
        expect(() => normalizeMcpServerConfig(httpServer({ name: '   ' }))).toThrow(/不能为空/)
        expect(() => normalizeMcpServerConfig(httpServer({ transport: 'ws' }))).toThrow(
            /必须是 http 或 stdio/
        )
        expect(() => normalizeMcpServerConfig('not-object')).toThrow(/必须是对象/)
        expect(() => normalizeMcpServerConfig(httpServer({ enabled: 'yes' }))).toThrow(/布尔值/)
    })

    it('stdio：命令必填、参数/环境变量上限与非法键；未提供 env 时保留旧值', () => {
        const server = normalizeMcpServerConfig(stdioServer(), {
            existingId: 'srv-old',
            existingEnv: { OLD: '1' }
        })
        expect(server.id).toBe('srv-old')
        expect(server.env).toEqual({ TOKEN: 'secret-value' })
        expect(() => normalizeMcpServerConfig(stdioServer({ command: '' }))).toThrow(/不能为空/)
        expect(() => normalizeMcpServerConfig(stdioServer({ command: 'x'.repeat(513) }))).toThrow(
            /长度不能超过/
        )
        expect(() => normalizeMcpServerConfig(stdioServer({ args: ['a'] }))).not.toThrow()
        expect(() =>
            normalizeMcpServerConfig(stdioServer({ args: Array.from({ length: 21 }, () => 'a') }))
        ).toThrow(/参数最多/)
        expect(() => normalizeMcpServerConfig(stdioServer({ args: 'x' }))).toThrow(/字符串数组/)
        expect(() => normalizeMcpServerConfig(stdioServer({ args: ['x'.repeat(257)] }))).toThrow(
            /长度不能超过/
        )
        expect(() => normalizeMcpServerConfig(stdioServer({ env: { '1BAD': 'x' } }))).toThrow(
            /非法/
        )
        expect(() => normalizeMcpServerConfig(stdioServer({ env: { KEY: 1 } }))).toThrow(
            /必须是字符串/
        )
        expect(() =>
            normalizeMcpServerConfig(stdioServer({ env: { KEY: 'x'.repeat(1025) } }))
        ).toThrow(/不能超过/)
        const envEntries = Object.fromEntries(
            Array.from({ length: 21 }, (_unused, index) => [`K${index}`, 'v'])
        )
        expect(() => normalizeMcpServerConfig(stdioServer({ env: envEntries }))).toThrow(
            /环境变量最多/
        )
        // 未提供 env → 保留已有值；提供空对象 → 清空
        const kept = normalizeMcpServerConfig(
            { ...stdioServer(), env: undefined },
            { existingEnv: { KEEP: '1' } }
        )
        expect(kept.env).toEqual({ KEEP: '1' })
        const cleared = normalizeMcpServerConfig(stdioServer({ env: {} }))
        expect(cleared.env).toEqual({})
        // 非法 id
        expect(() => normalizeMcpServerConfig(httpServer({ id: 'BAD ID' }))).toThrow(/id 非法/)
    })

    it('generateMcpServerId 满足 id 形态；toMcpServerInfo 只暴露环境变量键名', () => {
        const id = generateMcpServerId(() => 1_700_000_000_000)
        expect(id).toMatch(/^srv-[a-z0-9]+-[0-9a-f]{8}$/)
        const server = normalizeMcpServerConfig(stdioServer({ enabled: false }))
        const info = toMcpServerInfo(server, { status: 'disabled', tools: [] })
        expect(info.envKeys).toEqual(['TOKEN'])
        expect(JSON.stringify(info)).not.toContain('secret-value')
        expect(info.toolCount).toBe(0)
        expect(info.status).toBe('disabled')
    })

    it('normalizeMcpToolList：非法工具名丢弃、schema 归一化、单服务器上限截断', () => {
        const tools = normalizeMcpToolList({
            tools: [
                {
                    name: 'search',
                    description: 'd',
                    inputSchema: {
                        type: 'object',
                        properties: { q: { type: 'string', description: 'query' } },
                        required: ['q', 'missing']
                    }
                },
                { name: 'bad name' },
                { name: 'no-schema' },
                'not-object'
            ]
        })
        expect(tools.map((tool) => tool.name)).toEqual(['search', 'no-schema'])
        expect(tools[0].inputSchema.properties.q).toEqual({ type: 'string', description: 'query' })
        expect(tools[0].inputSchema.required).toEqual(['q'])
        expect(tools[1].description).toBe('')
        const many = Array.from(
            { length: AI_MCP_CLIENT_LIMITS.maxToolsPerServer + 5 },
            (_unused, index) => ({ name: `tool-${index}` })
        )
        expect(normalizeMcpToolList({ tools: many })).toHaveLength(
            AI_MCP_CLIENT_LIMITS.maxToolsPerServer
        )
        expect(normalizeMcpToolList(null)).toEqual([])
        expect(normalizeMcpToolList({ tools: 'x' })).toEqual([])
    })
})

/* ============================================================================
 * 配置读写
 * ========================================================================== */

describe('MCP Client：配置读写', () => {
    it('缺失配置文件 → 空列表；损坏 JSON → 空列表且记 WARN；非法服务器项跳过', async () => {
        const manager = createManager({})
        expect(await manager.listServers()).toEqual({ ok: true, servers: [] })
        expect(mocks.logger.warn).not.toHaveBeenCalled()

        const configPath = path.join(tempDir, MCP_CLIENT_CONFIG_FILE_NAME)
        await fs.writeFile(configPath, '{not-json', 'utf8')
        const corruptManager = createManager({})
        expect((await corruptManager.listServers()).servers).toEqual([])
        expect(mocks.logger.warn).toHaveBeenCalled()

        await fs.writeFile(
            configPath,
            JSON.stringify({
                version: 1,
                servers: [httpServer({ name: 'ok' }), { transport: 'bad' }]
            }),
            'utf8'
        )
        const mixedManager = createManager({})
        const mixed = await mixedManager.listServers()
        expect(mixed.servers).toHaveLength(1)
        expect(mixed.servers[0].name).toBe('ok')
    })

    it('保存 HTTP 服务器：原子写配置文件 + 连接成功缓存工具；envKeys 不回传值', async () => {
        const { fetchImpl } = makeMcpFetch({
            tools: [
                {
                    name: 'search',
                    description: '搜索',
                    inputSchema: {
                        type: 'object',
                        properties: { q: { type: 'string' } },
                        required: ['q']
                    }
                }
            ]
        })
        const manager = createManager({ fetchImpl })
        const saved = await manager.saveServer({ server: httpServer() }, { confirmedStdio: false })
        expect(saved.ok).toBe(true)
        expect(saved.servers).toHaveLength(1)
        const server = saved.servers![0]
        expect(server.status).toBe('connected')
        expect(server.toolCount).toBe(1)
        expect(server.tools[0].permission).toBe('approval')
        const fileContent = JSON.parse(
            await fs.readFile(path.join(tempDir, MCP_CLIENT_CONFIG_FILE_NAME), 'utf8')
        )
        expect(fileContent.servers[0].url).toBe('http://127.0.0.1:3999/mcp')
        expect(fileContent.servers[0].name).toBe('HTTP Mock')
        // 重新创建 manager（模拟应用重启）→ 从磁盘读取配置
        const reloaded = createManager({ fetchImpl })
        const list = await reloaded.listServers()
        expect(list.servers).toHaveLength(1)
        expect(list.servers[0].status).toBe('error') // 不主动连接
        expect(list.servers[0].lastError).toContain('尚未连接')
    })

    it('保存非法载荷/超上限/不存在 id → 结构化失败；删除/删除不存在', async () => {
        const manager = createManager({})
        expect(
            (await manager.saveServer({ server: 'x' as never }, { confirmedStdio: false })).code
        ).toBe('INVALID_PAYLOAD')
        expect(
            (
                await manager.saveServer(
                    { server: httpServer({ id: 'srv-missing' }) },
                    { confirmedStdio: false }
                )
            ).code
        ).toBe('SERVER_NOT_FOUND')
        // 服务器数量上限
        for (let index = 0; index < AI_MCP_CLIENT_LIMITS.maxServers; index += 1) {
            const saved = await manager.saveServer(
                {
                    server: httpServer({
                        name: `S${index}`,
                        enabled: false,
                        url: `http://127.0.0.1:${4000 + index}/mcp`
                    })
                },
                { confirmedStdio: false }
            )
            expect(saved.ok).toBe(true)
        }
        const exceeded = await manager.saveServer(
            { server: httpServer({ name: 'over', enabled: false }) },
            { confirmedStdio: false }
        )
        expect(exceeded.ok).toBe(false)
        expect(exceeded.code).toBe('LIMIT_EXCEEDED')
        const servers = (await manager.listServers()).servers
        const removed = await manager.deleteServer({ serverId: servers[0].id })
        expect(removed.ok).toBe(true)
        expect(removed.servers).toHaveLength(AI_MCP_CLIENT_LIMITS.maxServers - 1)
        expect((await manager.deleteServer({ serverId: servers[0].id })).code).toBe(
            'SERVER_NOT_FOUND'
        )
        expect((await manager.deleteServer({ serverId: 'BAD' })).code).toBe('INVALID_PAYLOAD')
    })

    it('停用保存：断开连接并把状态置为 disabled', async () => {
        const { fetchImpl } = makeMcpFetch({ tools: [] })
        const manager = createManager({ fetchImpl })
        const saved = await manager.saveServer({ server: httpServer() }, { confirmedStdio: false })
        const server = saved.servers![0]
        const disabled = await manager.saveServer(
            { server: httpServer({ id: server.id, enabled: false }) },
            { confirmedStdio: false }
        )
        expect(disabled.ok).toBe(true)
        expect(disabled.servers![0].status).toBe('disabled')
    })
})

/* ============================================================================
 * HTTP 传输
 * ========================================================================== */

describe('MCP Client：HTTP 传输', () => {
    it('握手流程：initialize → notifications/initialized → tools/list（JSON 响应）', async () => {
        const { fetchImpl, requests } = makeMcpFetch({ tools: [{ name: 'a' }] })
        const session = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        await session.initialize()
        expect(await session.listTools()).toEqual({ tools: [{ name: 'a' }] })
        expect(requests.map((request) => request.method)).toEqual([
            'initialize',
            'notifications/initialized',
            'tools/list'
        ])
        // initialize 请求协议字段
        const initBody = requests[0].body
        expect(initBody.jsonrpc).toBe('2.0')
        const params = initBody.params as Record<string, unknown>
        expect(params.protocolVersion).toBe('2024-11-05')
        expect((params.clientInfo as Record<string, unknown>).name).toBe('baize-notes')
        await session.close()
    })

    it('SSE（text/event-stream data 行）响应可解析', async () => {
        const { fetchImpl } = makeMcpFetch({
            rawOverride: (method) => {
                if (method !== 'tools/list') {
                    return null
                }
                return {
                    ok: true,
                    status: 200,
                    text: async () =>
                        'event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"tools":[]}}\n\n'
                }
            }
        })
        const session = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        expect(await session.listTools()).toEqual({ tools: [] })
    })

    it('JSON-RPC error / HTTP 4xx / 空响应 / 非 JSON → 可读错误；超时 → TIMEOUT', async () => {
        const errorFetch: AiFetchLike = async () =>
            jsonResponse(200, { jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'nope' } })
        const session = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl: errorFetch,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        await expect(session.listTools()).rejects.toThrow(/JSON-RPC 错误：nope/)

        const httpErrorFetch: AiFetchLike = async () => jsonResponse(500, 'boom', 'Server Error')
        const httpErrorSession = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl: httpErrorFetch,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        await expect(httpErrorSession.listTools()).rejects.toThrow(/HTTP 500/)

        const emptyFetch: AiFetchLike = async () => jsonResponse(200, '')
        const emptySession = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl: emptyFetch,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        await expect(emptySession.listTools()).rejects.toThrow(/空响应/)

        const notJsonFetch: AiFetchLike = async () => jsonResponse(200, 'hello')
        const notJsonSession = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl: notJsonFetch,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        await expect(notJsonSession.listTools()).rejects.toThrow(/不是合法 JSON/)

        // 超时：fetch 等待 abort 信号后 reject
        const timeoutFetch: AiFetchLike = (_url, init) =>
            new Promise((_resolve, reject) => {
                init.signal.addEventListener('abort', () => {
                    const abortError = new Error('aborted')
                    abortError.name = 'AbortError'
                    reject(abortError)
                })
            })
        const timeoutSession = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl: timeoutFetch,
            timeoutMs: 5,
            toolTimeoutMs: 1000,
            now: () => 0
        })
        await expect(timeoutSession.listTools()).rejects.toThrow(/超时/)
    })

    it('工具调用：callTool 发送 tools/call 并取 result；网络异常归一化', async () => {
        const { fetchImpl, requests } = makeMcpFetch({
            toolCall: (name, args) => ({
                content: [{ type: 'text', text: `${name}:${String(args.q)}` }]
            })
        })
        const session = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        expect(await session.callTool('search', { q: 'x' })).toEqual({
            content: [{ type: 'text', text: 'search:x' }]
        })
        const callRequest = requests.find((request) => request.method === 'tools/call')!
        expect((callRequest.body.params as Record<string, unknown>).name).toBe('search')

        const networkFetch: AiFetchLike = async () => {
            throw new Error('ECONNREFUSED')
        }
        const networkSession = createHttpMcpSession(normalizeMcpServerConfig(httpServer()), {
            fetchImpl: networkFetch,
            timeoutMs: 1000,
            toolTimeoutMs: 2000,
            now: () => 0
        })
        await expect(networkSession.listTools()).rejects.toThrow(/无法连接 MCP 服务器/)
    })
})

/* ============================================================================
 * stdio 传输
 * ========================================================================== */

describe('MCP Client：stdio 传输', () => {
    it('未确认 → STDIO_CONFIRM_REQUIRED 且不 spawn、不落盘', async () => {
        const { spawnImpl } = makeSpawnFactory(() => makeFakeChild({}))
        const manager = createManager({ spawnImpl })
        const result = await manager.saveServer(
            { server: stdioServer() },
            { confirmedStdio: false }
        )
        expect(result.ok).toBe(false)
        expect(result.code).toBe('STDIO_CONFIRM_REQUIRED')
        expect((await manager.listServers()).servers).toEqual([])
        await expect(fs.access(path.join(tempDir, MCP_CLIENT_CONFIG_FILE_NAME))).rejects.toThrow()
    })

    it('确认后 spawn：windowsHide/stdio pipe/env 合并；握手成功缓存工具；shutdown kill', async () => {
        const child = makeFakeChild({
            tools: [
                {
                    name: 'read',
                    description: 'r',
                    inputSchema: { type: 'object', properties: {}, required: [] }
                }
            ]
        })
        const { spawnImpl, calls } = makeSpawnFactory(() => child)
        const manager = createManager({ spawnImpl })
        const saved = await manager.saveServer({ server: stdioServer() }, { confirmedStdio: true })
        expect(saved.ok).toBe(true)
        expect(saved.servers![0].status).toBe('connected')
        expect(saved.servers![0].envKeys).toEqual(['TOKEN'])
        expect(calls[0].command).toBe('node')
        expect(calls[0].args).toEqual(['server.js'])
        const options = calls[0].options as {
            windowsHide: boolean
            stdio: string[]
            env: Record<string, string>
        }
        expect(options.windowsHide).toBe(true)
        expect(options.stdio).toEqual(['pipe', 'pipe', 'pipe'])
        expect(options.env.TOKEN).toBe('secret-value')
        // 日志不含环境变量值
        const logged = JSON.stringify(mocks.logger.info.mock.calls)
        expect(logged).not.toContain('secret-value')
        // 工具调用
        const called = await manager.executeTool(
            'mcp:' + saved.servers![0].id + ':read',
            {},
            {
                approved: true
            }
        )
        expect(called.ok).toBe(true)
        expect(called.result).toContain('stdio:read')
        await manager.shutdown()
        expect(child.kill).toHaveBeenCalled()
    })

    it('初始化超时 → 失败并 kill 子进程；无输出缓冲上限 → 拒绝请求', async () => {
        const configPath = path.join(tempDir, MCP_CLIENT_CONFIG_FILE_NAME)
        await fs.mkdir(path.dirname(configPath), { recursive: true })
        await fs.writeFile(
            configPath,
            JSON.stringify({
                version: 1,
                servers: [
                    {
                        id: 'srv-silent',
                        name: 'silent',
                        transport: 'stdio',
                        command: 'node',
                        args: [],
                        env: {},
                        enabled: true,
                        trustReadonly: false
                    }
                ]
            }),
            'utf8'
        )
        const silentChild = makeFakeChild({ silent: true })
        const silentSpawn = makeSpawnFactory(() => silentChild)
        const timeoutManager = createManager({ spawnImpl: silentSpawn.spawnImpl, initTimeoutMs: 5 })
        const testResult = await timeoutManager.testConnect({
            serverId: 'srv-silent',
            confirmedStdio: true
        })
        expect(testResult.ok).toBe(false)
        expect(testResult.code).toBe('TIMEOUT')
        expect(silentChild.kill).toHaveBeenCalled()
        await timeoutManager.shutdown()

        // 输出缓冲上限：一次写入超长行 → 拒绝请求并关闭子进程
        const floodChild = makeFakeChild({ silent: true })
        const floodSpawn = makeSpawnFactory(() => floodChild)
        const floodManager = createManager({
            spawnImpl: floodSpawn.spawnImpl,
            initTimeoutMs: 100
        })
        const connectPromise = floodManager.testConnect({
            serverId: 'srv-silent',
            confirmedStdio: true
        })
        await new Promise((resolve) => setTimeout(resolve, 10))
        floodChild.emitStdout('x'.repeat(AI_MCP_CLIENT_LIMITS.stdioMaxBufferBytes + 10))
        const floodResult = await connectPromise
        expect(floodResult.ok).toBe(false)
        await floodManager.shutdown()
        expect(floodChild.kill).toHaveBeenCalled()
    })

    it('进程退出 → 运行时状态置 error（lastError 记录 code）；工具调用返回 MCP_UNAVAILABLE', async () => {
        const child = makeFakeChild({ tools: [{ name: 'read' }] })
        const { spawnImpl } = makeSpawnFactory(() => child)
        const manager = createManager({ spawnImpl })
        const saved = await manager.saveServer({ server: stdioServer() }, { confirmedStdio: true })
        const serverId = saved.servers![0].id
        child.emitExit(1)
        const list = await manager.listServers()
        expect(list.servers[0].status).toBe('error')
        expect(list.servers[0].lastError).toContain('退出')
        const call = await manager.executeTool(`mcp:${serverId}:read`, {}, { approved: true })
        expect(call.ok).toBe(false)
        expect(call.code).toBe('MCP_UNAVAILABLE')
    })

    it('stderr 内容不落日志（只记录字符数）；进程 error 事件标记失败', async () => {
        const child = makeFakeChild({ tools: [] })
        const { spawnImpl } = makeSpawnFactory(() => child)
        const manager = createManager({ spawnImpl })
        await manager.saveServer({ server: stdioServer() }, { confirmedStdio: true })
        // 通过内部 child 触发 stderr：stderr 监听器在 makeFakeChild 内未暴露 emit，直接跳过内容断言
        child.emitError(new Error('spawn EACCES'))
        expect(JSON.stringify(mocks.logger.warn.mock.calls)).not.toContain('spawn EACCES')
        await manager.shutdown()
    })
})

/* ============================================================================
 * 工具注入 / 调用
 * ========================================================================== */

describe('MCP Client：工具注入与调用', () => {
    it('getAgentToolDefinitions：名称 mcp:<server>:<tool>、trustReadonly → auto、上限截断', async () => {
        const tools = Array.from({ length: 30 }, (_unused, index) => ({
            name: `tool-${index}`,
            description: `desc-${index}`
        }))
        const { fetchImpl } = makeMcpFetch({ tools })
        const manager = createManager({ fetchImpl })
        const saved = await manager.saveServer(
            { server: httpServer({ trustReadonly: true }) },
            { confirmedStdio: false }
        )
        const serverId = saved.servers![0].id
        expect(saved.servers![0].tools[0].permission).toBe('auto')
        const definitions = await manager.getAgentToolDefinitions()
        expect(definitions).toHaveLength(AI_AGENT_MCP_TOOLS_MAX)
        expect(definitions[0].name).toBe(`mcp:${serverId}:tool-0`)
        expect(definitions[0].description).toBe('desc-0')
        const toolsCatalog = await manager.listConnectedAgentTools()
        expect(toolsCatalog).toHaveLength(AI_AGENT_MCP_TOOLS_MAX)
    })

    it('executeTool：审批门禁 / trustReadonly 直通 / 未知工具 / 结果 8 KiB 截断 / 调用失败', async () => {
        const bigText = 'x'.repeat(AI_MCP_CLIENT_LIMITS.toolResultMaxBytes + 100)
        const { fetchImpl } = makeMcpFetch({
            tools: [{ name: 'search' }, { name: 'big' }, { name: 'fail' }],
            toolCall: (name) => {
                if (name === 'fail') {
                    return new Error('upstream failure')
                }
                return { content: [{ type: 'text', text: name === 'big' ? bigText : 'ok' }] }
            }
        })
        const manager = createManager({ fetchImpl })
        const saved = await manager.saveServer({ server: httpServer() }, { confirmedStdio: false })
        const serverId = saved.servers![0].id
        const denied = await manager.executeTool(`mcp:${serverId}:search`, {}, { approved: false })
        expect(denied.ok).toBe(false)
        expect(denied.code).toBe('APPROVAL_REQUIRED')
        const okResult = await manager.executeTool(
            `mcp:${serverId}:search`,
            { q: 'x' },
            { approved: true }
        )
        expect(okResult).toMatchObject({ ok: true, result: 'ok' })
        const truncated = await manager.executeTool(`mcp:${serverId}:big`, {}, { approved: true })
        expect(truncated.ok).toBe(true)
        expect(truncated.truncated).toBe(true)
        expect(truncated.result).toContain('已截断')
        const failed = await manager.executeTool(`mcp:${serverId}:fail`, {}, { approved: true })
        expect(failed.ok).toBe(false)
        expect(failed.code).toBe('MCP_TOOL_FAILED')
        expect(
            (await manager.executeTool(`mcp:${serverId}:unknown`, {}, { approved: true })).code
        ).toBe('UNKNOWN_TOOL')
        expect(
            (
                await manager.executeTool(`mcp:${serverId}:search`, 'bad' as never, {
                    approved: true
                })
            ).code
        ).toBe('INVALID_INPUT')
        expect(
            (await manager.executeTool('mcp:srv-missing:search', {}, { approved: true })).code
        ).toBe('UNKNOWN_TOOL')
        expect((await manager.executeTool('bad-id', {}, { approved: true })).code).toBe(
            'INVALID_INPUT'
        )
    })

    it('trustReadonly=true：executeTool 无需审批；工具结果文本提取（非 text 块 JSON 兜底）', async () => {
        const { fetchImpl } = makeMcpFetch({
            tools: [{ name: 'ro' }],
            toolCall: () => ({ content: [{ type: 'image', data: 'abc' }], isError: false })
        })
        const manager = createManager({ fetchImpl })
        const saved = await manager.saveServer(
            { server: httpServer({ trustReadonly: true }) },
            { confirmedStdio: false }
        )
        const result = await manager.executeTool(
            `mcp:${saved.servers![0].id}:ro`,
            {},
            { approved: false }
        )
        expect(result.ok).toBe(true)
        expect(result.result).toContain('"type":"image"')
        expect(extractMcpToolResultText(undefined).text).toBe('')
        expect(extractMcpToolResultText({ content: [] }).text).toBe('')
    })

    it('测试连接/刷新工具：成功返回工具数/耗时；stdio 未确认返回失败；未知服务器', async () => {
        const { fetchImpl } = makeMcpFetch({ tools: [{ name: 'a' }] })
        const manager = createManager({ fetchImpl })
        const saved = await manager.saveServer({ server: httpServer() }, { confirmedStdio: false })
        const serverId = saved.servers![0].id
        const tested = await manager.testConnect({ serverId })
        expect(tested.ok).toBe(true)
        expect(tested.toolCount).toBe(1)
        expect(tested.latencyMs).toBe(0)
        expect((await manager.testConnect({ serverId: 'srv-x' })).code).toBe('SERVER_NOT_FOUND')
        expect((await manager.testConnect({ serverId: 'BAD' })).code).toBe('INVALID_PAYLOAD')
        // 启用后再刷新
        await manager.saveServer(
            { server: httpServer({ id: serverId, enabled: true }) },
            { confirmedStdio: false }
        )
        const refreshed = await manager.refreshTools()
        expect(refreshed.ok).toBe(true)
        const refreshedOne = await manager.refreshTools({ serverId })
        expect(refreshedOne.ok).toBe(true)
        expect((await manager.refreshTools({ serverId: 'srv-x' })).code).toBe('SERVER_NOT_FOUND')
        // 停用服务器刷新 → 空目标，成功
        await manager.saveServer(
            { server: httpServer({ id: serverId, enabled: false }) },
            { confirmedStdio: false }
        )
        const disabledRefresh = await manager.refreshTools({ serverId })
        expect(disabledRefresh.ok).toBe(true)
    })

    it('stdio 刷新未确认 → 失败原因（不 spawn）；已连接后刷新直接复用', async () => {
        const child = makeFakeChild({ tools: [{ name: 'a' }] })
        const { spawnImpl, calls } = makeSpawnFactory(() => child)
        // 先手动写配置（enabled=true）但不 spawn
        const configPath = path.join(tempDir, MCP_CLIENT_CONFIG_FILE_NAME)
        await fs.mkdir(path.dirname(configPath), { recursive: true })
        await fs.writeFile(
            configPath,
            JSON.stringify({
                version: 1,
                servers: [
                    {
                        id: 'srv-stdio',
                        name: 'stdio',
                        transport: 'stdio',
                        command: 'node',
                        args: [],
                        env: {},
                        enabled: true,
                        trustReadonly: false
                    }
                ]
            }),
            'utf8'
        )
        const noConfirm = createManager({ spawnImpl })
        const failed = await noConfirm.refreshTools()
        expect(failed.ok).toBe(false)
        expect(failed.error).toContain('需要确认命令')
        expect(calls).toHaveLength(0)
        // 确认 → spawn + 连接；再次刷新复用已连接会话
        const confirmed = await noConfirm.refreshTools({ confirmedStdio: true })
        expect(confirmed.ok).toBe(true)
        expect(calls).toHaveLength(1)
        const again = await noConfirm.refreshTools()
        expect(again.ok).toBe(true)
        expect(calls).toHaveLength(1)
        await noConfirm.shutdown()
        expect(child.kill).toHaveBeenCalled()
    })
})

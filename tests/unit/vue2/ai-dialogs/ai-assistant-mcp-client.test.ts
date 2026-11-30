// @vitest-environment jsdom
/**
 * 1.5.8 Wave 3：MCP 客户端设置 UI + 纯函数单测
 * （`system-setting/AiAssistantPanel.vue` MCP 页「MCP 客户端」区 + `ai-assistant-mcp.ts`）
 *
 * 覆盖：
 * 1. 纯函数：草稿创建/回填、参数与环境变量文本解析、表单校验（HTTP/stdio）、
 *    stdio 二次确认展示行、列表结构归一化、状态/传输 i18n 键在双语言词典可解析；
 * 2. UI：进入 MCP 节点读取服务器列表；空态/列表渲染（名称/传输/状态/工具数/环境变量键）；
 *    HTTP 添加保存（MCP.CLIENT_SAVE）；stdio 启用保存必须先弹二次确认（展示完整命令/
 *    参数/环境变量键名，不含值），确认后携带 confirmedStdio:true；
 *    stdio 测试连接同样二次确认；删除调用 CLIENT_DELETE；失败原因可见。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

import AiAssistantPanel from '@renderer/components/dialogs/complex/system-setting/AiAssistantPanel.vue'
import { t } from '@renderer/common/i18n'
import { IPC } from '../../../../src/shared/ipc-channels'
import type { AiConfigSnapshot } from '../../../../src/shared/types/ai'
import type {
    McpClientDeleteResult,
    McpClientListResult,
    McpClientSaveResult,
    McpClientServerInfo,
    McpClientTestConnectResult,
    McpServerStatus
} from '../../../../src/shared/types/ipc'
import {
    MCP_CLIENT_STATUS_LABEL_KEYS,
    MCP_CLIENT_TRANSPORT_LABEL_KEYS,
    buildMcpStdioConfirmPreview,
    createMcpClientServerDraft,
    draftFromMcpClientServer,
    normalizeMcpClientServers,
    parseMcpClientArgsText,
    parseMcpClientEnvText,
    validateMcpClientServerDraft
} from '@renderer/components/dialogs/complex/system-setting/ai-assistant-mcp'
import { translate } from '../../../../src/shared/i18n'

const EMPTY_AI_SNAPSHOT: AiConfigSnapshot = {
    enabled: false,
    models: [],
    defaultModelId: null,
    apiKeyStorage: 'safe'
}

const STOPPED_STATUS: McpServerStatus = {
    enabled: false,
    running: false,
    port: 0,
    token: '',
    url: '',
    toolCount: 7,
    preferredPort: null
}

/** 服务器信息样例（HTTP 已连接） */
function makeServer(overrides: Partial<McpClientServerInfo> = {}): McpClientServerInfo {
    return {
        id: 'srv-1',
        name: '本地 HTTP 服务器',
        transport: 'http',
        url: 'http://127.0.0.1:3000/mcp',
        command: '',
        args: [],
        envKeys: [],
        enabled: true,
        trustReadonly: false,
        status: 'connected',
        toolCount: 2,
        tools: [
            {
                name: 'search',
                description: '搜索',
                inputSchema: {
                    type: 'object',
                    properties: { q: { type: 'string' } },
                    required: []
                },
                permission: 'approval'
            }
        ],
        ...overrides
    }
}

/** 服务器列表响应 */
function listResult(servers: McpClientServerInfo[]): McpClientListResult {
    return { ok: true, servers }
}

let wrappers: VueWrapper[] = []
let invoke: ReturnType<typeof vi.fn>

/** 挂载面板并注册卸载 */
function mountPanel(): VueWrapper {
    const wrapper = mount(AiAssistantPanel, {
        global: { stubs: { teleport: true } },
        attachTo: document.body
    }) as VueWrapper
    wrappers.push(wrapper)
    return wrapper
}

/** 切换 MCP 节点 */
async function switchToMcp(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('[data-nav-id="mcp"]').trigger('click')
    await flushPromises()
}

/**
 * 按通道分流 stub：默认 MCP 客户端列表 1 个已连接 HTTP 服务器；
 * SAVE/DELETE/TEST/REFRESH 可定制返回值。
 */
function stubIpc(
    options: {
        servers?: McpClientServerInfo[]
        save?: (payload: unknown) => McpClientSaveResult
        deleteResult?: (payload: unknown) => McpClientDeleteResult
        test?: (payload: unknown) => McpClientTestConnectResult
        refresh?: (payload: unknown) => unknown
    } = {}
): void {
    invoke = vi.fn().mockImplementation((channel: string, payload?: unknown) => {
        if (channel === IPC.AI.GET_CONFIG) {
            return Promise.resolve(EMPTY_AI_SNAPSHOT)
        }
        if (channel === IPC.MCP.GET_STATUS) {
            return Promise.resolve(STOPPED_STATUS)
        }
        if (channel === IPC.MCP.CLIENT_LIST) {
            return Promise.resolve(listResult(options.servers ?? [makeServer()]))
        }
        if (channel === IPC.MCP.CLIENT_REFRESH_TOOLS) {
            return Promise.resolve(
                options.refresh?.(payload) ?? {
                    ok: true,
                    servers: options.servers ?? [makeServer()]
                }
            )
        }
        if (channel === IPC.MCP.CLIENT_SAVE) {
            return Promise.resolve(
                options.save?.(payload) ?? { ok: true, servers: options.servers ?? [makeServer()] }
            )
        }
        if (channel === IPC.MCP.CLIENT_DELETE) {
            return Promise.resolve(options.deleteResult?.(payload) ?? { ok: true, servers: [] })
        }
        if (channel === IPC.MCP.CLIENT_TEST_CONNECT) {
            return Promise.resolve(
                options.test?.(payload) ?? { ok: true, toolCount: 2, latencyMs: 12 }
            )
        }
        return Promise.resolve(undefined)
    })
    vi.stubGlobal('electron', { ipcRenderer: { invoke } })
}

/** 取某通道调用 */
function callsOf(channel: string): unknown[][] {
    return invoke.mock.calls.filter((call) => call[0] === channel)
}

beforeEach(() => {
    stubIpc()
})

afterEach(() => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) {
            wrapper.unmount()
        }
    }
    wrappers = []
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('MCP 客户端：纯函数', () => {
    it('草稿创建/回填：HTTP/stdio 缺省名称、编辑回填只保留环境变量键名', () => {
        const httpDraft = createMcpClientServerDraft('http')
        expect(httpDraft).toMatchObject({
            id: '',
            name: 'MCP HTTP Server',
            transport: 'http',
            enabled: false,
            trustReadonly: false
        })
        expect(createMcpClientServerDraft('stdio').name).toBe('MCP stdio Server')
        const draft = draftFromMcpClientServer(
            makeServer({
                transport: 'stdio',
                command: 'node',
                args: ['server.js'],
                envKeys: ['TOKEN', 'DEBUG']
            })
        )
        expect(draft.argsText).toBe('server.js')
        expect(draft.envText).toBe('TOKEN=\nDEBUG=')
    })

    it('参数解析：每行一个、忽略空行、上限 20 个/256 字符', () => {
        expect(parseMcpClientArgsText(' a \n\nb ')).toEqual({ ok: true, args: ['a', 'b'] })
        expect(
            (
                parseMcpClientArgsText(Array.from({ length: 21 }, () => 'a').join('\n')) as {
                    ok: false
                    errorKey: string
                }
            ).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientArgsTooMany')
        expect(
            (parseMcpClientArgsText('x'.repeat(257)) as { ok: false; errorKey: string }).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientArgTooLong')
    })

    it('环境变量解析：KEY=VALUE、空值键保留、非法键/超限报错', () => {
        const parsed = parseMcpClientEnvText('TOKEN=abc\nDEBUG=\n\nPATH=x=y')
        expect(parsed).toEqual({
            ok: true,
            env: { TOKEN: 'abc', PATH: 'x=y' },
            emptyValueKeys: ['DEBUG']
        })
        expect((parseMcpClientEnvText('1BAD=x') as { errorKey: string }).errorKey).toBe(
            'dialogRenderer.aiAssistant.mcpClientEnvKeyInvalid'
        )
        expect(
            (
                parseMcpClientEnvText('A=x'.repeat(1) + '\n' + 'B'.repeat(129) + '=1') as {
                    errorKey: string
                }
            ).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientEnvKeyTooLong')
        expect(
            (parseMcpClientEnvText(`KEY=${'x'.repeat(1025)}`) as { errorKey: string }).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientEnvValueTooLong')
        expect(
            (
                parseMcpClientEnvText(
                    Array.from({ length: 21 }, (_u, i) => `K${i}=1`).join('\n')
                ) as {
                    errorKey: string
                }
            ).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientEnvTooMany')
    })

    it('表单校验：名称/URL/命令/上限；HTTP 与 stdio 载荷结构', () => {
        expect(
            (
                validateMcpClientServerDraft(createMcpClientServerDraft('http')) as {
                    ok: false
                    errorKey: string
                }
            ).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientUrlRequired')
        const httpDraft = { ...createMcpClientServerDraft('http'), name: 'S', url: 'ftp://a' }
        expect(
            (validateMcpClientServerDraft(httpDraft) as { ok: false; errorKey: string }).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientUrlInvalid')
        const okHttp = validateMcpClientServerDraft({
            ...createMcpClientServerDraft('http'),
            name: 'S',
            url: 'https://example.com/mcp',
            enabled: true,
            trustReadonly: true
        })
        expect(okHttp.ok).toBe(true)
        if (okHttp.ok) {
            expect(okHttp.request).toEqual({
                name: 'S',
                transport: 'http',
                url: 'https://example.com/mcp',
                enabled: true,
                trustReadonly: true
            })
        }
        const stdioDraft = {
            ...createMcpClientServerDraft('stdio'),
            name: 'stdio S',
            command: 'npx',
            argsText: 'server\n--port\n3000',
            envText: 'TOKEN=abc',
            enabled: true
        }
        const okStdio = validateMcpClientServerDraft(stdioDraft)
        expect(okStdio.ok).toBe(true)
        if (okStdio.ok) {
            expect(okStdio.request.args).toEqual(['server', '--port', '3000'])
            expect(okStdio.request.env).toEqual({ TOKEN: 'abc' })
            expect(okStdio.keepExistingEnv).toBe(false)
        }
        // 编辑已有 stdio 且 env 全空 → 省略 env（保留原值）
        const editDraft = { ...stdioDraft, id: 'srv-1', envText: 'TOKEN=' }
        const editValidation = validateMcpClientServerDraft(editDraft)
        expect(editValidation.ok).toBe(true)
        if (editValidation.ok) {
            expect(editValidation.request.env).toBeUndefined()
            expect(editValidation.keepExistingEnv).toBe(true)
        }
        // 空命令/超长名称
        expect(
            (
                validateMcpClientServerDraft({
                    ...stdioDraft,
                    command: ' '
                }) as { ok: false; errorKey: string }
            ).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientCommandRequired')
        expect(
            (
                validateMcpClientServerDraft({
                    ...stdioDraft,
                    name: 'x'.repeat(81)
                }) as { ok: false; errorKey: string }
            ).errorKey
        ).toBe('dialogRenderer.aiAssistant.mcpClientNameTooLong')
    })

    it('stdio 二次确认展示：完整命令行 + 参数 + 环境变量键名（不含值）', () => {
        const preview = buildMcpStdioConfirmPreview({
            command: 'npx',
            args: ['server', '--port', '3000'],
            env: { TOKEN: 'secret' }
        })
        expect(preview.commandLine).toBe('npx server --port 3000')
        expect(preview.args).toEqual(['server', '--port', '3000'])
        expect(preview.envKeys).toEqual(['TOKEN'])
        expect(JSON.stringify(preview)).not.toContain('secret')
        const fromKeys = buildMcpStdioConfirmPreview({
            command: 'node',
            args: [],
            envKeys: ['A', 'B']
        })
        expect(fromKeys.envKeys).toEqual(['A', 'B'])
    })

    it('列表结构归一化：非法项丢弃、缺省字段补齐', () => {
        const normalized = normalizeMcpClientServers({
            ok: true,
            servers: [
                {
                    id: 'srv-1',
                    name: 'S',
                    transport: 'http',
                    status: 'connected',
                    enabled: true,
                    tools: [{ name: 'a' }, { name: '' }, 'bad'],
                    toolCount: 1
                },
                { id: 'srv-2', transport: 'stdio', command: 'node', envKeys: ['K'] },
                { transport: 'http' },
                'bad'
            ]
        })
        expect(normalized).toHaveLength(2)
        expect(normalized![0].tools).toHaveLength(1)
        expect(normalized![0].status).toBe('connected')
        expect(normalized![1].status).toBe('disabled')
        expect(normalized![1].envKeys).toEqual(['K'])
        expect(normalizeMcpClientServers({ ok: false, servers: [] })).toBeNull()
        expect(normalizeMcpClientServers(null)).toBeNull()
        expect(normalizeMcpClientServers({ ok: true, servers: 'x' })).toBeNull()
    })

    it('状态/传输 i18n 键在中英词典均可解析', () => {
        const zh = 'zh-CN'
        const en = 'en-US'
        for (const key of [
            ...Object.values(MCP_CLIENT_STATUS_LABEL_KEYS),
            ...Object.values(MCP_CLIENT_TRANSPORT_LABEL_KEYS),
            'dialogRenderer.aiAssistant.mcpClientTitle',
            'dialogRenderer.aiAssistant.mcpStdioConfirmWarning'
        ]) {
            expect(translate(key, zh), key).not.toBe(key)
            expect(translate(key, en), key).not.toBe(key)
        }
    })
})

describe('MCP 客户端：设置页 UI', () => {
    it('进入 MCP 节点：读取服务器列表并展示名称/传输/状态/工具数/环境变量键', async () => {
        stubIpc({
            servers: [
                makeServer(),
                makeServer({
                    id: 'srv-2',
                    name: 'stdio 服务器',
                    transport: 'stdio',
                    url: '',
                    command: 'node',
                    args: ['server.js'],
                    envKeys: ['TOKEN'],
                    status: 'error',
                    toolCount: 0,
                    lastError: '连接超时',
                    enabled: false
                })
            ]
        })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        expect(callsOf(IPC.MCP.CLIENT_LIST)).toHaveLength(1)
        const items = wrapper.findAll('[data-testid="mcp-client-item"]')
        expect(items).toHaveLength(2)
        expect(items[0].text()).toContain('本地 HTTP 服务器')
        expect(items[0].text()).toContain(t(MCP_CLIENT_TRANSPORT_LABEL_KEYS.http))
        expect(items[0].text()).toContain(t(MCP_CLIENT_STATUS_LABEL_KEYS.connected))
        expect(items[0].text()).toContain(
            t('dialogRenderer.aiAssistant.mcpClientToolCount', { count: 2 })
        )
        expect(items[0].find('[data-testid="mcp-client-endpoint"]').text()).toContain(
            'http://127.0.0.1:3000/mcp'
        )
        expect(items[1].text()).toContain('TOKEN')
        expect(items[1].find('[data-testid="mcp-client-last-error"]').text()).toBe('连接超时')
    })

    it('空列表展示空态；添加 HTTP 服务器 → MCP.CLIENT_SAVE（无 confirmedStdio）', async () => {
        stubIpc({ servers: [] })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        expect(wrapper.find('[data-testid="mcp-client-empty"]').exists()).toBe(true)
        await wrapper.find('[data-testid="mcp-client-add"]').trigger('click')
        await wrapper.find('[data-testid="mcp-client-name"]').setValue('我的服务器')
        await wrapper.find('[data-testid="mcp-client-url"]').setValue('http://127.0.0.1:4000/mcp')
        await wrapper.find('[data-testid="mcp-client-save"]').trigger('click')
        await flushPromises()
        const saveCalls = callsOf(IPC.MCP.CLIENT_SAVE)
        expect(saveCalls).toHaveLength(1)
        const payload = saveCalls[0][1] as {
            server: Record<string, unknown>
            confirmedStdio?: boolean
        }
        expect(payload.server).toMatchObject({
            name: '我的服务器',
            transport: 'http',
            url: 'http://127.0.0.1:4000/mcp',
            enabled: false,
            trustReadonly: false
        })
        expect(payload.confirmedStdio).toBeUndefined()
        // 保存成功提示 + 表单关闭
        expect(wrapper.find('[data-testid="mcp-client-form"]').exists()).toBe(false)
        await flushPromises()
        expect(wrapper.find('[data-testid="mcp-client-success"]').exists()).toBe(true)
    })

    it('stdio 启用保存：先弹二次确认（展示完整命令/参数/环境变量键名，不含值），确认后 confirmedStdio:true', async () => {
        stubIpc({ servers: [] })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        await wrapper.find('[data-testid="mcp-client-add"]').trigger('click')
        await wrapper.find('[data-testid="mcp-client-name"]').setValue('stdio 服务器')
        // 切到 stdio
        const transportRadios = wrapper.findAll('[data-testid="mcp-client-transport"]')
        await transportRadios[1].setValue()
        await wrapper.find('[data-testid="mcp-client-command"]').setValue('npx')
        await wrapper
            .find('[data-testid="mcp-client-args"]')
            .setValue('-y\n@modelcontextprotocol/server-filesystem')
        await wrapper.find('[data-testid="mcp-client-env"]').setValue('TOKEN=super-secret-value')
        await wrapper.find('[data-testid="mcp-client-form-enabled"]').setValue(true)
        await wrapper.find('[data-testid="mcp-client-save"]').trigger('click')
        await flushPromises()
        // 尚未保存，先出现确认框
        expect(callsOf(IPC.MCP.CLIENT_SAVE)).toHaveLength(0)
        const confirmCommand = wrapper.find('[data-testid="mcp-stdio-confirm-command"]').text()
        expect(confirmCommand).toContain('npx -y @modelcontextprotocol/server-filesystem')
        expect(wrapper.find('[data-testid="mcp-stdio-confirm-args"]').text()).toContain('-y')
        expect(wrapper.find('[data-testid="mcp-stdio-confirm-env"]').text()).toContain('TOKEN')
        // 值不展示在确认框
        expect(wrapper.find('.mcp-stdio-confirm').text()).not.toContain('super-secret-value')
        await wrapper.find('[data-testid="mcp-stdio-confirm-apply"]').trigger('click')
        await flushPromises()
        const saveCalls = callsOf(IPC.MCP.CLIENT_SAVE)
        expect(saveCalls).toHaveLength(1)
        const payload = saveCalls[0][1] as {
            server: Record<string, unknown>
            confirmedStdio?: boolean
        }
        expect(payload.confirmedStdio).toBe(true)
        expect(payload.server).toMatchObject({
            transport: 'stdio',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem'],
            env: { TOKEN: 'super-secret-value' },
            enabled: true
        })
    })

    it('stdio 二次确认取消 → 不保存；stdio 测试连接同样需确认后携带 confirmedStdio', async () => {
        stubIpc({
            servers: [
                makeServer({
                    id: 'srv-stdio',
                    name: 'stdio S',
                    transport: 'stdio',
                    url: '',
                    command: 'node',
                    args: ['server.js'],
                    envKeys: ['TOKEN'],
                    enabled: true
                })
            ]
        })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        // 测试连接 → 确认框
        await wrapper.find('[data-testid="mcp-client-test"]').trigger('click')
        await flushPromises()
        expect(callsOf(IPC.MCP.CLIENT_TEST_CONNECT)).toHaveLength(0)
        expect(wrapper.find('[data-testid="mcp-stdio-confirm-command"]').text()).toContain(
            'node server.js'
        )
        await wrapper.find('[data-testid="mcp-stdio-confirm-cancel"]').trigger('click')
        await wrapper.findAll('[data-testid="mcp-client-test"]')[0].trigger('click')
        await flushPromises()
        await wrapper.find('[data-testid="mcp-stdio-confirm-apply"]').trigger('click')
        await flushPromises()
        const testCalls = callsOf(IPC.MCP.CLIENT_TEST_CONNECT)
        expect(testCalls).toHaveLength(1)
        expect(testCalls[0][1]).toEqual({ serverId: 'srv-stdio', confirmedStdio: true })
    })

    it('删除服务器 → MCP.CLIENT_DELETE；刷新 → MCP.CLIENT_REFRESH_TOOLS', async () => {
        stubIpc({ servers: [makeServer()] })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        await wrapper.find('[data-testid="mcp-client-refresh"]').trigger('click')
        await flushPromises()
        expect(callsOf(IPC.MCP.CLIENT_REFRESH_TOOLS)).toHaveLength(1)
        await wrapper.find('[data-testid="mcp-client-delete"]').trigger('click')
        await flushPromises()
        expect(callsOf(IPC.MCP.CLIENT_DELETE)).toEqual([
            [IPC.MCP.CLIENT_DELETE, { serverId: 'srv-1' }]
        ])
    })

    it('保存失败：错误可见且表单保留（不静默）', async () => {
        stubIpc({
            servers: [],
            save: () => ({ ok: false, code: 'STDIO_CONFIRM_REQUIRED', error: '需要确认命令' })
        })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        await wrapper.find('[data-testid="mcp-client-add"]').trigger('click')
        await wrapper.find('[data-testid="mcp-client-name"]').setValue('S')
        await wrapper.find('[data-testid="mcp-client-url"]').setValue('http://127.0.0.1:5000/mcp')
        await wrapper.find('[data-testid="mcp-client-save"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="mcp-client-error"]').text()).toContain('需要确认命令')
        expect(wrapper.find('[data-testid="mcp-client-form"]').exists()).toBe(true)
    })

    it('列表读取失败（返回非法结构）→ 可读错误提示', async () => {
        invoke = vi.fn().mockImplementation((channel: string) => {
            if (channel === IPC.AI.GET_CONFIG) {
                return Promise.resolve(EMPTY_AI_SNAPSHOT)
            }
            if (channel === IPC.MCP.GET_STATUS) {
                return Promise.resolve(STOPPED_STATUS)
            }
            if (channel === IPC.MCP.CLIENT_LIST) {
                return Promise.resolve({ ok: false, servers: [], error: '读取失败' })
            }
            return Promise.resolve(undefined)
        })
        vi.stubGlobal('electron', { ipcRenderer: { invoke } })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        expect(wrapper.find('[data-testid="mcp-client-error"]').text()).toBe('读取失败')
    })
})

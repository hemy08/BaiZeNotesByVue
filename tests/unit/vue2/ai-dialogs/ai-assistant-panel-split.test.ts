// @vitest-environment jsdom
/**
 * 1.5.7 体验调整：AI 助手配置左右分栏 + 三节点导航树单测
 * （`system-setting/AiAssistantPanel.vue` + `AiAssistantApiSection.vue`）
 *
 * 覆盖点（对应用户需求与参考图）：
 * 1. 左右布局：左侧 `role="tree"` 导航树（模型 / MCP / API）+ 右侧内容区按节点切换，
 *    未选中节点内容不渲染；模型数 / MCP 运行态徽标；
 * 2. 导航树 ARIA（tree/treeitem、aria-selected / aria-expanded / aria-controls）与键盘
 *    （上下键移动焦点 + 循环、Home/End、Enter/空格激活）；
 * 3. 切节点保留面板状态：模型新增表单草稿跨节点不丢失；
 * 4. 模型页「本地模型 / API 模型」两 tab 表单：参考图默认值（Ollama/LM Studio /
 *    OpenAI）、提供商切换只替换默认值不覆盖自定义输入、键盘左右切换、
 *    「测试模型」未保存时提示先保存（无未保存模型的 IPC 探测通道）；
 * 5. API 页：无远程模型空态 + 引导去模型页添加 API 模型；远程模型卡片（端点 / 密钥状态 /
 *    默认徽标）；编辑跳模型页；测试连接复用 AI.CHAT；清除密钥复用 clearApiKey 保存链路；
 *    本地模型不出现；密钥存储 / 隐私说明；
 * 6. MCP 页本地代理占位：8 个代理 + 未检测状态 + 检测提示；复制 MCP 配置（运行态包含
 *    URL / 令牌；未运行时禁用并提示；无令牌时写入补令牌提示；剪贴板失败可见提示）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'

import AiAssistantPanel from '@renderer/components/dialogs/complex/system-setting/AiAssistantPanel.vue'
import { t } from '@renderer/common/i18n'
import { IPC } from '../../../../src/shared/ipc-channels'
import type {
    AiConfigSnapshot,
    AiModelConfig,
    AiSaveConfigRequest
} from '../../../../src/shared/types/ai'
import type { McpServerStatus } from '../../../../src/shared/types/ipc'
import type { LocalAgentDetection } from '../../../../src/shared/types/ai'

/** 构造模型配置（默认本地 Ollama；局部覆盖） */
function model(overrides: Partial<AiModelConfig> = {}): AiModelConfig {
    return {
        id: `ai-model-${Math.random().toString(36).slice(2, 10)}`,
        name: '本地 Qwen',
        provider: 'local',
        localProvider: 'ollama',
        baseUrl: '',
        model: 'qwen2.5',
        ...overrides
    }
}

/** 构造配置快照（默认关闭 + 无模型 + 安全存储） */
function snapshot(overrides: Partial<AiConfigSnapshot> = {}): AiConfigSnapshot {
    return {
        enabled: false,
        models: [],
        defaultModelId: null,
        apiKeyStorage: 'safe',
        ...overrides
    }
}

/** 已停止的 MCP 状态 */
function stoppedStatus(preferredPort: number | null = null): McpServerStatus {
    return {
        enabled: false,
        running: false,
        port: 0,
        token: '',
        url: '',
        toolCount: 7,
        preferredPort
    }
}

const RUNNING_TOKEN = 'b'.repeat(64)

/** 运行中的 MCP 状态 */
function runningStatus(overrides: Partial<McpServerStatus> = {}): McpServerStatus {
    return {
        enabled: true,
        running: true,
        port: 3847,
        token: RUNNING_TOKEN,
        url: 'http://127.0.0.1:3847/mcp',
        toolCount: 7,
        preferredPort: 3847,
        ...overrides
    }
}

/** 主进程 AI 配置存储的轻量替身（按保存载荷增量更新快照与密钥状态） */
class FakeAiConfigStore {
    snapshot: AiConfigSnapshot
    keys = new Set<string>()

    constructor(initial: AiConfigSnapshot) {
        this.snapshot = initial
        for (const item of initial.models) {
            if (item.apiKeyConfigured === true) this.keys.add(item.id)
        }
    }

    save(payload: AiSaveConfigRequest): AiConfigSnapshot {
        const next: AiConfigSnapshot = {
            ...this.snapshot,
            models: this.snapshot.models.map((item) => ({ ...item }))
        }
        if (payload.enabled !== undefined) next.enabled = payload.enabled
        if (payload.models !== undefined) {
            next.models = payload.models.map((item) => ({ ...item }))
            for (const modelId of [...this.keys]) {
                if (!next.models.some((item) => item.id === modelId)) this.keys.delete(modelId)
            }
        }
        if (payload.defaultModelId !== undefined) next.defaultModelId = payload.defaultModelId
        if (payload.modelApiKey) {
            if (payload.modelApiKey.clearApiKey === true) {
                this.keys.delete(payload.modelApiKey.modelId)
            } else if (typeof payload.modelApiKey.apiKey === 'string') {
                this.keys.add(payload.modelApiKey.modelId)
            }
        }
        if (
            next.defaultModelId !== null &&
            !next.models.some((item) => item.id === next.defaultModelId)
        ) {
            next.defaultModelId = next.models[0]?.id ?? null
        }
        next.models = next.models.map((item) => ({
            ...item,
            apiKeyConfigured: this.keys.has(item.id)
        }))
        this.snapshot = next
        return next
    }
}

let wrappers: VueWrapper[] = []
let invoke: ReturnType<typeof vi.fn>
let aiStore: FakeAiConfigStore
let mcpState: McpServerStatus
/** 本地代理检测返回的模拟实现（按用例覆盖；默认空数组 = 全部未返回） */
let detectLocalAgentsImpl: () => Promise<unknown>

/** 构造单条本地代理检测结果（默认 Claude Code 已安装） */
function detection(overrides: Partial<LocalAgentDetection> = {}): LocalAgentDetection {
    return {
        id: 'claude-code',
        name: 'Claude Code',
        installed: true,
        version: '2.1.0',
        path: 'C:\\fake\\bin\\claude.cmd',
        ...overrides
    }
}

function mountPanel(): VueWrapper {
    const wrapper = mount(AiAssistantPanel, {
        global: { stubs: { teleport: true } },
        attachTo: document.body
    }) as VueWrapper
    wrappers.push(wrapper)
    return wrapper
}

function callsOf(channel: string): unknown[][] {
    return invoke.mock.calls.filter((call) => call[0] === channel)
}

function lastSavePayload(): AiSaveConfigRequest {
    const calls = callsOf(IPC.AI.SAVE_CONFIG)
    expect(calls.length).toBeGreaterThan(0)
    return calls[calls.length - 1][1] as AiSaveConfigRequest
}

/** 切换左侧导航树节点 */
async function switchNav(wrapper: VueWrapper, id: 'models' | 'mcp' | 'api'): Promise<void> {
    await wrapper.find(`[data-nav-id="${id}"]`).trigger('click')
    await flushPromises()
}

/** 打开添加模型表单（默认本地 tab） */
async function openAddForm(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('.ai-add-model-btn').trigger('click')
    await flushPromises()
}

beforeEach(() => {
    aiStore = new FakeAiConfigStore(snapshot())
    mcpState = stoppedStatus()
    detectLocalAgentsImpl = async () => []
    invoke = vi.fn(async (channel: string, payload?: unknown) => {
        if (channel === IPC.AI.GET_CONFIG) return aiStore.snapshot
        if (channel === IPC.AI.SAVE_CONFIG) {
            return { ok: true, config: aiStore.save(payload as AiSaveConfigRequest) }
        }
        if (channel === IPC.AI.CHAT) {
            return {
                ok: true,
                content: '连接成功：服务可达，模型可用（10ms）',
                model: 'qwen2.5'
            }
        }
        if (channel === IPC.AI.QUERY_RUNNING_MODELS) {
            return { ok: true, source: 'builtin', output: '未检测到运行中的模型', models: [] }
        }
        if (channel === IPC.AI.DETECT_LOCAL_AGENTS) {
            return detectLocalAgentsImpl()
        }
        if (channel === IPC.MCP.GET_STATUS) return mcpState
        if (channel === IPC.MCP.SET_ENABLED) {
            const request = payload as { enabled: boolean }
            mcpState = request.enabled ? runningStatus() : stoppedStatus(mcpState.preferredPort)
            return { ok: true, status: mcpState }
        }
        return undefined
    })
    vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) wrapper.unmount()
    }
    wrappers = []
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

/* ==================== 左右布局与导航树 ==================== */

describe('AiAssistantPanel：左右分栏与导航树', () => {
    it('默认选中「模型」：左侧导航树 + 右侧模型页，未选中的 MCP / API 内容不渲染', async () => {
        const wrapper = mountPanel()
        await flushPromises()

        const tree = wrapper.find('[data-testid="ai-nav-tree"]')
        expect(tree.exists()).toBe(true)
        expect(tree.attributes('role')).toBe('tree')
        expect(tree.attributes('aria-label')).toBe(t('dialogRenderer.aiAssistant.navLabel'))

        const items = wrapper.findAll('[role="treeitem"]')
        expect(items).toHaveLength(3)
        expect(items.map((item) => item.attributes('data-nav-id'))).toEqual([
            'models',
            'mcp',
            'api'
        ])
        expect(items.map((item) => item.text())).toEqual([
            expect.stringContaining(t('dialogRenderer.aiAssistant.navModels')),
            expect.stringContaining('MCP'),
            expect.stringContaining('API')
        ])
        // 默认选中模型：aria-selected / aria-expanded / tabindex / aria-controls 齐备
        expect(items[0].attributes('aria-selected')).toBe('true')
        expect(items[0].attributes('aria-expanded')).toBe('true')
        expect(items[0].attributes('aria-controls')).toBe('ai-nav-panel-models')
        expect(items[0].attributes('tabindex')).toBe('0')
        expect(items[1].attributes('aria-selected')).toBe('false')
        expect(items[2].attributes('tabindex')).toBe('-1')
        // 右侧内容：模型页渲染，MCP / API 未渲染
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-nav-panel-mcp"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="ai-api-section"]').exists()).toBe(false)
    })

    it('导航徽标：模型数量 + MCP 运行态（停止 / 运行随主进程状态变化）', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'm1' }), model({ id: 'm2', name: '模型 B' })],
                defaultModelId: 'm1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-nav-badge-models"]').text()).toBe('2')
        expect(wrapper.find('[data-testid="ai-nav-badge-mcp"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpStopped')
        )

        mcpState = runningStatus()
        const runningWrapper = mountPanel()
        await flushPromises()
        expect(runningWrapper.find('[data-testid="ai-nav-badge-mcp"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpRunning')
        )
    })

    it('点击节点切换右侧内容（互斥渲染），MCP / API 节点渲染各自内容', async () => {
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()

        await switchNav(wrapper, 'mcp')
        expect(wrapper.find('[data-testid="ai-nav-panel-mcp"]').exists()).toBe(true)
        expect(wrapper.find('.mcp-server-group').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(false)

        await switchNav(wrapper, 'api')
        expect(wrapper.find('[data-testid="ai-api-section"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-nav-panel-mcp"]').exists()).toBe(false)

        await switchNav(wrapper, 'models')
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-api-section"]').exists()).toBe(false)
    })

    it('键盘：上下键移动焦点（循环）、Enter / 空格激活、Home / End 首尾', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        const tree = wrapper.find('[data-testid="ai-nav-tree"]')

        // 下键只移动焦点（模型 -> MCP），不切换内容
        await tree.trigger('keydown', { key: 'ArrowDown' })
        expect(wrapper.find('[data-nav-id="mcp"]').attributes('tabindex')).toBe('0')
        expect(wrapper.find('[data-nav-id="models"]').attributes('tabindex')).toBe('-1')
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)

        // Enter 激活焦点节点
        await tree.trigger('keydown', { key: 'Enter' })
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-nav-panel-mcp"]').exists()).toBe(true)
        expect(wrapper.find('[data-nav-id="mcp"]').attributes('aria-selected')).toBe('true')

        // 空格同样可激活；此时焦点在 MCP，上键回模型
        await tree.trigger('keydown', { key: 'ArrowUp' })
        await tree.trigger('keydown', { key: ' ' })
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)

        // 首尾循环：从模型上键 -> API；End -> API，Home -> 模型
        await tree.trigger('keydown', { key: 'ArrowUp' })
        expect(wrapper.find('[data-nav-id="api"]').attributes('tabindex')).toBe('0')
        await tree.trigger('keydown', { key: 'Home' })
        expect(wrapper.find('[data-nav-id="models"]').attributes('tabindex')).toBe('0')
        await tree.trigger('keydown', { key: 'End' })
        expect(wrapper.find('[data-nav-id="api"]').attributes('tabindex')).toBe('0')
    })

    it('切换节点保留模型表单草稿（不因切页丢失未保存输入）', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)
        await wrapper.find('#ai-model-form-name').setValue('草稿名称')
        await wrapper.find('#ai-model-form-model').setValue('draft-model')

        await switchNav(wrapper, 'mcp')
        await switchNav(wrapper, 'models')
        expect(wrapper.find('[data-testid="ai-model-form"]').exists()).toBe(true)
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            '草稿名称'
        )
        expect((wrapper.find('#ai-model-form-model').element as HTMLInputElement).value).toBe(
            'draft-model'
        )
    })
})

/* ==================== 模型页：本地模型 / API 模型两 tab ==================== */

describe('AiAssistantPanel：模型页本地 / API 两 tab 表单', () => {
    it('切换本地提供商：默认名称与基础 URL 跟随变化，自定义输入不被覆盖', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)

        await wrapper.find('#ai-model-form-local-provider').setValue('lmstudio')
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            'LM Studio'
        )
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'http://127.0.0.1:1234/v1'
        )

        // 自定义名称后再次切换提供商：名称保留，基础 URL 仍是默认值时替换
        await wrapper.find('#ai-model-form-name').setValue('我的 LM Studio')
        await wrapper.find('#ai-model-form-local-provider').setValue('ollama')
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            '我的 LM Studio'
        )
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'http://127.0.0.1:11434/v1'
        )
    })

    it('API 模型 tab：提供商 OpenAI / 自定义切换 baseUrl 默认值；左右方向键切换 tab', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)

        // 方向键从本地 tab 切到 API tab
        await wrapper.find('.ai-model-kind-tabs').trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(wrapper.find('[data-model-kind="remote"]').attributes('aria-selected')).toBe('true')
        expect(wrapper.find('[data-model-kind="local"]').attributes('aria-selected')).toBe('false')
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'https://api.openai.com/v1'
        )

        // 切到「自定义 OpenAI 兼容」：baseUrl 默认值清空，名称保持 OpenAI
        await wrapper.find('#ai-model-form-remote-provider').setValue('custom')
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            'OpenAI'
        )
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe('')
        // 切回 OpenAI：默认 baseUrl 恢复
        await wrapper.find('#ai-model-form-remote-provider').setValue('openai')
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'https://api.openai.com/v1'
        )
    })

    it('添加模式「测试模型」：提示先保存（不发起 AI.CHAT），编辑模式复用连接测试', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'm1' })],
                defaultModelId: 'm1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        // 添加模式：无未保存模型的探测通道 -> 提示先保存，不调 AI.CHAT
        await openAddForm(wrapper)
        await wrapper.find('.ai-test-form-model-btn').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-form-test-hint"]').text()).toBe(
            t('dialogRenderer.aiAssistant.testModelNeedsSave')
        )
        expect(callsOf(IPC.AI.CHAT)).toHaveLength(0)

        // 编辑模式：按已保存模型 id 调 AI.CHAT，结果展示在模型列表行
        await wrapper.find('.ai-cancel-model-btn').trigger('click')
        await wrapper.find('.ai-edit-model-btn').trigger('click')
        await flushPromises()
        await wrapper.find('.ai-test-form-model-btn').trigger('click')
        await flushPromises()
        expect(callsOf(IPC.AI.CHAT)).toEqual([[IPC.AI.CHAT, { messages: [], modelId: 'm1' }]])
        expect(wrapper.find('[data-testid="ai-test-result"]').text()).toContain('连接成功')
    })

    it('模型列表展示类型徽标（本地 / API）', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({ id: 'local-1', name: '本地 A' }),
                    model({
                        id: 'remote-1',
                        name: '远程 B',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat'
                    })
                ],
                defaultModelId: 'local-1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        const badges = wrapper.findAll('[data-testid="ai-model-type-badge"]')
        expect(badges).toHaveLength(2)
        expect(badges[0].text()).toBe(t('dialogRenderer.aiAssistant.modelTypeBadgeLocal'))
        expect(badges[1].text()).toBe(t('dialogRenderer.aiAssistant.modelTypeBadgeApi'))
    })
})

/* ==================== API 页 ==================== */

describe('AiAssistantPanel：API 页（远程模型管理）', () => {
    it('无远程模型：空态引导「去模型页添加 API 模型」，点击切到模型页并打开 API 模型 tab', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'api')

        expect(wrapper.find('[data-testid="ai-api-empty"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-api-empty"]').text()).toContain(
            t('dialogRenderer.aiAssistant.apiEmptyTitle')
        )
        // 连接方式说明 + 密钥存储/隐私说明
        expect(wrapper.find('[data-testid="ai-api-connection-local"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-api-connection-remote"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-api-key-storage"]').text()).toBe(
            t('dialogRenderer.aiAssistant.storageSafe')
        )
        expect(wrapper.text()).toContain(t('dialogRenderer.aiAssistant.privacyNote'))

        await wrapper.find('[data-testid="ai-api-add-model"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-model-form"]').exists()).toBe(true)
        expect(wrapper.find('[data-model-kind="remote"]').attributes('aria-selected')).toBe('true')
    })

    it('远程模型卡片：名称 / 端点 / 密钥状态 / 默认徽标；本地模型不出现在 API 页', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                apiKeyStorage: 'memory',
                models: [
                    model({ id: 'local-1', name: '本地 A' }),
                    model({
                        id: 'remote-1',
                        name: 'DeepSeek',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat',
                        apiKeyConfigured: true
                    }),
                    model({
                        id: 'remote-2',
                        name: 'OpenAI',
                        provider: 'remote',
                        baseUrl: 'https://api.openai.com/v1',
                        model: 'gpt-4.1-mini',
                        apiKeyConfigured: false
                    })
                ],
                defaultModelId: 'remote-1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'api')

        const cards = wrapper.findAll('[data-testid="ai-api-model-item"]')
        expect(cards).toHaveLength(2)
        expect(cards[0].text()).toContain('DeepSeek')
        expect(cards[0].find('[data-testid="ai-api-endpoint"]').text()).toBe(
            'https://api.example.com/v1'
        )
        expect(cards[0].find('[data-testid="ai-api-key-status"]').text()).toContain('••••••••')
        expect(cards[0].find('[data-testid="ai-api-default-badge"]').exists()).toBe(true)
        expect(cards[1].find('[data-testid="ai-api-key-status"]').text()).toBe(
            t('dialogRenderer.aiAssistant.apiKeyMissingStatus')
        )
        // 本地模型被过滤；密钥存储形态为 memory
        expect(wrapper.find('[data-testid="ai-api-model-list"]').text()).not.toContain('本地 A')
        expect(wrapper.find('[data-testid="ai-api-key-storage"]').text()).toBe(
            t('dialogRenderer.aiAssistant.storageMemory')
        )
    })

    it('编辑：切到模型页并打开该远程模型的编辑表单', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({
                        id: 'remote-1',
                        name: 'DeepSeek',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat'
                    })
                ],
                defaultModelId: 'remote-1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'api')
        await wrapper.find('.ai-api-edit-btn').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-model-form"]').exists()).toBe(true)
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            'DeepSeek'
        )
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'https://api.example.com/v1'
        )
    })

    it('测试连接：复用 AI.CHAT（空 messages + modelId），结果内联在卡片', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({
                        id: 'remote-1',
                        name: 'DeepSeek',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat'
                    })
                ],
                defaultModelId: 'remote-1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'api')
        await wrapper.find('.ai-api-test-btn').trigger('click')
        await flushPromises()

        expect(callsOf(IPC.AI.CHAT)).toEqual([[IPC.AI.CHAT, { messages: [], modelId: 'remote-1' }]])
        expect(wrapper.find('[data-testid="ai-test-result"]').text()).toContain('连接成功')
    })

    it('清除密钥：复用 modelApiKey.clearApiKey 保存链路，成功后密钥状态变为未配置', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({
                        id: 'remote-1',
                        name: 'DeepSeek',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat',
                        apiKeyConfigured: true
                    })
                ],
                defaultModelId: 'remote-1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'api')

        await wrapper.find('.ai-api-clear-key-btn').trigger('click')
        await flushPromises()

        expect(lastSavePayload()).toEqual({
            modelApiKey: { modelId: 'remote-1', clearApiKey: true }
        })
        expect(wrapper.find('[data-testid="ai-api-key-status"]').text()).toBe(
            t('dialogRenderer.aiAssistant.apiKeyMissingStatus')
        )
        expect(wrapper.find('.ai-api-clear-key-btn').exists()).toBe(false)
        // 成功反馈跨节点共享（API 页顶部可见）
        expect(wrapper.find('[data-testid="ai-success"]').text()).toBe(
            t('dialogRenderer.aiAssistant.saved')
        )
    })

    it('「去模型页配置」引导按钮切回模型页', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'api')

        await wrapper.find('[data-testid="ai-api-go-models"]').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-nav-panel-models"]').exists()).toBe(true)
        expect(wrapper.find('[data-nav-id="models"]').attributes('aria-selected')).toBe('true')
    })
})

/* ==================== MCP 页：本地代理检测 + 复制 MCP 配置 ==================== */

describe('AiAssistantPanel：MCP 本地代理检测', () => {
    it('初始态：8 个代理卡片「未检测」，检测按钮可用，进入页面不自动检测', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        const cards = wrapper.findAll('[data-testid="mcp-local-agent-item"]')
        expect(cards).toHaveLength(8)
        expect(cards.map((card) => card.find('.mcp-local-agent-name').text())).toEqual([
            'Claude Code',
            'Codex',
            'GitHub Copilot',
            'OpenCode',
            'Pi',
            'Antigravity CLI',
            'Kiro',
            'Hermes Agent'
        ])
        for (const card of cards) {
            expect(card.find('[data-testid="mcp-local-agent-status"]').text()).toBe(
                t('dialogRenderer.aiAssistant.mcpLocalAgentStatusUndetected')
            )
            expect(card.attributes('data-agent-status')).toBe('undetected')
        }
        // 1.5.7 新功能：检测按钮启用（不再禁用占位）
        const button = wrapper.find('[data-testid="mcp-detect-agents"]')
        expect((button.element as HTMLButtonElement).disabled).toBe(false)
        expect(button.text()).toBe(t('dialogRenderer.aiAssistant.mcpLocalAgentDetect'))
        // 首次进入 MCP 节点不自动扫描（不调用检测 IPC）
        expect(callsOf(IPC.AI.DETECT_LOCAL_AGENTS)).toHaveLength(0)
        // 无失败项时不渲染错误明细
        expect(wrapper.find('[data-testid="mcp-local-agents-error-list"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="mcp-local-agents-detect-hint"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentDetectHint')
        )
        // 既有 MCP 服务配置仍在同页
        expect(wrapper.find('.mcp-server-group').exists()).toBe(true)
    })

    it('点击检测：调用无参 AI.DETECT_LOCAL_AGENTS，回填已安装版本 / 版本未知 / 缺失 / 检测失败', async () => {
        detectLocalAgentsImpl = async () => [
            detection(),
            detection({
                id: 'codex',
                name: 'Codex',
                installed: true,
                version: undefined,
                error: '版本检测失败（退出码 2）'
            }),
            detection({ id: 'github-copilot', name: 'GitHub Copilot', installed: false }),
            detection({
                id: 'opencode',
                name: 'OpenCode',
                installed: false,
                error: '安装检测超时（>4s），已终止'
            })
        ]
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        await wrapper.find('[data-testid="mcp-detect-agents"]').trigger('click')
        await flushPromises()

        // 无参 invoke（不向主进程传任何命令/路径）
        expect(callsOf(IPC.AI.DETECT_LOCAL_AGENTS)).toEqual([[IPC.AI.DETECT_LOCAL_AGENTS]])
        const claudeCard = wrapper.find('[data-agent-id="claude-code"]')
        expect(claudeCard.find('[data-testid="mcp-local-agent-status"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentStatusInstalledVersion', {
                version: '2.1.0'
            })
        )
        expect(claudeCard.attributes('data-agent-status')).toBe('installed')
        expect(claudeCard.attributes('data-agent-version')).toBe('2.1.0')
        // 已安装但版本未知（版本命令失败）
        expect(
            wrapper.find('[data-agent-id="codex"] [data-testid="mcp-local-agent-status"]').text()
        ).toBe(t('dialogRenderer.aiAssistant.mcpLocalAgentStatusInstalledUnknown'))
        expect(wrapper.find('[data-agent-id="codex"]').attributes('data-agent-status')).toBe(
            'installed'
        )
        // 缺失（中性灰；无错误原因）
        const missingCard = wrapper.find('[data-agent-id="github-copilot"]')
        expect(missingCard.find('[data-testid="mcp-local-agent-status"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentStatusMissing')
        )
        expect(missingCard.attributes('data-agent-status')).toBe('missing')
        expect(missingCard.attributes('title')).toBe('')
        // 检测失败（可读错误 + 可重试）
        const errorCard = wrapper.find('[data-agent-id="opencode"]')
        expect(errorCard.find('[data-testid="mcp-local-agent-status"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentStatusError')
        )
        expect(errorCard.attributes('data-agent-status')).toBe('error')
        expect(errorCard.attributes('title')).toBe('安装检测超时（>4s），已终止')
        // 失败原因不仅 hover 可见：同时以内联明细列出（可读错误 + 同一按钮重试）
        const errorList = wrapper.find('[data-testid="mcp-local-agents-error-list"]')
        expect(errorList.exists()).toBe(true)
        expect(errorList.text()).toContain(
            t('dialogRenderer.aiAssistant.mcpLocalAgentDetectErrorItem', {
                name: 'OpenCode',
                error: '安装检测超时（>4s），已终止'
            })
        )
        expect(errorList.text()).not.toContain('Claude Code')
        // 未出现在检测结果中的代理保持「未检测」
        expect(wrapper.find('[data-agent-id="pi"]').attributes('data-agent-status')).toBe(
            'undetected'
        )
        // 汇总经 aria-live 播报（已安装 2 / 缺失 1 / 失败 1）
        const feedback = wrapper.find('[data-testid="mcp-local-agents-feedback"]')
        expect(feedback.exists()).toBe(true)
        expect(feedback.attributes('role')).toBe('status')
        expect(feedback.attributes('aria-live')).toBe('polite')
        expect(feedback.text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentDetectSummary', {
                installed: 2,
                missing: 1,
                failed: 1
            })
        )
    })

    it('检测中：按钮禁用 + 文案切换「检测中」，重复点击只发起一次请求（并发防重）', async () => {
        let resolveDetection: (value: unknown) => void = () => {}
        detectLocalAgentsImpl = () =>
            new Promise((resolve) => {
                resolveDetection = resolve
            })
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')
        const button = wrapper.find('[data-testid="mcp-detect-agents"]')

        await button.trigger('click')
        await flushPromises()
        expect((button.element as HTMLButtonElement).disabled).toBe(true)
        expect(button.attributes('aria-busy')).toBe('true')
        expect(button.text()).toBe(t('dialogRenderer.aiAssistant.mcpLocalAgentDetecting'))
        expect(wrapper.find('[data-testid="mcp-local-agents-feedback"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentDetecting')
        )

        // 检测进行中重复点击：忽略（只发起一次 invoke）
        await button.trigger('click')
        await flushPromises()
        expect(callsOf(IPC.AI.DETECT_LOCAL_AGENTS)).toHaveLength(1)

        resolveDetection([detection()])
        await flushPromises()
        await flushPromises()
        expect((button.element as HTMLButtonElement).disabled).toBe(false)
        expect(button.attributes('aria-busy')).toBe('false')
        expect(button.text()).toBe(t('dialogRenderer.aiAssistant.mcpLocalAgentDetect'))
        expect(wrapper.find('[data-agent-id="claude-code"]').attributes('data-agent-status')).toBe(
            'installed'
        )
    })

    it('检测失败：IPC 异常 → 错误可见 + aria-live 播报 + 按钮恢复可重试，卡片保留原状态', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        detectLocalAgentsImpl = async () => {
            throw new Error('ipc broken')
        }
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')
        const button = wrapper.find('[data-testid="mcp-detect-agents"]')

        await button.trigger('click')
        await flushPromises()

        const feedback = wrapper.find('[data-testid="mcp-local-agents-feedback"]')
        expect(feedback.text()).toBe(
            t('dialogRenderer.aiAssistant.mcpLocalAgentDetectError', { error: 'ipc broken' })
        )
        expect(feedback.classes()).toContain('is-error')
        expect(errorSpy).toHaveBeenCalled()
        expect((button.element as HTMLButtonElement).disabled).toBe(false)
        // 卡片保留初始未检测状态（可重试）
        expect(wrapper.find('[data-agent-id="claude-code"]').attributes('data-agent-status')).toBe(
            'undetected'
        )
    })

    it('检测返回结构非法（非数组）→ 显示可读错误，不静默、不崩溃', async () => {
        detectLocalAgentsImpl = async () => 'invalid-payload'
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        await wrapper.find('[data-testid="mcp-detect-agents"]').trigger('click')
        await flushPromises()

        const feedback = wrapper.find('[data-testid="mcp-local-agents-feedback"]')
        expect(feedback.text()).toContain('检测本地代理失败')
        expect(feedback.classes()).toContain('is-error')
        // 结构非法属于可预期脏数据：不崩溃、不静默，卡片保持未检测可重试
        expect(wrapper.find('[data-agent-id="claude-code"]').attributes('data-agent-status')).toBe(
            'undetected'
        )
    })
})

describe('AiAssistantPanel：MCP 复制配置（保留原有能力）', () => {
    it('服务未运行：复制配置按钮禁用并提示先启用 MCP 服务', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        const button = wrapper.find('[data-testid="mcp-copy-config"]')
        expect((button.element as HTMLButtonElement).disabled).toBe(true)
        expect(wrapper.find('[data-testid="mcp-config-needs-running"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpConfigNeedsRunning')
        )
    })

    it('服务运行中：复制客户端配置 JSON（含 URL 与 Bearer 令牌）并显示已复制', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true
        })
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        await wrapper.find('[data-testid="mcp-copy-config"]').trigger('click')
        await flushPromises()

        expect(writeText).toHaveBeenCalledTimes(1)
        const copied = JSON.parse(writeText.mock.calls[0][0] as string) as {
            mcpServers: Record<
                string,
                { type: string; url: string; headers?: Record<string, string> }
            >
        }
        expect(copied.mcpServers['baize-notes']).toEqual({
            type: 'http',
            url: 'http://127.0.0.1:3847/mcp',
            headers: { Authorization: `Bearer ${RUNNING_TOKEN}` }
        })
        expect(wrapper.find('[data-testid="mcp-copy-config"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpConfigCopied')
        )
    })

    it('服务运行但状态不含令牌：配置写入补令牌提示且不伪造 Authorization', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true
        })
        mcpState = runningStatus({ token: '' })
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        expect(wrapper.find('[data-testid="mcp-config-token-missing"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpConfigTokenMissingNote')
        )
        await wrapper.find('[data-testid="mcp-copy-config"]').trigger('click')
        await flushPromises()

        const copied = JSON.parse(writeText.mock.calls[0][0] as string) as {
            mcpServers: Record<string, { headers?: Record<string, string> }>
            _note?: string
        }
        expect(copied.mcpServers['baize-notes'].headers).toBeUndefined()
        expect(copied._note).toBe(t('dialogRenderer.aiAssistant.mcpConfigTokenMissingNote'))
    })

    it('剪贴板不可用：复制 MCP 配置失败给出可见提示（不静默）', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        Object.defineProperty(navigator, 'clipboard', {
            value: undefined,
            configurable: true
        })
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchNav(wrapper, 'mcp')

        await wrapper.find('[data-testid="mcp-copy-config"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-testid="mcp-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpConfigCopyFailed')
        )
        expect(errorSpy).toHaveBeenCalled()
    })
})

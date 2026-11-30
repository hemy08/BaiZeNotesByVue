// @vitest-environment jsdom
/**
 * 1.5.7 体验升级 B：AI 助手独立面板单测（`system-setting/AiAssistantPanel.vue`）
 * （1.5.7 体验微调后该面板由菜单「设置 → AI 助手」独立对话框复用，不再作为系统设置页签）
 *
 * 覆盖点（对应需求验收）：
 * 1. 模型管理：列表渲染（名称 / 类型 / 模型名 / 默认标记 / 远程密钥已配置标记）、空态引导；
 * 2. 添加模型（本地 / 远程）：保存载荷断言（完整 models + defaultModelId + modelApiKey）；
 * 3. 编辑 / 删除 / 设为默认：保存载荷与默认模型回落规则；
 * 4. 密钥：已配置掩码 + 清除按钮 → `modelApiKey.clearApiKey` 载荷；保存后不回显明文；
 * 5. 表单校验：名称 / 模型名必填，远程需 baseUrl 与首次添加需密钥（不发起保存）；
 * 6. 测试连接：`AI.CHAT` 以 `{ messages: [], modelId }` 调用，成功/失败结果内联展示；
 *    **1.5.7 缺陷修复**：成功文案直接采用主进程文本（「服务可达 + 模型可用」或
 *    「服务未提供模型列表接口、未校验模型」），面板不再本地二次拼装；「测试连接」
 *    小字说明（测什么、不做推理）在有模型时渲染、空态不渲染；
 * 7. 启用开关 / 存储形态提示 / 隐私提示；保存失败与结构非法降级；
 * 8. MCP：状态展示（运行中/已停止 + 端口/URL/token + 7 个只读工具 + 安全说明）、
 *    启停（携带端口配置）、固定端口应用与校验、复制令牌、重置令牌（regenerateToken）；
 * 9. 受限 ipcRenderer 不可用时的整页降级；
 * 10. **1.5.7 新功能：查询当前运行的模型 + 用户可配置查询命令**——表单命令输入/保存透传
 *    （编辑清空即删除）、查询按钮 → 确认对话框（命令原文/内置查询说明 + 风险提示）→
 *    `AI.QUERY_RUNNING_MODELS`（`confirmExecution: true`）→ 来源/输出/模型列表渲染、
 *    取消不调用、失败可读原因、并发防重、AI 未启用禁用并提示、结构非法通用失败。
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

/** 已停止的 MCP 状态（含新增必填字段 preferredPort） */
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

/** 运行中的 MCP 状态（固定端口/令牌便于断言展示） */
const RUNNING_TOKEN = 'a'.repeat(64)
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

/** 状态化 IPC 桩的可选行为覆盖（用于失败/降级用例） */
interface StubOverrides {
    getConfig?: () => unknown
    saveConfig?: (payload: AiSaveConfigRequest, next: AiConfigSnapshot) => unknown
    chat?: (payload: unknown) => unknown
    queryRunningModels?: (payload: unknown) => unknown
    getMcpStatus?: () => unknown
    setMcpEnabled?: (payload: unknown) => unknown
}

/** 主进程 AI 配置存储的轻量替身：按保存载荷增量更新快照与密钥状态 */
class FakeAiConfigStore {
    snapshot: AiConfigSnapshot
    keys = new Set<string>()

    constructor(initial: AiConfigSnapshot) {
        this.snapshot = initial
        for (const item of initial.models) {
            if (item.apiKeyConfigured === true) this.keys.add(item.id)
        }
    }

    /** 应用一次保存补丁并返回快照（与主进程口径一致：密钥状态由主进程维护） */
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
let overrides: StubOverrides

/** 记录挂载实例，afterEach 统一卸载 */
function mountPanel(): VueWrapper {
    const wrapper = mount(AiAssistantPanel, {
        global: { stubs: { teleport: true } },
        attachTo: document.body
    }) as VueWrapper
    wrappers.push(wrapper)
    return wrapper
}

/** 只取某个通道的 invoke 调用 */
function callsOf(channel: string): unknown[][] {
    return invoke.mock.calls.filter((call) => call[0] === channel)
}

/** 取最近一次保存载荷 */
function lastSavePayload(): AiSaveConfigRequest {
    const calls = callsOf(IPC.AI.SAVE_CONFIG)
    expect(calls.length).toBeGreaterThan(0)
    return calls[calls.length - 1][1] as AiSaveConfigRequest
}

/** 切换 MCP 固定端口模式并填入端口 */
async function setFixedMcpPort(wrapper: VueWrapper, value: string): Promise<void> {
    await wrapper.find('#mcp-port-auto').setValue(false)
    await wrapper.find('#mcp-port-input').setValue(value)
}

/** 打开添加模型表单（默认本地模型 tab） */
async function openAddForm(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('.ai-add-model-btn').trigger('click')
    await flushPromises()
}

/** 打开添加模型表单并切到「API 模型」tab */
async function openAddApiForm(wrapper: VueWrapper): Promise<void> {
    await openAddForm(wrapper)
    await wrapper.find('[data-model-kind="remote"]').trigger('click')
    await flushPromises()
}

/** 打开第 index 个模型的编辑表单 */
async function openEditForm(wrapper: VueWrapper, index = 0): Promise<void> {
    await wrapper.findAll('.ai-model-item')[index].find('.ai-edit-model-btn').trigger('click')
    await flushPromises()
}

type NavId = 'models' | 'mcp' | 'api'

/** 切换左侧导航树节点（1.5.7 左右分栏：未选中节点内容不渲染） */
async function switchNav(wrapper: VueWrapper, id: NavId): Promise<void> {
    await wrapper.find(`[data-nav-id="${id}"]`).trigger('click')
    await flushPromises()
}

/** 切到 MCP 页（保持既有 MCP 用例断言口径） */
async function switchToMcp(wrapper: VueWrapper): Promise<void> {
    await switchNav(wrapper, 'mcp')
}

beforeEach(() => {
    overrides = {}
    aiStore = new FakeAiConfigStore(snapshot())
    mcpState = stoppedStatus()
    invoke = vi.fn(async (channel: string, payload?: unknown) => {
        if (channel === IPC.AI.GET_CONFIG) {
            return overrides.getConfig ? overrides.getConfig() : aiStore.snapshot
        }
        if (channel === IPC.AI.SAVE_CONFIG) {
            const next = aiStore.save(payload as AiSaveConfigRequest)
            return overrides.saveConfig
                ? overrides.saveConfig(payload as AiSaveConfigRequest, next)
                : { ok: true, config: next }
        }
        if (channel === IPC.AI.CHAT) {
            return overrides.chat
                ? overrides.chat(payload)
                : {
                      ok: true,
                      content:
                          '连接成功：服务可达，模型「qwen2.5」可用（12ms）—— 实际推理可用性请在 AI 面板发送消息验证',
                      model: 'qwen2.5'
                  }
        }
        // 1.5.7 新功能：查询运行中模型（默认返回内置查询空结果，用例可按需覆盖）
        if (channel === IPC.AI.QUERY_RUNNING_MODELS) {
            return overrides.queryRunningModels
                ? overrides.queryRunningModels(payload)
                : {
                      ok: true,
                      source: 'builtin',
                      output: '未检测到运行中的模型',
                      models: []
                  }
        }
        if (channel === IPC.MCP.GET_STATUS) {
            return overrides.getMcpStatus ? overrides.getMcpStatus() : mcpState
        }
        if (channel === IPC.MCP.SET_ENABLED) {
            if (overrides.setMcpEnabled) {
                return overrides.setMcpEnabled(payload)
            }
            const request = payload as {
                enabled: boolean
                port?: number | null
                regenerateToken?: boolean
            }
            if (request.enabled) {
                const preferredPort =
                    request.port !== undefined ? request.port : mcpState.preferredPort
                mcpState = runningStatus({
                    port: preferredPort ?? 3847,
                    token: request.regenerateToken ? 'new-token' : RUNNING_TOKEN,
                    url: `http://127.0.0.1:${preferredPort ?? 3847}/mcp`,
                    preferredPort
                })
            } else {
                mcpState = stoppedStatus(mcpState.preferredPort)
            }
            return { ok: true, status: mcpState }
        }
        return undefined
    })
    vi.stubGlobal('electron', { ipcRenderer: { invoke } })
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

describe('AiAssistantPanel：模型列表与空态', () => {
    it('挂载即读取 AI 配置与 MCP 状态，空态展示引导与存储形态提示', async () => {
        const wrapper = mountPanel()
        await flushPromises()

        expect(callsOf(IPC.AI.GET_CONFIG)).toHaveLength(1)
        expect(callsOf(IPC.MCP.GET_STATUS)).toHaveLength(1)
        expect(wrapper.find('[data-testid="ai-models-empty"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-models-empty"]').text()).toContain(
            t('dialogRenderer.aiAssistant.modelsEmptyTitle')
        )
        expect(wrapper.find('.ai-add-model-btn').text()).toBe(
            t('dialogRenderer.aiAssistant.addModel')
        )
        expect(wrapper.find('[data-testid="ai-api-key-storage"]').text()).toBe(
            t('dialogRenderer.aiAssistant.storageSafe')
        )
        // 隐私提示常显（远程数据发送说明）
        expect(wrapper.text()).toContain(t('dialogRenderer.aiAssistant.privacyNote'))
        expect((wrapper.find('#ai-assistant-enabled').element as HTMLInputElement).checked).toBe(
            false
        )
    })

    it('「测试连接」说明提示：有模型时展示测试范围（连通性 + 模型是否已安装/加载，不做推理）', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'model-local' })],
                defaultModelId: 'model-local'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        const hint = wrapper.find('[data-testid="ai-test-hint"]')
        expect(hint.exists()).toBe(true)
        // 1.5.7 缺陷修复：文案必须讲清「测的是什么」（中文词典值逐字断言）
        expect(hint.text()).toBe(t('dialogRenderer.aiAssistant.testHint'))
        expect(hint.text()).toContain('服务连通性')
        expect(hint.text()).toContain('不会进行推理')
    })

    it('空态（无模型）不展示「测试连接」说明提示', async () => {
        const wrapper = mountPanel()
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-models-empty"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-test-hint"]').exists()).toBe(false)
    })

    it('列表渲染名称/类型/模型名/默认标记/远程密钥已配置标记', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                enabled: true,
                apiKeyStorage: 'memory',
                models: [
                    model({ id: 'model-local', name: '本地 Qwen', model: 'qwen2.5' }),
                    model({
                        id: 'model-remote',
                        name: 'DeepSeek',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat',
                        apiKeyConfigured: true
                    })
                ],
                defaultModelId: 'model-local'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        const items = wrapper.findAll('.ai-model-item')
        expect(items).toHaveLength(2)
        expect(items[0].text()).toContain('本地 Qwen')
        expect(items[0].text()).toContain('qwen2.5')
        expect(items[0].text()).toContain(
            `${t('dialogRenderer.aiAssistant.formProviderLocal')} · Ollama`
        )
        expect(items[0].find('[data-testid="ai-default-badge"]').text()).toBe(
            t('dialogRenderer.aiAssistant.defaultBadge')
        )
        expect(items[1].text()).toContain(t('dialogRenderer.aiAssistant.formProviderRemote'))
        expect(items[1].find('[data-testid="ai-key-configured-badge"]').exists()).toBe(true)
        // 空态不再展示
        expect(wrapper.find('[data-testid="ai-models-empty"]').exists()).toBe(false)
        // apiKeyStorage=memory 形态提示
        expect(wrapper.find('[data-testid="ai-api-key-storage"]').text()).toBe(
            t('dialogRenderer.aiAssistant.storageMemory')
        )
    })
})

describe('AiAssistantPanel：添加 / 编辑 / 删除 / 默认模型保存载荷', () => {
    it('添加本地模型：预填本地默认值，保存 models + defaultModelId（首个模型自动成为默认）', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)

        // 1.5.7 体验调整（参考图）：本地模型 tab 预填 Ollama 名称与 11434 基础 URL
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            'Ollama'
        )
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'http://127.0.0.1:11434/v1'
        )
        expect(wrapper.find('[data-testid="ai-local-key-storage-none"]').text()).toBe(
            t('dialogRenderer.aiAssistant.formLocalKeyStorageNone')
        )

        await wrapper.find('#ai-model-form-name').setValue('本地 Qwen')
        await wrapper.find('#ai-model-form-model').setValue('qwen2.5')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        const payload = lastSavePayload()
        expect(payload.models).toEqual([
            {
                id: expect.any(String),
                name: '本地 Qwen',
                provider: 'local',
                localProvider: 'ollama',
                baseUrl: 'http://127.0.0.1:11434/v1',
                model: 'qwen2.5'
            }
        ])
        expect(payload.defaultModelId).toBe((payload.models as AiModelConfig[])[0].id)
        expect(payload.modelApiKey).toBeUndefined()
        // 成功后表单关闭、列表出现模型并带默认标记
        expect(wrapper.find('[data-testid="ai-model-form"]').exists()).toBe(false)
        expect(wrapper.findAll('.ai-model-item')).toHaveLength(1)
        expect(wrapper.find('[data-testid="ai-default-badge"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-success"]').text()).toBe(
            t('dialogRenderer.aiAssistant.saved')
        )
    })

    it('添加远程模型：API 模型 tab 预填 OpenAI 默认值，携带 baseUrl 与 modelApiKey', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddApiForm(wrapper)

        // API 模型 tab：名称默认 OpenAI、baseUrl 默认官方地址、密钥存储显示本地保存
        expect((wrapper.find('#ai-model-form-name').element as HTMLInputElement).value).toBe(
            'OpenAI'
        )
        expect((wrapper.find('#ai-model-form-base-url').element as HTMLInputElement).value).toBe(
            'https://api.openai.com/v1'
        )
        expect(wrapper.find('[data-testid="ai-remote-key-storage-local"]').text()).toBe(
            t('dialogRenderer.aiAssistant.formRemoteKeyStorageLocal')
        )

        await wrapper.find('#ai-model-form-name').setValue('DeepSeek')
        await wrapper.find('#ai-model-form-base-url').setValue('https://api.example.com/v1')
        await wrapper.find('#ai-model-form-api-key').setValue('sk-test-key')
        await wrapper.find('#ai-model-form-model').setValue('deepseek-chat')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        const payload = lastSavePayload()
        expect(payload.models).toEqual([
            {
                id: expect.any(String),
                name: 'DeepSeek',
                provider: 'remote',
                localProvider: 'ollama',
                baseUrl: 'https://api.example.com/v1',
                model: 'deepseek-chat'
            }
        ])
        expect(payload.modelApiKey).toEqual({
            modelId: (payload.models as AiModelConfig[])[0].id,
            apiKey: 'sk-test-key'
        })
        expect(wrapper.find('[data-testid="ai-key-configured-badge"]').exists()).toBe(true)
    })

    it('表单校验：名称 / 模型名必填，远程需基址、首次添加需密钥（不发起保存）', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)

        // 名称缺失（清空预填的 Ollama）
        await wrapper.find('#ai-model-form-name').setValue('')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        expect(wrapper.find('[data-testid="ai-form-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.formNameRequired')
        )
        // 模型名缺失
        await wrapper.find('#ai-model-form-name').setValue('新模型')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        expect(wrapper.find('[data-testid="ai-form-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.formModelRequired')
        )
        expect(callsOf(IPC.AI.SAVE_CONFIG)).toHaveLength(0)

        // 切到 API 模型 tab：填齐模型名后清空 baseUrl 要求基址
        await wrapper.find('[data-model-kind="remote"]').trigger('click')
        await flushPromises()
        await wrapper.find('#ai-model-form-model').setValue('deepseek-chat')
        await wrapper.find('#ai-model-form-base-url').setValue('')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        expect(wrapper.find('[data-testid="ai-form-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.formBaseUrlRequired')
        )
        // 远程首次添加密钥缺失
        await wrapper.find('#ai-model-form-base-url').setValue('https://api.example.com/v1')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        expect(wrapper.find('[data-testid="ai-form-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.formApiKeyRequired')
        )
        expect(callsOf(IPC.AI.SAVE_CONFIG)).toHaveLength(0)
    })

    it('编辑模型：保存同一 id 的更新字段，未输入新密钥时不提交 modelApiKey', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'model-local', name: '旧名称', model: 'qwen2' })],
                defaultModelId: 'model-local'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await openEditForm(wrapper)

        await wrapper.find('#ai-model-form-name').setValue('新名称')
        await wrapper.find('#ai-model-form-model').setValue('qwen2.5')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        const payload = lastSavePayload()
        expect(payload.models).toEqual([
            {
                id: 'model-local',
                name: '新名称',
                provider: 'local',
                localProvider: 'ollama',
                baseUrl: '',
                model: 'qwen2.5'
            }
        ])
        expect(payload.defaultModelId).toBe('model-local')
        expect(payload.modelApiKey).toBeUndefined()
        expect(wrapper.find('.ai-model-item').text()).toContain('新名称')
    })

    it('删除默认模型：保存剩余列表并回落首个剩余模型为默认', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({ id: 'model-a', name: '模型 A' }),
                    model({ id: 'model-b', name: '模型 B' })
                ],
                defaultModelId: 'model-a'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        await wrapper.findAll('.ai-model-item')[0].find('.ai-delete-model-btn').trigger('click')
        await flushPromises()

        const payload = lastSavePayload()
        expect((payload.models as AiModelConfig[]).map((item) => item.id)).toEqual(['model-b'])
        expect(payload.defaultModelId).toBe('model-b')
        expect(wrapper.findAll('.ai-model-item')).toHaveLength(1)
        expect(wrapper.find('[data-testid="ai-default-badge"]').exists()).toBe(true)
    })

    it('设为默认：保存 defaultModelId 并移动默认标记', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({ id: 'model-a', name: '模型 A' }),
                    model({ id: 'model-b', name: '模型 B' })
                ],
                defaultModelId: 'model-a'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        await wrapper.findAll('.ai-model-item')[1].find('.ai-set-default-btn').trigger('click')
        await flushPromises()

        expect(lastSavePayload()).toEqual({ defaultModelId: 'model-b' })
        const items = wrapper.findAll('.ai-model-item')
        expect(items[0].find('[data-testid="ai-default-badge"]').exists()).toBe(false)
        expect(items[1].find('[data-testid="ai-default-badge"]').exists()).toBe(true)
    })
})

describe('AiAssistantPanel：密钥掩码 / 清除 / 启用开关 / 测试连接', () => {
    it('远程已配置密钥：编辑显示掩码与清除按钮，清除提交 clearApiKey 载荷', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [
                    model({
                        id: 'model-remote',
                        name: 'DeepSeek',
                        provider: 'remote',
                        baseUrl: 'https://api.example.com/v1',
                        model: 'deepseek-chat',
                        apiKeyConfigured: true
                    })
                ],
                defaultModelId: 'model-remote'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await openEditForm(wrapper)

        const masked = wrapper.find('[data-testid="ai-key-masked"]')
        expect(masked.exists()).toBe(true)
        expect(masked.text()).toContain('••••••••')
        expect(wrapper.find('#ai-model-form-api-key').attributes('type')).toBe('password')

        await wrapper.find('.ai-clear-key-btn').trigger('click')
        await flushPromises()

        expect(lastSavePayload()).toEqual({
            modelApiKey: { modelId: 'model-remote', clearApiKey: true }
        })
        expect(wrapper.find('[data-testid="ai-key-masked"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="ai-key-configured-badge"]').exists()).toBe(false)
    })

    it('启用开关：立即保存 enabled 并展示成功提示', async () => {
        const wrapper = mountPanel()
        await flushPromises()

        await wrapper.find('#ai-assistant-enabled').setValue(true)
        await flushPromises()

        expect(lastSavePayload()).toEqual({ enabled: true })
        expect(wrapper.find('[data-testid="ai-success"]').text()).toBe(
            t('dialogRenderer.aiAssistant.saved')
        )
    })

    it('测试连接成功：AI.CHAT 以空 messages + modelId 调用，行内原样展示主进程返回文案', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'model-local', model: 'qwen2.5' })],
                defaultModelId: 'model-local'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        await wrapper.find('.ai-test-model-btn').trigger('click')
        await flushPromises()

        expect(callsOf(IPC.AI.CHAT)).toEqual([
            [IPC.AI.CHAT, { messages: [], modelId: 'model-local' }]
        ])
        // 1.5.7 缺陷修复：主进程文案已含「服务可达 + 模型可用 + 需发消息验证推理」，
        // 面板不得再做本地拼装（避免出现「连接成功：连接成功…」）。
        expect(wrapper.find('[data-testid="ai-test-result"]').text()).toBe(
            '连接成功：服务可达，模型「qwen2.5」可用（12ms）—— 实际推理可用性请在 AI 面板发送消息验证'
        )
    })

    it('测试连接成功（服务未提供模型列表接口）：原样展示「未校验模型」说明', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'model-local', model: 'qwen2.5' })],
                defaultModelId: 'model-local'
            })
        )
        overrides.chat = () => ({
            ok: true,
            content:
                '连接成功：服务可达（该服务未提供模型列表接口，未校验模型「qwen2.5」，耗时 8ms）—— 实际推理可用性请在 AI 面板发送消息验证',
            model: 'qwen2.5'
        })
        const wrapper = mountPanel()
        await flushPromises()

        await wrapper.find('.ai-test-model-btn').trigger('click')
        await flushPromises()

        const result = wrapper.find('[data-testid="ai-test-result"]')
        expect(result.text()).toContain('服务未提供模型列表接口')
        expect(result.text()).toContain('未校验模型「qwen2.5」')
    })

    it('测试连接失败：行内展示结构化失败原因', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                models: [model({ id: 'model-local' })],
                defaultModelId: 'model-local'
            })
        )
        overrides.chat = () => ({
            ok: false,
            code: 'AI_NOT_CONFIGURED',
            message: 'AI 助手未启用或缺少可用模型'
        })
        const wrapper = mountPanel()
        await flushPromises()

        await wrapper.find('.ai-test-model-btn').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-test-result"]').text()).toContain(
            'AI 助手未启用或缺少可用模型'
        )
    })

    it('保存失败：展示结构化失败原因且表单保持打开', async () => {
        overrides.saveConfig = () => ({
            ok: false,
            code: 'AI_CONFIG_STORE_FAILED',
            message: '配置写入失败'
        })
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)
        await wrapper.find('#ai-model-form-name').setValue('本地 Qwen')
        await wrapper.find('#ai-model-form-model').setValue('qwen2.5')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.saveFailed', { error: '配置写入失败' })
        )
        expect(wrapper.find('[data-testid="ai-model-form"]').exists()).toBe(true)
    })

    it('读取配置旧结构（缺 models 数组）：展示读取失败提示，不崩溃', async () => {
        overrides.getConfig = () => ({
            enabled: true,
            provider: 'local',
            localProvider: 'ollama',
            baseUrl: '',
            model: 'qwen2.5',
            apiKeyConfigured: false,
            apiKeyStorage: 'safe'
        })
        const wrapper = mountPanel()
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.loadFailed', { error: t('common.unknown') })
        )
        expect(wrapper.find('[data-testid="ai-models-empty"]').exists()).toBe(true)
    })
})

describe('AiAssistantPanel：MCP 状态展示与配置', () => {
    it('停止态：徽标 + 只读工具清单 + 安全说明，不展示令牌行', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        const status = wrapper.find('[data-testid="mcp-server-status"]').text()
        expect(status).toContain(t('dialogRenderer.aiAssistant.mcpStopped'))
        expect(status).not.toContain(t('dialogRenderer.aiAssistant.mcpPort'))
        const tools = wrapper.findAll('.mcp-tool-item')
        expect(tools).toHaveLength(7)
        expect(tools.map((item) => item.text())).toEqual([
            'search_wiki',
            'read_page',
            'list_pages',
            'read_schema',
            'list_tags',
            'get_backlinks',
            'read_raw'
        ])
        expect(wrapper.find('.mcp-security-note').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpSecurityNote')
        )
        expect(wrapper.find('.mcp-restart-hint').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpRestartHint')
        )
        expect(wrapper.find('.mcp-token-row').exists()).toBe(false)
        expect((wrapper.find('#mcp-server-enabled').element as HTMLInputElement).checked).toBe(
            false
        )
    })

    it('运行态：展示端口 / URL / 令牌，复制与重置令牌按钮可用，端口配置同步首选端口', async () => {
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        const status = wrapper.find('[data-testid="mcp-server-status"]').text()
        expect(status).toContain(t('dialogRenderer.aiAssistant.mcpRunning'))
        expect(status).toContain('3847')
        expect(status).toContain('http://127.0.0.1:3847/mcp')
        expect(wrapper.find('.mcp-token-value').text()).toBe(RUNNING_TOKEN)
        expect(wrapper.find('.mcp-copy-token').exists()).toBe(true)
        expect(wrapper.find('.mcp-regenerate-token').exists()).toBe(true)
        // preferredPort=3847：自动勾选关闭、端口输入回填
        expect((wrapper.find('#mcp-port-auto').element as HTMLInputElement).checked).toBe(false)
        expect((wrapper.find('#mcp-port-input').element as HTMLInputElement).value).toBe('3847')
    })

    it('启用：开关立即调用 SET_ENABLED（自动端口 = null），成功后展示运行态与令牌', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await wrapper.find('#mcp-server-enabled').setValue(true)
        await flushPromises()

        expect(callsOf(IPC.MCP.SET_ENABLED)).toEqual([
            [IPC.MCP.SET_ENABLED, { enabled: true, port: null }]
        ])
        expect(wrapper.find('[data-testid="mcp-server-status"]').text()).toContain(
            t('dialogRenderer.aiAssistant.mcpRunning')
        )
        expect(wrapper.find('.mcp-token-value').text()).toBe(RUNNING_TOKEN)
        expect((wrapper.find('#mcp-server-enabled').element as HTMLInputElement).checked).toBe(true)
    })

    it('停用：调用 SET_ENABLED({ enabled:false }) 并回到已停止', async () => {
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await wrapper.find('#mcp-server-enabled').setValue(false)
        await flushPromises()

        expect(callsOf(IPC.MCP.SET_ENABLED)).toEqual([[IPC.MCP.SET_ENABLED, { enabled: false }]])
        expect(wrapper.find('[data-testid="mcp-server-status"]').text()).toContain(
            t('dialogRenderer.aiAssistant.mcpStopped')
        )
        expect(wrapper.find('.mcp-token-row').exists()).toBe(false)
    })

    it('固定端口：停止时仅记录（不发 IPC），启用时随 SET_ENABLED 提交端口', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await setFixedMcpPort(wrapper, '4100')
        await wrapper.find('.mcp-apply-port-btn').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="mcp-success"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpPortPending')
        )
        expect(callsOf(IPC.MCP.SET_ENABLED)).toHaveLength(0)

        await wrapper.find('#mcp-server-enabled').setValue(true)
        await flushPromises()

        expect(callsOf(IPC.MCP.SET_ENABLED)).toEqual([
            [IPC.MCP.SET_ENABLED, { enabled: true, port: 4100 }]
        ])
        expect(wrapper.find('[data-testid="mcp-server-status"]').text()).toContain('4100')
    })

    it('运行中应用端口：按新端口重启并回填首选端口', async () => {
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await setFixedMcpPort(wrapper, '4200')
        await wrapper.find('.mcp-apply-port-btn').trigger('click')
        await flushPromises()

        expect(callsOf(IPC.MCP.SET_ENABLED)).toEqual([
            [IPC.MCP.SET_ENABLED, { enabled: true, port: 4200 }]
        ])
        expect(wrapper.find('[data-testid="mcp-server-status"]').text()).toContain('4200')
    })

    it('非法端口：展示校验提示且不发起 IPC', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)
        await setFixedMcpPort(wrapper, '0')
        await wrapper.find('.mcp-apply-port-btn').trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="mcp-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpPortInvalid')
        )
        expect(callsOf(IPC.MCP.SET_ENABLED)).toHaveLength(0)
    })

    it('重置令牌：调用 SET_ENABLED({ enabled:true, regenerateToken:true }) 并更新令牌展示', async () => {
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await wrapper.find('.mcp-regenerate-token').trigger('click')
        await flushPromises()

        expect(callsOf(IPC.MCP.SET_ENABLED)).toEqual([
            [IPC.MCP.SET_ENABLED, { enabled: true, regenerateToken: true }]
        ])
        expect(wrapper.find('.mcp-token-value').text()).toBe('new-token')
        expect(wrapper.find('[data-testid="mcp-success"]').text()).toBe(
            t('dialogRenderer.aiAssistant.saved')
        )
    })

    it('复制令牌：写入系统剪贴板并显示「已复制」', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true
        })
        mcpState = runningStatus()
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await wrapper.find('.mcp-copy-token').trigger('click')
        await flushPromises()

        expect(writeText).toHaveBeenCalledWith(RUNNING_TOKEN)
        expect(wrapper.find('.mcp-copy-token').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpTokenCopied')
        )
    })

    it('启停失败（ok=false）：开关回退并展示主进程原因', async () => {
        overrides.setMcpEnabled = () => ({
            ok: false,
            error: '端口 3847 被占用',
            status: stoppedStatus()
        })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        await wrapper.find('#mcp-server-enabled').setValue(true)
        await flushPromises()

        expect((wrapper.find('#mcp-server-enabled').element as HTMLInputElement).checked).toBe(
            false
        )
        expect(wrapper.find('[data-testid="mcp-error"]').text()).toContain('端口 3847 被占用')
        expect(wrapper.find('[data-testid="mcp-server-status"]').text()).toContain(
            t('dialogRenderer.aiAssistant.mcpStopped')
        )
    })

    it('MCP 状态结构非法：展示降级提示，不渲染脏数据', async () => {
        overrides.getMcpStatus = () => ({ ok: true })
        const wrapper = mountPanel()
        await flushPromises()
        await switchToMcp(wrapper)

        expect(wrapper.find('[data-testid="mcp-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpUnavailable')
        )
        expect(wrapper.find('.mcp-token-value').exists()).toBe(false)
    })
})

describe('AiAssistantPanel：环境降级', () => {
    it('受限 ipcRenderer 不可用：AI 与 MCP 均展示不可用提示并禁用操作', async () => {
        vi.stubGlobal('electron', undefined)
        const wrapper = mountPanel()
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.unavailable')
        )
        expect((wrapper.find('.ai-add-model-btn').element as HTMLButtonElement).disabled).toBe(true)

        await switchToMcp(wrapper)
        expect(wrapper.find('[data-testid="mcp-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.mcpUnavailable')
        )
        expect((wrapper.find('#mcp-server-enabled').element as HTMLInputElement).disabled).toBe(
            true
        )
    })
})

/* ==================== 1.5.7 新功能：查询运行中模型 ==================== */

/** 构造「已启用 + 指定模型列表」快照（首个为默认模型） */
function enabledSnapshot(
    models: AiModelConfig[],
    defaultModelId?: string | null
): AiConfigSnapshot {
    return snapshot({
        enabled: true,
        models,
        defaultModelId: defaultModelId !== undefined ? defaultModelId : (models[0]?.id ?? null)
    })
}

/** 打开第 index 个模型的查询确认框 */
async function openQueryConfirm(wrapper: VueWrapper, index = 0): Promise<void> {
    await wrapper.findAll('[data-testid="ai-query-running-models"]')[index].trigger('click')
    await flushPromises()
}

/** 点击确认框中的「执行查询」 */
async function confirmQuery(wrapper: VueWrapper): Promise<void> {
    await wrapper.find('[data-testid="ai-query-confirm-execute"]').trigger('click')
    await flushPromises()
}

describe('AiAssistantPanel：查询运行中模型（1.5.7 新功能）', () => {
    it('每个模型行都有查询按钮；AI 未启用时禁用并提示启用原因', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                enabled: false,
                models: [model({ id: 'm1' }), model({ id: 'm2' })],
                defaultModelId: 'm1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()

        const buttons = wrapper.findAll('[data-testid="ai-query-running-models"]')
        expect(buttons).toHaveLength(2)
        for (const button of buttons) {
            expect((button.element as HTMLButtonElement).disabled).toBe(true)
        }
        expect(wrapper.find('[data-testid="ai-query-hint"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryDisabledHint')
        )
    })

    it('AI 已启用时按钮可用，展示查询方式说明', async () => {
        aiStore = new FakeAiConfigStore(
            enabledSnapshot([model({ id: 'm1', statusCommand: 'ollama ps' })])
        )
        const wrapper = mountPanel()
        await flushPromises()

        const button = wrapper.find('[data-testid="ai-query-running-models"]')
        expect((button.element as HTMLButtonElement).disabled).toBe(false)
        expect(wrapper.find('[data-testid="ai-query-hint"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryHint')
        )
    })

    it('未配置命令：确认框展示内置查询说明 + 风险提示；确认后调用 IPC 并渲染来源/结果', async () => {
        aiStore = new FakeAiConfigStore(enabledSnapshot([model({ id: 'm1' })]))
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)

        const confirmBox = wrapper.find('[data-testid="ai-query-confirm"]')
        expect(confirmBox.exists()).toBe(true)
        expect(confirmBox.text()).toContain(
            t('dialogRenderer.aiAssistant.queryConfirmBuiltinLabel')
        )
        expect(confirmBox.text()).toContain(
            t('dialogRenderer.aiAssistant.queryConfirmBuiltinDetail')
        )
        expect(wrapper.find('[data-testid="ai-query-confirm-warning"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryConfirmWarning')
        )
        expect(callsOf(IPC.AI.QUERY_RUNNING_MODELS)).toHaveLength(0)

        await confirmQuery(wrapper)

        expect(callsOf(IPC.AI.QUERY_RUNNING_MODELS)).toEqual([
            [IPC.AI.QUERY_RUNNING_MODELS, { modelId: 'm1', confirmExecution: true }]
        ])
        expect(wrapper.find('[data-testid="ai-query-confirm"]').exists()).toBe(false)
        expect(wrapper.find('[data-testid="ai-running-models-result"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="ai-running-models-source"]').text()).toBe(
            t('dialogRenderer.aiAssistant.querySourceBuiltin')
        )
        expect(wrapper.find('[data-testid="ai-running-models-output"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryNoRunning')
        )
    })

    it('配置命令：确认框展示命令原文；确认后渲染 source=command / 命令 / 输出 / 模型 chips', async () => {
        overrides.queryRunningModels = () => ({
            ok: true,
            source: 'command',
            command: 'ollama ps',
            output: 'NAME  ID\nqwen2.5:latest  abc',
            models: [{ name: 'qwen2.5:latest', detail: '到期：2026-11-28' }]
        })
        aiStore = new FakeAiConfigStore(
            enabledSnapshot([model({ id: 'm1', statusCommand: 'ollama ps' })])
        )
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)

        expect(wrapper.find('[data-testid="ai-query-confirm-command"]').text()).toBe('ollama ps')
        expect(wrapper.find('[data-testid="ai-query-confirm"]').text()).toContain(
            t('dialogRenderer.aiAssistant.queryConfirmWarning')
        )

        await confirmQuery(wrapper)

        expect(wrapper.find('[data-testid="ai-running-models-source"]').text()).toBe(
            t('dialogRenderer.aiAssistant.querySourceCommand')
        )
        expect(wrapper.find('[data-testid="ai-running-models-command"]').text()).toBe('ollama ps')
        expect(wrapper.find('[data-testid="ai-running-models-output"]').text()).toContain(
            'qwen2.5:latest'
        )
        const chips = wrapper.findAll('[data-testid="ai-running-models-chip"]')
        expect(chips).toHaveLength(1)
        expect(chips[0].text()).toContain('qwen2.5:latest')
        expect(chips[0].text()).toContain('到期：2026-11-28')
    })

    it('取消确认：关闭对话框且不发起 IPC 调用', async () => {
        aiStore = new FakeAiConfigStore(enabledSnapshot([model({ id: 'm1' })]))
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)

        await wrapper.find('[data-testid="ai-query-confirm-cancel"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-query-confirm"]').exists()).toBe(false)
        expect(callsOf(IPC.AI.QUERY_RUNNING_MODELS)).toHaveLength(0)
        expect(wrapper.find('[data-testid="ai-running-models-result"]').exists()).toBe(false)
    })

    it('查询失败：结果区展示 queryFailed 前缀 + 可读原因', async () => {
        overrides.queryRunningModels = () => ({
            ok: false,
            source: 'command',
            command: 'ollama ps',
            output: 'boom',
            error: '命令执行失败（退出码 2）'
        })
        aiStore = new FakeAiConfigStore(
            enabledSnapshot([model({ id: 'm1', statusCommand: 'ollama ps' })])
        )
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)
        await confirmQuery(wrapper)

        expect(wrapper.find('[data-testid="ai-running-models-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryFailed', { error: '命令执行失败（退出码 2）' })
        )
    })

    it('并发防重：查询进行中按钮显示查询中且禁用，重复点击不重复调用', async () => {
        let resolveQuery: (value: unknown) => void = () => {}
        overrides.queryRunningModels = () =>
            new Promise((resolve) => {
                resolveQuery = resolve
            })
        aiStore = new FakeAiConfigStore(enabledSnapshot([model({ id: 'm1' })]))
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)
        await wrapper.find('[data-testid="ai-query-confirm-execute"]').trigger('click')
        await flushPromises()

        expect(callsOf(IPC.AI.QUERY_RUNNING_MODELS)).toHaveLength(1)
        const button = wrapper.find('[data-testid="ai-query-running-models"]')
        expect(button.text()).toBe(t('dialogRenderer.aiAssistant.queryRunning'))
        expect((button.element as HTMLButtonElement).disabled).toBe(true)
        // 进行中再次点击按钮不会打开确认框/重复调用
        await button.trigger('click')
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-query-confirm"]').exists()).toBe(false)
        expect(callsOf(IPC.AI.QUERY_RUNNING_MODELS)).toHaveLength(1)

        resolveQuery({ ok: true, source: 'builtin', output: '完成', models: [] })
        await flushPromises()
        expect(wrapper.find('[data-testid="ai-running-models-result"]').exists()).toBe(true)
        expect(
            (wrapper.find('[data-testid="ai-query-running-models"]').element as HTMLButtonElement)
                .disabled
        ).toBe(false)
    })

    it('主进程返回结构非法：结果区展示通用失败原因（不渲染脏数据）', async () => {
        overrides.queryRunningModels = () => ({ ok: true })
        aiStore = new FakeAiConfigStore(enabledSnapshot([model({ id: 'm1' })]))
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)
        await confirmQuery(wrapper)

        expect(wrapper.find('[data-testid="ai-running-models-error"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryFailed', { error: t('common.unknown') })
        )
    })

    it('复制输出：写入系统剪贴板并显示「已复制」', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText },
            configurable: true
        })
        overrides.queryRunningModels = () => ({
            ok: true,
            source: 'command',
            command: 'ollama ps',
            output: 'NAME  ID\nqwen2.5:latest',
            models: []
        })
        aiStore = new FakeAiConfigStore(
            enabledSnapshot([model({ id: 'm1', statusCommand: 'ollama ps' })])
        )
        const wrapper = mountPanel()
        await flushPromises()
        await openQueryConfirm(wrapper)
        await confirmQuery(wrapper)

        await wrapper.find('[data-testid="ai-running-models-copy"]').trigger('click')
        await flushPromises()

        expect(writeText).toHaveBeenCalledWith('NAME  ID\nqwen2.5:latest')
        expect(wrapper.find('[data-testid="ai-running-models-copy"]').text()).toBe(
            t('dialogRenderer.aiAssistant.queryCopied')
        )
    })
})

describe('AiAssistantPanel：运行状态查询命令表单（1.5.7 新功能）', () => {
    it('添加模型时提交 statusCommand（trim 后随 models 保存）', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)

        await wrapper.find('#ai-model-form-name').setValue('本地 Qwen')
        await wrapper.find('#ai-model-form-model').setValue('qwen2.5')
        await wrapper.find('#ai-model-form-status-command').setValue('  ollama ps  ')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        const models = lastSavePayload().models ?? []
        expect(models[models.length - 1].statusCommand).toBe('ollama ps')
    })

    it('编辑模型时回显命令；清空后保存载荷不再包含该字段（删除旧配置）', async () => {
        aiStore = new FakeAiConfigStore(
            snapshot({
                enabled: true,
                models: [model({ id: 'm1', statusCommand: 'ollama ps' })],
                defaultModelId: 'm1'
            })
        )
        const wrapper = mountPanel()
        await flushPromises()
        await openEditForm(wrapper)

        const input = wrapper.find('#ai-model-form-status-command')
        expect((input.element as HTMLInputElement).value).toBe('ollama ps')
        await input.setValue('')
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        expect(lastSavePayload().models?.[0]).not.toHaveProperty('statusCommand')
    })

    it('命令超过长度上限：表单校验拒绝保存并提示', async () => {
        const wrapper = mountPanel()
        await flushPromises()
        await openAddForm(wrapper)

        await wrapper.find('#ai-model-form-name').setValue('本地 Qwen')
        await wrapper.find('#ai-model-form-model').setValue('qwen2.5')
        await wrapper.find('#ai-model-form-status-command').setValue('x'.repeat(501))
        await wrapper.find('[data-testid="ai-model-form"]').trigger('submit')
        await flushPromises()

        expect(wrapper.find('[data-testid="ai-form-error"]').text()).toContain('500')
        expect(callsOf(IPC.AI.SAVE_CONFIG)).toHaveLength(0)
    })
})

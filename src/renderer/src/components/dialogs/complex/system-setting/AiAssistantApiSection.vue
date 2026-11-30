<template>
    <!--
        AI 助手配置「API」节点内容（1.5.7 体验调整）：
        - 连接方式说明：本地模型（Ollama / LM Studio 服务地址，无需密钥）与远程 API
          （OpenAI 兼容 baseUrl + 密钥），并引导去「模型」页配置；
        - API 模型（provider=remote）卡片列表：名称 / 端点 / 密钥状态（已配置只显示掩码）/
          模型 ID / 默认标记 / 操作（编辑、测试连接、清除密钥）；
        - 密钥与隐私说明：复用面板同一 `apiKeyStorage` 文案（safe / memory）与隐私说明；
        - 空态：没有远程模型时引导「去模型页添加 API 模型」（切换左导航到模型页并打开 API 模型 tab）。
        本组件无 IPC / 业务状态，全部操作以事件交由父面板复用既有保存 / 测试链路。
    -->
    <div class="ai-api-section" data-testid="ai-api-section">
        <!-- ==================== 连接方式与引导 ==================== -->
        <section class="settings-group ai-api-overview-group">
            <div class="group-title">
                <span class="group-title-text">
                    {{ t('dialogRenderer.aiAssistant.apiPageTitle') }}
                </span>
                <InfoTip :text="t('dialogRenderer.aiAssistant.apiPageDesc')" />
            </div>
            <p class="ai-api-desc" data-testid="ai-api-page-desc">
                {{ t('dialogRenderer.aiAssistant.apiPageDesc') }}
            </p>

            <!-- 连接方式：本地服务地址 / 远程 OpenAI 兼容接口 -->
            <h4 class="ai-api-connection-heading" data-testid="ai-api-connection-title">
                {{ t('dialogRenderer.aiAssistant.apiConnectionModesTitle') }}
            </h4>
            <div class="ai-api-connection-grid" data-testid="ai-api-connection-modes">
                <div class="ai-api-connection-card" data-testid="ai-api-connection-local">
                    <h4 class="ai-api-connection-title">
                        {{ t('dialogRenderer.aiAssistant.apiConnectionLocalTitle') }}
                    </h4>
                    <p class="ai-api-connection-desc">
                        {{ t('dialogRenderer.aiAssistant.apiConnectionLocalDesc') }}
                    </p>
                </div>
                <div class="ai-api-connection-card" data-testid="ai-api-connection-remote">
                    <h4 class="ai-api-connection-title">
                        {{ t('dialogRenderer.aiAssistant.apiConnectionRemoteTitle') }}
                    </h4>
                    <p class="ai-api-connection-desc">
                        {{ t('dialogRenderer.aiAssistant.apiConnectionRemoteDesc') }}
                    </p>
                </div>
            </div>

            <div class="ai-api-overview-actions">
                <button
                    type="button"
                    class="browse-btn ai-api-go-models-btn"
                    data-testid="ai-api-go-models"
                    @click="emit('go-models')"
                >
                    {{ t('dialogRenderer.aiAssistant.apiGoModels') }}
                </button>
                <span class="ai-api-go-models-hint">
                    {{ t('dialogRenderer.aiAssistant.apiGoModelsHint') }}
                </span>
            </div>
        </section>

        <!-- ==================== API 模型列表 ==================== -->
        <section class="settings-group ai-api-models-group">
            <div class="group-title">
                <span class="group-title-text">
                    {{ t('dialogRenderer.aiAssistant.apiRemoteModelsTitle') }}
                </span>
            </div>

            <!-- 空态：还没有远程模型 -->
            <div v-if="remoteModels.length === 0" class="ai-api-empty" data-testid="ai-api-empty">
                <p class="ai-api-empty-title">
                    {{ t('dialogRenderer.aiAssistant.apiEmptyTitle') }}
                </p>
                <p class="ai-api-empty-desc">
                    {{ t('dialogRenderer.aiAssistant.apiEmptyDesc') }}
                </p>
                <button
                    type="button"
                    class="browse-btn ai-api-add-model-btn"
                    data-testid="ai-api-add-model"
                    :disabled="aiBusy || !aiAvailable"
                    @click="emit('add-api-model')"
                >
                    {{ t('dialogRenderer.aiAssistant.apiAddApiModel') }}
                </button>
            </div>

            <template v-else>
                <ul class="ai-api-model-list" data-testid="ai-api-model-list">
                    <li
                        v-for="model in remoteModels"
                        :key="model.id"
                        class="ai-api-model-card"
                        :data-model-id="model.id"
                        data-testid="ai-api-model-item"
                    >
                        <div class="ai-api-model-head">
                            <span class="ai-api-model-name">{{ model.name }}</span>
                            <UiBadge
                                v-if="model.id === defaultModelId"
                                class="ai-badge ai-default-badge"
                                variant="ok"
                                data-testid="ai-api-default-badge"
                            >
                                {{ t('dialogRenderer.aiAssistant.defaultBadge') }}
                            </UiBadge>
                            <UiBadge
                                class="ai-badge"
                                :class="
                                    model.apiKeyConfigured ? 'ai-key-badge' : 'ai-key-missing-badge'
                                "
                                :variant="model.apiKeyConfigured ? 'info' : 'warn'"
                                data-testid="ai-api-key-badge"
                            >
                                {{
                                    model.apiKeyConfigured
                                        ? t('dialogRenderer.aiAssistant.keyConfiguredBadge')
                                        : t('dialogRenderer.aiAssistant.apiKeyMissingStatus')
                                }}
                            </UiBadge>
                        </div>

                        <dl class="ai-api-model-meta">
                            <div class="ai-api-meta-row">
                                <dt>{{ t('dialogRenderer.aiAssistant.apiEndpointLabel') }}</dt>
                                <dd>
                                    <code
                                        class="ai-api-model-endpoint"
                                        data-testid="ai-api-endpoint"
                                        >{{
                                            model.baseUrl.length > 0
                                                ? model.baseUrl
                                                : t('dialogRenderer.aiAssistant.apiEndpointDefault')
                                        }}</code
                                    >
                                </dd>
                            </div>
                            <div class="ai-api-meta-row">
                                <dt>{{ t('dialogRenderer.aiAssistant.apiKeyStatusLabel') }}</dt>
                                <dd data-testid="ai-api-key-status">
                                    <template v-if="model.apiKeyConfigured">
                                        {{
                                            t('dialogRenderer.aiAssistant.keyConfiguredBadge')
                                        }}：••••••••
                                    </template>
                                    <template v-else>
                                        {{ t('dialogRenderer.aiAssistant.apiKeyMissingStatus') }}
                                    </template>
                                </dd>
                            </div>
                            <div class="ai-api-meta-row">
                                <dt>{{ t('dialogRenderer.aiAssistant.formModel') }}</dt>
                                <dd>
                                    <code class="ai-api-model-id">{{ model.model }}</code>
                                </dd>
                            </div>
                        </dl>

                        <div class="ai-model-actions ai-api-model-actions">
                            <button
                                type="button"
                                class="browse-btn ai-api-edit-btn"
                                :disabled="aiBusy || !aiAvailable"
                                @click="emit('edit-model', model)"
                            >
                                {{ t('dialogRenderer.aiAssistant.editModel') }}
                            </button>
                            <button
                                type="button"
                                class="browse-btn ai-api-test-btn"
                                :disabled="aiBusy || !aiAvailable || testingModelId !== null"
                                @click="emit('test-model', model)"
                            >
                                {{
                                    testingModelId === model.id
                                        ? t('dialogRenderer.aiAssistant.testing')
                                        : t('dialogRenderer.aiAssistant.testConnection')
                                }}
                            </button>
                            <button
                                v-if="model.apiKeyConfigured"
                                type="button"
                                class="browse-btn ai-api-clear-key-btn"
                                :disabled="aiBusy || !aiAvailable"
                                @click="emit('clear-key', model)"
                            >
                                {{ t('dialogRenderer.aiAssistant.clearKey') }}
                            </button>
                        </div>

                        <p
                            v-if="testResults[model.id]"
                            class="ai-test-result"
                            :class="testResults[model.id].ok ? 'ai-success' : 'ai-error'"
                            data-testid="ai-test-result"
                        >
                            {{ testResults[model.id].message }}
                        </p>
                    </li>
                </ul>

                <div class="ai-api-list-actions">
                    <button
                        type="button"
                        class="browse-btn ai-api-add-model-btn"
                        data-testid="ai-api-add-model"
                        :disabled="aiBusy || !aiAvailable"
                        @click="emit('add-api-model')"
                    >
                        {{ t('dialogRenderer.aiAssistant.apiAddApiModel') }}
                    </button>
                </div>
            </template>
        </section>

        <!-- ==================== 密钥存储与隐私 ==================== -->
        <section class="settings-group ai-api-security-group">
            <div class="group-title">
                <span class="group-title-text">
                    {{ t('dialogRenderer.aiAssistant.apiSecurityTitle') }}
                </span>
                <InfoTip :text="t('dialogRenderer.aiAssistant.privacyNote')" />
            </div>
            <!-- 与模型页同一 apiKeyStorage 文案（safe = 系统安全存储加密 / memory = 仅本会话内存） -->
            <p class="ai-storage-hint" data-testid="ai-api-key-storage">{{ storageHint }}</p>
            <p class="ai-privacy-note">{{ t('dialogRenderer.aiAssistant.privacyNote') }}</p>
        </section>
    </div>
</template>

<script setup lang="ts">
/**
 * AI 助手配置「API」页（1.5.7 体验调整：左侧导航树第三类节点）。
 *
 * 只读展示 + 事件上抛，不直接调用 IPC：
 * - `go-models`：切换左导航到「模型」页；
 * - `add-api-model`：切换左导航到「模型」页并打开「API 模型」tab 表单；
 * - `edit-model`：切换左导航到「模型」页并打开该模型编辑表单；
 * - `test-model`：复用父面板「测试连接」链路（AI.CHAT 空 messages）；
 * - `clear-key`：复用父面板保存链路（`modelApiKey.clearApiKey`）。
 *
 * 数据快照、忙碌态、测试结果均来自父面板（单一状态源，避免与模型页状态分叉）。
 */
import { computed } from 'vue'
import type { AiConfigSnapshot, AiModelConfig } from '../../../../../../shared/types/ai'
import { t } from '../../../../common/i18n'
import UiBadge from '../../../common/ui/display/UiBadge.vue'
import InfoTip from '../../../common/InfoTip.vue'

interface Props {
    /** 全量模型（本组件只渲染 provider=remote 的远程 API 模型） */
    models: readonly AiModelConfig[]
    /** 默认模型 id（用于默认徽标） */
    defaultModelId: string | null
    /** 密钥存储形态（safe / memory；与模型页同一文案来源） */
    apiKeyStorage: AiConfigSnapshot['apiKeyStorage']
    /** 正在测试连接的模型 id（null = 无进行中测试） */
    testingModelId: string | null
    /** 按模型记录的最近一次连接测试结果 */
    testResults: Record<string, { ok: boolean; message: string }>
    /** 保存 / 测试等 AI 操作进行中 */
    aiBusy: boolean
    /** 受限 ipcRenderer 是否可用（不可用时禁用操作） */
    aiAvailable: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
    (e: 'go-models'): void
    (e: 'add-api-model'): void
    (e: 'edit-model', model: AiModelConfig): void
    (e: 'test-model', model: AiModelConfig): void
    (e: 'clear-key', model: AiModelConfig): void
}>()

/** 远程 API 模型（provider=remote；本地模型在「模型 → 本地模型」中管理） */
const remoteModels = computed(() => props.models.filter((model) => model.provider === 'remote'))

/** apiKeyStorage 形态提示（与模型页文案逐字一致） */
const storageHint = computed(() =>
    props.apiKeyStorage === 'safe'
        ? t('dialogRenderer.aiAssistant.storageSafe')
        : t('dialogRenderer.aiAssistant.storageMemory')
)
</script>

<style scoped>
/* 公共设置样式（分组卡片 / 标题 / 行 / 按钮）与 AI 助手公共视觉片段各自 @import：
   子组件内部节点不会继承父组件 scoped 样式，因此必须在本组件的 scoped 块内自行引入
   （与 settings-panel.css 的既有 @import 模式一致）。 */
@import './settings-panel.css';
@import './ai-assistant-shared.css';

.ai-api-section {
    display: flex;
    flex-direction: column;
}

.ai-api-desc {
    margin: 0 0 12px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.ai-api-connection-heading {
    margin: 0 0 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 连接方式：两张并排卡片（窄容器自动换行） */
.ai-api-connection-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
    margin-bottom: 12px;
}

.ai-api-connection-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.ai-api-connection-title {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
}

.ai-api-connection-desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.ai-api-overview-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.ai-api-go-models-hint {
    font-size: 12px;
    color: var(--ui-text-tertiary, var(--secondary-text-color));
}

/* API 模型卡片列表 */
.ai-api-model-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.ai-api-model-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.ai-api-model-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.ai-api-model-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
}

/* 元信息：端点 / 密钥状态 / 模型 ID（dl 两列） */
.ai-api-model-meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
}

.ai-api-meta-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    font-size: 12px;
    line-height: 1.6;
}

.ai-api-meta-row dt {
    flex: 0 0 auto;
    min-width: 64px;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.ai-api-meta-row dd {
    margin: 0;
    min-width: 0;
    color: var(--ui-text, var(--text-color));
    overflow-wrap: anywhere;
}

.ai-api-model-endpoint,
.ai-api-model-id {
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
    overflow-wrap: anywhere;
}

/* 列表底部引导按钮 */
.ai-api-list-actions {
    display: flex;
    margin-top: 12px;
}

/* 空态 */
.ai-api-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 16px;
    border: 1px dashed var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
}

.ai-api-empty-title {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
}

.ai-api-empty-desc {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}
</style>

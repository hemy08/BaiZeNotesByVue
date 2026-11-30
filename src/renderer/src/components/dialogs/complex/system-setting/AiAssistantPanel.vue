<template>
    <div class="setting-panel ai-assistant-panel">
        <!-- ==================== 左：导航树（模型 / MCP / API 三类） ==================== -->
        <nav
            class="ai-assistant-nav"
            role="tree"
            :aria-label="t('dialogRenderer.aiAssistant.navLabel')"
            data-testid="ai-nav-tree"
            @keydown="handleNavKeydown"
        >
            <div
                v-for="item in navItems"
                :id="`ai-nav-item-${item.id}`"
                :key="item.id"
                :ref="(el) => setNavItemRef(item.id, el)"
                class="ai-assistant-nav-item"
                :class="{ 'is-active': activeNav === item.id }"
                role="treeitem"
                :aria-level="1"
                :aria-selected="activeNav === item.id ? 'true' : 'false'"
                :aria-expanded="activeNav === item.id ? 'true' : 'false'"
                :aria-controls="`ai-nav-panel-${item.id}`"
                :aria-label="navItemAriaLabel(item)"
                :tabindex="focusedNav === item.id ? 0 : -1"
                :data-nav-id="item.id"
                @click="activateNav(item.id)"
            >
                <span class="ai-assistant-nav-icon" aria-hidden="true">{{ item.icon }}</span>
                <span class="ai-assistant-nav-label">{{ t(item.labelKey) }}</span>
                <UiBadge
                    v-if="item.id === 'models'"
                    class="ai-assistant-nav-badge"
                    variant="default"
                    data-testid="ai-nav-badge-models"
                >
                    {{ aiConfig.models.length }}
                </UiBadge>
                <UiBadge
                    v-else-if="item.id === 'mcp'"
                    class="ai-assistant-nav-badge"
                    :class="mcpRunning ? 'is-running' : 'is-stopped'"
                    :variant="mcpRunning ? 'ok' : 'default'"
                    data-testid="ai-nav-badge-mcp"
                >
                    {{
                        mcpRunning
                            ? t('dialogRenderer.aiAssistant.mcpRunning')
                            : t('dialogRenderer.aiAssistant.mcpStopped')
                    }}
                </UiBadge>
            </div>
        </nav>

        <!-- ==================== 右：配置内容（按导航节点切换，未选中节点不渲染） ==================== -->
        <div class="ai-assistant-content">
            <!-- 跨节点共享的操作反馈（AI 配置保存 / 加载 / 清除密钥；MCP 反馈仍留在 MCP 页） -->
            <p v-if="aiError" class="ai-error ai-assistant-banner" data-testid="ai-error">
                {{ aiError }}
            </p>
            <p v-if="aiMessage" class="ai-success ai-assistant-banner" data-testid="ai-success">
                {{ aiMessage }}
            </p>

            <!-- ==================== 模型页 ==================== -->
            <section
                v-if="activeNav === 'models'"
                id="ai-nav-panel-models"
                class="ai-assistant-page ai-nav-panel-models"
                role="region"
                aria-labelledby="ai-nav-item-models"
                data-testid="ai-nav-panel-models"
            >
                <div class="settings-group ai-models-group">
                    <div class="group-title">
                        <span class="group-title-text">
                            {{ t('dialogRenderer.aiAssistant.groupModels') }}
                        </span>
                        <!-- 隐私说明属解释性文案，按 1.5.6 约定收进 ⓘ（行高不常显长文） -->
                        <InfoTip :text="t('dialogRenderer.aiAssistant.privacyNote')" />
                    </div>

                    <div class="setting-row">
                        <div class="setting-label-group">
                            <label class="setting-label" for="ai-assistant-enabled">
                                {{ t('dialogRenderer.aiAssistant.enabledLabel') }}
                            </label>
                        </div>
                        <UiSwitch
                            id="ai-assistant-enabled"
                            :model-value="aiConfig.enabled"
                            native
                            class="setting-checkbox ai-enabled-checkbox"
                            :disabled="aiBusy || !aiAvailable"
                            @change="handleAiEnabledChange"
                        />
                    </div>

                    <!-- apiKeyStorage 形态提示：safe = 系统安全存储加密；memory = 仅本次会话内存 -->
                    <p class="ai-storage-hint" data-testid="ai-api-key-storage">
                        {{ storageHint }}
                    </p>

                    <!-- 空态引导：还没有模型时给出明确的下一步动作 -->
                    <div
                        v-if="aiConfig.models.length === 0"
                        class="ai-models-empty"
                        data-testid="ai-models-empty"
                    >
                        <p class="ai-models-empty-title">
                            {{ t('dialogRenderer.aiAssistant.modelsEmptyTitle') }}
                        </p>
                        <button
                            type="button"
                            class="browse-btn ai-add-model-btn"
                            :disabled="aiBusy || !aiAvailable"
                            @click="openAddModelForm('local')"
                        >
                            {{ t('dialogRenderer.aiAssistant.addModel') }}
                        </button>
                    </div>

                    <!-- 模型列表：名称 / 类型徽标 + 详情 / 模型名 / 默认标记 / 远程密钥已配置标记 -->
                    <ul v-else class="ai-model-list" data-testid="ai-model-list">
                        <li
                            v-for="model in aiConfig.models"
                            :key="model.id"
                            class="ai-model-item"
                            data-testid="ai-model-item"
                        >
                            <div class="ai-model-head">
                                <span class="ai-model-name">{{ model.name }}</span>
                                <span
                                    class="ai-badge ai-model-type-badge"
                                    :class="model.provider === 'remote' ? 'is-remote' : 'is-local'"
                                    data-testid="ai-model-type-badge"
                                >
                                    {{
                                        model.provider === 'remote'
                                            ? t('dialogRenderer.aiAssistant.modelTypeBadgeApi')
                                            : t('dialogRenderer.aiAssistant.modelTypeBadgeLocal')
                                    }}
                                </span>
                                <span class="ai-model-type">{{ describeModelType(model) }}</span>
                                <span
                                    v-if="model.id === aiConfig.defaultModelId"
                                    class="ai-badge ai-default-badge"
                                    data-testid="ai-default-badge"
                                >
                                    {{ t('dialogRenderer.aiAssistant.defaultBadge') }}
                                </span>
                                <span
                                    v-if="model.provider === 'remote' && model.apiKeyConfigured"
                                    class="ai-badge ai-key-badge"
                                    data-testid="ai-key-configured-badge"
                                >
                                    {{ t('dialogRenderer.aiAssistant.keyConfiguredBadge') }}
                                </span>
                            </div>
                            <code class="ai-model-id">{{ model.model }}</code>
                            <div class="ai-model-actions">
                                <button
                                    type="button"
                                    class="browse-btn ai-set-default-btn"
                                    :disabled="
                                        aiBusy ||
                                        !aiAvailable ||
                                        model.id === aiConfig.defaultModelId
                                    "
                                    @click="handleSetDefaultModel(model)"
                                >
                                    {{ t('dialogRenderer.aiAssistant.setDefault') }}
                                </button>
                                <button
                                    type="button"
                                    class="browse-btn ai-edit-model-btn"
                                    :disabled="aiBusy || !aiAvailable"
                                    @click="openEditModelForm(model)"
                                >
                                    {{ t('dialogRenderer.aiAssistant.editModel') }}
                                </button>
                                <button
                                    type="button"
                                    class="browse-btn ai-test-model-btn"
                                    :disabled="aiBusy || !aiAvailable || testingModelId !== null"
                                    @click="handleTestModel(model)"
                                >
                                    {{
                                        testingModelId === model.id
                                            ? t('dialogRenderer.aiAssistant.testing')
                                            : t('dialogRenderer.aiAssistant.testConnection')
                                    }}
                                </button>
                                <!-- 1.5.7 新功能：查询当前运行的模型（用户可配置命令；未配置走内置查询） -->
                                <button
                                    type="button"
                                    class="browse-btn ai-query-running-models-btn"
                                    data-testid="ai-query-running-models"
                                    :data-model-id="model.id"
                                    :disabled="
                                        aiBusy ||
                                        !aiAvailable ||
                                        !aiConfig.enabled ||
                                        queryingModelId !== null
                                    "
                                    @click="openQueryConfirm(model)"
                                >
                                    {{
                                        queryingModelId === model.id
                                            ? t('dialogRenderer.aiAssistant.queryRunning')
                                            : t('dialogRenderer.aiAssistant.queryRunningModels')
                                    }}
                                </button>
                                <button
                                    type="button"
                                    class="browse-btn ai-delete-model-btn"
                                    :disabled="aiBusy || !aiAvailable"
                                    @click="handleDeleteModel(model)"
                                >
                                    {{ t('dialogRenderer.aiAssistant.deleteModel') }}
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
                        <li class="ai-model-add-row">
                            <button
                                type="button"
                                class="browse-btn ai-add-model-btn"
                                :disabled="aiBusy || !aiAvailable"
                                @click="openAddModelForm('local')"
                            >
                                {{ t('dialogRenderer.aiAssistant.addModel') }}
                            </button>
                        </li>
                    </ul>

                    <!-- 1.5.7 缺陷修复：小字说明「测试连接」测的是什么（连通性 + 模型是否已安装/加载，
                         不做推理），避免用户把「连接成功」误读为「模型已启动、推理可用」 -->
                    <p
                        v-if="aiConfig.models.length > 0"
                        class="ai-test-hint"
                        data-testid="ai-test-hint"
                    >
                        {{ t('dialogRenderer.aiAssistant.testHint') }}
                    </p>

                    <!-- 1.5.7 新功能：查询运行中模型的方式说明；AI 未启用时按钮禁用并给出原因 -->
                    <p
                        v-if="aiConfig.models.length > 0"
                        class="ai-query-hint"
                        data-testid="ai-query-hint"
                    >
                        {{
                            aiConfig.enabled
                                ? t('dialogRenderer.aiAssistant.queryHint')
                                : t('dialogRenderer.aiAssistant.queryDisabledHint')
                        }}
                    </p>

                    <!-- 运行中模型查询结果（来源标签 + 可读输出 + 模型列表 + 复制）；失败时给出可读原因 -->
                    <div
                        v-if="runningModelsResult"
                        class="ai-running-models-result"
                        data-testid="ai-running-models-result"
                    >
                        <div class="ai-running-models-head">
                            <span
                                v-if="runningModelsSourceLabel"
                                class="ai-badge ai-running-models-source"
                                data-testid="ai-running-models-source"
                            >
                                {{ runningModelsSourceLabel }}
                            </span>
                            <span class="ai-running-models-model-name">
                                {{ runningModelsResult.modelName }}
                            </span>
                            <button
                                type="button"
                                class="browse-btn ai-running-models-copy"
                                data-testid="ai-running-models-copy"
                                @click="copyRunningModelsOutput"
                            >
                                {{
                                    runningModelsCopied
                                        ? t('dialogRenderer.aiAssistant.queryCopied')
                                        : t('dialogRenderer.aiAssistant.queryCopyOutput')
                                }}
                            </button>
                        </div>
                        <p
                            v-if="runningModelsError"
                            class="ai-error"
                            data-testid="ai-running-models-error"
                        >
                            {{
                                t('dialogRenderer.aiAssistant.queryFailed', {
                                    error: runningModelsError
                                })
                            }}
                        </p>
                        <p v-if="runningModelsCommand" class="ai-running-models-command">
                            <span>{{
                                t('dialogRenderer.aiAssistant.queryConfirmCommandLabel')
                            }}</span>
                            <code data-testid="ai-running-models-command">{{
                                runningModelsCommand
                            }}</code>
                        </p>
                        <pre
                            class="ai-running-models-output"
                            data-testid="ai-running-models-output"
                            >{{ runningModelsOutput }}</pre>
                        <ul
                            v-if="runningModelsModels.length > 0"
                            class="ai-running-models-chips"
                            data-testid="ai-running-models-list"
                        >
                            <li
                                v-for="(item, index) in runningModelsModels"
                                :key="`${item.name}-${index}`"
                                class="ai-running-models-chip"
                                data-testid="ai-running-models-chip"
                            >
                                <code class="ai-running-models-chip-name">{{ item.name }}</code>
                                <span v-if="item.detail" class="ai-running-models-chip-detail">
                                    {{ item.detail }}
                                </span>
                            </li>
                        </ul>
                    </div>

                    <!-- 添加 / 编辑模型表单（提交后立即经 AI.SAVE_CONFIG 保存并生效；
                         添加模式提供「本地模型 / API 模型」两个分段 tab，编辑模式沿用原表单） -->
                    <form
                        v-if="modelForm"
                        class="ai-model-form"
                        data-testid="ai-model-form"
                        @submit.prevent="handleSubmitModelForm"
                    >
                        <div class="ai-form-title">
                            {{
                                modelForm.mode === 'edit'
                                    ? t('dialogRenderer.aiAssistant.formTitleEdit')
                                    : t('dialogRenderer.aiAssistant.addModel')
                            }}
                        </div>

                        <!-- 添加模式：本地模型 / API 模型 分段 tab -->
                        <template v-if="modelForm.mode === 'add'">
                            <div
                                class="ai-model-kind-tabs"
                                role="tablist"
                                :aria-label="t('dialogRenderer.aiAssistant.modelKindTabsLabel')"
                                @keydown.left.prevent="handleAddKindTabKey(-1)"
                                @keydown.right.prevent="handleAddKindTabKey(1)"
                            >
                                <button
                                    id="ai-model-kind-tab-local"
                                    type="button"
                                    role="tab"
                                    class="ai-model-kind-tab"
                                    :class="{ 'is-active': modelForm.provider === 'local' }"
                                    :aria-selected="
                                        modelForm.provider === 'local' ? 'true' : 'false'
                                    "
                                    aria-controls="ai-model-kind-panel-local"
                                    :tabindex="modelForm.provider === 'local' ? 0 : -1"
                                    data-model-kind="local"
                                    @click="switchAddModelKind('local')"
                                >
                                    {{ t('dialogRenderer.aiAssistant.modelKindLocal') }}
                                </button>
                                <button
                                    id="ai-model-kind-tab-remote"
                                    type="button"
                                    role="tab"
                                    class="ai-model-kind-tab"
                                    :class="{ 'is-active': modelForm.provider === 'remote' }"
                                    :aria-selected="
                                        modelForm.provider === 'remote' ? 'true' : 'false'
                                    "
                                    aria-controls="ai-model-kind-panel-remote"
                                    :tabindex="modelForm.provider === 'remote' ? 0 : -1"
                                    data-model-kind="remote"
                                    @click="switchAddModelKind('remote')"
                                >
                                    {{ t('dialogRenderer.aiAssistant.modelKindApi') }}
                                </button>
                            </div>

                            <!-- 本地模型表单：提供商 / 名称 / 基础 URL / 模型 ID / 密钥存储（无密钥） -->
                            <div
                                v-if="modelForm.provider === 'local'"
                                id="ai-model-kind-panel-local"
                                class="ai-model-kind-panel"
                                role="tabpanel"
                                aria-labelledby="ai-model-kind-tab-local"
                            >
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-local-provider">
                                        {{ t('dialogRenderer.aiAssistant.localProviderField') }}
                                    </label>
                                    <select
                                        id="ai-model-form-local-provider"
                                        class="setting-select"
                                        :value="modelForm.localProvider"
                                        :disabled="aiBusy"
                                        @change="handleLocalProviderChange"
                                    >
                                        <option value="ollama">Ollama</option>
                                        <option value="lmstudio">LM Studio</option>
                                    </select>
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-name">
                                        {{ t('dialogRenderer.aiAssistant.formName') }}
                                    </label>
                                    <input
                                        id="ai-model-form-name"
                                        v-model="modelForm.name"
                                        type="text"
                                        class="setting-input"
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-base-url">
                                        {{ t('dialogRenderer.aiAssistant.formBaseUrl') }}
                                    </label>
                                    <input
                                        id="ai-model-form-base-url"
                                        v-model="modelForm.baseUrl"
                                        type="text"
                                        class="setting-input"
                                        :placeholder="baseUrlPlaceholder"
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-model">
                                        {{ t('dialogRenderer.aiAssistant.formModel') }}
                                    </label>
                                    <input
                                        id="ai-model-form-model"
                                        v-model="modelForm.model"
                                        type="text"
                                        class="setting-input"
                                        :placeholder="formModelPlaceholder"
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <div class="setting-row">
                                    <span class="setting-label">
                                        {{ t('dialogRenderer.aiAssistant.formKeyStorageLabel') }}
                                    </span>
                                    <span
                                        class="ai-form-static-value"
                                        data-testid="ai-local-key-storage-none"
                                    >
                                        {{
                                            t('dialogRenderer.aiAssistant.formLocalKeyStorageNone')
                                        }}
                                    </span>
                                </div>
                                <p class="ai-form-hint" data-testid="ai-local-model-hint">
                                    {{ t('dialogRenderer.aiAssistant.formLocalModelHint') }}
                                </p>
                            </div>

                            <!-- API 模型表单：提供商 / 名称 / 基础 URL / 模型 ID / 密钥存储 / 密钥 -->
                            <div
                                v-else
                                id="ai-model-kind-panel-remote"
                                class="ai-model-kind-panel"
                                role="tabpanel"
                                aria-labelledby="ai-model-kind-tab-remote"
                            >
                                <div class="setting-row">
                                    <label
                                        class="setting-label"
                                        for="ai-model-form-remote-provider"
                                    >
                                        {{ t('dialogRenderer.aiAssistant.remoteProviderField') }}
                                    </label>
                                    <select
                                        id="ai-model-form-remote-provider"
                                        class="setting-select"
                                        :value="addRemoteProvider"
                                        :disabled="aiBusy"
                                        @change="handleRemoteProviderChange"
                                    >
                                        <option value="openai">OpenAI</option>
                                        <option value="custom">
                                            {{
                                                t('dialogRenderer.aiAssistant.remoteProviderCustom')
                                            }}
                                        </option>
                                    </select>
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-name">
                                        {{ t('dialogRenderer.aiAssistant.formName') }}
                                    </label>
                                    <input
                                        id="ai-model-form-name"
                                        v-model="modelForm.name"
                                        type="text"
                                        class="setting-input"
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-base-url">
                                        {{ t('dialogRenderer.aiAssistant.formBaseUrl') }}
                                    </label>
                                    <input
                                        id="ai-model-form-base-url"
                                        v-model="modelForm.baseUrl"
                                        type="text"
                                        class="setting-input"
                                        :placeholder="baseUrlPlaceholder"
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-model">
                                        {{ t('dialogRenderer.aiAssistant.formModel') }}
                                    </label>
                                    <input
                                        id="ai-model-form-model"
                                        v-model="modelForm.model"
                                        type="text"
                                        class="setting-input"
                                        :placeholder="formModelPlaceholder"
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <div class="setting-row">
                                    <span class="setting-label">
                                        {{ t('dialogRenderer.aiAssistant.formKeyStorageLabel') }}
                                    </span>
                                    <span
                                        class="ai-form-static-value"
                                        data-testid="ai-remote-key-storage-local"
                                    >
                                        {{
                                            t(
                                                'dialogRenderer.aiAssistant.formRemoteKeyStorageLocal'
                                            )
                                        }}
                                    </span>
                                </div>
                                <div class="setting-row">
                                    <label class="setting-label" for="ai-model-form-api-key">
                                        {{ t('dialogRenderer.aiAssistant.formApiKey') }}
                                    </label>
                                    <input
                                        id="ai-model-form-api-key"
                                        v-model="modelForm.apiKey"
                                        type="password"
                                        class="setting-input ai-api-key-input"
                                        autocomplete="off"
                                        spellcheck="false"
                                        :placeholder="
                                            t('dialogRenderer.aiAssistant.formApiKeyPlaceholder')
                                        "
                                        :disabled="aiBusy"
                                    />
                                </div>
                                <p class="ai-form-hint" data-testid="ai-remote-model-hint">
                                    {{ t('dialogRenderer.aiAssistant.formRemoteModelHint') }}
                                </p>
                            </div>
                        </template>

                        <!-- 编辑模式：沿用改造前的完整编辑表单（类型可切换 / 密钥掩码与清除） -->
                        <template v-else>
                            <div class="setting-row">
                                <label class="setting-label" for="ai-model-form-name">
                                    {{ t('dialogRenderer.aiAssistant.formName') }}
                                </label>
                                <input
                                    id="ai-model-form-name"
                                    v-model="modelForm.name"
                                    type="text"
                                    class="setting-input"
                                    :disabled="aiBusy"
                                />
                            </div>
                            <div class="setting-row">
                                <label class="setting-label" for="ai-model-form-provider">
                                    {{ t('dialogRenderer.aiAssistant.formProvider') }}
                                </label>
                                <select
                                    id="ai-model-form-provider"
                                    v-model="modelForm.provider"
                                    class="setting-select"
                                    :disabled="aiBusy"
                                >
                                    <option value="local">
                                        {{ t('dialogRenderer.aiAssistant.formProviderLocal') }}
                                    </option>
                                    <option value="remote">
                                        {{ t('dialogRenderer.aiAssistant.formProviderRemote') }}
                                    </option>
                                </select>
                            </div>
                            <div v-if="modelForm.provider === 'local'" class="setting-row">
                                <label class="setting-label" for="ai-model-form-local-provider">
                                    {{ t('dialogRenderer.aiAssistant.formLocalProvider') }}
                                </label>
                                <select
                                    id="ai-model-form-local-provider"
                                    v-model="modelForm.localProvider"
                                    class="setting-select"
                                    :disabled="aiBusy"
                                >
                                    <option value="ollama">Ollama</option>
                                    <option value="lmstudio">LM Studio</option>
                                </select>
                            </div>
                            <div class="setting-row">
                                <label class="setting-label" for="ai-model-form-base-url">
                                    {{ t('dialogRenderer.aiAssistant.formBaseUrl') }}
                                </label>
                                <input
                                    id="ai-model-form-base-url"
                                    v-model="modelForm.baseUrl"
                                    type="text"
                                    class="setting-input"
                                    :placeholder="baseUrlPlaceholder"
                                    :disabled="aiBusy"
                                />
                            </div>
                            <div v-if="modelForm.provider === 'remote'" class="setting-row">
                                <label class="setting-label" for="ai-model-form-api-key">
                                    {{ t('dialogRenderer.aiAssistant.formApiKey') }}
                                </label>
                                <input
                                    id="ai-model-form-api-key"
                                    v-model="modelForm.apiKey"
                                    type="password"
                                    class="setting-input ai-api-key-input"
                                    autocomplete="off"
                                    spellcheck="false"
                                    :placeholder="
                                        t('dialogRenderer.aiAssistant.formApiKeyPlaceholder')
                                    "
                                    :disabled="aiBusy"
                                />
                            </div>
                            <!-- 已保存密钥：掩码展示 + 清除按钮（始终不回显明文） -->
                            <div
                                v-if="modelForm.provider === 'remote' && modelForm.apiKeyConfigured"
                                class="ai-key-status"
                                data-testid="ai-key-masked"
                            >
                                <span class="ai-key-mask">
                                    {{
                                        t('dialogRenderer.aiAssistant.keyConfiguredBadge')
                                    }}：••••••••
                                </span>
                                <button
                                    type="button"
                                    class="browse-btn ai-clear-key-btn"
                                    :disabled="aiBusy || !aiAvailable"
                                    @click="handleClearModelKey"
                                >
                                    {{ t('dialogRenderer.aiAssistant.clearKey') }}
                                </button>
                            </div>
                            <div class="setting-row">
                                <label class="setting-label" for="ai-model-form-model">
                                    {{ t('dialogRenderer.aiAssistant.formModel') }}
                                </label>
                                <input
                                    id="ai-model-form-model"
                                    v-model="modelForm.model"
                                    type="text"
                                    class="setting-input"
                                    :placeholder="formModelPlaceholder"
                                    :disabled="aiBusy"
                                />
                            </div>
                        </template>

                        <!-- 1.5.7 新功能：用户可配置「运行状态查询命令」（查询当前运行的模型用） -->
                        <div class="setting-row">
                            <label class="setting-label" for="ai-model-form-status-command">
                                {{ t('dialogRenderer.aiAssistant.formStatusCommand') }}
                            </label>
                            <input
                                id="ai-model-form-status-command"
                                v-model="modelForm.statusCommand"
                                type="text"
                                class="setting-input ai-status-command-input"
                                data-testid="ai-model-form-status-command"
                                :placeholder="statusCommandPlaceholder"
                                :disabled="aiBusy"
                                spellcheck="false"
                                autocomplete="off"
                            />
                        </div>
                        <p class="ai-status-command-hint" data-testid="ai-status-command-hint">
                            {{ t('dialogRenderer.aiAssistant.formStatusCommandHint') }}
                        </p>
                        <p v-if="formError" class="ai-error" data-testid="ai-form-error">
                            {{ formError }}
                        </p>
                        <p
                            v-if="formTestHint"
                            class="ai-form-test-hint"
                            data-testid="ai-form-test-hint"
                        >
                            {{ formTestHint }}
                        </p>
                        <div class="ai-form-actions">
                            <button
                                type="submit"
                                class="browse-btn ai-save-model-btn"
                                :disabled="aiBusy || !aiAvailable"
                            >
                                {{
                                    modelForm.mode === 'edit'
                                        ? t('dialogRenderer.aiAssistant.saveModel')
                                        : modelForm.provider === 'remote'
                                          ? t('dialogRenderer.aiAssistant.addApiModel')
                                          : t('dialogRenderer.aiAssistant.addLocalModel')
                                }}
                            </button>
                            <button
                                type="button"
                                class="browse-btn ai-test-form-model-btn"
                                :disabled="aiBusy || !aiAvailable || testingModelId !== null"
                                @click="handleTestFormModel"
                            >
                                {{
                                    testingModelId !== null && testingModelId === modelForm.id
                                        ? t('dialogRenderer.aiAssistant.testing')
                                        : t('dialogRenderer.aiAssistant.testModel')
                                }}
                            </button>
                            <button
                                type="button"
                                class="browse-btn ai-cancel-model-btn"
                                :disabled="aiBusy"
                                @click="closeModelForm"
                            >
                                {{ t('common.cancel') }}
                            </button>
                        </div>
                    </form>

                    <p class="ai-privacy-note">{{ t('dialogRenderer.aiAssistant.privacyNote') }}</p>
                </div>
            </section>

            <!-- ==================== MCP 页 ==================== -->
            <section
                v-else-if="activeNav === 'mcp'"
                id="ai-nav-panel-mcp"
                class="ai-assistant-page ai-nav-panel-mcp"
                role="region"
                aria-labelledby="ai-nav-item-mcp"
                data-testid="ai-nav-panel-mcp"
            >
                <!-- 本地代理（1.5.7 新功能：真实自动检测——点击「检测本地代理」才扫描本机
                     PATH；首次进入页面不自动检测，初始态统一「未检测」） -->
                <div class="settings-group mcp-local-agents-group" data-testid="mcp-local-agents">
                    <div class="group-title">
                        <span class="group-title-text">
                            {{ t('dialogRenderer.aiAssistant.mcpLocalAgentsTitle') }}
                        </span>
                        <InfoTip :text="t('dialogRenderer.aiAssistant.mcpLocalAgentsHint')" />
                    </div>
                    <p class="mcp-local-agents-desc" data-testid="mcp-local-agents-desc">
                        {{ t('dialogRenderer.aiAssistant.mcpLocalAgentsHint') }}
                    </p>
                    <ul
                        class="mcp-local-agent-list"
                        data-testid="mcp-local-agent-list"
                        :aria-busy="localAgentsBusy"
                    >
                        <li
                            v-for="agent in localAgentStates"
                            :key="agent.id"
                            class="mcp-local-agent-card"
                            :data-agent-id="agent.id"
                            :data-agent-status="agent.status"
                            :data-agent-version="agent.version ?? ''"
                            :title="agent.error ?? ''"
                            data-testid="mcp-local-agent-item"
                        >
                            <span class="mcp-local-agent-name">{{ agent.name }}</span>
                            <span
                                class="mcp-local-agent-status"
                                :class="`is-${agent.status}`"
                                data-testid="mcp-local-agent-status"
                            >
                                {{ localAgentStatusText(agent) }}
                            </span>
                        </li>
                    </ul>
                    <!-- 检测失败明细：仅在有失败项时渲染（可读原因 + 同一按钮重试；正常态不占空间） -->
                    <ul
                        v-if="localAgentErrors.length > 0"
                        class="mcp-local-agents-error-list"
                        data-testid="mcp-local-agents-error-list"
                    >
                        <li
                            v-for="item in localAgentErrors"
                            :key="item.id"
                            class="mcp-local-agents-error-item"
                        >
                            {{
                                t('dialogRenderer.aiAssistant.mcpLocalAgentDetectErrorItem', {
                                    name: item.name,
                                    error: item.error
                                })
                            }}
                        </li>
                    </ul>
                    <p
                        class="mcp-local-agents-detect-hint"
                        data-testid="mcp-local-agents-detect-hint"
                    >
                        {{ t('dialogRenderer.aiAssistant.mcpLocalAgentDetectHint') }}
                    </p>
                    <div class="mcp-config-actions">
                        <button
                            type="button"
                            class="browse-btn mcp-detect-agents-btn"
                            data-testid="mcp-detect-agents"
                            :disabled="localAgentsBusy || !mcpAvailable"
                            :aria-busy="localAgentsBusy"
                            @click="detectLocalAgents"
                        >
                            {{
                                localAgentsBusy
                                    ? t('dialogRenderer.aiAssistant.mcpLocalAgentDetecting')
                                    : t('dialogRenderer.aiAssistant.mcpLocalAgentDetect')
                            }}
                        </button>
                        <button
                            type="button"
                            class="browse-btn mcp-copy-config-btn"
                            data-testid="mcp-copy-config"
                            :disabled="!mcpRunning || mcpBusy"
                            @click="copyMcpConfig"
                        >
                            {{
                                mcpConfigCopied
                                    ? t('dialogRenderer.aiAssistant.mcpConfigCopied')
                                    : t('dialogRenderer.aiAssistant.mcpCopyConfig')
                            }}
                        </button>
                    </div>
                    <!-- 检测进度 / 完成汇总 / 失败原因：常驻 aria-live 区域（读屏可捕获异步更新） -->
                    <p
                        class="mcp-local-agents-feedback"
                        :class="{ 'is-error': localAgentsError.length > 0 }"
                        role="status"
                        aria-live="polite"
                        data-testid="mcp-local-agents-feedback"
                    >
                        {{ localAgentsFeedback }}
                    </p>
                    <p
                        v-if="!mcpRunning"
                        class="mcp-config-hint"
                        data-testid="mcp-config-needs-running"
                    >
                        {{ t('dialogRenderer.aiAssistant.mcpConfigNeedsRunning') }}
                    </p>
                    <p
                        v-else-if="mcpTokenMissing"
                        class="mcp-config-hint"
                        data-testid="mcp-config-token-missing"
                    >
                        {{ t('dialogRenderer.aiAssistant.mcpConfigTokenMissingNote') }}
                    </p>
                </div>

                <!-- ==================== MCP 服务（只读桥） ==================== -->
                <div class="settings-group mcp-server-group">
                    <div class="group-title">
                        <span class="group-title-text">
                            {{ t('dialogRenderer.aiAssistant.groupMcp') }}
                        </span>
                        <InfoTip :text="t('dialogRenderer.aiAssistant.mcpHint')" />
                    </div>
                    <div class="setting-row">
                        <div class="setting-label-group">
                            <label class="setting-label" for="mcp-server-enabled">
                                {{ t('dialogRenderer.aiAssistant.mcpEnabled') }}
                            </label>
                        </div>
                        <UiSwitch
                            id="mcp-server-enabled"
                            :model-value="mcpRunning"
                            native
                            class="setting-checkbox"
                            :disabled="mcpBusy || !mcpAvailable"
                            @change="handleMcpToggle"
                        />
                    </div>

                    <div class="mcp-server-status" data-testid="mcp-server-status">
                        <span
                            class="mcp-server-status-badge"
                            :class="mcpRunning ? 'is-running' : 'is-stopped'"
                        >
                            {{
                                mcpRunning
                                    ? t('dialogRenderer.aiAssistant.mcpRunning')
                                    : t('dialogRenderer.aiAssistant.mcpStopped')
                            }}
                        </span>
                        <span v-if="mcpRunning" class="mcp-server-meta">
                            {{ t('dialogRenderer.aiAssistant.mcpPort') }}: {{ mcpStatus?.port }}
                        </span>
                        <span v-if="mcpRunning" class="mcp-server-meta">
                            {{ t('dialogRenderer.aiAssistant.mcpUrl') }}:
                            <code class="mcp-server-url">{{ mcpStatus?.url }}</code>
                        </span>
                        <span class="mcp-server-meta">
                            {{ t('dialogRenderer.aiAssistant.mcpToolsTitle') }}：{{
                                MCP_READONLY_TOOLS.length
                            }}
                        </span>
                    </div>

                    <!-- 端口配置：自动（null，优先 3847）或固定端口（1~65535，保存后随启停生效） -->
                    <div class="setting-row mcp-port-row">
                        <div class="setting-label-group">
                            <span class="setting-label">
                                {{ t('dialogRenderer.aiAssistant.mcpPort') }}
                            </span>
                        </div>
                        <div class="mcp-port-controls">
                            <label class="mcp-port-auto-label" for="mcp-port-auto">
                                <UiSwitch
                                    id="mcp-port-auto"
                                    v-model="mcpPortAuto"
                                    native
                                    class="setting-checkbox"
                                    :disabled="mcpBusy || !mcpAvailable"
                                />
                                {{ t('dialogRenderer.aiAssistant.mcpPortAuto') }}
                            </label>
                            <input
                                v-if="!mcpPortAuto"
                                id="mcp-port-input"
                                v-model="mcpPortInput"
                                type="number"
                                min="1"
                                max="65535"
                                step="1"
                                class="setting-input mcp-port-input"
                                :placeholder="t('dialogRenderer.aiAssistant.mcpPortPlaceholder')"
                                :disabled="mcpBusy || !mcpAvailable"
                            />
                            <button
                                type="button"
                                class="browse-btn mcp-apply-port-btn"
                                :disabled="mcpBusy || !mcpAvailable"
                                @click="handleApplyMcpPort"
                            >
                                {{ t('dialogRenderer.aiAssistant.mcpApplyPort') }}
                            </button>
                        </div>
                    </div>

                    <!-- 7 个只读工具（主进程 MCP tools 清单，仅展示不参与调用） -->
                    <ul class="mcp-tools-list" data-testid="mcp-tools-list">
                        <li v-for="tool in MCP_READONLY_TOOLS" :key="tool" class="mcp-tool-item">
                            <code class="mcp-tool-name">{{ tool }}</code>
                        </li>
                    </ul>

                    <div v-if="mcpRunning && mcpStatus?.token" class="mcp-token-row">
                        <span class="mcp-token-label">
                            {{ t('dialogRenderer.aiAssistant.mcpToken') }}
                        </span>
                        <code class="mcp-token-value">{{ mcpStatus.token }}</code>
                        <button
                            type="button"
                            class="browse-btn mcp-copy-token"
                            :disabled="mcpBusy"
                            @click="copyMcpToken"
                        >
                            {{
                                tokenCopied
                                    ? t('dialogRenderer.aiAssistant.mcpTokenCopied')
                                    : t('dialogRenderer.aiAssistant.mcpCopyToken')
                            }}
                        </button>
                        <button
                            type="button"
                            class="browse-btn mcp-regenerate-token"
                            :disabled="mcpBusy"
                            @click="handleRegenerateMcpToken"
                        >
                            {{ t('dialogRenderer.aiAssistant.mcpRegenerateToken') }}
                        </button>
                    </div>

                    <p class="mcp-security-note">
                        {{ t('dialogRenderer.aiAssistant.mcpSecurityNote') }}
                    </p>
                    <p class="mcp-restart-hint">
                        {{ t('dialogRenderer.aiAssistant.mcpRestartHint') }}
                    </p>
                    <p v-if="mcpMessage" class="mcp-success" data-testid="mcp-success">
                        {{ mcpMessage }}
                    </p>
                    <p v-if="mcpError" class="mcp-error" data-testid="mcp-error">{{ mcpError }}</p>
                </div>

                <!-- ============ 1.5.8 Wave 3：MCP 客户端（外部 MCP 服务器，REQ-AG-05） ============ -->
                <div class="settings-group mcp-client-group" data-testid="mcp-client-group">
                    <div class="setting-label-row">
                        <span class="setting-label">{{
                            t('dialogRenderer.aiAssistant.mcpClientTitle')
                        }}</span>
                        <InfoTip :text="t('dialogRenderer.aiAssistant.mcpClientHint')" />
                    </div>
                    <p class="mcp-client-desc" data-testid="mcp-client-desc">
                        {{ t('dialogRenderer.aiAssistant.mcpClientHint') }}
                    </p>
                    <div class="mcp-client-toolbar">
                        <button
                            type="button"
                            class="browse-btn mcp-client-add"
                            data-testid="mcp-client-add"
                            :disabled="mcpClientBusy || !mcpAvailable"
                            @click="openMcpClientForm()"
                        >
                            {{ t('dialogRenderer.aiAssistant.mcpClientAdd') }}
                        </button>
                        <button
                            type="button"
                            class="browse-btn mcp-client-refresh"
                            data-testid="mcp-client-refresh"
                            :disabled="mcpClientBusy || !mcpAvailable"
                            @click="refreshMcpClients(false)"
                        >
                            {{ t('dialogRenderer.aiAssistant.mcpClientRefresh') }}
                        </button>
                    </div>
                    <p
                        v-if="mcpClientError"
                        class="mcp-client-error"
                        data-testid="mcp-client-error"
                        role="alert"
                    >
                        {{ mcpClientError }}
                    </p>
                    <p
                        v-if="mcpClientMessage"
                        class="mcp-client-success"
                        data-testid="mcp-client-success"
                    >
                        {{ mcpClientMessage }}
                    </p>
                    <p
                        v-if="mcpClientServers.length === 0"
                        class="mcp-client-empty"
                        data-testid="mcp-client-empty"
                    >
                        {{ t('dialogRenderer.aiAssistant.mcpClientEmpty') }}
                    </p>
                    <ul v-else class="mcp-client-list" data-testid="mcp-client-list">
                        <li
                            v-for="server in mcpClientServers"
                            :key="server.id"
                            class="mcp-client-item"
                            data-testid="mcp-client-item"
                            :data-server-id="server.id"
                            :data-status="server.status"
                        >
                            <div class="mcp-client-item-head">
                                <span class="mcp-client-name">{{ server.name }}</span>
                                <span
                                    class="mcp-client-badge mcp-client-badge--transport"
                                    data-testid="mcp-client-transport-badge"
                                >
                                    {{ t(MCP_CLIENT_TRANSPORT_LABEL_KEYS[server.transport]) }}
                                </span>
                                <span
                                    class="mcp-client-badge"
                                    :class="`is-${server.status}`"
                                    data-testid="mcp-client-status"
                                >
                                    {{ t(MCP_CLIENT_STATUS_LABEL_KEYS[server.status]) }}
                                </span>
                                <span
                                    class="mcp-client-tool-count"
                                    data-testid="mcp-client-tool-count"
                                >
                                    {{
                                        t('dialogRenderer.aiAssistant.mcpClientToolCount', {
                                            count: server.toolCount
                                        })
                                    }}
                                </span>
                            </div>
                            <p class="mcp-client-endpoint" data-testid="mcp-client-endpoint">
                                <code>{{
                                    server.transport === 'http'
                                        ? server.url
                                        : [server.command, ...server.args].join(' ')
                                }}</code>
                            </p>
                            <p v-if="server.envKeys.length > 0" class="mcp-client-env-keys">
                                {{
                                    t('dialogRenderer.aiAssistant.mcpClientEnvKeys', {
                                        keys: server.envKeys.join(', ')
                                    })
                                }}
                            </p>
                            <p
                                v-if="server.lastError"
                                class="mcp-client-last-error"
                                data-testid="mcp-client-last-error"
                            >
                                {{ server.lastError }}
                            </p>
                            <div class="mcp-client-toggles">
                                <label class="mcp-client-toggle">
                                    <input
                                        type="checkbox"
                                        :data-testid="`mcp-client-enabled-${server.id}`"
                                        :checked="server.enabled"
                                        :disabled="mcpClientBusy"
                                        @change="handleMcpClientToggle(server, $event)"
                                    />
                                    {{ t('dialogRenderer.aiAssistant.mcpClientEnabled') }}
                                </label>
                                <label class="mcp-client-toggle">
                                    <input
                                        type="checkbox"
                                        :data-testid="`mcp-client-trust-${server.id}`"
                                        :checked="server.trustReadonly"
                                        :disabled="mcpClientBusy"
                                        @change="handleMcpClientTrustToggle(server, $event)"
                                    />
                                    {{ t('dialogRenderer.aiAssistant.mcpClientTrustReadonly') }}
                                </label>
                            </div>
                            <div class="mcp-client-actions">
                                <button
                                    type="button"
                                    class="browse-btn"
                                    data-testid="mcp-client-test"
                                    :disabled="mcpClientBusy"
                                    @click="testMcpClientServer(server)"
                                >
                                    {{ t('dialogRenderer.aiAssistant.mcpClientTest') }}
                                </button>
                                <button
                                    type="button"
                                    class="browse-btn"
                                    data-testid="mcp-client-edit"
                                    :disabled="mcpClientBusy"
                                    @click="openMcpClientForm(server)"
                                >
                                    {{ t('dialogRenderer.aiAssistant.mcpClientEdit') }}
                                </button>
                                <button
                                    type="button"
                                    class="browse-btn"
                                    data-testid="mcp-client-delete"
                                    :disabled="mcpClientBusy"
                                    @click="deleteMcpClientServer(server)"
                                >
                                    {{ t('dialogRenderer.aiAssistant.mcpClientDelete') }}
                                </button>
                            </div>
                        </li>
                    </ul>

                    <!-- 添加 / 编辑表单 -->
                    <div
                        v-if="mcpClientForm !== null"
                        class="mcp-client-form"
                        data-testid="mcp-client-form"
                    >
                        <h4 class="mcp-client-form-title">
                            {{
                                mcpClientForm.id.length > 0
                                    ? t('dialogRenderer.aiAssistant.mcpClientEditTitle')
                                    : t('dialogRenderer.aiAssistant.mcpClientAddTitle')
                            }}
                        </h4>
                        <label class="setting-label" for="mcp-client-name">
                            {{ t('dialogRenderer.aiAssistant.mcpClientName') }}
                        </label>
                        <input
                            id="mcp-client-name"
                            v-model="mcpClientForm.name"
                            class="setting-input"
                            :placeholder="t('dialogRenderer.aiAssistant.mcpClientNamePlaceholder')"
                            data-testid="mcp-client-name"
                        />
                        <div class="setting-row mcp-client-transport-row">
                            <span class="setting-label">
                                {{ t('dialogRenderer.aiAssistant.mcpClientTransport') }}
                            </span>
                            <div class="mcp-client-transport-options">
                                <label
                                    v-for="transport in MCP_CLIENT_TRANSPORT_OPTIONS"
                                    :key="transport"
                                    class="mcp-client-transport-option"
                                >
                                    <input
                                        type="radio"
                                        name="mcp-client-transport"
                                        :value="transport"
                                        :checked="mcpClientForm.transport === transport"
                                        data-testid="mcp-client-transport"
                                        :disabled="mcpClientBusy"
                                        @change="switchMcpClientTransport(transport)"
                                    />
                                    {{ t(MCP_CLIENT_TRANSPORT_LABEL_KEYS[transport]) }}
                                </label>
                            </div>
                        </div>
                        <template v-if="mcpClientForm.transport === 'http'">
                            <label class="setting-label" for="mcp-client-url">URL</label>
                            <input
                                id="mcp-client-url"
                                v-model="mcpClientForm.url"
                                class="setting-input"
                                placeholder="http://127.0.0.1:3000/mcp"
                                data-testid="mcp-client-url"
                            />
                        </template>
                        <template v-else>
                            <label class="setting-label" for="mcp-client-command">
                                {{ t('dialogRenderer.aiAssistant.mcpClientCommand') }}
                            </label>
                            <input
                                id="mcp-client-command"
                                v-model="mcpClientForm.command"
                                class="setting-input"
                                placeholder="npx"
                                data-testid="mcp-client-command"
                            />
                            <label class="setting-label" for="mcp-client-args">
                                {{ t('dialogRenderer.aiAssistant.mcpClientArgs') }}
                            </label>
                            <textarea
                                id="mcp-client-args"
                                v-model="mcpClientForm.argsText"
                                class="setting-textarea mcp-client-textarea"
                                rows="3"
                                data-testid="mcp-client-args"
                            ></textarea>
                            <label class="setting-label" for="mcp-client-env">
                                {{ t('dialogRenderer.aiAssistant.mcpClientEnv') }}
                            </label>
                            <textarea
                                id="mcp-client-env"
                                v-model="mcpClientForm.envText"
                                class="setting-textarea mcp-client-textarea"
                                rows="3"
                                data-testid="mcp-client-env"
                            ></textarea>
                            <p class="mcp-client-env-hint">
                                {{ t('dialogRenderer.aiAssistant.mcpClientEnvHint') }}
                            </p>
                        </template>
                        <div class="mcp-client-toggles">
                            <label class="mcp-client-toggle">
                                <input
                                    v-model="mcpClientForm.enabled"
                                    type="checkbox"
                                    data-testid="mcp-client-form-enabled"
                                />
                                {{ t('dialogRenderer.aiAssistant.mcpClientEnabled') }}
                            </label>
                            <label class="mcp-client-toggle">
                                <input
                                    v-model="mcpClientForm.trustReadonly"
                                    type="checkbox"
                                    data-testid="mcp-client-form-trust"
                                />
                                {{ t('dialogRenderer.aiAssistant.mcpClientTrustReadonly') }}
                            </label>
                        </div>
                        <p v-if="mcpClientFormError" class="mcp-client-error" role="alert">
                            {{ mcpClientFormError }}
                        </p>
                        <div class="mcp-client-actions">
                            <button
                                type="button"
                                class="browse-btn"
                                data-testid="mcp-client-cancel"
                                :disabled="mcpClientBusy"
                                @click="closeMcpClientForm"
                            >
                                {{ t('common.cancel') }}
                            </button>
                            <button
                                type="button"
                                class="browse-btn"
                                data-testid="mcp-client-save"
                                :disabled="mcpClientBusy"
                                @click="saveMcpClientForm"
                            >
                                {{ t('dialogRenderer.aiAssistant.mcpClientSave') }}
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            <!-- ==================== API 页（远程 API 模型管理 + 密钥说明） ==================== -->
            <AiAssistantApiSection
                v-else
                :models="aiConfig.models"
                :default-model-id="aiConfig.defaultModelId"
                :api-key-storage="aiConfig.apiKeyStorage"
                :testing-model-id="testingModelId"
                :test-results="testResults"
                :ai-busy="aiBusy"
                :ai-available="aiAvailable"
                @go-models="handleApiGoModels"
                @add-api-model="handleApiAddModel"
                @edit-model="handleApiEditModel"
                @test-model="handleTestModel"
                @clear-key="handleApiClearKey"
            />
        </div>

        <!-- ==================== 查询运行中模型：执行前二次确认（复用 BaseDialog） ==================== -->
        <!--
            安全边界：模型配置了 statusCommand 时，命令将在主进程经 shell 执行；
            每次执行前都必须经用户显式确认（确认后才向主进程传 confirmExecution=true）。
            内置查询不执行任何命令，确认框展示内置查询说明，保持交互一致。
        -->
        <BaseDialog
            :visible="queryConfirm !== null"
            :title="t('dialogRenderer.aiAssistant.queryConfirmTitle')"
            width-size="confirm"
            @close="cancelQueryConfirm"
        >
            <div v-if="queryConfirm" class="ai-query-confirm-body" data-testid="ai-query-confirm">
                <p class="ai-query-confirm-model">
                    {{ queryConfirm.modelName }}
                </p>
                <template v-if="queryConfirm.command.length > 0">
                    <p class="ai-query-confirm-label">
                        {{ t('dialogRenderer.aiAssistant.queryConfirmCommandLabel') }}
                    </p>
                    <code class="ai-query-confirm-command" data-testid="ai-query-confirm-command">{{
                        queryConfirm.command
                    }}</code>
                </template>
                <template v-else>
                    <p class="ai-query-confirm-label">
                        {{ t('dialogRenderer.aiAssistant.queryConfirmBuiltinLabel') }}
                    </p>
                    <p class="ai-query-confirm-detail">
                        {{ t('dialogRenderer.aiAssistant.queryConfirmBuiltinDetail') }}
                    </p>
                </template>
                <p class="ai-query-confirm-warning" data-testid="ai-query-confirm-warning">
                    {{ t('dialogRenderer.aiAssistant.queryConfirmWarning') }}
                </p>
            </div>
            <template #footer>
                <button
                    type="button"
                    class="browse-btn ai-query-confirm-cancel"
                    data-testid="ai-query-confirm-cancel"
                    @click="cancelQueryConfirm"
                >
                    {{ t('common.cancel') }}
                </button>
                <button
                    type="button"
                    class="browse-btn ai-query-confirm-execute"
                    data-testid="ai-query-confirm-execute"
                    :disabled="queryingModelId !== null"
                    @click="confirmQueryRunningModels"
                >
                    {{
                        queryingModelId !== null
                            ? t('dialogRenderer.aiAssistant.queryRunning')
                            : t('dialogRenderer.aiAssistant.queryConfirmExecute')
                    }}
                </button>
            </template>
        </BaseDialog>

        <!-- ==================== 1.5.8 Wave 3：stdio MCP 服务器二次确认（spawn 前） ==================== -->
        <!--
            安全边界：stdio 服务器启用/测试连接会真实 spawn 用户配置的子进程，
            必须展示完整命令 + 参数 + 环境变量键名（值不展示）后才允许确认；
            用户取消则不发 IPC（不落盘、不 spawn）。
        -->
        <BaseDialog
            :visible="mcpStdioConfirm !== null"
            :title="t('dialogRenderer.aiAssistant.mcpStdioConfirmTitle')"
            width-size="medium"
            @close="cancelMcpStdioConfirm"
        >
            <div v-if="mcpStdioConfirm" class="mcp-stdio-confirm">
                <p class="mcp-stdio-confirm-label">
                    {{ t('dialogRenderer.aiAssistant.mcpStdioConfirmCommand') }}
                </p>
                <code class="mcp-stdio-confirm-command" data-testid="mcp-stdio-confirm-command">{{
                    mcpStdioConfirm.preview.commandLine
                }}</code>
                <template v-if="mcpStdioConfirm.preview.args.length > 0">
                    <p class="mcp-stdio-confirm-label">
                        {{ t('dialogRenderer.aiAssistant.mcpStdioConfirmArgs') }}
                    </p>
                    <ul class="mcp-stdio-confirm-args" data-testid="mcp-stdio-confirm-args">
                        <li
                            v-for="(arg, index) in mcpStdioConfirm.preview.args"
                            :key="`${index}-${arg}`"
                        >
                            <code>{{ arg }}</code>
                        </li>
                    </ul>
                </template>
                <p
                    v-if="mcpStdioConfirm.preview.envKeys.length > 0"
                    class="mcp-stdio-confirm-env"
                    data-testid="mcp-stdio-confirm-env"
                >
                    {{
                        t('dialogRenderer.aiAssistant.mcpStdioConfirmEnvKeys', {
                            keys: mcpStdioConfirm.preview.envKeys.join(', ')
                        })
                    }}
                </p>
                <p
                    class="mcp-stdio-confirm-warning"
                    role="alert"
                    data-testid="mcp-stdio-confirm-warning"
                >
                    {{ t('dialogRenderer.aiAssistant.mcpStdioConfirmWarning') }}
                </p>
            </div>
            <template #footer>
                <button
                    type="button"
                    class="browse-btn"
                    data-testid="mcp-stdio-confirm-cancel"
                    :disabled="mcpClientBusy"
                    @click="cancelMcpStdioConfirm"
                >
                    {{ t('common.cancel') }}
                </button>
                <button
                    type="button"
                    class="browse-btn mcp-stdio-confirm-apply"
                    data-testid="mcp-stdio-confirm-apply"
                    :disabled="mcpClientBusy"
                    @click="confirmMcpStdio"
                >
                    {{ t('dialogRenderer.aiAssistant.mcpStdioConfirmApply') }}
                </button>
            </template>
        </BaseDialog>
    </div>
</template>

<script setup lang="ts">
/**
 * AI 助手配置面板（1.5.7 体验调整：左右分栏 + 左侧导航树「模型 / MCP / API」）
 *
 * 由「功能」页签迁移并扩展而来（原 FeaturesPanel 的「AI 助手」「MCP 服务」两个分组），
 * 承载三部分配置，均**独立保存、立即生效**（不随设置页底部「应用」按钮）：
 *
 * 布局：
 * - 左侧 `role="tree"` 导航树（200px，模型 / MCP / API 三类，模型徽标显示模型数、
 *   MCP 徽标显示运行态；上下键移动焦点 + Enter/空格激活，Home/End 定位，ARIA
 *   `aria-selected` / `aria-expanded` / `aria-controls` 齐备）；
 * - 右侧内容区按节点切换（未选中节点不渲染，v-if），**切换节点不重置面板状态**：
 *   模型新增/编辑表单草稿、测试结果、查询结果、MCP 端口输入在切节点后仍保留。
 *
 * 一、模型页（默认节点）：
 * - 模型列表：名称 / 类型徽标（本地 / API）+ 类型详情 / 模型名 / 默认标记 / 远程密钥标记；
 *   编辑、设为默认、删除、测试连接、查询运行中模型（保留改造前全部功能与 data-testid）；
 * - 添加模型：表单提供「本地模型 / API 模型」两个分段 tab（参考图形态）——
 *   本地模型预填提供商默认名称与基础 URL（Ollama 11434 / LM Studio 1234）、密钥存储显示
 *   「无密钥」；API 模型预填 OpenAI 兼容 baseUrl、密钥存储显示「本地保存」并输入密钥；
 * - 编辑模型：沿用改造前的完整编辑表单（类型可切换、密钥掩码 + 清除）；
 * - 保存链路不变：`AI.SAVE_CONFIG` 提交完整模型列表 + 默认模型 + `modelApiKey`
 *   （保存 / 清除密钥）；「测试连接」仍按模型调 `AI.CHAT`（空 messages 探测），
 *   表单内「测试模型」在未保存时提示先添加保存（无未保存模型的 IPC 探测通道）。
 *
 * 二、MCP 服务（只读桥）：
 * - 本地代理检测区（1.5.7 新功能）：8 个代理卡片 + 一键「检测本地代理」；
 *   点击后调无参 `AI.DETECT_LOCAL_AGENTS`（主进程固定命令表扫描 PATH），卡片回填
 *   「已安装 · 版本 x.y.z」/「缺失」/「检测失败」；检测中禁用按钮并防重复点击，
 *   检测结果经 aria-live 播报；**首次进入 MCP 节点不自动检测**（初始态「未检测」）；
 * - 复制 MCP 客户端配置（运行态含地址/端口/令牌；未运行禁用并提示）；
 * - 启用开关（`MCP.SET_ENABLED`；启用时携带当前端口配置）、端口配置、状态展示、
 *   令牌复制 / 重置、7 个只读工具清单 + 回环/令牌安全说明（全部保留）。
 *
 * 三、API 页（子组件 `AiAssistantApiSection.vue`）：
 * - 连接方式说明（本地服务地址 / 远程 OpenAI 兼容 baseUrl）与「去模型页配置」引导；
 * - 远程（provider=remote）模型卡片：名称 / 端点 / 密钥状态（掩码）/ 默认标记 +
 *   编辑（跳模型页并打开编辑表单）、测试连接、清除密钥（复用 `modelApiKey.clearApiKey`）；
 * - 密钥存储与隐私说明（与模型页同一 `apiKeyStorage` 文案）；
 * - 空态引导去模型页添加 API 模型（切节点 + 打开 API 模型 tab）。
 *
 * 非 Electron 环境（测试桩 / 旧 preload）下整页降级为可读提示，不抛异常、不静默失败。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { IPC } from '../../../../../../shared/ipc-channels'
import type {
    AiConfigSnapshot,
    AiErrorCode,
    AiLocalProviderId,
    AiModelConfig,
    AiQueryRunningModelsResult,
    AiRunningModelEntry,
    AiSaveConfigRequest
} from '../../../../../../shared/types/ai'
import { AI_STATUS_COMMAND_MAX_CHARS } from '../../../../../../shared/constants/ai/ai'
import type {
    McpClientDeleteResult,
    McpClientListResult,
    McpClientRefreshToolsResult,
    McpClientSaveResult,
    McpClientServerInfo,
    McpClientTestConnectResult,
    McpServerStatus
} from '../../../../../../shared/types/ipc'
import { describeActionError } from '../../../../common/action-feedback'
import UiBadge from '../../../common/ui/display/UiBadge.vue'
import { t } from '../../../../common/i18n'
import UiSwitch from '../../../common/ui/form/UiSwitch.vue'
import { logger } from '../../../../common/logger'
import BaseDialog from '../../BaseDialog.vue'
import InfoTip from '../../../common/InfoTip.vue'
import AiAssistantApiSection from './AiAssistantApiSection.vue'
import {
    AI_ASSISTANT_NAV_ITEMS,
    DEFAULT_AI_ASSISTANT_NAV_ID,
    getFirstAiAssistantNavId,
    getLastAiAssistantNavId,
    moveAiAssistantNavFocus,
    type AiAssistantNavId,
    type AiAssistantNavItem
} from './ai-assistant-nav'
import {
    MCP_CLIENT_MAX_SERVERS,
    MCP_CLIENT_STATUS_LABEL_KEYS,
    MCP_CLIENT_TRANSPORT_LABEL_KEYS,
    MCP_CLIENT_TRANSPORT_OPTIONS,
    MCP_LOCAL_AGENT_STATUS_LABEL_KEYS,
    MCP_READONLY_TOOLS,
    applyMcpLocalAgentDetections,
    buildMcpStdioConfirmPreview,
    countMcpLocalAgentStatuses,
    createMcpClientServerDraft,
    createMcpLocalAgentStates,
    draftFromMcpClientServer,
    normalizeMcpClientServers,
    normalizeMcpLocalAgentDetections,
    serializeMcpClientConfig,
    validateMcpClientServerDraft,
    type McpClientServerDraft,
    type McpLocalAgentState,
    type McpStdioConfirmPreview
} from './ai-assistant-mcp'
import {
    AI_LOCAL_PROVIDER_DEFAULTS,
    AI_REMOTE_PROVIDER_DEFAULTS,
    createAddApiModelFormDraft,
    createAddLocalModelFormDraft,
    createAiModelId,
    createEditModelFormDraft,
    normalizeAiConfigSnapshot,
    toAiModelsPayload,
    validateAiModelForm,
    type AiModelFormDraft,
    type AiModelFormField,
    type AiRemoteProviderKind
} from './ai-assistant-model'

/** 渲染层受限 ipcRenderer 的最小结构（不直接依赖 Electron 类型；非 Electron 返回 null） */
interface RestrictedIpcRendererLike {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
}

/** 内联成功提示自动清除时间（ms） */
const STATUS_MESSAGE_TIMEOUT_MS = 3000
/** 「已复制」瞬时反馈复位时间（ms） */
const TOKEN_COPIED_RESET_MS = 2000

/** 取受限 ipcRenderer；非 Electron 环境（测试桩/旧 preload）返回 null */
function getRestrictedIpcRenderer(): RestrictedIpcRendererLike | null {
    if (typeof window === 'undefined') {
        return null
    }
    const ipcRenderer = (window as { electron?: { ipcRenderer?: RestrictedIpcRendererLike } })
        .electron?.ipcRenderer
    if (!ipcRenderer || typeof ipcRenderer.invoke !== 'function') {
        return null
    }
    return ipcRenderer
}

/** 读取主进程结构化失败中的可读原因（ok=false；非法返回 null） */
function readStructuredFailure(raw: unknown): string | null {
    if (!raw || typeof raw !== 'object') {
        return null
    }
    const record = raw as Record<string, unknown>
    if (record.ok !== false) {
        return null
    }
    const message = typeof record.message === 'string' ? record.message : ''
    return message.length > 0 ? message : t('common.unknown')
}

/* ==================== 左侧导航树（模型 / MCP / API） ==================== */

/** 导航项真源（`ai-assistant-nav.ts`；labelKey 为 i18n 键，模板内 t() 解析） */
const navItems = AI_ASSISTANT_NAV_ITEMS
/** 当前激活节点（决定右侧内容区渲染哪一个；默认模型页） */
const activeNav = ref<AiAssistantNavId>(DEFAULT_AI_ASSISTANT_NAV_ID)
/** 当前键盘焦点节点（roving tabindex；与 activeNav 分离，方向键只移动焦点） */
const focusedNav = ref<AiAssistantNavId>(DEFAULT_AI_ASSISTANT_NAV_ID)
/** 导航节点 DOM 引用（Enter/空格激活后保持焦点，方向键移动时主动聚焦目标节点） */
const navItemRefs = new Map<AiAssistantNavId, HTMLElement>()

/** 设置导航节点 DOM 引用（函数式 ref；卸载时传 null，Map 同步删除） */
function setNavItemRef(id: AiAssistantNavId, el: unknown): void {
    if (el instanceof HTMLElement) {
        navItemRefs.set(id, el)
        return
    }
    navItemRefs.delete(id)
}

/** 移动键盘焦点（方向键 / Home / End 共用；不切换右侧内容） */
function focusNavItem(id: AiAssistantNavId): void {
    focusedNav.value = id
    navItemRefs.get(id)?.focus()
}

/** 激活导航节点（点击 / Enter / 空格）：切换右侧内容并同步焦点到该节点 */
function activateNav(id: AiAssistantNavId): void {
    activeNav.value = id
    focusedNav.value = id
    formTestHint.value = ''
}

/** 导航树键盘交互：上下键移动焦点（循环）、Home/End 首尾、Enter/空格激活 */
function handleNavKeydown(event: KeyboardEvent): void {
    switch (event.key) {
        case 'ArrowDown':
            event.preventDefault()
            focusNavItem(moveAiAssistantNavFocus(focusedNav.value, 1))
            return
        case 'ArrowUp':
            event.preventDefault()
            focusNavItem(moveAiAssistantNavFocus(focusedNav.value, -1))
            return
        case 'Home':
            event.preventDefault()
            focusNavItem(getFirstAiAssistantNavId())
            return
        case 'End':
            event.preventDefault()
            focusNavItem(getLastAiAssistantNavId())
            return
        case 'Enter':
        case ' ':
            event.preventDefault()
            activateNav(focusedNav.value)
            return
        default:
            return
    }
}

/** 导航节点无障碍名称（节点名 + 徽标信息；避免读屏只读到图标 / 数字徽标） */
function navItemAriaLabel(item: AiAssistantNavItem): string {
    if (item.id === 'models') {
        return t('dialogRenderer.aiAssistant.navBadgeModelsAria', {
            count: aiConfig.value.models.length
        })
    }
    if (item.id === 'mcp') {
        const status = mcpRunning.value
            ? t('dialogRenderer.aiAssistant.mcpRunning')
            : t('dialogRenderer.aiAssistant.mcpStopped')
        return t('dialogRenderer.aiAssistant.navBadgeMcpAria', { status })
    }
    return t(item.labelKey)
}

/* ==================== 一、模型管理 ==================== */

/** AI 配置快照（初始为安全空态：关闭 + 无模型 + 内存存储） */
const aiConfig = ref<AiConfigSnapshot>({
    enabled: false,
    models: [],
    defaultModelId: null,
    apiKeyStorage: 'memory'
})
/** 受限 ipcRenderer 是否可用（不可用时整组禁用并提示） */
const aiAvailable = ref(true)
/** 保存/加载/连接测试进行中（禁用表单与按钮，防重复提交） */
const aiBusy = ref(false)
/** 操作失败的内联可见提示 */
const aiError = ref('')
/** 操作成功的瞬时提示 */
const aiMessage = ref('')
/** 当前打开的表单（null = 未打开；添加与编辑共用同一草稿结构） */
const modelForm = ref<AiModelFormDraft | null>(null)
/** 表单校验失败提示 */
const formError = ref('')
/** 表单内「测试模型」提示（未保存模型无 IPC 探测通道；保存后提示去列表/API 页测试） */
const formTestHint = ref('')
/** 添加 API 模型表单的提供商 UI 分类（openai / custom；只影响默认 name/baseUrl 预设，不落库） */
const addRemoteProvider = ref<AiRemoteProviderKind>('openai')
/** 正在测试连接的模型 id（同一时刻只允许一个，防并发探测） */
const testingModelId = ref<string | null>(null)
/** 按模型保存的最近一次连接测试结果 */
const testResults = ref<Record<string, { ok: boolean; message: string }>>({})
/** 正在查询运行中模型的模型 id（非 null = 查询进行中，防重复提交） */
const queryingModelId = ref<string | null>(null)
/** 待确认的运行状态查询（null = 确认框未打开；command 为空串表示走内置查询） */
const queryConfirm = ref<{ modelId: string; modelName: string; command: string } | null>(null)
/** 最近一次查询结果（含模型信息，供结果区内联展示） */
const runningModelsResult = ref<{
    modelId: string
    modelName: string
    result: AiQueryRunningModelsResult
} | null>(null)
/** 「查询结果已复制」瞬时反馈 */
const runningModelsCopied = ref(false)
/** 成功提示复位定时器（组件卸载时清理） */
let aiMessageTimer: ReturnType<typeof setTimeout> | null = null
/** 「已复制」复位定时器 */
let runningModelsCopiedTimer: ReturnType<typeof setTimeout> | null = null
/** 「MCP 配置已复制」复位定时器 */
let mcpConfigCopiedTimer: ReturnType<typeof setTimeout> | null = null

/** apiKeyStorage 形态提示（safe=加密保存 / memory=仅本会话） */
const storageHint = computed(() =>
    aiConfig.value.apiKeyStorage === 'safe'
        ? t('dialogRenderer.aiAssistant.storageSafe')
        : t('dialogRenderer.aiAssistant.storageMemory')
)

/** 表单接口基址占位（远程必填提示；本地留空=该 Provider 默认基址） */
const baseUrlPlaceholder = computed(() => {
    const form = modelForm.value
    if (!form) {
        return ''
    }
    return form.provider === 'remote'
        ? t('dialogRenderer.aiAssistant.formBaseUrlPlaceholderRemote')
        : t('dialogRenderer.aiAssistant.formBaseUrlPlaceholderLocal')
})

/**
 * 模型 ID 输入占位：添加模式按「本地 / API」给参考图示例（llama3.2 / gpt-4.1-mini），
 * 编辑模式沿用改造前的通用示例（qwen2.5 / deepseek-chat）。
 */
const formModelPlaceholder = computed(() => {
    const form = modelForm.value
    if (!form) {
        return ''
    }
    if (form.mode === 'edit') {
        return t('dialogRenderer.aiAssistant.formModelPlaceholder')
    }
    return form.provider === 'remote'
        ? t('dialogRenderer.aiAssistant.formModelPlaceholderRemote')
        : t('dialogRenderer.aiAssistant.formModelPlaceholderLocal')
})

/** 运行状态查询命令占位（按 Provider 给示例；远程模型留空使用内置 /v1/models 查询） */
const statusCommandPlaceholder = computed(() => {
    const form = modelForm.value
    if (!form) {
        return ''
    }
    if (form.provider === 'remote') {
        return t('dialogRenderer.aiAssistant.formStatusCommandPlaceholderRemote')
    }
    return form.localProvider === 'lmstudio'
        ? t('dialogRenderer.aiAssistant.formStatusCommandPlaceholderLmStudio')
        : t('dialogRenderer.aiAssistant.formStatusCommandPlaceholderOllama')
})

/** 查询结果来源标签（配置级失败无来源 → 空串，模板不渲染 badge） */
const runningModelsSourceLabel = computed(() => {
    const result = runningModelsResult.value?.result
    if (!result) {
        return ''
    }
    if (result.source === 'command') {
        return t('dialogRenderer.aiAssistant.querySourceCommand')
    }
    if (result.source === 'builtin') {
        return t('dialogRenderer.aiAssistant.querySourceBuiltin')
    }
    return ''
})

/** 查询结果的可读输出（内置查询空结果按当前语言显示「未检测到」，避免中英混杂） */
const runningModelsOutput = computed(() => {
    const result = runningModelsResult.value?.result
    if (!result) {
        return ''
    }
    if (!result.ok) {
        return result.output
    }
    if ((result.models?.length ?? 0) === 0 && result.source === 'builtin') {
        return t('dialogRenderer.aiAssistant.queryNoRunning')
    }
    return result.output
})

/** 查询结果中的模型条目（失败/无 models 时为空数组） */
const runningModelsModels = computed<AiRunningModelEntry[]>(() => {
    const result = runningModelsResult.value?.result
    if (!result || !result.ok || !Array.isArray(result.models)) {
        return []
    }
    return result.models
})

/** 查询结果中实际执行的用户命令原文（仅 source=command 时存在） */
const runningModelsCommand = computed(() => {
    const command = runningModelsResult.value?.result.command
    return typeof command === 'string' ? command : ''
})

/** 查询失败的可读原因（成功时为空串） */
const runningModelsError = computed(() => {
    const result = runningModelsResult.value?.result
    return result !== undefined && !result.ok ? result.error : ''
})

/** 模型类型展示文案（本地模型带 Provider 名；远程统一「远程 API」） */
function describeModelType(model: AiModelConfig): string {
    if (model.provider === 'remote') {
        return t('dialogRenderer.aiAssistant.formProviderRemote')
    }
    const localProviderName = model.localProvider === 'lmstudio' ? 'LM Studio' : 'Ollama'
    return `${t('dialogRenderer.aiAssistant.formProviderLocal')} · ${localProviderName}`
}

/** 表单校验失败的字段 → 界面文案（纯函数只回字段，文案留在组件层保证 i18n 静态可解析） */
function describeFormFieldError(field: AiModelFormField): string {
    switch (field) {
        case 'name':
            return t('dialogRenderer.aiAssistant.formNameRequired')
        case 'model':
            return t('dialogRenderer.aiAssistant.formModelRequired')
        case 'baseUrl':
            return t('dialogRenderer.aiAssistant.formBaseUrlRequired')
        case 'apiKey':
            return t('dialogRenderer.aiAssistant.formApiKeyRequired')
        case 'statusCommand':
            return t('dialogRenderer.aiAssistant.formStatusCommandTooLong', {
                max: AI_STATUS_COMMAND_MAX_CHARS
            })
    }
}

/** 显示一次性成功提示（自动清除，不常驻占位） */
function showAiMessage(message: string): void {
    aiMessage.value = message
    if (aiMessageTimer !== null) {
        clearTimeout(aiMessageTimer)
    }
    aiMessageTimer = setTimeout(() => {
        aiMessage.value = ''
        aiMessageTimer = null
    }, STATUS_MESSAGE_TIMEOUT_MS)
}

/** 应用主进程快照：同步配置；编辑中模型被删除时关闭表单；清理失效测试结果/查询结果 */
function applyConfigSnapshot(snapshot: AiConfigSnapshot): void {
    aiConfig.value = snapshot
    const editingId = modelForm.value?.id
    if (editingId && !snapshot.models.some((model) => model.id === editingId)) {
        closeModelForm()
    }
    const nextResults: Record<string, { ok: boolean; message: string }> = {}
    for (const [modelId, result] of Object.entries(testResults.value)) {
        if (snapshot.models.some((model) => model.id === modelId)) {
            nextResults[modelId] = result
        }
    }
    testResults.value = nextResults
    // 查询结果对应的模型被删除后不再展示（避免悬空结果误导）
    if (
        runningModelsResult.value !== null &&
        !snapshot.models.some((model) => model.id === runningModelsResult.value?.modelId)
    ) {
        runningModelsResult.value = null
    }
}

/** 读取 AI 配置（面板挂载时调用；失败只显示内联提示，不抛异常） */
async function loadAiConfig(): Promise<void> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        aiAvailable.value = false
        aiError.value = t('dialogRenderer.aiAssistant.unavailable')
        return
    }
    aiAvailable.value = true
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.AI.GET_CONFIG)
        const snapshot = normalizeAiConfigSnapshot(raw)
        if (snapshot === null) {
            aiError.value = t('dialogRenderer.aiAssistant.loadFailed', {
                error: t('common.unknown')
            })
            return
        }
        applyConfigSnapshot(snapshot)
        aiError.value = ''
    } catch (error) {
        logger.error('[Settings] 读取 AI 配置失败：', error)
        aiError.value = t('dialogRenderer.aiAssistant.loadFailed', {
            error: describeActionError(error, t('common.unknown'))
        })
    }
}

/**
 * 调 `AI.SAVE_CONFIG` 保存配置，成功返回最新快照并应用到界面；失败写入内联提示并返回 null。
 */
async function invokeSaveAiConfig(payload: AiSaveConfigRequest): Promise<AiConfigSnapshot | null> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        aiAvailable.value = false
        aiError.value = t('dialogRenderer.aiAssistant.unavailable')
        return null
    }
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.AI.SAVE_CONFIG, payload)
        const failure = readStructuredFailure(raw)
        if (failure !== null) {
            aiError.value = t('dialogRenderer.aiAssistant.saveFailed', { error: failure })
            return null
        }
        const record = raw && typeof raw === 'object' ? (raw as { config?: unknown }) : {}
        const snapshot = normalizeAiConfigSnapshot(record.config)
        if (snapshot === null) {
            aiError.value = t('dialogRenderer.aiAssistant.saveFailed', {
                error: t('common.unknown')
            })
            return null
        }
        applyConfigSnapshot(snapshot)
        aiError.value = ''
        return snapshot
    } catch (error) {
        logger.error('[Settings] 保存 AI 配置失败：', error)
        aiError.value = t('dialogRenderer.aiAssistant.saveFailed', {
            error: describeActionError(error, t('common.unknown'))
        })
        return null
    }
}

/** 启用开关：立即保存（失败时回退复选框展示到快照真实值） */
async function handleAiEnabledChange(event: Event): Promise<void> {
    if (aiBusy.value || !aiAvailable.value) {
        return
    }
    const input = event.target as HTMLInputElement
    aiBusy.value = true
    aiError.value = ''
    try {
        const snapshot = await invokeSaveAiConfig({ enabled: input.checked })
        if (snapshot === null) {
            input.checked = aiConfig.value.enabled
            return
        }
        showAiMessage(t('dialogRenderer.aiAssistant.saved'))
    } finally {
        aiBusy.value = false
    }
}

/**
 * 打开「添加模型」表单（1.5.7 体验调整：本地模型 / API 模型两个分段 tab）。
 *
 * @param kind 'local' = 本地模型 tab（默认，预填 Ollama 名称与 11434 基础 URL）；
 *             'remote' = API 模型 tab（预填 OpenAI 名称与官方 baseUrl）
 */
function openAddModelForm(kind: 'local' | 'remote' = 'local'): void {
    if (aiBusy.value || !aiAvailable.value) {
        return
    }
    formError.value = ''
    formTestHint.value = ''
    aiError.value = ''
    if (kind === 'remote') {
        addRemoteProvider.value = 'openai'
        modelForm.value = createAddApiModelFormDraft('openai')
        return
    }
    modelForm.value = createAddLocalModelFormDraft('ollama')
}

/**
 * 切换添加表单的「本地模型 / API 模型」分段 tab：按目标类型的参考图默认值重建草稿。
 *
 * 说明：两个 tab 是不同的模型类型（保存载荷 provider 不同），切换视为「重开一份新表单」，
 * 不做跨类型草稿合并，避免把远程 API Key / 本地地址误带到另一类型。
 */
function switchAddModelKind(kind: 'local' | 'remote'): void {
    if (aiBusy.value || !aiAvailable.value || modelForm.value?.mode !== 'add') {
        return
    }
    if (kind === 'remote' && modelForm.value.provider === 'remote') {
        return
    }
    if (kind === 'local' && modelForm.value.provider === 'local') {
        return
    }
    formError.value = ''
    formTestHint.value = ''
    if (kind === 'remote') {
        addRemoteProvider.value = 'openai'
        modelForm.value = createAddApiModelFormDraft('openai')
        return
    }
    modelForm.value = createAddLocalModelFormDraft('ollama')
}

/** 分段 tab 的左右方向键切换（ARIA tabs 键盘交互；仅两个 tab，左右键都切到另一项） */
function handleAddKindTabKey(offset: -1 | 1): void {
    const form = modelForm.value
    if (form?.mode !== 'add' || aiBusy.value || !aiAvailable.value) {
        return
    }
    const kinds: Array<'local' | 'remote'> = ['local', 'remote']
    const currentIndex = kinds.indexOf(form.provider === 'remote' ? 'remote' : 'local')
    const nextIndex = (currentIndex + (offset === 1 ? 1 : -1) + kinds.length) % kinds.length
    switchAddModelKind(kinds[nextIndex])
}

/**
 * 本地提供商切换（Ollama ↔ LM Studio）：仅在名称 / 基础 URL 仍为该提供商的默认值时
 * 同步替换为新提供商默认值，避免覆盖用户已手动填写的自定义值。
 */
function handleLocalProviderChange(event: Event): void {
    const form = modelForm.value
    if (!form || form.mode !== 'add' || form.provider !== 'local' || aiBusy.value) {
        return
    }
    const nextProvider = (event.target as HTMLSelectElement).value
    if (nextProvider !== 'ollama' && nextProvider !== 'lmstudio') {
        return
    }
    const localProvider: AiLocalProviderId = nextProvider
    const previousDefaults = AI_LOCAL_PROVIDER_DEFAULTS[form.localProvider]
    const nextDefaults = AI_LOCAL_PROVIDER_DEFAULTS[localProvider]
    if (form.name.trim().length === 0 || form.name === previousDefaults.name) {
        form.name = nextDefaults.name
    }
    if (form.baseUrl.trim().length === 0 || form.baseUrl === previousDefaults.baseUrl) {
        form.baseUrl = nextDefaults.baseUrl
    }
    form.localProvider = localProvider
}

/**
 * API 提供商切换（OpenAI ↔ 自定义 OpenAI 兼容）：只影响默认名称 / baseUrl 预设；
 * 两者保存载荷都是 provider=remote（契约无远程子类型字段，不扩展 shared/types）。
 */
function handleRemoteProviderChange(event: Event): void {
    const form = modelForm.value
    if (!form || form.mode !== 'add' || form.provider !== 'remote' || aiBusy.value) {
        return
    }
    const nextProvider = (event.target as HTMLSelectElement).value
    if (nextProvider !== 'openai' && nextProvider !== 'custom') {
        return
    }
    const remoteProvider: AiRemoteProviderKind = nextProvider
    const previousDefaults = AI_REMOTE_PROVIDER_DEFAULTS[addRemoteProvider.value]
    const nextDefaults = AI_REMOTE_PROVIDER_DEFAULTS[remoteProvider]
    if (form.name.trim().length === 0 || form.name === previousDefaults.name) {
        form.name = nextDefaults.name
    }
    if (form.baseUrl === previousDefaults.baseUrl) {
        form.baseUrl = nextDefaults.baseUrl
    }
    addRemoteProvider.value = remoteProvider
}

/**
 * 表单内「测试模型」：
 * - 编辑模式：复用列表的「测试连接」链路（按已保存模型 id 调 `AI.CHAT`）；
 * - 添加模式：无「未保存模型」的 IPC 探测通道（`AI.CHAT` 只接受已保存 modelId），
 *   因此给出「请先添加保存后再测试」的可读提示，不做隐式保存。
 */
function handleTestFormModel(): void {
    const form = modelForm.value
    if (!form || aiBusy.value || !aiAvailable.value) {
        return
    }
    if (form.mode === 'add') {
        formTestHint.value = t('dialogRenderer.aiAssistant.testModelNeedsSave')
        return
    }
    const savedModel = aiConfig.value.models.find((model) => model.id === form.id)
    if (!savedModel) {
        formTestHint.value = t('dialogRenderer.aiAssistant.testModelNeedsSave')
        return
    }
    formTestHint.value = ''
    void handleTestModel(savedModel)
}

/** 打开「编辑模型」表单（密钥不回显，只显示已配置标记与清除按钮） */
function openEditModelForm(model: AiModelConfig): void {
    if (aiBusy.value || !aiAvailable.value) {
        return
    }
    formError.value = ''
    formTestHint.value = ''
    aiError.value = ''
    modelForm.value = createEditModelFormDraft(model)
}

/** 关闭表单并清空校验提示 */
function closeModelForm(): void {
    modelForm.value = null
    formError.value = ''
    formTestHint.value = ''
}

/**
 * 提交添加 / 编辑表单：
 * 1. 先做界面校验（名称/模型名必填；远程需基址、首次添加需密钥）；
 * 2. 组装完整模型列表 + 默认模型 id（首个模型自动成为默认）；
 * 3. 远程且输入了新密钥时附带 `modelApiKey`（新增/修改密钥同一字段）；
 * 4. `AI.SAVE_CONFIG` 成功后才关闭表单并提示（失败保留表单，草稿不丢）。
 */
async function handleSubmitModelForm(): Promise<void> {
    const form = modelForm.value
    if (!form || aiBusy.value) {
        return
    }
    formError.value = ''
    const invalidField = validateAiModelForm(form)
    if (invalidField !== null) {
        formError.value = describeFormFieldError(invalidField)
        return
    }
    aiBusy.value = true
    aiError.value = ''
    try {
        const name = form.name.trim()
        const modelName = form.model.trim()
        const baseUrl = form.baseUrl.trim()
        const apiKey = form.apiKey.trim()
        // 运行状态查询命令（可选）：空串 = 未配置（走内置查询），保存时不落空字段
        const statusCommand = form.statusCommand.trim()
        if (form.mode === 'add') {
            const modelId = createAiModelId()
            const nextModels: AiModelConfig[] = [
                ...aiConfig.value.models,
                {
                    id: modelId,
                    name,
                    provider: form.provider,
                    localProvider: form.localProvider,
                    baseUrl,
                    model: modelName,
                    ...(statusCommand.length > 0 ? { statusCommand } : {})
                }
            ]
            const payload: AiSaveConfigRequest = {
                models: toAiModelsPayload(nextModels),
                defaultModelId: aiConfig.value.defaultModelId ?? modelId
            }
            if (form.provider === 'remote' && apiKey.length > 0) {
                payload.modelApiKey = { modelId, apiKey }
            }
            const snapshot = await invokeSaveAiConfig(payload)
            if (snapshot !== null) {
                closeModelForm()
                showAiMessage(t('dialogRenderer.aiAssistant.saved'))
            }
            return
        }
        const nextModels: AiModelConfig[] = aiConfig.value.models.map((model) => {
            if (model.id !== form.id) {
                return model
            }
            const next: AiModelConfig = {
                id: model.id,
                name,
                provider: form.provider,
                localProvider: form.localProvider,
                baseUrl,
                model: modelName
            }
            // 编辑时清空命令框 = 删除旧配置（不写空串，主进程按未配置走内置查询）
            if (statusCommand.length > 0) {
                next.statusCommand = statusCommand
            }
            return next
        })
        const payload: AiSaveConfigRequest = {
            models: toAiModelsPayload(nextModels),
            defaultModelId: aiConfig.value.defaultModelId
        }
        if (form.provider === 'remote' && apiKey.length > 0) {
            payload.modelApiKey = { modelId: form.id, apiKey }
        }
        const snapshot = await invokeSaveAiConfig(payload)
        if (snapshot !== null) {
            closeModelForm()
            showAiMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        aiBusy.value = false
    }
}

/** 设为默认模型（立即保存；默认模型用于 AI 面板缺省选择） */
async function handleSetDefaultModel(model: AiModelConfig): Promise<void> {
    if (aiBusy.value || !aiAvailable.value) {
        return
    }
    aiBusy.value = true
    aiError.value = ''
    try {
        const snapshot = await invokeSaveAiConfig({ defaultModelId: model.id })
        if (snapshot !== null) {
            showAiMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        aiBusy.value = false
    }
}

/** 删除模型（立即保存；若删除的是默认模型，默认值回落到剩余首个模型或 null） */
async function handleDeleteModel(model: AiModelConfig): Promise<void> {
    if (aiBusy.value || !aiAvailable.value) {
        return
    }
    const nextModels = aiConfig.value.models.filter((item) => item.id !== model.id)
    const nextDefaultModelId =
        aiConfig.value.defaultModelId === model.id
            ? (nextModels[0]?.id ?? null)
            : aiConfig.value.defaultModelId
    aiBusy.value = true
    aiError.value = ''
    try {
        const snapshot = await invokeSaveAiConfig({
            models: toAiModelsPayload(nextModels),
            defaultModelId: nextDefaultModelId
        })
        if (snapshot !== null) {
            if (modelForm.value?.id === model.id) {
                closeModelForm()
            }
            showAiMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        aiBusy.value = false
    }
}

/** 清除当前编辑模型已保存的 API Key（立即生效；只清密钥，其余配置不变） */
async function handleClearModelKey(): Promise<void> {
    const form = modelForm.value
    if (!form || form.mode !== 'edit' || aiBusy.value || !aiAvailable.value) {
        return
    }
    aiBusy.value = true
    aiError.value = ''
    try {
        const snapshot = await invokeSaveAiConfig({
            modelApiKey: { modelId: form.id, clearApiKey: true }
        })
        if (snapshot !== null) {
            form.apiKeyConfigured = false
            form.apiKey = ''
            showAiMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        aiBusy.value = false
    }
}

/* ==================== 三、API 页（远程模型管理） ==================== */

/** API 页「去模型页配置」：切换左导航到模型页（不重置模型表单草稿） */
function handleApiGoModels(): void {
    activateNav('models')
}

/** API 页「去模型页添加 API 模型」：切到模型页并直接打开 API 模型 tab 表单 */
function handleApiAddModel(): void {
    if (aiBusy.value || !aiAvailable.value) {
        return
    }
    activateNav('models')
    openAddModelForm('remote')
}

/** API 页「编辑」：切到模型页并打开该模型编辑表单 */
function handleApiEditModel(model: AiModelConfig): void {
    activateNav('models')
    openEditModelForm(model)
}

/**
 * API 页「清除密钥」：复用 `modelApiKey.clearApiKey` 保存链路（与模型编辑表单的清除按钮
 * 同一语义，只清该模型密钥、其余配置不变）；成功后用主进程快照刷新卡片密钥状态。
 */
async function handleApiClearKey(model: AiModelConfig): Promise<void> {
    if (
        aiBusy.value ||
        !aiAvailable.value ||
        model.provider !== 'remote' ||
        !model.apiKeyConfigured
    ) {
        return
    }
    aiBusy.value = true
    aiError.value = ''
    try {
        const snapshot = await invokeSaveAiConfig({
            modelApiKey: { modelId: model.id, clearApiKey: true }
        })
        if (snapshot !== null) {
            showAiMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        aiBusy.value = false
    }
}

/** 测试连接：按模型调 `AI.CHAT`（空 messages = 轻量连通性 + 模型存在性探测），结果内联展示 */
async function handleTestModel(model: AiModelConfig): Promise<void> {
    if (aiBusy.value || !aiAvailable.value || testingModelId.value !== null) {
        return
    }
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        aiAvailable.value = false
        aiError.value = t('dialogRenderer.aiAssistant.unavailable')
        return
    }
    aiError.value = ''
    testingModelId.value = model.id
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.AI.CHAT, {
            messages: [],
            modelId: model.id
        })
        const failure = readStructuredFailure(raw)
        if (failure !== null) {
            testResults.value = {
                ...testResults.value,
                [model.id]: {
                    ok: false,
                    message: t('dialogRenderer.aiAssistant.testFailed', { error: failure })
                }
            }
            return
        }
        const record = raw as { content?: unknown } | null
        // 1.5.7 缺陷修复：成功文案直接采用主进程文本（已明确「服务可达 + 模型是否已校验」），
        // 不在面板二次拼装，避免出现「连接成功：连接成功…」或丢失「未校验模型」等关键信息。
        const detail = typeof record?.content === 'string' ? record.content : t('common.unknown')
        testResults.value = {
            ...testResults.value,
            [model.id]: {
                ok: true,
                message: detail
            }
        }
    } catch (error) {
        logger.error('[Settings] AI 连接测试失败：', error)
        testResults.value = {
            ...testResults.value,
            [model.id]: {
                ok: false,
                message: t('dialogRenderer.aiAssistant.testFailed', {
                    error: describeActionError(error, t('common.unknown'))
                })
            }
        }
    } finally {
        testingModelId.value = null
    }
}

/* ==================== 一（续）、查询运行中模型（1.5.7 新功能） ==================== */

/** 读取主进程查询结果中的模型条目（结构非法条目逐项丢弃；非数组返回 undefined） */
function readRunningModelEntries(raw: unknown): AiRunningModelEntry[] | undefined {
    if (!Array.isArray(raw)) {
        return undefined
    }
    const entries: AiRunningModelEntry[] = []
    for (const item of raw) {
        if (!item || typeof item !== 'object') {
            continue
        }
        const record = item as Record<string, unknown>
        if (typeof record.name !== 'string' || record.name.length === 0) {
            continue
        }
        entries.push({
            name: record.name,
            ...(typeof record.detail === 'string' && record.detail.length > 0
                ? { detail: record.detail }
                : {})
        })
    }
    return entries
}

/**
 * 运行时结构守卫：把 `AI.QUERY_RUNNING_MODELS` 返回值收敛为契约类型。
 *
 * 主进程已保证结构，这里只防御旧 preload/异常返回：`ok` 缺失或成功缺 source → 视为非法
 * （返回 null，界面显示通用失败原因），不渲染脏数据。
 */
function normalizeRunningModelsResult(raw: unknown): AiQueryRunningModelsResult | null {
    if (!raw || typeof raw !== 'object') {
        return null
    }
    const record = raw as Record<string, unknown>
    if (typeof record.ok !== 'boolean') {
        return null
    }
    const source =
        record.source === 'command' || record.source === 'builtin' ? record.source : undefined
    const output = typeof record.output === 'string' ? record.output : ''
    const command = typeof record.command === 'string' ? record.command : undefined
    if (record.ok) {
        if (source === undefined) {
            return null
        }
        const models = readRunningModelEntries(record.models)
        return {
            ok: true,
            source,
            output,
            ...(command !== undefined ? { command } : {}),
            ...(models !== undefined ? { models } : {})
        }
    }
    const error =
        typeof record.error === 'string' && record.error.length > 0
            ? record.error
            : t('common.unknown')
    return {
        ok: false,
        output,
        error,
        ...(source !== undefined ? { source } : {}),
        ...(command !== undefined ? { command } : {}),
        ...(typeof record.code === 'string' ? { code: record.code as AiErrorCode } : {})
    }
}

/** 打开「查询运行中模型」确认框（展示将执行的命令原文 / 内置查询说明 + 风险提示） */
function openQueryConfirm(model: AiModelConfig): void {
    if (aiBusy.value || !aiAvailable.value || !aiConfig.value.enabled) {
        return
    }
    if (queryingModelId.value !== null) {
        return
    }
    aiError.value = ''
    queryConfirm.value = {
        modelId: model.id,
        modelName: model.name,
        command: typeof model.statusCommand === 'string' ? model.statusCommand.trim() : ''
    }
}

/** 取消查询（关闭确认框，不发起任何 IPC 调用） */
function cancelQueryConfirm(): void {
    queryConfirm.value = null
}

/**
 * 确认并执行查询：
 * 1. 关闭确认框（避免重复点击）；
 * 2. 调 `AI.QUERY_RUNNING_MODELS`（`confirmExecution: true` 表示用户已显式确认）；
 * 3. 结果/失败内联展示；同一时刻只允许一个查询（`queryingModelId` 防重）。
 */
async function confirmQueryRunningModels(): Promise<void> {
    const target = queryConfirm.value
    if (!target || queryingModelId.value !== null) {
        return
    }
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        aiAvailable.value = false
        aiError.value = t('dialogRenderer.aiAssistant.unavailable')
        queryConfirm.value = null
        return
    }
    queryConfirm.value = null
    aiError.value = ''
    queryingModelId.value = target.modelId
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.AI.QUERY_RUNNING_MODELS, {
            modelId: target.modelId,
            confirmExecution: true
        })
        const result = normalizeRunningModelsResult(raw)
        runningModelsResult.value = {
            modelId: target.modelId,
            modelName: target.modelName,
            result: result ?? {
                ok: false,
                output: '',
                error: t('common.unknown')
            }
        }
    } catch (error) {
        logger.error('[Settings] 查询运行中模型失败：', error)
        runningModelsResult.value = {
            modelId: target.modelId,
            modelName: target.modelName,
            result: {
                ok: false,
                output: '',
                error: describeActionError(error, t('common.unknown'))
            }
        }
    } finally {
        queryingModelId.value = null
    }
}

/** 复制查询输出到系统剪贴板（失败显示内联提示，提示用户手动选择文本） */
async function copyRunningModelsOutput(): Promise<void> {
    const current = runningModelsResult.value
    if (!current) {
        return
    }
    const text = current.result.ok
        ? runningModelsOutput.value
        : `${t('dialogRenderer.aiAssistant.queryFailed', { error: current.result.error })}\n${current.result.output}`
    try {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
        if (!clipboard || typeof clipboard.writeText !== 'function') {
            throw new Error('clipboard API unavailable')
        }
        await clipboard.writeText(text)
        runningModelsCopied.value = true
        if (runningModelsCopiedTimer !== null) {
            clearTimeout(runningModelsCopiedTimer)
        }
        runningModelsCopiedTimer = setTimeout(() => {
            runningModelsCopied.value = false
            runningModelsCopiedTimer = null
        }, TOKEN_COPIED_RESET_MS)
    } catch (error) {
        logger.error('[Settings] 复制运行中模型查询结果失败：', error)
        aiError.value = t('dialogRenderer.aiAssistant.queryCopyFailed')
    }
}

/** MCP 服务实时状态（null = 尚未加载/读取失败） */
const mcpStatus = ref<McpServerStatus | null>(null)
/** 启停/端口/令牌操作进行中（防重复提交） */
const mcpBusy = ref(false)
/** 受限 ipcRenderer 是否可用 */
const mcpAvailable = ref(true)
/** 操作失败的内联可见提示 */
const mcpError = ref('')
/** 操作成功的瞬时提示 */
const mcpMessage = ref('')
/** 端口自动选择勾选态（true = 自动，false = 固定端口） */
const mcpPortAuto = ref(true)
/** 固定端口输入值（number 输入框经 v-model 可能直接得到数字，统一按字符串解析） */
const mcpPortInput = ref<string | number>('')
/** 令牌「已复制」瞬时反馈 */
const tokenCopied = ref(false)
/** 「MCP 配置已复制」瞬时反馈 */
const mcpConfigCopied = ref(false)
/**
 * 本地代理卡片状态（1.5.7 新功能：初始全部「未检测」，点击「检测本地代理」后回填）。
 * 首次进入 MCP 节点不自动检测——避免页面挂载即启动 8 个命令扫描。
 */
const localAgentStates = ref<McpLocalAgentState[]>(createMcpLocalAgentStates())
/** 本地代理检测进行中（禁用按钮 + 并发防重） */
const localAgentsBusy = ref(false)
/** 检测进度 / 完成汇总 / 失败原因（aria-live 播报，空串 = 不显示） */
const localAgentsFeedback = ref('')
/** 检测失败的内联错误（非空时反馈条切到错误样式，按钮恢复可重试） */
const localAgentsError = ref('')
/** 检测失败的代理明细（status=error 且带可读原因；正常检测完成后为空数组，不渲染错误列表） */
const localAgentErrors = computed(() =>
    localAgentStates.value.filter(
        (agent): agent is McpLocalAgentState & { error: string } =>
            agent.status === 'error' && typeof agent.error === 'string' && agent.error.length > 0
    )
)
/** MCP 成功提示复位定时器 */
let mcpMessageTimer: ReturnType<typeof setTimeout> | null = null
/** 「已复制」复位定时器 */
let tokenCopiedTimer: ReturnType<typeof setTimeout> | null = null

/** 服务是否正在监听（真源为主进程实时状态） */
const mcpRunning = computed(() => mcpStatus.value?.running === true)

/** 服务运行中但状态不含令牌（复制 MCP 配置时需在配置里注明去 MCP 页补令牌） */
const mcpTokenMissing = computed(
    () => mcpRunning.value && (mcpStatus.value?.token ?? '').trim().length === 0
)

/** 运行时结构守卫：主进程返回值收敛为 McpServerStatus（非法返回 null） */
function readMcpStatus(raw: unknown): McpServerStatus | null {
    if (!raw || typeof raw !== 'object') {
        return null
    }
    const record = raw as Record<string, unknown>
    if (typeof record.running !== 'boolean' || typeof record.enabled !== 'boolean') {
        return null
    }
    return {
        enabled: record.enabled,
        running: record.running,
        port: typeof record.port === 'number' ? record.port : 0,
        token: typeof record.token === 'string' ? record.token : '',
        url: typeof record.url === 'string' ? record.url : '',
        toolCount: typeof record.toolCount === 'number' ? record.toolCount : 0,
        // 兼容尚未返回该字段的旧主进程：null = 自动选择
        preferredPort: typeof record.preferredPort === 'number' ? record.preferredPort : null
    }
}

/** 显示一次性 MCP 成功提示（自动清除） */
function showMcpMessage(message: string): void {
    mcpMessage.value = message
    if (mcpMessageTimer !== null) {
        clearTimeout(mcpMessageTimer)
    }
    mcpMessageTimer = setTimeout(() => {
        mcpMessage.value = ''
        mcpMessageTimer = null
    }, STATUS_MESSAGE_TIMEOUT_MS)
}

/** 应用主进程返回的 MCP 状态；syncPort=true 时同步端口配置（加载 / 操作成功后） */
function applyMcpStatus(status: McpServerStatus, syncPort = false): void {
    mcpStatus.value = status
    if (!syncPort) {
        return
    }
    mcpPortAuto.value = status.preferredPort === null
    mcpPortInput.value = status.preferredPort === null ? '' : String(status.preferredPort)
}

/** 解析固定端口输入（1~65535 的整数；非法返回 null） */
function parseMcpPort(value: string | number): number | null {
    const trimmed = String(value ?? '').trim()
    if (!/^\d+$/.test(trimmed)) {
        return null
    }
    const port = Number(trimmed)
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null
}

/** 读取 MCP 服务状态（挂载时调用；失败只显示内联提示） */
async function loadMcpStatus(): Promise<void> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        mcpAvailable.value = false
        mcpError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
        return
    }
    mcpAvailable.value = true
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.MCP.GET_STATUS)
        const status = readMcpStatus(raw)
        if (status === null) {
            mcpError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
            return
        }
        applyMcpStatus(status, true)
    } catch (error) {
        logger.error('[Settings] 读取 MCP 服务状态失败：', error)
        mcpError.value = t('dialogRenderer.aiAssistant.mcpToggleFailed', {
            error: describeActionError(error, t('common.unknown'))
        })
    }
}

/**
 * 调 `MCP.SET_ENABLED`（启停 / 端口 / 重置令牌共用），成功返回最新状态；
 * 失败（ok=false 或异常）写入内联提示并返回 null，不抛异常。
 */
async function invokeMcpSetEnabled(payload: {
    enabled: boolean
    port?: number | null
    regenerateToken?: boolean
}): Promise<McpServerStatus | null> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        mcpAvailable.value = false
        mcpError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
        return null
    }
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.MCP.SET_ENABLED, payload)
        const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
        const status = readMcpStatus(record.status)
        if (status !== null) {
            applyMcpStatus(status, true)
        }
        if (record.ok !== true) {
            const detail =
                typeof record.error === 'string' && record.error.length > 0
                    ? record.error
                    : t('common.unknown')
            mcpError.value = t('dialogRenderer.aiAssistant.mcpToggleFailed', { error: detail })
            return null
        }
        if (status === null) {
            mcpError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
            return null
        }
        return status
    } catch (error) {
        logger.error('[Settings] MCP 服务操作失败：', error)
        mcpError.value = t('dialogRenderer.aiAssistant.mcpToggleFailed', {
            error: describeActionError(error, t('common.unknown'))
        })
        return null
    }
}

/**
 * 启用 / 停用 MCP 服务：启用时携带当前端口配置（自动 = null；固定端口非法时拒绝提交），
 * 失败时复选框回退为服务真实运行态（LOG-08 禁止静默失败）。
 */
async function handleMcpToggle(event: Event): Promise<void> {
    if (mcpBusy.value || !mcpAvailable.value) {
        return
    }
    const input = event.target as HTMLInputElement
    const nextEnabled = input.checked
    mcpBusy.value = true
    mcpError.value = ''
    try {
        let port: number | null = null
        if (nextEnabled && !mcpPortAuto.value) {
            const parsedPort = parseMcpPort(mcpPortInput.value)
            if (parsedPort === null) {
                input.checked = mcpRunning.value
                mcpError.value = t('dialogRenderer.aiAssistant.mcpPortInvalid')
                return
            }
            port = parsedPort
        }
        const payload = nextEnabled ? { enabled: true, port } : { enabled: false }
        const status = await invokeMcpSetEnabled(payload)
        if (status === null) {
            input.checked = mcpRunning.value
        }
    } finally {
        mcpBusy.value = false
    }
}

/**
 * 应用端口配置：自动模式提交 null（主进程优先 3847 自动选择）；固定模式校验 1~65535。
 *
 * 契约说明（主进程 `MCP.SET_ENABLED`）：`port` 仅在 `enabled=true` 时生效并持久化，
 * 因此：
 * - 服务运行中：按新端口重启监听（旧令牌失效），成功后回填主进程返回的首选端口；
 * - 服务已停止：端口偏好先记录在本页表单，下次启用时随 `{ enabled: true, port }` 提交
 *   （此时才由主进程持久化；本页提示「下次启用时生效」）。
 */
async function handleApplyMcpPort(): Promise<void> {
    if (mcpBusy.value || !mcpAvailable.value) {
        return
    }
    let port: number | null = null
    if (!mcpPortAuto.value) {
        const parsedPort = parseMcpPort(mcpPortInput.value)
        if (parsedPort === null) {
            mcpError.value = t('dialogRenderer.aiAssistant.mcpPortInvalid')
            return
        }
        port = parsedPort
    }
    mcpError.value = ''
    // 服务未运行：端口仅记录在表单（契约规定 port 随 enabled=true 提交才生效/持久化）
    if (!mcpRunning.value) {
        showMcpMessage(t('dialogRenderer.aiAssistant.mcpPortPending'))
        return
    }
    mcpBusy.value = true
    try {
        const status = await invokeMcpSetEnabled({ enabled: true, port })
        if (status !== null) {
            showMcpMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        mcpBusy.value = false
    }
}

/** 重置访问令牌（服务需处于运行态；成功后旧令牌立即失效，需同步更新外部 Agent 配置） */
async function handleRegenerateMcpToken(): Promise<void> {
    if (mcpBusy.value || !mcpAvailable.value || !mcpRunning.value) {
        return
    }
    mcpBusy.value = true
    mcpError.value = ''
    try {
        const status = await invokeMcpSetEnabled({ enabled: true, regenerateToken: true })
        if (status !== null) {
            showMcpMessage(t('dialogRenderer.aiAssistant.saved'))
        }
    } finally {
        mcpBusy.value = false
    }
}

/** 复制访问令牌到系统剪贴板（失败显示内联提示，提示用户手动选择复制） */
async function copyMcpToken(): Promise<void> {
    const token = mcpStatus.value?.token ?? ''
    if (token.length === 0) {
        return
    }
    try {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
        if (!clipboard || typeof clipboard.writeText !== 'function') {
            throw new Error('clipboard API unavailable')
        }
        await clipboard.writeText(token)
        tokenCopied.value = true
        if (tokenCopiedTimer !== null) {
            clearTimeout(tokenCopiedTimer)
        }
        tokenCopiedTimer = setTimeout(() => {
            tokenCopied.value = false
            tokenCopiedTimer = null
        }, TOKEN_COPIED_RESET_MS)
    } catch (error) {
        logger.error('[Settings] 复制 MCP 令牌失败：', error)
        mcpError.value = t('dialogRenderer.aiAssistant.mcpCopyFailed')
    }
}

/**
 * 复制 MCP 客户端配置到系统剪贴板（1.5.7 体验调整：MCP 页「本地代理」区）。
 *
 * 配置由现有 `MCP.GET_STATUS` 状态生成（不新增 IPC）：服务运行中才有 URL / 令牌；
 * 状态不含令牌时在 JSON 中写入提示（`_note`），引导用户去 MCP 页复制令牌补 Authorization。
 * 失败给内联提示，不静默失败。
 */
async function copyMcpConfig(): Promise<void> {
    const status = mcpStatus.value
    if (!status || !mcpRunning.value || mcpBusy.value) {
        return
    }
    const configText = serializeMcpClientConfig(
        {
            running: status.running,
            port: status.port,
            url: status.url,
            token: status.token
        },
        t('dialogRenderer.aiAssistant.mcpConfigTokenMissingNote')
    )
    if (configText === null) {
        mcpError.value = t('dialogRenderer.aiAssistant.mcpConfigNeedsRunning')
        return
    }
    try {
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
        if (!clipboard || typeof clipboard.writeText !== 'function') {
            throw new Error('clipboard API unavailable')
        }
        await clipboard.writeText(configText)
        mcpConfigCopied.value = true
        if (mcpConfigCopiedTimer !== null) {
            clearTimeout(mcpConfigCopiedTimer)
        }
        mcpConfigCopiedTimer = setTimeout(() => {
            mcpConfigCopied.value = false
            mcpConfigCopiedTimer = null
        }, TOKEN_COPIED_RESET_MS)
    } catch (error) {
        logger.error('[Settings] 复制 MCP 客户端配置失败：', error)
        mcpError.value = t('dialogRenderer.aiAssistant.mcpConfigCopyFailed')
    }
}

/* ==================== 本地 AI 代理检测（1.5.7 新功能） ==================== */

/**
 * 卡片徽标文案：
 * - installed 且有版本 → 「已安装 · 版本 x.y.z」；
 * - installed 但版本未知（版本命令失败/无输出）→ 「已安装 · 版本未知」；
 * - 其余状态（missing / error / undetected）→ 常量表文案键（t() 在渲染期解析，保持响应式）。
 */
function localAgentStatusText(agent: McpLocalAgentState): string {
    if (agent.status === 'installed') {
        const version = agent.version?.trim() ?? ''
        return version.length > 0
            ? t('dialogRenderer.aiAssistant.mcpLocalAgentStatusInstalledVersion', { version })
            : t('dialogRenderer.aiAssistant.mcpLocalAgentStatusInstalledUnknown')
    }
    return t(MCP_LOCAL_AGENT_STATUS_LABEL_KEYS[agent.status])
}

/**
 * 检测本地代理（点击「检测本地代理」触发，1.5.7 新功能）。
 *
 * - 无参 invoke `AI.DETECT_LOCAL_AGENTS`：命令表只在主进程（渲染层不传任何命令/路径）；
 * - **不做结果缓存**：每次点击都真实重新扫描，安装状态变化可立即反映；
 * - 并发防重：`localAgentsBusy` 期间重复点击直接忽略（按钮同时禁用）；
 * - 失败不静默（LOG-08）：IPC 异常 / 返回结构非法 → `localAgentsError` + aria-live 播报，
 *   卡片保留原状态供用户重试；
 * - 完成后汇总已安装/缺失/失败数量，供用户确认扫描结果。
 */
async function detectLocalAgents(): Promise<void> {
    if (localAgentsBusy.value) {
        return
    }
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        mcpAvailable.value = false
        localAgentsError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
        localAgentsFeedback.value = localAgentsError.value
        return
    }
    localAgentsBusy.value = true
    localAgentsError.value = ''
    localAgentsFeedback.value = t('dialogRenderer.aiAssistant.mcpLocalAgentDetecting')
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.AI.DETECT_LOCAL_AGENTS)
        const detections = normalizeMcpLocalAgentDetections(raw)
        if (detections === null) {
            localAgentsError.value = t('dialogRenderer.aiAssistant.mcpLocalAgentDetectError', {
                error: t('common.unknown')
            })
            localAgentsFeedback.value = localAgentsError.value
            return
        }
        localAgentStates.value = applyMcpLocalAgentDetections(localAgentStates.value, detections)
        const counts = countMcpLocalAgentStatuses(localAgentStates.value)
        localAgentsFeedback.value = t('dialogRenderer.aiAssistant.mcpLocalAgentDetectSummary', {
            installed: counts.installed,
            missing: counts.missing,
            failed: counts.error
        })
    } catch (error) {
        logger.error('[Settings] 检测本地代理失败：', error)
        localAgentsError.value = t('dialogRenderer.aiAssistant.mcpLocalAgentDetectError', {
            error: describeActionError(error, t('common.unknown'))
        })
        localAgentsFeedback.value = localAgentsError.value
    } finally {
        localAgentsBusy.value = false
    }
}

/* ============================================================================
 * 1.5.8 Wave 3：MCP 客户端（外部 MCP 服务器，REQ-AG-05）
 *
 * 数据源：`MCP.CLIENT_LIST`（含实时状态与工具缓存；环境变量值不回传）；
 * 写操作：`MCP.CLIENT_SAVE`（stdio 启用必须经二次确认 → confirmedStdio: true）、
 * `MCP.CLIENT_DELETE`、`MCP.CLIENT_TEST_CONNECT`（stdio spawn 前确认）、
 * `MCP.CLIENT_REFRESH_TOOLS`（连接/刷新启用服务器）。
 * 失败全部结构化展示（不静默）；`mcpClientBusy` 防重复提交。
 * ========================================================================== */

/** MCP 客户端服务器列表（MCP.CLIENT_LIST 归一化结果） */
const mcpClientServers = ref<McpClientServerInfo[]>([])
/** 写操作进行中（保存/删除/测试/刷新；按钮统一禁用） */
const mcpClientBusy = ref(false)
/** 操作失败的内联可见提示（不静默） */
const mcpClientError = ref('')
/** 操作成功的瞬时提示 */
const mcpClientMessage = ref('')
/** 添加/编辑表单草稿（null = 表单关闭） */
const mcpClientForm = ref<McpClientServerDraft | null>(null)
/** 表单校验错误（key 已解析为当前语言文案） */
const mcpClientFormError = ref('')
/** stdio 二次确认动作（保存启用 / 测试连接） */
type McpStdioConfirmAction =
    | { kind: 'save'; draft: McpClientServerDraft }
    | { kind: 'test'; serverId: string; serverName: string }
/** 待确认的 stdio 动作（null = 无待确认） */
const mcpStdioConfirm = ref<(McpStdioConfirmAction & { preview: McpStdioConfirmPreview }) | null>(
    null
)
/** MCP 客户端成功提示复位定时器 */
let mcpClientMessageTimer: ReturnType<typeof setTimeout> | null = null

/** 显示一次性 MCP 客户端成功提示（自动清除） */
function showMcpClientMessage(message: string): void {
    mcpClientMessage.value = message
    if (mcpClientMessageTimer !== null) {
        clearTimeout(mcpClientMessageTimer)
    }
    mcpClientMessageTimer = setTimeout(() => {
        mcpClientMessage.value = ''
        mcpClientMessageTimer = null
    }, STATUS_MESSAGE_TIMEOUT_MS)
}

/** 解析 MCP.CLIENT_LIST 返回值（非法结构返回 null） */
function readMcpClientListResult(raw: unknown): McpClientListResult | null {
    if (raw === null || typeof raw !== 'object') {
        return null
    }
    const record = raw as Record<string, unknown>
    if (typeof record.ok !== 'boolean' || !Array.isArray(record.servers)) {
        return null
    }
    return raw as McpClientListResult
}

/** 应用服务器列表 + 可选成功提示 */
function applyMcpClientServers(servers: McpClientServerInfo[] | undefined): void {
    mcpClientServers.value = servers ?? []
}

/**
 * 读取 MCP 客户端服务器列表。
 *
 * @param autoRefresh true = 读取后自动刷新启用服务器（打开 MCP 页时连接 HTTP 服务器）
 */
async function loadMcpClientServers(autoRefresh = false): Promise<void> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        return
    }
    try {
        if (autoRefresh) {
            await refreshMcpClients(false, false)
            return
        }
        const raw: unknown = await ipcRenderer.invoke(IPC.MCP.CLIENT_LIST)
        const result = readMcpClientListResult(raw)
        const servers = normalizeMcpClientServers(raw)
        if (result === null) {
            mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientLoadFailed')
            return
        }
        if (result.ok !== true) {
            mcpClientError.value =
                typeof result.error === 'string' && result.error.length > 0
                    ? result.error
                    : t('dialogRenderer.aiAssistant.mcpClientLoadFailed')
            return
        }
        if (servers === null) {
            mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientLoadFailed')
            return
        }
        mcpClientError.value = ''
        applyMcpClientServers(servers)
    } catch (error) {
        logger.error('[Settings] 读取 MCP 客户端列表失败：', error)
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientLoadFailed')
    }
}

/**
 * 刷新 MCP 工具列表（连接启用服务器）。
 *
 * @param confirmedStdio 用户已确认 stdio 命令（允许 spawn）
 * @param showMessage 是否显示成功提示（自动刷新时不提示）
 */
async function refreshMcpClients(confirmedStdio: boolean, showMessage = true): Promise<void> {
    if (mcpClientBusy.value) {
        return
    }
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        return
    }
    mcpClientBusy.value = true
    mcpClientError.value = ''
    try {
        const raw: unknown = await ipcRenderer.invoke(
            IPC.MCP.CLIENT_REFRESH_TOOLS,
            confirmedStdio ? { confirmedStdio: true } : {}
        )
        const result = raw as McpClientRefreshToolsResult | null
        if (result === null || typeof result !== 'object' || result.ok !== true) {
            // 部分服务器失败但列表可用：仍刷新列表并展示失败原因
            if (result !== null && typeof result === 'object' && Array.isArray(result.servers)) {
                applyMcpClientServers(normalizeMcpClientServers(result) ?? [])
            }
            mcpClientError.value =
                result !== null &&
                typeof result === 'object' &&
                typeof result.error === 'string' &&
                result.error.length > 0
                    ? result.error
                    : t('dialogRenderer.aiAssistant.mcpClientRefreshFailed')
            return
        }
        applyMcpClientServers(normalizeMcpClientServers(result) ?? [])
        mcpClientError.value = ''
        const connectedCount = (normalizeMcpClientServers(result) ?? []).filter(
            (server) => server.status === 'connected'
        ).length
        if (showMessage) {
            showMcpClientMessage(
                t('dialogRenderer.aiAssistant.mcpClientRefreshSuccess', {
                    count: connectedCount
                })
            )
        }
    } catch (error) {
        logger.error('[Settings] 刷新 MCP 客户端工具失败：', error)
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientRefreshFailed')
    } finally {
        mcpClientBusy.value = false
    }
}

/** 打开新增表单（server 缺省 = 新增） */
function openMcpClientForm(server?: McpClientServerInfo): void {
    if (mcpClientServers.value.length >= MCP_CLIENT_MAX_SERVERS && server === undefined) {
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientLimitReached', {
            max: MCP_CLIENT_MAX_SERVERS
        })
        return
    }
    mcpClientError.value = ''
    mcpClientFormError.value = ''
    mcpClientForm.value =
        server === undefined ? createMcpClientServerDraft() : draftFromMcpClientServer(server)
}

/** 关闭表单（清空草稿与校验错误） */
function closeMcpClientForm(): void {
    mcpClientForm.value = null
    mcpClientFormError.value = ''
}

/** 切换传输方式（同时更新名称缺省值，避免 HTTP/stdio 混淆） */
function switchMcpClientTransport(transport: 'http' | 'stdio'): void {
    const form = mcpClientForm.value
    if (form === null || form.transport === transport) {
        return
    }
    const defaultNames = ['MCP HTTP Server', 'MCP stdio Server']
    form.transport = transport
    if (defaultNames.includes(form.name.trim())) {
        form.name = transport === 'http' ? 'MCP HTTP Server' : 'MCP stdio Server'
    }
}

/** 校验失败 → 展示可读文案（i18n key + 参数） */
function applyMcpClientValidationError(validation: {
    errorKey: string
    errorParams?: Record<string, string | number>
}): void {
    mcpClientFormError.value = t(validation.errorKey, validation.errorParams ?? {})
    mcpClientError.value = mcpClientFormError.value
}

/**
 * 提交保存（内部）：调用 `MCP.CLIENT_SAVE`，成功后关闭表单并刷新列表。
 *
 * @param draft 表单草稿
 * @param confirmedStdio 用户已确认 stdio 命令/参数/环境变量键名
 */
async function submitMcpClientSave(
    draft: McpClientServerDraft,
    confirmedStdio: boolean
): Promise<void> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
        return
    }
    const validation = validateMcpClientServerDraft(draft)
    if (!validation.ok) {
        applyMcpClientValidationError(validation)
        return
    }
    mcpClientBusy.value = true
    mcpClientError.value = ''
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.MCP.CLIENT_SAVE, {
            server: validation.request,
            ...(confirmedStdio ? { confirmedStdio: true } : {})
        })
        const result = raw as McpClientSaveResult | null
        if (result === null || typeof result !== 'object' || result.ok !== true) {
            const message =
                result !== null &&
                typeof result === 'object' &&
                typeof result.error === 'string' &&
                result.error.length > 0
                    ? result.error
                    : t('dialogRenderer.aiAssistant.mcpClientSaveFailed')
            mcpClientError.value = message
            mcpClientFormError.value = message
            return
        }
        applyMcpClientServers(result.servers)
        closeMcpClientForm()
        showMcpClientMessage(t('dialogRenderer.aiAssistant.mcpClientSaved'))
    } catch (error) {
        logger.error('[Settings] 保存 MCP 客户端服务器失败：', error)
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientSaveFailed')
        mcpClientFormError.value = mcpClientError.value
    } finally {
        mcpClientBusy.value = false
    }
}

/** 表单「保存」：stdio 且启用时先弹二次确认，其余直接提交 */
async function saveMcpClientForm(): Promise<void> {
    const draft = mcpClientForm.value
    if (draft === null || mcpClientBusy.value) {
        return
    }
    const validation = validateMcpClientServerDraft(draft)
    if (!validation.ok) {
        applyMcpClientValidationError(validation)
        return
    }
    mcpClientFormError.value = ''
    if (draft.transport === 'stdio' && draft.enabled) {
        mcpStdioConfirm.value = {
            kind: 'save',
            draft: { ...draft },
            preview: buildMcpStdioConfirmPreview({
                command: validation.request.command ?? '',
                args: validation.request.args ?? [],
                env: validation.request.env
            })
        }
        return
    }
    await submitMcpClientSave(draft, false)
}

/** 取消 stdio 二次确认（不落盘、不 spawn） */
function cancelMcpStdioConfirm(): void {
    mcpStdioConfirm.value = null
}

/** 确认 stdio 二次确认：按动作类型（保存 / 测试连接）继续执行 */
async function confirmMcpStdio(): Promise<void> {
    const pending = mcpStdioConfirm.value
    if (pending === null) {
        return
    }
    mcpStdioConfirm.value = null
    if (pending.kind === 'save') {
        await submitMcpClientSave(pending.draft, true)
        return
    }
    await submitMcpClientTestConnect(pending.serverId, true)
}

/** 切换启用开关（stdio 启用前必须二次确认） */
async function handleMcpClientToggle(server: McpClientServerInfo, event: Event): Promise<void> {
    const target = event.target as HTMLInputElement | null
    const enabled = target?.checked === true
    const draft = draftFromMcpClientServer(server)
    draft.enabled = enabled
    if (server.transport === 'stdio' && enabled) {
        mcpStdioConfirm.value = {
            kind: 'save',
            draft,
            preview: buildMcpStdioConfirmPreview({
                command: server.command,
                args: server.args,
                envKeys: server.envKeys
            })
        }
        return
    }
    await submitMcpClientSave(draft, false)
}

/** 切换「信任只读」开关（stdio 服务器仍需二次确认 command 未变但风险口径一致） */
async function handleMcpClientTrustToggle(
    server: McpClientServerInfo,
    event: Event
): Promise<void> {
    const target = event.target as HTMLInputElement | null
    const draft = draftFromMcpClientServer(server)
    draft.trustReadonly = target?.checked === true
    if (server.transport === 'stdio' && server.enabled) {
        mcpStdioConfirm.value = {
            kind: 'save',
            draft,
            preview: buildMcpStdioConfirmPreview({
                command: server.command,
                args: server.args,
                envKeys: server.envKeys
            })
        }
        return
    }
    await submitMcpClientSave(draft, false)
}

/** 测试连接（stdio 每次真实 spawn，必须先经二次确认） */
async function testMcpClientServer(server: McpClientServerInfo): Promise<void> {
    if (mcpClientBusy.value) {
        return
    }
    if (server.transport === 'stdio') {
        mcpStdioConfirm.value = {
            kind: 'test',
            serverId: server.id,
            serverName: server.name,
            preview: buildMcpStdioConfirmPreview({
                command: server.command,
                args: server.args,
                envKeys: server.envKeys
            })
        }
        return
    }
    await submitMcpClientTestConnect(server.id, false)
}

/** 提交测试连接（内部） */
async function submitMcpClientTestConnect(
    serverId: string,
    confirmedStdio: boolean
): Promise<void> {
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
        return
    }
    mcpClientBusy.value = true
    mcpClientError.value = ''
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.MCP.CLIENT_TEST_CONNECT, {
            serverId,
            ...(confirmedStdio ? { confirmedStdio: true } : {})
        })
        const result = raw as McpClientTestConnectResult | null
        if (result === null || typeof result !== 'object' || result.ok !== true) {
            mcpClientError.value =
                result !== null &&
                typeof result === 'object' &&
                typeof result.error === 'string' &&
                result.error.length > 0
                    ? result.error
                    : t('dialogRenderer.aiAssistant.mcpClientTestFailed')
            return
        }
        showMcpClientMessage(
            t('dialogRenderer.aiAssistant.mcpClientTestSuccess', {
                count: typeof result.toolCount === 'number' ? result.toolCount : 0,
                latency: typeof result.latencyMs === 'number' ? result.latencyMs : 0
            })
        )
        await loadMcpClientServers()
    } catch (error) {
        logger.error('[Settings] 测试 MCP 客户端连接失败：', error)
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientTestFailed')
    } finally {
        mcpClientBusy.value = false
    }
}

/** 删除服务器（断开连接 + 删除配置项） */
async function deleteMcpClientServer(server: McpClientServerInfo): Promise<void> {
    if (mcpClientBusy.value) {
        return
    }
    const ipcRenderer = getRestrictedIpcRenderer()
    if (!ipcRenderer) {
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpUnavailable')
        return
    }
    mcpClientBusy.value = true
    mcpClientError.value = ''
    try {
        const raw: unknown = await ipcRenderer.invoke(IPC.MCP.CLIENT_DELETE, {
            serverId: server.id
        })
        const result = raw as McpClientDeleteResult | null
        if (result === null || typeof result !== 'object' || result.ok !== true) {
            mcpClientError.value =
                result !== null &&
                typeof result === 'object' &&
                typeof result.error === 'string' &&
                result.error.length > 0
                    ? result.error
                    : t('dialogRenderer.aiAssistant.mcpClientDeleteFailed')
            return
        }
        applyMcpClientServers(result.servers)
        if (mcpClientForm.value?.id === server.id) {
            closeMcpClientForm()
        }
        showMcpClientMessage(t('dialogRenderer.aiAssistant.mcpClientDeleted'))
    } catch (error) {
        logger.error('[Settings] 删除 MCP 客户端服务器失败：', error)
        mcpClientError.value = t('dialogRenderer.aiAssistant.mcpClientDeleteFailed')
    } finally {
        mcpClientBusy.value = false
    }
}

onMounted(() => {
    void loadAiConfig()
    void loadMcpStatus()
    // 1.5.8 Wave 3：切到 MCP 节点时加载外部 MCP 服务器列表（不主动连接；刷新/测试按钮触发连接，
    // 避免打开设置页即 spawn stdio 子进程）
    watch(activeNav, (nav) => {
        if (nav === 'mcp') {
            void loadMcpClientServers()
        }
    })
})

onBeforeUnmount(() => {
    if (aiMessageTimer !== null) {
        clearTimeout(aiMessageTimer)
        aiMessageTimer = null
    }
    if (mcpMessageTimer !== null) {
        clearTimeout(mcpMessageTimer)
        mcpMessageTimer = null
    }
    if (tokenCopiedTimer !== null) {
        clearTimeout(tokenCopiedTimer)
        tokenCopiedTimer = null
    }
    if (runningModelsCopiedTimer !== null) {
        clearTimeout(runningModelsCopiedTimer)
        runningModelsCopiedTimer = null
    }
    if (mcpConfigCopiedTimer !== null) {
        clearTimeout(mcpConfigCopiedTimer)
        mcpConfigCopiedTimer = null
    }
    // 1.5.8 Wave 3：MCP 客户端提示复位定时器
    if (mcpClientMessageTimer !== null) {
        clearTimeout(mcpClientMessageTimer)
        mcpClientMessageTimer = null
    }
})
</script>

<style scoped>
/* 公共样式（面板标题/分组/行/输入控件）见 settings-panel.css；
   AI 助手跨组件公共视觉（徽标 / 提示 / 操作组）见 ai-assistant-shared.css；
   本页新增样式全部消费 --ui-* / 主题令牌，四风格 × 三密度由令牌驱动。 */
@import './settings-panel.css';
@import './ai-assistant-shared.css';

/* ============================================================================
 * 左右分栏骨架（1.5.7 体验调整）
 * 左：导航树（固定 200px，独立纵向滚动）；右：内容区（自适应，独立纵向滚动）。
 * 面板根节点占满对话框正文高度（BaseDialog 正文容器已改为 flex 且无内边距）。
 * ========================================================================== */
.ai-assistant-panel {
    display: flex;
    height: 100%;
    min-height: 0;
    overflow: hidden;
}

/* 左侧导航树 */
.ai-assistant-nav {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 0 0 200px;
    width: 200px;
    min-height: 0;
    padding: 12px 8px;
    box-sizing: border-box;
    overflow-y: auto;
    border-right: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    background: var(--ui-surface, var(--card-bg));
}

.ai-assistant-nav-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: var(--ui-radius-sm, 4px);
    color: var(--ui-text, var(--text-color));
    font-size: var(--ui-font-size, 13px);
    line-height: 1.5;
    cursor: pointer;
    user-select: none;
    transition:
        background var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

.ai-assistant-nav-item:hover {
    background: var(--ui-accent-soft, var(--hover-bg));
}

/* 选中态：左侧 3px 强调条 + 强调色文字（与系统设置侧边栏同一视觉口径） */
.ai-assistant-nav-item.is-active {
    background: var(--ui-accent-soft, var(--hover-bg));
    color: var(--ui-accent, var(--accent-color));
    font-weight: 600;
    box-shadow: inset 3px 0 0 var(--ui-accent, var(--accent-color));
}

/* 键盘焦点环（键盘操作可见；鼠标点击不显示，:focus-visible 语义） */
.ai-assistant-nav-item:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.ai-assistant-nav-icon {
    flex: 0 0 auto;
    font-size: 15px;
    line-height: 1;
}

.ai-assistant-nav-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 导航徽标：模型数量 / MCP 运行态 */
.ai-assistant-nav-badge {
    flex: 0 0 auto;
    padding: 0 6px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    color: var(--ui-text-secondary, var(--secondary-text-color));
    font-size: 11px;
    font-weight: 400;
    line-height: 18px;
    white-space: nowrap;
}

.ai-assistant-nav-badge.is-running {
    color: var(--ui-accent, var(--accent-color));
    border-color: var(--ui-accent, var(--accent-color));
}

/* 右侧内容区：独立滚动；内容页为纵向 flex 列表 */
.ai-assistant-content {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    padding: 16px 20px 24px;
    box-sizing: border-box;
    overflow-y: auto;
    color: var(--ui-text, var(--text-color));
}

.ai-assistant-page {
    display: flex;
    flex-direction: column;
}

/* 跨节点共享反馈条（AI 配置保存 / 加载 / 清除密钥） */
.ai-assistant-banner {
    margin: 0 0 12px;
}

.ai-enabled-checkbox {
    flex: 0 0 auto;
}

/* ============================================================================
 * 模型页：添加表单的「本地模型 / API 模型」分段 tab
 * ========================================================================== */
.ai-model-kind-tabs {
    display: inline-flex;
    align-self: flex-start;
    gap: 4px;
    padding: 2px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 6px);
    background: var(--ui-bg-sunken, var(--bg-color));
}

.ai-model-kind-tab {
    padding: 6px 16px;
    border: none;
    border-radius: var(--ui-radius-sm, 4px);
    background: transparent;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    font-size: 13px;
    cursor: pointer;
    transition:
        background var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease),
        color var(--ui-duration-fast, 120ms) var(--ui-ease-standard, ease);
}

.ai-model-kind-tab:hover {
    color: var(--ui-text, var(--text-color));
}

/* 选中态：胶囊底色 + 强调色文字 */
.ai-model-kind-tab.is-active {
    background: var(--ui-surface, var(--card-bg));
    color: var(--ui-accent, var(--accent-color));
    font-weight: 600;
    box-shadow: var(--ui-shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.08));
}

.ai-model-kind-tab:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.ai-model-kind-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 4px;
}

/* 只读信息行（如「API 密钥存储：无密钥 / 本地保存」） */
.ai-form-static-value {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    overflow-wrap: anywhere;
}

/* 表单说明文案（本地模型 / API 模型参考图口径） */
.ai-form-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 表单内「测试模型」提示 */
.ai-form-test-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-warning, var(--warning-color, var(--accent-color)));
}

/* 模型列表类型徽标（本地 / API） */
.ai-model-type-badge.is-local {
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.ai-model-type-badge.is-remote {
    color: var(--ui-accent, var(--accent-color));
    border-color: var(--ui-accent, var(--accent-color));
}

/* ============================================================================
 * MCP 页：本地代理（1.5.7 新功能：真实检测结果色）
 * 两列网格（auto-fill 自适应，窄窗口自动回落单列）；状态徽标语义色：
 * installed=成功绿 / missing=中性灰 / error=危险红 / undetected=中性灰。
 * ========================================================================== */
.mcp-local-agents-desc {
    margin: 0 0 12px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mcp-local-agent-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.mcp-local-agent-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.mcp-local-agent-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
}

.mcp-local-agent-status {
    flex: 0 0 auto;
    padding: 0 6px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    font-size: 11px;
    line-height: 18px;
    white-space: nowrap;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 已安装：成功语义色（绿色徽标；有版本时文案为「已安装 · 版本 x.y.z」） */
.mcp-local-agent-status.is-installed {
    color: var(--ui-success, var(--accent-color));
    border-color: var(--ui-success, var(--accent-color));
}

/* 缺失 / 未检测：中性灰（不误导为错误） */
.mcp-local-agent-status.is-missing,
.mcp-local-agent-status.is-undetected {
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 检测失败：危险语义色（可重试，错误原因在 title / 反馈条） */
.mcp-local-agent-status.is-error {
    color: var(--ui-danger, var(--danger-color));
    border-color: var(--ui-danger, var(--danger-color));
}

.mcp-local-agents-detect-hint,
.mcp-config-hint {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 检测失败明细（仅失败时渲染；危险语义色 + 一行一个可读原因） */
.mcp-local-agents-error-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-danger, var(--danger-color));
}

/* 检测进度 / 完成汇总 / 失败原因（aria-live 区域；默认中性、失败切危险色） */
.mcp-local-agents-feedback {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mcp-local-agents-feedback.is-error {
    color: var(--ui-danger, var(--danger-color));
}

.mcp-config-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
}

/* ============================================================================
 * 以下为改造前面板既有样式（保留，模型列表 / 表单 / 查询结果 / MCP 服务）
 * ========================================================================== */

/* 空态引导 */
.ai-models-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 16px;
    border: 1px dashed var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.ai-models-empty-title {
    margin: 0;
    font-size: 13px;
    color: var(--ui-text, var(--text-color));
}

/* 模型列表 */
.ai-model-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.ai-model-item {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.ai-model-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.ai-model-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
}

.ai-model-type {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.ai-model-id {
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    word-break: break-all;
}

.ai-model-add-row {
    display: flex;
}

/* 添加 / 编辑表单 */
.ai-model-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 16px;
    padding: 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.ai-form-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
    padding-bottom: 8px;
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
}

.ai-api-key-input {
    min-width: 240px;
}

/* 已保存密钥：掩码 + 清除按钮 */
.ai-key-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
}

.ai-key-mask {
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 「测试连接」说明（1.5.7 缺陷修复：小字提示测试范围 = 连通性 + 模型存在性，不做推理） */
.ai-test-hint {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mcp-security-note,
.mcp-restart-hint {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mcp-success {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-success, var(--accent-color));
}

.mcp-error {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-danger, var(--danger-color));
}

/* ==================== MCP 服务 ==================== */
.mcp-server-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-bottom: 8px;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
}

.mcp-server-status-badge {
    padding: 0 8px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg, var(--bg-color));
    font-weight: 600;
}

.mcp-server-status-badge.is-running {
    color: var(--ui-accent, var(--accent-color));
    border-color: var(--ui-accent, var(--accent-color));
}

.mcp-server-status-badge.is-stopped {
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mcp-server-meta {
    color: var(--ui-text, var(--text-color));
}

.mcp-server-url {
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    color: var(--ui-accent, var(--accent-color));
    word-break: break-all;
}

/* 端口配置行 */
.mcp-port-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.mcp-port-auto-label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
}

.mcp-port-input {
    width: 120px;
}

/* 7 个只读工具清单 */
.mcp-tools-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
}

.mcp-tool-name {
    display: inline-block;
    padding: 0 8px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg, var(--bg-color));
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    line-height: 20px;
    color: var(--ui-text, var(--text-color));
}

/* 令牌行 */
.mcp-token-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 12px 0 0;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
}

.mcp-token-value {
    flex: 0 1 auto;
    max-width: 100%;
    padding: 4px 8px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg, var(--bg-color));
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    color: var(--ui-text, var(--text-color));
    word-break: break-all;
}

/* ==================== 查询运行中模型（1.5.7 新功能） ==================== */

/* 查询方式说明（与「测试连接」说明同款小字） */
.ai-query-hint {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 运行状态查询命令输入框（命令可较长，保底宽度） */
.ai-status-command-input {
    min-width: 240px;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
}

/* 命令说明小字（示例 + 内置查询兜底口径 + 每次执行前确认） */
.ai-status-command-hint {
    margin: 4px 0 8px;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 查询结果卡片：来源标签 + 模型名 + 复制按钮 + 输出 + 模型 chips */
.ai-running-models-result {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
    padding: 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg, var(--bg-color));
}

.ai-running-models-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.ai-running-models-source {
    color: var(--ui-accent, var(--accent-color));
    border-color: var(--ui-accent, var(--accent-color));
}

.ai-running-models-model-name {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
    word-break: break-all;
}

/* 输出保留原始换行（等宽、可滚动、最大高度） */
.ai-running-models-output {
    max-height: 260px;
    margin: 0;
    padding: 8px;
    overflow: auto;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg-sunken, var(--bg-color));
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-text, var(--text-color));
    white-space: pre-wrap;
    word-break: break-word;
}

.ai-running-models-command {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.ai-running-models-command code {
    word-break: break-all;
    color: var(--ui-text, var(--text-color));
}

/* 模型 chips：等宽名称 + 可选补充信息 */
.ai-running-models-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.ai-running-models-chip {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg, var(--bg-color));
    font-size: 12px;
    line-height: 20px;
}

.ai-running-models-chip-name {
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    color: var(--ui-text, var(--text-color));
}

.ai-running-models-chip-detail {
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* ==================== 查询确认对话框（BaseDialog 内容） ==================== */
.ai-query-confirm-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px 20px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ui-text, var(--text-color));
}

.ai-query-confirm-model {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
}

.ai-query-confirm-label,
.ai-query-confirm-detail {
    margin: 0;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* 命令原文：等宽、可换行、限高滚动（防止超长命令撑破对话框） */
.ai-query-confirm-command {
    display: block;
    max-height: 120px;
    padding: 8px;
    overflow: auto;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg-sunken, var(--bg-color));
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    white-space: pre-wrap;
    word-break: break-all;
}

.ai-query-confirm-warning {
    margin: 0;
    padding: 8px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-danger, var(--danger-color));
    border-radius: var(--ui-radius-sm, 2px);
    color: var(--ui-danger, var(--danger-color));
    font-size: 12px;
}

/* ============================================================================
 * 1.5.8 Wave 3：MCP 客户端（外部 MCP 服务器）区
 * ========================================================================== */
.mcp-client-desc {
    margin: 0 0 8px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.mcp-client-toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;
}

.mcp-client-empty {
    margin: 0;
    padding: 10px 8px;
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) dashed var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.mcp-client-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.mcp-client-item {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-surface, var(--card-bg));
}

.mcp-client-item-head {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}

.mcp-client-name {
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--theme-text-color));
}

.mcp-client-badge {
    padding: 0 6px;
    font-size: 11px;
    line-height: 1.6;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.mcp-client-badge.is-connected {
    color: var(--ui-success, var(--success-color));
    border-color: var(--ui-success, var(--success-color));
}

.mcp-client-badge.is-error {
    color: var(--ui-danger, var(--danger-color));
    border-color: var(--ui-danger, var(--danger-color));
}

.mcp-client-tool-count {
    font-size: 12px;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.mcp-client-endpoint code {
    display: inline-block;
    max-width: 100%;
    padding: 2px 6px;
    overflow-wrap: anywhere;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 11px;
    color: var(--ui-text, var(--theme-text-color));
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.mcp-client-env-keys,
.mcp-client-env-hint,
.mcp-client-last-error {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    overflow-wrap: anywhere;
}

.mcp-client-last-error {
    color: var(--ui-danger, var(--danger-color));
}

.mcp-client-toggles {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}

.mcp-client-toggle {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    color: var(--ui-text, var(--theme-text-color));
    cursor: pointer;
}

.mcp-client-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
}

.mcp-client-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 12px;
    padding: 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
    background: var(--ui-bg-sunken, var(--theme-background-color));
}

.mcp-client-form-title {
    margin: 0 0 4px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ui-text, var(--theme-text-color));
}

.mcp-client-transport-options {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}

.mcp-client-transport-option {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    font-size: 12px;
    color: var(--ui-text, var(--theme-text-color));
    cursor: pointer;
}

.mcp-client-textarea {
    width: 100%;
    min-height: 64px;
    padding: 6px 8px;
    box-sizing: border-box;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 12px;
    color: var(--ui-text, var(--theme-text-color));
    background: var(--ui-surface, var(--card-bg));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
    resize: vertical;
}

.mcp-client-error,
.mcp-client-success {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.mcp-client-error {
    color: var(--ui-danger, var(--danger-color));
}

.mcp-client-success {
    color: var(--ui-success, var(--success-color));
}

.mcp-stdio-confirm {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--ui-pad, 12px);
}

.mcp-stdio-confirm-label {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
}

.mcp-stdio-confirm-command {
    display: block;
    padding: 8px;
    overflow-wrap: anywhere;
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 11px;
    line-height: 1.5;
    color: var(--ui-text, var(--theme-text-color));
    white-space: pre-wrap;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.mcp-stdio-confirm-args {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 8px 8px 8px 24px;
    font-size: 11px;
    background: var(--ui-bg-sunken, var(--theme-background-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--theme-border-color));
    border-radius: var(--ui-radius-sm, 2px);
}

.mcp-stdio-confirm-env {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-text-secondary, var(--theme-secondary-text-color));
    overflow-wrap: anywhere;
}

.mcp-stdio-confirm-warning {
    margin: 0;
    padding: 8px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-danger, var(--danger-color));
    border: var(--ui-hairline-width, 1px) solid var(--ui-danger, var(--danger-color));
    border-radius: var(--ui-radius-sm, 2px);
}
</style>

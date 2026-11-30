/**
 * 1.5.7 LLM Wiki L3：AI Provider / AI ingest / diff 审批契约（跨进程唯一类型真源）
 *
 * 本文件只放「主进程 ↔ 渲染层」共用的纯类型（ARCH-12），不依赖任何进程层实现：
 * - 配置结构：`AiStoredConfig` / `AiConfigSnapshot` / `AiSaveConfigRequest`；
 * - 对话契约：`AiChatRequest` / `AiChatResult`（供 L5 AI 面板联调，**契约保持稳定**）；
 * - ingest 契约：`AiIngestRequest` / `AiIngestResult` / `AiDiffLine`（草案 + 行级 diff）；
 * - 审批写盘契约：`AiApplyIngestRequest` / `AiApplyIngestResult`；
 * - 运行状态查询契约：`AiQueryRunningModelsRequest` / `AiQueryRunningModelsResult`
 *   （1.5.7「查询当前运行的模型」；用户可配置 `statusCommand`，每次执行前渲染层确认）；
 * - 本地代理检测契约：`LocalAgentId` / `LocalAgentDetection`
 *   （1.5.7 新功能：MCP 页「本地代理」区 `AI.DETECT_LOCAL_AGENTS` 返回项；
 *   渲染层卡片与主进程检测表共用同一稳定 id 集合）；
 * - 错误码：`AiErrorCode`（主进程结构化失败，永不向渲染层抛堆栈）。
 * - Agent 工具调用（1.5.8 Wave 1）：`AiToolDefinitionLite` / `AiAgentContext` /
 *   `AiChatWithToolsRequest|Result` / `AiExecuteToolRequest|Result` / `AiToolErrorCode`
 *   （只读工具执行结果一律截断 8 KiB，工具结果视为不可信数据）。
 * - Agent 写工具与执行类工具（1.5.8 Wave 2）：`AiExecuteToolRequest.approved`（写操作必须
 *   显式审批）、`AiExecuteToolMeta`（写操作审计元信息：actionId/target/snapshotPath/bytes，
 *   不进入工具结果文本，避免向模型泄漏用户主目录绝对路径）、`AiToolErrorCode` 新增
 *   APPROVAL_REQUIRED / EXEC_UNSUPPORTED_BY_MAIN / WRITE_FAILED / SNAPSHOT_FAILED。
 * - AI 操作历史与回滚（1.5.8 Wave 2，D1 差异化）：`AiAgentHistoryAction` /
 *   `AiQueryAgentHistoryRequest|Result` / `AiRollbackAgentActionRequest|Result` /
 *   `AiAgentRollbackErrorCode`。
 * - 工具元数据唯一真源：`src/shared/constants/ai/ai-tools.ts`（本文件只引用其 id 联合类型）。
 *
 * 取值白名单/默认值/限额的运行时真源见 `src/shared/constants/ai/ai.ts` 与
 * `src/shared/constants/ai/ai-tools.ts`；本文件不引用它们的运行期实现（仅 `import type`），
 * 避免「类型 ↔ 常量」运行期环依赖。
 */

/* ============================================================================
 * 一、配置（AI 开关 / Provider / 模型 / 密钥状态）
 * ========================================================================== */

/** Provider 形态：本地模型（隐私友好、离线）或远程 BYOK（OpenAI 兼容接口） */
export type AiProviderKind = 'local' | 'remote'

/** 本地 Provider 标识：Ollama（原生 /api/chat）或 LM Studio（OpenAI 兼容 /v1） */
export type AiLocalProviderId = 'ollama' | 'lmstudio'

/**
 * API Key 存储形态（主进程 safeStorage 探测结果）：
 * - `safe`：safeStorage 可用，密钥经系统级加密后写入独立配置文件（可跨重启）；
 * - `memory`：safeStorage 不可用，密钥**仅保存在本次会话内存**（不落盘），重启后需重新输入。
 */
export type AiKeyStorage = 'safe' | 'memory'
/**
 * 单个模型配置（多模型列表项，1.5.7 体验升级）。
 *
 * 用户可添加多个模型（本地 Ollama/LM Studio 或远程 OpenAI 兼容），在 AI 面板/设置页切换。
 * id 由渲染层生成并保持稳定；密钥不在此结构中（由主进程按模型 id 单独加密存储，
 * 快照仅暴露 apiKeyConfigured 标记）。
 */
export interface AiModelConfig {
    /** 模型唯一 id（渲染层生成，用于切换/密钥绑定） */
    id: string
    /** 显示名称（用户可编辑，如「本地 Qwen」「DeepSeek」） */
    name: string
    /** Provider 形态（local / remote） */
    provider: AiProviderKind
    /** 本地 Provider 标识（provider=local 时生效；remote 时忽略） */
    localProvider: AiLocalProviderId
    /** 接口基址（空串 = 该 Provider 默认基址；远程 BYOK 必填） */
    baseUrl: string
    /** 模型名称（本地为已拉取模型名；远程为服务商模型 id） */
    model: string
    /**
     * 运行状态查询命令（可选；1.5.7「查询当前运行的模型」）。
     *
     * 用户显式配置的本机命令（如 Ollama `ollama ps`、LM Studio `lms ps`），
     * 仅 `AI.QUERY_RUNNING_MODELS` 使用：由主进程以 shell 执行并把 stdout/stderr 合并返回。
     * 安全约束：
     * - 只允许用户经设置页保存（`AI.SAVE_CONFIG.models[].statusCommand`），长度 ≤ 500 且禁止换行/控制字符；
     * - 每次执行前渲染层必须弹出确认（载荷 `confirmExecution === true`），主进程未收到确认时拒绝执行；
     * - 未配置（undefined/空串）时走内置查询（Ollama `/api/ps` / OpenAI 兼容 `/models`），不执行任何命令。
     */
    statusCommand?: string
    /** 远程模型是否已配置 API Key（仅快照返回，不返回明文） */
    apiKeyConfigured?: boolean
}

/**
 * AI 非敏感配置（持久化到独立配置文件 `ai-config.json`，**不含密钥明文**）。
 *
 * 1.5.7 体验升级后为**多模型**结构：`models` 可添加多个本地/远程模型，
 * `defaultModelId` 为 AI 面板缺省模型；每模型密钥由主进程按模型 id 单独加密存储。
 * 默认值：`enabled=false` + `models=[]` + `defaultModelId=null` ——「默认关闭、无模型」，
 * 未启用或未配置模型时主进程不发起任何网络请求。
 */
export interface AiStoredConfig {
    /** 是否启用 AI 能力（默认 false；未启用时 AI.CHAT / AI.INGEST 返回 AI_NOT_CONFIGURED） */
    enabled: boolean
    /** 模型列表（可添加多个；默认空数组） */
    models: AiModelConfig[]
    /** 默认模型 id（AI 面板缺省使用；无可用模型时为 null） */
    defaultModelId: string | null
}

/** `AI.GET_CONFIG` 返回的配置快照（非敏感配置 + 密钥配置状态，永不返回密钥明文） */
export interface AiConfigSnapshot extends AiStoredConfig {
    /** 密钥存储形态（safeStorage 可用性探测结果） */
    apiKeyStorage: AiKeyStorage
}

/**
 * `AI.SAVE_CONFIG` 请求载荷（全部可选：只更新出现的字段，未出现字段保持原值）。
 *
 * 密钥字段：
 * - `apiKey` 非空 → 保存（safeStorage 加密落盘；不可用时仅会话内存）；
 * - `clearApiKey=true` → 清除已保存的密钥；
 * - 两者同时出现视为非法载荷（返回 AI_INVALID_PAYLOAD）。
 */
export interface AiSaveConfigRequest {
    /** 是否启用 AI 能力（缺省保持不变） */
    enabled?: boolean
    /** 完整模型列表（缺省保持不变；提供时按 id 覆盖/新增，缺失的旧模型被删除） */
    models?: AiModelConfig[]
    /** 默认模型 id（缺省保持不变；null = 清空默认） */
    defaultModelId?: string | null
    /** 单模型密钥操作（与 models 同批次提交；apiKey 非空=保存，clearApiKey=true=清除） */
    modelApiKey?: {
        modelId: string
        apiKey?: string
        clearApiKey?: boolean
    }
}

/* ============================================================================
 * 二、对话（AI.CHAT / AI.CHAT_WITH_TOOLS）
 * ========================================================================== */

/**
 * 对话角色（与 OpenAI/Ollama 消息角色一致）。
 *
 * 1.5.8 Wave 1 新增 `tool`：Agent Loop 把工具执行结果回填给模型时使用；
 * `AI.CHAT` 的载荷校验仍只接受 system/user/assistant（tool 消息只在
 * `AI.CHAT_WITH_TOOLS` 的多步循环中出现）。
 */
export type AiChatRole = 'system' | 'user' | 'assistant' | 'tool'

/**
 * 模型原生工具调用（Provider 归一化后的统一结构）。
 *
 * - `id`：工具调用 id（OpenAI 兼容服务原生返回；Ollama 无 id，由 Provider 生成
 *   `tool-call-<序号>` 稳定占位，渲染层回填时原样带回）；
 * - `name`：工具 function name（必须是工具注册表内 id，执行前由主进程白名单复核）；
 * - `arguments`：**JSON 字符串**（模型原生格式；Ollama 返回对象时由 Provider
 *   `JSON.stringify` 归一化）。
 */
export interface AiToolCall {
    id: string
    name: string
    arguments: string
}

/** 单条对话消息 */
export interface AiChatMessage {
    role: AiChatRole
    content: string
    /** role=tool：对应模型工具调用 id（OpenAI 兼容协议回填用） */
    toolCallId?: string
    /** role=tool：工具名（Ollama 协议回填用，可选） */
    toolName?: string
    /** role=assistant：该轮模型返回的工具调用（多步回填时需原样带回模型服务） */
    toolCalls?: AiToolCall[]
}

/**
 * 对话上下文（可选；由渲染层提供当前文档标题/选中文本，主进程只做长度上限校验）。
 * 主进程不会把上下文写日志、不落盘。
 */
export interface AiChatContext {
    /** 当前文档标题（可选） */
    title?: string
    /** 当前选中文本（可选；过长时主进程拒绝并返回 AI_INVALID_PAYLOAD） */
    selection?: string
}

/**
 * `AI.CHAT` 请求载荷。
 *
 * **契约稳定**（L5 AI 面板联调用）：`{ messages: { role, content }[], context?: { title?, selection? } }`。
 * 特殊约定：`messages` 为空数组时执行「连接测试」语义（设置页「测试连接」按钮使用），
 * 不发起对话补全、只做一次轻量连通性探测（本地 Ollama 为 GET /api/tags，
 * OpenAI 兼容接口为 GET /models），返回 `content` 为可读测试结果文本（如「连接成功」）。
 */
export interface AiChatRequest {
    messages: AiChatMessage[]
    context?: AiChatContext
    /** 指定使用的模型 id（缺省 = 配置中的 defaultModelId） */
    modelId?: string
}

/* ============================================================================
 * 三、AI ingest（AI.INGEST：生成 wiki 页面草案 + 行级 diff，不写盘）
 * ========================================================================== */

/** `AI.INGEST` 请求载荷（全部可选） */
export interface AiIngestRequest {
    /**
     * 指定原始资料路径（**工作区相对路径**，如 `raw/2026-11-28-来源.md`）。
     * 缺省时主进程扫描 `raw/` 目录并选择首个可处理文件（.md/.markdown/.txt）。
     */
    rawPath?: string
}

/** diff 单行类型：新增行 / 删除行 / 上下文行 */
export type AiDiffLineType = 'add' | 'del' | 'context'

/** diff 单行（行号从 1 开始；仅对应侧有行号） */
export interface AiDiffLine {
    type: AiDiffLineType
    /** 行内容（不含换行符） */
    content: string
    /** 旧文件中的行号（add 行缺省） */
    oldLine?: number
    /** 新文件中的行号（del 行缺省） */
    newLine?: number
}

/**
 * `AI.INGEST` 成功结构：
 * - `draftPath`：计划写入的目标（**工作区相对路径**，固定位于 `wiki/` 下）；**此时未写盘**；
 * - `content`：AI 生成的完整 Markdown 页面内容（含 front matter）；
 * - `diff`：`draftPath` 现有磁盘内容（不存在时视为空）与 `content` 的行级 diff；
 * - `sourcePath`：本次编译的原始资料路径（工作区相对路径，位于 `raw/` 下）；
 * - `isUpdate`：目标为既有 wiki 页面（有基线可对比）还是新建。
 */
export interface AiIngestSuccess {
    ok: true
    draftPath: string
    content: string
    diff: AiDiffLine[]
    sourcePath: string
    isUpdate: boolean
    /** diff 是否因行数上限被截断（截断时 UI 需提示） */
    diffTruncated: boolean
    /** 本次使用的模型名（可选，供 UI 展示） */
    model?: string
}

/** `AI.INGEST` 返回结构（成功 = 草案 + diff；失败 = 结构化 code，不抛堆栈） */
export type AiIngestResult = AiIngestSuccess | AiFailure

/* ============================================================================
 * 四、审批写盘（AI.APPLY_INGEST）
 * ========================================================================== */

/**
 * `AI.APPLY_INGEST` 请求载荷（用户在 diff 审批 UI 点击「确认应用」后提交）。
 *
 * 安全约束：`approved` 必须显式为 `true`；`draftPath` 只接受 `wiki/` 下的工作区相对路径
 * （绝对路径 / `..` / raw/ 目标 / 符号链接一律拒绝）；内容写入前经 Path Guard 与
 * `assertWorkspaceWritable`（raw 只读）复核。
 */
export interface AiApplyIngestRequest {
    /** 目标路径（工作区相对路径，必须位于 `wiki/` 下） */
    draftPath: string
    /** 审批通过的完整内容（由 diff 审批 UI 回传） */
    content: string
    /** 用户是否已显式确认（必须为 true） */
    approved: boolean
}

/** `AI.APPLY_INGEST` 成功结构 */
export interface AiApplyIngestSuccess {
    ok: true
    /** 已写入的目标（工作区相对路径） */
    draftPath: string
    /** 实际写入字节数（UTF-8） */
    bytes: number
}

/** `AI.APPLY_INGEST` 返回结构 */
export type AiApplyIngestResult = AiApplyIngestSuccess | AiFailure

/* ============================================================================
 * 五、错误码与统一失败结构
 * ========================================================================== */

/**
 * AI 结构化错误码（主进程统一归一化；渲染层按 code 决定提示文案与引导动作）。
 *
 * - AI_NOT_CONFIGURED：AI 未启用 / 配置不完整（含远程缺密钥、缺模型）——不发起请求；
 * - AI_INVALID_PAYLOAD：IPC 载荷结构非法（字段类型/长度/枚举越界）；
 * - AI_NETWORK_ERROR：网络不可达（连接被拒/DNS/证书等）；
 * - AI_AUTH_ERROR：HTTP 401/403（API Key 无效或无权限）；
 * - AI_MODEL_NOT_FOUND：模型不存在（HTTP 404 且响应提示模型缺失，或本地服务无该模型）；
 * - AI_RATE_LIMITED：HTTP 429（限流/额度不足）；
 * - AI_TIMEOUT：超时（默认 60s，AbortController 中止）；
 * - AI_CANCELED：调用方取消（AbortSignal 中止）；
 * - AI_HTTP_ERROR：其他非 2xx 状态；
 * - AI_INVALID_RESPONSE：响应不是预期 JSON / 结构不合法；
 * - AI_EMPTY_RESPONSE：响应成功但内容为空；
 * - AI_WORKSPACE_UNAVAILABLE：无工作区 / 非 LLM Wiki 模式 / raw/ 目录不存在；
 * - AI_RAW_PATH_INVALID：rawPath 非法（绝对路径、越界、扩展名不支持）；
 * - AI_RAW_FILE_NOT_FOUND：指定原始资料文件不存在；
 * - AI_NO_RAW_FILES：raw/ 下没有可处理的原始资料；
 * - AI_NOT_APPROVED：未显式审批（approved !== true）；
 * - AI_TARGET_NOT_ALLOWED：写盘目标非法（不在 wiki/ 下、符号链接、扩展名不符）；
 * - AI_APPLY_FAILED：写盘失败（IO/权限）；
 * - AI_CONFIG_STORE_FAILED：AI 配置读写失败；
 * - AI_TOOLS_UNSUPPORTED（1.5.8 Wave 1）：模型/服务不支持 tool-calling（渲染层据此
 *   降级为普通对话，REQ-AG-06 的降级模式在 Wave 3 完善）。
 */
export type AiErrorCode =
    | 'AI_NOT_CONFIGURED'
    | 'AI_INVALID_PAYLOAD'
    | 'AI_NETWORK_ERROR'
    | 'AI_AUTH_ERROR'
    | 'AI_MODEL_NOT_FOUND'
    | 'AI_RATE_LIMITED'
    | 'AI_TIMEOUT'
    | 'AI_CANCELED'
    | 'AI_HTTP_ERROR'
    | 'AI_INVALID_RESPONSE'
    | 'AI_EMPTY_RESPONSE'
    | 'AI_WORKSPACE_UNAVAILABLE'
    | 'AI_RAW_PATH_INVALID'
    | 'AI_RAW_FILE_NOT_FOUND'
    | 'AI_NO_RAW_FILES'
    | 'AI_NOT_APPROVED'
    | 'AI_TARGET_NOT_ALLOWED'
    | 'AI_APPLY_FAILED'
    | 'AI_CONFIG_STORE_FAILED'
    | 'AI_TOOLS_UNSUPPORTED'

/** 统一失败结构（所有 AI 通道失败均返回该形态，不向渲染层抛异常/堆栈） */
export interface AiFailure {
    ok: false
    code: AiErrorCode
    /** 可读中文原因（已脱敏：不含密钥、不含笔记正文） */
    message: string
}

/* ============================================================================
 * 六、通道返回类型（供 shared/types/ipc.ts 契约表引用）
 * ========================================================================== */

/** `AI.CHAT` 返回：成功返回助手回复（或空 messages 时的连接测试文本）；失败结构化 */
export type AiChatResult =
    | {
          ok: true
          /** 助手回复内容；`messages: []`（连接测试）时为可读测试结果文本 */
          content: string
          /** 本次实际使用的模型名（可选，供 UI 展示） */
          model?: string
      }
    | AiFailure

/** `AI.GET_CONFIG` 返回（配置读取失败时主进程回退默认值，不返回失败结构） */
export type AiGetConfigResult = AiConfigSnapshot

/** `AI.SAVE_CONFIG` 返回：成功返回最新配置快照；失败结构化 */
export type AiSaveConfigResult = { ok: true; config: AiConfigSnapshot } | AiFailure

/* ============================================================================
 * 七、运行中模型查询（AI.QUERY_RUNNING_MODELS，1.5.7「查询当前运行的模型」）
 * ========================================================================== */

/**
 * 查询来源：
 * - `command`：模型配置了 `statusCommand`，本次在主进程执行该用户命令；
 * - `builtin`：未配置命令，走内置查询（Ollama `GET /api/ps` / OpenAI 兼容 `GET /models`）。
 */
export type AiRunningModelsSource = 'command' | 'builtin'

/** 查询结果中的单条模型（`detail` 为可选补充信息，如到期时间/来源） */
export interface AiRunningModelEntry {
    /** 模型名（Ollama 为 `models[].name`；OpenAI 兼容为 `data[].id`） */
    name: string
    /** 可选补充信息（到期时间、owned_by 等；仅展示，不参与逻辑） */
    detail?: string
}

/**
 * `AI.QUERY_RUNNING_MODELS` 请求载荷。
 *
 * `modelId` 缺省 = 配置中的 `defaultModelId`；显式指定不存在的模型 → 失败 `code=AI_MODEL_NOT_FOUND`。
 */
export interface AiQueryRunningModelsRequest {
    /** 指定模型 id（缺省使用 defaultModelId） */
    modelId?: string
    /**
     * 用户是否已在渲染层确认执行（缺省 false）。
     *
     * 仅当模型配置了 `statusCommand` 时主进程才要求该标记为 true（命令只允许
     * 「用户每次显式确认」后执行）；内置查询不执行任何命令，不要求该标记。
     */
    confirmExecution?: boolean
}

/** `AI.QUERY_RUNNING_MODELS` 成功结构 */
export interface AiQueryRunningModelsSuccess {
    ok: true
    /** 本次查询来源（用户命令 / 内置查询） */
    source: AiRunningModelsSource
    /** 执行的用户命令原文（仅 source=command 时返回；用于 UI 展示与审计） */
    command?: string
    /** 可读文本输出（命令 stdout+stderr 合并截断；内置查询为格式化列表；空结果为「未检测到运行中的模型」） */
    output: string
    /** 解析出的模型列表（可为空数组；命令来源无法可靠解析时缺省） */
    models?: AiRunningModelEntry[]
}

/**
 * `AI.QUERY_RUNNING_MODELS` 失败结构。
 *
 * 说明：配置级错误复用既有错误码（`AI_NOT_CONFIGURED` / `AI_MODEL_NOT_FOUND` / `AI_INVALID_PAYLOAD`）；
 * 命令执行失败/超时/内置查询网络失败只给 `error` 可读原因（不新增错误码，避免契约膨胀）。
 */
export interface AiQueryRunningModelsFailure {
    ok: false
    /** 失败时若能确定查询来源则返回（配置级错误通常无来源） */
    source?: AiRunningModelsSource
    /** 已尝试执行的用户命令原文（source=command 时返回，便于用户核对） */
    command?: string
    /** 失败前的可读输出（命令 stderr / 内置查询响应为空串） */
    output: string
    /** 可读失败原因（已清洗，不含密钥/堆栈） */
    error: string
    /** 配置级错误码（复用既有 AI 错误口径） */
    code?: AiErrorCode
}

/** `AI.QUERY_RUNNING_MODELS` 返回：成功 / 失败统一结构化（不向渲染层抛异常） */
export type AiQueryRunningModelsResult = AiQueryRunningModelsSuccess | AiQueryRunningModelsFailure

/* ============================================================================
 * 八、本地 AI 代理检测（AI.DETECT_LOCAL_AGENTS，1.5.7 新功能）
 * ========================================================================== */

/**
 * 本地 AI 代理标识（渲染层卡片与主进程检测表共用的稳定 id 集合）。
 *
 * 新增/删除代理必须三处同步：
 * 1. 本联合类型；
 * 2. 主进程检测表 `src/main/ai/local-agents.ts#LOCAL_AGENT_DEFINITIONS`（命令名/版本参数）；
 * 3. 渲染层卡片表 `src/renderer/src/components/dialogs/complex/system-setting/ai-assistant-mcp.ts#MCP_LOCAL_AGENTS`
 *    （显示名）。
 * 由 `tests/unit/ai/local-agents.test.ts` 校验两侧 id/名称完全一致，防止契约漂移。
 */
export type LocalAgentId =
    | 'claude-code'
    | 'codex'
    | 'github-copilot'
    | 'opencode'
    | 'pi'
    | 'antigravity-cli'
    | 'kiro'
    | 'hermes-agent'

/**
 * 单个本地代理检测结果（`AI.DETECT_LOCAL_AGENTS` 返回数组项，顺序与检测表一致）。
 *
 * 语义：
 * - `installed=true`：PATH 中找到命令；`version` 为版本检测成功时的版本文本（可缺省 =
 *   已安装但版本未知），`path` 为安装检测命令返回的首个可执行文件路径；
 * - `installed=false`：未安装（`error` 缺省）或检测失败（`error` 为非空可读原因，渲染层
 *   展示「检测失败」并允许重试）；
 * - `installed=true` 时 `error` 可能非空（版本检测失败，例如 CLI 不识别 `--version`），
 *   仅作提示，不影响「已安装」判定。
 */
export interface LocalAgentDetection {
    /** 稳定代理标识（与渲染层卡片一一对应） */
    id: LocalAgentId
    /** 显示名（品牌名，按 I18N-15 不翻译；主进程检测表为唯一真源） */
    name: string
    /** 是否检测到已安装（PATH 中存在命令） */
    installed: boolean
    /** 版本文本（版本检测成功时返回；如 `2.1.0`，解析失败时缺省） */
    version?: string
    /** 可执行文件路径（Windows `where` / POSIX `which` 输出的首个路径；检测失败时缺省） */
    path?: string
    /** 检测失败的可读原因（未安装时缺省；已安装时表示版本检测失败，仅提示） */
    error?: string
}

/* ============================================================================
 * 九、Agent 工具调用（AI.CHAT_WITH_TOOLS，1.5.8 Wave 1）
 * ========================================================================== */

/**
 * 发给模型的单个工具描述（renderer 按共享注册表 `AI_READ_TOOLS` 生成）。
 *
 * 说明：
 * - `name` 必须是 `src/shared/constants/ai/ai-tools.ts` 注册表内的工具 id（主进程校验；
 *   Wave 2 起包含只读、写（需审批）、执行（需确认）三类工具）；
 * - `parameters` 为 JSON Schema object：属性类型/描述/required 均由共享注册表派生；
 *   主进程会按注册表**重建** schema（不信任渲染层传入的结构），只使用 `name` 做选择、
 *   `description` 做模型可读描述（长度受限、无控制字符）；
 * - Wave 3 动态工具（MCP Client / 插件桥）会追加来源标记，届时本结构再扩展。
 */
export interface AiToolDefinitionLite {
    /** 工具 function name（= 注册表 AiToolId） */
    name: string
    /** 模型可读描述（renderer 经 `t(descriptionKey)` 解析；主进程做长度/字符校验） */
    description: string
    /** 入参 JSON Schema（object） */
    parameters: {
        type: 'object'
        properties: Record<string, { type: string; description?: string; maxLength?: number }>
        required: string[]
    }
}

/**
 * Agent 上下文（**由渲染层在请求时提供**的当前文档快照；主进程只做长度校验，
 * 不写日志、不落盘、不参与工具结果审计）。
 */
export interface AiAgentContext {
    /** 当前文档绝对路径（主进程在 `get_current_document` 中转换为工作区相对路径后再返回） */
    documentPath?: string
    /** 当前文档正文（渲染层读取 Monaco 实时内容后截断；仅随请求传输） */
    documentContent?: string
    /** 当前选中文本（可选） */
    selection?: string
    /** 工作区模式（traditional / llm-wiki；供工具侧判断，不影响权限判定） */
    workspaceMode?: 'traditional' | 'llm-wiki'
}

/**
 * `AI.CHAT_WITH_TOOLS` 请求载荷（1.5.8 Wave 1）。
 *
 * 与 `AI.CHAT` 的差异：
 * - `messages` 支持 `role: 'tool'` 与 assistant 消息的 `toolCalls`（多步循环回填）；
 * - `tools` 可选：缺省 / 空数组 = 使用全部内置工具（只读 + 写 + 执行）；
 * - `context` 为 Agent 上下文（当前文档快照），供 `get_current_document` 使用。
 */
export interface AiChatWithToolsRequest {
    messages: AiChatMessage[]
    /** 指定模型 id（缺省 = defaultModelId） */
    modelId?: string
    /** 发给模型的工具描述（缺省 = 全部只读工具；名称必须在注册表内） */
    tools?: AiToolDefinitionLite[]
    /** Agent 上下文（当前文档快照） */
    context?: AiAgentContext
}

/** `AI.CHAT_WITH_TOOLS` 成功结构 */
export interface AiChatWithToolsSuccess {
    ok: true
    /** 助手文本回复（模型返回工具调用时可能为空串） */
    content?: string
    /** 模型本轮请求的工具调用（空数组/缺省 = 本轮无工具调用，循环可结束） */
    toolCalls?: AiToolCall[]
    /** 本次实际使用的模型名 */
    model: string
    /** 服务是否支持 tool-calling（成功通道恒为 true；失败通道见下方） */
    supportsTools?: boolean
}

/**
 * `AI.CHAT_WITH_TOOLS` 失败结构。
 *
 * `supportsTools === false`：服务/模型明确不支持 tool-calling（HTTP 400 且响应提示
 * tools/function 相关错误），渲染层据此**降级为普通 `AI.CHAT` 对话**（Wave 3 再增强）。
 */
export interface AiChatWithToolsFailure extends AiFailure {
    supportsTools?: boolean
}

/** `AI.CHAT_WITH_TOOLS` 返回（不向渲染层抛异常/堆栈） */
export type AiChatWithToolsResult = AiChatWithToolsSuccess | AiChatWithToolsFailure

/* ============================================================================
 * 十、工具执行（AI.EXECUTE_TOOL，1.5.8 Wave 1 只读工具）
 * ========================================================================== */

/**
 * 工具执行错误码（结构化返回，不抛堆栈）。
 *
 * 与 MCP 只读工具错误码同口径（执行器复用其实现），另加：
 * - UNKNOWN_TOOL：toolId 不在注册表；
 * - UNSUPPORTED_TOOL：工具存在但该链路不允许主进程执行（如 apply_edit 由渲染层编辑器执行）；
 * - INVALID_INPUT：入参结构/schema 校验失败；
 * - APPROVAL_REQUIRED（Wave 2）：写工具未携带 `approved: true`，拒绝落盘；
 * - EXEC_UNSUPPORTED_BY_MAIN（Wave 2）：执行类工具由渲染层可见终端链路执行，主进程不执行；
 * - WRITE_FAILED / SNAPSHOT_FAILED（Wave 2）：原子写失败 / 写前快照失败（不落盘）；
 * - PLUGIN_TOOL_FAILED（Wave 3）：插件工具（P0 runner / P1 文件桥）执行失败；
 * - MCP_UNAVAILABLE / MCP_TOOL_FAILED（Wave 3）：MCP 服务器未连接或工具调用失败。
 */
export type AiToolErrorCode =
    | 'UNKNOWN_TOOL'
    | 'UNSUPPORTED_TOOL'
    | 'INVALID_INPUT'
    | 'NO_WORKSPACE'
    | 'PATH_DENIED'
    | 'NOT_FOUND'
    | 'FILE_TOO_LARGE'
    | 'UNSUPPORTED_FILE_TYPE'
    | 'APPROVAL_REQUIRED'
    | 'EXEC_UNSUPPORTED_BY_MAIN'
    | 'WRITE_FAILED'
    | 'SNAPSHOT_FAILED'
    | 'PLUGIN_TOOL_FAILED'
    | 'MCP_UNAVAILABLE'
    | 'MCP_TOOL_FAILED'
    | 'INTERNAL_ERROR'

/**
 * 工具执行元信息（Wave 2 写操作审计用；**不进入工具结果文本**）。
 *
 * 主进程执行器在写盘成功时返回该对象，`AI.EXECUTE_TOOL` 业务入口把它写入脱敏审计日志
 * （actionId/target/bytes/snapshotPath/created），供「AI 操作历史与回滚」解析；
 * 工具结果文本只含 `ok/path/bytes/created`，绝不包含用户主目录绝对路径。
 */
export interface AiExecuteToolMeta {
    /** 写操作唯一 id（历史面板撤销时使用） */
    actionId?: string
    /** 写入目标（工作区相对路径） */
    target?: string
    /** 实际写入字节数（UTF-8） */
    bytes?: number
    /** 写前快照文件绝对路径（新建文件无快照；仅主进程内部/审计日志使用） */
    snapshotPath?: string
    /** 是否新建文件（回滚时删除目标） */
    created?: boolean
}

/** `AI.EXECUTE_TOOL` 请求载荷 */
export interface AiExecuteToolRequest {
    /** 工具 id（注册表内 id；写工具必须携带 `approved: true`） */
    toolId: string
    /** 工具入参（对象；执行器按注册表 schema 严格校验） */
    input: Record<string, unknown>
    /** Agent 上下文（get_current_document 使用；其他工具忽略） */
    context?: AiAgentContext
    /**
     * 用户是否已显式审批（Wave 2 写工具必填为 true）。
     *
     * 由渲染层审批矩阵在用户点击「应用」后携带；未携带/为 false 时主进程对写工具返回
     * `APPROVAL_REQUIRED` 且**不落盘**。只读工具忽略该字段。
     */
    approved?: boolean
}

/** `AI.EXECUTE_TOOL` 成功结构 */
export interface AiExecuteToolSuccess {
    ok: true
    toolId: string
    /** 工具结果文本（JSON 字符串；已按 8 KiB 截断） */
    result: string
    /** 结果是否被 8 KiB 上限截断（截断时文本尾部有提示） */
    truncated?: boolean
    /** 执行耗时（毫秒，供轨迹 UI 展示） */
    durationMs?: number
    /** 写操作审计元信息（不进入工具结果文本；只读工具缺省） */
    meta?: AiExecuteToolMeta
}

/** `AI.EXECUTE_TOOL` 失败结构（含失败 toolId，便于轨迹 UI 定位） */
export interface AiExecuteToolFailure {
    ok: false
    toolId?: string
    code?: AiToolErrorCode
    /** 可读失败原因（已清洗，不含堆栈/绝对路径） */
    error: string
}

/** `AI.EXECUTE_TOOL` 返回（不向渲染层抛异常/堆栈） */
export type AiExecuteToolResult = AiExecuteToolSuccess | AiExecuteToolFailure

/* ============================================================================
 * 十一、AI 操作历史与回滚（1.5.8 Wave 2，D1 差异化）
 * ========================================================================== */

/** 写操作类型：新建（回滚 = 删除目标）/ 覆盖（回滚 = 恢复写前快照） */
export type AiAgentHistoryActionKind = 'created' | 'updated'

/**
 * 单条 AI 操作历史（由主进程从脱敏审计日志解析；按时间倒序返回）。
 *
 * 字段只增不改：后续 Wave 可追加 exec 类操作（`trigger` 等）。
 */
export interface AiAgentHistoryAction {
    /** 操作唯一 id（`AI.ROLLBACK_AGENT_ACTION` 撤销时使用） */
    actionId: string
    /** 操作时间（ISO 字符串，本地展示由 UI 处理） */
    ts: string
    /** 写工具 id（write_file / create_page / insert_generated） */
    toolId: string
    /** 目标路径（工作区相对路径，位于 wiki/ 下） */
    target: string
    /** 写入字节数（UTF-8） */
    bytes: number
    /** 新建 / 覆盖 */
    kind: AiAgentHistoryActionKind
    /** 当前是否可撤销（未被撤销过 + 快照仍存在 / 新建文件回滚 = 删除） */
    rollbackable: boolean
    /** 是否已被撤销过（审计日志中已有对应回滚记录） */
    rolledBack: boolean
}

/** `AI.QUERY_AGENT_HISTORY` 请求载荷（全部可选） */
export interface AiQueryAgentHistoryRequest {
    /** 返回条数上限（缺省 {@link AI_AGENT_HISTORY_DEFAULT_LIMIT}，主进程钳制到 1..100） */
    limit?: number
}

/** `AI.QUERY_AGENT_HISTORY` 返回：成功 = 动作列表（无记录时为空数组）；失败结构化 */
export type AiQueryAgentHistoryResult = { ok: true; actions: AiAgentHistoryAction[] } | AiFailure

/** `AI.ROLLBACK_AGENT_ACTION` 请求载荷 */
export interface AiRollbackAgentActionRequest {
    /** 要撤销的操作 id（来自 {@link AiAgentHistoryAction.actionId}） */
    actionId: string
}

/**
 * 回滚结构化错误码：
 * - ACTION_NOT_FOUND：审计日志中不存在该操作 id；
 * - ACTION_NOT_ROLLBACKABLE：该操作已撤销过（或有并发回滚）；
 * - SNAPSHOT_MISSING：写前快照文件已不存在（被清理/手工删除）；
 * - TARGET_NOT_ALLOWED：日志中的目标路径非法（越过 wiki/、符号链接、路径越界等）；
 * - NO_WORKSPACE：当前未打开工作区；
 * - ROLLBACK_FAILED：恢复/删除写盘失败（IO/权限）。
 */
export type AiAgentRollbackErrorCode =
    | 'ACTION_NOT_FOUND'
    | 'ACTION_NOT_ROLLBACKABLE'
    | 'SNAPSHOT_MISSING'
    | 'TARGET_NOT_ALLOWED'
    | 'NO_WORKSPACE'
    | 'ROLLBACK_FAILED'

/** `AI.ROLLBACK_AGENT_ACTION` 成功结构 */
export interface AiRollbackAgentActionSuccess {
    ok: true
    /** 已撤销的操作 id */
    actionId: string
    /** 目标路径（工作区相对路径） */
    target: string
    /** 原操作类型（created = 已删除新建文件；updated = 已恢复写前内容） */
    kind: AiAgentHistoryActionKind
    /** 恢复写入的字节数（created 回滚为 0） */
    bytes: number
    /** created 回滚时是否真的删除了文件（文件已不存在时为 false） */
    removed?: boolean
}

/** `AI.ROLLBACK_AGENT_ACTION` 返回（不向渲染层抛异常/堆栈） */
export type AiRollbackAgentActionResult =
    AiRollbackAgentActionSuccess | { ok: false; code: AiAgentRollbackErrorCode; error: string }

/**
 * 1.5.8 Wave 1：AI 助手内置工具注册表（跨进程唯一真源）
 *
 * ## 定位
 * AI 助手 Agent Loop 可调用的工具元数据只在本文件维护一次，三个消费方共享：
 * 1. 主进程执行器 `src/main/ai/agent-tools.ts`（按 `id` 白名单执行 + 按 schema 校验入参）；
 * 2. 主进程 Provider 模型工具描述（按 `descriptionKey` 经 `tMain()` 解析为模型可读描述）；
 * 3. 渲染层 Agent Loop 与轨迹 UI（按 `nameKey` / `descriptionKey` 经 `t()` 展示）。
 *
 * ## 本文件边界（ARCH-05 / ARCH-12）
 * - 纯数据 + 纯类型 + 纯函数：**不 import 任何进程层实现**（node/electron/vue/DOM 均无），
 *   也不 import i18n 词典（词典按语言动态加载，主进程/渲染层各自解析 key）；
 * - 不放执行逻辑（工具执行只在主进程 `agent-tools.ts`），避免 shared 变成能力层。
 *
 * ## Wave 1 权限矩阵
 * 首批 10 个工具全部为**只读**（`category: 'read'` + `permission: 'auto'`）：
 * 模型可自主调用、无需人工审批，但每个执行入口仍受工作区根限定 + Path Guard（见需求 §2.1）。
 * 写工具（`permission: 'approval'`）与执行类工具（`permission: 'confirm'`）在 Wave 2/3
 * 追加；`AI_WRITE_TOOLS` / `AI_EXEC_TOOLS` 当前为空数组占位，保持注册表结构稳定。
 *
 * ## 新增工具落地清单
 * 1. 本文件 `AiToolId` 联合类型 + `AI_READ_TOOLS` 条目（含 i18n key、schema）；
 * 2. 中英词典 `editorUi.aiAgent.tools.<id>.name/description`（两语言同键）；
 * 3. 主进程 `agent-tools.ts` 执行分支（只读工具必须过工作区根 + Path Guard）；
 * 4. 单测：注册表不变量（`tests/unit/ai-tools-registry.test.ts`）+ 执行器用例。
 */

/* ============================================================================
 * 一、注册表类型
 * ========================================================================== */

/** 内置 AI 工具 id（模型 function calling 的 function name；Wave 1 仅只读 10 个） */
export type AiToolId =
    | 'search_workspace'
    | 'read_file'
    | 'list_dir'
    | 'search_wiki'
    | 'read_wiki_page'
    | 'read_schema'
    | 'list_tags'
    | 'get_backlinks'
    | 'read_raw'
    | 'get_current_document'

/** 工具权限级别：auto=只读直通；approval=写操作需 diff 审批；confirm=执行类需用户确认 */
export type AiToolPermission = 'auto' | 'approval' | 'confirm'

/** 工具分类：read=只读查询；write=写工作区（Wave 2）；exec=执行命令（Wave 2/3） */
export type AiToolCategory = 'read' | 'write' | 'exec'

/** 工具入参属性类型（仅支持 JSON Schema 基础标量；对象/数组参数不开放给模型） */
export type AiToolInputValueType = 'string' | 'number' | 'boolean'

/** 单个工具入参属性（`descriptionKey` 指向 i18n 描述；`maxLength` 仅对字符串生效） */
export interface AiToolInputProperty {
    type: AiToolInputValueType
    /** 入参描述的 i18n key（供模型工具描述与 UI 展示） */
    descriptionKey: string
    /** 是否必填（与 schema.required 等价，保留在属性上便于逐个描述渲染） */
    required?: boolean
    /** 字符串长度上限（防超长载荷进入执行器） */
    maxLength?: number
}

/** 工具入参 JSON Schema（严格 object；未知字段由执行器拒绝） */
export interface AiToolInputSchema {
    type: 'object'
    properties: Record<string, AiToolInputProperty>
    required: string[]
}

/** 工具注册表条目（唯一真源） */
export interface AiToolDefinition {
    /** 工具 id（= 模型 function name；snake_case 稳定不变） */
    id: AiToolId
    /** 工具显示名 i18n key（轨迹 UI 使用） */
    nameKey: string
    /** 工具描述 i18n key（轨迹 UI + 模型工具描述共用） */
    descriptionKey: string
    /** 分类（read / write / exec） */
    category: AiToolCategory
    /** 权限级别（只读 auto；写 approval；执行 confirm） */
    permission: AiToolPermission
    /** 入参 schema（执行器按 required/type/maxLength 校验） */
    inputSchema: AiToolInputSchema
}

/* ============================================================================
 * 二、Agent 运行上限（主进程执行/渲染层循环/契约校验共用同一口径）
 * ========================================================================== */

/** 单个工具结果文本上限（8 KiB；超出截断并标记 truncated，需求 §2.1） */
export const AI_TOOL_RESULT_MAX_BYTES = 8 * 1024

/** Agent Loop 最多模型步数（每步 = 一次 CHAT_WITH_TOOLS + 该步工具执行） */
export const AI_AGENT_MAX_STEPS = 8

/** 单步超时（60s：一次 CHAT_WITH_TOOLS 或一次工具执行） */
export const AI_AGENT_STEP_TIMEOUT_MS = 60_000

/** 单次 Agent 任务总超时（5 分钟） */
export const AI_AGENT_TOTAL_TIMEOUT_MS = 5 * 60_000

/** 重复调用检测阈值：同一工具 + 同一参数**超过**该次数（即第 3 次）即中止 */
export const AI_AGENT_MAX_DUPLICATE_CALLS = 2

/** 单步允许执行的模型工具调用上限（超出部分模型输出丢弃，防单步爆炸） */
export const AI_AGENT_MAX_TOOL_CALLS_PER_STEP = 8

/** Agent 会话消息条数上限（含工具结果回填；AI.CHAT 的 50 条口径不够多步工具循环） */
export const AI_AGENT_MESSAGES_MAX = 80

/** Agent 会话消息总字符数上限（工具结果 8 KiB × 多步回填的内存保护线） */
export const AI_AGENT_MESSAGES_TOTAL_MAX_CHARS = 256_000

/** Agent 上下文：当前文档正文最大字符数（渲染层读取后截断，主进程再校验一次） */
export const AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS = 32_000

/** Agent 上下文：选区文本最大字符数（与 AI.CHAT 上下文同口径） */
export const AI_AGENT_CONTEXT_SELECTION_MAX_CHARS = 4_000

/** Agent 上下文：文档路径最大字符数 */
export const AI_AGENT_CONTEXT_PATH_MAX_CHARS = 4_096

/** CHAT_WITH_TOOLS 请求里工具描述数组上限（Wave 1 = 10；Wave 3 动态工具再放宽） */
export const AI_AGENT_TOOL_DEFINITIONS_MAX = 16

/** 模型工具描述文本最大字符数（防超长描述占满上下文） */
export const AI_TOOL_DESCRIPTION_MAX_CHARS = 1_000

/** 模型工具调用参数（arguments JSON 字符串）最大字符数 */
export const AI_TOOL_CALL_ARGUMENTS_MAX_CHARS = 4_096

/** 工具入参整体 JSON 序列化后最大字符数（执行器入口防超大载荷） */
export const AI_TOOL_INPUT_MAX_CHARS = 16_000

/* ============================================================================
 * 三、只读工具定义（Wave 1 首批 10 个）
 * ========================================================================== */

/** 工具 i18n key 前缀（`editorUi.aiAgent.tools.<id>.name` / `.description`） */
const TOOL_I18N_PREFIX = 'editorUi.aiAgent.tools'

/**
 * 构造只读工具定义（统一填充 permission='auto' / category='read'，减少手写重复）。
 *
 * @param id 工具 id
 * @param properties 入参属性表
 * @param required 必填字段（必须都在 properties 中，单测守护）
 */
function readTool(
    id: AiToolId,
    properties: Record<string, AiToolInputProperty>,
    required: string[] = []
): AiToolDefinition {
    return {
        id,
        nameKey: `${TOOL_I18N_PREFIX}.${id}.name`,
        descriptionKey: `${TOOL_I18N_PREFIX}.${id}.description`,
        category: 'read',
        permission: 'auto',
        inputSchema: { type: 'object', properties, required }
    }
}

/** 工作区相对路径参数（read_file / list_dir / read_wiki_page / get_backlinks / read_raw 共用） */
const PATH_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: 'editorUi.aiAgent.tools.common.pathDescription',
    required: true,
    maxLength: 4_096
}

/** 检索关键词参数（search_workspace / search_wiki 共用） */
const QUERY_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: 'editorUi.aiAgent.tools.common.queryDescription',
    required: true,
    maxLength: 512
}

/** 分页条数参数（search_workspace / search_wiki 共用；执行器钳制到 1..50） */
const LIMIT_PROPERTY: AiToolInputProperty = {
    type: 'number',
    descriptionKey: 'editorUi.aiAgent.tools.common.limitDescription'
}

/**
 * 首批只读工具注册表（顺序即模型 tool 定义顺序 / 轨迹 UI 展示顺序）。
 *
 * 安全约束（执行器 `agent-tools.ts` 落实，测试守护）：
 * - 所有 path 参数只接受**工作区相对路径**；绝对路径/盘符/UNC/`..`/NUL 一律拒绝；
 * - 解析出的绝对路径必须位于主进程工作区根内 + 非符号链接 + realpath 不逃逸 +
 *   `security.isPathAllowed`（Path Guard 受信根）；
 * - `read_wiki_page` / `read_schema` / `list_tags` / `get_backlinks` / `read_raw` 复用
 *   MCP 只读实现（目录白名单：wiki/、raw/、工作区根 schema.md）；
 * - 不写盘、不执行命令、不访问网络（Wave 1 全部只读）。
 */
export const AI_READ_TOOLS: readonly AiToolDefinition[] = [
    readTool(
        'search_workspace',
        {
            query: QUERY_PROPERTY,
            limit: LIMIT_PROPERTY
        },
        ['query']
    ),
    readTool(
        'read_file',
        {
            path: PATH_PROPERTY,
            maxBytes: {
                type: 'number',
                descriptionKey: 'editorUi.aiAgent.tools.read_file.maxBytesDescription'
            }
        },
        ['path']
    ),
    readTool('list_dir', {
        path: {
            type: 'string',
            descriptionKey: 'editorUi.aiAgent.tools.list_dir.pathDescription',
            maxLength: 4_096
        }
    }),
    readTool('search_wiki', { query: QUERY_PROPERTY, limit: LIMIT_PROPERTY }, ['query']),
    readTool('read_wiki_page', { path: PATH_PROPERTY }, ['path']),
    readTool('read_schema', {}),
    readTool('list_tags', {}),
    readTool('get_backlinks', { path: PATH_PROPERTY }, ['path']),
    readTool('read_raw', { path: PATH_PROPERTY }, ['path']),
    readTool('get_current_document', {})
]

/** 写工具（Wave 2 提供：write_file / create_page / apply_edit / insert_generated） */
export const AI_WRITE_TOOLS: readonly AiToolDefinition[] = []

/** 执行类工具（Wave 2/3 提供：run_terminal_command 等） */
export const AI_EXEC_TOOLS: readonly AiToolDefinition[] = []

/** 全部已登记工具（Wave 1 = 只读 10 个；按 id 全局唯一，测试守护） */
export const AI_TOOL_DEFINITIONS: readonly AiToolDefinition[] = [
    ...AI_READ_TOOLS,
    ...AI_WRITE_TOOLS,
    ...AI_EXEC_TOOLS
]

/** 只读工具数量（轨迹/测试断言共用） */
export const AI_TOOL_COUNT = AI_READ_TOOLS.length

/* ============================================================================
 * 四、查询函数
 * ========================================================================== */

/** 按 id 查询工具定义（未登记返回 undefined） */
export function getAiToolById(id: unknown): AiToolDefinition | undefined {
    if (typeof id !== 'string' || id.length === 0) {
        return undefined
    }
    return AI_TOOL_DEFINITIONS.find((tool) => tool.id === id)
}

/** 是否为已登记的 AI 工具 id */
export function isAiToolId(value: unknown): value is AiToolId {
    return getAiToolById(value) !== undefined
}

/** 是否为 Wave 1 允许模型自主调用的只读工具（category=read 且 permission=auto） */
export function isReadOnlyAutoTool(id: unknown): boolean {
    const tool = getAiToolById(id)
    return tool !== undefined && tool.category === 'read' && tool.permission === 'auto'
}

/** 取全部只读工具的 id 列表（主进程默认工具白名单 / 渲染层工具描述构造共用） */
export function getReadOnlyToolIds(): AiToolId[] {
    return AI_READ_TOOLS.map((tool) => tool.id)
}

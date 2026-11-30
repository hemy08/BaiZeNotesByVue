/**
 * 1.5.8 Wave 1/2：AI 助手内置工具注册表（跨进程唯一真源）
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
 * - 不放执行逻辑（工具执行只在主进程 `agent-tools.ts` 与渲染层编辑器/终端链路），
 *   只放跨进程必须一致的纯函数（如「创建页面时 title → front matter」内容拼装）。
 *
 * ## 权限矩阵（Wave 1 + Wave 2 + Wave 3）
 * - `read` + `auto`：只读工具，模型可自主调用、无需人工审批（内置 10 个 + 插件工具 15 个）；
 * - `write` + `approval`：写工具，**必须**经渲染层 diff 审批（应用/拒绝）后携带
 *   `approved: true` 才允许主进程落盘（内置 4 个 + 插件文件工具 5 个，含 PDF 文本提取）；
 * - `exec` + `confirm`：执行类工具，**必须**经渲染层确认后在用户可见终端面板执行（1 个）。
 *
 * ## Wave 3 扩展（REQ-AG-05 / REQ-AG-07）
 * - 插件 P0 纯计算工具（`plugin.<runnerId>`，15 个）：元数据真源在
 *   `src/shared/utils/plugin-tool-runner.ts`，本文件只转成注册表条目（名称/描述 i18n key
 *   与模型工具描述共用），执行由主进程 `plugin-tools.ts` 走 `runPluginTool`；
 * - 插件 P1 文件工具（`plugin-file.<action>`，5 个）：由渲染层执行桥（canvas/WebCrypto/pdfjs）
 *   执行，需审批（输入/输出路径可见），主进程只提供隐藏的文件读写桥工具（`hidden`）；
 * - MCP Client 动态工具（`mcp:<serverId>:<toolName>`）：**不进入**本静态注册表，
 *   由主进程 `mcp-client.ts` 按用户显式配置的服务器 `tools/list` 结果动态注入；
 *   权限默认 `approval`，`trustReadonly=true` 时为 `auto`（见 {@link isMcpAgentToolId}）。
 *
 * ## 新增工具落地清单
 * 1. 本文件 `AiToolId` 联合类型 + 对应分类数组条目（含 i18n key、schema）；
 * 2. 中英词典 `editorUi.aiAgent.tools.<id>.name/description`（两语言同键）；
 * 3. 主进程 `agent-tools.ts` 执行分支（只读工具必须过工作区根 + Path Guard；
 *    写工具必须过审批标记 + wiki/ 目录限定 + 原子写 + 快照）；
 * 4. 渲染层 `llm-ai-agent.ts` 审批矩阵分支；
 * 5. 单测：注册表不变量（`tests/unit/ai/ai-tools-registry.test.ts`）+ 执行器用例。
 */
import {
    PLUGIN_TOOL_RUNNER_DEFINITIONS,
    type PluginToolRunnerDefinition
} from '../../utils/plugin-tool-runner'

/* ============================================================================
 * 一、注册表类型
 * ========================================================================== */

/** 内置 AI 工具 id（模型 function calling 的 function name） */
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
    | 'write_file'
    | 'create_page'
    | 'apply_edit'
    | 'insert_generated'
    | 'run_terminal_command'
    /* ---------- 1.5.8 Wave 3：插件 P0 纯计算工具（15 个，category=read / permission=auto） ---------- */
    | 'plugin.json-format'
    | 'plugin.sql-format'
    | 'plugin.csv-to-html'
    | 'plugin.text-fullwidth'
    | 'plugin.text-case'
    | 'plugin.line-sort'
    | 'plugin.url-encode'
    | 'plugin.base64'
    | 'plugin.hex'
    | 'plugin.timestamp'
    | 'plugin.hash'
    | 'plugin.uuid'
    | 'plugin.radix'
    | 'plugin.text-stats'
    | 'plugin.regex-test'
    /* ---------- 1.5.8 Wave 3：插件 P1 文件工具（4 个，渲染层执行桥 + 审批） ---------- */
    | 'plugin-file.encrypt'
    | 'plugin-file.decrypt'
    | 'plugin-file.image-compress'
    | 'plugin-file.image-convert'
    /* ---------- 1.5.8 Wave 4b：PDF 文本提取（渲染层 pdfjs 执行桥 + 审批；只读不写盘） ---------- */
    | 'plugin-file.pdf-extract'
    /* ---------- 1.5.8 Wave 3：渲染层文件桥隐藏工具（模型不可见，供 P1 桥读写工作区文件） ---------- */
    | 'plugin-file.read'
    | 'plugin-file.write'

/** 工具权限级别：auto=只读直通；approval=写操作需 diff 审批；confirm=执行类需用户确认 */
export type AiToolPermission = 'auto' | 'approval' | 'confirm'

/** 工具分类：read=只读查询；write=写工作区；exec=执行命令 */
export type AiToolCategory = 'read' | 'write' | 'exec'

/** 工具入参属性类型（仅支持 JSON Schema 基础标量；对象/数组参数不开放给模型） */
export type AiToolInputValueType = 'string' | 'number' | 'boolean'

/**
 * 单个工具入参属性（`descriptionKey` 指向 i18n 描述；`maxLength` 仅对字符串生效）。
 *
 * `allowMultiline=true`：字符串允许换行/制表（写入正文、替换片段等）；执行器只拒绝 NUL。
 * 缺省 / false：单行字段（路径、命令、查询词），含任何控制字符（含换行）即拒绝。
 */
export interface AiToolInputProperty {
    type: AiToolInputValueType
    /** 入参描述的 i18n key（供模型工具描述与 UI 展示） */
    descriptionKey: string
    /** 是否必填（与 schema.required 等价，保留在属性上便于逐个描述渲染） */
    required?: boolean
    /** 字符串长度上限（字符数；防超长载荷进入执行器） */
    maxLength?: number
    /** 是否允许换行/制表等多行文本（缺省 false = 单行字段） */
    allowMultiline?: boolean
}

/** 工具入参 JSON Schema（严格 object；未知字段由执行器拒绝） */
export interface AiToolInputSchema {
    type: 'object'
    properties: Record<string, AiToolInputProperty>
    required: string[]
}

/** 工具注册表条目（唯一真源） */
export interface AiToolDefinition {
    /** 工具 id（= 模型 function name；snake_case / 点分 id 稳定不变） */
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
    /**
     * 是否对模型隐藏（1.5.8 Wave 3：P1 渲染层文件桥的读写工具）。
     *
     * 隐藏工具仍登记在注册表（`getAiToolById` 可查、`AI.EXECUTE_TOOL` 可执行），
     * 但不进入模型工具描述列表（`AI_TOOL_DEFINITIONS`），避免模型直接调用底层桥。
     */
    hidden?: boolean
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

/** 单次 Agent 任务总超时（5 分钟；审批等待时间会顺延该预算，不计入用户思考时间） */
export const AI_AGENT_TOTAL_TIMEOUT_MS = 5 * 60_000

/** 重复调用检测阈值：同一工具 + 同一参数**超过**该次数（即第 3 次）即中止 */
export const AI_AGENT_MAX_DUPLICATE_CALLS = 2

/** 单步允许执行的模型工具调用上限（超出部分模型输出丢弃，防单步爆炸） */
export const AI_AGENT_MAX_TOOL_CALLS_PER_STEP = 8

/** Agent 会话消息条数上限（含工具结果回填；AI.CHAT 的 50 条口径不够多步工具循环） */
export const AI_AGENT_MESSAGES_MAX = 80

/**
 * Agent 会话消息总字符数上限（工具结果 8 KiB × 多步回填的内存保护线）。
 *
 * Wave 2 上调到 480k：写工具单次正文上限 32 KiB，assistant.toolCalls.arguments 与
 * 多步回填会累计保存完整正文（8 步 × 32 KiB + 历史 + 工具结果），256k 会在多步大写入时
 * 误判超限；该上限仍远低于主进程内存风险线。
 */
export const AI_AGENT_MESSAGES_TOTAL_MAX_CHARS = 480_000

/** Agent 上下文：当前文档正文最大字符数（渲染层读取后截断，主进程再校验一次） */
export const AI_AGENT_CONTEXT_DOCUMENT_MAX_CHARS = 32_000

/** Agent 上下文：选区文本最大字符数（与 AI.CHAT 上下文同口径） */
export const AI_AGENT_CONTEXT_SELECTION_MAX_CHARS = 4_000

/** Agent 上下文：文档路径最大字符数 */
export const AI_AGENT_CONTEXT_PATH_MAX_CHARS = 4_096

/**
 * CHAT_WITH_TOOLS 请求里工具描述数组上限。
 *
 * Wave 1 = 15 个内置工具；Wave 3 追加插件 P0 15 个 + 插件文件 4 个 + MCP 动态工具（Wave 4b 插件文件 4 → 5）
 * （每轮最多 {@link AI_AGENT_MCP_TOOLS_MAX} 个）→ 上限上调到 64，仍远低于模型
 * 单次 tools 长度风险线（单条描述上限 1000 字符）。
 */
export const AI_AGENT_TOOL_DEFINITIONS_MAX = 64

/** 单轮注入模型的 MCP 动态工具上限（按服务器顺序截断，防工具列表膨胀占满上下文） */
export const AI_AGENT_MCP_TOOLS_MAX = 24

/** 模型工具描述文本最大字符数（防超长描述占满上下文） */
export const AI_TOOL_DESCRIPTION_MAX_CHARS = 1_000

/**
 * 模型工具调用参数（arguments JSON 字符串）最大字符数。
 *
 * Wave 2 上调到 48 KiB：写工具正文上限 32 KiB，JSON 转义后仍需整体保留在
 * assistant.toolCalls.arguments 中随多步回填原样带回模型服务（否则 OpenAI 兼容协议
 * 无法还原工具调用）。
 */
export const AI_TOOL_CALL_ARGUMENTS_MAX_CHARS = 48 * 1024

/** 只读工具入参整体 JSON 序列化后最大字符数（执行器入口防超大载荷） */
export const AI_TOOL_INPUT_MAX_CHARS = 16_000

/** 写/执行类工具入参整体 JSON 序列化后最大字符数（正文 32 KiB + JSON 转义余量） */
export const AI_TOOL_WRITE_INPUT_MAX_CHARS = 80 * 1024

/* ============================================================================
 * 二点五、Wave 2 写工具 / 执行工具限额
 * ========================================================================== */

/** 写工具正文上限（字符数；write_file / create_page / apply_edit.newText / insert_generated） */
export const AI_TOOL_WRITE_CONTENT_MAX_CHARS = 32 * 1024

/** apply_edit 原文精确片段上限（字符数；超出拒绝，要求模型给出更短片段） */
export const AI_TOOL_WRITE_OLD_TEXT_MAX_CHARS = 4 * 1024

/** create_page 标题上限（字符数；用于生成 front matter `title`） */
export const AI_TOOL_WRITE_TITLE_MAX_CHARS = 200

/** 终端命令上限（字符数；单行命令，不接受换行） */
export const AI_TOOL_EXEC_COMMAND_MAX_CHARS = 2 * 1024

/** `insert_generated` 的「当前文档」目标标识（与工作区相对路径区分） */
export const AI_TOOL_CURRENT_DOCUMENT_TARGET = 'current-document'

/** `insert_generated` 合法位置（文档末尾 / 光标处） */
export const AI_TOOL_INSERT_POSITIONS = ['end', 'cursor'] as const

/** `insert_generated` 插入位置类型 */
export type AiToolInsertPosition = (typeof AI_TOOL_INSERT_POSITIONS)[number]

/**
 * AI 写操作快照保留数量上限（按 mtime 保留最新 N 个 .bak；超出清理）。
 * 快照目录：`~/.baizenotes/backups/ai-agent/`。
 */
export const AI_TOOL_SNAPSHOT_MAX_COUNT = 100

/** 写操作快照目录相对 `~/.baizenotes` 的路径（`backups/ai-agent`） */
export const AI_TOOL_SNAPSHOT_DIR_SEGMENTS = ['backups', 'ai-agent'] as const

/** 写操作快照文件扩展名 */
export const AI_TOOL_SNAPSHOT_EXTENSION = '.bak'

/** AI 操作历史默认条数 / 最大条数（历史面板与主进程查询共用） */
export const AI_AGENT_HISTORY_DEFAULT_LIMIT = 20
export const AI_AGENT_HISTORY_MAX_LIMIT = 100

/** AI 操作历史：审计日志中回滚类条目的工具 id（不出现在历史动作列表） */
export const AI_AGENT_ROLLBACK_TOOL_ID = 'rollback_action'

/** 终端执行：总超时（30s，超时后返回已捕获输出） */
export const AI_AGENT_TERMINAL_EXEC_TIMEOUT_MS = 30_000

/** 终端执行：输出空闲判定（连续 800ms 无新输出视为命令结束） */
export const AI_AGENT_TERMINAL_IDLE_MS = 800

/** 终端执行：返回给模型的输出上限（字符数；超出截断并标注） */
export const AI_AGENT_TERMINAL_OUTPUT_MAX_CHARS = 8 * 1024

/** 终端执行：等待可见终端面板就绪的超时（面板异步加载 + 创建 pty） */
export const AI_AGENT_TERMINAL_READY_TIMEOUT_MS = 10_000

/* ============================================================================
 * 三、工具定义构造（只读 / 写 / 执行三类统一工厂）
 * ========================================================================== */

/** 工具 i18n key 前缀（`editorUi.aiAgent.tools.<id>.name` / `.description`） */
const TOOL_I18N_PREFIX = 'editorUi.aiAgent.tools'

/**
 * 构造工具定义（统一填充 i18n key 前缀，减少手写重复）。
 *
 * @param id 工具 id
 * @param category 工具分类
 * @param permission 权限级别
 * @param properties 入参属性表
 * @param required 必填字段（必须都在 properties 中，单测守护）
 */
function buildToolDefinition(
    id: AiToolId,
    category: AiToolCategory,
    permission: AiToolPermission,
    properties: Record<string, AiToolInputProperty>,
    required: string[]
): AiToolDefinition {
    return {
        id,
        nameKey: `${TOOL_I18N_PREFIX}.${id}.name`,
        descriptionKey: `${TOOL_I18N_PREFIX}.${id}.description`,
        category,
        permission,
        inputSchema: { type: 'object', properties, required }
    }
}

/** 构造只读工具定义（category=read / permission=auto） */
function readTool(
    id: AiToolId,
    properties: Record<string, AiToolInputProperty>,
    required: string[] = []
): AiToolDefinition {
    return buildToolDefinition(id, 'read', 'auto', properties, required)
}

/** 构造写工具定义（category=write / permission=approval） */
function writeTool(
    id: AiToolId,
    properties: Record<string, AiToolInputProperty>,
    required: string[]
): AiToolDefinition {
    return buildToolDefinition(id, 'write', 'approval', properties, required)
}

/** 构造执行类工具定义（category=exec / permission=confirm） */
function execTool(
    id: AiToolId,
    properties: Record<string, AiToolInputProperty>,
    required: string[]
): AiToolDefinition {
    return buildToolDefinition(id, 'exec', 'confirm', properties, required)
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

/** 写工具目标路径参数（write_file / create_page / apply_edit 共用；仅接受 wiki/ 下） */
const WRITE_PATH_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: 'editorUi.aiAgent.tools.common.writePathDescription',
    required: true,
    maxLength: 4_096
}

/** 写工具正文参数（可多行；上限 32 KiB） */
const WRITE_CONTENT_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: 'editorUi.aiAgent.tools.common.contentDescription',
    required: true,
    maxLength: AI_TOOL_WRITE_CONTENT_MAX_CHARS,
    allowMultiline: true
}

/* ============================================================================
 * 四、只读工具定义（Wave 1 首批 10 个）
 * ========================================================================== */

/**
 * 首批只读工具注册表（顺序即模型 tool 定义顺序 / 轨迹 UI 展示顺序）。
 *
 * 安全约束（执行器 `agent-tools.ts` 落实，测试守护）：
 * - 所有 path 参数只接受**工作区相对路径**；绝对路径/盘符/UNC/`..`/NUL 一律拒绝；
 * - 解析出的绝对路径必须位于主进程工作区根内 + 非符号链接 + realpath 不逃逸 +
 *   `security.isPathAllowed`（Path Guard 受信根）；
 * - `read_wiki_page` / `read_schema` / `list_tags` / `get_backlinks` / `read_raw` 复用
 *   MCP 只读实现（目录白名单：wiki/、raw/、工作区根 schema.md）；
 * - 不写盘、不执行命令、不访问网络。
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

/* ============================================================================
 * 五、写工具定义（Wave 2：wiki/ 内写操作，全部需 diff 审批）
 * ========================================================================== */

/**
 * 写工具注册表（permission='approval'，category='write'）。
 *
 * 审批矩阵约定（渲染层 `llm-ai-agent.ts` + `AiToolApprovalDialog.vue`）：
 * - `write_file` / `create_page` / `insert_generated`（wiki/ 目标）→ 审批通过后携带
 *   `approved: true` 调 `AI.EXECUTE_TOOL`，由主进程原子写入 wiki/；
 * - `apply_edit` / `insert_generated`（current-document 目标）→ 审批通过后由**渲染层
 *   Monaco 编辑事务**执行（可撤销），主进程不写盘。
 *
 * 安全约束（主进程落实）：
 * - 只接受 `wiki/` 下的工作区相对路径 + `.md/.markdown` 扩展名；
 * - `raw/` 永久只读（Path Guard + `assertWorkspaceWritable` 双重守卫）；
 * - 写入前快照旧内容（存在时）到 `~/.baizenotes/backups/ai-agent/`，原子写（临时文件 + rename）；
 * - 未携带 `approved: true` 时返回 `APPROVAL_REQUIRED`，不落盘。
 */
export const AI_WRITE_TOOLS: readonly AiToolDefinition[] = [
    writeTool(
        'write_file',
        {
            path: WRITE_PATH_PROPERTY,
            content: WRITE_CONTENT_PROPERTY
        },
        ['path', 'content']
    ),
    writeTool(
        'create_page',
        {
            path: WRITE_PATH_PROPERTY,
            title: {
                type: 'string',
                descriptionKey: 'editorUi.aiAgent.tools.create_page.titleDescription',
                maxLength: AI_TOOL_WRITE_TITLE_MAX_CHARS
            },
            content: WRITE_CONTENT_PROPERTY
        },
        ['path', 'content']
    ),
    writeTool(
        'apply_edit',
        {
            path: WRITE_PATH_PROPERTY,
            oldText: {
                type: 'string',
                descriptionKey: 'editorUi.aiAgent.tools.apply_edit.oldTextDescription',
                required: true,
                maxLength: AI_TOOL_WRITE_OLD_TEXT_MAX_CHARS,
                allowMultiline: true
            },
            newText: {
                type: 'string',
                descriptionKey: 'editorUi.aiAgent.tools.apply_edit.newTextDescription',
                required: true,
                maxLength: AI_TOOL_WRITE_CONTENT_MAX_CHARS,
                allowMultiline: true
            }
        },
        ['path', 'oldText', 'newText']
    ),
    writeTool(
        'insert_generated',
        {
            target: {
                type: 'string',
                descriptionKey: 'editorUi.aiAgent.tools.insert_generated.targetDescription',
                required: true,
                maxLength: 4_096
            },
            content: WRITE_CONTENT_PROPERTY,
            position: {
                type: 'string',
                descriptionKey: 'editorUi.aiAgent.tools.insert_generated.positionDescription',
                maxLength: 16
            }
        },
        ['target', 'content']
    )
]

/* ============================================================================
 * 六、执行类工具定义（Wave 2：用户可见终端内执行，需确认）
 * ========================================================================== */

/**
 * 执行类工具注册表（permission='confirm'，category='exec'）。
 *
 * 执行链路（渲染层 `ai-terminal-exec.ts`）：用户确认 → 打开右侧终端面板 →
 * 复用可见 pty 会话写入命令 → 累积 `TERMINAL.DATA` 输出（空闲 800ms / 总 30s）→
 * 截断 8 KiB 回填模型；**主进程不执行命令**（`AI.EXECUTE_TOOL` 对 exec 类返回
 * `EXEC_UNSUPPORTED_BY_MAIN`，仅作为「由渲染层终端链路处理」的标记）。
 */
export const AI_EXEC_TOOLS: readonly AiToolDefinition[] = [
    execTool(
        'run_terminal_command',
        {
            command: {
                type: 'string',
                descriptionKey: 'editorUi.aiAgent.tools.run_terminal_command.commandDescription',
                required: true,
                maxLength: AI_TOOL_EXEC_COMMAND_MAX_CHARS
            }
        },
        ['command']
    )
]

/* ============================================================================
 * 六点五、1.5.8 Wave 3：插件工具 / 渲染层文件工具 / MCP Client 常量
 * ========================================================================== */

/** 插件工具 i18n key 前缀（`editorUi.aiAgent.pluginFile.<camel>`） */
const PLUGIN_FILE_I18N_PREFIX = 'editorUi.aiAgent.pluginFile'

/**
 * 把 runner 元数据（`plugin-tool-runner.ts`）转为注册表条目。
 *
 * P0 纯计算工具全部是只读直通（category='read' / permission='auto'），
 * 名称/描述/入参描述 i18n key 由 runner 元数据唯一维护（模型描述与 UI 共用）。
 */
function pluginRunnerTool(definition: PluginToolRunnerDefinition): AiToolDefinition {
    return {
        id: definition.id as AiToolId,
        nameKey: definition.nameKey,
        descriptionKey: definition.descriptionKey,
        category: 'read',
        permission: 'auto',
        inputSchema: {
            type: 'object',
            properties: { ...definition.inputSchema.properties },
            required: [...definition.inputSchema.required]
        }
    }
}

/** P0 纯计算插件工具注册表（15 个；顺序即模型工具列表顺序 / 单测断言顺序） */
export const AI_PLUGIN_TOOLS: readonly AiToolDefinition[] = PLUGIN_TOOL_RUNNER_DEFINITIONS.map(
    (definition) => pluginRunnerTool(definition)
)

/** 构造插件文件工具定义（渲染层执行桥；缺省 category='write' / permission='approval'） */
function pluginFileTool(
    id: AiToolId,
    camelKey: string,
    properties: Record<string, AiToolInputProperty>,
    required: string[],
    options: { category?: AiToolCategory } = {}
): AiToolDefinition {
    return {
        id,
        nameKey: `${PLUGIN_FILE_I18N_PREFIX}.${camelKey}.name`,
        descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.${camelKey}.description`,
        category: options.category ?? 'write',
        permission: 'approval',
        inputSchema: { type: 'object', properties, required }
    }
}

/** 工作区相对路径入参（P1 文件工具输入/输出路径共用） */
const FILE_INPUT_PATH_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.pathDescription`,
    required: true,
    maxLength: 4_096
}

/** 工作区相对输出路径入参（输出必须在工作区内且禁止写入 raw/） */
const FILE_OUTPUT_PATH_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.outputPathDescription`,
    required: true,
    maxLength: 4_096
}

/** 密码/口令入参（仅用于审批前加密；主进程审计日志永不记录） */
const FILE_PASSPHRASE_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.passphraseDescription`,
    required: true,
    maxLength: 256
}

/** 输出格式入参（png / jpeg / webp） */
const FILE_IMAGE_FORMAT_PROPERTY: AiToolInputProperty = {
    type: 'string',
    descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.imageFormatDescription`,
    maxLength: 16
}

/**
 * P1 文件工具注册表（5 个，模型可见；渲染层执行桥执行，需审批）。
 *
 * 执行链路：Agent Loop 审批（显示输入/输出路径）→ 渲染层 `ai-plugin-file-tools.ts`
 * 读取（主进程隐藏只读桥 `plugin-file.read`）→ 浏览器能力处理（WebCrypto / canvas /
 * pdfjs-dist）→ 主进程隐藏写入桥 `plugin-file.write` 原子写盘（工作区内 + raw/ 禁止）。
 *
 * 1.5.8 Wave 4b 新增 `plugin-file.pdf-extract`：只读 PDF（不写盘），但仍需审批
 * （PDF 文本会回填给模型，审批显示输入路径；category=read / permission=approval）。
 */
export const AI_PLUGIN_FILE_TOOLS: readonly AiToolDefinition[] = [
    pluginFileTool(
        'plugin-file.encrypt',
        'encrypt',
        {
            path: FILE_INPUT_PATH_PROPERTY,
            outputPath: FILE_OUTPUT_PATH_PROPERTY,
            passphrase: FILE_PASSPHRASE_PROPERTY
        },
        ['path', 'outputPath', 'passphrase']
    ),
    pluginFileTool(
        'plugin-file.decrypt',
        'decrypt',
        {
            path: FILE_INPUT_PATH_PROPERTY,
            outputPath: FILE_OUTPUT_PATH_PROPERTY,
            passphrase: FILE_PASSPHRASE_PROPERTY
        },
        ['path', 'outputPath', 'passphrase']
    ),
    pluginFileTool(
        'plugin-file.image-compress',
        'imageCompress',
        {
            path: FILE_INPUT_PATH_PROPERTY,
            outputPath: FILE_OUTPUT_PATH_PROPERTY,
            quality: {
                type: 'number',
                descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.qualityDescription`
            },
            maxWidth: {
                type: 'number',
                descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.maxWidthDescription`
            }
        },
        ['path', 'outputPath']
    ),
    pluginFileTool(
        'plugin-file.image-convert',
        'imageConvert',
        {
            path: FILE_INPUT_PATH_PROPERTY,
            outputPath: FILE_OUTPUT_PATH_PROPERTY,
            format: FILE_IMAGE_FORMAT_PROPERTY,
            quality: {
                type: 'number',
                descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.qualityDescription`
            }
        },
        ['path', 'outputPath', 'format']
    ),
    pluginFileTool(
        'plugin-file.pdf-extract',
        'pdfExtract',
        {
            path: FILE_INPUT_PATH_PROPERTY,
            /** 最多提取页数（1~200；缺省 50） */
            maxPages: {
                type: 'number',
                descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.pdfMaxPagesDescription`
            }
        },
        ['path'],
        { category: 'read' }
    )
]

/**
 * 渲染层 P1 文件桥的隐藏底层工具（`hidden: true`，不出现在模型工具列表）。
 *
 * 仅由渲染层执行桥通过 `AI.EXECUTE_TOOL` 调用：
 * - `plugin-file.read`：读工作区文件（base64 + mime + bytes；Path Guard + 扩展名白名单 + 大小上限）；
 * - `plugin-file.write`：原子写工作区文件（Path Guard + 工作区根内 + raw/ 禁止 + 扩展名白名单）。
 */
export const AI_PLUGIN_FILE_BRIDGE_TOOLS: readonly AiToolDefinition[] = [
    {
        id: 'plugin-file.read',
        nameKey: `${PLUGIN_FILE_I18N_PREFIX}.bridgeRead.name`,
        descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.bridgeRead.description`,
        category: 'read',
        permission: 'auto',
        hidden: true,
        inputSchema: {
            type: 'object',
            properties: {
                path: FILE_INPUT_PATH_PROPERTY
            },
            required: ['path']
        }
    },
    {
        id: 'plugin-file.write',
        nameKey: `${PLUGIN_FILE_I18N_PREFIX}.bridgeWrite.name`,
        descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.bridgeWrite.description`,
        category: 'write',
        permission: 'approval',
        hidden: true,
        inputSchema: {
            type: 'object',
            properties: {
                path: FILE_OUTPUT_PATH_PROPERTY,
                dataBase64: {
                    type: 'string',
                    descriptionKey: `${PLUGIN_FILE_I18N_PREFIX}.common.dataBase64Description`,
                    required: true,
                    maxLength: 16 * 1024 * 1024
                }
            },
            required: ['path', 'dataBase64']
        }
    }
]

/** 全部已登记工具（模型可见：只读 10 + 插件 P0 15 + 写 4 + 执行 1 + 插件文件 5 = 35） */
export const AI_TOOL_DEFINITIONS: readonly AiToolDefinition[] = [
    ...AI_READ_TOOLS,
    ...AI_PLUGIN_TOOLS,
    ...AI_WRITE_TOOLS,
    ...AI_EXEC_TOOLS,
    ...AI_PLUGIN_FILE_TOOLS
]

/** 全部已登记工具（含隐藏桥工具；仅主进程执行器/查询函数使用，禁止发给模型） */
export const AI_ALL_TOOL_DEFINITIONS: readonly AiToolDefinition[] = [
    ...AI_TOOL_DEFINITIONS,
    ...AI_PLUGIN_FILE_BRIDGE_TOOLS
]

/** 只读工具数量（轨迹/测试断言共用；保持 Wave 1 语义不变 = 内置只读 10 个） */
export const AI_TOOL_COUNT = AI_READ_TOOLS.length

/** 插件 P0 纯计算工具数量 */
export const AI_PLUGIN_TOOL_COUNT = AI_PLUGIN_TOOLS.length

/** 插件 P1 文件工具数量（模型可见） */
export const AI_PLUGIN_FILE_TOOL_COUNT = AI_PLUGIN_FILE_TOOLS.length

/** 全部模型可见工具数量（Wave 4b = 35） */
export const AI_TOOL_TOTAL_COUNT = AI_TOOL_DEFINITIONS.length

/* ============================================================================
 * 六点六、MCP Client（REQ-AG-05）常量与工具 id 约定
 * ========================================================================== */

/** MCP 动态工具 id 前缀（`mcp:<serverId>:<toolName>`） */
export const AI_MCP_TOOL_ID_PREFIX = 'mcp:'

/** MCP 服务器 id 形态（小写字母/数字/下划线/连字符，1~64；由主进程生成/校验） */
export const AI_MCP_SERVER_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** MCP 工具名形态（服务器 `tools/list` 返回名；不允许冒号/空白，1~128） */
export const AI_MCP_TOOL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/

/**
 * MCP Client 配置与传输上限（shared 唯一真源；主进程校验、渲染层表单提示共用）。
 *
 * 环境变量值不落日志、不在 UI 明文回显（仅展示键名），配置结构见
 * `shared/types/ipc.ts` 的 `McpClientServerConfig`。
 */
export const AI_MCP_CLIENT_LIMITS = {
    /** 服务器数量上限 */
    maxServers: 20,
    /** 服务器显示名最大字符数 */
    maxNameChars: 80,
    /** HTTP URL 最大字符数（仅 http/https） */
    maxUrlChars: 2_048,
    /** stdio 命令最大字符数（单条，不含参数） */
    maxCommandChars: 512,
    /** stdio 参数个数上限 / 单个参数字符数上限 */
    maxArgs: 20,
    maxArgChars: 256,
    /** 环境变量条数上限 / 键与值字符上限 */
    maxEnvItems: 20,
    maxEnvKeyChars: 128,
    maxEnvValueChars: 1_024,
    /** 单个服务器返回工具数量上限（超出截断，防恶意服务器刷工具列表） */
    maxToolsPerServer: 64,
    /** HTTP/stdio JSON-RPC 握手超时（initialize / tools/list） */
    initTimeoutMs: 15_000,
    /** 单次工具调用超时 */
    toolCallTimeoutMs: 60_000,
    /** stdio 单行/累计输出缓冲上限（超出丢弃并拒绝该请求） */
    stdioMaxBufferBytes: 64 * 1024,
    /** MCP 工具结果文本上限（8 KiB，超出截断并标记） */
    toolResultMaxBytes: 8 * 1024
} as const

/** 构造 MCP 动态工具 id（`mcp:<serverId>:<toolName>`） */
export function buildMcpAgentToolId(serverId: string, toolName: string): string {
    return `${AI_MCP_TOOL_ID_PREFIX}${serverId}:${toolName}`
}

/**
 * 解析 MCP 动态工具 id。
 *
 * @param toolId 工具 id（`mcp:<serverId>:<toolName>`）
 * @returns 合法返回 `{ serverId, toolName }`；否则 null
 */
export function parseMcpAgentToolId(
    toolId: unknown
): { serverId: string; toolName: string } | null {
    if (typeof toolId !== 'string' || !toolId.startsWith(AI_MCP_TOOL_ID_PREFIX)) {
        return null
    }
    const rest = toolId.slice(AI_MCP_TOOL_ID_PREFIX.length)
    const separatorIndex = rest.indexOf(':')
    if (separatorIndex <= 0 || separatorIndex === rest.length - 1) {
        return null
    }
    const serverId = rest.slice(0, separatorIndex)
    const toolName = rest.slice(separatorIndex + 1)
    if (!AI_MCP_SERVER_ID_PATTERN.test(serverId) || !AI_MCP_TOOL_NAME_PATTERN.test(toolName)) {
        return null
    }
    return { serverId, toolName }
}

/** 是否为合法形态的 MCP 动态工具 id */
export function isMcpAgentToolId(value: unknown): boolean {
    return parseMcpAgentToolId(value) !== null
}

/** 是否为插件工具 id（`plugin.` 或 `plugin-file.` 前缀） */
export function isPluginToolId(value: unknown): boolean {
    return (
        typeof value === 'string' &&
        (value.startsWith('plugin.') || value.startsWith('plugin-file.'))
    )
}

/* ============================================================================
 * 七、查询函数
 * ========================================================================== */

/**
 * 按 id 查询工具定义（含隐藏桥工具；未登记返回 undefined）。
 *
 * 注意：模型工具列表必须使用 {@link AI_TOOL_DEFINITIONS}（已排除 hidden 工具），
 * 本函数供执行器/校验器查找任意已登记工具。
 */
export function getAiToolById(id: unknown): AiToolDefinition | undefined {
    if (typeof id !== 'string' || id.length === 0) {
        return undefined
    }
    return AI_ALL_TOOL_DEFINITIONS.find((tool) => tool.id === id)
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

/** 是否为写工具（category=write 且 permission=approval，需要 diff 审批） */
export function isWriteApprovalTool(id: unknown): boolean {
    const tool = getAiToolById(id)
    return tool !== undefined && tool.category === 'write' && tool.permission === 'approval'
}

/** 是否为执行类工具（category=exec 且 permission=confirm，需要用户确认） */
export function isTerminalExecTool(id: unknown): boolean {
    const tool = getAiToolById(id)
    return tool !== undefined && tool.category === 'exec' && tool.permission === 'confirm'
}

/**
 * 是否为「只能由渲染层编辑器执行」的写工具（主进程不落盘）：
 * - `apply_edit`：替换编辑器当前文档片段（Monaco 编辑事务，可撤销）；
 * - `insert_generated` 且 target=current-document：插入到当前编辑文档。
 *
 * 说明：`insert_generated` 的 wiki/ 路径目标仍由主进程写盘，因此需要结合入参判断。
 */
export function isEditorOnlyWriteTool(id: unknown, input?: Record<string, unknown>): boolean {
    if (id === 'apply_edit') {
        return true
    }
    if (id !== 'insert_generated') {
        return false
    }
    const target = typeof input?.target === 'string' ? input.target.trim() : ''
    return target === AI_TOOL_CURRENT_DOCUMENT_TARGET
}

/** 取全部只读工具的 id 列表（主进程默认工具白名单 / 渲染层工具描述构造共用） */
export function getReadOnlyToolIds(): AiToolId[] {
    return AI_READ_TOOLS.map((tool) => tool.id)
}

/** 取全部写工具的 id 列表（审批矩阵/测试断言共用） */
export function getWriteToolIds(): AiToolId[] {
    return AI_WRITE_TOOLS.map((tool) => tool.id)
}

/** 取全部执行类工具的 id 列表 */
export function getExecToolIds(): AiToolId[] {
    return AI_EXEC_TOOLS.map((tool) => tool.id)
}

/** 取全部内置工具 id（模型工具描述构造/契约测试共用） */
export function getAllToolIds(): AiToolId[] {
    return AI_TOOL_DEFINITIONS.map((tool) => tool.id)
}

/* ============================================================================
 * 八、跨进程共享的纯内容拼装函数（主进程写盘与渲染层审批预览共用同一实现）
 * ========================================================================== */

/** front matter 分隔符（Markdown 文件头） */
const FRONT_MATTER_DELIMITER = '---'

/**
 * 判断内容是否已带 front matter（以 `---` 行开头）。
 *
 * @param content Markdown 正文
 */
export function hasFrontMatter(content: string): boolean {
    const normalized = content.replace(/\r\n/g, '\n')
    return normalized.startsWith(`${FRONT_MATTER_DELIMITER}\n`)
}

/**
 * 为 `create_page` 生成最终写入内容：标题非空且正文尚无 front matter 时，
 * 在正文前追加 `---\ntitle: <标题>\n---\n\n`。
 *
 * 纯函数（主进程执行器与渲染层审批预览共用，保证「预览内容 = 实际写入内容」）。
 *
 * @param title 页面标题（可空；空串 = 不注入）
 * @param content 模型给出的正文
 */
export function buildCreatePageContent(title: unknown, content: string): string {
    const normalizedTitle = typeof title === 'string' ? title.trim() : ''
    const body = typeof content === 'string' ? content : ''
    if (normalizedTitle.length === 0 || hasFrontMatter(body)) {
        return body
    }
    // 标题为单行字段（schema 已禁止控制字符），这里再做一次防御性清洗
    const safeTitle = normalizedTitle.replace(/[\r\n]+/g, ' ').trim()
    return `${FRONT_MATTER_DELIMITER}\ntitle: ${safeTitle}\n${FRONT_MATTER_DELIMITER}\n\n${body}`
}

/**
 * 为 `insert_generated`（wiki/ 目标）生成追加后的完整文件内容：
 * 目标末尾与插入内容之间保证恰好一个空行分隔，不破坏既有 front matter 与正文。
 *
 * 纯函数（主进程执行器与渲染层审批预览共用）。
 *
 * @param oldContent 目标现有内容（新建时为空串）
 * @param content 要插入的内容
 */
export function buildWikiAppendContent(oldContent: string, content: string): string {
    const base = typeof oldContent === 'string' ? oldContent : ''
    const addition = typeof content === 'string' ? content : ''
    if (base.length === 0) {
        return addition
    }
    const normalizedBase = base.replace(/\r\n/g, '\n').replace(/\s+$/, '')
    return `${normalizedBase}\n\n${addition}`
}

/** 归一化 `insert_generated` 的 position 入参（非法值回落 'end'） */
export function normalizeInsertPosition(value: unknown): AiToolInsertPosition {
    return value === 'cursor' ? 'cursor' : 'end'
}

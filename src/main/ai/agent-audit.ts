/**
 * 1.5.8 Wave 1：AI 工具调用审计日志（主进程，脱敏）
 *
 * ## 目的
 * 每次 `AI.EXECUTE_TOOL`（含失败）追加一行 JSON 到
 * `~/.baizenotes/logs/ai-agent-audit-YYYYMMDD.jsonl`（既有用户数据日志目录约定，
 * 与主进程 logger 的 `~/.baizenotes/logs` 一致；不写工作区、不新增配置）。
 *
 * ## 脱敏口径（硬约束，测试守护）
 * 仅记录：时间 / toolId / 参数摘要 / 结果长度 / 是否成功 / 错误码 / 耗时。
 * **不记录**：文件内容、文档正文、选区文本、绝对路径全量、API Key、工具结果正文。
 * - 路径类参数只保留工作区相对路径（执行器只接受相对路径；绝对路径在入口即被拒绝）；
 * - 搜索关键词等自由文本截断到 64 字符（便于排查误用，不含完整笔记正文）；
 * - 失败只记录 `code`，不记录 error 文案（可能包含路径/系统信息）。
 *
 * ## 失败安全
 * 审计写入失败（磁盘满/权限变化/目录不可创建）只记 WARN，不影响工具执行结果，
 * 也不向渲染层抛异常（LOG-04 / LOG-08 的同口径降级）。
 */
import { promises as fs } from 'fs'
import * as path from 'path'
import { getUserDataPath } from '../utils/app/app-paths'
import { logger } from '../utils/logger'

/** 审计条目（JSONL 单行；字段只增不改，供 Wave 2「AI 操作历史」面板消费） */
export interface AiAgentAuditEntry {
    /** ISO 时间戳（本地时区展示由 UI 处理） */
    ts: string
    /** 工具 id（内置工具 id；未知工具也记录请求 id，便于发现误用） */
    toolId: string
    /** 是否执行成功 */
    ok: boolean
    /** 结果文本字节数（失败时为 0） */
    resultBytes: number
    /** 执行耗时（毫秒） */
    durationMs: number
    /** 参数摘要（仅可读白名单字段 + 截断；不含正文/绝对路径） */
    args: Record<string, string | number>
    /** 失败错误码（成功时缺省） */
    code?: string
    /* ---------- 1.5.8 Wave 2：写操作/回滚扩展（只增不改） ---------- */
    /** 写操作唯一 id（历史面板撤销键；只读工具缺省） */
    actionId?: string
    /** 写入目标（工作区相对路径，位于 wiki/ 下） */
    target?: string
    /** 实际写入字节数（UTF-8） */
    bytes?: number
    /** 写前快照文件绝对路径（新建文件无快照；仅日志内部使用，不回传渲染层） */
    snapshotPath?: string
    /** 是否新建文件（回滚 = 删除） */
    created?: boolean
    /** 回滚类条目的原操作 id（toolId = rollback_action 时使用） */
    rollbackOf?: string
}

/** 审计写入可注入依赖（单测注入临时目录/fs 替身，不触碰真实用户目录） */
export interface AiAgentAuditDeps {
    /** 日志目录（缺省 `~/.baizenotes/logs`） */
    logDir?: string
    /** 日期来源（文件名 YYYYMMDD；单测固定） */
    now?: () => Date
}

/** 参数摘要中允许出现的键（其余键不记录，避免未知字段夹带正文） */
const ARG_SUMMARY_KEYS: Readonly<Record<string, readonly string[]>> = {
    search_workspace: ['query', 'limit'],
    search_wiki: ['query', 'limit'],
    read_file: ['path', 'maxBytes'],
    list_dir: ['path'],
    read_wiki_page: ['path'],
    get_backlinks: ['path'],
    read_raw: ['path'],
    get_current_document: [],
    // 1.5.8 Wave 2：写工具只记录路径/位置/标题（content/oldText/newText 属正文，绝不记录）
    write_file: ['path'],
    create_page: ['path', 'title'],
    apply_edit: ['path'],
    insert_generated: ['target', 'position'],
    // 执行类工具：命令摘要截断到 64 字符（D2：命令可审计但不记录完整输出）
    run_terminal_command: ['command']
}

/** 摘要字符串最大长度（字符；超出以 … 结尾） */
const ARG_SUMMARY_MAX_CHARS = 64

/** 日期 → YYYYMMDD（本地时区；与文件名约定一致） */
function formatAuditDate(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}${month}${day}`
}

/** 审计日志文件名：`ai-agent-audit-YYYYMMDD.jsonl` */
export function buildAiAgentAuditFileName(date: Date): string {
    return `ai-agent-audit-${formatAuditDate(date)}.jsonl`
}

/** 清洗摘要文本：去控制字符/换行 + 截断（不记录完整正文） */
function sanitizeArgValue(value: string): string {
    let cleaned = ''
    for (let index = 0; index < value.length; index += 1) {
        const code = value.charCodeAt(index)
        cleaned += code <= 0x1f || code === 0x7f ? ' ' : value[index]
    }
    cleaned = cleaned.replace(/\s+/g, ' ').trim()
    return cleaned.length > ARG_SUMMARY_MAX_CHARS
        ? `${cleaned.slice(0, ARG_SUMMARY_MAX_CHARS)}…`
        : cleaned
}

/**
 * 路径类参数摘要：只保留工作区相对路径；绝对路径仅保留文件名（不记录用户目录结构）。
 *
 * 执行器本身只接受相对路径（绝对路径在入口即被拒绝），这里做防御性降级，
 * 保证审计日志即使收到异常输入也不会写入绝对路径全量。
 */
function sanitizePathSummary(value: string): string {
    const normalized = value.replace(/\\/g, '/')
    const isAbsolute =
        normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.startsWith('//')
    const display = isAbsolute ? (normalized.split('/').pop() ?? '') : normalized
    return sanitizeArgValue(display)
}

/**
 * 构造参数摘要（只保留白名单键 + 标量值截断）。
 *
 * @param toolId 工具 id
 * @param rawInput 原始入参（类型未知）
 */
export function summarizeAiToolArguments(
    toolId: string,
    rawInput: unknown
): Record<string, string | number> {
    const allowedKeys = ARG_SUMMARY_KEYS[toolId] ?? []
    if (allowedKeys.length === 0 || rawInput === null || typeof rawInput !== 'object') {
        return {}
    }
    const record = rawInput as Record<string, unknown>
    const summary: Record<string, string | number> = {}
    for (const key of allowedKeys) {
        const value = record[key]
        if (typeof value === 'string') {
            summary[key] =
                key === 'path' || key === 'target'
                    ? sanitizePathSummary(value)
                    : sanitizeArgValue(value)
        } else if (typeof value === 'number' && Number.isFinite(value)) {
            summary[key] = value
        }
    }
    return summary
}

/** 默认审计日志目录（`~/.baizenotes/logs`；生产路径，单测注入 logDir 覆盖） */
export function getDefaultAiAgentLogDir(): string {
    return path.join(getUserDataPath(), 'logs')
}

/**
 * 追加一条 AI 工具调用审计日志（失败安全：任何异常只记 WARN，不抛出）。
 *
 * @param entry 审计条目
 * @param deps 可注入依赖（日志目录/时间源）
 * @returns 写入成功返回 true；失败返回 false（调用方无需处理）
 */
export async function appendAiAgentAuditLog(
    entry: AiAgentAuditEntry,
    deps: AiAgentAuditDeps = {}
): Promise<boolean> {
    try {
        const now = deps.now ? deps.now() : new Date()
        const logDir = deps.logDir ?? getDefaultAiAgentLogDir()
        await fs.mkdir(logDir, { recursive: true })
        const filePath = path.join(logDir, buildAiAgentAuditFileName(now))
        await fs.appendFile(filePath, `${JSON.stringify(entry)}\n`, 'utf8')
        return true
    } catch (error) {
        logger.warn('[AI Agent] 写入工具调用审计日志失败（不影响工具执行）：', error)
        return false
    }
}

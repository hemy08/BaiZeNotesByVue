/**
 * 1.5.7 新功能：本地 AI 代理自动检测（AI 助手配置「MCP」页「本地代理」区的真实检测）
 *
 * ## 功能
 * 检测本机是否安装以下 8 个 AI CLI 代理并尽力解析版本，结果回填渲染层卡片：
 * Claude Code / Codex / GitHub Copilot / OpenCode / Pi / Antigravity CLI / Kiro / Hermes Agent。
 *
 * ## 检测链路（只执行固定命令表，渲染层输入不参与任何命令拼接）
 * 1. **安装检测**：Windows 执行 `where <cmd>`、POSIX 执行 `which <cmd>`（`windowsHide`、
 *    4s 超时、64 KiB 输出上限）。命令名来自本文件常量表 `LOCAL_AGENT_DEFINITIONS`，
 *    渲染层无法传入命令/路径（IPC 通道为无参 invoke）；
 * 2. **版本检测**：安装命中后执行 `<cmd> <versionArg>`（多数 CLI 为 `--version`，个别为
 *    `-v`，逐项在表内配置）；成功时解析「semver 形态」版本号，解析不到则回退首个非空行
 *    （截断到 120 字符）；失败/超时 → 版本未知但**仍判定为已安装**（并在 `error` 字段
 *    给出可读原因，供 UI 提示「已安装 · 版本未知」）；
 * 3. **逐项独立容错**：单个代理的检测异常/超时只影响自己（`installed=false` + `error`），
 *    其余代理结果不受影响；`detectLocalAgents` 本身永不 reject；
 * 4. **不做结果缓存**：每次用户点击「检测本地代理」都真实扫描（简单可靠；检测耗时由并发
 *    + 4s 超时上限保证，避免旧的 TTL 缓存导致安装状态变化后无法及时刷新）。
 *
 * ## 安全与日志（SEC-16 / LOG-08）
 * - 命令字符串只由常量表生成（`where` / `which` + 固定命令名 + 固定版本参数），
 *   不接受渲染层输入，也不使用 shell 拼接用户可控内容；
 * - `child_process.exec` 固定 `timeout=4s` / `maxBuffer=64 KiB` / `windowsHide=true`；
 * - 日志只记录代理 id、installed、版本（缺失/失败/未知）——**不记录完整路径列表**、
 *   不记录命令原始输出（路径可能包含用户名等本机信息）。
 *
 * ## 可测试性（CFG-12 同款口径）
 * `execImpl` / `platform` 显式注入：单测不执行真实命令、不依赖宿主是否安装任何 CLI；
 * 生产缺省走 `child_process.exec` 与 `process.platform`。
 */
import { exec as nodeExec } from 'child_process'
import type { LocalAgentDetection, LocalAgentId } from '../../shared/types/ai'
import { logger } from '../utils/logger'
import { sanitizeErrorMessage } from './errors'

/** 单个代理的检测定义（命令名/版本参数集中维护，新增代理只改这张表 + shared 的 id 联合） */
export interface LocalAgentDefinition {
    /** 稳定代理 id（与 shared/types/ai.ts 的 LocalAgentId 联合一致） */
    id: LocalAgentId
    /** 品牌 / 产品显示名（按 I18N-15 不翻译；渲染层卡片同源展示） */
    name: string
    /**
     * 候选命令名（按顺序检测，PATH 中任一命中即视为已安装）。
     * 命令名不确定的代理（Pi / Antigravity CLI / Kiro / Hermes Agent）在此集中配置候选，
     * 后续随上游 CLI 实际命令名调整时只动本表。
     */
    commands: readonly string[]
    /** 版本参数（多数 CLI 为 `--version`；若某 CLI 仅支持 `-v` 在此改为 `-v`） */
    versionArg: string
    /** 安装检测说明（维护/测试用：说明该代理以什么命令判定已安装，不返回渲染层） */
    installHint: string
}

/**
 * 本地代理检测表（唯一真源：命令名 / 版本参数 / 安装检测说明）。
 *
 * 命令名依据（首次接入按主流 CLI 命令，无法确认的给出多个候选，便于后续调整）：
 * - Claude Code：`claude`（Anthropic 官方 CLI）；
 * - Codex：`codex`（OpenAI Codex CLI）；
 * - GitHub Copilot：`copilot`（GitHub Copilot CLI 主命令），兼容历史命令 `github-copilot`；
 * - OpenCode：`opencode`；
 * - Pi：`pi`（命令名待上游确认，命中失败不影响其他项）；
 * - Antigravity CLI：`antigravity` / `antigravity-cli`（上游命令名未定，双候选）；
 * - Kiro：`kiro` / `kiro-cli`（Kiro CLI 常见调用形式，双候选）；
 * - Hermes Agent：`hermes` / `hermes-agent`（双候选）。
 */
export const LOCAL_AGENT_DEFINITIONS: readonly LocalAgentDefinition[] = [
    {
        id: 'claude-code',
        name: 'Claude Code',
        commands: ['claude'],
        versionArg: '--version',
        installHint: 'PATH 中的 claude 命令（Anthropic Claude Code CLI）'
    },
    {
        id: 'codex',
        name: 'Codex',
        commands: ['codex'],
        versionArg: '--version',
        installHint: 'PATH 中的 codex 命令（OpenAI Codex CLI）'
    },
    {
        id: 'github-copilot',
        name: 'GitHub Copilot',
        commands: ['copilot', 'github-copilot'],
        versionArg: '--version',
        installHint: 'PATH 中的 copilot（GitHub Copilot CLI）或历史命令 github-copilot'
    },
    {
        id: 'opencode',
        name: 'OpenCode',
        commands: ['opencode'],
        versionArg: '--version',
        installHint: 'PATH 中的 opencode 命令（OpenCode CLI）'
    },
    {
        id: 'pi',
        name: 'Pi',
        commands: ['pi'],
        versionArg: '--version',
        installHint: 'PATH 中的 pi 命令（命令名待上游 CLI 确认）'
    },
    {
        id: 'antigravity-cli',
        name: 'Antigravity CLI',
        commands: ['antigravity', 'antigravity-cli'],
        versionArg: '--version',
        installHint: 'PATH 中的 antigravity / antigravity-cli（上游命令名未定，双候选）'
    },
    {
        id: 'kiro',
        name: 'Kiro',
        commands: ['kiro', 'kiro-cli'],
        versionArg: '--version',
        installHint: 'PATH 中的 kiro / kiro-cli（Kiro CLI）'
    },
    {
        id: 'hermes-agent',
        name: 'Hermes Agent',
        commands: ['hermes', 'hermes-agent'],
        versionArg: '--version',
        installHint: 'PATH 中的 hermes / hermes-agent（命令名待上游确认，双候选）'
    }
] as const

/** 安装检测超时（3~5s 口径取 4s；超时按「检测失败」返回，不阻塞其他代理） */
export const LOCAL_AGENT_INSTALL_TIMEOUT_MS = 4000
/** 版本检测超时（同 4s；超时按「已安装但版本未知」处理） */
export const LOCAL_AGENT_VERSION_TIMEOUT_MS = 4000
/** 单次命令输出缓冲上限（where/which 输出只有路径行；版本输出也远小于该值） */
export const LOCAL_AGENT_EXEC_MAX_BUFFER_BYTES = 64 * 1024
/** 版本文本最大字符数（防御异常 CLI 输出超长文本撑破 UI） */
export const LOCAL_AGENT_VERSION_MAX_CHARS = 120
/** 安装路径最大字符数（防御异常输出；正常路径远小于该值） */
export const LOCAL_AGENT_PATH_MAX_CHARS = 512

/** 命令执行错误的最小结构（`child_process.exec` 回调 error 的子集；单测替身友好） */
export interface LocalAgentExecError extends Error {
    /** 退出码（数字）/ spawn 错误码（字符串，如 ENOENT）/ 超时终止时为 null */
    code?: number | string | null
    /** 超时被终止时为 true */
    killed?: boolean
    /** 终止信号（超时时通常为 SIGTERM） */
    signal?: string | null
}

/** 命令执行选项（固定安全默认值：超时 / 缓冲上限 / 隐藏窗口） */
export interface LocalAgentExecOptions {
    timeout: number
    maxBuffer: number
    windowsHide: boolean
}

/** `child_process.exec` 的最小可注入签名（单测不执行真实命令） */
export type LocalAgentExecLike = (
    command: string,
    options: LocalAgentExecOptions,
    callback: (error: LocalAgentExecError | null, stdout: string, stderr: string) => void
) => unknown

/** 检测服务依赖（全部可注入；模块内无全局可变状态） */
export interface LocalAgentDetectDeps {
    /** 命令执行实现（缺省 `child_process.exec`；单测注入替身） */
    execImpl?: LocalAgentExecLike
    /** 平台标识（缺省 `process.platform`；单测注入以覆盖 Windows / POSIX 两条命令分支） */
    platform?: NodeJS.Platform
}

/** 单次命令执行结果（不抛异常；失败信息放在 error 内） */
interface LocalAgentExecOutcome {
    /** 命令是否以退出码 0 结束 */
    ok: boolean
    stdout: string
    stderr: string
    error: LocalAgentExecError | null
}

/** 默认命令执行实现（生产：Node child_process.exec；shell 默认启用） */
function defaultCommandExec(
    command: string,
    options: LocalAgentExecOptions,
    callback: (error: LocalAgentExecError | null, stdout: string, stderr: string) => void
): void {
    nodeExec(
        command,
        {
            timeout: options.timeout,
            maxBuffer: options.maxBuffer,
            windowsHide: options.windowsHide
        },
        (error, stdout, stderr) => {
            callback(
                error as LocalAgentExecError | null,
                typeof stdout === 'string' ? stdout : String(stdout ?? ''),
                typeof stderr === 'string' ? stderr : String(stderr ?? '')
            )
        }
    )
}

/** 构造同步异常替身（exec 同步抛出时统一成 LocalAgentExecError 形态） */
function toExecError(error: unknown): LocalAgentExecError {
    if (error instanceof Error) {
        return error as LocalAgentExecError
    }
    const wrapped = new Error(sanitizeErrorMessage(error))
    wrapped.name = 'LocalAgentExecError'
    return wrapped
}

/**
 * 执行一条命令并等待回调（`child_process.exec` 的 Promise 化）。
 *
 * - 回调只结算一次（防御异常实现重复回调）；exec 同步抛出时转为失败结果，不向上抛；
 * - 不在此做超时兜底：Node `exec` 的 `timeout` 会终止子进程并回调（`killed=true`），
 *   注入的测试替身同样按该约定返回错误。
 */
function runCommand(
    command: string,
    options: LocalAgentExecOptions,
    execImpl: LocalAgentExecLike
): Promise<LocalAgentExecOutcome> {
    return new Promise((resolve) => {
        let settled = false
        const finish = (outcome: LocalAgentExecOutcome): void => {
            if (settled) {
                return
            }
            settled = true
            resolve(outcome)
        }
        try {
            execImpl(command, options, (error, stdout, stderr) => {
                finish({
                    ok: error === null,
                    stdout: typeof stdout === 'string' ? stdout : String(stdout ?? ''),
                    stderr: typeof stderr === 'string' ? stderr : String(stderr ?? ''),
                    error: error ?? null
                })
            })
        } catch (error) {
            finish({ ok: false, stdout: '', stderr: '', error: toExecError(error) })
        }
    })
}

/** 安装检测命令（平台固定 where / which + 常量表命令名，不接受外部输入） */
function buildInstallCommand(command: string, platform: NodeJS.Platform): string {
    const locator = platform === 'win32' ? 'where' : 'which'
    return `${locator} ${command}`
}

/** 版本检测命令（固定命令名 + 表内版本参数） */
function buildVersionCommand(command: string, versionArg: string): string {
    return `${command} ${versionArg}`
}

/** 是否属于「命令未找到」的正常非安装信号（where/which 失败退出码 1） */
function isCommandNotFound(error: LocalAgentExecError | null): boolean {
    if (error === null || error.killed === true) {
        return false
    }
    return error.code === 1
}

/**
 * 解析安装检测输出中的可执行文件路径（where/which 可能多行，取首个非空行）。
 *
 * @returns 去掉首尾空白与包裹引号后的路径；无有效输出时返回 undefined
 */
function parseInstalledPath(stdout: string): string | undefined {
    for (const line of stdout.split(/\r?\n/)) {
        const trimmed = line.trim().replace(/^"(.*)"$/, '$1')
        if (trimmed.length > 0) {
            return trimmed.slice(0, LOCAL_AGENT_PATH_MAX_CHARS)
        }
    }
    return undefined
}

/** semver 形态版本号（`1.2` / `1.2.3` / `1.2.3-beta.1`；避免误匹配年份等裸数字） */
const VERSION_PATTERN = /\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?/

/**
 * 从版本命令输出中提取版本文本。
 *
 * 优先取 semver 形态版本号（如 `2.1.0 (Claude Code)` → `2.1.0`）；解析不到时回退首个
 * 非空行（截断到 120 字符，供 UI 原样展示），避免「命令成功但版本未知」时丢失可用信息。
 *
 * @param stdout 版本命令 stdout
 * @param stderr 版本命令 stderr（部分 CLI 把版本打到 stderr）
 */
export function parseLocalAgentVersion(stdout: string, stderr: string): string | undefined {
    const combined = `${stdout}\n${stderr}`.trim()
    if (combined.length === 0) {
        return undefined
    }
    const match = VERSION_PATTERN.exec(combined)
    if (match !== null) {
        // CLI 输出是不可信外部文本：清洗控制字符/折叠空白后再返回渲染层（UI 文本插值展示）
        return sanitizeErrorMessage(match[0]).slice(0, LOCAL_AGENT_VERSION_MAX_CHARS)
    }
    const firstLine = combined
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0)
    if (firstLine === undefined) {
        return undefined
    }
    return sanitizeErrorMessage(firstLine).slice(0, LOCAL_AGENT_VERSION_MAX_CHARS)
}

/** 描述命令失败原因（可读中文；不含命令原文/输出，防泄漏本机信息） */
function describeCommandFailure(error: LocalAgentExecError | null, phase: '安装' | '版本'): string {
    if (error === null) {
        return `${phase}检测失败`
    }
    if (error.killed === true || error.signal === 'SIGTERM' || error.signal === 'SIGKILL') {
        return `${phase}检测超时（>${Math.round(LOCAL_AGENT_INSTALL_TIMEOUT_MS / 1000)}s），已终止`
    }
    if (typeof error.code === 'number') {
        return `${phase}检测失败（退出码 ${error.code}）`
    }
    if (typeof error.code === 'string' && error.code.length > 0) {
        return `${phase}检测失败（${error.code}）`
    }
    return `${phase}检测失败`
}

/** 单个代理的检测上下文（平台 + 命令执行实现） */
interface DetectContext {
    platform: NodeJS.Platform
    execImpl: LocalAgentExecLike
}

/** 检测单个代理的版本（安装已命中；失败返回 undefined 版本 + 可读原因，不改变已安装判定） */
async function detectAgentVersion(
    definition: LocalAgentDefinition,
    command: string,
    context: DetectContext
): Promise<{ version?: string; error?: string }> {
    const outcome = await runCommand(
        buildVersionCommand(command, definition.versionArg),
        {
            timeout: LOCAL_AGENT_VERSION_TIMEOUT_MS,
            maxBuffer: LOCAL_AGENT_EXEC_MAX_BUFFER_BYTES,
            windowsHide: true
        },
        context.execImpl
    )
    if (!outcome.ok) {
        return { error: describeCommandFailure(outcome.error, '版本') }
    }
    const version = parseLocalAgentVersion(outcome.stdout, outcome.stderr)
    return version === undefined ? {} : { version }
}

/**
 * 检测单个代理（逐项独立容错：任何异常都收敛为 `installed=false` + `error`，永不 reject）。
 *
 * 候选命令按表内顺序尝试：某候选「未找到」（where/which 退出码 1）→ 尝试下一个；
 * 某候选检测命令本身失败（超时/异常）→ 记录可读原因后继续尝试下一个候选；
 * 全部候选都未命中 → `installed=false`（有失败原因时附带 error）。
 */
async function detectLocalAgent(
    definition: LocalAgentDefinition,
    context: DetectContext
): Promise<LocalAgentDetection> {
    try {
        let lastError: string | undefined
        for (const command of definition.commands) {
            const install = await runCommand(
                buildInstallCommand(command, context.platform),
                {
                    timeout: LOCAL_AGENT_INSTALL_TIMEOUT_MS,
                    maxBuffer: LOCAL_AGENT_EXEC_MAX_BUFFER_BYTES,
                    windowsHide: true
                },
                context.execImpl
            )
            if (install.ok) {
                const path = parseInstalledPath(install.stdout)
                if (path === undefined) {
                    // 命令成功却没有路径（异常环境）：按检测失败处理并继续尝试候选命令
                    lastError = '安装检测未返回可执行文件路径'
                    continue
                }
                const versionResult = await detectAgentVersion(definition, command, context)
                return {
                    id: definition.id,
                    name: definition.name,
                    installed: true,
                    path,
                    ...(versionResult.version !== undefined
                        ? { version: versionResult.version }
                        : {}),
                    ...(versionResult.error !== undefined ? { error: versionResult.error } : {})
                }
            }
            if (isCommandNotFound(install.error)) {
                // 该候选命令不在 PATH：属于正常「未安装」信号，继续尝试下一个候选
                continue
            }
            lastError = describeCommandFailure(install.error, '安装')
        }
        return {
            id: definition.id,
            name: definition.name,
            installed: false,
            ...(lastError !== undefined ? { error: lastError } : {})
        }
    } catch (error) {
        // 防御：注入实现抛异常（非同步抛出，而是 Promise 链上抛出）→ 单项失败不污染其他项
        const reason = sanitizeErrorMessage(error)
        logger.warn(`[AI] 本地代理检测异常（agent=${definition.id}）：${reason}`)
        return {
            id: definition.id,
            name: definition.name,
            installed: false,
            error: `检测失败：${reason.length > 0 ? reason : '未知错误'}`
        }
    }
}

/**
 * 检测本机全部本地 AI 代理（`AI.DETECT_LOCAL_AGENTS` 的业务实现）。
 *
 * @param deps 可注入依赖（平台 + 命令执行实现；生产缺省 process.platform / child_process.exec）
 * @returns 与 `LOCAL_AGENT_DEFINITIONS` 同序的检测结果数组；**永不 reject**
 */
export async function detectLocalAgents(
    deps: LocalAgentDetectDeps = {}
): Promise<LocalAgentDetection[]> {
    const context: DetectContext = {
        platform: deps.platform ?? process.platform,
        execImpl: deps.execImpl ?? defaultCommandExec
    }
    // 并发检测 8 个代理（总耗时 ≈ 单项最长耗时：安装 4s + 版本 4s 上限），单项互不影响
    const results = await Promise.all(
        LOCAL_AGENT_DEFINITIONS.map((definition) => detectLocalAgent(definition, context))
    )
    // 日志只记录 id / installed / 版本（缺失/失败/未知），**不记录完整路径列表**
    const summary = results
        .map((result) => {
            if (!result.installed) {
                return `${result.id}=${result.error !== undefined ? 'failed' : 'missing'}`
            }
            return `${result.id}=${result.version !== undefined ? result.version : 'installed'}`
        })
        .join(', ')
    const installedCount = results.filter((result) => result.installed).length
    logger.info(`[AI] 本地代理检测完成：已安装 ${installedCount}/${results.length}（${summary}）`)
    return results
}

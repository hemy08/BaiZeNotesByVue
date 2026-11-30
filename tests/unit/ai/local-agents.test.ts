/**
 * 1.5.7 新功能：本地 AI 代理检测服务单测（`src/main/ai/local-agents.ts`）
 *
 * 覆盖点（对应用户需求与参考图 3）：
 * 1. 检测表：8 个代理、命令名集中为常量、版本参数/安装检测说明齐全；与 shared
 *    `LocalAgentId`、渲染层卡片表 `MCP_LOCAL_AGENTS` 三处同源（id/name/顺序一致）；
 * 2. 安装检测：Windows 执行 `where <cmd>`、POSIX 执行 `which <cmd>`（命令只来自固定表，
 *    不接受渲染层输入），超时 4s / 64 KiB 缓冲 / windowsHide=true；
 * 3. 版本检测：命中后执行 `<cmd> --version`，解析 semver 形态版本；多候选命令回退；
 * 4. 容错：全部安装 / 部分缺失 / 版本解析失败（已安装但版本未知）/ where 失败 / 超时 /
 *    exec 同步抛异常 / 安装成功但无路径 —— 单项失败不影响其他项，整体永不 reject；
 * 5. 日志脱敏：只记录 id/installed/版本，不记录完整路径列表，不记录命令原始输出。
 *
 * 说明：全部用注入的 exec 替身模拟命令执行（不执行真实命令、不依赖宿主是否装 CLI）；
 * 仅末尾一条「默认实现冒烟」用例走真实 `where`/`which`（只断言结构，不断言具体安装状态）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: mocks.logger }))

import {
    LOCAL_AGENT_DEFINITIONS,
    LOCAL_AGENT_EXEC_MAX_BUFFER_BYTES,
    LOCAL_AGENT_INSTALL_TIMEOUT_MS,
    LOCAL_AGENT_PATH_MAX_CHARS,
    LOCAL_AGENT_VERSION_MAX_CHARS,
    LOCAL_AGENT_VERSION_TIMEOUT_MS,
    detectLocalAgents,
    parseLocalAgentVersion,
    type LocalAgentExecError,
    type LocalAgentExecLike,
    type LocalAgentExecOptions
} from '../../../src/main/ai/local-agents'
import {
    MCP_LOCAL_AGENTS,
    MCP_LOCAL_AGENT_STATUS_LABEL_KEYS
} from '@renderer/components/dialogs/complex/system-setting/ai-assistant-mcp'

/** 单条命令的模拟返回 */
interface FakeCommandResponse {
    error?: LocalAgentExecError | null
    stdout?: string
    stderr?: string
}

/** 模拟命令执行的记录项（断言只执行固定命令表时使用） */
interface FakeExecCall {
    command: string
    options: LocalAgentExecOptions
}

/** 构造命令失败替身（可指定退出码 / 超时终止信号） */
function execError(overrides: Partial<LocalAgentExecError> = {}): LocalAgentExecError {
    const error = new Error('fake command failure') as LocalAgentExecError
    error.code = overrides.code ?? null
    error.killed = overrides.killed
    error.signal = overrides.signal
    return Object.assign(error, overrides)
}

/** 构造可注入 exec 替身（同步回调，记录全部调用命令与选项） */
function createFakeExec(handler: (command: string) => FakeCommandResponse): {
    execImpl: LocalAgentExecLike
    calls: FakeExecCall[]
} {
    const calls: FakeExecCall[] = []
    const execImpl: LocalAgentExecLike = (command, options, callback) => {
        calls.push({ command, options })
        const response = handler(command)
        callback(response.error ?? null, response.stdout ?? '', response.stderr ?? '')
        return undefined
    }
    return { execImpl, calls }
}

/** 各代理模拟版本输出（用于「全部安装」场景；含噪声文本验证 semver 解析） */
const FAKE_VERSION_OUTPUT: Record<string, string> = {
    claude: '2.1.0 (Claude Code)',
    codex: 'codex-cli 0.55.0',
    copilot: 'GitHub Copilot CLI 0.0.386',
    opencode: 'opencode 0.15.4',
    pi: 'pi 1.2.3',
    antigravity: 'antigravity 0.1.0',
    kiro: 'kiro-cli 1.0.0',
    hermes: 'hermes 0.2.0'
}

/** 模拟安装路径（Windows 风格；仅测试内部断言，不参与日志） */
function fakeInstallPath(command: string): string {
    return `C:\\fake\\bin\\${command}.cmd`
}

/** 全部安装场景的模拟处理器（where/which + --version 都成功） */
function installedHandler(command: string): FakeCommandResponse {
    const installMatch = /^(?:where|which)\s+(.+)$/.exec(command)
    if (installMatch) {
        const name = installMatch[1]
        if (FAKE_VERSION_OUTPUT[name] !== undefined) {
            return { stdout: `${fakeInstallPath(name)}\r\n` }
        }
        return { error: execError({ code: 1 }) }
    }
    const versionMatch = /^(.+) --version$/.exec(command)
    if (versionMatch && FAKE_VERSION_OUTPUT[versionMatch[1]] !== undefined) {
        return { stdout: `${FAKE_VERSION_OUTPUT[versionMatch[1]]}\n` }
    }
    return { error: execError({ code: 1 }) }
}

beforeEach(() => {
    vi.clearAllMocks()
})

/* ==================== 检测表（常量与三处同源） ==================== */

describe('LOCAL_AGENT_DEFINITIONS：检测表', () => {
    it('8 个代理按参考图顺序排列，命令名/版本参数/安装检测说明齐全', () => {
        expect(LOCAL_AGENT_DEFINITIONS).toHaveLength(8)
        expect(LOCAL_AGENT_DEFINITIONS.map((item) => item.id)).toEqual([
            'claude-code',
            'codex',
            'github-copilot',
            'opencode',
            'pi',
            'antigravity-cli',
            'kiro',
            'hermes-agent'
        ])
        for (const definition of LOCAL_AGENT_DEFINITIONS) {
            expect(definition.name.length).toBeGreaterThan(0)
            expect(definition.commands.length).toBeGreaterThan(0)
            expect(definition.versionArg.length).toBeGreaterThan(0)
            expect(definition.installHint.length).toBeGreaterThan(0)
            // 命令名只允许小写 kebab-case（后续维护时防止写入带空格/参数的非法值）
            for (const command of definition.commands) {
                expect(command).toMatch(/^[a-z][a-z0-9-]*$/)
            }
        }
    })

    it('主进程检测表 ↔ 渲染层卡片表 ↔ shared LocalAgentId 三处同源（id / name / 顺序）', () => {
        expect(MCP_LOCAL_AGENTS.map((agent) => agent.id)).toEqual(
            LOCAL_AGENT_DEFINITIONS.map((definition) => definition.id)
        )
        expect(MCP_LOCAL_AGENTS.map((agent) => agent.name)).toEqual(
            LOCAL_AGENT_DEFINITIONS.map((definition) => definition.name)
        )
        // 渲染层状态文案键覆盖全部检测状态（installed / missing / undetected / error）
        expect(Object.keys(MCP_LOCAL_AGENT_STATUS_LABEL_KEYS).sort()).toEqual([
            'error',
            'installed',
            'missing',
            'undetected'
        ])
    })

    it('固定安全口径：安装/版本检测超时 4s、输出缓冲 64 KiB', () => {
        expect(LOCAL_AGENT_INSTALL_TIMEOUT_MS).toBe(4000)
        expect(LOCAL_AGENT_VERSION_TIMEOUT_MS).toBe(4000)
        expect(LOCAL_AGENT_EXEC_MAX_BUFFER_BYTES).toBe(64 * 1024)
    })
})

/* ==================== 安装 / 版本检测 ==================== */

describe('detectLocalAgents：安装与版本检测', () => {
    it('全部安装（Windows）：where 命中后执行 --version，返回 installed + 解析版本 + 路径', async () => {
        const { execImpl, calls } = createFakeExec(installedHandler)
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })

        expect(results).toHaveLength(8)
        expect(results.map((result) => result.id)).toEqual(
            LOCAL_AGENT_DEFINITIONS.map((definition) => definition.id)
        )
        expect(results.every((result) => result.installed)).toBe(true)
        expect(results.map((result) => result.version)).toEqual([
            '2.1.0',
            '0.55.0',
            '0.0.386',
            '0.15.4',
            '1.2.3',
            '0.1.0',
            '1.0.0',
            '0.2.0'
        ])
        expect(results[0].path).toBe(fakeInstallPath('claude'))
        // 安装检测走 where（Windows）；版本检测：<cmd> --version；固定超时/缓冲/隐藏窗口
        expect(calls.some((call) => call.command === 'where claude')).toBe(true)
        expect(calls.some((call) => call.command === 'claude --version')).toBe(true)
        for (const call of calls) {
            expect(call.options.windowsHide).toBe(true)
            expect(call.options.maxBuffer).toBe(LOCAL_AGENT_EXEC_MAX_BUFFER_BYTES)
            expect([LOCAL_AGENT_INSTALL_TIMEOUT_MS, LOCAL_AGENT_VERSION_TIMEOUT_MS]).toContain(
                call.options.timeout
            )
        }
    })

    it('POSIX 平台使用 which（命令只来自固定表）', async () => {
        const { execImpl, calls } = createFakeExec(installedHandler)
        await detectLocalAgents({ execImpl, platform: 'linux' })
        expect(calls.some((call) => call.command === 'which claude')).toBe(true)
        expect(calls.some((call) => call.command.startsWith('where '))).toBe(false)
    })

    it('只执行固定命令表：全部命令形如「where/which <表内命令>」或「<表内命令> <表内版本参数>」', async () => {
        const { execImpl, calls } = createFakeExec(installedHandler)
        await detectLocalAgents({ execImpl, platform: 'win32' })

        const allowedCommands = new Set(
            LOCAL_AGENT_DEFINITIONS.flatMap((definition) => definition.commands)
        )
        for (const call of calls) {
            const installMatch = /^(where|which) ([a-z][a-z0-9-]*)$/.exec(call.command)
            if (installMatch) {
                expect(allowedCommands.has(installMatch[2])).toBe(true)
                continue
            }
            const versionMatch = /^([a-z][a-z0-9-]*) (.+)$/.exec(call.command)
            expect(versionMatch, `非法命令：${call.command}`).not.toBeNull()
            expect(allowedCommands.has(versionMatch![1])).toBe(true)
            expect(versionMatch![2]).toBe('--version')
        }
    })

    it('部分缺失：未安装项 installed=false 且无 error（确认缺失，而非检测失败）', async () => {
        const installedNames = new Set(['claude', 'codex'])
        const { execImpl } = createFakeExec((command) => {
            const installMatch = /^(?:where|which)\s+(.+)$/.exec(command)
            if (installMatch) {
                const name = installMatch[1]
                if (installedNames.has(name)) {
                    return { stdout: fakeInstallPath(name) }
                }
                return { error: execError({ code: 1 }) }
            }
            const versionMatch = /^(.+) --version$/.exec(command)
            if (versionMatch && installedNames.has(versionMatch[1])) {
                return { stdout: FAKE_VERSION_OUTPUT[versionMatch[1]] }
            }
            return { error: execError({ code: 1 }) }
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })

        expect(results.filter((result) => result.installed)).toHaveLength(2)
        const missing = results.filter((result) => !result.installed)
        expect(missing).toHaveLength(6)
        for (const item of missing) {
            expect(item.error).toBeUndefined()
        }
    })

    it('多候选命令：首个候选未命中时回退第二个候选（github-copilot / kiro / hermes 等）', async () => {
        const { execImpl, calls } = createFakeExec((command) => {
            if (command === 'where github-copilot') {
                return { stdout: 'C:\\fake\\bin\\github-copilot.cmd' }
            }
            if (command === 'github-copilot --version') {
                return { stdout: 'GitHub Copilot CLI 0.0.386' }
            }
            return { error: execError({ code: 1 }) }
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })

        // 先尝试 copilot（未命中），再尝试 github-copilot（命中）
        expect(calls.filter((call) => call.command === 'where copilot')).toHaveLength(1)
        const copilot = results.find((result) => result.id === 'github-copilot')
        expect(copilot).toMatchObject({
            installed: true,
            path: 'C:\\fake\\bin\\github-copilot.cmd',
            version: '0.0.386'
        })
    })

    it('版本解析失败：仍判定已安装（version 缺省 + error 提示「版本检测失败」），其他项不受影响', async () => {
        const { execImpl } = createFakeExec((command) => {
            const installMatch = /^(?:where|which)\s+(.+)$/.exec(command)
            if (installMatch) {
                return { stdout: fakeInstallPath(installMatch[1]) }
            }
            const versionMatch = /^(.+) --version$/.exec(command)
            if (versionMatch) {
                return versionMatch[1] === 'claude'
                    ? { error: execError({ code: 2 }) }
                    : { stdout: FAKE_VERSION_OUTPUT[versionMatch[1]] }
            }
            return { error: execError({ code: 1 }) }
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        const claude = results.find((result) => result.id === 'claude-code')
        expect(claude).toMatchObject({ installed: true })
        expect(claude?.version).toBeUndefined()
        expect(claude?.error).toContain('版本检测失败')
        expect(results.find((result) => result.id === 'codex')?.version).toBe('0.55.0')
    })

    it('版本检测超时：已安装但版本未知，error 提示超时', async () => {
        const { execImpl } = createFakeExec((command) => {
            const installMatch = /^(?:where|which)\s+(.+)$/.exec(command)
            if (installMatch) {
                return { stdout: fakeInstallPath(installMatch[1]) }
            }
            return { error: execError({ killed: true, signal: 'SIGTERM' }) }
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        expect(results.every((result) => result.installed)).toBe(true)
        for (const item of results) {
            expect(item.version).toBeUndefined()
            expect(item.error).toContain('版本检测超时')
        }
    })

    it('安装检测命令异常（非「未找到」退出码）：该项 installed=false + error，其他项正常', async () => {
        const { execImpl } = createFakeExec((command) => {
            if (command === 'where claude') {
                return { error: execError({ code: 'EACCES' }) }
            }
            return installedHandler(command)
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        const claude = results.find((result) => result.id === 'claude-code')
        expect(claude).toMatchObject({ installed: false })
        expect(claude?.error).toContain('安装检测失败')
        expect(results.filter((result) => result.installed)).toHaveLength(7)
    })

    it('安装检测超时：installed=false + error 提示超时（不阻塞其他代理）', async () => {
        const { execImpl } = createFakeExec((command) => {
            if (command === 'where codex') {
                return { error: execError({ killed: true, signal: 'SIGTERM' }) }
            }
            return installedHandler(command)
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        const codex = results.find((result) => result.id === 'codex')
        expect(codex).toMatchObject({ installed: false })
        expect(codex?.error).toContain('安装检测超时')
        expect(results.filter((result) => result.installed)).toHaveLength(7)
    })

    it('exec 同步抛异常：整体不 reject，该项按检测失败返回', async () => {
        const execImpl: LocalAgentExecLike = (command, _options, callback) => {
            if (command === 'where pi') {
                throw new Error('spawn failed')
            }
            const response = installedHandler(command)
            callback(response.error ?? null, response.stdout ?? '', response.stderr ?? '')
            return undefined
        }
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        expect(results).toHaveLength(8)
        const pi = results.find((result) => result.id === 'pi')
        expect(pi).toMatchObject({ installed: false })
        expect(pi?.error).toContain('安装检测失败')
        expect(results.filter((result) => result.installed)).toHaveLength(7)
    })

    it('安装成功但输出无路径：按检测失败处理，并继续尝试下一个候选命令', async () => {
        const { execImpl } = createFakeExec((command) => {
            if (command === 'where copilot') {
                return { stdout: '   \r\n' }
            }
            if (command === 'where github-copilot') {
                return { stdout: fakeInstallPath('github-copilot') }
            }
            if (command === 'github-copilot --version') {
                return { stdout: 'GitHub Copilot CLI 0.0.386' }
            }
            return { error: execError({ code: 1 }) }
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        expect(results.find((result) => result.id === 'github-copilot')).toMatchObject({
            installed: true,
            version: '0.0.386'
        })
    })

    it('全部未安装：8 项 installed=false 且无 error（首次使用最常见场景）', async () => {
        const { execImpl } = createFakeExec(() => ({ error: execError({ code: 1 }) }))
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        expect(results).toHaveLength(8)
        expect(results.every((result) => !result.installed)).toBe(true)
        expect(results.every((result) => result.error === undefined)).toBe(true)
    })
})

/* ==================== 输出解析纯函数 ==================== */

describe('parseLocalAgentVersion：版本输出解析', () => {
    it('优先提取 semver 形态版本号（忽略前后噪声 / v 前缀）', () => {
        expect(parseLocalAgentVersion('2.1.0 (Claude Code)', '')).toBe('2.1.0')
        expect(parseLocalAgentVersion('codex-cli 0.55.0', '')).toBe('0.55.0')
        expect(parseLocalAgentVersion('v1.2.3', '')).toBe('1.2.3')
        expect(parseLocalAgentVersion('', 'stderr 3.4.5')).toBe('3.4.5')
    })

    it('解析不到 semver 时回退首个非空行并截断到长度上限', () => {
        const longLine = 'x'.repeat(LOCAL_AGENT_VERSION_MAX_CHARS + 40)
        const parsed = parseLocalAgentVersion(`\n  ${longLine}\n`, '')
        expect(parsed).toBeDefined()
        expect(parsed!.length).toBe(LOCAL_AGENT_VERSION_MAX_CHARS)
        expect(parseLocalAgentVersion('  \n \r\n', '')).toBeUndefined()
    })
})

describe('安装路径解析（经 detectLocalAgents 间接覆盖）', () => {
    it('多行输出取首个非空行并去掉包裹引号，超长路径截断', async () => {
        const longPath = `"${'D'.repeat(LOCAL_AGENT_PATH_MAX_CHARS + 60)}"`
        const { execImpl } = createFakeExec((command) => {
            if (command === 'where claude') {
                return { stdout: `\r\n${longPath}\r\nC:\\second\\claude.cmd\r\n` }
            }
            if (command === 'claude --version') {
                return { stdout: '2.1.0' }
            }
            return { error: execError({ code: 1 }) }
        })
        const results = await detectLocalAgents({ execImpl, platform: 'win32' })
        const claude = results.find((result) => result.id === 'claude-code')
        expect(claude?.installed).toBe(true)
        // 首行去引号后取到 "D..."，截断到上限
        expect(claude?.path).toBe(longPath.slice(1, 1 + LOCAL_AGENT_PATH_MAX_CHARS))
    })
})

/* ==================== 日志脱敏 ==================== */

describe('detectLocalAgents：日志口径', () => {
    it('日志只记录代理 id / installed / 版本，不记录完整路径列表', async () => {
        const { execImpl } = createFakeExec(installedHandler)
        await detectLocalAgents({ execImpl, platform: 'win32' })

        const logged = [
            ...mocks.logger.info.mock.calls.map((call) => String(call[0] ?? '')),
            ...mocks.logger.warn.mock.calls.map((call) => String(call[0] ?? '')),
            ...mocks.logger.error.mock.calls.map((call) => String(call[0] ?? ''))
        ]
        expect(logged.length).toBeGreaterThan(0)
        const joined = logged.join('\n')
        // 记录 id 与版本
        expect(joined).toContain('claude-code')
        expect(joined).toContain('2.1.0')
        // 不记录完整路径列表
        expect(joined).not.toContain(fakeInstallPath('claude'))
        expect(joined).not.toContain('C:\\fake\\bin')
    })
})

/* ==================== 默认实现冒烟（真实 where/which，只断言结构） ==================== */

describe('detectLocalAgents：默认实现冒烟', () => {
    it('不注入 exec 时返回稳定结构（只断言 8 项与字段类型，不断言具体安装状态）', async () => {
        const results = await detectLocalAgents()
        expect(results).toHaveLength(8)
        for (const item of results) {
            expect(typeof item.id).toBe('string')
            expect(typeof item.name).toBe('string')
            expect(typeof item.installed).toBe('boolean')
            if (item.version !== undefined) {
                expect(typeof item.version).toBe('string')
            }
            if (item.error !== undefined) {
                expect(typeof item.error).toBe('string')
            }
        }
    }, 20_000)
})

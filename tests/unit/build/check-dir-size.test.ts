/**
 * 单目录文件数检查门禁单测（build/checks/check-dir-size.js）
 *
 * 守护目标（对应目录结构治理报告 §六-4 遗留建议：把「单目录 ≤ 20 文件」纳入 CI）：
 * 1. 真实仓库当前满足治理基线（四根全部目录直接文件数 ≤ 20，防止再次膨胀）；
 * 2. 规则语义：超限失败、边界值 20 通过、空目录忽略、排除目录跳过、
 *    符号链接目录不跟随（防环 + 不把仓库外规模算入）；
 * 3. CLI 契约：`--json` 机器可读输出、`--max=<n>` 覆盖默认上限、非法参数 exit 1；
 * 4. 集成约定：package.json `dir:check` 入口与 CI workflow 步骤存在，避免「门禁只写在文档里」。
 *
 * 说明：脚本是纯 CommonJS Node 脚本（不依赖 TS 构建产物），测试用 createRequire 加载
 * （与 tests/unit/theme/theme-contrast.test.ts 对 build/checks 脚本的集成方式一致），
 * CLI 行为用 spawnSync 以独立进程验证退出码与 stdout/stderr。
 */
import { describe, it, expect, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const ROOT = path.resolve(__dirname, '../../..')
const GATE_SCRIPT = path.join(ROOT, 'build', 'checks', 'check-dir-size.js')
const PACKAGE_JSON = path.join(ROOT, 'package.json')
const CI_WORKFLOW = path.join(ROOT, '.github', 'workflows', 'ci.yml')

interface DirectoryViolation {
    dir: string
    fileCount: number
    exceeded: number
}

interface DirectorySizeResult {
    ok: boolean
    maxFiles: number
    roots: string[]
    summary: {
        scannedDirs: number
        emptyDirs: number
        totalFiles: number
        violationCount: number
        skippedSymlinkDirs: number
        maxDir: { dir: string; fileCount: number; remaining: number } | null
    }
    violations: DirectoryViolation[]
    warnings: string[]
    errors: string[]
}

interface CheckDirSizeModule {
    DEFAULT_ROOTS: string[]
    DEFAULT_MAX_FILES: number
    DEFAULT_EXCLUDED_DIRS: string[]
    checkDirSizes(options?: {
        maxFiles?: number
        roots?: string[]
        excludedDirs?: string[]
    }): DirectorySizeResult
    formatHumanReport(result: DirectorySizeResult): string
}

const requireForGate = createRequire(import.meta.url)
const gate = requireForGate(GATE_SCRIPT) as CheckDirSizeModule

/** Windows 目录链接用 junction（无需开发者模式/管理员权限），其他平台用 dir */
const DIRECTORY_LINK_TYPE: 'dir' | 'junction' = process.platform === 'win32' ? 'junction' : 'dir'

/** 本次测试创建的临时目录（统一 `baize-` 前缀，afterEach 清理） */
const tempDirs: string[] = []

/**
 * 探测当前环境能否创建目录符号链接（部分 Windows 环境无权限），
 * 不能创建时符号链接用例 skip，避免把环境限制误判为门禁回归。
 */
const SYMLINK_SUPPORTED = (() => {
    const probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-dir-size-probe-'))
    try {
        const targetDir = path.join(probeDir, 'target')
        fs.mkdirSync(targetDir)
        fs.symlinkSync(targetDir, path.join(probeDir, 'link'), DIRECTORY_LINK_TYPE)
        return true
    } catch {
        return false
    } finally {
        fs.rmSync(probeDir, { recursive: true, force: true })
    }
})()

/** 创建独立临时扫描根（不触碰真实仓库目录） */
function makeFixtureRoot(): string {
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'baize-dir-size-'))
    tempDirs.push(fixtureRoot)
    return fixtureRoot
}

/** 在指定目录创建 count 个空文件（自动创建目录） */
function createFiles(dir: string, count: number, prefix = 'file'): void {
    fs.mkdirSync(dir, { recursive: true })
    for (let index = 0; index < count; index++) {
        fs.writeFileSync(path.join(dir, `${prefix}-${index}.txt`), '')
    }
}

interface CliResult {
    status: number | null
    stdout: string
    stderr: string
}

/** 以独立进程运行门禁脚本，返回退出码与输出 */
function runCli(args: string[]): CliResult {
    const spawned = spawnSync(process.execPath, [GATE_SCRIPT, ...args], {
        encoding: 'utf8',
        cwd: ROOT
    })
    return {
        status: spawned.status,
        stdout: spawned.stdout ?? '',
        stderr: spawned.stderr ?? ''
    }
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const tempDir = tempDirs.pop()
        if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true })
    }
})

// =============================================================================================
// 1. 真实仓库基线与规则常量（目录治理后应全绿；超限即本门禁的第一现场）
// =============================================================================================
describe('单目录文件数门禁（真实仓库）', () => {
    it('默认扫描 src/tests/build/e2e、上限 20，排除依赖/产物/版本库目录', () => {
        expect(gate.DEFAULT_MAX_FILES).toBe(20)
        expect(gate.DEFAULT_ROOTS).toEqual(['src', 'tests', 'build', 'e2e'])
        expect(gate.DEFAULT_EXCLUDED_DIRS).toEqual(['node_modules', 'out', '.git', 'dist'])
    })

    it('真实仓库当前全部目录直接文件数 ≤ 20（目录治理后基线）', () => {
        const result = gate.checkDirSizes()
        expect(result.ok).toBe(true)
        expect(result.violations).toEqual([])
        expect(result.errors).toEqual([])
        // 四根本身均应存在且被扫描（防止扫描范围失效导致空断言假绿）
        expect(result.roots).toEqual(['src', 'tests', 'build', 'e2e'])
        expect(result.summary.scannedDirs).toBeGreaterThan(100)
        expect(result.summary.totalFiles).toBeGreaterThan(500)
        expect(result.summary.maxDir).not.toBeNull()
        expect(result.summary.maxDir?.fileCount).toBeLessThanOrEqual(gate.DEFAULT_MAX_FILES)
    })
})

// =============================================================================================
// 2. 规则语义：边界值 / 超限 / 空目录 / 排除目录 / 符号链接
// =============================================================================================
describe('规则语义（临时目录夹具）', () => {
    it('恰好 20 个文件的目录通过（边界值），并输出扫描汇总与最大目录', () => {
        const fixtureRoot = makeFixtureRoot()
        createFiles(path.join(fixtureRoot, 'edge'), 20)
        createFiles(path.join(fixtureRoot, 'normal'), 3)

        const result = gate.checkDirSizes({ roots: [fixtureRoot] })
        expect(result.ok).toBe(true)
        expect(result.violations).toEqual([])
        // 夹具根上无直接文件（空目录，已忽略），实际判定 edge/normal 2 个目录
        expect(result.summary.scannedDirs).toBe(2)
        expect(result.summary.emptyDirs).toBe(1)
        expect(result.summary.totalFiles).toBe(23)
        expect(result.summary.maxDir).toMatchObject({ fileCount: 20, remaining: 0 })
        expect(result.summary.maxDir?.dir.endsWith('/edge')).toBe(true)
    })

    it('21 个文件触发失败：报告目录、文件数与超限数，且 exitCode 语义为失败', () => {
        const fixtureRoot = makeFixtureRoot()
        createFiles(path.join(fixtureRoot, 'overflow'), 21)

        const result = gate.checkDirSizes({ roots: [fixtureRoot] })
        expect(result.ok).toBe(false)
        expect(result.summary.violationCount).toBe(1)
        expect(result.violations).toHaveLength(1)
        expect(result.violations[0]).toMatchObject({ fileCount: 21, exceeded: 1 })
        expect(result.violations[0].dir.endsWith('/overflow')).toBe(true)
        // 最大目录同时暴露超限信息（remaining 为负）
        expect(result.summary.maxDir).toMatchObject({ fileCount: 21, remaining: -1 })
    })

    it('空目录忽略：不计入扫描目录数、不报违规，但子目录仍被递归检查', () => {
        const fixtureRoot = makeFixtureRoot()
        fs.writeFileSync(path.join(fixtureRoot, 'top.txt'), '')
        fs.mkdirSync(path.join(fixtureRoot, 'empty'), { recursive: true })
        fs.mkdirSync(path.join(fixtureRoot, 'empty', 'nested'), { recursive: true })

        const result = gate.checkDirSizes({ roots: [fixtureRoot] })
        expect(result.ok).toBe(true)
        expect(result.summary.scannedDirs).toBe(1)
        expect(result.summary.emptyDirs).toBe(2)
        expect(result.violations).toEqual([])
        expect(result.summary.maxDir).toMatchObject({ fileCount: 1 })
    })

    it('排除目录：node_modules/out/.git/dist 整棵子树跳过，不参与上限判定', () => {
        const fixtureRoot = makeFixtureRoot()
        fs.writeFileSync(path.join(fixtureRoot, 'keep.txt'), '')
        for (const excludedDir of ['node_modules', 'out', '.git', 'dist']) {
            createFiles(path.join(fixtureRoot, excludedDir), 30, 'excluded')
        }

        const result = gate.checkDirSizes({ roots: [fixtureRoot] })
        expect(result.ok).toBe(true)
        expect(result.violations).toEqual([])
        expect(result.summary.scannedDirs).toBe(1)
        expect(result.summary.totalFiles).toBe(1)
    })

    it.skipIf(!SYMLINK_SUPPORTED)('符号链接目录不跟随：目录环不递归、链接到的大目录不计数', () => {
        const fixtureRoot = makeFixtureRoot()
        createFiles(path.join(fixtureRoot, 'tree'), 1)
        // 目录环：tree/loop → fixtureRoot（若跟随会无限递归）
        fs.symlinkSync(fixtureRoot, path.join(fixtureRoot, 'tree', 'loop'), DIRECTORY_LINK_TYPE)
        // 链接到仓库外的大目录（21 文件）：若跟随会把仓库外规模误算成本仓库违规
        const outsideBigDir = makeFixtureRoot()
        createFiles(outsideBigDir, 21)
        fs.symlinkSync(outsideBigDir, path.join(fixtureRoot, 'outside-link'), DIRECTORY_LINK_TYPE)

        const result = gate.checkDirSizes({ roots: [fixtureRoot] })
        expect(result.ok).toBe(true)
        expect(result.violations).toEqual([])
        expect(result.summary.skippedSymlinkDirs).toBe(2)
        // 只统计真实目录（根 0 直接文件 → 空目录；tree 1 文件）
        expect(result.summary.scannedDirs).toBe(1)
        expect(result.summary.totalFiles).toBe(1)
    })

    it('maxFiles 可覆盖：21 文件在 --max=21 下通过（编程接口同口径）', () => {
        const fixtureRoot = makeFixtureRoot()
        createFiles(path.join(fixtureRoot, 'overflow'), 21)

        expect(gate.checkDirSizes({ roots: [fixtureRoot] }).ok).toBe(false)
        const relaxed = gate.checkDirSizes({ roots: [fixtureRoot], maxFiles: 21 })
        expect(relaxed.ok).toBe(true)
        expect(relaxed.maxFiles).toBe(21)
        expect(relaxed.violations).toEqual([])
        expect(relaxed.summary.violationCount).toBe(0)
    })
})

// =============================================================================================
// 3. CLI 契约：人类可读 / --json / --max / 非法参数
// =============================================================================================
describe('CLI 契约（独立进程）', () => {
    it('人类可读输出：含扫描汇总、最大目录与失败明细，超限 exit 1', () => {
        const fixtureRoot = makeFixtureRoot()
        createFiles(path.join(fixtureRoot, 'overflow'), 21)

        const cli = runCli([`--root=${fixtureRoot}`])
        expect(cli.status).toBe(1)
        expect(cli.stdout).toContain('单目录文件数检查（dir:check）')
        expect(cli.stdout).toContain('扫描结果：1 个含文件目录')
        expect(cli.stdout).toContain('最大目录：')
        expect(cli.stdout).toContain('[dir:check] ❌ 失败：1 个目录超过上限')
        expect(cli.stdout).toContain('超限 1')
    })

    it('--json：通过/失败均为机器可读 JSON（CI 可直接解析）', () => {
        const passRoot = makeFixtureRoot()
        createFiles(path.join(passRoot, 'ok'), 2)
        const passCli = runCli(['--json', `--root=${passRoot}`])
        expect(passCli.status).toBe(0)
        const passResult = JSON.parse(passCli.stdout) as DirectorySizeResult
        expect(passResult.ok).toBe(true)
        expect(passResult.maxFiles).toBe(20)
        expect(passResult.summary.scannedDirs).toBe(1)
        expect(passResult.violations).toEqual([])

        const failRoot = makeFixtureRoot()
        createFiles(path.join(failRoot, 'overflow'), 25)
        const failCli = runCli(['--json', `--root=${failRoot}`])
        expect(failCli.status).toBe(1)
        const failResult = JSON.parse(failCli.stdout) as DirectorySizeResult
        expect(failResult.ok).toBe(false)
        expect(failResult.summary.violationCount).toBe(1)
        expect(failResult.violations[0]).toMatchObject({ fileCount: 25, exceeded: 5 })
    })

    it('--max=<n> 覆盖默认上限；--max 非法值 exit 1 并给出中文错误', () => {
        const fixtureRoot = makeFixtureRoot()
        createFiles(path.join(fixtureRoot, 'overflow'), 21)

        const relaxed = runCli(['--json', '--max=21', `--root=${fixtureRoot}`])
        expect(relaxed.status).toBe(0)
        const relaxedResult = JSON.parse(relaxed.stdout) as DirectorySizeResult
        expect(relaxedResult.ok).toBe(true)
        expect(relaxedResult.maxFiles).toBe(21)

        for (const invalidMax of ['--max=0', '--max=abc', '--max=']) {
            const cli = runCli([invalidMax, `--root=${fixtureRoot}`])
            expect(cli.status, invalidMax).toBe(1)
            expect(cli.stderr).toContain('--max 取值非法')
        }
    })

    it('未知参数：exit 1 且 stderr 列出可用参数（不接受未知开关）', () => {
        const cli = runCli(['--unknown-flag'])
        expect(cli.status).toBe(1)
        expect(cli.stderr).toContain('未知参数：--unknown-flag')
        expect(cli.stderr).toContain('--json')
    })
})

// =============================================================================================
// 4. 集成约定：package.json 脚本、CI 步骤、脚本自身可执行性
// =============================================================================================
describe('门禁集成约定（package.json / CI）', () => {
    it('脚本为可执行 Node CLI（shebang + require.main 守卫 + 导出检查函数）', () => {
        expect(fs.existsSync(GATE_SCRIPT)).toBe(true)
        const source = fs.readFileSync(GATE_SCRIPT, 'utf8')
        expect(source).toContain('#!/usr/bin/env node')
        expect(source).toContain('if (require.main === module) main()')
        expect(source).toContain('module.exports')
        expect(source).toContain('checkDirSizes')
    })

    it('package.json 提供 dir:check 脚本入口', () => {
        const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8')) as {
            scripts: Record<string, string>
        }
        expect(pkg.scripts['dir:check']).toBe('node build/checks/check-dir-size.js')
    })

    it('CI workflow 在静态检查阶段执行 dir:check（防止门禁只写在文档里）', () => {
        const ciSource = fs.readFileSync(CI_WORKFLOW, 'utf8')
        expect(ciSource).toContain('name: Directory size check (≤ 20 files per directory)')
        expect(ciSource).toContain('run: npm run dir:check')
        // 位置约束：应为 quality-gate job 内的独立 step（ESLint 之后）
        const eslintIndex = ciSource.indexOf('name: ESLint')
        const dirCheckIndex = ciSource.indexOf('name: Directory size check')
        expect(eslintIndex).toBeGreaterThan(-1)
        expect(dirCheckIndex).toBeGreaterThan(eslintIndex)
    })
})

#!/usr/bin/env node
/**
 * 单目录文件数检查（目录规模硬门禁：单目录直接文件数 ≤ 20）
 *
 * ## 背景
 * 2026-11-30《代码检视与目录结构治理报告》（docs/reports/md/02-修复与实施/
 * 代码检视与目录结构治理报告.md）完成了一轮目录规模治理：把 11 个超限目录（如
 * `tests/unit` 根 273 文件、`components/Markdown` 76 文件、`main/utils` 42 文件）拆分为
 * 33+ 个领域子目录，全仓 `src/`、`tests/`、`build/`、`e2e/` 恢复「单目录 ≤ 20 文件」。
 * 该报告 §六-4 的遗留建议是：**把目录规模检查纳入 CI，防止目录再次膨胀**——本脚本即该建议的
 * 可执行门禁，把「单目录 ≤ 20 文件」约定固化为 CI/本地可重复执行的检查。
 *
 * ## 检查口径
 * - 扫描根：`src/`、`tests/`、`build/`、`e2e/`（默认；可用 `--root=<dir>` 覆盖或追加，多次可重复）；
 * - 规则：**每个目录内「直接文件数」> 20 即失败**（子目录中的文件不计入父目录）；
 * - 空目录（无直接文件）忽略：不参与上限判定，但仍会递归检查其子目录；
 * - 任意层级命中排除目录 `node_modules/`、`out/`、`.git/`、`dist/` 即跳过整棵子树
 *   （依赖目录/构建产物/版本库元数据不属治理范围）；
 * - 符号链接目录**不跟随**（Windows junction 同样识别为符号链接）：防止目录环导致
 *   无限递归，也避免把仓库外目录规模算进本仓库（链接指向的普通文件仍按文件条目计数）；
 * - `src/renderer/public/help-images` 等资源目录同样纳入检查（已按主题拆分为 feature/dialog/
 *   settings/misc 子目录，逐个检查其规模），不因是二进制资源而豁免。
 *
 * ## 输出
 * - 人类可读：扫描范围/规则/汇总（扫描目录数、空目录数、文件总数、最大目录）与违规明细；
 * - `--json`：输出机器可读结果（ok/maxFiles/roots/summary/violations/warnings/errors），供
 *   CI 解析与单测断言；
 * - 全部通过 exit 0；存在超限目录或读取错误 exit 1。
 *
 * ## 用法
 *   node build/checks/check-dir-size.js                     # 默认检查四个扫描根
 *   node build/checks/check-dir-size.js --json              # 输出 JSON 结果
 *   node build/checks/check-dir-size.js --max=20            # 覆盖单目录文件数上限（默认 20）
 *   node build/checks/check-dir-size.js --root=src --root=tests
 *   node build/checks/check-dir-size.js --help
 *
 * ## 编程接口（供单测与工具复用）
 *   const { checkDirSizes } = require('../build/checks/check-dir-size.js')
 *   const result = checkDirSizes({ maxFiles: 20, roots: ['src', 'tests'] })
 *
 * 约束：只读目录、不写文件、不联网、不启动子进程。
 */

const fs = require('fs')
const path = require('path')

/** 仓库根目录（build/checks → 仓库根） */
const ROOT = path.resolve(__dirname, '../..')

/** 默认扫描范围（仓库相对路径；与目录治理报告口径一致） */
const DEFAULT_ROOTS = Object.freeze(['src', 'tests', 'build', 'e2e'])

/** 单目录直接文件数上限（目录治理目标：≤ 20） */
const DEFAULT_MAX_FILES = 20

/** 默认排除目录名（任意层级命中即跳过整棵子树） */
const DEFAULT_EXCLUDED_DIRS = Object.freeze(['node_modules', 'out', '.git', 'dist'])

/** 统一输出为 `posix` 风格路径，避免 Windows 反斜杠影响 JSON 消费方 */
function toPosixPath(targetPath) {
    return targetPath.split(path.sep).join('/')
}

/**
 * 生成用于输出的路径：仓库内路径用「仓库相对路径」，仓库外路径（如单测临时目录）保留绝对路径。
 * @param {string} absPath
 * @returns {string}
 */
function displayPath(absPath) {
    const relative = path.relative(ROOT, absPath)
    const insideRepo = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
    return toPosixPath(insideRepo ? relative : absPath)
}

/**
 * 创建扫描结果骨架（固定字段顺序，便于 JSON 输出对比）。
 * @param {number} maxFiles
 * @param {string[]} rootAbsPaths
 */
function createScanState(maxFiles, rootAbsPaths) {
    return {
        ok: true,
        maxFiles,
        roots: rootAbsPaths.map((rootAbs) => displayPath(rootAbs)),
        summary: {
            /** 含至少 1 个直接文件的目录数（规则实际判定对象） */
            scannedDirs: 0,
            /** 无直接文件的目录数（已忽略，仅统计） */
            emptyDirs: 0,
            /** 全部扫描目录的直接文件总数 */
            totalFiles: 0,
            /** 超限目录数 */
            violationCount: 0,
            /** 被跳过、未跟随的符号链接目录数 */
            skippedSymlinkDirs: 0,
            /** 直接文件最多的目录；无目录时 null */
            maxDir: null
        },
        violations: [],
        warnings: [],
        errors: []
    }
}

/**
 * 递归扫描单个目录：统计直接文件数、判定上限、再按名称排序递归子目录。
 *
 * 符号链接处理：`readdir` 的 Dirent 基于 lstat，符号链接（含 Windows junction）
 * `isDirectory()` 为 false、`isSymbolicLink()` 为 true；此处对链接目标 `stat` 一次后
 * 区分「链接到目录」（跳过、不递归，防环）与「链接到文件/断链」（按文件条目计数）。
 *
 * @param {string} dirAbs 目录绝对路径
 * @param {ReturnType<typeof createScanState>} state 扫描状态（原地累加）
 * @param {{maxFiles: number, excludedDirs: Set<string>}} context 扫描上下文
 */
function walkDirectory(dirAbs, state, context) {
    let entries
    try {
        entries = fs.readdirSync(dirAbs, { withFileTypes: true })
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            // 扫描期间目录被移走（并发改动）：跳过但不判失败
            state.warnings.push(`目录在扫描过程中消失，已跳过：${displayPath(dirAbs)}`)
        } else {
            state.errors.push(
                `无法读取目录 ${displayPath(dirAbs)}：${error && error.message ? error.message : String(error)}`
            )
        }
        return
    }

    const subDirectoryNames = []
    let directFileCount = 0

    for (const entry of entries) {
        if (entry.isDirectory()) {
            if (!context.excludedDirs.has(entry.name)) subDirectoryNames.push(entry.name)
            continue
        }
        if (entry.isSymbolicLink()) {
            let targetStat
            try {
                targetStat = fs.statSync(path.join(dirAbs, entry.name))
            } catch {
                // 断链：仍按一个目录项计数，避免「用断链绕过文件数上限」
                directFileCount += 1
                continue
            }
            if (targetStat.isDirectory()) {
                // 符号链接目录不跟随：既防目录环，也不把仓库外目录规模算入本仓库
                state.summary.skippedSymlinkDirs += 1
                continue
            }
            directFileCount += 1
            continue
        }
        // 普通文件；FIFO/设备等特殊条目同样按目录项计数
        directFileCount += 1
    }

    state.summary.totalFiles += directFileCount

    if (directFileCount === 0) {
        // 空目录忽略：不参与上限判定，但仍递归检查其子目录
        state.summary.emptyDirs += 1
    } else {
        state.summary.scannedDirs += 1
        const dirLabel = displayPath(dirAbs)
        if (directFileCount > context.maxFiles) {
            state.violations.push({
                dir: dirLabel,
                fileCount: directFileCount,
                exceeded: directFileCount - context.maxFiles
            })
        }
        const currentMax = state.summary.maxDir
        if (!currentMax || directFileCount > currentMax.fileCount) {
            state.summary.maxDir = {
                dir: dirLabel,
                fileCount: directFileCount,
                remaining: context.maxFiles - directFileCount
            }
        }
    }

    // 排序保证扫描顺序与输出稳定，便于 CI 日志/JSON 对比（Windows/Linux 结果一致）
    for (const name of subDirectoryNames.sort()) {
        walkDirectory(path.join(dirAbs, name), state, context)
    }
}

/**
 * 执行单目录文件数检查（编程接口）。
 *
 * @param {{maxFiles?: number, roots?: string[], excludedDirs?: string[]}} [options]
 *   - maxFiles：单目录直接文件数上限，默认 20；
 *   - roots：扫描根（仓库相对路径或绝对路径；默认 DEFAULT_ROOTS）；
 *   - excludedDirs：排除目录名（默认 DEFAULT_EXCLUDED_DIRS）。
 * @returns {{ok: boolean, maxFiles: number, roots: string[], summary: object,
 *   violations: Array<{dir: string, fileCount: number, exceeded: number}>, warnings: string[], errors: string[]}}
 */
function checkDirSizes(options = {}) {
    const maxFiles = options.maxFiles === undefined ? DEFAULT_MAX_FILES : options.maxFiles
    if (!Number.isSafeInteger(maxFiles) || maxFiles < 1) {
        throw new Error(`maxFiles 取值非法：${maxFiles}（应为 ≥1 的整数）`)
    }

    const excludedDirs = new Set(
        Array.isArray(options.excludedDirs) && options.excludedDirs.length > 0
            ? options.excludedDirs
            : DEFAULT_EXCLUDED_DIRS
    )
    const requestedRoots =
        Array.isArray(options.roots) && options.roots.length > 0 ? options.roots : DEFAULT_ROOTS
    const rootAbsPaths = requestedRoots.map((root) => path.resolve(ROOT, root))

    const state = createScanState(maxFiles, rootAbsPaths)
    const context = { maxFiles, excludedDirs }

    for (const rootAbs of rootAbsPaths) {
        let rootStat
        try {
            rootStat = fs.lstatSync(rootAbs)
        } catch {
            // 扫描根缺失不判失败：默认四根在仓库内均应存在，偶发裁剪场景给警告即可
            state.warnings.push(`扫描根不存在，已跳过：${displayPath(rootAbs)}`)
            continue
        }
        if (rootStat.isSymbolicLink()) {
            state.summary.skippedSymlinkDirs += 1
            state.warnings.push(`扫描根为符号链接，不跟随：${displayPath(rootAbs)}`)
            continue
        }
        if (!rootStat.isDirectory()) {
            state.warnings.push(`扫描根不是目录，已跳过：${displayPath(rootAbs)}`)
            continue
        }
        walkDirectory(rootAbs, state, context)
    }

    // 违规排序：文件数降序、同数按目录名升序（输出稳定）
    state.violations.sort((a, b) => b.fileCount - a.fileCount || a.dir.localeCompare(b.dir))
    state.summary.violationCount = state.violations.length
    state.ok = state.violations.length === 0 && state.errors.length === 0
    return state
}

/**
 * 生成人类可读报告（不打印，供 main 输出与单测断言）。
 * @param {ReturnType<typeof checkDirSizes>} result
 * @returns {string}
 */
function formatHumanReport(result) {
    const { summary } = result
    const lines = [
        '============================================================',
        ' 单目录文件数检查（dir:check）',
        '============================================================',
        `扫描范围：${result.roots.join('、')}`,
        `排除目录：${DEFAULT_EXCLUDED_DIRS.join('、')}（任意层级命中即跳过整棵子树）`,
        `规则：每个目录直接文件数 ≤ ${result.maxFiles}；空目录忽略；符号链接目录不跟随（防环）`,
        `扫描结果：${summary.scannedDirs} 个含文件目录（另有空目录 ${summary.emptyDirs} 个已忽略），` +
            `直接文件共 ${summary.totalFiles} 个`
    ]
    if (summary.skippedSymlinkDirs > 0) {
        lines.push(`符号链接目录：${summary.skippedSymlinkDirs} 个（未跟随）`)
    }
    if (summary.maxDir) {
        const { dir, fileCount, remaining } = summary.maxDir
        const remainingLabel = remaining >= 0 ? `余量 ${remaining}` : `超限 ${-remaining}`
        lines.push(`最大目录：${dir}（${fileCount} 个文件，${remainingLabel}）`)
    }
    for (const warning of result.warnings) lines.push(`⚠️ 警告：${warning}`)
    for (const error of result.errors) lines.push(`❌ 错误：${error}`)

    if (result.ok) {
        lines.push(
            `\n[dir:check] ✅ 通过：全部 ${summary.scannedDirs} 个目录未超过 ${result.maxFiles} 个文件上限`
        )
    } else {
        lines.push(
            `\n[dir:check] ❌ 失败：${summary.violationCount} 个目录超过上限（≤ ${result.maxFiles} 个文件）：`
        )
        for (const violation of result.violations) {
            lines.push(
                `  ❌ ${violation.dir}（${violation.fileCount} 个文件，超限 ${violation.exceeded}）`
            )
        }
        lines.push('  处理建议：按主题/领域拆分子目录并迁移文件（参考代码检视与目录结构治理报告）')
    }
    return lines.join('\n')
}

/** 打印用法 */
function printUsage() {
    console.log(
        [
            '用法：node build/checks/check-dir-size.js [--json] [--max=<n>] [--root=<dir>]... [--help]',
            '  默认       检查 src/ tests/ build/ e2e/，单目录直接文件数 ≤ 20；超限 exit 1',
            '  --json     输出 JSON 结果（CI / 工具消费）',
            '  --max=<n>  覆盖单目录文件数上限（默认 20，须为 ≥1 的整数）',
            '  --root=<dir> 覆盖/追加扫描根（仓库相对路径或绝对路径，可重复指定）',
            '  --help     显示本帮助'
        ].join('\n')
    )
}

/** 解析 CLI 参数；非法参数返回 { error } */
function parseArgs(argv) {
    const options = { json: false, help: false, maxFiles: DEFAULT_MAX_FILES, roots: [] }
    for (const arg of argv) {
        if (arg === '--json') {
            options.json = true
            continue
        }
        if (arg === '--help' || arg === '-h') {
            options.help = true
            continue
        }
        if (arg.startsWith('--max=')) {
            const raw = arg.slice('--max='.length).trim()
            if (!/^\d+$/.test(raw) || Number(raw) < 1) {
                return { error: `--max 取值非法：${raw || '(空)'}（应为 ≥1 的整数，如 --max=20）` }
            }
            options.maxFiles = Number(raw)
            continue
        }
        if (arg.startsWith('--root=')) {
            const raw = arg.slice('--root='.length).trim()
            if (!raw) return { error: '--root 取值不能为空（如 --root=src）' }
            options.roots.push(raw)
            continue
        }
        return {
            error: `未知参数：${arg}（可用：--json / --max=<n> / --root=<dir> / --help）`
        }
    }
    if (options.roots.length === 0) options.roots = [...DEFAULT_ROOTS]
    return { options }
}

function main() {
    const parsed = parseArgs(process.argv.slice(2))
    if (parsed.error) {
        console.error(`[dir:check] ❌ ${parsed.error}`)
        process.exitCode = 1
        return
    }
    if (parsed.options.help) {
        printUsage()
        return
    }

    let result
    try {
        result = checkDirSizes({
            maxFiles: parsed.options.maxFiles,
            roots: parsed.options.roots
        })
    } catch (error) {
        console.error(
            `[dir:check] ❌ 检查执行失败：${error && error.message ? error.message : error}`
        )
        process.exitCode = 1
        return
    }

    if (parsed.options.json) {
        console.log(JSON.stringify(result, null, 2))
    } else {
        console.log(formatHumanReport(result))
    }
    // 用 exitCode 而非 process.exit()：避免管道/CI 场景下 stdout 未刷完即退出导致日志截断
    process.exitCode = result.ok ? 0 : 1
}

if (require.main === module) main()

module.exports = {
    ROOT,
    DEFAULT_ROOTS,
    DEFAULT_MAX_FILES,
    DEFAULT_EXCLUDED_DIRS,
    displayPath,
    checkDirSizes,
    formatHumanReport,
    parseArgs
}

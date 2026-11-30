/**
 * 默认菜单配置生成器（1.5.7 菜单可配置化批次 A）
 *
 * ## 背景
 * 在线 / AI 导航 / GitHub 三个菜单的默认值唯一真源是
 * `src/shared/constants/ui/default-menu-configs.ts`（纯数据，主进程构建产物中同样可用）。
 * 安装包还需要一份可被最终用户/运维直接查看的 JSON 默认值（`resources/config-defaults/`），
 * 二者必须逐项一致；手写第二份 JSON 必然漂移，故由本脚本从 TS 真源生成。
 *
 * ## 产物
 * 文件名来自真源的 `MENU_CONFIG_FILE_NAMES`（菜单键 → 文件名唯一真源）：
 * - `resources/config-defaults/online-menu-config.json`
 * - `resources/config-defaults/ai-nav-menu-config.json`
 * - `resources/config-defaults/github-menu-config.json`
 *
 * 均为 UTF-8、2 空格缩进、末尾换行。electron-builder 经 `extraResources` 映射到
 * `process.resourcesPath/config-defaults`；主进程 `menu-config-store.ts` 首次启动时把
 * 默认配置复制到 `~/.baizenotes/config/<key>-menu-config.json`（已存在不覆盖）。
 *
 * ## 用法
 *   node build/generate/generate-default-menu-configs.mjs           # 生成并写回（幂等，内容未变不写盘）
 *   node build/generate/generate-default-menu-configs.mjs --check   # 只校验产物是否与真源一致（CI/单测）
 *
 * 说明：本脚本不新增任何 npm 依赖；优先用 devDependency `typescript` 转译加载真源
 * （build 环境必然安装 devDependencies，输出无任何实验性告警），不可用时回退到
 * Node 原生 TS 类型剥离（Node >= 22.18 / 23.6 默认启用）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SOURCE_FILE = path.join(ROOT, 'src', 'shared', 'constants', 'ui', 'default-menu-configs.ts')
const OUTPUT_DIR = path.join(ROOT, 'resources', 'config-defaults')

/** 回退方案：用 Node 原生 TS 类型剥离加载真源（Node >= 22.18 / 23.6 默认启用） */
async function loadDefaultsViaNativeImport() {
    // Node 对「无 type 字段的 package.json 内的 .ts」会先按 CJS 解析失败再按 ESM 重试，
    // 并打印 MODULE_TYPELESS_PACKAGE_JSON 性能告警；仅在本回退路径临时屏蔽该告警。
    const originalEmitWarning = process.emitWarning
    process.emitWarning = function emitWarningFiltered(warning, ...args) {
        const text =
            typeof warning === 'string'
                ? warning
                : warning && typeof warning === 'object'
                  ? `${warning.name ?? ''} ${warning.message ?? ''} ${warning.code ?? ''}`
                  : ''
        if (text.includes('MODULE_TYPELESS_PACKAGE_JSON')) {
            return
        }
        return originalEmitWarning.call(process, warning, ...args)
    }
    try {
        return await import(pathToFileURL(SOURCE_FILE).href)
    } finally {
        process.emitWarning = originalEmitWarning
    }
}

/** 回退方案：用 devDependency typescript 把 TS 真源转译后求值 */
function loadDefaultsViaTypeScript() {
    const require = createRequire(import.meta.url)
    let ts
    try {
        ts = require('typescript')
    } catch {
        throw new Error(
            '当前 Node 不支持原生 TS 类型剥离，且无法加载 devDependency typescript；' +
                '请使用 Node >= 22.18（或安装依赖后重试）'
        )
    }
    const source = fs.readFileSync(SOURCE_FILE, 'utf-8')
    const output = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            esModuleInterop: true
        }
    }).outputText
    const module = { exports: {} }
    // 真源为纯数据模块（无 import），转译后在沙箱函数内求值是安全的
    new Function('exports', 'module', 'require', output)(module.exports, module, require)
    return module.exports
}

/**
 * 读取默认值真源模块（优先 typescript 转译，失败回退 Node 原生 TS 剥离）。
 *
 * @returns 真源模块导出：`{ DEFAULT_MENU_CONFIGS, MENU_CONFIG_FILE_NAMES }`
 */
export async function loadDefaultMenuConfigs() {
    try {
        return loadDefaultsViaTypeScript()
    } catch (error) {
        console.warn(
            `[default-menu-configs] typescript 转译失败（${error instanceof Error ? error.message : String(error)}），回退 Node 原生 TS 加载`
        )
        return loadDefaultsViaNativeImport()
    }
}

/**
 * 计算全部产物的期望内容（不落盘）。
 *
 * @returns `{ files: [{ file, content }], counts: Record<string, number> }`
 */
export async function buildOutputs() {
    const sourceModule = await loadDefaultMenuConfigs()
    const defaults = sourceModule.DEFAULT_MENU_CONFIGS
    const fileNames = sourceModule.MENU_CONFIG_FILE_NAMES
    if (!defaults || typeof defaults !== 'object') {
        throw new Error('真源未导出 DEFAULT_MENU_CONFIGS')
    }
    if (!fileNames || typeof fileNames !== 'object') {
        throw new Error('真源未导出 MENU_CONFIG_FILE_NAMES（菜单键 → 配置文件名的唯一真源）')
    }
    const files = []
    const counts = {}
    for (const [key, fileName] of Object.entries(fileNames)) {
        const config = defaults[key]
        if (!config || !Array.isArray(config.groups)) {
            throw new Error(`默认配置缺少菜单键 ${key} 或 groups 不是数组`)
        }
        const items = config.groups.reduce(
            (sum, group) => sum + (Array.isArray(group.items) ? group.items.length : 0),
            0
        )
        counts[key] = { groups: config.groups.length, items }
        files.push({
            file: path.join(OUTPUT_DIR, fileName),
            content: `${JSON.stringify(config, null, 2)}\n`
        })
    }
    return { files, counts }
}

/** 汇总统计文本（日志用） */
function formatCounts(counts) {
    return Object.entries(counts)
        .map(([key, value]) => `${key}=${value.groups}组/${value.items}项`)
        .join(' / ')
}

/** 生成并写回产物（内容未变化时不写，避免无意义 mtime 变化） */
export async function generate() {
    const { files, counts } = await buildOutputs()
    fs.mkdirSync(OUTPUT_DIR, { recursive: true })
    const written = []
    for (const { file, content } of files) {
        const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : null
        if (current === content) {
            continue
        }
        fs.writeFileSync(file, content, 'utf-8')
        written.push(path.relative(ROOT, file).replace(/\\/g, '/'))
    }
    console.log(`✅ 默认菜单配置生成完成（${formatCounts(counts)}）`)
    for (const file of written) {
        console.log(`   - 已更新 ${file}`)
    }
    if (written.length === 0) {
        console.log('   - 全部产物已是最新（无文件变更）')
    }
    return counts
}

/** 只校验入库产物与真源一致（CI/单测用，不写文件） */
export function check() {
    buildOutputs()
        .then(({ files, counts }) => {
            const mismatched = []
            for (const { file, content } of files) {
                const actual = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : null
                if (actual !== content) {
                    mismatched.push(path.relative(ROOT, file).replace(/\\/g, '/'))
                }
            }
            if (mismatched.length > 0) {
                console.error(
                    `❌ 默认菜单配置产物与真源不一致（${formatCounts(counts)}），` +
                        `请执行：node build/generate/generate-default-menu-configs.mjs\n   - 需要重新生成：${mismatched.join('、')}`
                )
                process.exitCode = 1
                return false
            }
            console.log(`✅ 默认菜单配置产物与真源一致（${formatCounts(counts)}）`)
            return true
        })
        .catch((error) => {
            console.error(
                `❌ 默认菜单配置校验失败：${error instanceof Error ? error.message : String(error)}`
            )
            process.exitCode = 1
            return false
        })
}

function main(argv) {
    const isCheck = argv.includes('--check')
    const unknown = argv.filter((arg) => arg.startsWith('-') && arg !== '--check')
    if (unknown.length > 0) {
        console.error(`[default-menu-configs] 未知参数：${unknown.join(' ')}（仅支持 --check）`)
        process.exitCode = 1
        return
    }
    if (isCheck) {
        check()
        return
    }
    generate().catch((error) => {
        console.error(
            `❌ 默认菜单配置生成失败：${error instanceof Error ? error.message : String(error)}`
        )
        process.exitCode = 1
    })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2))
}

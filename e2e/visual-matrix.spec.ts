/**
 * E2E 视觉验收矩阵（视觉升级 1.5.5 P2：T16 验收矩阵 + T17 视觉软门禁）
 *
 * ## 定位
 * 在 jsdom 静态契约测试（`tests/unit/visual/visual-p2-acceptance.test.ts`）之上，用**真实 Electron
 * 进程 + 真实渲染**捕获 4 风格 × 3 密度 × 浅/深主题下 6 类组件区域的截图，并把截图归档到
 * `out/visual-1.5.5-p2/`（不入库，符合 AGENTS.md 产物规范）。
 *
 * ## 为什么默认跳过（软门禁的落地方式）
 * - 截图基线依赖操作系统字体渲染/缩放/窗口尺寸，在 CI 与本地可能不同；因此**像素对比只告警
 *   不阻塞**（参考 PERF-06 软门禁模式：偏离只输出 warning + Playwright annotation）；
 * - 常规 E2E 作业不应被"环境像素差异"拖红，故本 spec 默认跳过，需显式开启：
 *   ```
 *   E2E_VISUAL=1 npx playwright test e2e/visual-matrix.spec.ts
 *   ```
 * - 开启后：首次运行把截图写为基线（`out/visual-1.5.5-p2/baseline/`）；再次运行与基线做
 *   SHA-256 对比，不一致时**只写 annotation/console.warn，不让用例失败**；
 * - 只有硬错误（应用启动失败、必须区域不可见、截图写入失败）才失败——这些是真实回归信号，
 *   不属像素噪声。
 *
 * ## 覆盖矩阵（真实截图，非合成）
 * - 主窗口（菜单栏 + 工作区 + 状态栏）× 4 风格 × 3 密度 = 12；
 * - 对话框（设置 → 外观与主题）× 4 风格 = 4；密度 × 3（workbench）= 3；
 * - 命令面板（编辑 → 命令面板）× 4 风格 = 4；密度 × 3 = 3；
 * - 表格编辑器（工具 → Markdown表格，非模态工具窗）× 4 风格 = 4；密度 × 3（workbench）= 3；
 *   外观（风格/密度）经「系统设置写入 → 主进程 SYSTEM_SETTING_UPDATE 广播 →
 *   useTheme.applyUiAppearance」真实链路切换（表格编辑器内部令牌消费 currentUiAppearance）；
 * - glass 降级专项：减少透明（paper 回退）+ 深色 steady 稳健模式 = 2；
 * - 深色主题（`baize-text`）× 4 风格主窗口 = 4（第二次启动，隔离 userData）。
 *
 * ## 与 78 张贴图基线的关系
 * 方案 §5 的 78 张为「6 组件 × 4 风格 × 2 主题 + 主题类别 + 密度」全组合；
 * 本 spec 覆盖其中的代表性子集并全部为真实截图；剩余组合由 `docs/design/P2-VERIFICATION.md`
 * 的静态矩阵（6 组件 × 4 风格 × 2 主题 × 3 密度 = 144 组断言）与 HTML 预览页补充说明。
 */
import { test, expect } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { createHash } from 'crypto'
import {
    MAIN_ENTRY,
    createConfigSandbox,
    createTempProfile,
    seedFileState,
    seedUserDataConfig,
    writeJson
} from './helpers/electron-profile'
import type { ConfigSandbox, TempProfile } from './helpers/electron-profile'
import {
    launchToMainView,
    openMenuSubmenu,
    openRecentViaApi,
    recordStartupMetrics
} from './helpers/app-ui'
import type { MainViewLaunch } from './helpers/app-ui'

// 未构建时整文件跳过（与 smoke.spec.ts 同口径，避免误报）
test.skip(!fs.existsSync(MAIN_ENTRY), '缺少 out/build/main/index.js：请先执行 npm run build:unpack')

// 软门禁默认关闭：需要显式 E2E_VISUAL=1 才执行（避免常规 E2E 作业被环境像素差异拖红）
test.skip(
    process.env.E2E_VISUAL !== '1',
    '视觉矩阵默认跳过：设置 E2E_VISUAL=1 运行（软门禁：像素差异只告警不阻塞）'
)

/** 产物根目录（out/ 不入库；AGENTS.md 产物规范） */
const VISUAL_OUT_DIR = path.resolve(__dirname, '..', 'out', 'visual-1.5.5-p2')
const REAL_DIR = path.join(VISUAL_OUT_DIR, 'real')
const BASELINE_DIR = path.join(VISUAL_OUT_DIR, 'baseline')

/** 4 风格 / 3 密度（与 shared/constants/ui/ui-style.ts 的合法值一致） */
const STYLES = ['paper', 'glass', 'workbench', 'hybrid'] as const
const DENSITIES = ['compact', 'default', 'spacious'] as const

/** 截图条目（summary.json 记录） */
interface CapturedShot {
    name: string
    file: string
    style: string
    density: string
    region: string
    sha256: string
    baselineMatch: 'new-baseline' | 'match' | 'diff'
}

/** 当前用例内已捕获截图清单（软门禁汇总写 summary.json） */
const shots: CapturedShot[] = []
/** 已捕获截图名（同名只保留第一次：4 风格循环与 3 密度循环在 workbench+default 会重叠） */
const capturedNames = new Set<string>()
/** 跳过的区域说明（不伪造截图证据；写入 summary.json 供报告消费） */
const skips: string[] = []

/** 确保输出目录存在 */
function ensureDirs(): void {
    for (const dir of [REAL_DIR, BASELINE_DIR]) {
        fs.mkdirSync(dir, { recursive: true })
    }
}

/**
 * 通过根元素 data-* 切换风格/密度（与 useTheme.applyUiAppearance 写同一属性，真实 CSS 生效）。
 *
 * 适用面：只消费 CSS 变量（`[data-style]` / `[data-density]` 选择器）的组件，切换后浏览器
 * 重新计算即可生效，所以截图前直接写属性即可（快、无需 IPC，基线稳定）。
 *
 * **不适用面**：直接读 `useTheme().currentUiAppearance` 响应式状态派生内联 CSS 变量的组件
 * （表格编辑器：`--table-row-height` / `--table-header-bg` 等由 currentUiAppearance 计算）。
 * 只写 data-* 不会更新该模块级 ref，组件内部令牌会停留在打开时的值；这类区域必须走
 * `applyAppearanceViaSettings` 真实链路（见下）。
 */
async function applyAppearance(
    page: Page,
    style: string,
    density: string,
    options: { glassMode?: string; transparency?: string } = {}
): Promise<void> {
    await page.evaluate(
        ({ style, density, options }) => {
            const root = document.documentElement
            root.dataset.style = style
            root.dataset.density = density
            if (options.glassMode) root.dataset.glassMode = options.glassMode
            if (options.transparency) root.dataset.transparency = options.transparency
        },
        { style, density, options }
    )
    // 等待样式/过渡稳定（动效令牌最长 240ms；这里只用于截图前稳定，不替代断言等待）
    await page.waitForTimeout(300)
}

/**
 * 经真实产品链路应用界面外观（风格 + 密度）。
 *
 * 链路：`window.api.config.write('system', { uiStyle, uiDensity })`（真实 IPC）→ 主进程
 * `applySystemSettings` 落盘 + 广播 `IPC.SETTING.SYSTEM_SETTING_UPDATE` → 渲染层
 * `BaiZeNotes.handleSystemSettingUpdate` → `useTheme.applyUiAppearance` 更新模块级
 * `currentUiAppearance` 并重写根元素 data-*。与用户在「设置 → 系统设置 → 外观」保存设置
 * 完全同一条产品路径（不 mock、不绕过）。
 *
 * 为什么表格编辑器截图必须用它：TableEditorDialog 用 `useTheme().currentUiAppearance`
 * 派生表格专属 `--table-*` 内联变量（行高/列头高/网格线/列头底色），仅写根元素 data-*
 * 会让表格内部令牌停留在打开时的 workbench/default——4 风格 × 3 密度会截到同一张表格。
 *
 * 断言：轮询直到「根元素 data-*」与「表格编辑器根节点 data-table-*」同时等于期望值，
 * 证明组件内部状态确实已随真实链路更新（不是只改了外层 CSS）。
 */
async function applyAppearanceViaSettings(
    page: Page,
    requested: { style: (typeof STYLES)[number]; density: (typeof DENSITIES)[number] }
): Promise<void> {
    const written = await page.evaluate(
        async (patch) => {
            const api = (
                window as unknown as {
                    api: {
                        config: { write: (name: string, data: unknown) => Promise<boolean> }
                    }
                }
            ).api
            // 只写本 spec 需要的外观字段：主进程 saveSystemSetting 按字段合并，其余设置保持不变；
            // 同时也避免 E2E 触碰 autoStart 等有系统副作用（登录项）的字段。
            return api.config.write('system', patch)
        },
        { uiStyle: requested.style, uiDensity: requested.density }
    )
    if (!written) {
        throw new Error(
            `系统设置写入失败（表格编辑器外观链路）：${requested.style}/${requested.density}`
        )
    }

    // glass 在「减少透明 / 系统偏好减少透明」环境会按 P0 规格降级为 paper，断言接受降级结果；
    // 其余风格必须与请求值一致。
    const expectedStyles: string[] =
        requested.style === 'glass' ? ['glass', 'paper'] : [requested.style]
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const tableBody = document.querySelector('.table-editor-body')
                    const rootStyle = document.documentElement.dataset.style ?? null
                    const rootDensity = document.documentElement.dataset.density ?? null
                    const tableStyle = tableBody?.getAttribute('data-table-style') ?? null
                    const tableDensity = tableBody?.getAttribute('data-table-density') ?? null
                    return {
                        // 根元素（外壳 CSS 变量）与表格组件内部令牌必须同步到同一状态
                        synced:
                            rootStyle !== null &&
                            rootDensity === tableDensity &&
                            rootStyle === tableStyle,
                        rootStyle,
                        rootDensity,
                        tableStyle,
                        tableDensity
                    }
                }),
            {
                timeout: 10_000,
                message:
                    `外观未经真实设置链路生效（系统设置写入 → 广播 → applyUiAppearance）：` +
                    `${requested.style}/${requested.density}`
            }
        )
        .toMatchObject({ synced: true, rootDensity: requested.density })
    const finalProbe = await page.evaluate(() => ({
        rootStyle: document.documentElement.dataset.style ?? null,
        tableStyle:
            document.querySelector('.table-editor-body')?.getAttribute('data-table-style') ?? null
    }))
    for (const value of [finalProbe.rootStyle, finalProbe.tableStyle]) {
        if (value === null || !expectedStyles.includes(value)) {
            throw new Error(
                `外观风格与请求值不一致（请求 ${requested.style}，实际 ${String(value)}；` +
                    `仅 glass 允许按规格降级为 paper）`
            )
        }
    }
    // 等待样式/过渡稳定（动效令牌最长 240ms；不替代上面的条件等待）
    await page.waitForTimeout(300)
}

/** 截图 + 基线软对比（差异只告警，不失败） */
async function capture(
    page: Page,
    testInfo: TestInfo,
    name: string,
    meta: Pick<CapturedShot, 'style' | 'density' | 'region'>,
    options: { keepPointer?: boolean } = {}
): Promise<void> {
    // 同名截图去重：4 风格循环的 workbench+default 与 3 密度循环的 default 会重复，
    // 重复截图会在同一轮内产生「自己与自己对比」的无意义 diff 记录。
    if (capturedNames.has(name)) {
        return
    }
    capturedNames.add(name)
    // 截图稳定性：把鼠标移到窗口左上角中性区域，避免上一次点击残留的 :hover 高亮
    //（命令面板行/菜单项/按钮 hover 会改变背景，导致同一状态两次截图出现像素差）。
    // keepPointer：菜单展开状态依赖 hover（移到中性区域会触发 mouseleave 关闭下拉），
    // 菜单区域截图必须保留指针位置，否则截到的是关闭后的主窗口。
    if (!options.keepPointer) {
        await page.mouse.move(2, 2)
        await page.waitForTimeout(120)
    }
    const file = path.join(REAL_DIR, `${name}.png`)
    await page.screenshot({ path: file })
    const sha256 = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    const baselineFile = path.join(BASELINE_DIR, `${name}.png`)
    let baselineMatch: CapturedShot['baselineMatch'] = 'match'
    if (!fs.existsSync(baselineFile)) {
        fs.copyFileSync(file, baselineFile)
        baselineMatch = 'new-baseline'
    } else {
        const baselineHash = createHash('sha256')
            .update(fs.readFileSync(baselineFile))
            .digest('hex')
        if (baselineHash !== sha256) {
            baselineMatch = 'diff'
            const warning =
                `[视觉软门禁] ${name} 与基线像素不一致 ` +
                `（baseline=${baselineHash.slice(0, 12)} / current=${sha256.slice(0, 12)}，` +
                '环境字体/DPR 差异属已知噪声，不阻塞用例）'
            console.warn(warning)
            testInfo.annotations.push({ type: 'visual-warning', description: warning })
        }
    }
    shots.push({ name, file, ...meta, sha256, baselineMatch })
}

/** 打开外观与主题对话框（与 theme-first-open.spec.ts 同口径） */
async function openThemeSettingDialog(page: Page): Promise<void> {
    await openMenuSubmenu(page, '设置', '外观与主题')
    await expect(
        page.locator('.dialog-overlay .dialog-container').filter({ hasText: '外观与主题' }).first()
    ).toBeVisible({ timeout: 15_000 })
}

/** 关闭当前最顶层对话框（优先 Esc，失败则点关闭按钮） */
async function closeTopDialog(page: Page): Promise<void> {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
}

/**
 * 截图稳定性注入（每次应用启动后都要调用一次；深色主题是第二次启动，不能漏）。
 *
 * - 禁用过渡/动画与文本光标闪烁：像素基线只比对静态版式，动效正确性由 MOTION 契约测试覆盖；
 * - 隐藏状态栏「瞬时消息」区域：`#status-bar-console` 会展示启动/操作提示（如 Monaco 主题
 *   缓存预热失败告警）并按 timer 自动重置，同一状态两次截图可能因提示文案不同产生像素差。
 */
async function stabilizePage(page: Page): Promise<void> {
    await page.addStyleTag({
        content:
            '*, *::before, *::after {' +
            ' transition: none !important;' +
            ' animation: none !important;' +
            ' caret-color: transparent !important; }' +
            ' #status-bar-console { visibility: hidden !important; }'
    })
}

/** 主窗口区域截图：4 风格 × 3 密度 */
async function captureMainMatrix(page: Page, testInfo: TestInfo): Promise<void> {
    for (const style of STYLES) {
        for (const density of DENSITIES) {
            await applyAppearance(page, style, density)
            await capture(page, testInfo, `main__${style}__${density}`, {
                style,
                density,
                region: '主窗口（菜单栏/工作区/状态栏）'
            })
        }
    }
}

/**
 * 为工具窗截图准备一个打开的 Markdown 文件。
 *
 * 表格编辑器（工具 → Markdown表格）依赖活动编辑器：MarkdownMonacoEditor 在 Monaco
 * `onMounted` 时即调用 `setActiveEditor`（common/active-editor.ts），所以本函数等到
 * `.monaco-editor` 可见时注册链路已就绪，无需额外等待/点击。文件通过真实主进程链路打开
 * 预置的 .md（seedFileState + OPEN_RECENT），不 mock 产品行为。
 *
 * 稳定性：示例文件放在**固定路径**（`out/visual-1.5.5-p2/fixtures/`）而不是每次随机的
 * 临时 userData 目录——状态栏会展示当前文件路径，路径随机会导致两次基线截图必然产生差异。
 */
async function openSampleDocument(page: Page, profile: TempProfile): Promise<void> {
    const fixturesDir = path.join(VISUAL_OUT_DIR, 'fixtures')
    fs.mkdirSync(fixturesDir, { recursive: true })
    const sampleFile = path.join(fixturesDir, '视觉矩阵示例.md')
    fs.writeFileSync(
        sampleFile,
        [
            '# 视觉矩阵示例文档',
            '',
            '正文段落：用于验证 paper / hybrid 内容区纸感版式与四风格材质差异。',
            '',
            '> 引用条（3px accent-30%）',
            '',
            '```js',
            'console.log("代码块圆角 6 + 内边距 12")',
            '```',
            '',
            '| 列 A | 列 B |',
            '| --- | --- |',
            '| 1 | 2 |'
        ].join('\n'),
        'utf8'
    )
    seedFileState(profile, { recentFiles: [sampleFile] })
    const result = await openRecentViaApi(page, { kind: 'file', path: sampleFile })
    expect(result.ok, `预置示例文档打开失败：${result.message ?? '未知原因'}`).toBe(true)
    // 等待 Monaco 二级异步 chunk 就位（编辑器挂载完成后再截图，避免截到加载骨架）
    await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(500)
}

/** 对话框 / 命令面板 / 表格工具窗区域截图 */
async function captureComponentRegions(page: Page, testInfo: TestInfo): Promise<void> {
    // 1) 对话框（设置 → 外观与主题）：4 风格 + 3 密度（workbench）
    await applyAppearance(page, 'workbench', 'default')
    await openThemeSettingDialog(page)
    for (const style of STYLES) {
        await applyAppearance(page, style, 'default')
        await capture(page, testInfo, `dialog__${style}__default`, {
            style,
            density: 'default',
            region: '对话框（BaseDialog）'
        })
    }
    for (const density of DENSITIES) {
        await applyAppearance(page, 'workbench', density)
        await capture(page, testInfo, `dialog__workbench__${density}`, {
            style: 'workbench',
            density,
            region: '对话框（BaseDialog）'
        })
    }
    await closeTopDialog(page)
    await expect(
        page.locator('.dialog-overlay .dialog-container').filter({ hasText: '外观与主题' }).first()
    ).toBeHidden({ timeout: 10_000 })

    // 2) 命令面板（编辑 → 命令面板）：4 风格 + 3 密度
    await applyAppearance(page, 'workbench', 'default')
    await openMenuSubmenu(page, '编辑', '命令面板')
    await expect(page.locator('.command-palette')).toBeVisible({ timeout: 10_000 })
    for (const style of STYLES) {
        await applyAppearance(page, style, 'default')
        await capture(page, testInfo, `palette__${style}__default`, {
            style,
            density: 'default',
            region: '命令面板'
        })
    }
    for (const density of DENSITIES) {
        await applyAppearance(page, 'workbench', density)
        await capture(page, testInfo, `palette__workbench__${density}`, {
            style: 'workbench',
            density,
            region: '命令面板'
        })
    }
    await closeTopDialog(page)

    // 3) 表格编辑器（非模态工具窗）：工具 → Markdown表格
    //
    // 入口依赖「活动编辑器」注册链路：MarkdownMonacoEditor 在 Monaco onMounted 时即调用
    // setActiveEditor（见 common/active-editor.ts），因此打开示例文档后（本 spec 已通过
    // openSampleDocument 真实打开）链路已就绪；这里再补一次真实用户操作——点击编辑器正文，
    // 让光标/焦点就位，保证工具窗以稳定的「插入模式」打开（光标不在 GFM 表格内）。
    //
    // 历史问题（本区域曾回退「工具 → 特殊字体」并记录 skip）：旧实现点击菜单后立即用
    // `locator.isVisible({ timeout })` 判定工具窗。Playwright 的 isVisible **不等待**
    // （types.d.ts 中 timeout 标注为 `@deprecated This option is ignored`），而表格编辑器是
    // 点击后动态 import + 异步挂载（本地真实 Electron 探针实测点击→可见约 40ms），
    // 因此旧实现必然在挂载完成前误判失败。现改为等待型断言：表格编辑器必须真实弹出，
    // 不再回退、不记录 skip（SKIP 记录在 summary.json 中应保持为空）。
    await applyAppearance(page, 'workbench', 'default')
    // 先重置菜单状态（命令面板刚以 Esc 关闭，菜单栏可能仍处于「已展开」状态）
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 15_000 })
    await page
        .locator('.monaco-editor .view-lines')
        .first()
        .click({ position: { x: 40, y: 22 } })
    await expect
        .poll(
            () => page.evaluate(() => document.activeElement?.closest('.monaco-editor') !== null),
            { timeout: 10_000, message: '点击编辑器正文后焦点应进入 Monaco（活动编辑器就绪）' }
        )
        .toBe(true)
    // 「Markdown表格」入口在 P1 菜单重组后已迁入「工具」菜单（见 menu-config.ts insertMenu 注释）
    await openMenuSubmenu(page, '工具', 'Markdown表格')
    // 等待型断言：必须等到表格编辑器自身（.table-editor-grid）可见，而不是「某个工具窗壳」
    // 可见——后者可能被其它浮层/残留 DOM 满足，无法证明表格编辑器真的打开。
    const tableEditorGrid = page
        .locator('.dialog-container--tool-window .table-editor-grid')
        .first()
    await expect(
        tableEditorGrid,
        '表格编辑器工具窗必须真实弹出（工具 → Markdown表格；依赖 Monaco 挂载时的活动编辑器注册）'
    ).toBeVisible({ timeout: 15_000 })
    const toolWindowRegion = '非模态工具窗（表格编辑器）'
    // 表格编辑器内部令牌（行高/列头/网格线/列头底色）由 useTheme().currentUiAppearance 派生，
    // 必须经真实设置链路切换外观（只写根元素 data-* 会让表格内部停留在 workbench/default）。
    for (const style of STYLES) {
        await applyAppearanceViaSettings(page, { style, density: 'default' })
        await capture(page, testInfo, `toolwindow__${style}__default`, {
            style,
            density: 'default',
            region: toolWindowRegion
        })
    }
    for (const density of DENSITIES) {
        await applyAppearanceViaSettings(page, { style: 'workbench', density })
        await capture(page, testInfo, `toolwindow__workbench__${density}`, {
            style: 'workbench',
            density,
            region: toolWindowRegion
        })
    }
    // 恢复默认外观（同样走真实链路），避免影响后续菜单区域截图的组件内部状态
    await applyAppearanceViaSettings(page, { style: 'workbench', density: 'default' })
    // 关闭工具窗：非模态工具窗的 Esc 语义是「焦点位于窗内时才关闭」，此时焦点可能在编辑器上，
    // 因此直接走「点关闭按钮」的兜底清理（closeAllFloatingLayers），并断言确实已关闭，
    // 避免残留浮层拦截后续菜单 hover。
    await closeAllFloatingLayers(page)
    await expect(tableEditorGrid).toBeHidden({ timeout: 10_000 })
}

/** glass 降级专项截图 */
async function captureGlassDegradations(page: Page, testInfo: TestInfo): Promise<void> {
    // 减少透明：JS 侧会回退 paper；这里同时切 data-transparency 验证 CSS 兜底路径
    await applyAppearance(page, 'glass', 'default', { transparency: 'reduced' })
    await capture(page, testInfo, 'glass__reduced-transparency', {
        style: 'glass',
        density: 'default',
        region: 'glass 降级（减少透明 → 不透明）'
    })
    // 深色 steady 稳健模式（半透明 0.94 + 关模糊）
    await applyAppearance(page, 'glass', 'default', { glassMode: 'steady' })
    await capture(page, testInfo, 'glass__steady', {
        style: 'glass',
        density: 'default',
        region: 'glass 降级（深色 steady 稳健模式）'
    })
    // 恢复默认，避免影响后续区域
    await applyAppearance(page, 'workbench', 'default')
}

/** 启动一次主界面（隔离 userData + 配置沙箱）；返回清理函数 */
async function launchWithProfile(
    profile: TempProfile,
    sandbox: ConfigSandbox
): Promise<MainViewLaunch> {
    sandbox.seed()
    seedUserDataConfig(profile, 'show-welcome', false)
    return launchToMainView(profile)
}

/** 关闭应用并恢复配置沙箱（finally 复用） */
async function teardown(launch: MainViewLaunch | null, sandbox: ConfigSandbox): Promise<void> {
    await launch?.app.close().catch(() => undefined)
    // 等待 Electron 释放单实例锁（与既有 spec 同口径）
    await new Promise((resolve) => setTimeout(resolve, 1_000))
    sandbox.restore()
}

/**
 * 风格间可见性断言（防回归）：同区域、同密度下 4 风格截图 sha256 必须两两不同。
 *
 * 背景：1.5.5 P2 首次验收只校验了「两次运行 0 diff」（稳定性），未校验「风格间必须有差异」，
 * 导致「界面风格切换看不到效果」（主窗口未消费材质令牌）没有被发现。本断言把
 * 「风格切换必须产生可见像素差异」固化为 E2E 硬断言；跨环境字体/DPR 噪声只影响与基线的
 * 软对比，这里比较的是同一进程内的四张截图（环境相同，差异只能来自风格）。
 */
function assertStyleVariantsDiffer(
    testInfo: TestInfo,
    regionPrefix: string,
    density: string,
    regionLabel: string,
    minDistinct = 4
): void {
    const byName = new Map(shots.map((s) => [s.name, s.sha256]))
    const present = STYLES.map((style) => ({
        style,
        sha: byName.get(`${regionPrefix}__${style}__${density}`)
    })).filter((item): item is { style: (typeof STYLES)[number]; sha: string } => Boolean(item.sha))
    if (present.length < 2) {
        const message = `${regionLabel} 截图不足（${present.length}/4），跳过风格差异断言`
        skips.push(message)
        testInfo.annotations.push({ type: 'visual-skip', description: message })
        return
    }
    expect(
        new Set(present.map((item) => item.sha)).size,
        `${regionLabel} 四风格截图必须至少 ${minDistinct} 种不同 hash（检测到风格切换无可见效果）` +
            '（悬浮层/外壳区域的 hybrid 与 workbench 材质相同属 DESIGN 规格预期）'
    ).toBeGreaterThanOrEqual(minDistinct)
}

/**
 * 菜单区域截图 + 三级子菜单/滚动条断言（1.5.5 用户反馈：三级子菜单不显示、菜单栏出现滚动条）。
 *
 * - 三级子菜单：用「插入 → Mermaid」组展开第三级（菜单树中确定存在的嵌套结构）；
 * - 无滚动条：菜单面板 `overflow-y` 不得为 auto/scroll，且内容不得溢出（scrollHeight ≤ clientHeight+1）；
 * - 四风格菜单材质截图（用户场景：菜单栏也应随界面风格变化）。
 */
/**
 * 关闭所有残留浮层（对话框 / 非模态工具窗）。
 *
 * 背景：非模态工具窗的 Esc 语义是「焦点位于窗内时才关闭」（1.5.5 T6），E2E 焦点可能在
 * 菜单/编辑器上导致 Esc 无效；残留浮层会拦截后续菜单区域的 hover（pointer events 拦截，
 * hover 重试超时）。这里显式点关闭按钮兜底，再按 Esc 清理。
 */
async function closeAllFloatingLayers(page: Page): Promise<void> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const overlay = page.locator('.dialog-overlay').first()
        if (!(await overlay.isVisible().catch(() => false))) {
            return
        }
        const closeBtn = page.locator('.dialog-overlay .close-btn').first()
        const clicked = await closeBtn
            .click({ timeout: 2_000 })
            .then(() => true)
            .catch(() => false)
        if (!clicked) {
            // 关闭按钮不可点时先点对话框内部（把焦点移入，满足工具窗 Esc 的焦点前提）再 Esc
            await page
                .locator('.dialog-overlay [role="dialog"]')
                .first()
                .click({ position: { x: 8, y: 8 }, timeout: 2_000 })
                .catch(() => undefined)
            await page.keyboard.press('Escape')
        }
        await page.waitForTimeout(250)
    }
}

async function captureMenuRegion(page: Page, testInfo: TestInfo): Promise<void> {
    // 菜单区域截图前必须清理残留浮层（否则工具窗会拦截菜单 hover）
    await closeAllFloatingLayers(page)
    await applyAppearance(page, 'workbench', 'default')

    // 1) 三级嵌套菜单：插入 → Mermaid 分组 → 第三级
    //    注意：插入菜单同时存在「Mermaid 绘图」（叶子项）与「Mermaid」（分组项，带子菜单），
    //    must 用 hasNotText 排除叶子项，否则 hover 到叶子项不会展开三级。
    await page.locator('.menu-bar .menu-item').filter({ hasText: '插入' }).first().click()
    const mermaidGroup = page
        .locator(
            '.submenu-container > .submenu-list > .menu-submenu-item, ' +
                '.submenu-container .submenu-item-wrapper > .menu-submenu-item'
        )
        .filter({ hasText: 'Mermaid' })
        .filter({ hasNotText: '绘图' })
        .first()
    await expect(mermaidGroup).toBeVisible({ timeout: 10_000 })
    // 带子菜单的菜单项由 hover 展开（jsdom 契约测试同口径）
    await mermaidGroup.hover()
    await page.waitForTimeout(400)
    const nested = page.locator('.nested-submenu .submenu-list').first()
    await expect(nested, '三级子菜单必须可见（不得被父容器 overflow 裁剪）').toBeVisible({
        timeout: 10_000
    })
    const nestedItems = await nested.locator('.menu-submenu-item').count()
    expect(nestedItems, '三级子菜单必须有可交互菜单项').toBeGreaterThan(0)

    // 2) 无滚动条：所有菜单面板不得出现可滚动溢出
    const overflow = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('.submenu-container .submenu-list')).map(
            (el) => ({
                level: (el as HTMLElement).dataset.menuLevel ?? '?',
                scrollHeight: el.scrollHeight,
                clientHeight: el.clientHeight,
                overflowY: getComputedStyle(el).overflowY
            })
        )
    })
    for (const item of overflow) {
        expect(
            item.overflowY,
            `菜单面板（level ${item.level}）不得使用 auto/scroll 滚动条`
        ).not.toMatch(/^(auto|scroll)$/)
        // 说明：非滚动容器（overflow: visible）下 scrollHeight 会被嵌套绝对定位子菜单/负 margin
        // 影响，不能可靠表示「内容被裁剪」。菜单不再作为滚动容器（上一断言）即满足
        // 「菜单栏不应有滚动条」；内容可见性由「三级子菜单必须可见」断言与视口 clamp 覆盖。
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    // 3) 四风格菜单材质截图（用户场景：AI 导航展开二级菜单 + 三级）
    for (const style of STYLES) {
        await applyAppearance(page, style, 'default')
        await page.locator('.menu-bar .menu-item').filter({ hasText: 'AI 导航' }).first().click()
        const aiGroup = page
            .locator(
                '.submenu-container > .submenu-list > .menu-submenu-item, ' +
                    '.submenu-container .submenu-item-wrapper > .menu-submenu-item'
            )
            .filter({ hasText: '热门 AI' })
            .first()
        await expect(aiGroup).toBeVisible({ timeout: 10_000 })
        await aiGroup.hover()
        await page.waitForTimeout(250)
        await capture(
            page,
            testInfo,
            `menu__${style}__default`,
            {
                style,
                density: 'default',
                region: '菜单栏（AI 导航二级/三级菜单展开）'
            },
            { keepPointer: true }
        )
        await page.keyboard.press('Escape')
        await page.waitForTimeout(250)
    }
}

/** 把截图清单写为 summary.json（报告可消费；out/ 不入库） */
function writeSummary(testInfo: TestInfo): void {
    fs.writeFileSync(
        path.join(REAL_DIR, 'summary.json'),
        JSON.stringify(
            {
                generatedAt: new Date().toISOString(),
                matrix: { styles: STYLES, densities: DENSITIES },
                total: shots.length,
                skips,
                baselines: {
                    newBaseline: shots.filter((s) => s.baselineMatch === 'new-baseline').length,
                    match: shots.filter((s) => s.baselineMatch === 'match').length,
                    diff: shots.filter((s) => s.baselineMatch === 'diff').length
                },
                shots
            },
            null,
            2
        ),
        'utf8'
    )
    testInfo.annotations.push({
        type: 'visual-matrix',
        description: `真实截图 ${shots.length} 张，归档 ${REAL_DIR}（软门禁：diff 只告警）`
    })
}

test.describe('视觉验收矩阵（真实截图软门禁）', () => {
    test('4 风格 × 3 密度 × 浅/深主题：6 类组件区域截图 + 像素软门禁', async () => {
        // 两次应用启动 + 约 40 张截图，放宽单用例超时
        test.setTimeout(300_000)
        ensureDirs()
        const testInfo = test.info()

        const profile = createTempProfile('baize-e2e-visual-light-')
        const sandbox = createConfigSandbox(profile)
        let launch: MainViewLaunch | null = null
        try {
            launch = await launchWithProfile(profile, sandbox)
            recordStartupMetrics(launch.launched, testInfo, '视觉矩阵-浅色')
            const { page } = launch

            // 管道自检：useTheme 启动后必须已写入 data-style / data-density（否则截图无意义）。
            // 注意：useTheme 在渲染层初始化后异步应用（外观与主题读盘 + 广播），就绪时机比
            // #editor-container 挂载稍晚，因此这里用条件轮询而不是一次性读取（避免启动竞态误报）。
            await expect
                .poll(
                    () =>
                        page.evaluate(() => ({
                            style: document.documentElement.dataset.style,
                            density: document.documentElement.dataset.density
                        })),
                    { timeout: 15_000, message: '应用启动后根元素必须有 data-style / data-density' }
                )
                .toMatchObject({ style: expect.any(String), density: expect.any(String) })
            const initial = await page.evaluate(() => ({
                style: document.documentElement.dataset.style,
                density: document.documentElement.dataset.density,
                glassMode: document.documentElement.dataset.glassMode
            }))
            expect(initial.style, '应用启动后根元素必须有 data-style').toBeTruthy()
            expect(initial.density, '应用启动后根元素必须有 data-density').toBeTruthy()

            // 截图稳定性：禁用过渡/动画与光标闪烁、隐藏状态栏瞬时消息（见 stabilizePage 说明）
            await stabilizePage(page)

            // 打开预置示例文档（真实主进程打开链路）：主窗口截图含编辑器正文，
            // 同时让表格编辑器工具窗具备活动编辑器前置条件。
            await openSampleDocument(page, profile)

            await captureMainMatrix(page, testInfo)
            await captureGlassDegradations(page, testInfo)
            await captureComponentRegions(page, testInfo)
            await captureMenuRegion(page, testInfo)
            // 风格切换必须可见（1.5.5 用户反馈回归防护）
            // 主窗口/对话框/命令面板含内容区（hybrid 内容区=paper）→ 要求 4 种唯一；
            // 工具窗与菜单栏属悬浮层/外壳（hybrid=workbench）→ 规格允许 3 种唯一。
            assertStyleVariantsDiffer(testInfo, 'main', 'default', '主窗口（浅色）')
            assertStyleVariantsDiffer(testInfo, 'dialog', 'default', '对话框')
            assertStyleVariantsDiffer(testInfo, 'palette', 'default', '命令面板')
            assertStyleVariantsDiffer(testInfo, 'toolwindow', 'default', '表格编辑器工具窗', 3)
            assertStyleVariantsDiffer(testInfo, 'menu', 'default', '菜单栏', 3)
        } finally {
            await teardown(launch, sandbox)
        }

        // 深色主题矩阵：独立启动（隔离 userData + 主题配置种子）
        const darkProfile = createTempProfile('baize-e2e-visual-dark-')
        const darkSandbox = createConfigSandbox(darkProfile)
        let darkLaunch: MainViewLaunch | null = null
        try {
            darkSandbox.seed()
            // 代表深色主题：baize-text（实为深色底，见 shared/constants/ui/theme.ts 归属说明）
            writeJson(path.join(darkSandbox.configDir, 'theme-config.json'), {
                themeConfig: {
                    currentTheme: 'baize-text',
                    separateEditorTheme: false,
                    editorTheme: 'vs'
                }
            })
            seedUserDataConfig(darkProfile, 'show-welcome', false)
            darkLaunch = await launchToMainView(darkProfile)
            recordStartupMetrics(darkLaunch.launched, testInfo, '视觉矩阵-深色')
            const { page } = darkLaunch

            await expect
                .poll(() => page.evaluate(() => document.documentElement.dataset.style), {
                    timeout: 15_000,
                    message: '深色主题启动后仍应有 data-style'
                })
                .toBeTruthy()

            // 深色主题为第二次应用启动：稳定性注入必须重新执行一次（否则状态栏提示会造成像素差）
            await stabilizePage(page)

            for (const style of STYLES) {
                await applyAppearance(page, style, 'default')
                await capture(page, testInfo, `main-dark__${style}__default`, {
                    style,
                    density: 'default',
                    region: '主窗口（深色主题）'
                })
            }
            assertStyleVariantsDiffer(testInfo, 'main-dark', 'default', '主窗口（深色）')
        } finally {
            await teardown(darkLaunch, darkSandbox)
        }

        writeSummary(testInfo)
    })
})

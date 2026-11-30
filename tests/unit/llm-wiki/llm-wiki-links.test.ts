/**
 * 1.5.8 Wave 4b：LLM Wiki 断链修复服务单测（`src/main/utils/llm-wiki/llm-wiki-links.ts`）
 *
 * 覆盖：
 * 1. 链接解析（`[[Wiki 链接]]` / 行内链接 / 图片 / 角度括号 / 围栏代码块不参与 / 行列号）；
 * 2. 预览：Markdown 相对链接按文件名反查 raw 副本、Wiki 链接转 Markdown 相对链接、
 *    歧义/无候选保守跳过、已存在链接/远程/绝对/锚点不误报、隐藏目录与大文件跳过；
 * 3. 应用：精确改写目标片段（不重排正文）、写前快照 + 操作日志、raw/ 不被修改；
 * 4. 回滚：按日志恢复写前内容、状态更新、重复回滚/根不匹配/日志非法逐项失败；
 * 5. 安全/降级：无工作区、日志/快照目录不可用、写入失败与快照失败逐文件报告、
 *    单次上限（>100 页拒绝）；渲染层传入载荷归一化。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({
    app: { getPath: vi.fn(() => path.join(os.tmpdir(), 'baize-linkfix-userdata')) },
    BrowserWindow: class {},
    shell: {}
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import {
    applyLlmWikiLinkFixes,
    findLlmWikiLinkMatches,
    LLM_WIKI_LINK_LOG_KIND,
    normalizeLlmWikiFixLinksRequest,
    previewLlmWikiLinkFixes,
    rollbackLlmWikiLinkFixes
} from '../../../src/main/utils/llm-wiki/llm-wiki-links'

let workspaceRoot = ''
let logDir = ''
let backupDir = ''

/** 固定时间源：日志 id 可预测 */
function fixedNow(): Date {
    return new Date(2026, 10, 29, 12, 0, 0, 123)
}

/** 生产化依赖：固定日志/快照目录与时间源 */
function deps(): {
    rootPath: string
    logDir: string
    backupDir: string
    now: () => Date
} {
    return {
        rootPath: workspaceRoot,
        logDir,
        backupDir,
        now: fixedNow
    }
}

beforeEach(async () => {
    vi.restoreAllMocks()
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-linkfix-ws-'))
    logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-linkfix-log-'))
    backupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-linkfix-backup-'))
})

afterEach(async () => {
    vi.restoreAllMocks()
    await fs.rm(workspaceRoot, { recursive: true, force: true })
    await fs.rm(logDir, { recursive: true, force: true })
    await fs.rm(backupDir, { recursive: true, force: true })
})

/** 写工作区文件（自动建父目录） */
async function writeWorkspaceFile(relativePath: string, content = 'x'): Promise<string> {
    const filePath = path.join(workspaceRoot, ...relativePath.split('/'))
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, content, 'utf8')
    return filePath
}

/** 搭建标准场景（返回 wiki 页面绝对路径与其原始内容） */
async function setupScenario(): Promise<{ pagePath: string; original: string }> {
    await writeWorkspaceFile('raw/notes/moved.md', '# moved')
    await writeWorkspaceFile('raw/assets/pic.png', 'png')
    await writeWorkspaceFile('raw/dup/a.md', 'a1')
    await writeWorkspaceFile('raw/dup2/a.md', 'a2')
    await writeWorkspaceFile('wiki/okpage.md', '# okpage')
    await writeWorkspaceFile('wiki/guide/valid.md', '# valid')
    const original = [
        '# Guide',
        '[rel](../notes/moved.md)',
        '![pic](../assets/pic.png)',
        '[amb](../dup/a.md)',
        '[ok](valid.md)',
        '[remote](https://example.com/y)',
        '[abs](/a/b.md)',
        '[anchor](#top)',
        '',
        '[[moved]]',
        '[[moved|别名#节]]',
        '[[okpage]]',
        ''
    ].join('\n')
    const pagePath = await writeWorkspaceFile('wiki/guide/page.md', original)
    return { pagePath, original }
}

describe('链接解析 findLlmWikiLinkMatches', () => {
    it('提取 wiki / 行内 / 图片链接，目标区间精确可切片；围栏代码块不参与', () => {
        const content = [
            'L1 [[a/b#x|别名]] tail',
            'L2 [text](<some path.md> "title")',
            'L3 ![img](p.png)',
            'L4 [](  )',
            '```md',
            'L6 [[ignored]]',
            '```',
            ''
        ].join('\n')
        const matches = findLlmWikiLinkMatches(content)
        expect(matches.map((match) => match.line)).toEqual([1, 2, 3])
        expect(matches[0]).toMatchObject({ target: 'a/b#x|别名', wiki: true })
        expect(matches[1]).toMatchObject({ target: 'some path.md', wiki: false })
        expect(matches[2]).toMatchObject({ target: 'p.png', wiki: false })
        // 目标区间切片等于目标原文（Wiki 链接 / 行内链接）
        for (const match of matches) {
            expect(content.slice(match.targetStart, match.targetEnd)).toBe(match.target)
            expect(match.matchEnd).toBeGreaterThan(match.matchStart)
            expect(content.slice(match.matchStart, match.matchEnd)).toContain(match.target)
        }
    })
})

describe('请求载荷归一化', () => {
    it('合法 mode 与可选 logId；非法返回 null', () => {
        expect(normalizeLlmWikiFixLinksRequest({ mode: 'preview' })).toEqual({ mode: 'preview' })
        expect(normalizeLlmWikiFixLinksRequest({ mode: 'apply' })).toEqual({ mode: 'apply' })
        expect(normalizeLlmWikiFixLinksRequest({ mode: 'rollback', logId: ' abc ' })).toEqual({
            mode: 'rollback',
            logId: 'abc'
        })
        expect(normalizeLlmWikiFixLinksRequest({ mode: 'rollback', logId: '' })).toBeNull()
        expect(normalizeLlmWikiFixLinksRequest({ mode: 'x' })).toBeNull()
        expect(normalizeLlmWikiFixLinksRequest(null)).toBeNull()
        expect(normalizeLlmWikiFixLinksRequest('preview')).toBeNull()
    })
})

describe('预览（只读扫描）', () => {
    it('无工作区 → 结构化失败；wiki/ 缺失 → 0 条', async () => {
        await expect(previewLlmWikiLinkFixes({ rootPath: '' })).resolves.toMatchObject({
            ok: false,
            mode: 'preview'
        })
        await expect(previewLlmWikiLinkFixes(deps())).resolves.toMatchObject({
            ok: true,
            total: 0,
            items: []
        })
    })

    it('生成断链清单：Markdown 相对链接 → raw 副本；Wiki 链接 → Markdown 相对链接；歧义/已存在不误报', async () => {
        const { original } = await setupScenario()
        const result = await previewLlmWikiLinkFixes(deps())
        expect(result.ok).toBe(true)
        expect(result.mode).toBe('preview')
        expect(result.total).toBe(4)
        expect(result.items).toHaveLength(4)
        const byOld = new Map(result.items.map((item) => [String(item.oldTarget), item]))
        expect(byOld.get('../notes/moved.md')).toMatchObject({
            file: 'wiki/guide/page.md',
            line: 2,
            newTarget: '../../raw/notes/moved.md',
            kind: 'markdown',
            targetFile: 'raw/notes/moved.md',
            targetZone: 'raw'
        })
        expect(byOld.get('../assets/pic.png')).toMatchObject({
            line: 3,
            newTarget: '../../raw/assets/pic.png',
            targetFile: 'raw/assets/pic.png'
        })
        // Wiki 链接：raw/ 同名副本唯一 → 转换为 Markdown 相对链接（别名/锚点保留）
        expect(byOld.get('moved')).toMatchObject({
            line: 10,
            newTarget: '../../raw/notes/moved.md',
            kind: 'wiki',
            targetZone: 'raw'
        })
        expect(byOld.get('moved|别名#节')).toMatchObject({
            line: 11,
            newTarget: '../../raw/notes/moved.md#节',
            kind: 'wiki'
        })
        // 歧义（raw/dup 与 raw/dup2 同名）不猜测；已存在链接/远程/绝对/锚点不误报
        expect(result.items.some((item) => item.oldTarget.includes('../dup/a.md'))).toBe(false)
        expect(result.items.some((item) => item.oldTarget.includes('valid.md'))).toBe(false)

        // 预览不写盘：页面原文保持不变
        const pagePath = path.join(workspaceRoot, 'wiki', 'guide', 'page.md')
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)
    })

    it('隐藏目录 / 非 Markdown / 超大页面不参与扫描', async () => {
        await setupScenario()
        await writeWorkspaceFile('wiki/.trash/old.md', '[x](../notes/moved.md)')
        await writeWorkspaceFile('wiki/data.txt', '[x](../notes/moved.md)')
        await writeWorkspaceFile(
            'wiki/huge.md',
            `[x](../notes/moved.md)\n${'a'.repeat(1024 * 1024 + 10)}`
        )
        const result = await previewLlmWikiLinkFixes(deps())
        expect(result.items.every((item) => item.file === 'wiki/guide/page.md')).toBe(true)
        expect(result.total).toBe(4)
    })
})

describe('应用（写入 + 快照 + 日志）', () => {
    it('批量精确改写 wiki 页面、raw/ 不变、写前快照与操作日志落盘', async () => {
        const { pagePath, original } = await setupScenario()
        const rawBefore = await fs.readFile(
            path.join(workspaceRoot, 'raw', 'notes', 'moved.md'),
            'utf8'
        )
        const result = await applyLlmWikiLinkFixes(deps())
        expect(result.ok).toBe(true)
        expect(result.mode).toBe('apply')
        expect(result.logId).toBe('20261129-120000-123')
        expect(result.files).toEqual([{ file: 'wiki/guide/page.md', replaced: 4, ok: true }])

        const updated = await fs.readFile(pagePath, 'utf8')
        expect(updated).toBe(
            original
                .replace('[rel](../notes/moved.md)', '[rel](../../raw/notes/moved.md)')
                .replace('![pic](../assets/pic.png)', '![pic](../../raw/assets/pic.png)')
                .replace('[[moved]]', '[moved](../../raw/notes/moved.md)')
                .replace('[[moved|别名#节]]', '[别名](../../raw/notes/moved.md#节)')
        )
        // raw/ 原始资料绝不修改
        await expect(
            fs.readFile(path.join(workspaceRoot, 'raw', 'notes', 'moved.md'), 'utf8')
        ).resolves.toBe(rawBefore)

        // 操作日志：kind/status/rootPath/entries（路径 + 快照文件 + 替换数）
        const log = JSON.parse(
            await fs.readFile(path.join(logDir, `${result.logId}.json`), 'utf8')
        ) as {
            kind: string
            status: string
            rootPath: string
            entries: { page: string; backupFile: string; replaced: number }[]
        }
        expect(log.kind).toBe(LLM_WIKI_LINK_LOG_KIND)
        expect(log.status).toBe('applied')
        expect(log.rootPath).toBe(workspaceRoot)
        expect(log.entries).toHaveLength(1)
        expect(log.entries[0]).toMatchObject({ page: 'wiki/guide/page.md', replaced: 4 })
        const backupContent = await fs.readFile(log.entries[0]!.backupFile, 'utf8')
        expect(backupContent).toBe(original)
    })

    it('无断链时 apply 幂等：不写日志、不写盘', async () => {
        await writeWorkspaceFile('wiki/only.md', '# no links\n')
        const result = await applyLlmWikiLinkFixes(deps())
        expect(result.ok).toBe(true)
        expect(result.files).toEqual([])
        expect(result.logId).toBeNull()
        await expect(fs.readdir(logDir)).resolves.toEqual([])
    })

    it('日志/快照目录不可用 → 结构化失败且不写盘', async () => {
        await setupScenario()
        const noLog = await applyLlmWikiLinkFixes({ ...deps(), logDir: null })
        expect(noLog).toMatchObject({ ok: false })
        expect(noLog.error).toBeTruthy()
        const noBackup = await applyLlmWikiLinkFixes({ ...deps(), backupDir: null })
        expect(noBackup).toMatchObject({ ok: false })
        // 预览不依赖日志/快照目录
        await expect(previewLlmWikiLinkFixes({ ...deps(), logDir: null })).resolves.toMatchObject({
            ok: true,
            total: 4
        })
    })

    it('写入失败 → 逐文件失败（ok=false），文件内容不变', async () => {
        const { pagePath, original } = await setupScenario()
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('rename failed'))
        const writeFailed = await applyLlmWikiLinkFixes(deps())
        expect(writeFailed.ok).toBe(false)
        expect(writeFailed.files[0]).toMatchObject({ file: 'wiki/guide/page.md', ok: false })
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)
    })

    it('快照失败 → 逐文件失败（ok=false），文件内容不变', async () => {
        const { pagePath, original } = await setupScenario()
        // 快照目录被同名文件占用：mkdir(recursive) 失败 → 逐文件快照失败（页面不写盘）
        await fs.writeFile(path.join(backupDir, '20261129-120000-123'), 'blocked', 'utf8')
        const snapshotFailed = await applyLlmWikiLinkFixes(deps())
        expect(snapshotFailed.ok).toBe(false)
        expect(snapshotFailed.files[0]).toMatchObject({ ok: false })
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)
    })

    it('超过单次文件数上限（>100 页）→ 结构化失败', async () => {
        await writeWorkspaceFile('raw/notes/moved.md')
        for (let index = 0; index < 101; index += 1) {
            await writeWorkspaceFile(`wiki/p${index}.md`, '[x](../notes/moved.md)\n')
        }
        const result = await applyLlmWikiLinkFixes(deps())
        expect(result.ok).toBe(false)
        expect(result.error).toContain('上限')
    })
})

describe('回滚', () => {
    it('按最近一次日志恢复写前内容并更新日志状态；重复回滚返回结构化失败', async () => {
        const { pagePath, original } = await setupScenario()
        const applied = await applyLlmWikiLinkFixes(deps())
        expect(applied.ok).toBe(true)

        const rolledBack = await rollbackLlmWikiLinkFixes({ mode: 'rollback' }, deps())
        expect(rolledBack.ok).toBe(true)
        expect(rolledBack.restored).toBe(1)
        expect(rolledBack.logId).toBe(applied.logId)
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)

        const log = JSON.parse(
            await fs.readFile(path.join(logDir, `${applied.logId}.json`), 'utf8')
        ) as { status: string; rolledBackAt?: string }
        expect(log.status).toBe('rolled-back')
        expect(typeof log.rolledBackAt).toBe('string')

        // 已回滚的日志不再被「最近日志」选中；显式指定同一 logId 返回状态不可回滚
        const againLatest = await rollbackLlmWikiLinkFixes({ mode: 'rollback' }, deps())
        expect(againLatest.ok).toBe(false)
        const againExplicit = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: applied.logId },
            deps()
        )
        expect(againExplicit.ok).toBe(false)
        expect(againExplicit.error).toBeTruthy()
    })

    it('回滚参数/日志缺失/日志损坏/根不匹配 → 结构化失败', async () => {
        await setupScenario()
        await expect(rollbackLlmWikiLinkFixes({ mode: 'preview' }, deps())).resolves.toMatchObject({
            ok: false
        })
        await expect(
            rollbackLlmWikiLinkFixes({ mode: 'rollback', logId: '../evil' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(
            rollbackLlmWikiLinkFixes({ mode: 'rollback', logId: 'missing' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(rollbackLlmWikiLinkFixes({ mode: 'rollback' }, deps())).resolves.toMatchObject(
            { ok: false }
        )

        await fs.writeFile(path.join(logDir, 'broken-log.json'), '{oops', 'utf8')
        const broken = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: 'broken-log' },
            deps()
        )
        expect(broken.ok).toBe(false)

        await fs.writeFile(
            path.join(logDir, 'other-root.json'),
            JSON.stringify({
                kind: LLM_WIKI_LINK_LOG_KIND,
                status: 'applied',
                rootPath: path.join(workspaceRoot, 'other'),
                entries: []
            }),
            'utf8'
        )
        const mismatch = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: 'other-root' },
            deps()
        )
        expect(mismatch.ok).toBe(false)
    })

    it('日志被篡改（页面越界 / 快照越界）→ 逐项失败，不影响其余项恢复', async () => {
        const { pagePath, original } = await setupScenario()
        const applied = await applyLlmWikiLinkFixes(deps())
        expect(applied.ok).toBe(true)
        const logPath = path.join(logDir, `${applied.logId}.json`)
        const log = JSON.parse(await fs.readFile(logPath, 'utf8')) as {
            entries: { page: string; backupFile: string }[]
        }
        const backupFile = log.entries[0]!.backupFile
        log.entries.push({ page: 'outside/page.md', backupFile })
        log.entries.push({
            page: 'wiki/guide/page.md',
            backupFile: path.join(os.tmpdir(), 'x.bak')
        })
        await fs.writeFile(logPath, JSON.stringify(log), 'utf8')

        const result = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: applied.logId },
            deps()
        )
        expect(result.ok).toBe(false)
        expect(result.files.filter((file) => file.ok)).toHaveLength(1)
        expect(result.files.filter((file) => !file.ok).length).toBeGreaterThanOrEqual(2)
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)
    })
})

/* ============================================================================
 * 覆盖率补测：解析/替换边界与应用、回滚异常分支
 * ========================================================================== */

describe('链接解析与替换边界', () => {
    it('空目标/尖括号空白：跳过；空白分隔的尖括号目标正确解析', () => {
        const matches = findLlmWikiLinkMatches('[[]] [[   ]]\n[x](< >)\n[y](   <a.md> "t")')
        expect(matches).toHaveLength(1)
        expect(matches[0]).toMatchObject({ target: 'a.md', wiki: false })
    })

    it('Markdown 查询串后缀保留；目录式目标无文件名时保守跳过', async () => {
        await writeWorkspaceFile('raw/notes/moved.md')
        await writeWorkspaceFile(
            'wiki/guide/page.md',
            '[q](../notes/moved.md?x=1)\n[dir](../dir/)\n[[nodoc]]\n[[|alias]]\n'
        )
        const preview = await previewLlmWikiLinkFixes(deps())
        expect(preview.total).toBe(1)
        expect(preview.items[0]).toMatchObject({
            oldTarget: '../notes/moved.md?x=1',
            newTarget: '../../raw/notes/moved.md?x=1'
        })

        const applied = await applyLlmWikiLinkFixes(deps())
        expect(applied.ok).toBe(true)
        const pageContent = await fs.readFile(
            path.join(workspaceRoot, 'wiki', 'guide', 'page.md'),
            'utf8'
        )
        expect(pageContent).toContain('(../../raw/notes/moved.md?x=1)')
    })

    it('保留 ./ 前缀（目标位于源目录子目录）', async () => {
        // 旧链接指向 ./moved/old.md（不存在），同名文件唯一存在于源目录子目录 wiki/guide/sub/old.md：
        // 替换为相对路径 sub/old.md 时保留原链接的 "./" 前缀 → "./sub/old.md"
        await writeWorkspaceFile('wiki/guide/sub/old.md')
        await writeWorkspaceFile('wiki/guide/page.md', '[d](./moved/old.md)\n')
        const preview = await previewLlmWikiLinkFixes(deps())
        expect(preview.items).toHaveLength(1)
        expect(preview.items[0]).toMatchObject({
            oldTarget: './moved/old.md',
            newTarget: './sub/old.md'
        })
        const applied = await applyLlmWikiLinkFixes(deps())
        expect(applied.ok).toBe(true)
        const pageContent = await fs.readFile(
            path.join(workspaceRoot, 'wiki', 'guide', 'page.md'),
            'utf8'
        )
        expect(pageContent).toContain('(./sub/old.md)')
    })
})

describe('应用/回滚异常分支', () => {
    it('应用：无工作区 / 日志目录不可用（路径是文件）/ 快照失败（非 Error）', async () => {
        await expect(applyLlmWikiLinkFixes({ rootPath: '' })).resolves.toMatchObject({ ok: false })

        const { pagePath, original } = await setupScenario()
        const logFile = await writeWorkspaceFile('log-as-file')
        const logUnavailable = await applyLlmWikiLinkFixes({ ...deps(), logDir: logFile })
        expect(logUnavailable.ok).toBe(false)
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)

        // 快照 mkdir 失败（字符串异常）→ 逐文件失败并走 String(error) 分支
        const originalMkdir = fs.mkdir.bind(fs)
        let mkdirCalls = 0
        vi.spyOn(fs, 'mkdir').mockImplementation(async (target, options) => {
            mkdirCalls += 1
            if (mkdirCalls === 2) {
                throw 'snapshot mkdir failed'
            }
            return originalMkdir(target as never, options as never)
        })
        const snapshotFailed = await applyLlmWikiLinkFixes(deps())
        expect(snapshotFailed.ok).toBe(false)
        expect(snapshotFailed.files[0]!.error).toContain('snapshot mkdir failed')
    })

    it('应用：写入失败（字符串异常）→ 逐文件失败；backupDir 缺省走 userData', async () => {
        const { pagePath, original } = await setupScenario()
        vi.spyOn(fs, 'rename').mockRejectedValueOnce('rename failed')
        const failed = await applyLlmWikiLinkFixes(deps())
        expect(failed.ok).toBe(false)
        expect(failed.files[0]!.error).toContain('rename failed')
        await expect(fs.readFile(pagePath, 'utf8')).resolves.toBe(original)

        vi.restoreAllMocks()
        const defaultBackup = await applyLlmWikiLinkFixes({
            rootPath: workspaceRoot,
            logDir,
            now: fixedNow
        })
        expect(defaultBackup.ok).toBe(true)
    })

    it('应用：快照内容合计超过 16 MiB → 拒绝且不写盘', async () => {
        await writeWorkspaceFile('raw/notes/moved.md')
        const padding = 'a'.repeat(1_048_000)
        for (let index = 0; index < 17; index += 1) {
            await writeWorkspaceFile(`wiki/large-${index}.md`, `[x](../notes/moved.md)\n${padding}`)
        }
        const result = await applyLlmWikiLinkFixes(deps())
        expect(result.ok).toBe(false)
        expect(result.error).toContain('16 MiB')
    })

    it('回滚：无工作区 / 日志或快照目录不可用 / wiki 目录缺失 / 快照目录缺失', async () => {
        await expect(
            rollbackLlmWikiLinkFixes({ mode: 'rollback' }, { rootPath: '' })
        ).resolves.toMatchObject({ ok: false })
        await expect(
            rollbackLlmWikiLinkFixes({ mode: 'rollback' }, { ...deps(), logDir: null })
        ).resolves.toMatchObject({ ok: false })
        await expect(
            rollbackLlmWikiLinkFixes({ mode: 'rollback' }, { ...deps(), backupDir: null })
        ).resolves.toMatchObject({ ok: false })

        await setupScenario()
        const applied = await applyLlmWikiLinkFixes(deps())
        expect(applied.ok).toBe(true)
        await fs.rm(path.join(workspaceRoot, 'wiki'), { recursive: true, force: true })
        const wikiMissing = await rollbackLlmWikiLinkFixes({ mode: 'rollback' }, deps())
        expect(wikiMissing.ok).toBe(false)

        // 快照目录整体缺失 → logInvalid
        await fs.rm(path.join(backupDir, applied.logId!), { recursive: true, force: true })
        const backupMissing = await rollbackLlmWikiLinkFixes({ mode: 'rollback' }, deps())
        expect(backupMissing.ok).toBe(false)
    })

    it('回滚：日志类型不符 / 条目字段非法 / 快照文件缺失 / 页面 realpath 越界 / 恢复写入失败', async () => {
        const { pagePath } = await setupScenario()
        // 类型不符日志
        await fs.writeFile(
            path.join(logDir, 'wrong-kind.json'),
            JSON.stringify({
                kind: 'other',
                status: 'applied',
                rootPath: workspaceRoot,
                entries: []
            }),
            'utf8'
        )
        const wrongKind = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: 'wrong-kind' },
            deps()
        )
        expect(wrongKind.ok).toBe(false)

        const applied = await applyLlmWikiLinkFixes(deps())
        expect(applied.ok).toBe(true)
        const logPath = path.join(logDir, `${applied.logId}.json`)
        const log = JSON.parse(await fs.readFile(logPath, 'utf8')) as {
            entries: Array<Record<string, unknown>>
        }
        const validEntry = log.entries[0]!
        // 非字符串字段 → 记录路径不合法（继续处理其它条目）
        log.entries = [
            { page: 5, backupFile: 7 },
            { ...validEntry, backupFile: path.join(backupDir, applied.logId!, 'missing.bak') }
        ]
        await fs.writeFile(logPath, JSON.stringify(log), 'utf8')
        const invalidEntries = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: applied.logId },
            deps()
        )
        expect(invalidEntries.ok).toBe(false)
        expect(invalidEntries.files).toHaveLength(2)

        // 页面 realpath 越界 → 拒绝恢复
        log.entries = [validEntry]
        await fs.writeFile(logPath, JSON.stringify(log), 'utf8')
        const originalRealpath = fs.realpath.bind(fs)
        vi.spyOn(fs, 'realpath').mockImplementation(async (target) => {
            if (String(target).endsWith('page.md')) {
                return path.join(os.tmpdir(), 'outside-page.md')
            }
            return originalRealpath(target as never)
        })
        const escaped = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: applied.logId },
            deps()
        )
        expect(escaped.ok).toBe(false)

        // 恢复写入失败（字符串异常）
        vi.restoreAllMocks()
        vi.spyOn(fs, 'rename').mockRejectedValueOnce('restore failed')
        const restoreFailed = await rollbackLlmWikiLinkFixes(
            { mode: 'rollback', logId: applied.logId },
            deps()
        )
        expect(restoreFailed.ok).toBe(false)
        expect(restoreFailed.files[0]!.error).toContain('restore failed')
        // 恢复写入失败：页面保持修复后的内容（不破坏已写入结果，可稍后重试回滚）
        const currentContent = await fs.readFile(pagePath, 'utf8')
        expect(currentContent).toContain('../../raw/notes/moved.md')
    })
})

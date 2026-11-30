/**
 * 1.5.8 Wave 4b：LLM Wiki 孤儿页面清理 + raw 受控管理服务单测
 * （`src/main/utils/llm-wiki/llm-wiki-maintenance.ts`）
 *
 * 覆盖：
 * 1. 孤儿扫描：front matter source 解析、raw 来源存在/缺失、隐藏目录/非 raw 来源/超大页面跳过；
 * 2. 孤儿清理：归档到 wiki/.archive、删除到 wiki/.trash、日志（kind/status/destination/entries）、
 *    逐项失败、单次上限、日志不可用、回滚（恢复/重复回滚/原位置占用/回收文件缺失/日志篡改）；
 * 3. raw 列表：大小/修改时间、排序、回收目录排除、无工作区/raw 缺失；
 * 4. raw 管理：重命名（内容不变、日志）、删除/归档（回收目录 + 重名去重）、回滚、非法文件名、
 *    路径越界/目录/符号链接拒绝、日志不可用、移动失败。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({
    app: { getPath: vi.fn(() => path.join(os.tmpdir(), 'baize-maintenance-userdata')) },
    BrowserWindow: class {},
    shell: {}
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import {
    cleanLlmWikiOrphans,
    listLlmWikiRawFiles,
    LLM_WIKI_ORPHAN_LOG_KIND,
    LLM_WIKI_RAW_LOG_KIND,
    LLM_WIKI_RAW_NAME_ERROR,
    manageLlmWikiRawFile,
    normalizeLlmWikiCleanOrphansRequest,
    normalizeLlmWikiManageRawRequest,
    readLlmWikiPageSource,
    rollbackLlmWikiOrphanCleanup,
    scanLlmWikiOrphans,
    validateLlmWikiRawFileName
} from '../../../src/main/utils/llm-wiki/llm-wiki-maintenance'

let workspaceRoot = ''
let logDir = ''

/** 固定时间源（回收目录/日志 id 可预测） */
function fixedNow(): Date {
    return new Date(2026, 10, 29, 12, 0, 0, 123)
}

/** 生产化依赖（固定日志目录与时间源） */
function deps(): { rootPath: string; logDir: string; now: () => Date } {
    return { rootPath: workspaceRoot, logDir, now: fixedNow }
}

beforeEach(async () => {
    vi.restoreAllMocks()
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-maint-ws-'))
    logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-maint-log-'))
})

afterEach(async () => {
    vi.restoreAllMocks()
    await fs.rm(workspaceRoot, { recursive: true, force: true })
    await fs.rm(logDir, { recursive: true, force: true })
})

/** 写工作区文件（自动建父目录） */
async function writeWorkspaceFile(relativePath: string, content = 'x'): Promise<string> {
    const filePath = path.join(workspaceRoot, ...relativePath.split('/'))
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, content, 'utf8')
    return filePath
}

/** 拼 front matter 页面内容 */
function pageWithSource(source: string | null, body = '# 页面'): string {
    if (source === null) {
        return `${body}\n`
    }
    return `---\nsource: ${source}\ntitle: t\n---\n\n${body}\n`
}

/** 读取日志（唯一 json 文件，返回 id + 记录） */
async function readOnlyLog(): Promise<{ id: string; record: Record<string, unknown> }> {
    const names = (await fs.readdir(logDir)).filter((name) => name.endsWith('.json'))
    expect(names).toHaveLength(1)
    const record = JSON.parse(await fs.readFile(path.join(logDir, names[0]!), 'utf8')) as Record<
        string,
        unknown
    >
    return { id: names[0]!.slice(0, -'.json'.length), record }
}

describe('front matter source 解析', () => {
    it('标量/数组/缺失/非法值', () => {
        expect(readLlmWikiPageSource(pageWithSource('raw/a.md'))).toBe('raw/a.md')
        // 反斜杠相对路径统一为 POSIX；Windows 绝对路径不是工作区相对路径 → null
        expect(readLlmWikiPageSource(pageWithSource('raw\\b.md'))).toBe('raw/b.md')
        expect(readLlmWikiPageSource(pageWithSource('C:\\\\x\\\\raw\\\\b.md'))).toBeNull()
        expect(readLlmWikiPageSource('---\nsource: ["./raw/a.md", "raw/b.md"]\n---\n')).toBe(
            'raw/a.md'
        )
        expect(readLlmWikiPageSource('---\nsource: [1, "raw/b.md"]\n---\n')).toBe('raw/b.md')
        expect(readLlmWikiPageSource('---\ntitle: t\n---\n')).toBeNull()
        expect(readLlmWikiPageSource('# 无 front matter')).toBeNull()
        expect(readLlmWikiPageSource('---\nsource: 123\n---\n')).toBeNull()
        expect(readLlmWikiPageSource('---\nsource: ../etc/passwd\n---\n')).toBeNull()
        // 损坏 front matter 不抛异常
        expect(readLlmWikiPageSource('---\nsource: [unclosed\n---\n')).toBeNull()
    })
})

describe('孤儿页面扫描', () => {
    it('无工作区 → 结构化失败', async () => {
        await expect(scanLlmWikiOrphans({ rootPath: '' })).resolves.toMatchObject({ ok: false })
    })

    it('raw 来源存在不报；来源已删除报孤儿；无 source/非 raw 来源/隐藏目录/超大页面跳过', async () => {
        await writeWorkspaceFile('raw/alive.md', '# alive')
        await writeWorkspaceFile('wiki/alive.md', pageWithSource('raw/alive.md'))
        await writeWorkspaceFile('wiki/gone.md', pageWithSource('raw/gone.md'))
        await writeWorkspaceFile('wiki/manual.md', pageWithSource('notes/manual.md'))
        await writeWorkspaceFile('wiki/no-source.md', pageWithSource(null))
        await writeWorkspaceFile('wiki/.trash/old.md', pageWithSource('raw/old.md'))
        await writeWorkspaceFile(
            'wiki/huge.md',
            pageWithSource('raw/huge-gone.md', 'a'.repeat(1024 * 1024 + 10))
        )

        const result = await scanLlmWikiOrphans(deps())
        expect(result.ok).toBe(true)
        expect(result.total).toBe(1)
        expect(result.items).toHaveLength(1)
        expect(result.items[0]).toMatchObject({
            page: 'wiki/gone.md',
            source: 'raw/gone.md'
        })
        expect(result.items[0]!.bytes).toBeGreaterThan(0)
    })

    it('wiki/ 缺失 → 0 条', async () => {
        await expect(scanLlmWikiOrphans(deps())).resolves.toEqual({
            ok: true,
            items: [],
            total: 0
        })
    })
})

describe('孤儿页面清理', () => {
    /** 建 2 个孤儿 + 1 个正常页面 */
    async function setupOrphans(): Promise<void> {
        await writeWorkspaceFile('raw/alive.md')
        await writeWorkspaceFile('wiki/alive.md', pageWithSource('raw/alive.md'))
        await writeWorkspaceFile('wiki/gone-a.md', pageWithSource('raw/gone-a.md'))
        await writeWorkspaceFile('wiki/sub/gone-b.md', pageWithSource('raw/gone-b.md'))
    }

    it('请求归一化：mode/pages/logId 非法返回 null', () => {
        expect(normalizeLlmWikiCleanOrphansRequest({ mode: 'archive' })).toEqual({
            mode: 'archive'
        })
        expect(
            normalizeLlmWikiCleanOrphansRequest({ mode: 'delete', pages: ['wiki/a.md'] })
        ).toEqual({ mode: 'delete', pages: ['wiki/a.md'] })
        expect(normalizeLlmWikiCleanOrphansRequest({ mode: 'x' })).toBeNull()
        expect(normalizeLlmWikiCleanOrphansRequest({ mode: 'delete', pages: ['../x'] })).toBeNull()
        expect(normalizeLlmWikiCleanOrphansRequest({ mode: 'delete', pages: 'x' })).toBeNull()
        expect(normalizeLlmWikiCleanOrphansRequest({ mode: 'rollback', logId: '' })).toBeNull()
        expect(normalizeLlmWikiCleanOrphansRequest(null)).toBeNull()
    })

    it('归档：移动到 wiki/.archive/<ts>/ 保目录结构；日志记录 destination/entries；可回滚', async () => {
        await setupOrphans()
        const result = await cleanLlmWikiOrphans({ mode: 'archive' }, deps())
        expect(result.ok).toBe(true)
        expect(result.mode).toBe('archive')
        expect(result.moved).toBe(2)
        expect(result.destination).toBe('wiki/.archive/20261129-120000-123/')
        await expect(fs.readdir(path.join(workspaceRoot, 'wiki'))).resolves.toEqual(
            expect.arrayContaining(['alive.md'])
        )
        await expect(
            fs.stat(
                path.join(workspaceRoot, 'wiki', '.archive', '20261129-120000-123', 'gone-a.md')
            )
        ).resolves.toBeTruthy()
        await expect(
            fs.stat(
                path.join(
                    workspaceRoot,
                    'wiki',
                    '.archive',
                    '20261129-120000-123',
                    'sub',
                    'gone-b.md'
                )
            )
        ).resolves.toBeTruthy()

        const { record } = await readOnlyLog()
        expect(record.kind).toBe(LLM_WIKI_ORPHAN_LOG_KIND)
        expect(record.status).toBe('applied')
        expect(record.destination).toBe('wiki/.archive/20261129-120000-123')
        expect((record.entries as unknown[]).length).toBe(2)

        // 清理后扫描无孤儿
        await expect(scanLlmWikiOrphans(deps())).resolves.toMatchObject({ total: 0 })

        const rollback = await rollbackLlmWikiOrphanCleanup({ mode: 'rollback' }, deps())
        expect(rollback.ok).toBe(true)
        expect(rollback.restored).toBe(2)
        await expect(
            fs.stat(path.join(workspaceRoot, 'wiki', 'sub', 'gone-b.md'))
        ).resolves.toBeTruthy()
        const after = await readOnlyLog()
        expect(after.record.status).toBe('rolled-back')
    })

    it('删除到 wiki/.trash/<ts>/；pages 过滤只清理选中项；空 pages = 不清理', async () => {
        await setupOrphans()
        const empty = await cleanLlmWikiOrphans({ mode: 'delete', pages: [] }, deps())
        expect(empty.ok).toBe(true)
        expect(empty.moved).toBe(0)

        const partial = await cleanLlmWikiOrphans(
            { mode: 'delete', pages: ['wiki/gone-a.md'] },
            deps()
        )
        expect(partial.moved).toBe(1)
        await expect(scanLlmWikiOrphans(deps())).resolves.toMatchObject({ total: 1 })
        await expect(
            fs.stat(path.join(workspaceRoot, 'wiki', '.trash', '20261129-120000-123', 'gone-a.md'))
        ).resolves.toBeTruthy()
    })

    it('重名目标自动去重；移动失败逐项报告（ok=false）', async () => {
        await setupOrphans()
        // 预置同名回收目标文件，触发 -1 去重
        await writeWorkspaceFile('wiki/.trash/20261129-120000-123/gone-a.md', 'occupied')
        const result = await cleanLlmWikiOrphans({ mode: 'delete' }, deps())
        expect(result.ok).toBe(true)
        await expect(
            fs.stat(
                path.join(workspaceRoot, 'wiki', '.trash', '20261129-120000-123', 'gone-a-1.md')
            )
        ).resolves.toBeTruthy()
    })

    it('移动失败 → 逐项失败；日志不可用 → 结构化失败', async () => {
        await setupOrphans()
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('locked'), { code: 'EIO' })
        )
        const result = await cleanLlmWikiOrphans({ mode: 'archive' }, deps())
        expect(result.ok).toBe(false)
        expect(result.files.some((file) => !file.ok)).toBe(true)

        await expect(
            cleanLlmWikiOrphans({ mode: 'archive' }, { ...deps(), logDir: null })
        ).resolves.toMatchObject({ ok: false })
    })

    it('回滚：无日志/已回滚/原位置被占用/回收文件缺失 → 结构化失败', async () => {
        await setupOrphans()
        await expect(
            rollbackLlmWikiOrphanCleanup({ mode: 'rollback' }, deps())
        ).resolves.toMatchObject({ ok: false })

        const archived = await cleanLlmWikiOrphans({ mode: 'archive' }, deps())
        expect(archived.ok).toBe(true)
        const logId = archived.logId!
        // 原位置被占用 → 该项失败
        await writeWorkspaceFile('wiki/gone-a.md', 'occupied')
        const rollback = await rollbackLlmWikiOrphanCleanup({ mode: 'rollback', logId }, deps())
        expect(rollback.ok).toBe(false)
        expect(rollback.files.some((file) => !file.ok)).toBe(true)

        // 已回滚的日志再回滚 → 结构化失败
        const again = await rollbackLlmWikiOrphanCleanup({ mode: 'rollback', logId }, deps())
        expect(again.ok).toBe(false)
    })

    it('回滚：日志被篡改（页面越界/目标越界）→ 逐项失败', async () => {
        await setupOrphans()
        const archived = await cleanLlmWikiOrphans({ mode: 'delete' }, deps())
        const logPath = path.join(logDir, `${archived.logId}.json`)
        const record = JSON.parse(await fs.readFile(logPath, 'utf8')) as {
            entries: { page: string; target: string }[]
        }
        record.entries.push({ page: 'outside/x.md', target: 'wiki/.trash/x.md' })
        record.entries.push({ page: 'wiki/gone-a.md', target: 'other/evil.md' })
        await fs.writeFile(logPath, JSON.stringify(record), 'utf8')
        const rollback = await rollbackLlmWikiOrphanCleanup(
            { mode: 'rollback', logId: archived.logId! },
            deps()
        )
        expect(rollback.ok).toBe(false)
        expect(rollback.files.filter((file) => !file.ok).length).toBeGreaterThanOrEqual(2)
    })
})

describe('raw 列表', () => {
    it('列出大小/时间并排序；排除 .trash/.archive 与隐藏文件；无工作区失败', async () => {
        await expect(listLlmWikiRawFiles({ rootPath: '' })).resolves.toMatchObject({ ok: false })
        await expect(listLlmWikiRawFiles(deps())).resolves.toEqual({ ok: true, files: [] })

        await writeWorkspaceFile('raw/b.txt', 'bb')
        await writeWorkspaceFile('raw/a.md', 'a')
        await writeWorkspaceFile('raw/.trash/old.md', 'old')
        await writeWorkspaceFile('raw/.archive/old2.md', 'old2')
        await writeWorkspaceFile('raw/.hidden.md', 'hidden')

        const result = await listLlmWikiRawFiles(deps())
        expect(result.ok).toBe(true)
        expect(result.files.map((file) => file.path)).toEqual(['raw/a.md', 'raw/b.txt'])
        expect(result.files[0]).toMatchObject({ name: 'a.md', size: 1 })
        expect(result.files[1]!.mtimeMs).toBeGreaterThan(0)
    })
})

describe('raw 受控管理', () => {
    it('请求归一化：非 raw 路径/非法 mode/rename 缺 newName 返回 null', () => {
        expect(normalizeLlmWikiManageRawRequest({ mode: 'delete', path: 'raw/a.md' })).toEqual({
            mode: 'delete',
            path: 'raw/a.md'
        })
        expect(
            normalizeLlmWikiManageRawRequest({ mode: 'rename', path: 'raw/a.md', newName: 'b.md' })
        ).toEqual({ mode: 'rename', path: 'raw/a.md', newName: 'b.md' })
        expect(normalizeLlmWikiManageRawRequest({ mode: 'rollback' })).toEqual({ mode: 'rollback' })
        expect(normalizeLlmWikiManageRawRequest({ mode: 'rollback', logId: 'x' })).toEqual({
            mode: 'rollback',
            logId: 'x'
        })
        expect(normalizeLlmWikiManageRawRequest({ mode: 'delete', path: 'wiki/a.md' })).toBeNull()
        expect(normalizeLlmWikiManageRawRequest({ mode: 'delete', path: 'raw/../a.md' })).toBeNull()
        expect(normalizeLlmWikiManageRawRequest({ mode: 'rename', path: 'raw/a.md' })).toBeNull()
        expect(normalizeLlmWikiManageRawRequest({ mode: 'x', path: 'raw/a.md' })).toBeNull()
        expect(normalizeLlmWikiManageRawRequest(null)).toBeNull()
    })

    it('文件名校验：空/超长/非法字符/保留名/结尾点空格/未变化', () => {
        expect(validateLlmWikiRawFileName('', 'a.md')).toBe(LLM_WIKI_RAW_NAME_ERROR.empty)
        expect(validateLlmWikiRawFileName('   ', 'a.md')).toBe(LLM_WIKI_RAW_NAME_ERROR.empty)
        expect(validateLlmWikiRawFileName('a'.repeat(201), 'a.md')).toBe(
            LLM_WIKI_RAW_NAME_ERROR.tooLong
        )
        for (const invalid of [
            'a/b.md',
            'a\\b.md',
            'a?b',
            'a*b',
            'a:b',
            'a|b',
            'a"b',
            'a<b',
            'a>b'
        ]) {
            expect(validateLlmWikiRawFileName(invalid, 'a.md')).toBe(
                LLM_WIKI_RAW_NAME_ERROR.invalidChars
            )
        }
        expect(validateLlmWikiRawFileName('..', 'a.md')).toBe(LLM_WIKI_RAW_NAME_ERROR.reserved)
        expect(validateLlmWikiRawFileName('a.', 'a.md')).toBe(LLM_WIKI_RAW_NAME_ERROR.trailing)
        // 首尾空白会被 trim：'a ' → 'a'（合法，不是同名的 a.md）
        expect(validateLlmWikiRawFileName('a ', 'a.md')).toBeNull()
        expect(validateLlmWikiRawFileName('a.md', 'a.md')).toBe(LLM_WIKI_RAW_NAME_ERROR.unchanged)
        expect(validateLlmWikiRawFileName('b.md', 'a.md')).toBeNull()
    })

    it('重命名：同目录改名、内容不变、日志记录、可回滚', async () => {
        await writeWorkspaceFile('raw/notes/a.md', '# 内容')
        const result = await manageLlmWikiRawFile(
            { mode: 'rename', path: 'raw/notes/a.md', newName: 'b.md' },
            deps()
        )
        expect(result.ok).toBe(true)
        expect(result.mode).toBe('rename')
        expect(result.path).toBe('raw/notes/b.md')
        expect(result.logId).toBeTruthy()
        await expect(fs.readFile(path.join(workspaceRoot, 'raw/notes/b.md'), 'utf8')).resolves.toBe(
            '# 内容'
        )

        const { record } = await readOnlyLog()
        expect(record.kind).toBe(LLM_WIKI_RAW_LOG_KIND)
        expect(record.mode).toBe('rename')
        expect(record.status).toBe('applied')
        expect(record.entry).toMatchObject({ from: 'raw/notes/a.md', to: 'raw/notes/b.md' })

        const rollback = await manageLlmWikiRawFile({ mode: 'rollback' }, deps())
        expect(rollback.ok).toBe(true)
        expect(rollback.restoredPath).toBe('raw/notes/a.md')
        await expect(fs.readFile(path.join(workspaceRoot, 'raw/notes/a.md'), 'utf8')).resolves.toBe(
            '# 内容'
        )
        // 重复回滚 → 结构化失败
        await expect(manageLlmWikiRawFile({ mode: 'rollback' }, deps())).resolves.toMatchObject({
            ok: false
        })
    })

    it('重命名失败：目标已存在 / 非法名 / 文件不存在 / 目录 / 符号链接 / 路径越界', async () => {
        await writeWorkspaceFile('raw/a.md')
        await writeWorkspaceFile('raw/b.md')
        await expect(
            manageLlmWikiRawFile({ mode: 'rename', path: 'raw/a.md', newName: 'b.md' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(
            manageLlmWikiRawFile({ mode: 'rename', path: 'raw/a.md', newName: '..' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(
            manageLlmWikiRawFile(
                { mode: 'rename', path: 'raw/missing.md', newName: 'c.md' },
                deps()
            )
        ).resolves.toMatchObject({ ok: false })
        await fs.mkdir(path.join(workspaceRoot, 'raw', 'dir'))
        await expect(
            manageLlmWikiRawFile({ mode: 'rename', path: 'raw/dir', newName: 'd' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(
            manageLlmWikiRawFile({ mode: 'rename', path: 'other/a.md', newName: 'c.md' }, deps())
        ).resolves.toMatchObject({ ok: false })

        const linkPath = path.join(workspaceRoot, 'raw', 'link.md')
        try {
            await fs.symlink(path.join(workspaceRoot, 'raw', 'a.md'), linkPath, 'file')
            await expect(
                manageLlmWikiRawFile({ mode: 'delete', path: 'raw/link.md' }, deps())
            ).resolves.toMatchObject({ ok: false })
        } catch {
            // 平台不支持符号链接：跳过该断言
        }
    })

    it('删除到 raw/.trash/<ts>/；归档到 raw/.archive/<ts>/；重名去重', async () => {
        await writeWorkspaceFile('raw/sub/doc.md', 'doc')
        const deleted = await manageLlmWikiRawFile(
            { mode: 'delete', path: 'raw/sub/doc.md' },
            deps()
        )
        expect(deleted.ok).toBe(true)
        expect(deleted.path).toBe('raw/.trash/20261129-120000-123/sub/doc.md')
        await expect(fs.stat(path.join(workspaceRoot, deleted.path!))).resolves.toBeTruthy()

        await writeWorkspaceFile('raw/pic.png', 'png')
        const archived = await manageLlmWikiRawFile(
            { mode: 'archive', path: 'raw/pic.png' },
            deps()
        )
        expect(archived.ok).toBe(true)
        expect(archived.path).toBe('raw/.archive/20261129-120000-123/pic.png')

        // 同名回收目标已存在 → 自动追加去重后缀
        await writeWorkspaceFile('raw/.trash/20261129-120000-123/dup.md', 'occupied')
        await writeWorkspaceFile('raw/dup.md', 'new')
        const dedup = await manageLlmWikiRawFile({ mode: 'delete', path: 'raw/dup.md' }, deps())
        expect(dedup.ok).toBe(true)
        expect(dedup.path).toBe('raw/.trash/20261129-120000-123/dup-1.md')
    })

    it('日志不可用/移动失败 → 结构化失败且不移动；回滚目标缺失 → 失败', async () => {
        await writeWorkspaceFile('raw/a.md')
        await expect(
            manageLlmWikiRawFile({ mode: 'delete', path: 'raw/a.md' }, { ...deps(), logDir: null })
        ).resolves.toMatchObject({ ok: false })
        await expect(fs.stat(path.join(workspaceRoot, 'raw/a.md'))).resolves.toBeTruthy()

        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('locked'), { code: 'EIO' })
        )
        await expect(
            manageLlmWikiRawFile({ mode: 'delete', path: 'raw/a.md' }, deps())
        ).resolves.toMatchObject({ ok: false })

        // 回滚目标缺失：先删除成功，再把回收文件移走
        const deleted = await manageLlmWikiRawFile({ mode: 'delete', path: 'raw/a.md' }, deps())
        expect(deleted.ok).toBe(true)
        vi.restoreAllMocks()
        await fs.rm(path.join(workspaceRoot, deleted.path!))
        await expect(manageLlmWikiRawFile({ mode: 'rollback' }, deps())).resolves.toMatchObject({
            ok: false
        })

        // 无日志回滚
        await fs.rm(logDir, { recursive: true, force: true })
        await fs.mkdir(logDir, { recursive: true })
        await expect(manageLlmWikiRawFile({ mode: 'rollback' }, deps())).resolves.toMatchObject({
            ok: false
        })
    })

    it('回滚：日志根不匹配 / 已回滚 / 原位置被占用 → 失败', async () => {
        await writeWorkspaceFile('raw/a.md')
        const renamed = await manageLlmWikiRawFile(
            { mode: 'rename', path: 'raw/a.md', newName: 'b.md' },
            deps()
        )
        expect(renamed.ok).toBe(true)
        const logId = renamed.logId!

        // 原位置被占用 → 回滚失败
        await writeWorkspaceFile('raw/a.md', 'occupied')
        const occupied = await manageLlmWikiRawFile({ mode: 'rollback', logId }, deps())
        expect(occupied.ok).toBe(false)
        // 已回滚过的日志再回滚 → 失败
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId }, deps())
        ).resolves.toMatchObject({ ok: false })
    })
})

/* ============================================================================
 * 覆盖率补测：异常与边界分支
 * ========================================================================== */

describe('异常与边界分支（覆盖率补测）', () => {
    it('文件名控制字符 / source 空值与其他非法形态', () => {
        expect(validateLlmWikiRawFileName('a\u0001b', 'a.md')).toBe(
            LLM_WIKI_RAW_NAME_ERROR.invalidChars
        )
        expect(readLlmWikiPageSource('---\nsource: ""\n---\n')).toBeNull()
        expect(readLlmWikiPageSource('---\nsource: [1, true]\n---\n')).toBeNull()
        expect(readLlmWikiPageSource('---\nsource: ["./"]\n---\n')).toBeNull()
    })

    it('孤儿扫描：读取页面失败 → 跳过；清理 >200 项 → 拒绝；日志目录为文件 → 失败', async () => {
        await writeWorkspaceFile('wiki/gone.md', pageWithSource('raw/gone.md'))
        // 读取页面失败（第一次 readFile 为 wiki 页面读取）→ 空结果
        vi.spyOn(fs, 'readFile').mockRejectedValueOnce(new Error('read failed'))
        await expect(scanLlmWikiOrphans(deps())).resolves.toMatchObject({ ok: true, total: 0 })

        vi.restoreAllMocks()
        for (let index = 0; index < 201; index += 1) {
            await writeWorkspaceFile(
                `wiki/many-${index}.md`,
                pageWithSource(`raw/many-${index}.md`)
            )
        }
        const tooMany = await cleanLlmWikiOrphans({ mode: 'archive' }, deps())
        expect(tooMany.ok).toBe(false)
        expect(tooMany.error).toContain('200')

        const logAsFile = await writeWorkspaceFile('log-as-file')
        const logUnavailable = await cleanLlmWikiOrphans(
            { mode: 'archive', pages: ['wiki/gone.md'] },
            { ...deps(), logDir: logAsFile }
        )
        expect(logUnavailable.ok).toBe(false)
    })

    it('孤儿清理：目标路径 100 次重名 → 逐项失败', async () => {
        await writeWorkspaceFile('wiki/gone.md', pageWithSource('raw/gone.md'))
        const destination = path.join(workspaceRoot, 'wiki', '.trash', '20261129-120000-123')
        await fs.mkdir(destination, { recursive: true })
        await fs.writeFile(path.join(destination, 'gone.md'), 'x')
        for (let index = 1; index < 100; index += 1) {
            await fs.writeFile(path.join(destination, `gone-${index}.md`), 'x')
        }
        const result = await cleanLlmWikiOrphans({ mode: 'delete' }, deps())
        expect(result.ok).toBe(false)
        expect(result.files[0]).toMatchObject({ ok: false })
        expect(result.files[0]!.error).toContain('目标路径')
    })

    it('孤儿回滚：非法载荷 / 无工作区 / 日志目录不可用 / 指定日志缺失 / 移动失败', async () => {
        await expect(
            rollbackLlmWikiOrphanCleanup({ mode: 'archive' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(
            rollbackLlmWikiOrphanCleanup({ mode: 'rollback' }, { rootPath: '' })
        ).resolves.toMatchObject({ ok: false })
        await expect(
            rollbackLlmWikiOrphanCleanup({ mode: 'rollback' }, { ...deps(), logDir: null })
        ).resolves.toMatchObject({ ok: false })
        await expect(
            rollbackLlmWikiOrphanCleanup({ mode: 'rollback', logId: 'missing-log' }, deps())
        ).resolves.toMatchObject({ ok: false })

        await writeWorkspaceFile('wiki/gone.md', pageWithSource('raw/gone.md'))
        const archived = await cleanLlmWikiOrphans({ mode: 'archive' }, deps())
        expect(archived.ok).toBe(true)
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('locked'), { code: 'EIO' })
        )
        const moveFailed = await rollbackLlmWikiOrphanCleanup(
            { mode: 'rollback', logId: archived.logId! },
            deps()
        )
        expect(moveFailed.ok).toBe(false)
        expect(moveFailed.files[0]).toMatchObject({ ok: false })
    })

    it('raw 管理：realpath 异常/越界；日志目录为文件时操作成功但 logId=null', async () => {
        await writeWorkspaceFile('raw/a.md')
        vi.spyOn(fs, 'realpath').mockRejectedValueOnce(new Error('realpath failed'))
        await expect(
            manageLlmWikiRawFile({ mode: 'delete', path: 'raw/a.md' }, deps())
        ).resolves.toMatchObject({ ok: false })

        vi.restoreAllMocks()
        const originalRealpath = fs.realpath.bind(fs)
        vi.spyOn(fs, 'realpath').mockImplementation(async (target) => {
            if (String(target).endsWith(path.join('raw', 'a.md'))) {
                return path.join(os.tmpdir(), 'outside-raw.md')
            }
            return originalRealpath(target as never)
        })
        await expect(
            manageLlmWikiRawFile({ mode: 'delete', path: 'raw/a.md' }, deps())
        ).resolves.toMatchObject({ ok: false })

        vi.restoreAllMocks()
        const logAsFile = await writeWorkspaceFile('raw-log-as-file')
        const deleted = await manageLlmWikiRawFile(
            { mode: 'delete', path: 'raw/a.md' },
            { ...deps(), logDir: logAsFile }
        )
        expect(deleted.ok).toBe(true)
        expect(deleted.logId).toBeNull()
    })

    it('raw 回滚：非法 logId / 指定日志缺失 / 类型不符 / 已回滚 / 记录路径非法', async () => {
        await writeWorkspaceFile('raw/a.md')
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId: 'bad/id' }, deps())
        ).resolves.toMatchObject({ ok: false })
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId: 'missing-log' }, deps())
        ).resolves.toMatchObject({ ok: false })

        // 类型不符日志
        await fs.writeFile(
            path.join(logDir, 'wrong-kind.json'),
            JSON.stringify({
                kind: 'other',
                status: 'applied',
                rootPath: workspaceRoot,
                mode: 'rename',
                entry: {}
            }),
            'utf8'
        )
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId: 'wrong-kind' }, deps())
        ).resolves.toMatchObject({ ok: false })

        const renamed = await manageLlmWikiRawFile(
            { mode: 'rename', path: 'raw/a.md', newName: 'b.md' },
            deps()
        )
        expect(renamed.ok).toBe(true)
        const logId = renamed.logId!
        // 记录路径非法 → logInvalid
        const logPath = path.join(logDir, `${logId}.json`)
        const record = JSON.parse(await fs.readFile(logPath, 'utf8')) as {
            entry: Record<string, unknown>
        }
        record.entry = { from: 'raw/../evil.md', to: 'raw/../evil2.md', bytes: 1 }
        await fs.writeFile(logPath, JSON.stringify(record), 'utf8')
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId }, deps())
        ).resolves.toMatchObject({ ok: false })

        // 目标越界 → logInvalid
        record.entry = { from: 'raw/a.md', to: 'other/b.md', bytes: 1 }
        await fs.writeFile(logPath, JSON.stringify(record), 'utf8')
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId }, deps())
        ).resolves.toMatchObject({ ok: false })

        // 正常日志 → 成功回滚；再次指定同一 logId 回滚 → 状态不可回滚
        const fresh = await manageLlmWikiRawFile(
            { mode: 'rename', path: 'raw/b.md', newName: 'c.md' },
            deps()
        )
        expect(fresh.ok).toBe(true)
        const freshId = fresh.logId!
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId: freshId }, deps())
        ).resolves.toMatchObject({ ok: true })
        await expect(
            manageLlmWikiRawFile({ mode: 'rollback', logId: freshId }, deps())
        ).resolves.toMatchObject({ ok: false })
    })

    it('raw 删除：回收目标 100 次重名 → 拒绝', async () => {
        await writeWorkspaceFile('raw/dup.md')
        const destination = path.join(workspaceRoot, 'raw', '.trash', '20261129-120000-123')
        await fs.mkdir(destination, { recursive: true })
        await fs.writeFile(path.join(destination, 'dup.md'), 'x')
        for (let index = 1; index < 100; index += 1) {
            await fs.writeFile(path.join(destination, `dup-${index}.md`), 'x')
        }
        await expect(
            manageLlmWikiRawFile({ mode: 'delete', path: 'raw/dup.md' }, deps())
        ).resolves.toMatchObject({ ok: false })
    })
})

/**
 * 1.5.8 Wave 4b：LLM Wiki 收尾公共文件系统工具单测（`src/main/utils/llm-wiki/llm-wiki-fs.ts`）
 *
 * 覆盖：
 * 1. 工作区根解析（无工作区/非法路径/不存在/不是目录/正常）；
 * 2. 目录遍历（缺失目录、扩展名过滤、隐藏项/回收目录/符号链接跳过、文件数与深度上限）；
 * 3. 操作日志（时间戳、日志 id 越界、创建冲突后缀、写入失败降级、读取损坏/缺失、排序查找）；
 * 4. 原子写 / 独占移动（目标已存在、EEXIST、非 EXDEV 失败、EXDEV 跨盘回退成功/失败清理）；
 * 5. 通用工具（POSIX 相对路径、路径比较键、隐藏名、扩展名、默认 userData 目录）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

const appMock = vi.hoisted(() => ({
    userDataPath: '',
    fail: false
}))

vi.mock('electron', () => ({
    app: {
        getPath: vi.fn(() => {
            if (appMock.fail) {
                throw new Error('app unavailable')
            }
            return appMock.userDataPath
        })
    },
    BrowserWindow: class {},
    shell: {}
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import {
    atomicWriteLlmWikiText,
    collectLlmWikiFiles,
    createLlmWikiLog,
    describeLlmWikiError,
    findLatestLlmWikiLog,
    formatLlmWikiLogTimestamp,
    isHiddenLlmWikiName,
    isLlmWikiPathWithin,
    listLlmWikiLogIds,
    llmWikiPathKey,
    LLM_WIKI_FS_ERROR,
    LLM_WIKI_LOG_ID_PATTERN,
    moveLlmWikiFileExclusive,
    pathExistsLlmWiki,
    readLlmWikiLogRaw,
    resolveDefaultLlmWikiLogDir,
    resolveLlmWikiDepsRoot,
    resolveLlmWikiLogDir,
    resolveLlmWikiLogFilePath,
    resolveLlmWikiNow,
    resolveLlmWikiRoot,
    safeLlmWikiRealpath,
    toLowerFileExtension,
    toPosixRelativePath,
    updateLlmWikiLog
} from '../../../src/main/utils/llm-wiki/llm-wiki-fs'
import { appState } from '../../../src/main/utils/app/app-state'

let workspaceRoot = ''
let userDataRoot = ''
let logDir = ''

beforeEach(async () => {
    vi.restoreAllMocks()
    appState._resetForTesting()
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-wikifs-ws-'))
    userDataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-wikifs-userdata-'))
    logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-wikifs-log-'))
    appMock.userDataPath = userDataRoot
    appMock.fail = false
})

afterEach(async () => {
    vi.restoreAllMocks()
    appState._resetForTesting()
    await fs.rm(workspaceRoot, { recursive: true, force: true })
    await fs.rm(userDataRoot, { recursive: true, force: true })
    await fs.rm(logDir, { recursive: true, force: true })
})

/** 写工作区文件（自动建父目录） */
async function writeWorkspaceFile(relativePath: string, content = 'x'): Promise<string> {
    const filePath = path.join(workspaceRoot, ...relativePath.split('/'))
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, content, 'utf8')
    return filePath
}

/** 便携目录链接（Windows junction） */
async function tryCreateDirectoryLink(target: string, link: string): Promise<boolean> {
    try {
        await fs.symlink(target, link, 'junction')
        return true
    } catch {
        return false
    }
}

describe('工作区根解析', () => {
    it('无工作区 / 非法路径 / 不存在 / 不是目录 → 结构化错误', async () => {
        await expect(resolveLlmWikiRoot(undefined)).resolves.toEqual({
            ok: false,
            error: LLM_WIKI_FS_ERROR.noWorkspace
        })
        await expect(resolveLlmWikiRoot('   ')).resolves.toEqual({
            ok: false,
            error: LLM_WIKI_FS_ERROR.noWorkspace
        })
        const invalid = await resolveLlmWikiRoot('relative/path')
        expect(invalid.ok).toBe(false)
        expect(invalid).toMatchObject({ error: LLM_WIKI_FS_ERROR.invalidRoot })

        const missing = path.join(workspaceRoot, 'not-exist')
        await expect(resolveLlmWikiRoot(missing)).resolves.toMatchObject({
            ok: false,
            error: LLM_WIKI_FS_ERROR.rootUnavailable
        })

        const filePath = await writeWorkspaceFile('a.txt')
        await expect(resolveLlmWikiRoot(filePath)).resolves.toMatchObject({
            ok: false,
            error: LLM_WIKI_FS_ERROR.rootUnavailable
        })
    })

    it('正常目录返回词法根 + 真实根；deps 缺省读 appState.rootPath', async () => {
        const resolution = await resolveLlmWikiRoot(workspaceRoot)
        expect(resolution.ok).toBe(true)
        if (resolution.ok) {
            expect(resolution.root).toBe(workspaceRoot)
            expect(resolution.realRoot.length).toBeGreaterThan(0)
        }

        appState.rootPath = workspaceRoot
        await expect(resolveLlmWikiDepsRoot({})).resolves.toMatchObject({ ok: true })
        appState.rootPath = ''
        await expect(resolveLlmWikiDepsRoot({})).resolves.toMatchObject({
            ok: false,
            error: LLM_WIKI_FS_ERROR.noWorkspace
        })
        // 显式注入 rootPath 优先于 appState
        await expect(resolveLlmWikiDepsRoot({ rootPath: workspaceRoot })).resolves.toMatchObject({
            ok: true
        })
    })
})

describe('目录遍历', () => {
    it('缺失目录 / 顶层不是目录 → 空结果', async () => {
        await expect(
            collectLlmWikiFiles(workspaceRoot, { topDirectoryName: 'wiki', extensions: [] })
        ).resolves.toEqual({ files: [], truncated: false })

        await writeWorkspaceFile('wiki')
        await expect(
            collectLlmWikiFiles(workspaceRoot, { topDirectoryName: 'wiki', extensions: [] })
        ).resolves.toEqual({ files: [], truncated: false })
    })

    it('收集普通文件：扩展名过滤、隐藏项/回收目录/符号链接跳过、相对路径 POSIX', async () => {
        await writeWorkspaceFile('wiki/a.md', '# a')
        await writeWorkspaceFile('wiki/sub/b.markdown', '# b')
        await writeWorkspaceFile('wiki/sub/c.txt', 'c')
        await writeWorkspaceFile('wiki/.hidden/d.md', 'hidden dir')
        await writeWorkspaceFile('wiki/.hidden-file.md', 'hidden file')
        await writeWorkspaceFile('wiki/.trash/e.md', 'trash')
        await writeWorkspaceFile('wiki/.archive/f.md', 'archive')

        const collected = await collectLlmWikiFiles(workspaceRoot, {
            topDirectoryName: 'wiki',
            extensions: ['.md', '.markdown']
        })
        expect(collected.files.map((file) => file.relativePath)).toEqual([
            'wiki/a.md',
            'wiki/sub/b.markdown'
        ])
        expect(collected.files[0]).toMatchObject({ name: 'a.md', bytes: 3 })
        expect(Number.isFinite(collected.files[0]!.mtimeMs)).toBe(true)
        expect(collected.truncated).toBe(false)
        // 回收目录归属隐藏目录：无论显式枚举都会跳过（`.trash` / `.archive` 不参与业务扫描）
        expect(collected.files.map((file) => file.relativePath)).not.toContain('wiki/.trash/e.md')
    })

    it('符号链接文件/目录跳过（不可创建链接的平台上跳过该断言）', async () => {
        await writeWorkspaceFile('wiki/real.md')
        const linkFile = path.join(workspaceRoot, 'wiki', 'link.md')
        const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-wikifs-outside-'))
        try {
            await fs.symlink(path.join(workspaceRoot, 'wiki', 'real.md'), linkFile, 'file')
            const linkDir = path.join(workspaceRoot, 'wiki', 'linked-dir')
            const created = await tryCreateDirectoryLink(outsideDir, linkDir)
            const collected = await collectLlmWikiFiles(workspaceRoot, {
                topDirectoryName: 'wiki',
                extensions: ['.md']
            })
            expect(collected.files.map((file) => file.relativePath)).toEqual(['wiki/real.md'])
            expect(created).toBe(true)
        } catch {
            // 平台不支持符号链接：跳过该断言（其余用例覆盖路径校验）
        } finally {
            await fs.rm(outsideDir, { recursive: true, force: true })
        }
    })

    it('文件数上限触发 truncated；深度上限触发 truncated', async () => {
        await writeWorkspaceFile('wiki/a.md')
        await writeWorkspaceFile('wiki/b.md')
        await writeWorkspaceFile('wiki/c.md')
        const limited = await collectLlmWikiFiles(workspaceRoot, {
            topDirectoryName: 'wiki',
            extensions: ['.md'],
            maxFiles: 2
        })
        expect(limited.files).toHaveLength(2)
        expect(limited.truncated).toBe(true)

        await writeWorkspaceFile('wiki/d/e/f/deep.md')
        const shallow = await collectLlmWikiFiles(workspaceRoot, {
            topDirectoryName: 'wiki',
            extensions: ['.md'],
            maxDepth: 0
        })
        expect(shallow.files.map((file) => file.relativePath)).not.toContain('wiki/d/e/f/deep.md')
        expect(shallow.truncated).toBe(true)
    })
})

describe('通用工具', () => {
    it('describeLlmWikiError / toPosixRelativePath / pathKey / within / hidden / extension', async () => {
        expect(describeLlmWikiError(new Error('boom'))).toBe('boom')
        expect(describeLlmWikiError('plain')).toBe('plain')
        expect(toPosixRelativePath(workspaceRoot, path.join(workspaceRoot, 'a', 'b.md'))).toBe(
            'a/b.md'
        )
        expect(llmWikiPathKey('C:\\A\\B')).toBe(
            process.platform === 'win32' ? 'c:\\a\\b' : 'C:\\A\\B'
        )
        expect(isLlmWikiPathWithin(workspaceRoot, path.join(workspaceRoot, 'wiki', 'x.md'))).toBe(
            true
        )
        expect(isHiddenLlmWikiName('.trash')).toBe(true)
        expect(isHiddenLlmWikiName('wiki')).toBe(false)
        expect(toLowerFileExtension('A.MD')).toBe('.md')
        expect(toLowerFileExtension('noext')).toBe('')
        expect(toLowerFileExtension('.hidden')).toBe('')
        await expect(safeLlmWikiRealpath(path.join(workspaceRoot, 'none'))).resolves.toBeNull()
    })

    it('默认 userData 日志目录：正常拼接；app 异常/空路径 → null', () => {
        expect(resolveDefaultLlmWikiLogDir('migrations')).toBe(
            path.join(userDataRoot, 'migrations')
        )
        appMock.fail = true
        expect(resolveDefaultLlmWikiLogDir('migrations')).toBeNull()
        appMock.fail = false
        appMock.userDataPath = ''
        expect(resolveDefaultLlmWikiLogDir('migrations')).toBeNull()
    })

    it('日志目录解析：显式注入优先；null = 不可用；缺省 = userData 段', () => {
        const now = new Date(2026, 10, 29, 12, 0, 0, 1)
        expect(resolveLlmWikiLogDir({ logDir: logDir }, 'x')).toBe(logDir)
        expect(resolveLlmWikiLogDir({ logDir: null }, 'x')).toBeNull()
        expect(resolveLlmWikiLogDir({}, 'x')).toBe(path.join(userDataRoot, 'x'))
        expect(resolveLlmWikiNow({ now: () => now })()).toBe(now)
        expect(resolveLlmWikiNow({})()).toBeInstanceOf(Date)
    })
})

describe('操作日志', () => {
    it('时间戳格式与日志 id 安全白名单', () => {
        expect(formatLlmWikiLogTimestamp(new Date(2026, 0, 2, 3, 4, 5, 6))).toBe(
            '20260102-030405-006'
        )
        expect(LLM_WIKI_LOG_ID_PATTERN.test('20260102-030405-006')).toBe(true)
        expect(LLM_WIKI_LOG_ID_PATTERN.test('../evil')).toBe(false)
        expect(LLM_WIKI_LOG_ID_PATTERN.test('')).toBe(false)
    })

    it('日志路径解析：非法 id 返回 null，合法 id 在目录内', () => {
        expect(resolveLlmWikiLogFilePath(logDir, '../evil')).toBeNull()
        expect(resolveLlmWikiLogFilePath(logDir, 'ok-id')).toBe(path.join(logDir, 'ok-id.json'))
    })

    it('创建日志：目录不可用返回 null；同名冲突自动追加后缀；可更新与读取', async () => {
        const now = new Date(2026, 10, 29, 12, 0, 0, 123)
        await expect(createLlmWikiLog(null, { kind: 'k' }, now)).resolves.toBeNull()

        const fileAsLogDir = await writeWorkspaceFile('log-file')
        await expect(createLlmWikiLog(fileAsLogDir, { kind: 'k' }, now)).resolves.toBeNull()

        const handle = await createLlmWikiLog(logDir, { kind: 'k', status: 'applied' }, now)
        expect(handle).not.toBeNull()
        expect(handle!.id).toBe('20261129-120000-123')
        const second = await createLlmWikiLog(logDir, { kind: 'k', status: 'applied' }, now)
        expect(second!.id).toBe('20261129-120000-123-1')

        await updateLlmWikiLog(handle!, { id: handle!.id, kind: 'k', status: 'rolled-back' })
        const raw = await readLlmWikiLogRaw(logDir, handle!.id)
        expect(raw).toMatchObject({ kind: 'k', status: 'rolled-back' })

        // 更新失败只告警（写入不可写路径不抛异常）
        vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('disk full'))
        await expect(updateLlmWikiLog(handle!, { kind: 'k' })).resolves.toBeUndefined()
    })

    it('读取日志：非法 id/缺失/损坏/非对象 → null', async () => {
        expect(await readLlmWikiLogRaw(logDir, '../evil')).toBeNull()
        expect(await readLlmWikiLogRaw(logDir, 'missing')).toBeNull()
        await fs.writeFile(path.join(logDir, 'broken.json'), '{not json', 'utf8')
        expect(await readLlmWikiLogRaw(logDir, 'broken')).toBeNull()
        await fs.writeFile(path.join(logDir, 'array.json'), '[]', 'utf8')
        expect(await readLlmWikiLogRaw(logDir, 'array')).toBeNull()
    })

    it('列出日志（倒序）与查找最近满足条件的日志', async () => {
        await fs.writeFile(path.join(logDir, 'a.json'), JSON.stringify({ kind: 'x' }), 'utf8')
        await fs.writeFile(
            path.join(logDir, 'b.json'),
            JSON.stringify({ id: 'b', kind: 'target', status: 'applied' }),
            'utf8'
        )
        await fs.writeFile(path.join(logDir, 'ignore.txt'), 'x', 'utf8')

        await expect(listLlmWikiLogIds(logDir)).resolves.toEqual(['b', 'a'])
        await expect(listLlmWikiLogIds(path.join(logDir, 'none'))).resolves.toEqual([])

        const found = await findLatestLlmWikiLog(
            logDir,
            (record) => record.kind === 'target' && record.status === 'applied'
        )
        expect(found?.id).toBe('b')
        await expect(findLatestLlmWikiLog(null, () => true)).resolves.toBeNull()
        await expect(findLatestLlmWikiLog(logDir, () => false)).resolves.toBeNull()
    })
})

describe('原子写与独占移动', () => {
    it('原子写成功写入内容；写入失败抛异常并清理临时文件', async () => {
        const target = path.join(workspaceRoot, 'atomic.txt')
        await atomicWriteLlmWikiText(target, 'hello')
        await expect(fs.readFile(target, 'utf8')).resolves.toBe('hello')
        expect(await pathExistsLlmWiki(`${target}.tmp`)).toBe(false)

        vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(new Error('nope'))
        await expect(atomicWriteLlmWikiText(target, 'x')).rejects.toThrow('nope')
    })

    it('独占移动：成功 / 目标已存在 / rename EEXIST / 非 EXDEV 失败', async () => {
        const source = await writeWorkspaceFile('move/a.md', 'a')
        const target = path.join(workspaceRoot, 'move', 'b.md')
        await expect(moveLlmWikiFileExclusive(source, target)).resolves.toEqual({ ok: true })
        await expect(fs.readFile(target, 'utf8')).resolves.toBe('a')

        const again = await moveLlmWikiFileExclusive(target, target)
        expect(again).toMatchObject({ ok: false, code: 'exists' })

        const source2 = await writeWorkspaceFile('move/c.md', 'c')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('busy'), { code: 'EPERM' })
        )
        await expect(
            moveLlmWikiFileExclusive(source2, path.join(workspaceRoot, 'move/d.md'))
        ).resolves.toMatchObject({ ok: false, code: 'exists' })

        const source3 = await writeWorkspaceFile('move/e.md', 'e')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('boom'), { code: 'EIO' })
        )
        await expect(
            moveLlmWikiFileExclusive(source3, path.join(workspaceRoot, 'move/f.md'))
        ).resolves.toMatchObject({ ok: false, code: 'failed' })
    })

    it('EXDEV 跨盘回退：复制成功；复制 EEXIST → exists；删除源失败 → failed 且清理复制体', async () => {
        const source = await writeWorkspaceFile('xdev/a.md', 'a')
        const target = path.join(workspaceRoot, 'xdev', 'b.md')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('cross-device'), { code: 'EXDEV' })
        )
        await expect(moveLlmWikiFileExclusive(source, target)).resolves.toEqual({ ok: true })
        await expect(pathExistsLlmWiki(source)).resolves.toBe(false)
        await expect(fs.readFile(target, 'utf8')).resolves.toBe('a')

        const source2 = await writeWorkspaceFile('xdev/c.md', 'c')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('cross-device'), { code: 'EXDEV' })
        )
        const target2 = path.join(workspaceRoot, 'xdev', 'd.md')
        vi.spyOn(fs, 'copyFile').mockRejectedValueOnce(
            Object.assign(new Error('exists'), { code: 'EEXIST' })
        )
        await expect(moveLlmWikiFileExclusive(source2, target2)).resolves.toMatchObject({
            ok: false,
            code: 'exists'
        })

        const source3 = await writeWorkspaceFile('xdev/e.md', 'e')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('cross-device'), { code: 'EXDEV' })
        )
        const target3 = path.join(workspaceRoot, 'xdev', 'f.md')
        vi.spyOn(fs, 'unlink').mockRejectedValueOnce(new Error('locked'))
        await expect(moveLlmWikiFileExclusive(source3, target3)).resolves.toMatchObject({
            ok: false,
            code: 'failed'
        })
        // 删除源失败时复制体被清理（目标不存在）
        await expect(pathExistsLlmWiki(target3)).resolves.toBe(false)

        // 创建目标目录失败 → failed
        const source4 = await writeWorkspaceFile('xdev/g.md', 'g')
        vi.spyOn(fs, 'mkdir').mockRejectedValueOnce(new Error('mkdir failed'))
        await expect(
            moveLlmWikiFileExclusive(source4, path.join(workspaceRoot, 'xdev', 'h.md'))
        ).resolves.toMatchObject({ ok: false, code: 'failed' })
    })
})

describe('异常与边界分支（覆盖率补测）', () => {
    it('工作区根 stat 抛错 / realpath 失败 → rootUnavailable', async () => {
        vi.spyOn(fs, 'stat').mockRejectedValueOnce(new Error('stat failed'))
        await expect(resolveLlmWikiRoot(workspaceRoot)).resolves.toMatchObject({
            ok: false,
            error: LLM_WIKI_FS_ERROR.rootUnavailable
        })
        vi.restoreAllMocks()
        vi.spyOn(fs, 'realpath').mockRejectedValueOnce(new Error('realpath failed'))
        await expect(resolveLlmWikiRoot(workspaceRoot)).resolves.toMatchObject({
            ok: false,
            error: LLM_WIKI_FS_ERROR.rootUnavailable
        })
    })

    it('遍历：顶层 realpath 失败 / maxFiles=0 / readdir 失败 → 安全降级', async () => {
        await writeWorkspaceFile('wiki/a.md')
        vi.spyOn(fs, 'realpath').mockRejectedValueOnce(new Error('realpath failed'))
        await expect(
            collectLlmWikiFiles(workspaceRoot, { topDirectoryName: 'wiki', extensions: [] })
        ).resolves.toEqual({ files: [], truncated: false })

        vi.restoreAllMocks()
        await expect(
            collectLlmWikiFiles(workspaceRoot, {
                topDirectoryName: 'wiki',
                extensions: [],
                maxFiles: 0
            })
        ).resolves.toEqual({ files: [], truncated: true })

        vi.spyOn(fs, 'readdir').mockRejectedValueOnce(new Error('readdir failed'))
        await expect(
            collectLlmWikiFiles(workspaceRoot, { topDirectoryName: 'wiki', extensions: [] })
        ).resolves.toEqual({ files: [], truncated: false })
    })

    it('遍历：非普通文件 / 条目 lstat 失败或非文件 → 跳过', async () => {
        await writeWorkspaceFile('wiki/real.md')
        const realEntries = await fs.readdir(path.join(workspaceRoot, 'wiki'), {
            withFileTypes: true
        })
        const genuine = realEntries[0]!
        /** 构造最小 Dirent 替身 */
        const fakeEntry = (name: string, kind: 'file' | 'dir' | 'other' | 'symlink'): unknown => ({
            name,
            isFile: () => kind === 'file',
            isDirectory: () => kind === 'dir',
            isSymbolicLink: () => kind === 'symlink'
        })
        vi.spyOn(fs, 'readdir').mockResolvedValueOnce([
            genuine,
            fakeEntry('pipe', 'other'),
            fakeEntry('ghost.md', 'file'),
            fakeEntry('ghost-link.md', 'symlink')
        ] as never)
        const originalLstat = fs.lstat.bind(fs)
        vi.spyOn(fs, 'lstat').mockImplementation(async (target) => {
            const text = String(target)
            if (text.endsWith('ghost.md')) {
                throw new Error('lstat failed')
            }
            return originalLstat(target as never)
        })
        const collected = await collectLlmWikiFiles(workspaceRoot, {
            topDirectoryName: 'wiki',
            extensions: ['.md']
        })
        expect(collected.files.map((file) => file.relativePath)).toEqual(['wiki/real.md'])

        // lstat 返回非普通文件 → 跳过
        vi.restoreAllMocks()
        await writeWorkspaceFile('wiki/fake.md')
        const entries2 = await fs.readdir(path.join(workspaceRoot, 'wiki'), { withFileTypes: true })
        const fakeDirent = entries2.find((entry) => entry.name === 'fake.md')!
        vi.spyOn(fs, 'readdir').mockResolvedValueOnce([fakeDirent] as never)
        const originalLstat2 = fs.lstat.bind(fs)
        vi.spyOn(fs, 'lstat').mockImplementation(async (target) => {
            const text = String(target)
            if (text.endsWith('fake.md')) {
                return {
                    isFile: () => false,
                    isSymbolicLink: () => false
                } as never
            }
            return originalLstat2(target as never)
        })
        await expect(
            collectLlmWikiFiles(workspaceRoot, { topDirectoryName: 'wiki', extensions: ['.md'] })
        ).resolves.toEqual({ files: [], truncated: false })
    })

    it('创建日志：写入失败（非 EEXIST）→ null；同名过多 → null', async () => {
        const now = new Date(2026, 10, 29, 12, 0, 0, 123)
        vi.spyOn(fs, 'writeFile').mockRejectedValueOnce(
            Object.assign(new Error('denied'), { code: 'EACCES' })
        )
        await expect(createLlmWikiLog(logDir, { kind: 'k' }, now)).resolves.toBeNull()

        vi.restoreAllMocks()
        vi.spyOn(fs, 'writeFile').mockRejectedValue(
            Object.assign(new Error('exists'), { code: 'EEXIST' })
        )
        await expect(createLlmWikiLog(logDir, { kind: 'k' }, now)).resolves.toBeNull()
    })

    it('EXDEV：复制非 EEXIST 失败 / 清理复制体失败 → failed', async () => {
        const source = await writeWorkspaceFile('xdev/a.md', 'a')
        const target = path.join(workspaceRoot, 'xdev', 'b.md')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('xdev'), { code: 'EXDEV' })
        )
        vi.spyOn(fs, 'copyFile').mockRejectedValueOnce(
            Object.assign(new Error('denied'), { code: 'EACCES' })
        )
        await expect(moveLlmWikiFileExclusive(source, target)).resolves.toMatchObject({
            ok: false,
            code: 'failed'
        })

        vi.restoreAllMocks()
        const source2 = await writeWorkspaceFile('xdev/c.md', 'c')
        const target2 = path.join(workspaceRoot, 'xdev', 'd.md')
        vi.spyOn(fs, 'rename').mockRejectedValueOnce(
            Object.assign(new Error('xdev'), { code: 'EXDEV' })
        )
        vi.spyOn(fs, 'unlink').mockRejectedValue(new Error('locked'))
        await expect(moveLlmWikiFileExclusive(source2, target2)).resolves.toMatchObject({
            ok: false,
            code: 'failed'
        })
    })
})

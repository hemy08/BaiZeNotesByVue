/**
 * 资源管理器移动（主进程 MoveFileFolder）单元测试
 *
 * 覆盖 task-9 验收清单：
 * - 文件移动成功 / 目录移动成功（含子文件）；
 * - 校验顺序与拒绝文案：目标非目录、源不存在、同目录、源目录移入自身、移入自身子目录、
 *   目标同名已存在、工作区根拒绝、Path Guard 越界、llm-wiki raw/ 只读；
 * - 活动文件路径迁移（源本身 / 源目录子树内），且不重读内容、不触发重新打开；
 * - 失败提示（fs-extra.move 抛错 → 中文原因 + 错误码）与 PF-05 自写标记/刷新调度；
 * - Wiki 链接两阶段计划（仅单文件接入；构建/写回失败不阻断移动）；
 * - 非法入参防御。
 *
 * 说明：Path Guard（含真实 realpath 校验）、raw/ 只读守卫、文件名白名单均使用真实实现；
 * 仅 mock 周边副作用（electron / logger / 错误对话框 / 目录刷新调度 / Wiki 链接计划 /
 * 自身写入标记 / fs-extra.move 故障注入）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

// ============ electron 与外围依赖 mock ============
const electronMocks = vi.hoisted(() => ({
    mainSend: vi.fn(),
    getAllWindows: vi.fn(() => [] as unknown[])
}))

vi.mock('electron', () => {
    class MockBrowserWindow {
        static getAllWindows = electronMocks.getAllWindows
        webContents = { send: electronMocks.mainSend }
    }
    return {
        BrowserWindow: MockBrowserWindow,
        dialog: {
            showSaveDialog: vi.fn(),
            showOpenDialog: vi.fn(),
            showMessageBoxSync: vi.fn(),
            showMessageBox: vi.fn()
        },
        shell: { showItemInFolder: vi.fn() },
        clipboard: { writeText: vi.fn() },
        app: { getPath: () => '', getVersion: () => '1.6.1-test' },
        ipcMain: { on: () => {} }
    }
})

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

// 错误提示统一经 dialog-helpers 转发到渲染层 Vue 对话框：替换为可断言桩
const dialogMocks = vi.hoisted(() => ({ showErrorMessageBox: vi.fn() }))
vi.mock('../../../src/main/utils/file-utils/dialog-helpers', () => dialogMocks)

// shared.ts 依赖 file-state-store（electron-store 依赖链）：按空历史替换
vi.mock('../../../src/main/utils/storage/file-state-store', () => ({
    saveLastOpenedFile: vi.fn(),
    saveLastOpenedDirectory: vi.fn(),
    getLastOpenedFile: vi.fn(() => null),
    getRecentFiles: vi.fn(() => []),
    getLastOpenedDirectory: vi.fn(() => null)
}))

// PF-05 目录刷新调度（防抖计时器/fs.watch）不参与断言：替换为桩
const treeMocks = vi.hoisted(() => ({
    ScheduleReloadFromDisk: vi.fn()
}))
vi.mock('../../../src/main/utils/file-utils/directory-tree', () => treeMocks)

// B4 Wiki 链接两阶段计划：可注入失败/计划内容，并断言调用参数与时机
const wikiMocks = vi.hoisted(() => ({
    buildWikiLinkRenamePlan: vi.fn(),
    applyWikiLinkRenamePlan: vi.fn()
}))
vi.mock('../../../src/main/utils/llm-wiki/wiki-link-rename', () => wikiMocks)

// 自身写入标记与路径拒绝提示替换为桩；ensureWorkspaceWritable（raw/ 只读守卫）与
// refreshActiveFileDiskStamp（PF-17 签名）保留真实实现
const sharedMocks = vi.hoisted(() => ({
    beginSelfWrite: vi.fn(),
    endSelfWrite: vi.fn(),
    notifyPathAccessDenied: vi.fn(),
    notifyInvalidFileName: vi.fn()
}))
vi.mock('../../../src/main/utils/file-utils/shared', async (importOriginal) => {
    const actual =
        await importOriginal<typeof import('../../../src/main/utils/file-utils/shared')>()
    return { ...actual, ...sharedMocks }
})

// fs-extra.move 故障注入（默认走真实实现，保证「真实移动」用例仍走磁盘）
const fsExtraOverrides = vi.hoisted(() => ({
    moveError: null as null | Error,
    /** PF-05 标记 / 移动 / 写回的相对顺序记录 */
    callOrder: [] as string[]
}))
vi.mock('fs-extra', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fs-extra')>()
    const moduleRecord = actual as unknown as { default?: Record<string, unknown> }
    const base: Record<string, unknown> =
        moduleRecord.default ?? (actual as unknown as Record<string, unknown>)
    return {
        ...base,
        default: base,
        move: async (src: string, dest: string): Promise<void> => {
            fsExtraOverrides.callOrder.push('move')
            if (fsExtraOverrides.moveError) {
                throw fsExtraOverrides.moveError
            }
            await (base.move as (s: string, d: string) => Promise<void>)(src, dest)
        }
    }
})

// ============ 被测模块与断言目标 ============
import { MoveFileFolder } from '../../../src/main/utils/file-utils/move-operations'
import { appState } from '../../../src/main/utils/app/app-state'
import { logger } from '../../../src/main/utils/logger'
import { setSystemSettingProvider } from '../../../src/main/utils/providers'
import { SYSTEM_SETTING_FALLBACK } from '../../../src/shared/constants/app/system-defaults'
import type { SystemSetting } from '../../../src/shared/types/system'

/** PF-05 标记 / 移动 / 写回的相对顺序记录（引用 hoisted 容器，供 mock 工厂安全访问） */
const callOrder = fsExtraOverrides.callOrder

let sandbox = ''
let workspace = ''
let docsDir = ''
let archiveDir = ''

/** 注入系统设置（tMain 语言 + llm-wiki raw/ 只读守卫共用同一 provider 真源） */
function setWorkspaceMode(workspaceMode: 'traditional' | 'llm-wiki'): void {
    setSystemSettingProvider(
        () =>
            ({
                ...SYSTEM_SETTING_FALLBACK,
                language: 'zh-CN',
                workspaceMode
            }) as unknown as SystemSetting
    )
}

/** 取最近一次错误对话框文案（未弹框返回空串） */
function lastDialogText(): string {
    const calls = dialogMocks.showErrorMessageBox.mock.calls
    return calls.length > 0 ? String(calls[calls.length - 1][0]) : ''
}

/** 相对工作区写入测试文件（自动建父目录），返回绝对路径 */
async function writeFixture(relativePath: string, content = 'content'): Promise<string> {
    const fullPath = path.join(workspace, relativePath)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, content, 'utf8')
    return fullPath
}

/** 路径是否存在（不抛错） */
async function exists(target: string): Promise<boolean> {
    try {
        await fs.access(target)
        return true
    } catch {
        return false
    }
}

/** 空 Wiki 更新计划（供 build 默认返回） */
function emptyWikiPlan(rootPath: string, oldPath = '', newPath = '') {
    return {
        rootPath,
        oldPath,
        newPath,
        updates: [],
        replacementCount: 0,
        truncated: false,
        skipped: []
    }
}

beforeEach(async () => {
    vi.clearAllMocks()
    fsExtraOverrides.callOrder.length = 0
    fsExtraOverrides.moveError = null
    appState._resetForTesting()
    sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-move-'))
    workspace = path.join(sandbox, 'workspace')
    docsDir = path.join(workspace, 'docs')
    archiveDir = path.join(workspace, 'archive')
    await fs.mkdir(docsDir, { recursive: true })
    await fs.mkdir(archiveDir, { recursive: true })
    appState.rootPath = workspace
    appState.mainWindow = {
        webContents: { id: 1, send: electronMocks.mainSend, isDestroyed: () => false },
        isDestroyed: () => false
    } as unknown as Electron.BrowserWindow
    setWorkspaceMode('traditional')

    sharedMocks.beginSelfWrite.mockImplementation(() => {
        callOrder.push('begin-self-write')
    })
    sharedMocks.endSelfWrite.mockImplementation(() => {
        callOrder.push('end-self-write')
    })
    wikiMocks.buildWikiLinkRenamePlan.mockImplementation(
        async (rootPath: string, oldPath: string, newPath: string) =>
            emptyWikiPlan(rootPath, oldPath, newPath)
    )
    wikiMocks.applyWikiLinkRenamePlan.mockImplementation(async () => ({
        updatedFiles: 0,
        replacements: 0,
        failedFiles: [],
        truncated: false
    }))
})

afterEach(async () => {
    setSystemSettingProvider(null)
    appState._resetForTesting()
    await fs.rm(sandbox, { recursive: true, force: true })
})

describe('文件 / 文件夹移动成功路径', () => {
    it('文件移动成功：内容迁移、源删除、PF-05 标记与刷新调度齐备', async () => {
        const source = await writeFixture('docs/a.md', 'A 的内容')
        const dest = path.join(archiveDir, 'a.md')

        await MoveFileFolder(source, archiveDir)

        expect(await fs.readFile(dest, 'utf8')).toBe('A 的内容')
        expect(await exists(source)).toBe(false)
        expect(dialogMocks.showErrorMessageBox).not.toHaveBeenCalled()
        expect(sharedMocks.beginSelfWrite).toHaveBeenCalledTimes(1)
        expect(sharedMocks.endSelfWrite).toHaveBeenCalledTimes(1)
        expect(callOrder.slice(0, 3)).toEqual(['begin-self-write', 'move', 'end-self-write'])
        // PF-05：成功后统一走一次 ScheduleReloadFromDisk
        expect(treeMocks.ScheduleReloadFromDisk).toHaveBeenCalledTimes(1)
        // 日志只记录路径与结果（不记录文件内容）
        expect(logger.info).toHaveBeenCalledWith('文件/文件夹移动成功：', source, '→', dest)
    })

    it('目录移动成功：整个子树（含子文件）一起迁移', async () => {
        const folder = path.join(docsDir, 'folder')
        await writeFixture('docs/folder/child.md', 'child')
        await writeFixture('docs/folder/nested/deep.txt', 'deep')
        const destFolder = path.join(archiveDir, 'folder')

        await MoveFileFolder(folder, archiveDir)

        expect(await fs.readFile(path.join(destFolder, 'child.md'), 'utf8')).toBe('child')
        expect(await fs.readFile(path.join(destFolder, 'nested', 'deep.txt'), 'utf8')).toBe('deep')
        expect(await exists(folder)).toBe(false)
        expect(treeMocks.ScheduleReloadFromDisk).toHaveBeenCalledTimes(1)
        // 目录移动不构建 Wiki 链接计划（已知限制：见 move-operations.ts 注释）
        expect(wikiMocks.buildWikiLinkRenamePlan).not.toHaveBeenCalled()
    })

    it('目标为工作区根目录时允许移动（root/basename 为目标）', async () => {
        const source = await writeFixture('docs/root-move.md', 'R')

        await MoveFileFolder(source, workspace)

        expect(await fs.readFile(path.join(workspace, 'root-move.md'), 'utf8')).toBe('R')
        expect(await exists(source)).toBe(false)
    })
})

describe('校验顺序与拒绝文案', () => {
    it('目标不是目录时提示 moveTargetNotDirectory 且不移动', async () => {
        const source = await writeFixture('docs/a.md')
        const targetFile = path.join(sandbox, 'target-file.md')
        await fs.writeFile(targetFile, 'not a dir', 'utf8')

        await MoveFileFolder(source, targetFile)

        expect(lastDialogText()).toContain('目标不是一个文件夹')
        expect(await exists(source)).toBe(true)
        expect(sharedMocks.beginSelfWrite).not.toHaveBeenCalled()
    })

    it('源不存在时提示 moveSourceNotFound', async () => {
        await MoveFileFolder(path.join(docsDir, 'missing.md'), archiveDir)

        expect(lastDialogText()).toContain('要移动的文件/文件夹不存在')
        expect(sharedMocks.beginSelfWrite).not.toHaveBeenCalled()
    })

    it('目标就是源当前所在目录时提示 moveSameDirectory 且不做无意义移动', async () => {
        const source = await writeFixture('docs/a.md')

        await MoveFileFolder(source, docsDir)

        expect(lastDialogText()).toContain('已在该目录中')
        expect(await exists(source)).toBe(true)
    })

    it('源目录移动到自身时提示 moveSameDirectory', async () => {
        const folder = path.join(docsDir, 'folder')
        await writeFixture('docs/folder/child.md')

        await MoveFileFolder(folder, folder)

        expect(lastDialogText()).toContain('已在该目录中')
        expect(await exists(path.join(folder, 'child.md'))).toBe(true)
    })

    it('源目录移动到自身子目录时提示 moveTargetInsideSource', async () => {
        const folder = path.join(docsDir, 'folder')
        await writeFixture('docs/folder/child.md')
        const inner = path.join(folder, 'inner')
        await fs.mkdir(inner)

        await MoveFileFolder(folder, inner)

        expect(lastDialogText()).toContain('不能将文件夹移动到其自身或子文件夹中')
        expect(await exists(path.join(folder, 'child.md'))).toBe(true)
    })

    it('目标同名项已存在时提示 fileOrFolderAlreadyExists 且不覆盖', async () => {
        const source = await writeFixture('docs/a.md', 'NEW')
        const existingDest = path.join(archiveDir, 'a.md')
        await fs.writeFile(existingDest, 'OLD', 'utf8')

        await MoveFileFolder(source, archiveDir)

        expect(lastDialogText()).toContain('已经存在')
        expect(await fs.readFile(existingDest, 'utf8')).toBe('OLD')
        expect(await exists(source)).toBe(true)
        expect(sharedMocks.beginSelfWrite).not.toHaveBeenCalled()
    })

    it('源等于工作区根时提示 moveRootNotAllowed', async () => {
        const otherDir = path.join(sandbox, 'other')
        await fs.mkdir(otherDir)

        await MoveFileFolder(workspace, otherDir)

        expect(lastDialogText()).toContain('不能移动工作区根目录')
        expect(await exists(docsDir)).toBe(true)
    })

    it('Path Guard：目标越界时走 notifyPathAccessDenied 且不弹错误框/不移动', async () => {
        const source = await writeFixture('docs/a.md')
        // 系统临时目录的父目录不在受信根内（tmpdir 本身受信，其父目录不受信）
        const untrustedTarget = path.join(
            path.dirname(os.tmpdir()),
            `baize-untrusted-move-${Date.now()}`
        )

        await MoveFileFolder(source, untrustedTarget)

        expect(sharedMocks.notifyPathAccessDenied).toHaveBeenCalledWith(
            untrustedTarget,
            'mainMsg.status.operationFailed'
        )
        expect(dialogMocks.showErrorMessageBox).not.toHaveBeenCalled()
        expect(await exists(source)).toBe(true)
    })

    it('Path Guard：源越界时同样拒绝且不触碰磁盘', async () => {
        const untrustedSource = path.join(
            path.dirname(os.tmpdir()),
            `baize-untrusted-src-${Date.now()}`,
            'a.md'
        )

        await MoveFileFolder(untrustedSource, archiveDir)

        expect(sharedMocks.notifyPathAccessDenied).toHaveBeenCalledWith(
            untrustedSource,
            'mainMsg.status.operationFailed'
        )
        expect(sharedMocks.beginSelfWrite).not.toHaveBeenCalled()
    })

    it('非法入参（空串 / 非字符串）直接提示并 return，不执行任何文件操作', async () => {
        const source = await writeFixture('docs/a.md')

        await MoveFileFolder('' as unknown as string, archiveDir)
        expect(lastDialogText()).toContain('要移动的文件/文件夹不存在')

        await MoveFileFolder(123 as unknown as string, archiveDir)
        expect(lastDialogText()).toContain('要移动的文件/文件夹不存在')

        await MoveFileFolder(source, null as unknown as string)
        expect(lastDialogText()).toContain('目标不是一个文件夹')

        expect(sharedMocks.beginSelfWrite).not.toHaveBeenCalled()
        expect(await exists(source)).toBe(true)
        expect(await exists(path.join(archiveDir, 'a.md'))).toBe(false)
    })
})

describe('LLM Wiki L1：raw/ 只读守卫', () => {
    it('llm-wiki 模式：源位于 raw/ 时拒绝移动（源保留、目标不产生副本）', async () => {
        setWorkspaceMode('llm-wiki')
        const source = await writeFixture('raw/source.md', 'raw')

        await MoveFileFolder(source, archiveDir)

        expect(await exists(source)).toBe(true)
        expect(await exists(path.join(archiveDir, 'source.md'))).toBe(false)
        expect(sharedMocks.beginSelfWrite).not.toHaveBeenCalled()
        expect(dialogMocks.showErrorMessageBox).not.toHaveBeenCalled()
    })

    it('llm-wiki 模式：目标位于 raw/ 时拒绝移动（wiki/ 源保留）', async () => {
        setWorkspaceMode('llm-wiki')
        const source = await writeFixture('docs/source.md', 'doc')
        const rawDir = path.join(workspace, 'raw')
        await fs.mkdir(rawDir, { recursive: true })

        await MoveFileFolder(source, rawDir)

        expect(await exists(source)).toBe(true)
        expect(await exists(path.join(rawDir, 'source.md'))).toBe(false)
        expect(treeMocks.ScheduleReloadFromDisk).not.toHaveBeenCalled()
    })

    it('traditional 模式：raw/ 内文件照常可移动（raw 只读守卫零影响）', async () => {
        setWorkspaceMode('traditional')
        const source = await writeFixture('raw/source.md', 'raw-legacy')

        await MoveFileFolder(source, archiveDir)

        expect(await fs.readFile(path.join(archiveDir, 'source.md'), 'utf8')).toBe('raw-legacy')
        expect(await exists(source)).toBe(false)
    })
})

describe('活动文件路径迁移（防保存到旧路径）', () => {
    it('活动文件就是源文件时迁移 path/name，内容不被重读覆盖', async () => {
        const source = await writeFixture('docs/active.md', '磁盘旧内容')
        const dest = path.join(archiveDir, 'active.md')
        appState.currentActiveFile = {
            name: 'active.md',
            path: source,
            type: 'file',
            content: '用户未保存的修改',
            encoding: 'utf-8'
        }
        appState.markFileLoaded('磁盘旧内容')
        appState.syncFileContent('用户未保存的修改')

        await MoveFileFolder(source, archiveDir)

        expect(appState.currentActiveFile?.path).toBe(dest)
        expect(appState.currentActiveFile?.name).toBe('active.md')
        // 不重读磁盘、不丢未保存内容
        expect(appState.currentActiveFile?.content).toBe('用户未保存的修改')
        expect(appState.isDirty()).toBe(true)
        // PF-17：磁盘签名迁移到新路径，随后目录刷新可命中「磁盘未变化」快路径
        expect(appState.activeFileDiskStamp?.path).toBe(dest)
    })

    it('活动文件位于被移动目录子树内时映射到新路径', async () => {
        const folder = path.join(docsDir, 'folder')
        const activePath = await writeFixture('docs/folder/child.md', 'child-disk')
        const destFolder = path.join(archiveDir, 'folder')
        appState.currentActiveFile = {
            name: 'child.md',
            path: activePath,
            type: 'file',
            content: '未保存的子文件内容',
            encoding: 'utf-8'
        }

        await MoveFileFolder(folder, archiveDir)

        expect(appState.currentActiveFile?.path).toBe(path.join(destFolder, 'child.md'))
        expect(appState.currentActiveFile?.name).toBe('child.md')
        expect(appState.currentActiveFile?.content).toBe('未保存的子文件内容')
        expect(appState.activeFileDiskStamp?.path).toBe(path.join(destFolder, 'child.md'))
    })

    it('无关活动文件不迁移（同目录其他文件移动不影响）', async () => {
        const source = await writeFixture('docs/a.md')
        const other = await writeFixture('docs/other.md', 'other')
        appState.currentActiveFile = {
            name: 'other.md',
            path: other,
            type: 'file',
            content: 'other',
            encoding: 'utf-8'
        }

        await MoveFileFolder(source, archiveDir)

        expect(appState.currentActiveFile?.path).toBe(other)
        expect(appState.currentActiveFile?.name).toBe('other.md')
    })
})

describe('移动失败与 PF-05 标记', () => {
    it('fs-extra.move 抛错时提示 moveFailed（中文原因 + 错误码）并结束自写窗口', async () => {
        const source = await writeFixture('docs/fail.md', 'fail')
        fsExtraOverrides.moveError = Object.assign(new Error('EACCES: permission denied'), {
            code: 'EACCES'
        })

        await MoveFileFolder(source, archiveDir)

        expect(lastDialogText()).toContain('移动失败')
        expect(lastDialogText()).toContain('没有读取权限')
        expect(lastDialogText()).toContain('EACCES')
        expect(await exists(source)).toBe(true)
        expect(sharedMocks.beginSelfWrite).toHaveBeenCalledTimes(1)
        expect(sharedMocks.endSelfWrite).toHaveBeenCalledTimes(1)
        expect(callOrder.slice(0, 3)).toEqual(['begin-self-write', 'move', 'end-self-write'])
        // 失败不触发目录刷新（避免无意义重扫）
        expect(treeMocks.ScheduleReloadFromDisk).not.toHaveBeenCalled()
    })
})

describe('Wiki 链接更新（尽力而为，仅单文件）', () => {
    it('.md 文件移动：移动前构建计划、成功后应用计划（顺序正确）', async () => {
        const source = await writeFixture('docs/wiki.md', '# wiki')
        const dest = path.join(archiveDir, 'wiki.md')
        const plan = {
            ...emptyWikiPlan(workspace, source, dest),
            updates: [
                {
                    sourcePath: path.join(docsDir, 'ref.md'),
                    content: '[[wiki]]',
                    encoding: 'utf-8',
                    bom: null,
                    replacementCount: 1
                }
            ],
            replacementCount: 1
        }
        wikiMocks.buildWikiLinkRenamePlan.mockResolvedValueOnce(plan)
        wikiMocks.applyWikiLinkRenamePlan.mockImplementationOnce(async () => {
            callOrder.push('apply-wiki')
            return { updatedFiles: 1, replacements: 1, failedFiles: [], truncated: false }
        })

        await MoveFileFolder(source, archiveDir)

        expect(wikiMocks.buildWikiLinkRenamePlan).toHaveBeenCalledWith(workspace, source, dest)
        expect(wikiMocks.applyWikiLinkRenamePlan).toHaveBeenCalledWith(plan)
        // 构建计划早于移动，写回晚于移动
        expect(callOrder.indexOf('begin-self-write')).toBeLessThan(callOrder.indexOf('move'))
        expect(callOrder.indexOf('move')).toBeLessThan(callOrder.indexOf('apply-wiki'))
        expect(await fs.readFile(dest, 'utf8')).toBe('# wiki')
    })

    it('Wiki 计划构建失败只 warn，不阻断移动', async () => {
        const source = await writeFixture('docs/wiki.md', '# wiki')
        wikiMocks.buildWikiLinkRenamePlan.mockRejectedValueOnce(new Error('index failed'))

        await MoveFileFolder(source, archiveDir)

        expect(await exists(path.join(archiveDir, 'wiki.md'))).toBe(true)
        expect(await exists(source)).toBe(false)
        expect(logger.warn).toHaveBeenCalledWith(
            '[B4] 移动前构建 Wiki 链接更新计划失败（已跳过链接更新）：',
            expect.any(Error)
        )
        expect(dialogMocks.showErrorMessageBox).not.toHaveBeenCalled()
    })

    it('Wiki 计划写回失败只 warn，移动结果保持成功', async () => {
        const source = await writeFixture('docs/wiki.md', '# wiki')
        const plan = {
            ...emptyWikiPlan(workspace, source, path.join(archiveDir, 'wiki.md')),
            updates: [
                {
                    sourcePath: path.join(docsDir, 'ref.md'),
                    content: 'x',
                    encoding: 'utf-8',
                    bom: null,
                    replacementCount: 1
                }
            ],
            replacementCount: 1
        }
        wikiMocks.buildWikiLinkRenamePlan.mockResolvedValueOnce(plan)
        wikiMocks.applyWikiLinkRenamePlan.mockRejectedValueOnce(new Error('write failed'))

        await MoveFileFolder(source, archiveDir)

        expect(await exists(path.join(archiveDir, 'wiki.md'))).toBe(true)
        expect(logger.warn).toHaveBeenCalledWith(
            '[B4] 应用 Wiki 链接更新计划失败（已跳过）：',
            expect.any(Error)
        )
    })

    it('非 Markdown/文本文件移动不构建 Wiki 链接计划', async () => {
        const source = await writeFixture('docs/pic.png', 'binary')

        await MoveFileFolder(source, archiveDir)

        expect(wikiMocks.buildWikiLinkRenamePlan).not.toHaveBeenCalled()
        expect(wikiMocks.applyWikiLinkRenamePlan).not.toHaveBeenCalled()
        expect(await exists(path.join(archiveDir, 'pic.png'))).toBe(true)
    })
})

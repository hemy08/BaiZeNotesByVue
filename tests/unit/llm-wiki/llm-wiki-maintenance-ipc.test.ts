/**
 * 1.5.8 Wave 4b：LLM Wiki 收尾 IPC handler 单测
 * （`src/main/ipc/llm/llm-wiki-maintenance-ipc.ts`）
 *
 * 覆盖：
 * 1. 注册形状：5 个 invoke 通道经 `ipcListenerManager.registerHandleOnce` 注册
 *    （withSenderCheck 包装），componentId 透传；
 * 2. 业务入口：无工作区结构化失败；载荷归一化失败；按 mode 分派
 *    （断链 preview/apply/rollback、孤儿 scan/clean/rollback、raw list/manage）；
 * 3. sender 校验：受信主窗口调用成功；不受信发送方返回统一拒绝对象且不写盘。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('electron', () => ({
    app: { getPath: vi.fn(() => path.join(os.tmpdir(), 'baize-maintipc-userdata')) },
    BrowserWindow: class {},
    shell: {},
    ipcMain: { handle: vi.fn(), removeHandler: vi.fn() }
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

const registers = vi.hoisted(() => ({
    calls: [] as Array<{ channel: string; listener: (...args: unknown[]) => unknown; id?: string }>
}))

vi.mock('../../../src/main/ipc/ipc-listener-manager', () => ({
    ipcListenerManager: {
        registerHandleOnce: (
            channel: string,
            listener: (...args: unknown[]) => unknown,
            id?: string
        ): string => {
            registers.calls.push({ channel, listener, id })
            return `${channel}:handle`
        }
    }
}))

import { IPC } from '../../../src/shared/ipc-channels'
import {
    LLM_WIKI_MAINTENANCE_IPC_COMPONENT_ID,
    llmWikiCleanOrphans,
    llmWikiFixLinks,
    llmWikiManageRaw,
    llmWikiRawList,
    llmWikiScanOrphans,
    registerLlmWikiMaintenanceIpc
} from '../../../src/main/ipc/llm/llm-wiki-maintenance-ipc'
import { appState } from '../../../src/main/utils/app/app-state'
import {
    isUntrustedSenderResult,
    resetTrustedSenderRegistry,
    setTrustedMainWindow
} from '../../../src/main/utils/ipc/ipc-security'

const mainWindow = {
    webContents: { id: 1, send: vi.fn(), isDestroyed: () => false },
    isDestroyed: () => false
}
const trustedEvent = { sender: mainWindow.webContents }

let workspaceRoot = ''
let logDir = ''
let backupDir = ''

beforeEach(async () => {
    vi.clearAllMocks()
    registers.calls.length = 0
    appState._resetForTesting()
    resetTrustedSenderRegistry()
    setTrustedMainWindow(mainWindow as never)
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-maintipc-ws-'))
    logDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-maintipc-log-'))
    backupDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-maintipc-backup-'))
})

afterEach(async () => {
    appState._resetForTesting()
    resetTrustedSenderRegistry()
    await fs.rm(workspaceRoot, { recursive: true, force: true })
    await fs.rm(logDir, { recursive: true, force: true })
    await fs.rm(backupDir, { recursive: true, force: true })
})

/** 固定时间源 */
function fixedNow(): Date {
    return new Date(2026, 10, 29, 12, 0, 0, 123)
}

/** 业务入口依赖（固定日志/快照目录与时间源） */
function deps(): {
    rootPath: string
    logDir: string
    backupDir: string
    now: () => Date
} {
    return { rootPath: workspaceRoot, logDir, backupDir, now: fixedNow }
}

/** 写工作区文件（自动建父目录） */
async function writeWorkspaceFile(relativePath: string, content = 'x'): Promise<string> {
    const filePath = path.join(workspaceRoot, ...relativePath.split('/'))
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.writeFile(filePath, content, 'utf8')
    return filePath
}

/** 取注册的 handler（注册形状断言失败时直接报错，避免空断言） */
function registeredListener(channel: string): (...args: unknown[]) => unknown {
    const call = registers.calls.find((item) => item.channel === channel)
    expect(call, `应注册 ${channel} handle`).toBeDefined()
    return call!.listener
}

describe('registerLlmWikiMaintenanceIpc：注册形状', () => {
    it('缺省 componentId 时注册 5 个 invoke 通道', () => {
        registerLlmWikiMaintenanceIpc()
        expect(registers.calls.map((item) => item.channel)).toEqual([
            IPC.LLM_WIKI.FIX_LINKS,
            IPC.LLM_WIKI.SCAN_ORPHANS,
            IPC.LLM_WIKI.CLEAN_ORPHANS,
            IPC.LLM_WIKI.RAW_LIST,
            IPC.LLM_WIKI.MANAGE_RAW
        ])
        for (const call of registers.calls) {
            expect(call.id).toBe('global-llm-wiki-maintenance-ipc')
        }
        expect(LLM_WIKI_MAINTENANCE_IPC_COMPONENT_ID).toBe('global-llm-wiki-maintenance-ipc')
    })

    it('显式传入 componentId 时透传（registry 编排口径）', () => {
        registerLlmWikiMaintenanceIpc('global-test-maintenance')
        expect(registers.calls[0]!.id).toBe('global-test-maintenance')
    })
})

describe('业务入口：无工作区 / 非法载荷', () => {
    it('未打开工作区：5 个入口均返回结构化失败（不抛异常）', async () => {
        appState.rootPath = ''
        const fix = await llmWikiFixLinks({ mode: 'preview' }, { logDir, backupDir })
        expect(fix.ok).toBe(false)
        expect(fix.mode).toBe('preview')

        const scan = await llmWikiScanOrphans({ logDir })
        expect(scan.ok).toBe(false)

        const clean = await llmWikiCleanOrphans({ mode: 'archive' }, { logDir })
        expect(clean.ok).toBe(false)

        const list = await llmWikiRawList({ logDir })
        expect(list.ok).toBe(false)

        const manage = await llmWikiManageRaw({ mode: 'delete', path: 'raw/a.md' }, { logDir })
        expect(manage.ok).toBe(false)
    })

    it('断链非法载荷 → mode=null 结构化失败；未登记 mode 分派正确', async () => {
        const invalid = await llmWikiFixLinks('bad', deps())
        expect(invalid.ok).toBe(false)
        expect(invalid.mode).toBeNull()
        expect(invalid.items).toEqual([])

        await writeWorkspaceFile('raw/notes/moved.md')
        await writeWorkspaceFile('wiki/guide/page.md', '[x](../notes/moved.md)\n')
        const preview = await llmWikiFixLinks({ mode: 'preview' }, deps())
        expect(preview.ok).toBe(true)
        expect(preview.mode).toBe('preview')
        expect(preview.total).toBe(1)

        const applied = await llmWikiFixLinks({ mode: 'apply' }, deps())
        expect(applied.ok).toBe(true)
        expect(applied.mode).toBe('apply')
        expect(applied.files[0]).toMatchObject({ ok: true, replaced: 1 })

        const rolledBack = await llmWikiFixLinks({ mode: 'rollback' }, deps())
        expect(rolledBack.ok).toBe(true)
        expect(rolledBack.mode).toBe('rollback')
        expect(rolledBack.restored).toBe(1)
    })

    it('孤儿：scan / clean / rollback 分派正确', async () => {
        await writeWorkspaceFile('wiki/gone.md', '---\nsource: raw/gone.md\n---\n')
        const scan = await llmWikiScanOrphans(deps())
        expect(scan.ok).toBe(true)
        expect(scan.total).toBe(1)

        const archived = await llmWikiCleanOrphans({ mode: 'archive' }, deps())
        expect(archived.ok).toBe(true)
        expect(archived.mode).toBe('archive')
        expect(archived.moved).toBe(1)

        const rolledBack = await llmWikiCleanOrphans({ mode: 'rollback' }, deps())
        expect(rolledBack.ok).toBe(true)
        expect(rolledBack.mode).toBe('rollback')
        expect(rolledBack.restored).toBe(1)

        const invalid = await llmWikiCleanOrphans('bad', deps())
        expect(invalid.ok).toBe(false)
        expect(invalid.mode).toBeNull()
    })

    it('raw：list / rename / rollback 分派正确', async () => {
        await writeWorkspaceFile('raw/a.md', 'a')
        const list = await llmWikiRawList(deps())
        expect(list.ok).toBe(true)
        expect(list.files.map((file) => file.path)).toEqual(['raw/a.md'])

        const renamed = await llmWikiManageRaw(
            { mode: 'rename', path: 'raw/a.md', newName: 'b.md' },
            deps()
        )
        expect(renamed.ok).toBe(true)
        expect(renamed.path).toBe('raw/b.md')

        const rolledBack = await llmWikiManageRaw({ mode: 'rollback' }, deps())
        expect(rolledBack.ok).toBe(true)
        expect(rolledBack.restoredPath).toBe('raw/a.md')

        const invalid = await llmWikiManageRaw('bad', deps())
        expect(invalid.ok).toBe(false)
        expect(invalid.mode).toBeNull()
    })
})

describe('handler：sender 校验', () => {
    it('受信主窗口调用只读通道成功；不受信发送方返回统一拒绝对象', async () => {
        await writeWorkspaceFile('raw/a.md', 'a')
        appState.rootPath = workspaceRoot
        registerLlmWikiMaintenanceIpc()

        const trustedResult = (await registeredListener(IPC.LLM_WIKI.RAW_LIST)(trustedEvent)) as {
            ok: boolean
            files: unknown[]
        }
        expect(trustedResult.ok).toBe(true)
        expect(trustedResult.files).toHaveLength(1)

        const untrusted = await registeredListener(IPC.LLM_WIKI.RAW_LIST)({
            sender: { id: 999 }
        })
        expect(isUntrustedSenderResult(untrusted)).toBe(true)
    })

    it('受信主窗口调用断链/孤儿通道：handler 透传 payload 并返回结构化结果', async () => {
        await writeWorkspaceFile('raw/notes/moved.md')
        await writeWorkspaceFile('wiki/guide/page.md', '[x](../notes/moved.md)\n')
        await writeWorkspaceFile('wiki/gone.md', '---\nsource: raw/gone.md\n---\n')
        appState.rootPath = workspaceRoot
        registerLlmWikiMaintenanceIpc()

        const fixPreview = (await registeredListener(IPC.LLM_WIKI.FIX_LINKS)(trustedEvent, {
            mode: 'preview'
        })) as { ok: boolean; total: number; mode: string }
        expect(fixPreview).toMatchObject({ ok: true, mode: 'preview', total: 1 })

        const fixInvalid = (await registeredListener(IPC.LLM_WIKI.FIX_LINKS)(
            trustedEvent,
            'bad'
        )) as { ok: boolean; mode: null }
        expect(fixInvalid).toMatchObject({ ok: false, mode: null })

        const scan = (await registeredListener(IPC.LLM_WIKI.SCAN_ORPHANS)(trustedEvent)) as {
            ok: boolean
            total: number
        }
        expect(scan).toMatchObject({ ok: true, total: 1 })

        const clean = (await registeredListener(IPC.LLM_WIKI.CLEAN_ORPHANS)(trustedEvent, {
            mode: 'archive'
        })) as { ok: boolean; moved: number }
        expect(clean).toMatchObject({ ok: true, moved: 1 })
    })

    it('不受信发送方调用写通道：拒绝且不落盘', async () => {
        await writeWorkspaceFile('raw/a.md', 'a')
        appState.rootPath = workspaceRoot
        registerLlmWikiMaintenanceIpc()

        const untrusted = await registeredListener(IPC.LLM_WIKI.MANAGE_RAW)(
            { sender: { id: 999 } },
            { mode: 'delete', path: 'raw/a.md' }
        )
        expect(isUntrustedSenderResult(untrusted)).toBe(true)
        await expect(fs.stat(path.join(workspaceRoot, 'raw', 'a.md'))).resolves.toBeTruthy()
    })

    it('受信主窗口调用写通道：payload 透传并按 mode 执行', async () => {
        await writeWorkspaceFile('raw/a.md', 'a')
        appState.rootPath = workspaceRoot
        registerLlmWikiMaintenanceIpc()

        const result = (await registeredListener(IPC.LLM_WIKI.MANAGE_RAW)(trustedEvent, {
            mode: 'rename',
            path: 'raw/a.md',
            newName: 'b.md'
        })) as { ok: boolean; path: string }
        expect(result.ok).toBe(true)
        expect(result.path).toBe('raw/b.md')
    })
})

/**
 * 1.5.8 Wave 4b：LLM Wiki 维护动作（渲染层 IPC 适配）单测
 * （`src/renderer/src/common/llm-wiki-maintenance-actions.ts`）
 *
 * 覆盖：
 * 1. 主进程返回值运行时归一化（非法项丢弃、字段类型兜底、ipcUnavailable 兜底）；
 * 2. 5 个通道调用：通道名/载荷正确、结果归一化、invoke 异常/缺失时的结构化失败；
 * 3. 断链/孤儿/raw 各动作的模式分派（preview/apply/rollback、archive/delete、rename 等）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/common/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import { IPC } from '../../../../src/shared/ipc-channels'
import { t } from '../../../../src/renderer/src/common/i18n'
import {
    applyLlmWikiBrokenLinks,
    cleanLlmWikiOrphanPages,
    listLlmWikiRawFiles,
    manageLlmWikiRawFile,
    normalizeLlmWikiBrokenLink,
    normalizeLlmWikiCleanOrphansResult,
    normalizeLlmWikiFixLinksFileResult,
    normalizeLlmWikiFixLinksResult,
    normalizeLlmWikiManageRawResult,
    normalizeLlmWikiOrphanFileResult,
    normalizeLlmWikiOrphanPage,
    normalizeLlmWikiRawFile,
    normalizeLlmWikiRawListResult,
    normalizeLlmWikiScanOrphansResult,
    previewLlmWikiBrokenLinks,
    rollbackLlmWikiBrokenLinks,
    rollbackLlmWikiOrphanPages,
    scanLlmWikiOrphanPages,
    type LlmWikiMaintenanceActionDeps
} from '../../../../src/renderer/src/common/llm-wiki-maintenance-actions'

afterEach(() => {
    vi.restoreAllMocks()
})

/** 构造记录型 invoke 替身 */
function createInvoke(responses: Record<string, unknown>): {
    invoke: NonNullable<LlmWikiMaintenanceActionDeps['invoke']>
    calls: unknown[][]
} {
    const calls: unknown[][] = []
    const invoke = async (channel: string, ...args: unknown[]): Promise<unknown> => {
        calls.push([channel, ...args])
        if (!(channel in responses)) {
            throw new Error(`unexpected channel: ${channel}`)
        }
        return responses[channel]
    }
    return { invoke, calls }
}

describe('结果归一化', () => {
    it('断链条目：非法项丢弃；kind/targetZone 兜底；line 非数字回落 0', () => {
        expect(normalizeLlmWikiBrokenLink(null)).toBeNull()
        expect(normalizeLlmWikiBrokenLink({ file: '', oldTarget: 'a', newTarget: 'b' })).toBeNull()
        expect(normalizeLlmWikiBrokenLink({ file: 'wiki/a.md', oldTarget: 'a' })).toBeNull()
        expect(
            normalizeLlmWikiBrokenLink({
                file: 'wiki/a.md',
                line: 'x',
                oldTarget: 'old',
                newTarget: 'new',
                kind: 'other',
                targetZone: 'other'
            })
        ).toEqual({
            file: 'wiki/a.md',
            line: 0,
            oldTarget: 'old',
            newTarget: 'new',
            kind: 'markdown',
            targetFile: '',
            targetZone: 'raw'
        })
        expect(
            normalizeLlmWikiBrokenLink({
                file: 'wiki/a.md',
                line: 3,
                oldTarget: 'old',
                newTarget: 'new',
                kind: 'wiki',
                targetZone: 'wiki',
                targetFile: 'wiki/b.md'
            })
        ).toMatchObject({ line: 3, kind: 'wiki', targetZone: 'wiki' })
    })

    it('断链修复结果：非对象 → ipcUnavailable；非法 mode/项过滤；files 归一化', () => {
        expect(normalizeLlmWikiFixLinksResult(undefined)).toMatchObject({
            ok: false,
            mode: null,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        })
        const normalized = normalizeLlmWikiFixLinksResult({
            ok: true,
            mode: 'apply',
            items: [null, { file: 'wiki/a.md', oldTarget: 'o', newTarget: 'n' }],
            total: 2,
            files: [
                {},
                { file: 'wiki/a.md', replaced: 2, ok: true },
                { file: 'wiki/b.md', replaced: 0, ok: false, error: 'boom' }
            ],
            logId: 'log-1',
            restored: 1
        })
        expect(normalized).toMatchObject({
            ok: true,
            mode: 'apply',
            total: 2,
            logId: 'log-1',
            restored: 1
        })
        expect(normalized.items).toHaveLength(1)
        expect(normalized.files).toEqual([
            { file: 'wiki/a.md', replaced: 2, ok: true },
            { file: 'wiki/b.md', replaced: 0, ok: false, error: 'boom' }
        ])
        expect(normalizeLlmWikiFixLinksResult({ mode: 'unknown' })).toMatchObject({ mode: null })
        expect(normalizeLlmWikiFixLinksFileResult(null)).toBeNull()
    })

    it('孤儿页面/扫描结果归一化', () => {
        expect(normalizeLlmWikiOrphanPage(null)).toBeNull()
        expect(normalizeLlmWikiOrphanPage({ page: '', source: 'raw/a' })).toBeNull()
        expect(normalizeLlmWikiOrphanPage({ page: 'wiki/a.md', source: 'raw/a.md' })).toEqual({
            page: 'wiki/a.md',
            source: 'raw/a.md',
            bytes: 0
        })
        expect(normalizeLlmWikiScanOrphansResult(undefined)).toMatchObject({
            ok: false,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        })
        const scan = normalizeLlmWikiScanOrphansResult({
            ok: true,
            total: 3,
            items: [{ page: 'wiki/a.md', source: 'raw/a.md', bytes: 5 }, null]
        })
        expect(scan).toMatchObject({ ok: true, total: 3 })
        expect(scan.items).toHaveLength(1)
    })

    it('孤儿清理结果归一化：mode 兜底、destination/error 透传', () => {
        expect(normalizeLlmWikiOrphanFileResult(null)).toBeNull()
        expect(normalizeLlmWikiOrphanFileResult({ page: 'wiki/a.md' })).toEqual({
            page: 'wiki/a.md',
            ok: false
        })
        expect(normalizeLlmWikiCleanOrphansResult(undefined)).toMatchObject({
            ok: false,
            mode: null,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        })
        const normalized = normalizeLlmWikiCleanOrphansResult({
            ok: true,
            mode: 'archive',
            files: [{ page: 'wiki/a.md', ok: true }, null],
            moved: 1,
            restored: 0,
            logId: 'log-1',
            destination: 'wiki/.archive/x/'
        })
        expect(normalized).toMatchObject({
            ok: true,
            mode: 'archive',
            moved: 1,
            logId: 'log-1',
            destination: 'wiki/.archive/x/'
        })
        expect(normalized.files).toHaveLength(1)
        expect(normalizeLlmWikiCleanOrphansResult({ mode: 'bad' })).toMatchObject({ mode: null })
    })

    it('raw 列表/管理结果归一化', () => {
        expect(normalizeLlmWikiRawFile(null)).toBeNull()
        expect(normalizeLlmWikiRawFile({ name: 'a.md' })).toBeNull()
        expect(normalizeLlmWikiRawFile({ path: 'raw/a.md', size: 3, mtimeMs: 9 })).toEqual({
            path: 'raw/a.md',
            name: 'a.md',
            size: 3,
            mtimeMs: 9
        })
        expect(normalizeLlmWikiRawListResult(undefined)).toMatchObject({
            ok: false,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        })
        const list = normalizeLlmWikiRawListResult({
            ok: true,
            truncated: true,
            files: [{ path: 'raw/a.md' }, null]
        })
        expect(list).toMatchObject({ ok: true, truncated: true })
        expect(list.files).toHaveLength(1)

        expect(normalizeLlmWikiManageRawResult(undefined)).toMatchObject({
            ok: false,
            mode: null,
            error: t('editorUi.llmWikiMaintenance.ipcUnavailable')
        })
        expect(
            normalizeLlmWikiManageRawResult({
                ok: true,
                mode: 'rename',
                path: 'raw/b.md',
                logId: 'log-1'
            })
        ).toEqual({ ok: true, mode: 'rename', path: 'raw/b.md', logId: 'log-1' })
        expect(
            normalizeLlmWikiManageRawResult({
                ok: true,
                mode: 'rollback',
                restoredPath: 'raw/a.md'
            })
        ).toMatchObject({ mode: 'rollback', restoredPath: 'raw/a.md', logId: null })
        expect(normalizeLlmWikiManageRawResult({ mode: 'bad' })).toMatchObject({ mode: null })
    })
})

describe('通道调用', () => {
    it('断链 preview/apply/rollback：通道名与载荷正确，结果归一化', async () => {
        const { invoke, calls } = createInvoke({
            [IPC.LLM_WIKI.FIX_LINKS]: {
                ok: true,
                mode: 'preview',
                items: [{ file: 'wiki/a.md', oldTarget: 'o', newTarget: 'n' }],
                total: 1,
                files: [],
                logId: null,
                restored: 0
            }
        })
        const result = await previewLlmWikiBrokenLinks({ invoke })
        expect(result.ok).toBe(true)
        expect(result.items).toHaveLength(1)
        expect(calls[0]).toEqual([IPC.LLM_WIKI.FIX_LINKS, { mode: 'preview' }])

        await applyLlmWikiBrokenLinks({ invoke })
        expect(calls[1]).toEqual([IPC.LLM_WIKI.FIX_LINKS, { mode: 'apply' }])
        await rollbackLlmWikiBrokenLinks({ invoke })
        expect(calls[2]).toEqual([IPC.LLM_WIKI.FIX_LINKS, { mode: 'rollback' }])
    })

    it('孤儿 scan/clean/rollback 与 raw list/manage：通道名与请求透传', async () => {
        const { invoke, calls } = createInvoke({
            [IPC.LLM_WIKI.SCAN_ORPHANS]: { ok: true, items: [], total: 0 },
            [IPC.LLM_WIKI.CLEAN_ORPHANS]: { ok: true, mode: 'archive', moved: 1, restored: 0 },
            [IPC.LLM_WIKI.RAW_LIST]: { ok: true, files: [] },
            [IPC.LLM_WIKI.MANAGE_RAW]: { ok: true, mode: 'rename', path: 'raw/b.md', logId: null }
        })
        await scanLlmWikiOrphanPages({ invoke })
        expect(calls[0]).toEqual([IPC.LLM_WIKI.SCAN_ORPHANS])
        await cleanLlmWikiOrphanPages({ mode: 'archive', pages: ['wiki/a.md'] }, { invoke })
        expect(calls[1]).toEqual([
            IPC.LLM_WIKI.CLEAN_ORPHANS,
            { mode: 'archive', pages: ['wiki/a.md'] }
        ])
        await rollbackLlmWikiOrphanPages({ invoke })
        expect(calls[2]).toEqual([IPC.LLM_WIKI.CLEAN_ORPHANS, { mode: 'rollback' }])
        await listLlmWikiRawFiles({ invoke })
        expect(calls[3]).toEqual([IPC.LLM_WIKI.RAW_LIST])
        await manageLlmWikiRawFile(
            { mode: 'rename', path: 'raw/a.md', newName: 'b.md' },
            { invoke }
        )
        expect(calls[4]).toEqual([
            IPC.LLM_WIKI.MANAGE_RAW,
            { mode: 'rename', path: 'raw/a.md', newName: 'b.md' }
        ])
    })

    it('invoke 抛异常 → 结构化失败（保留可读原因）；未注入 invoke 且无 preload → ipcUnavailable', async () => {
        const result = await previewLlmWikiBrokenLinks({
            invoke: async () => {
                throw new Error('IPC 已断开')
            }
        })
        expect(result.ok).toBe(false)
        expect(result.error).toBe('IPC 已断开')

        // 默认取 window.electron.ipcRenderer（node 测试环境无 window → 走 ipcUnavailable）
        const fallback = await listLlmWikiRawFiles()
        expect(fallback.ok).toBe(false)
        expect(fallback.error).toBe(t('editorUi.llmWikiMaintenance.ipcUnavailable'))
    })
})

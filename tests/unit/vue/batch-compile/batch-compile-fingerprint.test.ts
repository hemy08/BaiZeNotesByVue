/**
 * 1.5.8 Wave 4b：增量编译源指纹单测（REQ-WIKI-02）
 *
 * 覆盖：
 * 1. 纯函数：指纹归一化 / 一致性比较 / 增量判定（源未变 / 源已变 / 旧记录缺指纹 / 页面未校验）；
 * 2. 编译记录兼容：旧记录（无指纹）归一化后 sourceFingerprint 为 null；新记录可落盘/读取；
 * 3. 队列：prepare 预检跳过数/源变化数/缺指纹数；incremental 只编译源变化与缺指纹目标，
 *    apply 后记录写入源指纹；all 模式忽略跳过；
 * 4. 运行时：LLM_WIKI.RAW_LIST → 指纹表（非法项/通道失败安全降级）。
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/common/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import { IPC } from '../../../../src/shared/ipc-channels'
import type { AiIngestSuccess } from '../../../../src/shared/types/ai'
import {
    BATCH_COMPILE_RECORD_STORAGE_KEY,
    classifyBatchCompileIncrementalSkip,
    createBatchCompileRecordStore,
    hashBatchCompileContent,
    matchesBatchCompileSourceFingerprint,
    normalizeBatchCompileRecordSnapshot,
    normalizeBatchCompileSourceFingerprint,
    type BatchCompileCompileRecord,
    type BatchCompileRecordStorage,
    type BatchCompileSourceFingerprint,
    type BatchCompileWorkspaceTree
} from '../../../../src/renderer/src/common/batch-compile'
import {
    createBatchCompileQueue,
    type BatchCompileAiConfig,
    type BatchCompileDeps,
    type BatchCompileQueueSnapshot
} from '../../../../src/renderer/src/components/llm-wiki/batch/batch-compile-queue'
import { readBatchCompileRawFingerprints } from '../../../../src/renderer/src/components/llm-wiki/batch/batch-compile-runtime'

const ROOT = 'C:/workspace'

/** 配置好的 AI 摘要 */
function configuredAi(): BatchCompileAiConfig {
    return {
        configured: true,
        readFailed: false,
        defaultModelId: 'model-1',
        defaultModelName: '本地模型',
        defaultModelRemote: false,
        hasLocalModel: true
    }
}

/** 页面内容（front matter source 与 body 稳定） */
function pageContent(page: string, source: string): string {
    return `---\nsource: ${source}\ntitle: ${page}\n---\n\n# ${page}\n`
}

/** 审批并应用当前批次全部草案 */
async function approveCurrentBatch(
    queue: ReturnType<typeof createBatchCompileQueue>
): Promise<BatchCompileQueueSnapshot> {
    await vi.waitFor(() => {
        expect(queue.getState().phase, '等待审批阶段').toBe('approving')
    })
    const snapshot = queue.getState()
    for (const entry of snapshot.drafts) {
        const item = snapshot.items.find((candidate) => candidate.id === entry.itemId)
        if (item !== undefined && item.status === 'waiting') {
            await queue.approveDraft(entry.itemId)
        }
    }
    return queue.getState()
}

/** 构造队列依赖（两份 raw + 两份 wiki 页面；记录来自 records） */
function createFixture(options: {
    records?: BatchCompileCompileRecord[]
    fingerprints?: ReadonlyMap<string, BatchCompileSourceFingerprint> | null
}): {
    deps: BatchCompileDeps
    store: ReturnType<typeof createBatchCompileRecordStore>
    ingestCalls: string[]
    applyCalls: Array<{ draftPath: string; content: string }>
} {
    const contentA = pageContent('A', 'raw/a.md')
    const contentB = pageContent('B', 'raw/b.md')
    const pageContents: Record<string, string> = {
        [`${ROOT}/wiki/a.md`]: contentA,
        [`${ROOT}/wiki/b.md`]: contentB
    }
    const tree: BatchCompileWorkspaceTree = {
        rootPath: ROOT,
        rawRootPath: `${ROOT}/raw`,
        wikiRootPath: `${ROOT}/wiki`,
        rawFiles: [
            { relativePath: 'raw/a.md', absolutePath: `${ROOT}/raw/a.md`, name: 'a.md' },
            { relativePath: 'raw/b.md', absolutePath: `${ROOT}/raw/b.md`, name: 'b.md' }
        ],
        wikiPages: [
            { relativePath: 'wiki/a.md', absolutePath: `${ROOT}/wiki/a.md`, name: 'a.md' },
            { relativePath: 'wiki/b.md', absolutePath: `${ROOT}/wiki/b.md`, name: 'b.md' }
        ]
    }
    const storage: BatchCompileRecordStorage = (() => {
        let value: string | null = null
        return {
            getItem: () => value,
            setItem: (_key: string, next: string) => {
                value = next
            },
            removeItem: () => {
                value = null
            }
        }
    })()
    const store = createBatchCompileRecordStore(storage)
    for (const record of options.records ?? []) {
        store.set(ROOT, record)
    }
    const ingestCalls: string[] = []
    const applyCalls: Array<{ draftPath: string; content: string }> = []
    const deps: BatchCompileDeps = {
        now: () => 1_000,
        loadWorkspaceTree: async () => ({ ok: true, tree }),
        readText: async (absolutePath) => pageContents[absolutePath] ?? null,
        readAiConfig: async () => configuredAi(),
        ingest: async (rawPath): Promise<{ ok: true; draft: AiIngestSuccess }> => {
            ingestCalls.push(rawPath)
            const page = rawPath === 'raw/a.md' ? 'a' : 'b'
            return {
                ok: true,
                draft: {
                    ok: true,
                    draftPath: `wiki/${page}.md`,
                    content: pageContent(`${page.toUpperCase()} 更新`, rawPath),
                    diff: [],
                    sourcePath: rawPath,
                    isUpdate: true,
                    diffTruncated: false,
                    model: 'model-1'
                }
            }
        },
        apply: async (request) => {
            applyCalls.push(request)
            return { ok: true, path: request.draftPath }
        },
        records: store,
        ...(options.fingerprints !== undefined
            ? { readRawFingerprints: async () => options.fingerprints ?? null }
            : {})
    }
    return { deps, store, ingestCalls, applyCalls }
}

describe('源指纹纯函数', () => {
    it('归一化：合法/非法', () => {
        expect(normalizeBatchCompileSourceFingerprint({ size: 10, mtimeMs: 20 })).toEqual({
            size: 10,
            mtimeMs: 20
        })
        expect(
            normalizeBatchCompileSourceFingerprint({ size: 10, mtimeMs: 20, contentHash: 'h' })
        ).toEqual({ size: 10, mtimeMs: 20, contentHash: 'h' })
        expect(normalizeBatchCompileSourceFingerprint(null)).toBeNull()
        expect(normalizeBatchCompileSourceFingerprint({ size: -1, mtimeMs: 20 })).toBeNull()
        expect(normalizeBatchCompileSourceFingerprint({ size: 1, mtimeMs: 'x' })).toBeNull()
        expect(normalizeBatchCompileSourceFingerprint({ size: Number.NaN, mtimeMs: 1 })).toBeNull()
    })

    it('一致性比较：size/mtime 精确一致 + 双方 contentHash 都存在时也需一致', () => {
        const base: BatchCompileSourceFingerprint = { size: 10, mtimeMs: 20 }
        expect(matchesBatchCompileSourceFingerprint(base, { size: 10, mtimeMs: 20 })).toBe(true)
        expect(matchesBatchCompileSourceFingerprint(base, { size: 11, mtimeMs: 20 })).toBe(false)
        expect(matchesBatchCompileSourceFingerprint(base, { size: 10, mtimeMs: 21 })).toBe(false)
        expect(matchesBatchCompileSourceFingerprint(null, base)).toBe(false)
        expect(matchesBatchCompileSourceFingerprint(base, null)).toBe(false)
        expect(
            matchesBatchCompileSourceFingerprint(
                { ...base, contentHash: 'h1' },
                { ...base, contentHash: 'h2' }
            )
        ).toBe(false)
        expect(
            matchesBatchCompileSourceFingerprint(
                { ...base, contentHash: 'h1' },
                { ...base, contentHash: 'h1' }
            )
        ).toBe(true)
        // 只有一侧有 contentHash：size/mtime 一致即可（当前 RAW_LIST 不提供内容哈希）
        expect(matchesBatchCompileSourceFingerprint(base, { ...base, contentHash: 'h' })).toBe(true)
    })

    it('增量判定：页面未校验 / 缺记录 / 缺指纹 / 源未知 / 源变化 / 跳过', () => {
        const record: BatchCompileCompileRecord = {
            targetPath: 'wiki/a.md',
            sourcePath: 'raw/a.md',
            contentHash: 'h',
            updatedAt: 1,
            sourceFingerprint: { size: 10, mtimeMs: 20 }
        }
        expect(
            classifyBatchCompileIncrementalSkip({
                pageState: 'missing',
                record,
                currentFingerprint: { size: 10, mtimeMs: 20 }
            })
        ).toBe('page-not-verified')
        expect(
            classifyBatchCompileIncrementalSkip({
                pageState: 'verified',
                record: null,
                currentFingerprint: { size: 10, mtimeMs: 20 }
            })
        ).toBe('fingerprint-missing')
        expect(
            classifyBatchCompileIncrementalSkip({
                pageState: 'verified',
                record: { ...record, sourceFingerprint: null },
                currentFingerprint: { size: 10, mtimeMs: 20 }
            })
        ).toBe('fingerprint-missing')
        expect(
            classifyBatchCompileIncrementalSkip({
                pageState: 'verified',
                record,
                currentFingerprint: null
            })
        ).toBe('source-unknown')
        expect(
            classifyBatchCompileIncrementalSkip({
                pageState: 'verified',
                record,
                currentFingerprint: { size: 11, mtimeMs: 20 }
            })
        ).toBe('source-changed')
        expect(
            classifyBatchCompileIncrementalSkip({
                pageState: 'verified',
                record,
                currentFingerprint: { size: 10, mtimeMs: 20 }
            })
        ).toBe('incremental-skip')
    })
})

describe('编译记录兼容（旧记录无指纹）', () => {
    it('旧快照记录归一化后 sourceFingerprint 为 null；新记录可落盘并读回', () => {
        const legacy = {
            version: 1,
            workspaces: {
                ws: {
                    rootPath: ROOT,
                    pages: {
                        'wiki/a.md': {
                            targetPath: 'wiki/a.md',
                            sourcePath: 'raw/a.md',
                            contentHash: 'h',
                            updatedAt: 1
                        }
                    }
                }
            }
        }
        expect(
            normalizeBatchCompileRecordSnapshot(legacy).workspaces.ws!.pages['wiki/a.md']
        ).toMatchObject({ targetPath: 'wiki/a.md', sourceFingerprint: null })

        const storage: BatchCompileRecordStorage = (() => {
            let value: string | null = null
            return {
                getItem: () => value,
                setItem: (_key: string, next: string) => {
                    value = next
                },
                removeItem: () => {
                    value = null
                }
            }
        })()
        const store = createBatchCompileRecordStore(storage)
        store.set(ROOT, {
            targetPath: 'wiki/a.md',
            sourcePath: 'raw/a.md',
            contentHash: 'h',
            updatedAt: 1,
            sourceFingerprint: { size: 10, mtimeMs: 20 }
        })
        expect(store.get(ROOT, 'wiki/a.md')?.sourceFingerprint).toEqual({
            size: 10,
            mtimeMs: 20
        })
        // 非法指纹在写入时被归一化为 null
        store.set(ROOT, {
            targetPath: 'wiki/b.md',
            sourcePath: 'raw/b.md',
            contentHash: 'h',
            updatedAt: 1,
            sourceFingerprint: { size: -1, mtimeMs: 0 }
        })
        expect(store.get(ROOT, 'wiki/b.md')?.sourceFingerprint).toBeNull()
        expect(storage.getItem(BATCH_COMPILE_RECORD_STORAGE_KEY)).toBeTruthy()
    })
})

describe('批量编译队列：源指纹增量', () => {
    /** 构造两份已编译记录：a 有指纹且未变化；b 无指纹（旧记录） */
    function verifiedRecords(): {
        records: BatchCompileCompileRecord[]
        fingerprints: Map<string, BatchCompileSourceFingerprint>
    } {
        const contentA = pageContent('A', 'raw/a.md')
        const contentB = pageContent('B', 'raw/b.md')
        const records: BatchCompileCompileRecord[] = [
            {
                targetPath: 'wiki/a.md',
                sourcePath: 'raw/a.md',
                contentHash: hashBatchCompileContent(contentA),
                updatedAt: 1,
                sourceFingerprint: { size: 10, mtimeMs: 1_000 }
            },
            {
                targetPath: 'wiki/b.md',
                sourcePath: 'raw/b.md',
                contentHash: hashBatchCompileContent(contentB),
                updatedAt: 1
            }
        ]
        const fingerprints = new Map<string, BatchCompileSourceFingerprint>([
            ['raw/a.md', { size: 10, mtimeMs: 1_000 }],
            ['raw/b.md', { size: 20, mtimeMs: 2_000 }]
        ])
        return { records, fingerprints }
    }

    it('prepare：跳过 1（源未变）/ 缺指纹 1（旧记录需编译一次）；incremental 只编译缺指纹项并写入指纹', async () => {
        const { records, fingerprints } = verifiedRecords()
        const { deps, store, ingestCalls } = createFixture({ records, fingerprints })
        const queue = createBatchCompileQueue(deps)
        await queue.prepare()

        const ready = queue.getState()
        expect(ready.phase).toBe('ready')
        expect(ready.previewSkipCount).toBe(1)
        expect(ready.previewFingerprintMissingCount).toBe(1)
        expect(ready.previewSourceChangedCount).toBe(0)
        const itemA = ready.items.find((item) => item.id === 'raw/a.md')!
        const itemB = ready.items.find((item) => item.id === 'raw/b.md')!
        expect(itemA.incrementalDecision).toBe('incremental-skip')
        expect(itemA.incrementalSkip).toBe(true)
        expect(itemB.incrementalDecision).toBe('fingerprint-missing')
        expect(itemB.incrementalSkip).toBe(false)

        const startPromise = queue.start({ mode: 'incremental' })
        const approving = await approveCurrentBatch(queue)
        expect(approving).toBeTruthy()
        await startPromise

        expect(ingestCalls).toEqual(['raw/b.md'])
        const finished = queue.getState()
        expect(finished.phase).toBe('finished')
        expect(finished.counts.skipped).toBe(1)
        expect(finished.counts.applied).toBe(1)
        expect(store.get(ROOT, 'wiki/b.md')?.sourceFingerprint).toEqual({
            size: 20,
            mtimeMs: 2_000
        })
        queue.dispose()
    })

    it('源已变化 → 不跳过（source-changed 计数）并重新编译', async () => {
        const { records, fingerprints } = verifiedRecords()
        fingerprints.set('raw/a.md', { size: 11, mtimeMs: 1_000 })
        const { deps, ingestCalls } = createFixture({ records, fingerprints })
        const queue = createBatchCompileQueue(deps)
        await queue.prepare()
        const ready = queue.getState()
        expect(ready.previewSourceChangedCount).toBe(1)
        expect(ready.previewFingerprintMissingCount).toBe(1)
        expect(ready.previewSkipCount).toBe(0)

        const startPromise = queue.start({ mode: 'incremental' })
        await approveCurrentBatch(queue)
        await approveCurrentBatch(queue)
        await startPromise
        expect(ingestCalls).toEqual(['raw/a.md', 'raw/b.md'])
        queue.dispose()
    })

    it('all 模式（强制全量重编译）忽略增量跳过：两份都重新编译', async () => {
        const { records, fingerprints } = verifiedRecords()
        const { deps, ingestCalls } = createFixture({ records, fingerprints })
        const queue = createBatchCompileQueue(deps)
        await queue.prepare()
        expect(queue.getState().previewSkipCount).toBe(1)

        const startPromise = queue.start({ mode: 'all' })
        const approving = await approveCurrentBatch(queue)
        expect(approving).toBeTruthy()
        await approveCurrentBatch(queue)
        await startPromise
        expect(ingestCalls).toEqual(['raw/a.md', 'raw/b.md'])
        expect(queue.getState().counts.skipped).toBe(0)
        queue.dispose()
    })

    it('指纹读取失败（依赖返回 null）→ 不跳过任何已校验目标（安全回退全量）', async () => {
        const { records } = verifiedRecords()
        const { deps } = createFixture({ records, fingerprints: null })
        const queue = createBatchCompileQueue(deps)
        await queue.prepare()
        const ready = queue.getState()
        expect(ready.previewSkipCount).toBe(0)
        expect(ready.items.find((item) => item.id === 'raw/a.md')!.incrementalDecision).toBe(
            'source-unknown'
        )
        expect(ready.items.find((item) => item.id === 'raw/b.md')!.incrementalDecision).toBe(
            'fingerprint-missing'
        )
        queue.dispose()
    })

    it('依赖未提供 readRawFingerprints（1.5.7 兼容）→ 仅按页面状态跳过，记录不写指纹', async () => {
        const contentA = pageContent('A', 'raw/a.md')
        const { deps, store, ingestCalls } = createFixture({
            records: [
                {
                    targetPath: 'wiki/a.md',
                    sourcePath: 'raw/a.md',
                    contentHash: hashBatchCompileContent(contentA),
                    updatedAt: 1
                }
            ]
        })
        const queue = createBatchCompileQueue(deps)
        await queue.prepare()
        // 无指纹能力：回退 1.5.7 页面状态判定（verified → 跳过），旧记录不因缺指纹而全量重编
        expect(queue.getState().previewSkipCount).toBe(1)
        const itemA = queue.getState().items.find((item) => item.id === 'raw/a.md')!
        expect(itemA.incrementalDecision).toBe('incremental-skip')

        const startPromise = queue.start({ mode: 'incremental' })
        await approveCurrentBatch(queue)
        await startPromise
        expect(ingestCalls).toEqual(['raw/b.md'])
        expect(store.get(ROOT, 'wiki/a.md')?.sourceFingerprint).toBeNull()
        expect(store.get(ROOT, 'wiki/b.md')?.sourceFingerprint).toBeNull()
        queue.dispose()
    })
})

describe('运行时：raw 源指纹读取', () => {
    it('LLM_WIKI.RAW_LIST → 指纹表（非法项过滤）', async () => {
        const invoke = async (channel: string): Promise<unknown> => {
            expect(channel).toBe(IPC.LLM_WIKI.RAW_LIST)
            return {
                ok: true,
                files: [
                    { path: 'raw/a.md', name: 'a.md', size: 10, mtimeMs: 100 },
                    null,
                    { path: 'raw/bad.md', size: -1, mtimeMs: 1 },
                    { path: 'raw/no-size.md', mtimeMs: 1 },
                    { path: 'raw/c.md', name: 'c.md', size: 20, mtimeMs: 200 }
                ]
            }
        }
        const fingerprints = await readBatchCompileRawFingerprints(invoke)
        expect([...(fingerprints ?? new Map()).entries()]).toEqual([
            ['raw/a.md', { size: 10, mtimeMs: 100 }],
            ['raw/c.md', { size: 20, mtimeMs: 200 }]
        ])
    })

    it('通道失败/返回非法/未注入 invoke → null（安全降级）', async () => {
        await expect(
            readBatchCompileRawFingerprints(async () => {
                throw new Error('IPC 断开')
            })
        ).resolves.toBeNull()
        await expect(
            readBatchCompileRawFingerprints(async () => ({ ok: false }))
        ).resolves.toBeNull()
        await expect(readBatchCompileRawFingerprints(async () => 'bad')).resolves.toBeNull()
        await expect(readBatchCompileRawFingerprints(null)).resolves.toBeNull()
    })
})

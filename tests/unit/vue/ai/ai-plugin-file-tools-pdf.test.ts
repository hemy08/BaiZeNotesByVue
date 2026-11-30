/**
 * 1.5.8 Wave 4b：PDF 文本提取渲染层执行桥单测
 * （`src/renderer/src/components/llm-wiki/ai/ai-plugin-file-tools.ts` 的
 *  `plugin-file.pdf-extract` 分支）
 *
 * 覆盖：
 * 1. 有文本层：逐页 getTextContent → 拼接/压缩空白；页数/字符数/结果 JSON；
 * 2. maxPages 钳制（1~200，缺省 50）；超过 8 KiB 截断并标记 truncated；
 * 3. 无文本层（扫描版）→ PDF_NO_TEXT；加密 → PDF_ENCRYPTED；损坏 → INVALID_FILE_CONTENT；
 * 4. 读取失败/非 PDF/非法 base64/空路径 → 结构化错误；
 * 5. destroy 失败不影响成功；默认加载器不可用/可用均可安全返回。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/common/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import { IPC } from '../../../../src/shared/ipc-channels'
import { bytesToBase64, encodeUtf8 } from '../../../../src/shared/utils/plugin-tool-runner'
import {
    buildPluginFileToolApprovalPreview,
    executePluginFileTool,
    normalizePdfTextItems,
    resolveDefaultPdfLoader,
    type PluginPdfDocumentLike,
    type PluginPdfLoaderLike
} from '../../../../src/renderer/src/components/llm-wiki/ai/ai-plugin-file-tools'

afterEach(() => {
    vi.restoreAllMocks()
})

/** 构造 PDF 文件桥 invoke 替身（返回 base64 PDF 字节） */
function createInvoke(options: { pdfBytes?: Uint8Array; failRead?: boolean } = {}): {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
    calls: unknown[]
} {
    const calls: unknown[] = []
    const bytes = options.pdfBytes ?? encodeUtf8('%PDF-1.4 fake')
    const invoke = async (channel: string, payload: unknown): Promise<unknown> => {
        calls.push({ channel, payload })
        if (channel !== IPC.AI.EXECUTE_TOOL) {
            throw new Error(`unexpected channel: ${channel}`)
        }
        if (options.failRead === true) {
            throw new Error('IPC 已断开')
        }
        const request = payload as { toolId?: string; input?: { path?: string } }
        if (request.toolId !== 'plugin-file.read') {
            throw new Error(`unexpected tool: ${request.toolId}`)
        }
        return {
            ok: true,
            toolId: 'plugin-file.read',
            result: JSON.stringify({
                ok: true,
                path: request.input?.path,
                mimeType: 'application/pdf',
                bytes: bytes.byteLength,
                dataBase64: bytesToBase64(bytes)
            })
        }
    }
    return { invoke, calls }
}

/** 构造 PDF 页（文本项数组） */
function page(items: Array<{ str?: unknown; hasEOL?: unknown }>): {
    getTextContent: () => Promise<{ items: unknown[] }>
} {
    return { getTextContent: async () => ({ items }) }
}

/** 构造 PDF 加载器（pages 为各页文本项；可注入 load/getPage 异常） */
function createPdfLoader(options: {
    pages?: Array<Array<{ str?: unknown; hasEOL?: unknown }>>
    loadError?: unknown
    pageError?: unknown
    destroyError?: boolean
}): PluginPdfLoaderLike {
    const pages = options.pages ?? []
    return {
        load: async (): Promise<PluginPdfDocumentLike> => {
            if (options.loadError !== undefined) {
                throw options.loadError
            }
            return {
                // 注入 getPage 错误时保证至少有 1 页（覆盖分页解析异常分支）
                numPages: Math.max(pages.length, options.pageError !== undefined ? 1 : 0),
                getPage: async (pageNumber: number) => {
                    if (options.pageError !== undefined) {
                        throw options.pageError
                    }
                    const items = pages[pageNumber - 1] ?? []
                    return page(items)
                },
                destroy: async () => {
                    if (options.destroyError === true) {
                        throw new Error('destroy failed')
                    }
                }
            }
        }
    }
}

/** 执行 PDF 工具并解析结果 JSON */
async function runPdf(
    loader: PluginPdfLoaderLike,
    input: Record<string, unknown> = { path: 'raw/doc.pdf' },
    invokeOptions: Parameters<typeof createInvoke>[0] = {}
): Promise<{
    ok: boolean
    code?: string
    error?: string
    payload?: Record<string, unknown>
    calls: unknown[]
}> {
    const { invoke, calls } = createInvoke(invokeOptions)
    const result = await executePluginFileTool('plugin-file.pdf-extract', input, {
        invoke,
        pdfLoader: loader
    })
    return {
        ...result,
        ...(typeof result.result === 'string'
            ? { payload: JSON.parse(result.result) as Record<string, unknown> }
            : {}),
        calls
    }
}

describe('PDF 文本提取：成功路径', () => {
    it('逐页提取并拼接文本；结果含页数/字符数/不写盘（仅读取桥调用）', async () => {
        const loader = createPdfLoader({
            pages: [
                [
                    { str: 'Hello', hasEOL: false },
                    { str: 'World', hasEOL: true }
                ],
                [{ str: '第二页内容', hasEOL: true }]
            ]
        })
        const result = await runPdf(loader)
        expect(result.ok).toBe(true)
        expect(result.payload).toMatchObject({
            ok: true,
            toolId: 'plugin-file.pdf-extract',
            inputPath: 'raw/doc.pdf',
            pages: 2,
            extractedPages: 2,
            truncated: false
        })
        expect(String(result.payload!.text)).toContain('Hello World')
        expect(String(result.payload!.text)).toContain('第二页内容')
        expect(result.payload!.charCount).toBe(String(result.payload!.text).length)
        // 只调用读取桥，不写任何文件
        const call = result.calls[0] as { channel: string; payload: { toolId: string } }
        expect(call.channel).toBe(IPC.AI.EXECUTE_TOOL)
        expect(call.payload.toolId).toBe('plugin-file.read')
    })

    it('文本项规范化：空项/非对象忽略，hasEOL 换行，压缩多余空格', () => {
        expect(
            normalizePdfTextItems([
                { str: 'a', hasEOL: false },
                null,
                { str: '', hasEOL: true },
                { str: 'b', hasEOL: true },
                { str: '  c   d  ', hasEOL: false },
                { str: 123 },
                { hasEOL: true }
            ])
        ).toBe('a\nb\n c d')
        expect(normalizePdfTextItems([])).toBe('')
    })

    it('maxPages 钳制：超上限按 200 截断；缺省/非法回落 50；小于 1 按 1', async () => {
        const pages = Array.from({ length: 60 }, (_, index) => [
            { str: `p${index + 1}`, hasEOL: true }
        ])
        const loader = createPdfLoader({ pages })
        const defaultResult = await runPdf(loader)
        expect(defaultResult.payload).toMatchObject({ extractedPages: 50, pages: 60 })
        expect(String(defaultResult.payload!.text)).not.toContain('p51')

        const clampHigh = await runPdf(loader, { path: 'raw/doc.pdf', maxPages: 999 })
        expect(clampHigh.payload).toMatchObject({ extractedPages: 60, pages: 60 })

        const clampLow = await runPdf(loader, { path: 'raw/doc.pdf', maxPages: 0 })
        expect(clampLow.payload).toMatchObject({ extractedPages: 1 })

        const invalid = await runPdf(loader, { path: 'raw/doc.pdf', maxPages: 'x' })
        expect(invalid.payload).toMatchObject({ extractedPages: 50 })
    })

    it('超过 8 KiB 截断：truncated=true 且文本长度等于上限', async () => {
        const longLine = 'x'.repeat(4 * 1024)
        const loader = createPdfLoader({
            pages: [
                [{ str: longLine, hasEOL: true }],
                [{ str: longLine, hasEOL: true }],
                [{ str: longLine, hasEOL: true }]
            ]
        })
        const result = await runPdf(loader)
        expect(result.ok).toBe(true)
        expect(result.payload!.truncated).toBe(true)
        expect(String(result.payload!.text).length).toBe(8 * 1024)
    })

    it('destroy 抛异常不影响提取成功', async () => {
        const loader = createPdfLoader({ pages: [[{ str: 'ok' }]], destroyError: true })
        await expect(runPdf(loader)).resolves.toMatchObject({ ok: true })
    })
})

describe('PDF 文本提取：失败路径', () => {
    it('无文本层（扫描版）→ PDF_NO_TEXT', async () => {
        const loader = createPdfLoader({ pages: [[], [{ str: '', hasEOL: true }]] })
        const result = await runPdf(loader)
        expect(result.ok).toBe(false)
        expect(result.code).toBe('PDF_NO_TEXT')
        expect(result.error).toContain('文本层')
    })

    it('加密 PDF → PDF_ENCRYPTED（load 抛 PasswordException）', async () => {
        const loader = createPdfLoader({
            loadError: Object.assign(new Error('password'), { name: 'PasswordException' })
        })
        const result = await runPdf(loader)
        expect(result).toMatchObject({ ok: false, code: 'PDF_ENCRYPTED' })
    })

    it('损坏 PDF → INVALID_FILE_CONTENT（InvalidPDFException）', async () => {
        const loader = createPdfLoader({
            pageError: Object.assign(new Error('bad pdf'), { name: 'InvalidPDFException' })
        })
        const result = await runPdf(loader)
        expect(result).toMatchObject({ ok: false, code: 'INVALID_FILE_CONTENT' })
    })

    it('其它解析错误 → PDF_UNAVAILABLE（附可读原因）', async () => {
        const loader = createPdfLoader({ loadError: new Error('worker crashed') })
        const result = await runPdf(loader)
        expect(result).toMatchObject({ ok: false, code: 'PDF_UNAVAILABLE' })
        expect(result.error).toContain('worker crashed')
    })

    it('读取失败 / 非 PDF / 非法 base64 / 空 path → 结构化错误', async () => {
        await expect(
            runPdf(createPdfLoader({}), { path: 'raw/doc.pdf' }, { failRead: true })
        ).resolves.toMatchObject({
            ok: false,
            code: 'READ_FAILED'
        })

        // 非 PDF：让读取桥返回 text/markdown
        const invoke = async (): Promise<unknown> => ({
            ok: true,
            result: JSON.stringify({
                ok: true,
                path: 'raw/doc.pdf',
                mimeType: 'text/markdown',
                bytes: 1,
                dataBase64: bytesToBase64(encodeUtf8('x'))
            })
        })
        await expect(
            executePluginFileTool(
                'plugin-file.pdf-extract',
                { path: 'raw/doc.md' },
                {
                    invoke,
                    pdfLoader: createPdfLoader({})
                }
            )
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_FILE_CONTENT' })

        // 非法 base64
        const badBase64Invoke = async (): Promise<unknown> => ({
            ok: true,
            result: JSON.stringify({
                ok: true,
                path: 'raw/doc.pdf',
                mimeType: 'application/pdf',
                bytes: 1,
                dataBase64: '!!!'
            })
        })
        await expect(
            executePluginFileTool(
                'plugin-file.pdf-extract',
                { path: 'raw/doc.pdf' },
                {
                    invoke: badBase64Invoke,
                    pdfLoader: createPdfLoader({})
                }
            )
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_FILE_CONTENT' })

        await expect(
            executePluginFileTool(
                'plugin-file.pdf-extract',
                { path: '' },
                {
                    invoke: async () => ({}),
                    pdfLoader: createPdfLoader({})
                }
            )
        ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' })
    })
})

describe('PDF 加载器与审批展示', () => {
    it('默认加载器：依赖可用返回加载器，不可用安全返回 null（不抛异常）', async () => {
        const loader = await resolveDefaultPdfLoader()
        expect(loader === null || typeof loader.load === 'function').toBe(true)
    })

    it('审批展示：PDF 提取只有输入路径（无输出路径/口令/图片参数）', () => {
        const preview = buildPluginFileToolApprovalPreview({ path: 'raw/doc.pdf' })
        expect(preview).toMatchObject({
            inputPath: 'raw/doc.pdf',
            outputPath: '',
            hasPassphrase: false
        })
        expect(preview.imageOptions).toBeUndefined()
    })
})

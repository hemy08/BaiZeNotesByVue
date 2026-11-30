/**
 * 1.5.8 Wave 3：P1 插件文件工具渲染层执行桥单测（`ai-plugin-file-tools.ts`，REQ-AG-07）
 *
 * 覆盖：
 * 1. 文本加解密：真实 WebCrypto（AES-GCM + PBKDF2）加密→解密往返；口令错误解密失败；
 *    非白泽加密文件/损坏 base64 → INVALID_FILE_CONTENT；WebCrypto 不可用 → CRYPTO_UNAVAILABLE；
 * 2. 图片压缩/格式转换：canvas 缩放与质量、png 不带质量、格式非法、非图片 MIME、
 *    canvas 不可用/图片解码失败 → 可读错误；输出经隐藏写桥落盘；
 * 3. 文件桥失败传播（读/写失败错误码透传）；缺失字段 → INVALID_INPUT；
 * 4. 未知工具 → UNSUPPORTED_TOOL；非 Electron 环境（无 invoke）→ READ_FAILED；
 * 5. 审批展示数据：输入/输出路径 + 口令掩码（明文不出现在预览对象中）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { webcrypto } from 'crypto'
import {
    buildPluginFileToolApprovalPreview,
    executePluginFileTool,
    type PluginFileCanvasLike,
    type PluginFileCryptoLike,
    type PluginFileDomFactory,
    type PluginFileImageLike,
    type PluginFileInvoke
} from '../../../../src/renderer/src/components/llm-wiki/ai/ai-plugin-file-tools'
import { IPC } from '../../../../src/shared/ipc-channels'
import {
    base64ToBytes,
    bytesToBase64,
    encodeUtf8
} from '../../../../src/shared/utils/plugin-tool-runner'

/** 进程内内存文件系统（模拟主进程 hidden 桥） */
interface MemoryBridge {
    files: Map<string, Uint8Array>
    invoke: PluginFileInvoke
    calls: Array<{ channel: string; payload: Record<string, unknown> }>
}

/** 构造内存文件桥：plugin-file.read 读内存、plugin-file.write 写内存 */
function makeMemoryBridge(initial: Record<string, string> = {}): MemoryBridge {
    const files = new Map<string, Uint8Array>()
    for (const [filePath, content] of Object.entries(initial)) {
        files.set(filePath, encodeUtf8(content))
    }
    const calls: Array<{ channel: string; payload: Record<string, unknown> }> = []
    const invoke: PluginFileInvoke = async (channel, ...args) => {
        const payload = (args[0] ?? {}) as Record<string, unknown>
        calls.push({ channel, payload })
        if (channel !== IPC.AI.EXECUTE_TOOL) {
            throw new Error(`未预期通道：${channel}`)
        }
        const toolId = payload.toolId
        const input = (payload.input ?? {}) as Record<string, unknown>
        if (toolId === 'plugin-file.read') {
            const target = files.get(String(input.path))
            if (target === undefined) {
                return { ok: false, toolId, code: 'NOT_FOUND', error: '文件不存在' }
            }
            const mimeType = String(input.path).endsWith('.png')
                ? 'image/png'
                : String(input.path).endsWith('.jpg')
                  ? 'image/jpeg'
                  : 'text/plain'
            return {
                ok: true,
                toolId,
                result: JSON.stringify({
                    ok: true,
                    path: input.path,
                    mimeType,
                    bytes: target.byteLength,
                    dataBase64: bytesToBase64(target)
                })
            }
        }
        if (toolId === 'plugin-file.write') {
            if (payload.approved !== true) {
                return { ok: false, toolId, code: 'APPROVAL_REQUIRED', error: '未审批' }
            }
            const bytes =
                typeof input.dataBase64 === 'string' ? base64ToBytes(input.dataBase64) : null
            if (bytes === null) {
                return { ok: false, toolId, code: 'INVALID_INPUT', error: 'base64 非法' }
            }
            files.set(String(input.path), bytes)
            return {
                ok: true,
                toolId,
                result: JSON.stringify({ ok: true, path: input.path, bytes: bytes.byteLength })
            }
        }
        return { ok: false, toolId: String(toolId), code: 'UNKNOWN_TOOL', error: '未知工具' }
    }
    return { files, invoke, calls }
}

/** 真实 WebCrypto 适配（Node 22 globalThis.crypto 与 WebCrypto 同接口） */
function makeRealCrypto(): PluginFileCryptoLike {
    return webcrypto as unknown as PluginFileCryptoLike
}

/** canvas 调用记录 */
interface CanvasCalls {
    drawImage: Array<{ width: number; height: number }>
    toDataURL: Array<{ type?: string; quality?: number }>
}

/** 构造图片 DOM 工厂替身（src 赋值后同步触发 onload） */
function makeDomFactory(options: {
    width?: number
    height?: number
    failLoad?: boolean
    contextNull?: boolean
    dataUrl?: string
    calls: CanvasCalls
}): PluginFileDomFactory {
    return {
        createImage: () => {
            const image: PluginFileImageLike = {
                width: options.width ?? 100,
                height: options.height ?? 50,
                onload: null,
                onerror: null,
                src: ''
            }
            Object.defineProperty(image, 'src', {
                configurable: true,
                set: () => {
                    setTimeout(() => {
                        if (options.failLoad) {
                            image.onerror?.()
                        } else {
                            image.onload?.()
                        }
                    }, 0)
                }
            })
            return image
        },
        createCanvas: () => {
            const canvas: PluginFileCanvasLike = {
                width: 0,
                height: 0,
                getContext: () =>
                    options.contextNull === true
                        ? null
                        : {
                              drawImage: (_image, _dx, _dy, dw, dh) => {
                                  options.calls.drawImage.push({ width: dw, height: dh })
                              }
                          },
                toDataURL: (type?: string, quality?: number) => {
                    options.calls.toDataURL.push({ type, quality })
                    return options.dataUrl ?? 'data:image/jpeg;base64,ZmFrZQ=='
                }
            }
            return canvas
        }
    }
}

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('P1 文件工具：文本加解密（WebCrypto）', () => {
    it('加密→解密往返成功（输出写入指定工作区路径）', async () => {
        const bridge = makeMemoryBridge({ 'notes/a.md': '# 机密内容' })
        const cryptoImpl = makeRealCrypto()
        const encrypted = await executePluginFileTool(
            'plugin-file.encrypt',
            { path: 'notes/a.md', outputPath: 'notes/a.enc', passphrase: 'p@ss' },
            { invoke: bridge.invoke, cryptoImpl }
        )
        expect(encrypted.ok, encrypted.error).toBe(true)
        const envelopeText = new TextDecoder().decode(bridge.files.get('notes/a.enc')!)
        const envelope = JSON.parse(envelopeText)
        expect(envelope).toMatchObject({ format: 'baize-encrypted-v1', algorithm: 'AES-GCM' })
        expect(envelopeText).not.toContain('# 机密内容')
        const decrypted = await executePluginFileTool(
            'plugin-file.decrypt',
            { path: 'notes/a.enc', outputPath: 'notes/a.out.md', passphrase: 'p@ss' },
            { invoke: bridge.invoke, cryptoImpl }
        )
        expect(decrypted.ok, decrypted.error).toBe(true)
        expect(new TextDecoder().decode(bridge.files.get('notes/a.out.md')!)).toBe('# 机密内容')
        // 写桥调用均携带 approved:true
        const writes = bridge.calls.filter(
            (call) => (call.payload as { toolId?: string }).toolId === 'plugin-file.write'
        )
        expect(writes.length).toBeGreaterThan(0)
        for (const write of writes) {
            expect(write.payload.approved).toBe(true)
        }
    })

    it('口令错误 → INVALID_FILE_CONTENT（不覆盖输出）；非白泽加密文件 → INVALID_FILE_CONTENT', async () => {
        const bridge = makeMemoryBridge({ 'a.md': 'hello' })
        const cryptoImpl = makeRealCrypto()
        await executePluginFileTool(
            'plugin-file.encrypt',
            { path: 'a.md', outputPath: 'a.enc', passphrase: 'right' },
            { invoke: bridge.invoke, cryptoImpl }
        )
        const wrong = await executePluginFileTool(
            'plugin-file.decrypt',
            { path: 'a.enc', outputPath: 'a.out.md', passphrase: 'wrong' },
            { invoke: bridge.invoke, cryptoImpl }
        )
        expect(wrong.ok).toBe(false)
        expect(wrong.code).toBe('INVALID_FILE_CONTENT')
        expect(wrong.error).toContain('口令错误')
        expect(bridge.files.has('a.out.md')).toBe(false)

        bridge.files.set('plain.enc', encodeUtf8('not encrypted'))
        const plain = await executePluginFileTool(
            'plugin-file.decrypt',
            { path: 'plain.enc', outputPath: 'plain.out.txt', passphrase: 'x' },
            { invoke: bridge.invoke, cryptoImpl }
        )
        expect(plain.code).toBe('INVALID_FILE_CONTENT')
        // 损坏 base64 的 envelope
        bridge.files.set(
            'corrupt.enc',
            encodeUtf8(
                JSON.stringify({
                    format: 'baize-encrypted-v1',
                    algorithm: 'AES-GCM',
                    salt: '!!!',
                    iv: '!!!',
                    data: '!!!'
                })
            )
        )
        const corrupt = await executePluginFileTool(
            'plugin-file.decrypt',
            { path: 'corrupt.enc', outputPath: 'corrupt.out.txt', passphrase: 'x' },
            { invoke: bridge.invoke, cryptoImpl }
        )
        expect(corrupt.code).toBe('INVALID_FILE_CONTENT')
        expect(corrupt.error).toContain('损坏')
    })

    it('WebCrypto 不可用 → CRYPTO_UNAVAILABLE；缺失字段 → INVALID_INPUT（不发起 IPC）', async () => {
        const bridge = makeMemoryBridge({ 'a.md': 'x' })
        vi.stubGlobal('crypto', undefined)
        const unavailable = await executePluginFileTool(
            'plugin-file.encrypt',
            { path: 'a.md', outputPath: 'a.enc', passphrase: 'p' },
            { invoke: bridge.invoke }
        )
        expect(unavailable.ok).toBe(false)
        expect(unavailable.code).toBe('CRYPTO_UNAVAILABLE')
        vi.unstubAllGlobals()

        for (const input of [
            {},
            { path: 'a.md' },
            { path: 'a.md', outputPath: 'a.enc' },
            { path: '', outputPath: 'a.enc', passphrase: 'p' }
        ]) {
            const result = await executePluginFileTool('plugin-file.encrypt', input, {
                invoke: bridge.invoke,
                cryptoImpl: makeRealCrypto()
            })
            expect(result.ok, JSON.stringify(input)).toBe(false)
            expect(result.code).toBe('INVALID_INPUT')
        }
    })
})

describe('P1 文件工具：图片压缩 / 格式转换（canvas）', () => {
    it('压缩：按 maxWidth 缩放、默认质量/格式（jpeg），输出写盘', async () => {
        const bridge = makeMemoryBridge({ 'images/pic.png': 'png-bytes' })
        const calls: CanvasCalls = { drawImage: [], toDataURL: [] }
        const domFactory = makeDomFactory({ width: 2000, height: 1000, calls })
        const result = await executePluginFileTool(
            'plugin-file.image-compress',
            { path: 'images/pic.png', outputPath: 'images/out.jpg', maxWidth: 1000 },
            { invoke: bridge.invoke, domFactory }
        )
        expect(result.ok, result.error).toBe(true)
        expect(calls.drawImage).toEqual([{ width: 1000, height: 500 }])
        expect(calls.toDataURL[0]).toEqual({ type: 'image/jpeg', quality: 0.82 })
        const payload = JSON.parse(result.result!)
        expect(payload.outputMime).toBe('image/jpeg')
        expect(bridge.files.has('images/out.jpg')).toBe(true)
    })

    it('格式转换：显式 format 与 quality；png 不传 quality；未知格式拒绝', async () => {
        const bridge = makeMemoryBridge({ 'a.png': 'png' })
        const calls: CanvasCalls = { drawImage: [], toDataURL: [] }
        const webp = await executePluginFileTool(
            'plugin-file.image-convert',
            { path: 'a.png', outputPath: 'b.webp', format: 'webp', quality: 0.5 },
            {
                invoke: bridge.invoke,
                domFactory: makeDomFactory({ calls, dataUrl: 'data:image/webp;base64,ZmFrZQ==' })
            }
        )
        expect(webp.ok).toBe(true)
        expect(calls.toDataURL[0]).toEqual({ type: 'image/webp', quality: 0.5 })

        const pngCalls: CanvasCalls = { drawImage: [], toDataURL: [] }
        const png = await executePluginFileTool(
            'plugin-file.image-convert',
            { path: 'a.png', outputPath: 'b.png', format: 'png' },
            {
                invoke: bridge.invoke,
                domFactory: makeDomFactory({
                    calls: pngCalls,
                    dataUrl: 'data:image/png;base64,ZmFrZQ=='
                })
            }
        )
        expect(png.ok).toBe(true)
        expect(pngCalls.toDataURL[0]).toEqual({ type: 'image/png', quality: undefined })

        const invalid = await executePluginFileTool(
            'plugin-file.image-convert',
            { path: 'a.png', outputPath: 'b.bmp', format: 'bmp' },
            {
                invoke: bridge.invoke,
                domFactory: makeDomFactory({ calls, dataUrl: 'data:image/png;base64,AA==' })
            }
        )
        expect(invalid.code).toBe('INVALID_INPUT')
    })

    it('非图片 MIME / 图片解码失败 / canvas 不可用 → 可读错误', async () => {
        const bridge = makeMemoryBridge({ 'text.txt': 'hello', 'a.png': 'png' })
        const calls: CanvasCalls = { drawImage: [], toDataURL: [] }
        const notImage = await executePluginFileTool(
            'plugin-file.image-compress',
            { path: 'text.txt', outputPath: 'out.jpg' },
            { invoke: bridge.invoke, domFactory: makeDomFactory({ calls }) }
        )
        expect(notImage.code).toBe('INVALID_FILE_CONTENT')
        const decodeFailed = await executePluginFileTool(
            'plugin-file.image-compress',
            { path: 'a.png', outputPath: 'out.jpg' },
            {
                invoke: bridge.invoke,
                domFactory: makeDomFactory({ calls, failLoad: true })
            }
        )
        expect(decodeFailed.code).toBe('CANVAS_UNAVAILABLE')
        expect(decodeFailed.error).toContain('图片解码失败')
        const noContext = await executePluginFileTool(
            'plugin-file.image-compress',
            { path: 'a.png', outputPath: 'out.jpg' },
            {
                invoke: bridge.invoke,
                domFactory: makeDomFactory({ calls, contextNull: true })
            }
        )
        expect(noContext.code).toBe('CANVAS_UNAVAILABLE')
        const noCanvas = await executePluginFileTool(
            'plugin-file.image-compress',
            { path: 'a.png', outputPath: 'out.jpg' },
            { invoke: bridge.invoke }
        )
        expect(noCanvas.code).toBe('CANVAS_UNAVAILABLE')
        const badDataUrl = await executePluginFileTool(
            'plugin-file.image-compress',
            { path: 'a.png', outputPath: 'out.jpg' },
            {
                invoke: bridge.invoke,
                domFactory: makeDomFactory({ calls, dataUrl: 'not-a-data-url' })
            }
        )
        expect(badDataUrl.code).toBe('CANVAS_UNAVAILABLE')
    })
})

describe('P1 文件工具：错误传播与审批展示', () => {
    it('读桥失败错误码透传；写桥失败错误码透传；未知工具拒绝', async () => {
        const missingBridge = makeMemoryBridge({})
        const readFailed = await executePluginFileTool(
            'plugin-file.encrypt',
            { path: 'missing.md', outputPath: 'a.enc', passphrase: 'p' },
            { invoke: missingBridge.invoke, cryptoImpl: makeRealCrypto() }
        )
        expect(readFailed.ok).toBe(false)
        expect(readFailed.code).toBe('NOT_FOUND')

        const writeDeniedInvoke: PluginFileInvoke = async (channel) => {
            expect(channel).toBe(IPC.AI.EXECUTE_TOOL)
            return { ok: false, code: 'PATH_DENIED', error: 'raw 目录禁止写入' }
        }
        const writeFailed = await executePluginFileTool(
            'plugin-file.encrypt',
            { path: 'ok.md', outputPath: 'raw/x.enc', passphrase: 'p' },
            {
                invoke: async (channel, ...args) => {
                    const payload = (args[0] ?? {}) as Record<string, unknown>
                    if (payload.toolId === 'plugin-file.read') {
                        return {
                            ok: true,
                            result: JSON.stringify({
                                ok: true,
                                mimeType: 'text/markdown',
                                bytes: 1,
                                dataBase64: 'eA=='
                            })
                        }
                    }
                    return writeDeniedInvoke(channel, ...args)
                },
                cryptoImpl: makeRealCrypto()
            }
        )
        expect(writeFailed.ok).toBe(false)
        expect(writeFailed.code).toBe('PATH_DENIED')

        const unknown = await executePluginFileTool(
            'plugin-file.unknown',
            {},
            {
                invoke: makeMemoryBridge({}).invoke
            }
        )
        expect(unknown.code).toBe('UNSUPPORTED_TOOL')
    })

    it('无受限 IPC invoke（非 Electron 环境）→ READ_FAILED', async () => {
        const result = await executePluginFileTool('plugin-file.encrypt', {
            path: 'a.md',
            outputPath: 'a.enc',
            passphrase: 'p'
        })
        expect(result.ok).toBe(false)
        expect(result.code).toBe('READ_FAILED')
    })

    it('审批展示数据：输入/输出路径 + 口令掩码（明文不进入预览对象）', () => {
        const preview = buildPluginFileToolApprovalPreview({
            path: 'notes/a.md',
            outputPath: 'notes/a.enc',
            passphrase: 'top-secret',
            quality: 0.6,
            maxWidth: 800,
            format: 'webp'
        })
        expect(preview.inputPath).toBe('notes/a.md')
        expect(preview.outputPath).toBe('notes/a.enc')
        expect(preview.hasPassphrase).toBe(true)
        expect(preview.imageOptions).toEqual({ format: 'webp', quality: '0.6', maxWidth: '800' })
        expect(JSON.stringify(preview)).not.toContain('top-secret')
        const noImage = buildPluginFileToolApprovalPreview({ path: 'a.md', outputPath: 'b.md' })
        expect(noImage.imageOptions).toBeUndefined()
        expect(noImage.hasPassphrase).toBe(false)
    })
})

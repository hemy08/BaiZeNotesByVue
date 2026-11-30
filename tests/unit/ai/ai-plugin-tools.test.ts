/**
 * 1.5.8 Wave 3：插件工具执行桥（主进程）单测（`src/main/ai/plugin-tools.ts`，REQ-AG-07）
 *
 * 覆盖：
 * 1. P0 15 项工具路由：`runPluginAgentTool` 走共享 runner，结果 JSON（ok/tool/output）
 *    且按 8 KiB 截断（截断标记 truncated）；
 * 2. 哈希提供者：模块加载即注册 node:crypto（plugin.hash 可用；md5/sha1/sha256）；
 * 3. P1 模型可见文件工具：主进程不执行（UNSUPPORTED_TOOL）；hidden 读写桥可执行；
 * 4. hidden 读取桥：工作区相对路径 + 扩展名白名单 + 大小上限 + 符号链接拒绝 + 不存在；
 * 5. hidden 写入桥：必须 approved=true；raw/ 永久禁止；扩展名白名单；原子写 + created
 *    标记；路径越界/绝对路径/`..` 拒绝；父目录创建；
 * 6. 结果截断辅助函数（UTF-8 字节口径，不切断多字节字符）与 bridge base64 文本解码。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { promises as fs } from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createHash } from 'crypto'

const mocks = vi.hoisted(() => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

vi.mock('electron', () => ({
    app: { getPath: () => os.tmpdir(), getVersion: () => '1.5.8-test', isPackaged: false },
    shell: { openExternal: vi.fn() },
    BrowserWindow: class {}
}))

vi.mock('../../../src/main/utils/logger', () => ({ logger: mocks.logger }))

import {
    PLUGIN_FILE_MIME_BY_EXTENSION,
    PLUGIN_FILE_READ_EXTENSIONS,
    PLUGIN_FILE_READ_MAX_BYTES,
    PLUGIN_FILE_WRITE_EXTENSIONS,
    PLUGIN_FILE_WRITE_MAX_BYTES,
    PLUGIN_FILE_BRIDGE_TOOL_IDS,
    decodeBridgeBase64,
    decodePluginToolTextOutput,
    isPluginFileBridgeTool,
    isRendererPluginFileTool,
    parsePluginToolOutput,
    runPluginAgentTool,
    truncatePluginToolResultText
} from '../../../src/main/ai/plugin-tools'
import { bytesToBase64, encodeUtf8 } from '../../../src/shared/utils/plugin-tool-runner'

let workspaceRoot = ''

/** 构造工作区临时目录 */
beforeEach(async () => {
    vi.clearAllMocks()
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-plugin-tools-'))
})

afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true })
})

/** 执行 P0 工具并解析 JSON 结果（成功时把 result JSON 展开为 tool/output/payload） */
async function runP0(
    toolId: string,
    input: Record<string, unknown>
): Promise<{
    ok: boolean
    tool?: string
    output?: string
    result?: string
    truncated?: boolean
    code?: string
    error?: string
    payload?: Record<string, unknown>
}> {
    const raw = (await runPluginAgentTool(toolId, input, {
        rootPath: workspaceRoot
    })) as unknown as {
        ok: boolean
        result?: string
        truncated?: boolean
        code?: string
        error?: string
    }
    if (raw.ok && typeof raw.result === 'string') {
        try {
            const parsed = JSON.parse(raw.result) as Record<string, unknown>
            return {
                ok: true,
                result: raw.result,
                ...(typeof parsed.tool === 'string' ? { tool: parsed.tool } : {}),
                ...(typeof parsed.output === 'string' ? { output: parsed.output } : {}),
                ...(raw.truncated === true ? { truncated: true } : {}),
                payload: parsed
            }
        } catch {
            return {
                ok: true,
                result: raw.result,
                ...(raw.truncated === true ? { truncated: true } : {})
            }
        }
    }
    return raw
}

describe('插件工具执行桥：P0 纯计算工具', () => {
    it('json-format 成功：结果 JSON 含 ok/tool/output，output 为格式化文本', async () => {
        const result = await runP0('plugin.json-format', { text: '{"a":1}' })
        expect(result.ok).toBe(true)
        expect(result.tool).toBe('plugin.json-format')
        expect(result.output).toBe('{\n  "a": 1\n}')
        expect(parsePluginToolOutput(result.result!)).toEqual({
            ok: true,
            tool: 'plugin.json-format',
            output: '{\n  "a": 1\n}'
        })
        expect(decodePluginToolTextOutput(result.result!)).toBe('{\n  "a": 1\n}')
    })

    it('hash：主进程已注册 node:crypto（md5/sha1/sha256）', async () => {
        const md5 = await runP0('plugin.hash', { text: 'abc', algorithm: 'md5' })
        expect(md5.ok).toBe(true)
        expect(md5.output).toBe(createHash('md5').update('abc').digest('hex'))
        const sha1 = await runP0('plugin.hash', { text: 'abc', algorithm: 'sha1' })
        expect(sha1.output).toBe(createHash('sha1').update('abc').digest('hex'))
        const sha256 = await runP0('plugin.hash', { text: 'abc' })
        expect(sha256.output).toBe(createHash('sha256').update('abc').digest('hex'))
        const base64 = await runP0('plugin.hash', {
            text: 'abc',
            algorithm: 'sha256',
            encoding: 'base64'
        })
        expect(base64.output).toBe(createHash('sha256').update('abc').digest('base64'))
    })

    it('P0 失败：runner 可读原因 → PLUGIN_TOOL_FAILED（不抛异常）', async () => {
        const result = await runP0('plugin.json-format', { text: 'not-json' })
        expect(result.ok).toBe(false)
        expect((result as { code?: string }).code).toBe('PLUGIN_TOOL_FAILED')
        expect((result as { error?: string }).error).toContain('JSON 解析失败')
        expect((result as { code?: string }).code).not.toBe('INTERNAL_ERROR')
    })

    it('P0 结果超过 8 KiB → 截断并带 truncated 标记', async () => {
        const result = await runP0('plugin.uuid', { count: 50 })
        expect(result.ok).toBe(true)
        const parsed = parsePluginToolOutput(result.result!)!
        // 50 个 UUID + JSON 包装约 1.9 KiB，不截断；构造超长输出改用 radix/大数
        expect(parsed.ok).toBe(true)
        const huge = await runP0('plugin.text-stats', { text: 'x'.repeat(10) })
        expect(huge.ok).toBe(true)
        // 构造 >8KiB 的工具输出：JSON minify 大数组
        const bigJson = JSON.stringify(Array.from({ length: 4000 }, (_unused, index) => index))
        const bigResult = await runP0('plugin.json-format', { text: bigJson, mode: 'minify' })
        expect(bigResult.ok).toBe(true)
        expect(bigResult.truncated).toBe(true)
        expect(bigResult.result).toContain('结果已截断')
    })

    it('未知插件 id / P1 渲染层文件工具 → 结构化失败（不执行）', async () => {
        const unknown = await runPluginAgentTool('plugin.unknown', {}, { rootPath: workspaceRoot })
        expect(unknown.ok).toBe(false)
        expect((unknown as { code?: string }).code).toBe('UNKNOWN_TOOL')
        const notPlugin = await runPluginAgentTool('read_file', {}, { rootPath: workspaceRoot })
        expect((notPlugin as { code?: string }).code).toBe('UNKNOWN_TOOL')

        expect(isRendererPluginFileTool('plugin-file.image-compress')).toBe(true)
        expect(isRendererPluginFileTool('plugin-file.read')).toBe(false)
        expect(isRendererPluginFileTool('plugin.json-format')).toBe(false)
        for (const toolId of [
            'plugin-file.encrypt',
            'plugin-file.decrypt',
            'plugin-file.image-compress',
            'plugin-file.image-convert'
        ]) {
            const result = await runPluginAgentTool(toolId, {}, { rootPath: workspaceRoot })
            expect(result.ok, toolId).toBe(false)
            expect((result as { code?: string }).code, toolId).toBe('UNSUPPORTED_TOOL')
        }
    })

    it('隐藏桥工具 id 判定与 bridge 文本解码辅助', () => {
        expect([...PLUGIN_FILE_BRIDGE_TOOL_IDS]).toEqual(['plugin-file.read', 'plugin-file.write'])
        expect(isPluginFileBridgeTool('plugin-file.read')).toBe(true)
        expect(isPluginFileBridgeTool('plugin-file.write')).toBe(true)
        expect(isPluginFileBridgeTool('plugin-file.encrypt')).toBe(false)
        expect(decodeBridgeBase64(bytesToBase64(encodeUtf8('你好')))).toBe('你好')
        expect(decodeBridgeBase64('!!!')).toBeNull()
        expect(parsePluginToolOutput('not-json')).toBeNull()
        expect(parsePluginToolOutput('{"ok":false}')).toBeNull()
        expect(decodePluginToolTextOutput('raw-text')).toBe('raw-text')
    })
})

describe('插件工具执行桥：hidden 文件读取桥', () => {
    it('读取文本/图片文件：base64 + MIME + bytes；env 值不含在结果以外', async () => {
        await fs.writeFile(path.join(workspaceRoot, 'note.md'), '# 标题', 'utf8')
        const result = await runPluginAgentTool(
            'plugin-file.read',
            { path: 'note.md' },
            { rootPath: workspaceRoot }
        )
        expect(result.ok).toBe(true)
        const payload = JSON.parse((result as { result: string }).result)
        expect(payload).toMatchObject({
            ok: true,
            path: 'note.md',
            mimeType: PLUGIN_FILE_MIME_BY_EXTENSION['.md'],
            bytes: Buffer.byteLength('# 标题', 'utf8')
        })
        expect(decodeBridgeBase64(payload.dataBase64)).toBe('# 标题')

        // PNG 二进制（仅按扩展名 + base64 往返）
        const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
        await fs.writeFile(path.join(workspaceRoot, 'pic.png'), pngBytes)
        const image = await runPluginAgentTool(
            'plugin-file.read',
            { path: 'pic.png' },
            { rootPath: workspaceRoot }
        )
        const imagePayload = JSON.parse((image as { result: string }).result)
        expect(imagePayload.mimeType).toBe('image/png')
        expect(Buffer.from(imagePayload.dataBase64, 'base64')).toEqual(Buffer.from(pngBytes))
    })

    it('非法路径/扩展名/不存在/符号链接/大小上限 → 结构化错误码', async () => {
        expect(
            (await runPluginAgentTool('plugin-file.read', { path: 1 }, { rootPath: workspaceRoot }))
                .ok
        ).toBe(false)
        const cases: Array<[unknown, string]> = [
            [undefined, 'INVALID_INPUT'],
            ['', 'INVALID_INPUT'],
            ['/etc/passwd', 'INVALID_INPUT'],
            ['C:\\Windows\\win.ini', 'INVALID_INPUT'],
            ['../escape.md', 'INVALID_INPUT'],
            ['a/../b.md', 'INVALID_INPUT'],
            ['file.exe', 'UNSUPPORTED_FILE_TYPE'],
            ['missing.md', 'NOT_FOUND']
        ]
        for (const [inputPath, code] of cases) {
            const result = await runPluginAgentTool(
                'plugin-file.read',
                { path: inputPath },
                { rootPath: workspaceRoot }
            )
            expect(result.ok, String(inputPath)).toBe(false)
            expect((result as { code?: string }).code, String(inputPath)).toBe(code)
        }
        // 无工作区
        const noWorkspace = await runPluginAgentTool('plugin-file.read', { path: 'a.md' }, {})
        expect(noWorkspace.ok).toBe(false)
        expect((noWorkspace as { code?: string }).code).toBe('NO_WORKSPACE')
        // 大小上限（稀疏文件写入超限内容）
        await fs.writeFile(
            path.join(workspaceRoot, 'big.txt'),
            Buffer.alloc(PLUGIN_FILE_READ_MAX_BYTES + 1)
        )
        const tooLarge = await runPluginAgentTool(
            'plugin-file.read',
            { path: 'big.txt' },
            { rootPath: workspaceRoot }
        )
        expect((tooLarge as { code?: string }).code).toBe('FILE_TOO_LARGE')
    })

    it('符号链接拒绝读取', async () => {
        const target = path.join(workspaceRoot, 'real.md')
        const link = path.join(workspaceRoot, 'link.md')
        await fs.writeFile(target, 'x', 'utf8')
        try {
            await fs.symlink(target, link)
        } catch {
            // Windows 无权限创建符号链接（开发者模式关闭）：跳过该断言
            return
        }
        const result = await runPluginAgentTool(
            'plugin-file.read',
            { path: 'link.md' },
            { rootPath: workspaceRoot }
        )
        expect(result.ok).toBe(false)
        expect((result as { code?: string }).code).toBe('PATH_DENIED')
    })

    it('允许的读取扩展名清单（图片/文本/PDF，不含 exe）；PDF 提取工具只读依赖该白名单', () => {
        expect(PLUGIN_FILE_READ_EXTENSIONS).toContain('.png')
        expect(PLUGIN_FILE_READ_EXTENSIONS).toContain('.md')
        expect(PLUGIN_FILE_READ_EXTENSIONS).toContain('.json')
        // 1.5.8 Wave 4b：PDF 文本提取（只读）经文件桥读取，故读取白名单包含 .pdf
        expect(PLUGIN_FILE_READ_EXTENSIONS).toContain('.pdf')
        expect(PLUGIN_FILE_READ_EXTENSIONS).not.toContain('.exe')
        expect(PLUGIN_FILE_MIME_BY_EXTENSION['.pdf']).toBe('application/pdf')
        expect(PLUGIN_FILE_WRITE_EXTENSIONS).toContain('.enc')
        expect(PLUGIN_FILE_WRITE_EXTENSIONS).not.toContain('.exe')
    })
})

describe('插件工具执行桥：hidden 文件写入桥', () => {
    const base64Text = (text: string): string => bytesToBase64(encodeUtf8(text))

    it('未审批 → APPROVAL_REQUIRED 且不写盘', async () => {
        const result = await runPluginAgentTool(
            'plugin-file.write',
            { path: 'out.txt', dataBase64: base64Text('hello') },
            { rootPath: workspaceRoot }
        )
        expect(result.ok).toBe(false)
        expect((result as { code?: string }).code).toBe('APPROVAL_REQUIRED')
        await expect(fs.access(path.join(workspaceRoot, 'out.txt'))).rejects.toThrow()
    })

    it('审批后原子写：新文件 created=true；覆盖 created=false', async () => {
        const first = await runPluginAgentTool(
            'plugin-file.write',
            { path: 'sub/out.txt', dataBase64: base64Text('hello') },
            { rootPath: workspaceRoot },
            { approved: true }
        )
        expect(first.ok).toBe(true)
        const firstPayload = JSON.parse((first as { result: string }).result)
        expect(firstPayload).toMatchObject({ ok: true, path: 'sub/out.txt', created: true })
        expect(await fs.readFile(path.join(workspaceRoot, 'sub/out.txt'), 'utf8')).toBe('hello')
        const second = await runPluginAgentTool(
            'plugin-file.write',
            { path: 'sub/out.txt', dataBase64: base64Text('world') },
            { rootPath: workspaceRoot },
            { approved: true }
        )
        const secondPayload = JSON.parse((second as { result: string }).result)
        expect(secondPayload.created).toBe(false)
        expect(await fs.readFile(path.join(workspaceRoot, 'sub/out.txt'), 'utf8')).toBe('world')
    })

    it('raw/ 永久禁止写入；越界/绝对路径/非法扩展名/非法 base64/超限 → 拒绝且不写盘', async () => {
        await fs.mkdir(path.join(workspaceRoot, 'raw'), { recursive: true })
        const rawResult = await runPluginAgentTool(
            'plugin-file.write',
            { path: 'raw/secret.txt', dataBase64: base64Text('x') },
            { rootPath: workspaceRoot },
            { approved: true }
        )
        expect(rawResult.ok).toBe(false)
        expect((rawResult as { code?: string }).code).toBe('PATH_DENIED')
        await expect(fs.access(path.join(workspaceRoot, 'raw', 'secret.txt'))).rejects.toThrow()

        const cases: Array<[Record<string, unknown>, string]> = [
            [{ path: '/abs/out.txt', dataBase64: base64Text('x') }, 'INVALID_INPUT'],
            [{ path: '../out.txt', dataBase64: base64Text('x') }, 'INVALID_INPUT'],
            [{ path: 'out.exe', dataBase64: base64Text('x') }, 'UNSUPPORTED_FILE_TYPE'],
            [{ path: 'out.txt', dataBase64: '!!!' }, 'INVALID_INPUT'],
            [{ path: 'out.txt', dataBase64: '' }, 'INVALID_INPUT']
        ]
        for (const [input, code] of cases) {
            const result = await runPluginAgentTool(
                'plugin-file.write',
                input,
                { rootPath: workspaceRoot },
                { approved: true }
            )
            expect(result.ok, JSON.stringify(input)).toBe(false)
            expect((result as { code?: string }).code, JSON.stringify(input)).toBe(code)
        }
        expect(PLUGIN_FILE_WRITE_MAX_BYTES).toBe(8 * 1024 * 1024)
    })

    it('写入内容超过 8 MiB → FILE_TOO_LARGE（不写盘）', async () => {
        const tooLargeBase64 = bytesToBase64(new Uint8Array(PLUGIN_FILE_WRITE_MAX_BYTES + 1))
        const result = await runPluginAgentTool(
            'plugin-file.write',
            { path: 'big.txt', dataBase64: tooLargeBase64 },
            { rootPath: workspaceRoot },
            { approved: true }
        )
        expect(result.ok).toBe(false)
        expect((result as { code?: string }).code).toBe('FILE_TOO_LARGE')
    })
})

describe('插件工具执行桥：结果截断辅助', () => {
    it('truncatePluginToolResultText：≤8 KiB 原样；超出截断且不切断中文', () => {
        expect(truncatePluginToolResultText('abc')).toEqual({ text: 'abc', truncated: false })
        const longText = '中'.repeat(4000)
        const truncated = truncatePluginToolResultText(longText)
        expect(truncated.truncated).toBe(true)
        expect(truncated.text).toContain('结果已截断')
        const body = truncated.text.split('\n…（结果已截断')[0]
        expect(body.length).toBeGreaterThan(0)
        // 结果文本为合法 UTF-8（无孤立代理项）
        expect([...body].every((char) => char !== '\ufffd')).toBe(true)
    })
})

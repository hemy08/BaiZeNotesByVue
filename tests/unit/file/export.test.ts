import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest'
import path from 'path'
import os from 'os'
import { readFileSync, promises as fs } from 'fs'

// 导出元数据版本号来自 package.json（FUN-15）。测试动态读取当前版本，
// 避免每次发版升级后测试断言与实际版本不一致（1.3.3 → 1.3.5 曾因此失败）。
const PKG_VERSION = (
    JSON.parse(readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')) as {
        version: string
    }
).version

// CMP-30：导出提示经 tMain 读取词典（语言来自系统设置）。
// 测试固定中文词条并 mock 掉 config/system-setting，隔离 electron-store 等主进程存储依赖链。
vi.mock('../../../src/main/config/system-setting', () => ({
    getSystemSetting: () => ({ language: 'zh-CN' })
}))

// ============ electron mock ============
// export.ts 使用 dialog.showSaveDialog、BrowserWindow（ToPdf 新建隐藏窗口）与
// app.getAppPath/getVersion（FUN-15：导出元数据版本号从 package.json 读取）
const electronMocks = vi.hoisted(() => ({
    showSaveDialog: vi.fn(),
    mainSend: vi.fn(),
    printToPDF: vi.fn(),
    print: vi.fn(),
    loadURL: vi.fn(),
    close: vi.fn(),
    isDestroyed: vi.fn(),
    // P3-1：记录隐藏导出窗的构造参数与导航/开窗拦截器，便于断言安全基线
    windowOptions: [] as unknown[],
    webContentsOn: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    openPath: vi.fn(),
    tempPath: vi.fn()
}))

vi.mock('electron', () => {
    class MockBrowserWindow {
        webContents = {
            send: electronMocks.mainSend,
            printToPDF: electronMocks.printToPDF,
            print: electronMocks.print,
            on: electronMocks.webContentsOn,
            setWindowOpenHandler: electronMocks.setWindowOpenHandler
        }
        loadURL = electronMocks.loadURL
        close = electronMocks.close
        isDestroyed = electronMocks.isDestroyed

        constructor(options: unknown) {
            electronMocks.windowOptions.push(options)
        }
    }
    return {
        BrowserWindow: MockBrowserWindow,
        dialog: {
            showSaveDialog: electronMocks.showSaveDialog,
            showOpenDialog: vi.fn(),
            showMessageBoxSync: vi.fn()
        },
        shell: { showItemInFolder: vi.fn(), openPath: electronMocks.openPath },
        clipboard: { writeText: vi.fn() },
        // FUN-15：getAppPath 指向项目根目录，版本号从 package.json 动态读取
        app: {
            getAppPath: () => process.cwd(),
            getVersion: () => PKG_VERSION,
            getPath: electronMocks.tempPath
        }
    }
})

import { appState } from '../../../src/main/utils/app/app-state'
import { setThemeApiProvider } from '../../../src/main/utils/providers'
import {
    ToJson,
    ToXml,
    ToYaml,
    ToHtml,
    ToWord,
    ToPdf,
    ToEpub,
    ToSlidesHtml,
    PrintActiveFile,
    ExportToFile,
    getSupportedExportFormats,
    registerExportFormat
} from '../../../src/main/utils/file-utils/export'

let tmpDir = ''

beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baize-test-'))
})

afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
})

beforeEach(() => {
    vi.clearAllMocks()
    electronMocks.windowOptions.length = 0
    appState._resetForTesting()
    appState.mainWindow = {
        webContents: { send: electronMocks.mainSend }
    } as unknown as Electron.BrowserWindow
    electronMocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined })
    // FUN-15：ToPdf finally 中检查 isDestroyed，默认窗口存活
    electronMocks.isDestroyed.mockReturnValue(false)
    // C3：打印预览临时目录默认放到测试临时目录；默认窗口加载成功
    electronMocks.tempPath.mockReturnValue(tmpDir)
    electronMocks.openPath.mockResolvedValue('')
    electronMocks.loadURL.mockResolvedValue(undefined)
    electronMocks.print.mockImplementation(
        (_options: unknown, callback: (success: boolean, reason: string) => void) =>
            callback(true, '')
    )
})

describe('format registry', () => {
    it('should list default supported export formats', () => {
        // 必须放在注册自定义格式之前执行（文件内用例顺序执行）
        expect(getSupportedExportFormats()).toEqual([
            'word',
            'json',
            'xml',
            'yaml',
            'html',
            'pdf',
            'epub',
            'slides'
        ])
    })
})

describe('ToJson', () => {
    it('should write a real JSON file with content and metadata', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.json')
        await ToJson('# 导出内容', filePath)

        const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'))
        expect(parsed.content).toBe('# 导出内容')
        // FUN-15：版本号从 package.json 读取（动态，不硬编码）
        expect(parsed.metadata.version).toBe(PKG_VERSION)
        expect(parsed.metadata.type).toBe('markdown')
        expect(parsed.metadata.app).toBe('BaiZeNotes')
        expect(typeof parsed.metadata.exportedAt).toBe('string')
    })
})

describe('ToXml', () => {
    it('should write an XML file with CDATA content and metadata', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.xml')
        await ToXml('# 导出内容', filePath)

        const xml = await fs.readFile(filePath, 'utf8')
        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
        expect(xml).toContain('<![CDATA[# 导出内容]]>')
        expect(xml).toContain('<app>BaiZeNotes</app>')
        expect(xml).toContain('<type>markdown</type>')
    })

    it('should escape ]]> inside CDATA content (FUN-15)', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out-cdata.xml')
        // 正文包含 ]]> 时，CDATA 必须拆开，否则生成非法 XML
        await ToXml('a ]]> b', filePath)

        const xml = await fs.readFile(filePath, 'utf8')
        expect(xml).toContain('<![CDATA[a ]]]]><![CDATA[> b]]>')
    })
})

describe('ToYaml', () => {
    it('should write a YAML file with indented content block and metadata', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.yaml')
        await ToYaml('# 标题\n正文行', filePath)

        const yaml = await fs.readFile(filePath, 'utf8')
        expect(yaml).toContain('content: |')
        expect(yaml).toContain('  # 标题')
        expect(yaml).toContain('  正文行')
        expect(yaml).toContain('metadata:')
        expect(yaml).toContain('  app: BaiZeNotes')
    })
})

describe('ToHtml', () => {
    it('should render markdown to a complete HTML document', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.html')
        await ToHtml('# 标题\n\n正文段落', filePath)

        const html = await fs.readFile(filePath, 'utf8')
        expect(html).toContain('<!DOCTYPE html>')
        expect(html).toContain('<html lang="zh-CN">')
        expect(html).toContain('<h1>标题</h1>')
        expect(html).toContain('<p>正文段落</p>')
    })

    it('C4：主题 CSS、目录与工作区内本地图片应内联为自包含 HTML', async () => {
        const workspace = await fs.mkdtemp(path.join(tmpDir, 'workspace-'))
        const imagesDir = path.join(workspace, 'images')
        await fs.mkdir(imagesDir, { recursive: true })
        const imagePath = path.join(imagesDir, 'dot.png')
        // 1x1 PNG（固定字节，确保 MIME/Base64 断言稳定）
        await fs.writeFile(
            imagePath,
            Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lVn3WQAAAABJRU5ErkJggg==',
                'base64'
            )
        )
        const sourcePath = path.join(workspace, 'note.md')
        const filePath = path.join(workspace, 'out.html')
        appState.rootPath = workspace
        appState.currentActiveFile = {
            name: 'note.md',
            path: sourcePath,
            type: 'file',
            content: ''
        }
        await ToHtml('# 标题\n\n## 小节\n\n![点](images/dot.png)', filePath, {
            sourceFilePath: sourcePath,
            workspaceRoot: workspace
        })
        const html = await fs.readFile(filePath, 'utf8')
        expect(html).toContain('--export-accent')
        expect(html).toContain('class="export-toc"')
        expect(html).toContain('href="#section-2"')
        expect(html).toContain('data:image/png;base64,')
        expect(html).not.toContain('<script')
    })

    it('C4：工作区外的本地图片不读取/不内联', async () => {
        const workspace = await fs.mkdtemp(path.join(tmpDir, 'workspace-safe-'))
        const outside = await fs.mkdtemp(path.join(tmpDir, 'outside-'))
        const outsideImage = path.join(outside, 'secret.png')
        await fs.writeFile(outsideImage, Buffer.from('outside-image'))
        const sourcePath = path.join(workspace, 'note.md')
        const filePath = path.join(workspace, 'out.html')
        appState.rootPath = workspace
        appState.currentActiveFile = {
            name: 'note.md',
            path: sourcePath,
            type: 'file',
            content: ''
        }
        const outsideRelative = path.relative(workspace, outsideImage).replace(/\\/g, '/')
        await ToHtml(`![越界](${outsideRelative})`, filePath, {
            sourceFilePath: sourcePath,
            workspaceRoot: workspace
        })
        const html = await fs.readFile(filePath, 'utf8')
        expect(html).not.toContain('data:image/png;base64,')
    })

    it('C4：远程图片/不支持的图片扩展/纯文本无目录时不内联且不生成目录', async () => {
        const workspace = await fs.mkdtemp(path.join(tmpDir, 'workspace-misc-'))
        const filePath = path.join(workspace, 'out.html')
        const sourcePath = path.join(workspace, 'note.md')
        await fs.writeFile(path.join(workspace, 'not-image.txt'), 'text')
        appState.rootPath = workspace
        await ToHtml(
            '![远程](https://example.com/a.png)\n\n![文本](not-image.txt)\n\n普通段落',
            filePath,
            { sourceFilePath: sourcePath, workspaceRoot: workspace }
        )
        const html = await fs.readFile(filePath, 'utf8')
        expect(html).toContain('https://example.com/a.png')
        expect(html).not.toContain('data:image/')
        expect(html).not.toContain('class="export-toc"')
    })
})

describe('C1 ToEpub', () => {
    it('生成合法 EPUB3 zip：mimetype/container/opf/content/toc 齐全', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.epub')
        await ToEpub('# 电子书标题\n\n正文段落', filePath)
        const buffer = await fs.readFile(filePath)
        const JSZip = (await import('jszip')).default
        const zip = await JSZip.loadAsync(buffer)
        expect(zip.file('mimetype')).toBeTruthy()
        expect(await zip.file('mimetype')!.async('string')).toBe('application/epub+zip')
        expect(zip.file('META-INF/container.xml')).toBeTruthy()
        expect(zip.file('OEBPS/content.opf')).toBeTruthy()
        expect(zip.file('OEBPS/content.xhtml')).toBeTruthy()
        expect(zip.file('OEBPS/nav.xhtml')).toBeTruthy()
        const opf = await zip.file('OEBPS/content.opf')!.async('string')
        expect(opf).toContain('version="3.0"')
        const contentXhtml = await zip.file('OEBPS/content.xhtml')!.async('string')
        expect(contentXhtml).toContain('电子书标题')
    })

    it('EPUB 内联工作区内本地图片并写入 manifest', async () => {
        const workspace = await fs.mkdtemp(path.join(tmpDir, 'epub-workspace-'))
        const imagesDir = path.join(workspace, 'images')
        await fs.mkdir(imagesDir, { recursive: true })
        await fs.writeFile(
            path.join(imagesDir, 'dot.png'),
            Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lVn3WQAAAABJRU5ErkJggg==',
                'base64'
            )
        )
        const sourcePath = path.join(workspace, 'book.md')
        const filePath = path.join(workspace, 'book.epub')
        await ToEpub('# 图册\n\n![点](images/dot.png)', filePath, {
            sourceFilePath: sourcePath,
            workspaceRoot: workspace
        })
        const JSZip = (await import('jszip')).default
        const zip = await JSZip.loadAsync(await fs.readFile(filePath))
        expect(zip.file('OEBPS/images/image-1.png')).toBeTruthy()
        const contentXhtml = await zip.file('OEBPS/content.xhtml')!.async('string')
        expect(contentXhtml).toContain('images/image-1.png')
    })

    it('EPUB 跳过远程/工作区外/非图片资源，保留正文', async () => {
        const workspace = await fs.mkdtemp(path.join(tmpDir, 'epub-safe-'))
        const outside = await fs.mkdtemp(path.join(tmpDir, 'epub-outside-'))
        const outsideImage = path.join(outside, 'secret.png')
        await fs.writeFile(outsideImage, Buffer.from('secret'))
        await fs.writeFile(path.join(workspace, 'note.txt'), 'text')
        const sourcePath = path.join(workspace, 'book.md')
        const filePath = path.join(workspace, 'book.epub')
        const outsideRelative = path.relative(workspace, outsideImage).replace(/\\/g, '/')
        await ToEpub(
            `# 安全\n\n![远程](https://example.com/a.png)\n\n![越界](${outsideRelative})\n\n![文本](note.txt)`,
            filePath,
            { sourceFilePath: sourcePath, workspaceRoot: workspace }
        )
        const JSZip = (await import('jszip')).default
        const zip = await JSZip.loadAsync(await fs.readFile(filePath))
        expect(Object.keys(zip.files).some((name) => name.startsWith('OEBPS/images/'))).toBe(false)
        expect(await zip.file('OEBPS/content.xhtml')!.async('string')).toContain('安全')
    })

    it('无标题/无来源路径时使用安全兜底标题；主题读取异常回退默认色', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const epubPath = path.join(caseDir, 'plain.epub')
        const slidesPath = path.join(caseDir, 'plain.html')
        const htmlPath = path.join(caseDir, 'plain-out.html')
        await ToEpub('普通段落', epubPath)
        await ToSlidesHtml('普通段落', slidesPath)
        setThemeApiProvider({
            getCurrentThemeStyles: () => {
                throw new Error('theme unavailable')
            }
        })
        try {
            await ToHtml('普通段落', htmlPath)
        } finally {
            setThemeApiProvider(null)
        }
        expect(await fs.readFile(slidesPath, 'utf8')).toContain('普通段落')
        expect(await fs.readFile(htmlPath, 'utf8')).toContain('#764ba2')
    })
})

describe('E8 ToSlidesHtml', () => {
    it('按 --- 分页生成自包含幻灯片 HTML，含键盘导航与打印', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'slides.html')
        await ToSlidesHtml('# 第一页\n\n---\n\n## 第二页\n\n内容', filePath)
        const html = await fs.readFile(filePath, 'utf8')
        expect(html).toContain('class="slide active"')
        expect(html).toContain('data-index="1"')
        expect(html).toContain('<h2>第二页</h2>')
        expect(html).toContain('ArrowRight')
        expect(html).toContain('window.print()')
        expect(html).toContain('@media print')
    })

    it('代码围栏内的 --- 不拆页', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'slides-code.html')
        await ToSlidesHtml('# 一页\n\n```md\n---\n```', filePath)
        const html = await fs.readFile(filePath, 'utf8')
        expect(html).not.toContain('data-index="1"')
        expect(html).toContain('---')
    })
})

describe('ToWord', () => {
    it('should generate a real docx (zip) file via officegen', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.docx')
        await ToWord('# 大标题\n普通段落', filePath)

        const buf = await fs.readFile(filePath)
        expect(buf.length).toBeGreaterThan(100)
        // docx 本质是 zip 压缩包，以 PK 魔数开头
        expect(buf.subarray(0, 2).toString()).toBe('PK')
    })
})

describe('ToPdf', () => {
    it('should write the printToPDF output to the target file', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.pdf')
        electronMocks.printToPDF.mockResolvedValue(Buffer.from('FAKE-PDF-DATA'))
        electronMocks.loadURL.mockResolvedValue(undefined)

        await ToPdf('# 标题', filePath)

        expect(await fs.readFile(filePath, 'utf8')).toBe('FAKE-PDF-DATA')
        expect(electronMocks.loadURL).toHaveBeenCalledWith(
            expect.stringMatching(/^data:text\/html;charset=utf-8,/)
        )
        expect(electronMocks.close).toHaveBeenCalled()
    })

    it('should close the hidden window when PDF export fails (FUN-15/MEM-07)', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out-fail.pdf')
        // loadURL 抛错：无 try/finally 时隐藏窗口会泄漏
        electronMocks.loadURL.mockRejectedValue(new Error('load failed'))

        await expect(ToPdf('# 标题', filePath)).rejects.toThrow('load failed')
        expect(electronMocks.close).toHaveBeenCalled()
        expect(electronMocks.printToPDF).not.toHaveBeenCalled()
    })

    // P3-1（安全剩余项）：PDF 导出隐藏窗口与主窗口安全基线对齐
    it('should use a hardened hidden-window baseline (P3-1)', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out-hardened.pdf')
        electronMocks.printToPDF.mockResolvedValue(Buffer.from('FAKE-PDF-DATA'))
        electronMocks.loadURL.mockResolvedValue(undefined)

        await ToPdf('# 标题', filePath)

        expect(electronMocks.windowOptions).toHaveLength(1)
        const options = electronMocks.windowOptions[0] as {
            webPreferences?: Record<string, unknown>
        }
        // nodeIntegration/contextIsolation/sandbox/webSecurity 四项基线；隐藏窗不注入 preload
        expect(options.webPreferences).toMatchObject({
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true
        })
        expect(options.webPreferences?.preload).toBeUndefined()
    })

    it('should deny navigation/redirect/window.open in the hidden export window (P3-1)', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out-nav.pdf')
        electronMocks.printToPDF.mockResolvedValue(Buffer.from('FAKE-PDF-DATA'))
        electronMocks.loadURL.mockResolvedValue(undefined)

        await ToPdf('# 标题', filePath)

        const onCalls = electronMocks.webContentsOn.mock.calls as unknown[][]
        for (const eventName of ['will-navigate', 'will-redirect']) {
            const call = onCalls.find((item) => item[0] === eventName)
            expect(call, `应注册 ${eventName} 拦截器`).toBeDefined()
            const event = { preventDefault: vi.fn() }
            ;(call![1] as (e: { preventDefault: () => void }) => void)(event)
            expect(event.preventDefault).toHaveBeenCalled()
        }

        expect(electronMocks.setWindowOpenHandler).toHaveBeenCalledTimes(1)
        const openHandler = electronMocks.setWindowOpenHandler.mock.calls[0][0] as (details: {
            url: string
        }) => { action: string }
        expect(openHandler({ url: 'https://evil.example.com/' })).toEqual({ action: 'deny' })
        expect(openHandler({ url: 'file:///C:/Windows/win.ini' })).toEqual({ action: 'deny' })
    })
})

describe('C3 PrintActiveFile', () => {
    function seedPrintableFile(): void {
        appState.rootPath = tmpDir
        appState.currentActiveFile = {
            name: 'print.md',
            path: path.join(tmpDir, 'print.md'),
            type: 'file',
            content: '# 打印标题\n\n正文内容'
        }
    }

    it('print：应加载安全隐藏窗口并调用系统打印 API', async () => {
        seedPrintableFile()
        await PrintActiveFile('print')
        expect(electronMocks.loadURL).toHaveBeenCalledWith(
            expect.stringMatching(/^data:text\/html;charset=utf-8,/)
        )
        expect(electronMocks.print).toHaveBeenCalledWith(
            expect.objectContaining({ silent: false, printBackground: true }),
            expect.any(Function)
        )
        expect(electronMocks.close).toHaveBeenCalled()
    })

    it('preview：应生成临时 PDF 并交给系统默认阅读器打开', async () => {
        seedPrintableFile()
        electronMocks.printToPDF.mockResolvedValue(Buffer.from('PREVIEW-PDF'))
        await PrintActiveFile('preview')
        const previewCall = electronMocks.openPath.mock.calls[0][0] as string
        expect(previewCall).toMatch(/BaiZeNotes-print-preview-\d+\.pdf$/)
        expect(await fs.readFile(previewCall, 'utf8')).toBe('PREVIEW-PDF')
        expect(electronMocks.close).toHaveBeenCalled()
    })

    it('no content：不应创建隐藏窗口', async () => {
        await PrintActiveFile('print')
        expect(electronMocks.windowOptions).toHaveLength(0)
        expect(electronMocks.print).not.toHaveBeenCalled()
    })

    it('print 失败/取消回调：失败提示、取消不提示，并关闭窗口', async () => {
        seedPrintableFile()
        electronMocks.print.mockImplementation(
            (_options: unknown, callback: (success: boolean, reason: string) => void) =>
                callback(false, 'printer unavailable')
        )
        await PrintActiveFile('print')
        expect(electronMocks.mainSend).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'message',
            expect.objectContaining({ message: expect.stringContaining('打印失败') })
        )
        expect(electronMocks.close).toHaveBeenCalled()

        electronMocks.mainSend.mockClear()
        electronMocks.print.mockImplementation(
            (_options: unknown, callback: (success: boolean, reason: string) => void) =>
                callback(false, 'cancelled')
        )
        await PrintActiveFile('print')
        expect(electronMocks.mainSend).not.toHaveBeenCalled()
    })

    it('preview 打开失败：提示错误并关闭窗口', async () => {
        seedPrintableFile()
        electronMocks.printToPDF.mockResolvedValue(Buffer.from('PREVIEW-PDF'))
        electronMocks.openPath.mockResolvedValue('no pdf reader')
        await PrintActiveFile('preview')
        expect(electronMocks.mainSend).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'message',
            expect.objectContaining({ message: expect.stringContaining('打印失败') })
        )
        expect(electronMocks.close).toHaveBeenCalled()
    })
})

describe('ExportToFile', () => {
    it('should show error dialog when there is no content to export', async () => {
        await ExportToFile({} as Electron.BrowserWindow, 'json')
        expect(electronMocks.mainSend).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'message',
            // FUN-27：用户可见提示统一中文
            expect.objectContaining({ message: '当前没有可导出的内容' })
        )
        expect(electronMocks.showSaveDialog).not.toHaveBeenCalled()
    })

    it('should show error dialog for unsupported format', async () => {
        appState.currentActiveFile = { name: 'a.md', path: 'a.md', type: 'file', content: '# x' }
        await ExportToFile({} as Electron.BrowserWindow, 'pptx')
        expect(electronMocks.mainSend).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'message',
            expect.objectContaining({ message: '暂不支持导出为 pptx 格式' })
        )
    })

    it('should do nothing when the save dialog is canceled', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        appState.currentActiveFile = { name: 'a.md', path: 'a.md', type: 'file', content: '# x' }
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: true, filePath: undefined })

        await ExportToFile({} as Electron.BrowserWindow, 'json')

        expect(await fs.readdir(caseDir)).toEqual([])
        expect(electronMocks.mainSend).not.toHaveBeenCalled()
    })

    it('should export JSON successfully and show info dialog', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.json')
        appState.currentActiveFile = { name: 'a.md', path: 'a.md', type: 'file', content: '# 导出' }
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath })

        await ExportToFile({} as Electron.BrowserWindow, 'json')

        const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'))
        expect(parsed.content).toBe('# 导出')
        expect(electronMocks.mainSend).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'message',
            expect.objectContaining({ type: 'info', message: expect.stringContaining('导出成功') })
        )
    })

    it('should show error dialog when the exporter throws', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        appState.currentActiveFile = { name: 'a.md', path: 'a.md', type: 'file', content: '# x' }
        electronMocks.showSaveDialog.mockResolvedValue({
            canceled: false,
            filePath: path.join(caseDir, 'out.boom')
        })
        // 注册一个必然失败的导出器（registerExportFormat 为真实入口）
        registerExportFormat('boom', {
            name: 'Boom',
            extensions: ['boom'],
            defaultName: 'untitled.boom',
            exporter: async () => {
                throw new Error('boom failed')
            }
        })

        await ExportToFile({} as Electron.BrowserWindow, 'boom')

        expect(electronMocks.mainSend).toHaveBeenCalledWith(
            'baize:dialog:open-vue',
            'message',
            expect.objectContaining({ message: expect.stringContaining('导出文件失败') })
        )
    })
})

describe('custom format registration', () => {
    it('should allow registering a custom format and exporting through it', async () => {
        const caseDir = await fs.mkdtemp(path.join(tmpDir, 'case-'))
        const filePath = path.join(caseDir, 'out.custom')
        appState.currentActiveFile = {
            name: 'a.md',
            path: 'a.md',
            type: 'file',
            content: '# 自定义'
        }
        electronMocks.showSaveDialog.mockResolvedValue({ canceled: false, filePath })
        registerExportFormat('custom', {
            name: 'Custom',
            extensions: ['custom'],
            defaultName: 'untitled.custom',
            exporter: async (content, target) => {
                await fs.writeFile(target, `CUSTOM:${content}`, 'utf8')
            }
        })

        await ExportToFile({} as Electron.BrowserWindow, 'custom')

        expect(await fs.readFile(filePath, 'utf8')).toBe('CUSTOM:# 自定义')
    })
})

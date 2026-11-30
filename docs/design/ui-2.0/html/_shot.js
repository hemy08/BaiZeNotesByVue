/*
 * 白泽笔记 2.0 原型截图脚本（Playwright / Chromium）
 *
 * 用法：node docs/design/ui-2.0/html/_shot.js
 * 产物：docs/design/ui-2.0/html/screenshots/*.png（1440×1000，deviceScaleFactor 1）
 *
 * 说明：
 * - 默认使用 Playwright 自带的 Chromium；若本机 Playwright 版本与浏览器缓存不匹配，
 *   可用环境变量指定可执行文件：BAIZE_CHROME=<chrome.exe 绝对路径>。
 * - 脚本同时输出 16 屏 / 51 框 / 目录点击 / console 错误的自检数据，便于验收对账。
 */
const path = require('path')
const fs = require('fs')
const { chromium } = require('playwright')

const HTML = 'file:///' + path.resolve(__dirname, 'index.html').replace(/\\/g, '/')
const SHOTS = path.join(__dirname, 'screenshots')
const VIEWPORT = { width: 1440, height: 1000 }

const SHOT_LIST = [
    { file: '01-welcome.png', query: '?screen=S01', theme: 'light' },
    { file: '02-split.png', query: '?screen=S04', theme: 'light' },
    { file: '03-plugins.png', query: '?screen=S05', theme: 'light' },
    { file: '04-ai.png', query: '?screen=S07', theme: 'light' },
    { file: '05-command.png', query: '?screen=S12', theme: 'light' },
    { file: '06-settings-dark.png', query: '?dialog=system', theme: 'dark' },
    { file: '07-theme.png', query: '?screen=S16', theme: 'light' },
    { file: '08-empty.png', query: '?screen=S15', theme: 'light' },
    { file: '09-preview-light.png', query: '?screen=S03', theme: 'light' },
    { file: '10-edit-dark.png', query: '?screen=S02', theme: 'dark' },
    { file: '11-terminal-dark.png', query: '?screen=S09', theme: 'dark' },
    { file: '12-graph-light.png', query: '?screen=S11', theme: 'light' },
    { file: '13-plugin-tool.png', query: '?screen=S06', theme: 'light' },
    { file: '14-writing.png', query: '?screen=S14', theme: 'light' },
    { file: '15-search.png', query: '?screen=S13', theme: 'light' },
    { file: '16-pdf.png', query: '?screen=S10', theme: 'light' },
    { file: '17-llmwiki.png', query: '?screen=S08', theme: 'light' },
    { file: '18-icons.png', query: '?screen=S17', theme: 'light' },
    { file: '19-rail-icons.png', query: '?screen=S02', theme: 'light' },
    { file: '20-icons-dark-seal.png', query: '?screen=S17', theme: 'dark', seal: true },
    { file: 'dialogs-material.png', query: '?dialog=material', theme: 'light' },
    { file: 'dialogs-math.png', query: '?dialog=math', theme: 'light' },
    { file: 'dialogs-mermaid.png', query: '?dialog=mermaid', theme: 'light' },
    { file: 'dialogs-font.png', query: '?dialog=font', theme: 'light' },
    { file: 'dialogs-iconpicker.png', query: '?dialog=iconpicker', theme: 'light' },
    { file: 'dialogs-quicklink.png', query: '?dialog=quicklink', theme: 'light' }
]

async function launch() {
    if (process.env.BAIZE_CHROME) {
        return chromium.launch({ executablePath: process.env.BAIZE_CHROME })
    }
    try {
        return await chromium.launch()
    } catch (error) {
        console.error('CHROME_LAUNCH_FAILED', error.message)
        console.error('提示：用 BAIZE_CHROME=<chrome.exe 绝对路径> 指定本机 Chromium。')
        process.exit(1)
    }
}

async function applyTheme(page, theme) {
    await page.evaluate((t) => {
        document.documentElement.dataset.theme = t
        if (typeof state !== 'undefined') state.theme = t
        document.querySelectorAll('#themeSeg button').forEach((b) => {
            const on = b.dataset.themeVal === t
            b.classList.toggle('on', on)
            b.setAttribute('aria-checked', on ? 'true' : 'false')
        })
    }, theme)
}

;(async () => {
    fs.mkdirSync(SHOTS, { recursive: true })
    const browser = await launch()
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 })
    const page = await context.newPage()

    const consoleErrors = []
    page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') {
            consoleErrors.push('[' + m.type() + '] ' + m.text())
        }
    })
    page.on('pageerror', (e) => consoleErrors.push('[pageerror] ' + e.message))
    page.on('requestfailed', (r) => consoleErrors.push('[requestfailed] ' + r.url()))

    for (const shot of SHOT_LIST) {
        await page.goto(HTML + shot.query, { waitUntil: 'load' })
        await applyTheme(page, shot.theme)
        if (shot.seal) {
            await page.evaluate(() =>
                document.querySelector('#iconStyleSeg button[data-style="seal"]')?.click()
            )
        }
        await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => true) : true))
        await page.waitForTimeout(250)
        const target = path.join(SHOTS, shot.file)
        await page.screenshot({ path: target })
        console.log('SHOT ' + shot.file + ' ' + fs.statSync(target).size + ' bytes · ' + shot.theme)
    }

    await page.goto(HTML + '?screen=S01', { waitUntil: 'load' })
    const meta = await page.evaluate(() => ({
        screens: screens.length,
        dialogs: dialogs.length,
        navItems: document.querySelectorAll('.side-item').length,
        windowW: Math.round(document.querySelector('.window').getBoundingClientRect().width),
        windowH: Math.round(document.querySelector('.window').getBoundingClientRect().height)
    }))
    console.log('META ' + JSON.stringify(meta))

    const nav = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.side-item')].map((b) => ({
            id: b.dataset.id,
            type: b.dataset.type
        }))
        let ok = 0
        const bad = []
        for (const it of items) {
            const btn = document.querySelector(
                '.side-item[data-id="' + it.id + '"][data-type="' + it.type + '"]'
            )
            btn.click()
            const w = document.querySelector('.window')
            const h = document.querySelector('.page-head h1')
            if (w && h && w.getBoundingClientRect().height > 700) ok++
            else bad.push(it.id)
        }
        return { total: items.length, ok, bad }
    })
    console.log('NAV_CLICK ' + JSON.stringify(nav))
    console.log('CONSOLE_ERRORS ' + consoleErrors.length)
    if (consoleErrors.length) console.log(consoleErrors.slice(0, 10).join('\n'))

    await context.close()
    await browser.close()
    process.exit(consoleErrors.length ? 2 : 0)
})().catch((err) => {
    console.error('SHOT_FAILED', err)
    process.exit(1)
})

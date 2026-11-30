import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const ROOT = path.resolve(__dirname, '../../..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')

const SHELL = read('src/renderer/src/components/BaiZeNotes.vue')
const CSS = read('src/renderer/src/styles/ui-style.css')
const BASE = read('src/renderer/src/components/dialogs/BaseDialog.vue')
const TABS = read('src/renderer/src/components/Markdown/writing/DocumentTabs.vue')

describe('2.0 壳层度量（静态契约）', () => {
    it('标题栏 / 状态栏消费密度令牌，默认 32 / 24', () => {
        expect(SHELL).toContain('height: var(--ui-titlebar-shell-height, 30px)')
        expect(SHELL).toContain('height: var(--ui-statusbar-height, 24px)')
        expect(CSS).toMatch(/\[data-density='default'\][\s\S]*--ui-titlebar-shell-height: 32px/)
        expect(CSS).toMatch(/\[data-density='default'\][\s\S]*--ui-statusbar-height: 24px/)
    })

    it('标签栏 36 / 活动栏 40 / 工具条 40 / 面板头 32', () => {
        expect(TABS).toContain('height: var(--ui-tab-height, 36px)')
        expect(CSS).toContain('--ui-rail-width: 40px')
        expect(CSS).toContain('--ui-toolbar-height: 40px')
        expect(CSS).toContain('--ui-panel-header-height: 32px')
    })

    it('对话框 44 / 16 / 56；file-bar 1px', () => {
        expect(BASE).toContain('height: var(--ui-dialog-head-height, 44px)')
        expect(BASE).toContain('padding: 16px')
        expect(CSS).toContain('--ui-dialog-foot-height: 56px')
        expect(SHELL).toContain('height: var(--ui-hairline-width, 1px)')
    })
})

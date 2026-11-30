// @vitest-environment jsdom
/**
 * 结构优化第 2 批 2.1（H3）：由主进程 JSDOM/原生对话框迁移而来的 Vue 对话框组件测试。
 *
 * 覆盖 5 个新组件：
 * - RenameFileFolderDialog：原路径展示、空名称校验、确认/回车 emit、打开时重置；
 * - ConfirmDeleteDialog：删除确认文案、确认/取消 emit；
 * - ShortcutKeysDialog：快捷键分组/kbd 渲染、关闭 emit；
 * - UpdateLogDialog：更新日志区块/依赖表/i18n 渲染、关闭 emit；
 * - ReleaseNotesDialog：按 version prop 渲染对应发布说明、不存在版本降级文案；
 * - RELEASE_NOTES 数据（REL-16）：最新版本顺序、1.6.1 开发中 / 1.6.0 正式发布标注、中英词条键对称且非空。
 *
 * 说明：所有文案来自共享词典（dialogMain.* / common.* / mainMsg.*），
 * 测试固定 zh-CN 保证与迁移前主进程 HTML 对话框中文输出一致。
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'

import RenameFileFolderDialog from '@renderer/components/dialogs/simple/RenameFileFolderDialog.vue'
import ConfirmDeleteDialog from '@renderer/components/dialogs/simple/ConfirmDeleteDialog.vue'
import ShortcutKeysDialog from '@renderer/components/dialogs/help/ShortcutKeysDialog.vue'
import UpdateLogDialog from '@renderer/components/dialogs/help/UpdateLogDialog.vue'
import ReleaseNotesDialog from '@renderer/components/dialogs/help/ReleaseNotesDialog.vue'
import {
    RELEASE_NOTES,
    findReleaseNote
} from '@renderer/components/dialogs/help/release-notes-data'
import { setLocale } from '@renderer/common/i18n'
import { MESSAGES, type Locale } from '../../../../src/shared/i18n'

const dialogMountOptions = { global: { stubs: { teleport: true } } }

beforeEach(() => {
    setLocale('zh-CN')
})

afterEach(() => {
    document.body.innerHTML = ''
})

describe('RenameFileFolderDialog（原 JSDOM 重命名对话框）', () => {
    it('renders the old path and the new-name input', () => {
        const wrapper = mount(RenameFileFolderDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        expect(wrapper.find('.old-path').text()).toContain('C:/notes/a.md')
        expect(wrapper.find('.name-input').attributes('placeholder')).toBe('请输入新名称')
        expect(wrapper.text()).toContain('新名称：')
    })

    it('shows the empty-name tip instead of emitting when confirming an empty value', async () => {
        const wrapper = mount(RenameFileFolderDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        await wrapper.find('.btn-confirm').trigger('click')
        expect(wrapper.emitted('confirm')).toBeUndefined()
        expect(wrapper.find('.error-tip').classes()).toContain('visible')
        expect(wrapper.text()).toContain('新名称不能为空')
    })

    it('emits the trimmed new name on confirm', async () => {
        const wrapper = mount(RenameFileFolderDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        await wrapper.find('.name-input').setValue('  b  ')
        await wrapper.find('.btn-confirm').trigger('click')
        expect(wrapper.emitted('confirm')![0][0]).toBe('b')
    })

    it('emits on Enter and resets the input when reopened', async () => {
        const wrapper = mount(RenameFileFolderDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        await wrapper.find('.name-input').setValue('c')
        await wrapper.find('.name-input').trigger('keyup.enter')
        expect(wrapper.emitted('confirm')![0][0]).toBe('c')

        // 关闭再打开：输入框清空（与迁移前 JSDOM 每次打开重新输入一致）
        await wrapper.setProps({ visible: false })
        await wrapper.setProps({ visible: true })
        await flushPromises()
        expect((wrapper.find('.name-input').element as HTMLInputElement).value).toBe('')
    })

    it('emits close on cancel and on title-bar close', async () => {
        const wrapper = mount(RenameFileFolderDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
        await wrapper.find('.close-btn').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(2)
    })
})

describe('ConfirmDeleteDialog（原 electron 原生删除确认框）', () => {
    it('renders the deletion question with the target path', () => {
        const wrapper = mount(ConfirmDeleteDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        expect(wrapper.text()).toContain('确认')
        expect(wrapper.text()).toContain('确定要删除[C:/notes/a.md]吗？')
        expect(wrapper.find('.btn-danger').text()).toBe('是')
        expect(wrapper.find('.btn-cancel').text()).toBe('否')
    })

    it('emits confirm on yes and close on no', async () => {
        const wrapper = mount(ConfirmDeleteDialog, {
            ...dialogMountOptions,
            props: { visible: true, path: 'C:/notes/a.md', isFile: true }
        })
        await wrapper.find('.btn-danger').trigger('click')
        expect(wrapper.emitted('confirm')).toHaveLength(1)
        await wrapper.find('.btn-cancel').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

describe('ShortcutKeysDialog（原 JSDOM 快捷键说明）', () => {
    it('renders every shortcut group and key combination', () => {
        const wrapper = mount(ShortcutKeysDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const text = wrapper.text()
        for (const group of ['文件', '编辑', 'Markdown 格式', '视图']) {
            expect(text).toContain(group)
        }
        for (const key of ['Ctrl+N', 'Ctrl+O', 'Ctrl+S', 'Ctrl+Shift+R', 'F4', 'Ctrl+Z', 'F9']) {
            expect(wrapper.findAll('kbd').some((node) => node.text() === key)).toBe(true)
        }
        expect(text).toContain('新建文件 / 文件夹')
        expect(text).toContain('开发者工具')
        expect(wrapper.text()).toContain('以下为当前版本可用的快捷键')
    })

    it('emits close when the close button is clicked', async () => {
        const wrapper = mount(ShortcutKeysDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.btn-close').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

describe('UpdateLogDialog（原 JSDOM 更新日志）', () => {
    it('renders dependency upgrade groups, fixes and verification results', () => {
        const wrapper = mount(UpdateLogDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        const text = wrapper.text()
        expect(text).toContain('更新日志')
        expect(text).toContain('1.3.0 重大更新')
        expect(text).toContain('核心框架')
        expect(text).toContain('electron')
        expect(text).toContain('^43.0.0')
        expect(text).toContain('^43.8.10')
        expect(text).toContain('补丁')
        expect(text).toContain('移除')
        expect(text).toContain('代码适配修复')
        expect(text).toContain('验证结果')
        expect(text).toContain('TypeScript (main+preload): 0 错误')
        expect(text).toContain('白泽笔记 v1.3.0')
        // 4 个依赖分组各有一张表
        expect(wrapper.findAll('.upgrade-table')).toHaveLength(4)
    })

    it('emits close when the close button is clicked', async () => {
        const wrapper = mount(UpdateLogDialog, {
            ...dialogMountOptions,
            props: { visible: true }
        })
        await wrapper.find('.btn-close').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

describe('ReleaseNotesDialog（原 JSDOM 版本发布说明）', () => {
    it('renders the release note selected by the version prop (1.2.2)', () => {
        const wrapper = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.2.2' }
        })
        const text = wrapper.text()
        expect(text).toContain('v1.2.2')
        expect(text).toContain('Electron 43 重大升级')
        expect(text).toContain('发布日期：2026-08-22')
        expect(text).toContain('Electron 38 → 43')
        expect(text).toContain('新功能')
        expect(text).toContain('问题修复')
        expect(text).toContain('优化改进')
        expect(text).toContain('技术栈')
        expect(text).toContain('白泽笔记 v1.2.2 · 2026-08-22')
    })

    it('renders the newest release note (1.3.5) with its features', () => {
        const wrapper = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.3.5' }
        })
        const text = wrapper.text()
        expect(text).toContain('1.3.5 菜鸟常用工具插件集成')
        expect(text).toContain('编解码：Base64 / URL / HTML 实体')
        expect(text).toContain('新增 154 个单元测试用例')
    })

    // REL-16：1.6.1 开发中（最新发布版本为 1.6.0），两个版本都必须能打开并展示对应状态与内容。
    it('renders the newest release notes (1.6.1 in development / 1.6.0 released, REL-16)', () => {
        const wrapper161 = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.6.1' }
        })
        const text161 = wrapper161.text()
        expect(text161).toContain('v1.6.1')
        expect(text161).toContain('1.6.1 主题可辨识与主题精简')
        expect(text161).toContain('发布日期：开发中')
        expect(text161).toContain('暖沙纸感')
        // 1.6.1 主题精简：新增四套并删除/合并八套重叠主题，最终保留 26 套
        expect(text161).toContain('保留 26 套')
        expect(text161).toContain('回退默认主题「白泽紫韵」')
        expect(wrapper161.find('.not-found').exists()).toBe(false)

        const wrapper = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.6.0' }
        })
        const text = wrapper.text()
        expect(text).toContain('v1.6.0')
        expect(text).toContain('1.6.0 工程结构治理与发布文档收尾')
        expect(text).toContain('发布日期：2026-11-30')
        expect(text).toContain('目录结构治理')
        expect(text).toContain('白泽笔记 v1.6.0 · 2026-11-30')
        expect(wrapper.find('.not-found').exists()).toBe(false)
    })

    it('renders the 1.5.8 / 1.5.7 release notes (REL-16)', () => {
        const wrapper158 = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.5.8' }
        })
        expect(wrapper158.text()).toContain('1.5.8 AI 助手能力进化')
        expect(wrapper158.text()).toContain('发布日期：2026-11-29')

        const wrapper157 = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.5.7' }
        })
        expect(wrapper157.text()).toContain('1.5.7 LLM Wiki 工作模式与工作台升级')
        expect(wrapper157.text()).toContain('发布日期：2026-11-29')
    })

    it('falls back to the not-found text for an unknown version', () => {
        const wrapper = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '9.9.9' }
        })
        expect(wrapper.text()).toContain('未找到版本 9.9.9 的发布说明')
        expect(wrapper.find('.section').exists()).toBe(false)
    })

    it('updates content when the version prop changes while open', async () => {
        const wrapper = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.2.2' }
        })
        expect(wrapper.text()).toContain('Electron 43 重大升级')
        await wrapper.setProps({ version: '1.3.5' })
        await nextTick()
        expect(wrapper.text()).toContain('1.3.5 菜鸟常用工具插件集成')
    })

    it('emits close when the close button is clicked', async () => {
        const wrapper = mount(ReleaseNotesDialog, {
            ...dialogMountOptions,
            props: { visible: true, version: '1.0.0' }
        })
        await wrapper.find('.btn-close').trigger('click')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

// ==================== REL-16：应用内发布说明数据 ↔ 双语词典契约 ====================

/** 词典子树类型（扁平化前的可索引对象） */
type Dict = { [key: string]: string | Dict }

/** 新增版本的词条分组（顺序与发布说明提炼口径一致） */
const NEW_VERSIONS = ['1.6.1', '1.6.0', '1.5.8'] as const
const NEW_VERSION_KEYS = ['v161', 'v160', 'v158'] as const

/** 按点分路径取叶子字符串（不存在 / 非字符串返回 undefined） */
function resolveLeaf(node: unknown, parts: string[]): string | undefined {
    let current: unknown = node
    for (const part of parts) {
        if (current === null || typeof current !== 'object') return undefined
        current = (current as Record<string, unknown>)[part]
    }
    return typeof current === 'string' ? current : undefined
}

/** 递归收集叶子键（相对 releaseNotes.<版本 key> 的路径） */
function collectLeafKeys(node: Dict, prefix = ''): string[] {
    const keys: string[] = []
    for (const [key, value] of Object.entries(node)) {
        const path = prefix ? `${prefix}.${key}` : key
        if (typeof value === 'string') keys.push(path)
        else keys.push(...collectLeafKeys(value, path))
    }
    return keys.sort()
}

/** 取某语言词典中 releaseNotes.<版本 key> 子树 */
function releaseNoteNode(locale: Locale, versionKey: string): Dict {
    const dialogMain = (MESSAGES[locale] as unknown as Dict).dialogMain as Dict
    const releaseNotes = dialogMain.releaseNotes as Dict
    return releaseNotes[versionKey] as Dict
}

/** 单个版本引用的全部词条后缀（highlights / features / improvements / fixes） */
function noteSuffixes(note: (typeof RELEASE_NOTES)[number]): string[] {
    return [
        ...note.highlightKeys,
        ...(note.featureKeys ?? []),
        ...(note.improvementKeys ?? []),
        ...(note.fixKeys ?? [])
    ]
}

describe('RELEASE_NOTES 应用内发布说明数据（REL-16）', () => {
    it('最新三个版本按 1.6.1 / 1.6.0 / 1.5.8 排列（最新在前）', () => {
        expect(RELEASE_NOTES.slice(0, 3).map((note) => note.version)).toEqual([...NEW_VERSIONS])
        expect(RELEASE_NOTES.slice(0, 3).map((note) => note.key)).toEqual([...NEW_VERSION_KEYS])
    })

    it('1.6.1 开发中、1.6.0 已发布（2026-11-30）：日期与首条亮点与发布状态一致', () => {
        // 1.6.1 仍处开发中：日期为「开发中」，首条亮点为主题可辨识，不写已发布事实。
        const note161 = findReleaseNote('1.6.1')!
        expect(note161.date).toBe('开发中')
        const firstHighlightZh161 = resolveLeaf(MESSAGES['zh-CN'], [
            'dialogMain',
            'releaseNotes',
            note161.key,
            ...note161.highlightKeys[0].split('.')
        ])
        expect(firstHighlightZh161).toContain('浅色主题')
        expect(firstHighlightZh161).toContain('可辨识')
        expect(firstHighlightZh161).not.toContain('已发布')
        expect(note161.techStack).toHaveLength(6)

        // 1.6.0 已发布（2026-11-30），保留正式发布日期与定稿内容。
        const note = findReleaseNote('1.6.0')!
        expect(note).toBeDefined()
        expect(note.date).toBe('2026-11-30')
        // 首条 highlight 必须描述正式发布内容（目录结构治理），不再是「开发中」占位。
        const firstHighlightZh = resolveLeaf(MESSAGES['zh-CN'], [
            'dialogMain',
            'releaseNotes',
            note.key,
            ...note.highlightKeys[0].split('.')
        ])
        expect(firstHighlightZh).toContain('目录结构治理')
        expect(firstHighlightZh).not.toContain('开发中')
        // 已发布版本回填技术栈定稿信息（与 1.5.8 同口径）。
        expect(note.techStack).toHaveLength(6)
    })

    it('新增三个版本各含 4 highlights / 4 features / 4 improvements / 2 fixes', () => {
        for (const version of NEW_VERSIONS) {
            const note = findReleaseNote(version)!
            expect(note, `应登记版本 ${version}`).toBeDefined()
            expect(note.highlightKeys, `${version} highlights`).toHaveLength(4)
            expect(note.featureKeys, `${version} features`).toHaveLength(4)
            expect(note.improvementKeys, `${version} improvements`).toHaveLength(4)
            expect(note.fixKeys, `${version} fixes`).toHaveLength(2)
        }
    })

    it('全量版本引用的词条后缀在 zh-CN / en-US 词典均存在且非空', () => {
        const missing: string[] = []
        for (const note of RELEASE_NOTES) {
            for (const suffix of noteSuffixes(note)) {
                const parts = ['dialogMain', 'releaseNotes', note.key, ...suffix.split('.')]
                for (const locale of ['zh-CN', 'en-US'] as const) {
                    const value = resolveLeaf(MESSAGES[locale], parts)
                    if (typeof value !== 'string' || value.trim() === '') {
                        missing.push(`${locale} dialogMain.releaseNotes.${note.key}.${suffix}`)
                    }
                }
            }
        }
        expect(missing).toEqual([])
    })

    it('新增版本的中英词条叶子键集合完全对称（I18N-02）', () => {
        const diffs: string[] = []
        for (const key of NEW_VERSION_KEYS) {
            const zhKeys = collectLeafKeys(releaseNoteNode('zh-CN', key))
            const enKeys = collectLeafKeys(releaseNoteNode('en-US', key))
            if (zhKeys.join('|') !== enKeys.join('|')) {
                diffs.push(`${key}: zh ${zhKeys.length} 键 != en ${enKeys.length} 键`)
            }
        }
        expect(diffs).toEqual([])
    })

    it('findReleaseNote 命中已登记版本、未登记版本返回 undefined', () => {
        expect(findReleaseNote('1.6.1')?.key).toBe('v161')
        expect(findReleaseNote('1.6.0')?.key).toBe('v160')
        expect(findReleaseNote('1.5.8')?.key).toBe('v158')
        expect(findReleaseNote('1.5.7')?.key).toBe('v157')
        expect(findReleaseNote('1.5.6')?.key).toBe('v156')
        expect(findReleaseNote('9.9.9')).toBeUndefined()
    })
})

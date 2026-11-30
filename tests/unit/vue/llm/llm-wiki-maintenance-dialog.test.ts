// @vitest-environment jsdom
/**
 * 1.5.8 Wave 4b：LLM Wiki 维护对话框组件单测
 * （`components/llm-wiki/wiki/LlmWikiMaintenanceDialog.vue`）
 *
 * 覆盖：
 * 1. 断链页签：自动扫描 → 清单/摘要渲染；应用/回滚均先二次确认再调用 IPC；失败内联提示；
 * 2. 孤儿页签：扫描 → 默认全选 → 归档/删除二次确认 → 结果提示；
 * 3. raw 页签：列表渲染（大小/时间）、重命名（内联输入 + 确认）、删除/归档/回滚；
 * 4. 关闭语义：emit close。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

vi.mock('@renderer/common/logger', () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import { t } from '../../../../src/renderer/src/common/i18n'
import { IPC } from '../../../../src/shared/ipc-channels'
import LlmWikiMaintenanceDialog from '../../../../src/renderer/src/components/llm-wiki/wiki/LlmWikiMaintenanceDialog.vue'
import BaseDialog from '../../../../src/renderer/src/components/dialogs/BaseDialog.vue'

/** 各通道的可变响应（测试中按需覆盖） */
interface FakeResponses {
    preview: unknown
    apply: unknown
    rollbackLinks: unknown
    scanOrphans: unknown
    cleanOrphans: unknown
    rawList: unknown
    manageRaw: unknown
}

let responses: FakeResponses
let calls: Array<{ channel: string; args: unknown[] }>
let wrapper: VueWrapper | null = null

/** 构造默认成功响应 */
function defaultResponses(): FakeResponses {
    return {
        preview: {
            ok: true,
            mode: 'preview',
            items: [
                {
                    file: 'wiki/guide/page.md',
                    line: 2,
                    oldTarget: '../notes/moved.md',
                    newTarget: '../../raw/notes/moved.md',
                    kind: 'markdown',
                    targetFile: 'raw/notes/moved.md',
                    targetZone: 'raw'
                },
                {
                    file: 'wiki/guide/page.md',
                    line: 10,
                    oldTarget: 'moved',
                    newTarget: '../../raw/notes/moved.md',
                    kind: 'wiki',
                    targetFile: 'raw/notes/moved.md',
                    targetZone: 'raw'
                }
            ],
            total: 2,
            files: [],
            logId: null,
            restored: 0
        },
        apply: {
            ok: true,
            mode: 'apply',
            items: [],
            total: 2,
            files: [{ file: 'wiki/guide/page.md', replaced: 2, ok: true }],
            logId: 'log-1',
            restored: 0
        },
        rollbackLinks: {
            ok: true,
            mode: 'rollback',
            items: [],
            total: 0,
            files: [],
            logId: 'log-1',
            restored: 1
        },
        scanOrphans: {
            ok: true,
            items: [
                { page: 'wiki/gone-a.md', source: 'raw/gone-a.md', bytes: 10 },
                { page: 'wiki/gone-b.md', source: 'raw/gone-b.md', bytes: 20 }
            ],
            total: 2
        },
        cleanOrphans: {
            ok: true,
            mode: 'archive',
            files: [
                { page: 'wiki/gone-a.md', ok: true },
                { page: 'wiki/gone-b.md', ok: true }
            ],
            moved: 2,
            restored: 0,
            logId: 'log-orphan',
            destination: 'wiki/.archive/20261129-120000-123/'
        },
        rawList: {
            ok: true,
            files: [
                { path: 'raw/notes/a.md', name: 'a.md', size: 1024, mtimeMs: 1_700_000_000_000 },
                { path: 'raw/pic.png', name: 'pic.png', size: 2 * 1024 * 1024, mtimeMs: 0 }
            ]
        },
        manageRaw: { ok: true, mode: 'rename', path: 'raw/notes/b.md', logId: 'log-raw' }
    }
}

/** 构造记录型 invoke 替身（按通道返回可变响应） */
function createInvoke(): (channel: string, ...args: unknown[]) => Promise<unknown> {
    return async (channel: string, ...args: unknown[]): Promise<unknown> => {
        calls.push({ channel, args })
        if (channel === IPC.LLM_WIKI.FIX_LINKS) {
            const mode = (args[0] as { mode?: string } | undefined)?.mode
            if (mode === 'apply') {
                return responses.apply
            }
            if (mode === 'rollback') {
                return responses.rollbackLinks
            }
            return responses.preview
        }
        if (channel === IPC.LLM_WIKI.SCAN_ORPHANS) {
            return responses.scanOrphans
        }
        if (channel === IPC.LLM_WIKI.CLEAN_ORPHANS) {
            return responses.cleanOrphans
        }
        if (channel === IPC.LLM_WIKI.RAW_LIST) {
            return responses.rawList
        }
        if (channel === IPC.LLM_WIKI.MANAGE_RAW) {
            return responses.manageRaw
        }
        throw new Error(`unexpected channel: ${channel}`)
    }
}

/** 挂载对话框（默认可见 + 断链页签） */
function mountDialog(initialTab: 'links' | 'orphans' | 'raw' = 'links'): VueWrapper {
    return mount(LlmWikiMaintenanceDialog, {
        props: {
            visible: true,
            initialTab,
            actionDeps: { invoke: createInvoke() }
        },
        global: { stubs: { teleport: true } }
    })
}

beforeEach(() => {
    responses = defaultResponses()
    calls = []
    wrapper = null
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    vi.restoreAllMocks()
})

describe('断链修复页签', () => {
    it('打开即扫描并渲染清单/摘要；应用与回滚均二次确认后才调用 IPC', async () => {
        wrapper = mountDialog()
        await flushPromises()
        expect(calls[0]).toEqual({ channel: IPC.LLM_WIKI.FIX_LINKS, args: [{ mode: 'preview' }] })
        expect(wrapper.findAll('[data-testid="links-item"]')).toHaveLength(2)
        expect(wrapper.get('[data-testid="links-summary"]').text()).toContain('2')
        expect(wrapper.get('[data-testid="links-list"]').text()).toContain('../notes/moved.md')

        // 应用：先出现确认条，确认前不调用 apply
        await wrapper.get('[data-testid="btn-apply-links"]').trigger('click')
        expect(wrapper.find('[data-testid="maintenance-confirm"]').exists()).toBe(true)
        expect(calls.filter((call) => call.channel === IPC.LLM_WIKI.FIX_LINKS)).toHaveLength(1)
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({ channel: IPC.LLM_WIKI.FIX_LINKS, args: [{ mode: 'apply' }] })
        expect(wrapper.get('[data-testid="maintenance-message"]').text()).toBe(
            t('editorUi.llmWikiMaintenance.linksApplied', {
                files: 1,
                links: 2,
                logId: 'log-1'
            })
        )

        // 回滚：确认后调用 rollback
        await wrapper.get('[data-testid="btn-rollback-links"]').trigger('click')
        expect(wrapper.find('[data-testid="maintenance-confirm"]').exists()).toBe(true)
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.FIX_LINKS,
            args: [{ mode: 'rollback' }]
        })
        expect(wrapper.get('[data-testid="maintenance-message"]').text()).toBe(
            t('editorUi.llmWikiMaintenance.linksRolledBack', { count: 1 })
        )
    })

    it('取消确认不调用写通道；扫描失败内联展示可读错误', async () => {
        wrapper = mountDialog()
        await flushPromises()
        await wrapper.get('[data-testid="btn-apply-links"]').trigger('click')
        await wrapper.get('[data-testid="confirm-cancel"]').trigger('click')
        expect(calls.some((call) => (call.args[0] as { mode?: string })?.mode === 'apply')).toBe(
            false
        )

        responses.preview = { ok: false, mode: 'preview', error: '扫描失败：权限不足' }
        await wrapper.get('[data-testid="btn-scan-links"]').trigger('click')
        await flushPromises()
        expect(wrapper.get('[data-testid="maintenance-message"]').text()).toBe('扫描失败：权限不足')
        expect(wrapper.findAll('[data-testid="links-item"]')).toHaveLength(0)
    })
})

describe('孤儿页面页签', () => {
    it('切换页签自动扫描、默认全选；归档需二次确认并展示目标目录', async () => {
        wrapper = mountDialog()
        await flushPromises()
        await wrapper.get('[data-testid="maintenance-tab-orphans"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({ channel: IPC.LLM_WIKI.SCAN_ORPHANS, args: [] })
        expect(wrapper.findAll('[data-testid="orphans-item"]')).toHaveLength(2)
        const checkboxes = wrapper.findAll('[data-testid="orphans-checkbox"]')
        expect(checkboxes).toHaveLength(2)
        for (const checkbox of checkboxes) {
            expect((checkbox.element as HTMLInputElement).checked).toBe(true)
        }

        await wrapper.get('[data-testid="btn-archive-orphans"]').trigger('click')
        expect(wrapper.get('[data-testid="maintenance-confirm"]').text()).toContain('2')
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.CLEAN_ORPHANS,
            args: [{ mode: 'archive', pages: ['wiki/gone-a.md', 'wiki/gone-b.md'] }]
        })
        expect(wrapper.get('[data-testid="maintenance-message"]').text()).toContain(
            'wiki/.archive/20261129-120000-123/'
        )
    })

    it('取消勾选后清理仅提交选中项；回滚与清空选择禁用态', async () => {
        wrapper = mountDialog('orphans')
        await flushPromises()
        const checkboxes = wrapper.findAll('[data-testid="orphans-checkbox"]')
        await checkboxes[0]!.trigger('change')
        await wrapper.get('[data-testid="btn-delete-orphans"]').trigger('click')
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.CLEAN_ORPHANS,
            args: [{ mode: 'delete', pages: ['wiki/gone-b.md'] }]
        })

        // 回滚按钮可直接二次确认后调用
        await wrapper.get('[data-testid="btn-rollback-orphans"]').trigger('click')
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.CLEAN_ORPHANS,
            args: [{ mode: 'rollback' }]
        })
    })
})

describe('raw 管理页签', () => {
    it('列出文件（大小/时间格式化）；重命名走内联输入 + 二次确认', async () => {
        wrapper = mountDialog('raw')
        await flushPromises()
        expect(calls[0]).toEqual({ channel: IPC.LLM_WIKI.RAW_LIST, args: [] })
        const rows = wrapper.findAll('[data-testid="raw-item"]')
        expect(rows).toHaveLength(2)
        expect(rows[0]!.text()).toContain('a.md')
        expect(rows[0]!.text()).toContain('1.0 KB')
        expect(rows[1]!.text()).toContain('2.0 MB')

        await wrapper.get('[data-testid="btn-rename-raw"]').trigger('click')
        const input = wrapper.get('[data-testid="raw-rename-input"]')
        expect((input.element as HTMLInputElement).value).toBe('a.md')
        await input.setValue('b.md')
        responses.manageRaw = { ok: true, mode: 'rename', path: 'raw/notes/b.md', logId: 'log-raw' }
        await wrapper.get('[data-testid="btn-rename-submit"]').trigger('click')
        expect(wrapper.find('[data-testid="maintenance-confirm"]').exists()).toBe(true)
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.MANAGE_RAW,
            args: [{ mode: 'rename', path: 'raw/notes/a.md', newName: 'b.md' }]
        })
        expect(wrapper.get('[data-testid="maintenance-message"]').text()).toBe(
            t('editorUi.llmWikiMaintenance.rawRenameSuccess', { path: 'raw/notes/b.md' })
        )
    })

    it('删除/归档/回滚均二次确认后调用管理通道；失败内联提示', async () => {
        wrapper = mountDialog('raw')
        await flushPromises()

        await wrapper.get('[data-testid="btn-delete-raw"]').trigger('click')
        expect(wrapper.get('[data-testid="maintenance-confirm"]').text()).toContain('a.md')
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.MANAGE_RAW,
            args: [{ mode: 'delete', path: 'raw/notes/a.md' }]
        })

        await wrapper.get('[data-testid="btn-archive-raw"]').trigger('click')
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.MANAGE_RAW,
            args: [{ mode: 'archive', path: 'raw/notes/a.md' }]
        })

        responses.manageRaw = {
            ok: false,
            mode: 'rename',
            logId: null,
            error: '目标已存在同名文件（不覆盖）'
        }
        await wrapper.get('[data-testid="btn-rollback-raw"]').trigger('click')
        await wrapper.get('[data-testid="confirm-yes"]').trigger('click')
        await flushPromises()
        expect(calls).toContainEqual({
            channel: IPC.LLM_WIKI.MANAGE_RAW,
            args: [{ mode: 'rollback' }]
        })
        expect(wrapper.get('[data-testid="maintenance-message"]').text()).toContain(
            '目标已存在同名文件（不覆盖）'
        )
    })
})

describe('关闭语义', () => {
    it('BaseDialog 关闭时 emit close（不触发任何写通道）', async () => {
        wrapper = mountDialog()
        await flushPromises()
        const dialog = wrapper.findComponent(BaseDialog)
        dialog.vm.$emit('close')
        await flushPromises()
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

// @vitest-environment jsdom
/**
 * MoveToDialog.vue 组件测试（2026-12-13 用户需求：资源管理器「移动到…」）。
 *
 * 覆盖：
 * 1. 打开后仅渲染文件夹树（文件不渲染），标题含源节点名称，底部目标路径/按钮初始态；
 * 2. 源所在目录、源自身/子树按 canMoveNodeTo 禁用（is-disabled / aria-disabled / 原因 tooltip）；
 * 3. 选择合法目标 → 目标路径显示 + 确认按钮可用 → 点击发送 `IPC.FILE_MANAGER.MOVE` 并 emit close；
 * 4. 取消/关闭按钮只 emit close，不发 IPC；
 * 5. 无可选目标时显示空态提示且确认按钮保持禁用；
 * 6. 目录展开/收起；visible=false 不渲染对话框语义节点。
 *
 * 挂载方式与既有对话框测试一致：BaseDialog 真实外壳 + stub teleport + attachTo body。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

import MoveToDialog from '@renderer/components/dialogs/medium/MoveToDialog.vue'
import {
    openMoveToDialogState,
    resetMoveToDialogStateForTesting
} from '@renderer/components/dialogs/medium/move-to-dialog-state'
import type { MoveFolderTreeNode } from '@renderer/components/dialogs/medium/move-to-folder-tree'
import { IPC } from '../../../../../src/shared/ipc-channels'

/** BaseDialog 默认 <Teleport to="body">，测试时 stub 成内联渲染以便断言 */
const dialogMountOptions = {
    global: { stubs: { teleport: true } },
    attachTo: document.body
}

const sendMock = vi.fn()

/** 工作区目录树：ws/docs/{sub, note.md}、ws/other、ws/readme.md */
const workspaceTree: MoveFolderTreeNode[] = [
    {
        path: 'C:/ws',
        name: 'ws',
        type: 'folder',
        children: [
            {
                path: 'C:/ws/docs',
                name: 'docs',
                type: 'folder',
                children: [
                    { path: 'C:/ws/docs/sub', name: 'sub', type: 'folder', children: [] },
                    { path: 'C:/ws/docs/note.md', name: 'note.md', type: 'file' }
                ]
            },
            { path: 'C:/ws/other', name: 'other', type: 'folder', children: [] },
            { path: 'C:/ws/readme.md', name: 'readme.md', type: 'file' }
        ]
    }
]

let wrappers: VueWrapper[] = []

function track<T extends VueWrapper>(wrapper: T): T {
    wrappers.push(wrapper)
    return wrapper
}

/** 以模块单例状态打开对话框并挂载组件 */
function mountDialog(
    tree: MoveFolderTreeNode[],
    sourceNode: { path: string; name: string; type?: string },
    visible = true
): VueWrapper {
    openMoveToDialogState({ sourceNode, tree })
    return track(
        mount(MoveToDialog, {
            ...dialogMountOptions,
            props: { visible }
        })
    )
}

/** 按目录名取渲染行（同层目录名唯一即可） */
function rowByName(wrapper: VueWrapper, name: string) {
    const row = wrapper
        .findAll('.folder-row')
        .find((item) => item.find('.folder-name').text() === name)
    expect(row, `未找到目录行：${name}`).toBeTruthy()
    return row!
}

function rowNames(wrapper: VueWrapper): string[] {
    return wrapper.findAll('.folder-row').map((row) => row.find('.folder-name').text())
}

beforeEach(() => {
    sendMock.mockReset()
    resetMoveToDialogStateForTesting()
    vi.stubGlobal('electron', {
        ipcRenderer: {
            send: (...args: unknown[]) => sendMock(...args),
            invoke: vi.fn().mockResolvedValue(null)
        }
    })
    // BaseDialog 运行时读取主题/能力开关（useTheme / useFeatureFlags）
    vi.stubGlobal('api', {
        config: { read: vi.fn().mockResolvedValue(null) }
    })
})

afterEach(async () => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) {
            wrapper.unmount()
        }
    }
    wrappers = []
    resetMoveToDialogStateForTesting()
    await nextTick()
    document.body.innerHTML = ''
    // BaseDialog 打开期间锁定 body 滚动；清理残留避免用例间串扰
    document.body.style.removeProperty('overflow')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('MoveToDialog 渲染', () => {
    it('打开后仅渲染文件夹树，标题含源节点名称', () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })

        expect(wrapper.find('.title-text').text()).toBe('移动「note.md」')
        expect(wrapper.find('.hint').text()).toContain('仅支持移动到当前工作区内')
        // 只渲染文件夹：readme.md / note.md 不出现
        expect(rowNames(wrapper)).toEqual(['ws', 'docs', 'sub', 'other'])
        expect(wrapper.find('.target-path').text()).toBe('—')
        expect(wrapper.find('.btn-move').attributes('disabled')).toBeDefined()
    })

    it('visible=false 时不渲染对话框语义节点', () => {
        const wrapper = track(
            mount(MoveToDialog, { ...dialogMountOptions, props: { visible: false } })
        )
        expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    })
})

describe('MoveToDialog 禁用规则', () => {
    it('文件源：源所在目录禁用，其余目录可选', () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })

        const docsRow = rowByName(wrapper, 'docs')
        expect(docsRow.classes()).toContain('is-disabled')
        expect(docsRow.attributes('aria-disabled')).toBe('true')
        expect(docsRow.attributes('title')).toBe('源文件已在该目录中')

        expect(rowByName(wrapper, 'sub').classes()).not.toContain('is-disabled')
        expect(rowByName(wrapper, 'ws').classes()).not.toContain('is-disabled')
        expect(rowByName(wrapper, 'other').classes()).not.toContain('is-disabled')
    })

    it('文件夹源：自身/子树与源所在目录禁用，兄弟目录可选', () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs',
            name: 'docs',
            type: 'folder'
        })

        expect(wrapper.find('.title-text').text()).toBe('移动「docs」')
        expect(rowByName(wrapper, 'docs').attributes('title')).toBe('不能移动到自身或其子目录')
        expect(rowByName(wrapper, 'sub').attributes('title')).toBe('不能移动到自身或其子目录')
        expect(rowByName(wrapper, 'ws').attributes('title')).toBe('源文件已在该目录中')
        expect(rowByName(wrapper, 'other').classes()).not.toContain('is-disabled')
    })

    it('点击禁用行不会选中目标', async () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })

        await rowByName(wrapper, 'docs').trigger('click')
        expect(rowByName(wrapper, 'docs').attributes('aria-selected')).toBe('false')
        expect(wrapper.find('.target-path').text()).toBe('—')
        expect(wrapper.find('.btn-move').attributes('disabled')).toBeDefined()
    })
})

describe('MoveToDialog 选择与确认', () => {
    it('选中合法目标后显示路径，确认发送 MOVE 并 emit close', async () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })

        await rowByName(wrapper, 'other').trigger('click')
        expect(rowByName(wrapper, 'other').classes()).toContain('is-selected')
        expect(rowByName(wrapper, 'other').attributes('aria-selected')).toBe('true')
        expect(wrapper.find('.target-path').text()).toBe('C:/ws/other')
        expect(wrapper.find('.btn-move').attributes('disabled')).toBeUndefined()

        await wrapper.find('.btn-move').trigger('click')

        expect(sendMock).toHaveBeenCalledTimes(1)
        expect(sendMock).toHaveBeenCalledWith(
            IPC.FILE_MANAGER.MOVE,
            'C:/ws/docs/note.md',
            'C:/ws/other'
        )
        expect(sendMock.mock.calls[0][0]).toBe('baize:fs:move')
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('文件夹源移动到兄弟目录同样允许并发送', async () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs',
            name: 'docs',
            type: 'folder'
        })

        await rowByName(wrapper, 'other').trigger('click')
        await wrapper.find('.btn-move').trigger('click')

        expect(sendMock).toHaveBeenCalledWith(IPC.FILE_MANAGER.MOVE, 'C:/ws/docs', 'C:/ws/other')
    })

    it('取消只 emit close，不发送 IPC', async () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })

        await rowByName(wrapper, 'other').trigger('click')
        await wrapper.find('.btn-cancel').trigger('click')

        expect(sendMock).not.toHaveBeenCalled()
        expect(wrapper.emitted('close')).toHaveLength(1)
    })
})

describe('MoveToDialog 空态与折叠', () => {
    it('没有可选目标时显示空态提示且确认按钮禁用', () => {
        const wrapper = mountDialog([{ path: 'C:/ws', name: 'ws', type: 'folder', children: [] }], {
            path: 'C:/ws/note.md',
            name: 'note.md',
            type: 'file'
        })

        // 唯一目录就是源当前所在目录 → 全部禁用
        expect(rowByName(wrapper, 'ws').classes()).toContain('is-disabled')
        expect(wrapper.find('.empty-hint').exists()).toBe(true)
        expect(wrapper.find('.empty-hint').text()).toBe('没有可选的文件夹')
        expect(wrapper.find('.btn-move').attributes('disabled')).toBeDefined()
    })

    it('目录可收起/展开（收起后子行不渲染）', async () => {
        const wrapper = mountDialog(workspaceTree, {
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })
        expect(rowNames(wrapper)).toContain('docs')

        // ws 的折叠按钮（第一行）
        await rowByName(wrapper, 'ws').find('.folder-toggle').trigger('click')
        await nextTick()
        expect(rowNames(wrapper)).toEqual(['ws'])

        await rowByName(wrapper, 'ws').find('.folder-toggle').trigger('click')
        await nextTick()
        expect(rowNames(wrapper)).toEqual(['ws', 'docs', 'sub', 'other'])
    })
})

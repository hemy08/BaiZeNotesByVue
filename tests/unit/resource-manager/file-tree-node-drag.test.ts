// @vitest-environment jsdom
/**
 * FileTreeNode 文件拖拽移动单测（2026-12-13 用户需求：拖拽文件/文件夹到目录）。
 *
 * 覆盖：
 * 1. dragstart：写入模块级内存拖拽状态 + dataTransfer（effectAllowed=move、text/plain 路径）；
 * 2. 文件夹节点 dragover：合法目标 preventDefault + dropEffect=move + `.drop-target` 高亮；
 * 3. 非法目标（同目录 / 自身子树 / 文件节点）不高亮、不阻止默认；
 * 4. drop：合法目标再次校验后 send `IPC.FILE_MANAGER.MOVE(sourcePath, targetDir)` 并清理状态；
 *    非法目标静默忽略（不发送）；
 * 5. dragend / 拖拽状态结束时清理高亮与拖拽状态。
 *
 * 说明：jsdom 没有 DragEvent / DataTransfer，测试用普通 Event + 自定义 dataTransfer 对象
 * 派发（组件对 dataTransfer 缺失/只读均做了防护）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('@imengyu/vue3-context-menu', () => ({
    default: { showContextMenu: vi.fn() }
}))

import FileTreeNode from '@renderer/components/ResourceManager/FileTreeNode.vue'
import {
    endNodeDrag,
    getDraggedNode,
    resetFileMoveStateForTesting,
    type FileSysItem
} from '../../../src/renderer/src/components/ResourceManager/resource-manager'
import { IPC } from '../../../src/shared/ipc-channels'

const sendMock = vi.fn()

/** 模拟浏览器 DataTransfer（jsdom 未实现） */
interface FakeDataTransfer {
    effectAllowed: string
    dropEffect: string
    setData: ReturnType<typeof vi.fn>
    getData: ReturnType<typeof vi.fn>
}

function createDataTransfer(): FakeDataTransfer {
    return {
        effectAllowed: 'none',
        dropEffect: 'none',
        setData: vi.fn(),
        getData: vi.fn(() => '')
    }
}

/**
 * 派发拖拽事件：jsdom 无 DragEvent，这里构造普通 Event 并挂 dataTransfer 供组件读取；
 * 返回事件对象用于断言 defaultPrevented（合法放置目标必须调用 preventDefault）。
 */
function dispatchDrag(
    element: Element,
    type: string,
    dataTransfer: FakeDataTransfer = createDataTransfer()
): { event: Event; dataTransfer: FakeDataTransfer } {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer, configurable: true })
    element.dispatchEvent(event)
    return { event, dataTransfer }
}

function makeFileNode(path: string): FileSysItem {
    return {
        id: path,
        name: path.slice(path.lastIndexOf('/') + 1),
        path,
        type: 'file',
        fileExtension: '.md'
    }
}

function makeFolderNode(path: string): FileSysItem {
    return {
        id: path,
        name: path.slice(path.lastIndexOf('/') + 1),
        path,
        type: 'folder',
        fileExtension: 'folder'
    }
}

let wrappers: VueWrapper[] = []

function mountNode(node: FileSysItem): VueWrapper {
    const wrapper = mount(FileTreeNode, { props: { node }, attachTo: document.body })
    wrappers.push(wrapper)
    return wrapper
}

beforeEach(() => {
    resetFileMoveStateForTesting()
    sendMock.mockReset()
    vi.stubGlobal('electron', { ipcRenderer: { send: sendMock } })
})

afterEach(() => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) {
            wrapper.unmount()
        }
    }
    wrappers = []
    endNodeDrag()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('dragstart 拖拽状态', () => {
    it('写入模块级内存状态，并向 dataTransfer 写入路径与 move 语义', async () => {
        const fileNode = makeFileNode('C:/ws/docs/note.md')
        const wrapper = mountNode(fileNode)
        const content = wrapper.find('.node-content').element

        const { dataTransfer } = dispatchDrag(content, 'dragstart')
        await nextTick()

        expect(getDraggedNode()).toEqual({
            path: 'C:/ws/docs/note.md',
            name: 'note.md',
            type: 'file'
        })
        expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'C:/ws/docs/note.md')
        expect(dataTransfer.effectAllowed).toBe('move')
        expect(wrapper.find('.node-content').classes()).toContain('drag-source')
    })

    it('dragend 清理拖拽状态与高亮', async () => {
        const wrapper = mountNode(makeFolderNode('C:/ws/docs'))
        const content = wrapper.find('.node-content').element
        dispatchDrag(content, 'dragstart')
        expect(getDraggedNode()).not.toBeNull()

        dispatchDrag(content, 'dragend')
        await nextTick()

        expect(getDraggedNode()).toBeNull()
        expect(wrapper.find('.node-content').classes()).not.toContain('drag-source')
    })
})

describe('文件夹节点作为放置目标', () => {
    it('合法目标：dragover 阻止默认、dropEffect=move 并高亮；drop 发送 MOVE 并清理状态', async () => {
        const sourceWrapper = mountNode(makeFileNode('C:/ws/docs/note.md'))
        dispatchDrag(sourceWrapper.find('.node-content').element, 'dragstart')

        const targetNode = makeFolderNode('C:/ws/other')
        const targetWrapper = mountNode(targetNode)
        const targetContent = targetWrapper.find('.node-content').element

        const { event } = dispatchDrag(targetContent, 'dragover')
        await nextTick()
        expect(event.defaultPrevented).toBe(true)
        expect(targetWrapper.find('.node-content').classes()).toContain('drop-target')

        dispatchDrag(targetContent, 'drop')
        await nextTick()

        expect(sendMock).toHaveBeenCalledTimes(1)
        expect(sendMock).toHaveBeenCalledWith(
            IPC.FILE_MANAGER.MOVE,
            'C:/ws/docs/note.md',
            'C:/ws/other'
        )
        expect(sendMock.mock.calls[0][0]).toBe('baize:fs:move')
        expect(getDraggedNode()).toBeNull()
        expect(targetWrapper.find('.node-content').classes()).not.toContain('drop-target')
    })

    it('非法目标（源当前所在目录）：不高亮、不阻止默认、drop 不发送', async () => {
        const sourceWrapper = mountNode(makeFileNode('C:/ws/docs/note.md'))
        dispatchDrag(sourceWrapper.find('.node-content').element, 'dragstart')

        const targetWrapper = mountNode(makeFolderNode('C:/ws/docs'))
        const targetContent = targetWrapper.find('.node-content').element

        const { event: dragOverEvent } = dispatchDrag(targetContent, 'dragover')
        await nextTick()
        expect(dragOverEvent.defaultPrevented).toBe(false)
        expect(targetWrapper.find('.node-content').classes()).not.toContain('drop-target')

        dispatchDrag(targetContent, 'drop')
        await nextTick()
        expect(sendMock).not.toHaveBeenCalled()
        // drop 无论合法与否都会结束本次拖拽
        expect(getDraggedNode()).toBeNull()
    })

    it('非法目标（拖到文件夹自身子树）：不发送、不高亮', async () => {
        const sourceWrapper = mountNode(makeFolderNode('C:/ws/docs'))
        dispatchDrag(sourceWrapper.find('.node-content').element, 'dragstart')

        const targetWrapper = mountNode(makeFolderNode('C:/ws/docs/sub'))
        const targetContent = targetWrapper.find('.node-content').element

        const { event } = dispatchDrag(targetContent, 'dragover')
        expect(event.defaultPrevented).toBe(false)
        expect(targetWrapper.find('.node-content').classes()).not.toContain('drop-target')

        dispatchDrag(targetContent, 'drop')
        expect(sendMock).not.toHaveBeenCalled()
    })

    it('外部文件拖入（无内存拖拽状态）时忽略，不发送 MOVE', async () => {
        const targetWrapper = mountNode(makeFolderNode('C:/ws/other'))
        const targetContent = targetWrapper.find('.node-content').element

        const { event } = dispatchDrag(targetContent, 'dragover')
        expect(event.defaultPrevented).toBe(false)

        dispatchDrag(targetContent, 'drop')
        expect(sendMock).not.toHaveBeenCalled()
    })

    it('dragleave 时取消高亮', async () => {
        const sourceWrapper = mountNode(makeFileNode('C:/ws/docs/note.md'))
        dispatchDrag(sourceWrapper.find('.node-content').element, 'dragstart')

        const targetWrapper = mountNode(makeFolderNode('C:/ws/other'))
        const targetContent = targetWrapper.find('.node-content').element
        dispatchDrag(targetContent, 'dragover')
        await nextTick()
        expect(targetWrapper.find('.node-content').classes()).toContain('drop-target')

        dispatchDrag(targetContent, 'dragleave')
        await nextTick()
        expect(targetWrapper.find('.node-content').classes()).not.toContain('drop-target')
    })
})

describe('文件节点不作为放置目标', () => {
    it('文件节点 dragover 不阻止默认、不渲染高亮，drop 不发送', async () => {
        const sourceWrapper = mountNode(makeFolderNode('C:/ws/docs'))
        dispatchDrag(sourceWrapper.find('.node-content').element, 'dragstart')

        const targetWrapper = mountNode(makeFileNode('C:/ws/other/a.md'))
        const targetContent = targetWrapper.find('.node-content').element

        const { event } = dispatchDrag(targetContent, 'dragover')
        expect(event.defaultPrevented).toBe(false)
        expect(targetWrapper.find('.node-content').classes()).not.toContain('drop-target')

        dispatchDrag(targetContent, 'drop')
        expect(sendMock).not.toHaveBeenCalled()
    })
})

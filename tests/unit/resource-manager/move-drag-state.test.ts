/**
 * 文件移动的模块级状态单测（2026-12-13 用户需求：资源管理器文件移动）。
 *
 * 覆盖：
 * 1. `setLatestFileTree` / `getLatestFileTree`：最新文件树快照（「移动到…」对话框数据源）；
 * 2. `beginNodeDrag` / `endNodeDrag` / `getDraggedNode`：拖拽期间的内存状态
 *    （dragover 阶段 dataTransfer.getData 为空，业务状态必须走内存）；
 * 3. `resetFileMoveStateForTesting` 幂等复位。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
    beginNodeDrag,
    endNodeDrag,
    fileTreeDragState,
    getDraggedNode,
    getLatestFileTree,
    resetFileMoveStateForTesting,
    setLatestFileTree,
    type FileSysItem
} from '../../../src/renderer/src/components/ResourceManager/resource-manager'

const tree: FileSysItem[] = [
    {
        id: 'C:\\ws',
        name: 'ws',
        path: 'C:\\ws',
        type: 'folder',
        fileExtension: '',
        children: [
            {
                id: 'C:\\ws\\docs',
                name: 'docs',
                path: 'C:\\ws\\docs',
                type: 'folder',
                fileExtension: ''
            }
        ]
    }
]

beforeEach(() => {
    resetFileMoveStateForTesting()
})

describe('文件树快照', () => {
    it('初始为空数组；写入后可读回同一引用', () => {
        expect(getLatestFileTree()).toEqual([])
        setLatestFileTree(tree)
        expect(getLatestFileTree()).toBe(tree)
    })

    it('传入空值/非数组时复位为空数组（对话框据此显示空态）', () => {
        setLatestFileTree(tree)
        setLatestFileTree(null)
        expect(getLatestFileTree()).toEqual([])
        setLatestFileTree(tree)
        setLatestFileTree(undefined)
        expect(getLatestFileTree()).toEqual([])
    })
})

describe('拖拽状态', () => {
    it('拖拽开始后记录被拖节点，结束/复位后清空', () => {
        expect(getDraggedNode()).toBeNull()
        beginNodeDrag(tree[0])
        expect(fileTreeDragState.dragging).toBe(true)
        expect(getDraggedNode()).toEqual({
            path: 'C:\\ws',
            name: 'ws',
            type: 'folder'
        })
        endNodeDrag()
        expect(fileTreeDragState.dragging).toBe(false)
        expect(getDraggedNode()).toBeNull()
    })

    it('无效节点（空路径）不改变拖拽状态', () => {
        beginNodeDrag({ path: '', name: '', type: 'file', id: '', fileExtension: '' })
        expect(getDraggedNode()).toBeNull()
    })

    it('resetFileMoveStateForTesting 同时清理拖拽状态与文件树快照', () => {
        setLatestFileTree(tree)
        beginNodeDrag(tree[0])
        resetFileMoveStateForTesting()
        expect(getDraggedNode()).toBeNull()
        expect(getLatestFileTree()).toEqual([])
    })
})

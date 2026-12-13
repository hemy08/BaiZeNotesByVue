/**
 * 「移动到…」对话框文件夹树扁平化纯函数单测（2026-12-13 用户需求）。
 *
 * 覆盖：只收集文件夹（文件/未知类型不渲染）、默认展开/收起过滤、深度优先顺序与缩进深度、
 * 非法目标禁用原因（同目录 / 自身子树）、空态判定、可注入校验函数。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    buildMoveFolderRows,
    collectMoveFolderPaths,
    hasSelectableMoveTarget,
    type MoveFolderTreeNode
} from '../../../src/renderer/src/components/dialogs/medium/move-to-folder-tree'

const tree: MoveFolderTreeNode[] = [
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
    },
    // 根层文件：整支跳过
    { path: 'C:/outside.md', name: 'outside.md', type: 'file' }
]

const allFolderPaths = new Set(collectMoveFolderPaths(tree))

describe('collectMoveFolderPaths', () => {
    it('深度优先收集全部文件夹路径，跳过文件节点', () => {
        expect(collectMoveFolderPaths(tree)).toEqual([
            'C:/ws',
            'C:/ws/docs',
            'C:/ws/docs/sub',
            'C:/ws/other'
        ])
    })

    it('空树/空值返回空数组', () => {
        expect(collectMoveFolderPaths(null)).toEqual([])
        expect(collectMoveFolderPaths(undefined)).toEqual([])
        expect(collectMoveFolderPaths([])).toEqual([])
    })
})

describe('buildMoveFolderRows', () => {
    it('仅渲染文件夹，按展开集合深度优先扁平化并给出缩进深度', () => {
        const rows = buildMoveFolderRows(
            tree,
            { path: 'C:/ws/other/a.md', type: 'file' },
            allFolderPaths
        )
        expect(rows.map((row) => [row.path, row.depth])).toEqual([
            ['C:/ws', 0],
            ['C:/ws/docs', 1],
            ['C:/ws/docs/sub', 2],
            ['C:/ws/other', 1]
        ])
        // 文件节点不出现在渲染行中
        expect(rows.some((row) => row.name.endsWith('.md'))).toBe(false)
        expect(rows[0].hasFolderChildren).toBe(true)
        expect(rows.find((row) => row.path === 'C:/ws/docs/sub')?.hasFolderChildren).toBe(false)
    })

    it('未展开的目录不渲染其子行（展开过滤）', () => {
        const rows = buildMoveFolderRows(
            tree,
            { path: 'C:/ws/other/a.md', type: 'file' },
            new Set(['C:/ws'])
        )
        expect(rows.map((row) => row.path)).toEqual(['C:/ws', 'C:/ws/docs', 'C:/ws/other'])
        expect(rows.find((row) => row.path === 'C:/ws/docs')?.expanded).toBe(false)
    })

    it('源所在目录被禁用并给出 same-directory 原因', () => {
        const rows = buildMoveFolderRows(
            tree,
            { path: 'C:/ws/docs/note.md', type: 'file' },
            allFolderPaths
        )
        const docsRow = rows.find((row) => row.path === 'C:/ws/docs')!
        expect(docsRow.disabled).toBe(true)
        expect(docsRow.disabledReason).toBe('same-directory')
        // 自身子目录 sub 不是源当前所在目录：文件可以移入，必须可选
        expect(rows.find((row) => row.path === 'C:/ws/docs/sub')?.disabled).toBe(false)
        expect(rows.find((row) => row.path === 'C:/ws')?.disabled).toBe(false)
    })

    it('文件夹源自身与子树被禁用并给出 into-itself 原因', () => {
        const rows = buildMoveFolderRows(
            tree,
            { path: 'C:/ws/docs', type: 'folder' },
            allFolderPaths
        )
        expect(rows.find((row) => row.path === 'C:/ws/docs')).toMatchObject({
            disabled: true,
            disabledReason: 'same-node'
        })
        expect(rows.find((row) => row.path === 'C:/ws/docs/sub')).toMatchObject({
            disabled: true,
            disabledReason: 'into-itself'
        })
        expect(rows.find((row) => row.path === 'C:/ws/other')?.disabled).toBe(false)
        // 源父目录本身是「同目录」无意义移动
        expect(rows.find((row) => row.path === 'C:/ws')?.disabledReason).toBe('same-directory')
    })

    it('可注入校验函数（单测/未来规则扩展点）', () => {
        const canMove = vi.fn(() => ({ allowed: false, reason: 'target-not-folder' as const }))
        const rows = buildMoveFolderRows(
            tree,
            { path: 'C:/ws/a.md', type: 'file' },
            allFolderPaths,
            canMove
        )
        expect(canMove).toHaveBeenCalledTimes(4)
        expect(rows.every((row) => row.disabled)).toBe(true)
    })

    it('空树返回空行', () => {
        expect(buildMoveFolderRows(null, { path: 'C:/ws/a.md', type: 'file' }, new Set())).toEqual(
            []
        )
    })
})

describe('hasSelectableMoveTarget', () => {
    it('存在未禁用行时为 true，全部禁用/空数组时为 false', () => {
        const rows = buildMoveFolderRows(
            tree,
            { path: 'C:/ws/docs/note.md', type: 'file' },
            allFolderPaths
        )
        expect(hasSelectableMoveTarget(rows)).toBe(true)
        expect(hasSelectableMoveTarget(rows.map((row) => ({ ...row, disabled: true })))).toBe(false)
        expect(hasSelectableMoveTarget([])).toBe(false)
    })
})

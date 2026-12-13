/**
 * 文件移动校验纯函数单测（2026-12-13 用户需求：资源管理器文件移动）。
 *
 * 覆盖 `getParentDirectoryPath` / `isSameOrDescendantPath` / `canMoveNodeTo`：
 * 文件→目录允许、文件→当前所在目录拒绝、目标非文件夹拒绝、文件夹→自身/子树拒绝、
 * 路径大小写与 `/` `\` 混合分隔符、`C:/docs2` 前缀边界等分支。
 */
import { describe, expect, it } from 'vitest'
import {
    canMoveNodeTo,
    getParentDirectoryPath,
    isSameOrDescendantPath
} from '../../../src/renderer/src/components/ResourceManager/resource-manager'

describe('getParentDirectoryPath', () => {
    it('兼容反斜杠与正斜杠两种分隔符', () => {
        expect(getParentDirectoryPath('C:\\docs\\a.md')).toBe('C:/docs')
        expect(getParentDirectoryPath('C:/docs/a.md')).toBe('C:/docs')
        expect(getParentDirectoryPath('C:\\docs/sub\\b.md')).toBe('C:/docs/sub')
    })

    it('盘符根与根目录返回归一化形态', () => {
        expect(getParentDirectoryPath('C:/docs')).toBe('C:/')
        expect(getParentDirectoryPath('C:\\')).toBe('C:/')
        expect(getParentDirectoryPath('/notes/a.md')).toBe('/notes')
        expect(getParentDirectoryPath('/notes')).toBe('/')
    })

    it('无分隔符或空路径返回空字符串（防御无效节点）', () => {
        expect(getParentDirectoryPath('')).toBe('')
        expect(getParentDirectoryPath('a.md')).toBe('')
    })

    it('折叠末尾多余分隔符', () => {
        expect(getParentDirectoryPath('C:\\docs\\sub\\')).toBe('C:/docs')
    })
})

describe('isSameOrDescendantPath', () => {
    it('相等路径返回 true（大小写不敏感）', () => {
        expect(isSameOrDescendantPath('C:/ws/docs', 'C:/ws/docs')).toBe(true)
        expect(isSameOrDescendantPath('C:\\WS\\Docs', 'c:/ws/docs')).toBe(true)
    })

    it('后代路径返回 true（混合分隔符/大小写）', () => {
        expect(isSameOrDescendantPath('C:/ws/docs/sub', 'C:/ws/docs')).toBe(true)
        expect(isSameOrDescendantPath('C:\\ws\\docs\\sub\\a.md', 'c:/WS/docs')).toBe(true)
    })

    it('同名前缀但不是后代时返回 false（目录边界比较）', () => {
        expect(isSameOrDescendantPath('C:/ws/docs2', 'C:/ws/docs')).toBe(false)
        expect(isSameOrDescendantPath('C:/ws/docs-backup/a', 'C:/ws/docs')).toBe(false)
    })

    it('空路径返回 false', () => {
        expect(isSameOrDescendantPath('', 'C:/ws')).toBe(false)
        expect(isSameOrDescendantPath('C:/ws', '')).toBe(false)
    })
})

describe('canMoveNodeTo', () => {
    const fileNode = { path: 'C:\\ws\\docs\\note.md', type: 'file' }
    const folderNode = { path: 'C:\\ws\\docs', type: 'folder' }
    const subFolderNode = { path: 'C:\\ws\\docs\\sub', type: 'folder' }
    const siblingFolderNode = { path: 'C:\\ws\\other', type: 'folder' }
    const workspaceNode = { path: 'C:/ws', type: 'folder' }

    it('文件移动到其它目录允许（含自身子目录/兄弟目录）', () => {
        expect(canMoveNodeTo(fileNode, subFolderNode)).toEqual({ allowed: true })
        expect(canMoveNodeTo(fileNode, siblingFolderNode)).toEqual({ allowed: true })
        expect(canMoveNodeTo(fileNode, workspaceNode)).toEqual({ allowed: true })
    })

    it('文件夹移动到兄弟目录允许，移动到其当前父目录拒绝', () => {
        expect(canMoveNodeTo(folderNode, siblingFolderNode)).toEqual({ allowed: true })
        expect(canMoveNodeTo(folderNode, { path: 'C:/ws', type: 'folder' })).toEqual({
            allowed: false,
            reason: 'same-directory'
        })
    })

    it('目标为源当前所在目录时拒绝（无意义移动）', () => {
        // 文件 note.md 已在 docs 中，再移动到 docs 不会改变落点
        expect(canMoveNodeTo(fileNode, folderNode)).toEqual({
            allowed: false,
            reason: 'same-directory'
        })
        // 文件夹 docs 已在 ws 中
        expect(canMoveNodeTo(folderNode, { path: 'C:/ws', type: 'folder' })).toEqual({
            allowed: false,
            reason: 'same-directory'
        })
    })

    it('目标非文件夹时拒绝', () => {
        expect(canMoveNodeTo(fileNode, { path: 'C:/ws/other/note.md', type: 'file' })).toEqual({
            allowed: false,
            reason: 'target-not-folder'
        })
        expect(canMoveNodeTo(folderNode, { path: 'C:/ws/other', type: undefined })).toEqual({
            allowed: false,
            reason: 'target-not-folder'
        })
    })

    it('拖到自身节点时拒绝', () => {
        expect(canMoveNodeTo(fileNode, fileNode)).toEqual({
            allowed: false,
            reason: 'same-node'
        })
        expect(canMoveNodeTo(folderNode, folderNode)).toEqual({
            allowed: false,
            reason: 'same-node'
        })
        // 大小写差异仍视为同一节点（Windows 路径大小写不敏感）
        expect(canMoveNodeTo(folderNode, { path: 'c:\\WS\\DOCS', type: 'folder' })).toEqual({
            allowed: false,
            reason: 'same-node'
        })
    })

    it('文件夹拖到自身子树内时拒绝', () => {
        expect(canMoveNodeTo(folderNode, subFolderNode)).toEqual({
            allowed: false,
            reason: 'into-itself'
        })
        expect(canMoveNodeTo(folderNode, { path: 'C:/ws/docs/sub/deep', type: 'folder' })).toEqual({
            allowed: false,
            reason: 'into-itself'
        })
    })

    it('同名前缀的兄弟目录不被误判为子树', () => {
        expect(canMoveNodeTo(folderNode, { path: 'C:/ws/docs2', type: 'folder' })).toEqual({
            allowed: true
        })
    })

    it('源或目标路径缺失/为空时拒绝', () => {
        expect(canMoveNodeTo(null, folderNode)).toEqual({
            allowed: false,
            reason: 'same-node'
        })
        expect(canMoveNodeTo(fileNode, null)).toEqual({
            allowed: false,
            reason: 'same-node'
        })
        expect(canMoveNodeTo({ path: '', type: 'file' }, folderNode)).toEqual({
            allowed: false,
            reason: 'same-node'
        })
        expect(canMoveNodeTo(fileNode, { path: '   ', type: 'folder' })).toEqual({
            allowed: false,
            reason: 'same-node'
        })
    })

    it('混合分隔符与大小写路径按同一路径比较', () => {
        expect(
            canMoveNodeTo(
                { path: 'C:\\WS\\Docs\\note.md', type: 'file' },
                { path: 'c:/ws/other', type: 'folder' }
            )
        ).toEqual({ allowed: true })
        expect(
            canMoveNodeTo(
                { path: 'C:\\WS\\Docs\\note.md', type: 'file' },
                { path: 'C:/ws/DOCS', type: 'folder' }
            )
        ).toEqual({ allowed: false, reason: 'same-directory' })
    })
})

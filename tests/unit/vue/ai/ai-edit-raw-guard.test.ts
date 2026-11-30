// @vitest-environment node
/**
 * 1.5.8 Wave 4a：AI 编辑 raw/ 只读守卫单测（`ai-edit-raw-guard.ts`）
 *
 * 覆盖：
 * 1. 仅 llm-wiki 模式生效：traditional 模式零影响（raw 路径也放行，与主进程守卫一致）；
 * 2. llm-wiki 模式：`raw` 路径段（大小写/分隔符变体）判为只读；`wiki/`、`raw-notes` 等
 *    相似前缀目录、空路径、非字符串不误判；
 * 3. 工作区模式注入与非法值归一化（回落 traditional）；未注入时读取运行时模式
 *    （测试环境无配置 API → traditional，不阻断编辑）。
 */
import { describe, expect, it } from 'vitest'
import {
    isAiEditRawReadonly,
    isLlmWikiRawDocumentPath
} from '../../../../src/renderer/src/components/llm-wiki/ai-edit/ai-edit-raw-guard'

describe('isLlmWikiRawDocumentPath', () => {
    it('traditional 模式对 raw 路径零影响（不拦截）', () => {
        expect(isLlmWikiRawDocumentPath('/ws/raw/a.md', { workspaceMode: 'traditional' })).toBe(
            false
        )
        expect(
            isLlmWikiRawDocumentPath('E:\\ws\\raw\\a.md', { workspaceMode: 'traditional' })
        ).toBe(false)
    })

    it('llm-wiki 模式：raw 目录段（含 Windows/Unix 分隔符与大小写变体）判为只读', () => {
        expect(isLlmWikiRawDocumentPath('/ws/raw/a.md', { workspaceMode: 'llm-wiki' })).toBe(true)
        expect(
            isLlmWikiRawDocumentPath('E:\\ws\\raw\\sub\\a.md', { workspaceMode: 'llm-wiki' })
        ).toBe(true)
        expect(isLlmWikiRawDocumentPath('/ws/RAW/a.md', { workspaceMode: 'llm-wiki' })).toBe(true)
        expect(isLlmWikiRawDocumentPath('E:/ws/Raw/a.md', { workspaceMode: 'llm-wiki' })).toBe(true)
        // 保守判定：任意层级的 raw 目录段都拦截（渲染层无工作区根时的防误写策略）
        expect(
            isLlmWikiRawDocumentPath('/ws/wiki/topics/raw/a.md', { workspaceMode: 'llm-wiki' })
        ).toBe(true)
    })

    it('llm-wiki 模式：wiki 页面 / 相似前缀目录 / 根目录文件放行', () => {
        expect(
            isLlmWikiRawDocumentPath('/ws/wiki/topics/a.md', { workspaceMode: 'llm-wiki' })
        ).toBe(false)
        expect(isLlmWikiRawDocumentPath('/ws/raw-notes/a.md', { workspaceMode: 'llm-wiki' })).toBe(
            false
        )
        expect(isLlmWikiRawDocumentPath('/ws/a.md', { workspaceMode: 'llm-wiki' })).toBe(false)
        // 无路径（未保存新文档）不拦截
        expect(isLlmWikiRawDocumentPath('', { workspaceMode: 'llm-wiki' })).toBe(false)
        expect(isLlmWikiRawDocumentPath('   ', { workspaceMode: 'llm-wiki' })).toBe(false)
        expect(isLlmWikiRawDocumentPath(null, { workspaceMode: 'llm-wiki' })).toBe(false)
        expect(isLlmWikiRawDocumentPath(123, { workspaceMode: 'llm-wiki' })).toBe(false)
    })

    it('非法工作区模式归一化回落 traditional（不误拦截）', () => {
        expect(
            isLlmWikiRawDocumentPath('/ws/raw/a.md', {
                workspaceMode: 'unknown-mode' as never
            })
        ).toBe(false)
    })

    it('未注入模式时读取运行时工作区模式（测试环境回落 traditional）', () => {
        expect(isLlmWikiRawDocumentPath('/ws/raw/a.md')).toBe(false)
    })
})

describe('isAiEditRawReadonly', () => {
    it('语义化别名与 raw 判定一致', () => {
        expect(isAiEditRawReadonly('/ws/raw/a.md', { workspaceMode: 'llm-wiki' })).toBe(true)
        expect(isAiEditRawReadonly('/ws/wiki/a.md', { workspaceMode: 'llm-wiki' })).toBe(false)
    })
})

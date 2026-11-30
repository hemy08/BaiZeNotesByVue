// @vitest-environment jsdom
/**
 * 1.5.8 Wave 4a：Markdown 编辑器「AI 编辑」右键菜单入口单测
 * （`components/Markdown/editor/ai-edit-editor-action.ts`）
 *
 * 覆盖：
 * 1. 菜单锚点计算：编辑器 DOM 偏移 + 光标可视位置；接口缺失/异常时返回 null（回退窗口中心）；
 * 2. 打开分组菜单：注入 opener 收到锚点；opener 抛异常只记日志（不影响编辑器右键菜单）；
 * 3. 注册 Monaco 动作：id / label（i18n）/ 原生右键菜单分组 navigation / 顺序；
 *    触发 run 后调用 opener；编辑器不支持 addAction 时安全返回 undefined。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    AI_EDIT_MENU_ACTION_ID,
    openAiEditMenuForEditor,
    registerAiEditEditorAction,
    resolveAiEditMenuAnchor,
    type AiEditMonacoActionDescriptor,
    type AiEditMonacoEditorLike
} from '../../../../src/renderer/src/components/Markdown/editor/ai-edit-editor-action'
import { t } from '../../../../src/renderer/src/common/i18n'

/** 构造带 DOM/光标能力的编辑器替身 */
function createEditorLike(overrides: Record<string, unknown> = {}) {
    const domNode = {
        getBoundingClientRect: () => ({ left: 100, top: 200, width: 600, height: 400 }),
        ...(overrides.domNode as Record<string, unknown> | undefined)
    }
    return {
        getDomNode: () => domNode as unknown as HTMLElement,
        getPosition: () => ({ lineNumber: 2, column: 3 }),
        getScrolledVisiblePosition: () => ({ top: 10, left: 5, height: 18 }),
        ...overrides
    }
}

describe('resolveAiEditMenuAnchor', () => {
    it('编辑器 DOM 屏幕偏移 + 光标可视位置 → 屏幕坐标', () => {
        expect(resolveAiEditMenuAnchor(createEditorLike())).toEqual({ x: 105, y: 228 })
    })

    it('编辑器为 null / 缺少 getDomNode 时返回 null', () => {
        expect(resolveAiEditMenuAnchor(null)).toBeNull()
        expect(resolveAiEditMenuAnchor({})).toBeNull()
    })

    it('DOM 节点 / 光标 / 可视位置缺失时返回 null', () => {
        expect(resolveAiEditMenuAnchor(createEditorLike({ getDomNode: () => null }))).toBeNull()
        expect(resolveAiEditMenuAnchor(createEditorLike({ getPosition: () => null }))).toBeNull()
        expect(
            resolveAiEditMenuAnchor(createEditorLike({ getScrolledVisiblePosition: () => null }))
        ).toBeNull()
        expect(
            resolveAiEditMenuAnchor(createEditorLike({ getScrolledVisiblePosition: undefined }))
        ).toBeNull()
    })

    it('计算过程抛异常时返回 null（不打断编辑器）', () => {
        const editor = createEditorLike({
            getDomNode: () => {
                throw new Error('dom disposed')
            }
        })
        expect(resolveAiEditMenuAnchor(editor)).toBeNull()
        const rectThrows = createEditorLike({
            getDomNode: () => ({
                getBoundingClientRect: () => {
                    throw new Error('rect failed')
                }
            })
        })
        expect(resolveAiEditMenuAnchor(rectThrows)).toBeNull()
    })
})

describe('openAiEditMenuForEditor', () => {
    it('把锚点传给注入的菜单打开器', async () => {
        const openMenu = vi.fn()
        await openAiEditMenuForEditor(createEditorLike(), openMenu)
        expect(openMenu).toHaveBeenCalledWith({ x: 105, y: 228 })
    })

    it('编辑器能力缺失时以「无锚点」打开（下游回退窗口中心）', async () => {
        const openMenu = vi.fn()
        await openAiEditMenuForEditor({}, openMenu)
        expect(openMenu).toHaveBeenCalledWith(undefined)
    })

    it('打开器抛异常 → 吞错并记录日志（不影响编辑器既有菜单）', async () => {
        const { logger } = await import('../../../../src/renderer/src/common/logger')
        const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
        const openMenu = vi.fn(() => {
            throw new Error('menu failed')
        })
        await expect(openAiEditMenuForEditor(createEditorLike(), openMenu)).resolves.toBeUndefined()
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })

    it('打开器返回 rejected Promise 时同样被捕获', async () => {
        const { logger } = await import('../../../../src/renderer/src/common/logger')
        const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {})
        await expect(
            openAiEditMenuForEditor(createEditorLike(), async () => {
                throw new Error('async menu failed')
            })
        ).resolves.toBeUndefined()
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })
})

describe('registerAiEditEditorAction', () => {
    it('注册 Monaco 原生右键菜单动作：id / i18n label / navigation 分组 / 顺序', () => {
        const descriptors: AiEditMonacoActionDescriptor[] = []
        const dispose = vi.fn()
        const editor: AiEditMonacoEditorLike = {
            addAction: (descriptor) => {
                descriptors.push(descriptor)
                return { dispose }
            }
        }
        const result = registerAiEditEditorAction(editor)
        expect(result).toEqual({ dispose })
        expect(descriptors).toHaveLength(1)
        const descriptor = descriptors[0]
        expect(descriptor.id).toBe(AI_EDIT_MENU_ACTION_ID)
        expect(descriptor.label).toBe(t('editorUi.aiEdit.menuTitle'))
        expect(descriptor.contextMenuGroupId).toBe('navigation')
        expect(descriptor.contextMenuOrder).toBe(0.6)
        expect(typeof descriptor.run).toBe('function')
    })

    it('触发动作 run 时用「目标编辑器」打开分组菜单', async () => {
        const openMenu = vi.fn()
        const captured: { run: ((target: unknown) => void) | null } = { run: null }
        const editor: AiEditMonacoEditorLike = {
            addAction: (descriptor) => {
                captured.run = descriptor.run
                return { dispose: vi.fn() }
            }
        }
        registerAiEditEditorAction(editor, openMenu)
        expect(captured.run).not.toBeNull()
        captured.run?.(createEditorLike())
        // run 内部以 void 触发异步打开，等待微任务
        await Promise.resolve()
        await Promise.resolve()
        expect(openMenu).toHaveBeenCalledWith({ x: 105, y: 228 })
    })

    it('编辑器不支持 addAction 时安全返回 undefined', () => {
        expect(registerAiEditEditorAction(null)).toBeUndefined()
        expect(registerAiEditEditorAction({})).toBeUndefined()
    })

    it('addAction 返回非 disposable 值时返回 undefined（防御测试替身）', () => {
        const editor = { addAction: () => undefined }
        expect(registerAiEditEditorAction(editor)).toBeUndefined()
    })
})

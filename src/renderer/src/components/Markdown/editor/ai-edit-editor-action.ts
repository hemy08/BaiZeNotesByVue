/**
 * 1.5.8 Wave 4a：编辑器「AI 编辑」右键菜单入口（Monaco 原生菜单项 + 分组菜单打开）
 *
 * ## 接入方式（最小侵入）
 * Monaco 0.57 的 `IActionDescriptor` 只支持 `contextMenuGroupId/contextMenuOrder`，**不支持
 * 子菜单**；30 项动作平铺进原生菜单又会撑爆菜单（需求 §2.6 明确要求分组）。因此：
 * 1. 在 Monaco 原生右键菜单登记**一个**入口项「AI 编辑」（`contextMenuGroupId='navigation'`，
 *    与既有「可视化表格编辑」同一分组口径）；
 * 2. 点击后用 `@imengyu/vue3-context-menu` 弹出 5 分类二级菜单（`ai-edit-menu.ts`），
 *    结构：AI 编辑 → 改写/翻译/结构/生成/分析 → 具体动作；
 * 3. 菜单打开逻辑经动态 import（`defaultOpenAiEditMenu`）懒加载，避免把 AI 编辑对话框
 *    拉进编辑器主 chunk；单测可注入替身 opener，不拉起真实菜单/对话框。
 *
 * ## 边界
 * - 只登记动作与计算菜单锚点，不执行 AI 调用（执行链路在 `components/llm-wiki/ai-edit/*`）；
 * - `run` 回调吞掉所有异常并记日志：AI 编辑不可用（无模型/raw 只读/宿主失败）不得影响
 *   编辑器的既有右键菜单与编辑功能。
 */
import { t } from '../../../common/i18n'
import { logger } from '../../../common/logger'

/** 「AI 编辑」Monaco 动作 id（测试/命令面板引用；稳定不变） */
export const AI_EDIT_MENU_ACTION_ID = 'baize.ai-edit-menu'

/** 菜单锚点（屏幕坐标，单位 px） */
export interface AiEditMenuAnchor {
    x: number
    y: number
}

/** Monaco 动作描述最小结构（`IActionDescriptor` 子集，便于单测替身） */
export interface AiEditMonacoActionDescriptor {
    id: string
    label: string
    contextMenuGroupId?: string
    contextMenuOrder?: number
    run: (editor: unknown) => void
}

/** Monaco 编辑器最小接口（右键菜单入口需要的能力） */
export interface AiEditMonacoEditorLike {
    addAction?: (descriptor: AiEditMonacoActionDescriptor) => unknown
    getDomNode?: () => HTMLElement | null
    getPosition?: () => { lineNumber: number; column: number } | null
    getScrolledVisiblePosition?: (position: {
        lineNumber: number
        column: number
    }) => { top: number; left: number; height: number } | null
}

/** 菜单打开器（缺省动态 import AI 编辑入口；单测注入） */
export type AiEditMenuOpener = (anchor?: AiEditMenuAnchor) => void | Promise<void>

/** 默认菜单打开器：动态 import AI 编辑入口（独立 chunk，首次点击才加载） */
export async function defaultOpenAiEditMenu(anchor?: AiEditMenuAnchor): Promise<void> {
    const module = await import('../../llm-wiki/ai-edit')
    await module.openAiEditContextMenu(anchor)
}

/**
 * 计算菜单弹出锚点：Monaco 光标可视位置 + 编辑器 DOM 屏幕偏移。
 * 编辑器未布局/接口缺失时返回 null（由下游回退到窗口中心）。
 */
export function resolveAiEditMenuAnchor(
    editor: AiEditMonacoEditorLike | null
): AiEditMenuAnchor | null {
    if (!editor || typeof editor.getDomNode !== 'function') {
        return null
    }
    try {
        const domNode = editor.getDomNode()
        const position = typeof editor.getPosition === 'function' ? editor.getPosition() : null
        if (!domNode || !position || typeof editor.getScrolledVisiblePosition !== 'function') {
            return null
        }
        const visible = editor.getScrolledVisiblePosition(position)
        if (!visible || !domNode.getBoundingClientRect) {
            return null
        }
        const rect = domNode.getBoundingClientRect()
        return {
            x: Math.round(rect.left + visible.left),
            y: Math.round(rect.top + visible.top + visible.height)
        }
    } catch {
        return null
    }
}

/**
 * 为指定编辑器打开「AI 编辑」分组菜单（异常只记日志，不影响编辑器）。
 *
 * @param editor Monaco 编辑器（动作 run 回调传入的实例）
 * @param openMenu 菜单打开器（缺省懒加载真实实现；单测注入）
 */
export async function openAiEditMenuForEditor(
    editor: AiEditMonacoEditorLike | null,
    openMenu: AiEditMenuOpener = defaultOpenAiEditMenu
): Promise<void> {
    const anchor = resolveAiEditMenuAnchor(editor) ?? undefined
    try {
        await openMenu(anchor)
    } catch (error) {
        logger.error('[AI 编辑] 打开编辑器右键分组菜单失败', error)
    }
}

/**
 * 注册「AI 编辑」Monaco 动作（原生右键菜单入口项）。
 *
 * @param editor Monaco 编辑器（`addAction` 可用）
 * @param openMenu 菜单打开器（缺省懒加载真实实现；单测注入）
 * @returns action disposable（编辑器不支持 `addAction` 时 undefined；随编辑器销毁释放）
 */
export function registerAiEditEditorAction(
    editor: AiEditMonacoEditorLike | null,
    openMenu: AiEditMenuOpener = defaultOpenAiEditMenu
): { dispose: () => void } | undefined {
    if (!editor || typeof editor.addAction !== 'function') {
        return undefined
    }
    const disposable = editor.addAction({
        id: AI_EDIT_MENU_ACTION_ID,
        label: t('editorUi.aiEdit.menuTitle'),
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 0.6,
        run: (target) => {
            void openAiEditMenuForEditor(target as AiEditMonacoEditorLike, openMenu)
        }
    })
    if (disposable && typeof (disposable as { dispose?: unknown }).dispose === 'function') {
        return disposable as { dispose: () => void }
    }
    return undefined
}

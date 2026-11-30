/**
 * 1.5.8 Wave 4a：AI 编辑对外入口（右键菜单 / 命令面板 / 快捷键统一走本模块）
 *
 * ## 职责
 * 1. **对话框宿主**：首次使用时把 `AiEditDiffDialog.vue` 动态挂载到 body 下的独立容器
 *    （`createApp`，与 front-matter / batch-compile 对话框同构；不进入首屏 chunk）；
 * 2. **右键菜单**：构建并弹出「AI 编辑」5 类分组菜单（`ai-edit-menu.ts`），
 *    可用性由 raw 只读守卫 + AI 模型配置 + 执行中状态决定；
 * 3. **动作执行**：`runAiEditAction(actionId)` 复用 `useAiEditActions` 执行链路
 *    （生成 → 校验 → diff → 应用/取消），命令面板与编辑器入口共用同一实现。
 *
 * ## 边界（1.5.8 Wave 4a）
 * - **不新增 IPC**：模型调用复用既有 `AI.CHAT`；raw 只读为渲染层预检查，主进程
 *   `assertWorkspaceWritable` 仍是最终权威（保存链路兜底）；
 * - 不修改编辑器的既有右键菜单行为：Monaco 原生菜单只新增一个「AI 编辑」入口项，
 *   分组/二级菜单由 `@imengyu/vue3-context-menu` 弹出（与既有快捷菜单同库）；
 * - 对话框宿主可重复 open/close（只切显隐）；应用卸载/测试清理用 `disposeAiEditHost()`。
 */
import { createApp, type App } from 'vue'
import { t } from '../../../common/i18n'
import { logger } from '../../../common/logger'
import { readLlmAiModelCatalog } from '../ai/llm-ai-config'
import { llmWikiEditorContext } from '../wiki/llm-wiki-context'
import {
    aiEditState,
    useAiEditActions,
    type AiEditRunResult,
    type AiEditSessionInput
} from './useAiEditActions'
import { buildAiEditMenuItems } from './ai-edit-menu'
import { isAiEditRawReadonly } from './ai-edit-raw-guard'
import { closeAiEditDialogState } from './ai-edit-dialog-state'

/** 宿主容器 id（body 下的独立 div，测试按此查询） */
const HOST_CONTAINER_ID = 'baize-ai-edit-host'

/** 独立挂载的 Vue 应用实例（null = 尚未挂载） */
let hostApp: App | null = null
/** 宿主容器（body 下的独立 div） */
let hostContainer: HTMLElement | null = null

/** 菜单锚点（屏幕坐标；缺省取窗口中心） */
export interface AiEditMenuAnchor {
    x: number
    y: number
}

/** 解析默认菜单锚点（无鼠标坐标时：活动编辑器光标位置，其次窗口中心） */
function resolveDefaultAnchor(): AiEditMenuAnchor {
    if (typeof window === 'undefined') {
        return { x: 0, y: 0 }
    }
    const fallback = { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2) }
    try {
        const container = document.getElementById('monaco-editor-container')
        if (container) {
            const rect = container.getBoundingClientRect()
            return {
                x: Math.round(rect.left + Math.min(160, rect.width / 2)),
                y: Math.round(rect.top + Math.min(120, rect.height / 2))
            }
        }
    } catch {
        return fallback
    }
    return fallback
}

/** 挂载 AI 编辑对话框宿主（首次调用时创建；失败返回 false 并记日志） */
async function ensureAiEditHost(): Promise<boolean> {
    if (hostApp !== null) {
        return true
    }
    if (typeof document === 'undefined') {
        return false
    }
    try {
        // 动态 import：对话框（含 BaseDialog / diff 视图）独立分块，首次触发时加载
        const { default: AiEditDiffDialog } = await import('./AiEditDiffDialog.vue')
        const container = document.createElement('div')
        container.id = HOST_CONTAINER_ID
        document.body.appendChild(container)
        const app = createApp(AiEditDiffDialog)
        app.mount(container)
        hostApp = app
        hostContainer = container
        return true
    } catch (error) {
        logger.error('[AI 编辑] 挂载对话框宿主失败', error)
        disposeAiEditHost()
        return false
    }
}

/** 是否已挂载对话框宿主（测试断言） */
export function isAiEditHostMounted(): boolean {
    return hostApp !== null
}

/**
 * 卸载 AI 编辑对话框宿主（应用卸载 / 测试清理用）。幂等，可再次 open 重新挂载。
 * 关闭对话框本身只切显隐，不调用本函数。
 */
export function disposeAiEditHost(): void {
    if (hostApp !== null) {
        try {
            hostApp.unmount()
        } catch (error) {
            logger.warn('[AI 编辑] 卸载对话框宿主失败', error)
        }
        hostApp = null
    }
    if (hostContainer !== null) {
        hostContainer.remove()
        hostContainer = null
    }
    closeAiEditDialogState()
}

/** 执行链路单例（全局 busy 状态由 `aiEditState` 保证不并发） */
const controller = useAiEditActions()

/**
 * 执行一个 AI 编辑动作（右键菜单 / 命令面板唯一入口）。
 *
 * @param actionId 动作 id（共享注册表 `AI_EDIT_ACTIONS`）
 * @param input 可选上下文快照（缺省从编辑器实时读取；测试注入）
 */
export async function runAiEditAction(
    actionId: string,
    input?: AiEditSessionInput
): Promise<AiEditRunResult> {
    if (!(await ensureAiEditHost())) {
        return {
            ok: false,
            code: 'HOST_UNAVAILABLE',
            actionId,
            messageKey: 'editorUi.aiEdit.status.requestFailed'
        }
    }
    return controller.runAction(actionId, input)
}

/** 读取 AI 模型是否可用（AI 已启用且至少 1 个模型）；读取失败按不可用处理 */
async function isModelConfigured(): Promise<boolean> {
    try {
        const result = await readLlmAiModelCatalog()
        return (
            result.status === 'ready' && result.catalog.enabled && result.catalog.models.length > 0
        )
    } catch {
        return false
    }
}

/**
 * 弹出「AI 编辑」分组菜单（编辑器右键菜单项 / 命令面板可复用）。
 *
 * @param anchor 屏幕坐标（缺省取活动编辑器/窗口中心）
 */
export async function openAiEditContextMenu(anchor?: AiEditMenuAnchor): Promise<void> {
    if (typeof document === 'undefined') {
        return
    }
    const point = anchor ?? resolveDefaultAnchor()
    const documentPath = llmWikiEditorContext.documentPath
    const rawReadonly = isAiEditRawReadonly(documentPath)
    // raw 只读时无需再查模型配置（动作已全禁用），避免多一次 IPC
    const modelConfigured = rawReadonly ? true : await isModelConfigured()
    const items = buildAiEditMenuItems(
        { rawReadonly, modelConfigured, busy: aiEditState.running },
        {
            onSelectAction: (actionId) => {
                void runAiEditAction(actionId)
            }
        }
    )
    try {
        const { default: ContextMenu } = await import('@imengyu/vue3-context-menu')
        ContextMenu.showContextMenu({ x: point.x, y: point.y, items })
    } catch (error) {
        logger.error('[AI 编辑] 弹出分组菜单失败', error)
    }
}

/** 关闭 AI 编辑对话框（命令面板/测试用；等价于对话框「取消/关闭」） */
export function closeAiEditDialog(): void {
    closeAiEditDialogState()
}

/** 对话框标题 i18n key（供宿主/测试引用，避免散落字面量） */
export const AI_EDIT_MENU_TITLE_KEY = 'editorUi.aiEdit.menuTitle'

/** 菜单标题文案（编辑器动作 label 使用，语言切换后重新取值） */
export function getAiEditMenuTitle(): string {
    return t(AI_EDIT_MENU_TITLE_KEY)
}

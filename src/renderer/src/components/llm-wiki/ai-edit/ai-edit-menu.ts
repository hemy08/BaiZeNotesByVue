/**
 * 1.5.8 Wave 4a：AI 编辑右键菜单构建（5 类二级分组 + P0 优先）
 *
 * ## 结构（需求 §2.6 风险缓解：不做 30 项平铺）
 * ```
 * AI 编辑（Monaco 原生右键菜单入口，见 components/Markdown/editor/ai-edit-editor-action.ts）
 *   ├─ 改写 ▸ 改写 / 润色 / 纠错 / 缩写 / 扩写 / 语气调整 / 去重精简
 *   ├─ 翻译 ▸ 翻译为英文 / 翻译为中文 / 双语对照 / 术语表提取
 *   ├─ 结构 ▸ 转表格 / 转 Mermaid 流程图 / 转 Mermaid 时序图·思维导图 / 转列表·待办 /
 *   │          转代码块 / 格式化片段 / 生成 front matter
 *   ├─ 生成 ▸ 摘要 / 标题生成 / 大纲生成 / 续写 / 问答对生成 / 表格数据生成
 *   └─ 分析 ▸ 提取关键词·标签 / 提取待办事项 / 阅读笔记提纲 / 批判性审阅 / 双链建议 / 写作风格检查
 * ```
 * - 每个分类内按优先级排序（P0 → P1 → P2），组内保持注册表顺序；
 * - 无模型配置 / raw 只读 / 有动作进行中：顶部展示一条禁用提示并置灰全部动作；
 * - 点击动作项 → `onSelectAction(id)`（由宿主 `index.ts` 打开统一执行链路）。
 *
 * ## 边界
 * - 纯构建函数（返回 `@imengyu/vue3-context-menu` 的 `MenuItem[]`）+ i18n 解析，
 *   不读 IPC、不启动执行；`translate` 可注入（单测断言用）。
 */
import type { MenuItem } from '@imengyu/vue3-context-menu'
import {
    AI_EDIT_ACTION_CATEGORIES,
    getAiEditActionsByCategory,
    getAiEditCategoryNameKey,
    type AiEditActionCategory,
    type AiEditActionDefinition,
    type AiEditPriority
} from '../../../../../shared/constants/ai/ai-edit-actions'
import { t } from '../../../common/i18n'

/** 菜单可用性上下文（由宿主读取：raw 守卫 / 模型配置 / 执行中状态） */
export interface AiEditMenuContext {
    /** 当前文档位于 raw/（llm-wiki 只读层） */
    rawReadonly: boolean
    /** 已配置可用 AI 模型（AI 已启用且模型列表非空） */
    modelConfigured: boolean
    /** 是否有 AI 编辑动作进行中（防重复触发） */
    busy: boolean
}

/** 菜单交互回调 */
export interface AiEditMenuHandlers {
    /** 选中某个动作（宿主执行 `runAiEditAction`） */
    onSelectAction: (actionId: string) => void
    /** 翻译函数（缺省渲染层 `t`；单测可注入） */
    translate?: (key: string) => string
}

/** 优先级排序权重（P0 优先） */
const PRIORITY_RANK: Record<AiEditPriority, number> = {
    P0: 0,
    P1: 1,
    P2: 2
}

/** 状态提示 i18n key（与执行链路 `AI_EDIT_STATUS_KEYS` 同键） */
const MENU_STATUS_KEYS = {
    busy: 'editorUi.aiEdit.status.busy',
    rawReadonly: 'editorUi.aiEdit.status.rawReadonly',
    noModel: 'editorUi.aiEdit.status.noModel'
} as const

/** 分类内按优先级排序（P0 优先；同优先级保持注册表顺序） */
function sortActionsByPriority(
    actions: readonly AiEditActionDefinition[]
): readonly AiEditActionDefinition[] {
    return [...actions].sort(
        (left, right) => PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority]
    )
}

/** 菜单是否禁用全部动作 */
function isMenuDisabled(context: AiEditMenuContext): boolean {
    return context.rawReadonly || !context.modelConfigured || context.busy
}

/** 构建单个分类的子菜单项（动作列表） */
function buildCategoryItems(
    category: AiEditActionCategory,
    context: AiEditMenuContext,
    handlers: AiEditMenuHandlers,
    translate: (key: string) => string
): MenuItem[] {
    const disabled = isMenuDisabled(context)
    return sortActionsByPriority(getAiEditActionsByCategory(category)).map((action) => ({
        label: translate(action.nameKey),
        disabled,
        onClick: () => handlers.onSelectAction(action.id)
    }))
}

/**
 * 构建「AI 编辑」分组菜单。
 *
 * @param context 可用性上下文（raw 只读 / 模型配置 / 执行中）
 * @param handlers 选中动作回调 + 可选翻译函数
 * @returns 5 个分类二级菜单（依赖/阻塞时顶部追加禁用提示与分隔线）
 */
export function buildAiEditMenuItems(
    context: AiEditMenuContext,
    handlers: AiEditMenuHandlers
): MenuItem[] {
    const translate = handlers.translate ?? t
    const items: MenuItem[] = []
    // 阻塞提示（禁用项）：raw 只读 / 无模型 / 执行中，按优先级各展示一条
    if (context.rawReadonly) {
        items.push({ label: translate(MENU_STATUS_KEYS.rawReadonly), disabled: true })
    }
    if (!context.modelConfigured) {
        items.push({ label: translate(MENU_STATUS_KEYS.noModel), disabled: true })
    }
    if (context.busy) {
        items.push({ label: translate(MENU_STATUS_KEYS.busy), disabled: true })
    }
    if (items.length > 0) {
        items.push({ divided: 'self' })
    }
    for (const category of AI_EDIT_ACTION_CATEGORIES) {
        items.push({
            label: translate(getAiEditCategoryNameKey(category)),
            children: buildCategoryItems(category, context, handlers, translate)
        })
    }
    return items
}

/**
 * 菜单是否允许执行动作（供测试/宿主快速判断；与菜单置灰口径一致）。
 */
export function canRunAiEditMenuAction(context: AiEditMenuContext): boolean {
    return !isMenuDisabled(context)
}

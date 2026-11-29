/**
 * AI 助手配置对话框 —— 左侧导航树数据与纯函数（1.5.7 体验调整）
 *
 * 用户需求：AI 助手配置页面改为左右分栏，左侧导航树分「模型 / MCP / API」三类。
 * 本文件承载导航项的唯一真源与键盘焦点移动算法（不依赖 Vue / DOM，便于单测）：
 * - 导航项 id / 图标 / i18n labelKey 常量表（I18N-07：动态键必须有常量表 + 组件测试守护）；
 * - 上下键循环移动（含首尾回绕）、Home / End 定位；
 * - 默认选中项 = 模型页（配置主路径）。
 *
 * 组件（`AiAssistantPanel.vue`）只消费本文件导出的数据与函数，不再内联导航项文案/顺序。
 */

/** 左侧导航节点标识（三类：模型 / MCP / API） */
export type AiAssistantNavId = 'models' | 'mcp' | 'api'

/** 单个导航树节点（图标为纯装饰 emoji，labelKey 由渲染层 t() 解析） */
export interface AiAssistantNavItem {
    id: AiAssistantNavId
    /** 装饰性图标（aria-hidden，不进入无障碍名称） */
    icon: string
    /** i18n 键（`dialogRenderer.aiAssistant.*`；必须在 zh-CN / en-US 词典同时存在） */
    labelKey: string
}

/**
 * 导航树三类节点（顺序即界面顺序；`data-nav-id` 供测试与焦点定位使用）。
 * 说明：MCP / API 为通用缩写（中英一致，不翻译），仅「模型」走词典。
 */
export const AI_ASSISTANT_NAV_ITEMS: readonly AiAssistantNavItem[] = [
    { id: 'models', icon: '🧠', labelKey: 'dialogRenderer.aiAssistant.navModels' },
    { id: 'mcp', icon: '🔌', labelKey: 'dialogRenderer.aiAssistant.navMcp' },
    { id: 'api', icon: '🔑', labelKey: 'dialogRenderer.aiAssistant.navApi' }
] as const

/** 默认选中节点：模型（配置主路径，与改造前首屏一致） */
export const DEFAULT_AI_ASSISTANT_NAV_ID: AiAssistantNavId = 'models'

/** 导航项索引（非法 id 返回 -1；用于键盘移动与 CI 断言） */
export function getAiAssistantNavIndex(id: string): number {
    return AI_ASSISTANT_NAV_ITEMS.findIndex((item) => item.id === id)
}

/**
 * 上下方向键移动焦点：按 offset（-1 上移 / 1 下移）在导航项间移动，首尾循环。
 *
 * @param current 当前焦点节点 id（非法时回落默认节点）
 * @param offset -1 | 1
 * @returns 目标节点 id；导航项为空时回落默认 id（防御未来误删常量）
 */
export function moveAiAssistantNavFocus(
    current: AiAssistantNavId,
    offset: -1 | 1
): AiAssistantNavId {
    const total = AI_ASSISTANT_NAV_ITEMS.length
    if (total === 0) {
        return DEFAULT_AI_ASSISTANT_NAV_ID
    }
    const currentIndex = getAiAssistantNavIndex(current)
    const baseIndex =
        currentIndex < 0 ? getAiAssistantNavIndex(DEFAULT_AI_ASSISTANT_NAV_ID) : currentIndex
    const nextIndex = (baseIndex + offset + total) % total
    return AI_ASSISTANT_NAV_ITEMS[nextIndex].id
}

/** Home 键目标节点（首个导航项） */
export function getFirstAiAssistantNavId(): AiAssistantNavId {
    return AI_ASSISTANT_NAV_ITEMS[0]?.id ?? DEFAULT_AI_ASSISTANT_NAV_ID
}

/** End 键目标节点（末个导航项） */
export function getLastAiAssistantNavId(): AiAssistantNavId {
    return (
        AI_ASSISTANT_NAV_ITEMS[AI_ASSISTANT_NAV_ITEMS.length - 1]?.id ?? DEFAULT_AI_ASSISTANT_NAV_ID
    )
}

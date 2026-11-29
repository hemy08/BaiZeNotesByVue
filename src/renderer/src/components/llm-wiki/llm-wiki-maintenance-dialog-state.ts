/**
 * 1.5.8 Wave 4b：LLM Wiki 维护对话框共享状态（模块单例）。
 *
 * ## 为什么单独成模块
 * 入口有三处：命令面板 3 条命令（断链修复 / 孤儿页面 / raw 管理）与迁移结果页
 * 「修复断链」；宿主（`BatchCompileHost.vue`，工作区壳常驻）只负责挂载，对话框组件
 * 只读消费显隐与初始页签。状态模块让「命令 → 打开对话框到指定页签」不需要组件引用。
 *
 * ## 生命周期
 * - `openLlmWikiMaintenanceDialog(tab?)`：记录页签并打开（sequence 递增用于 `:key`
 *   强制重新挂载，保证每次打开都是干净的扫描状态）；
 * - `closeLlmWikiMaintenanceDialog()`：只切显隐；
 * - 测试清理调用 {@link resetLlmWikiMaintenanceDialogStateForTesting}。
 */
import { reactive } from 'vue'

/** 维护对话框页签 */
export type LlmWikiMaintenanceTab = 'links' | 'orphans' | 'raw'

/** 维护对话框共享状态 */
export interface LlmWikiMaintenanceDialogState {
    /** 是否展开 */
    visible: boolean
    /** 打开时定位的页签 */
    activeTab: LlmWikiMaintenanceTab
    /** 打开序号：多次打开时用于 `:key` 强制重新挂载（丢弃上一次扫描结果） */
    sequence: number
}

/** 模块单例状态（对话框只读渲染，写操作走下方函数） */
export const llmWikiMaintenanceDialogState = reactive<LlmWikiMaintenanceDialogState>({
    visible: false,
    activeTab: 'links',
    sequence: 0
})

/** 归一化页签（非法值回落 links） */
export function normalizeLlmWikiMaintenanceTab(value: unknown): LlmWikiMaintenanceTab {
    return value === 'orphans' || value === 'raw' ? value : 'links'
}

/** 打开维护对话框（可指定初始页签；递增序号强制重新挂载） */
export function openLlmWikiMaintenanceDialog(tab?: unknown): void {
    llmWikiMaintenanceDialogState.activeTab = normalizeLlmWikiMaintenanceTab(tab)
    llmWikiMaintenanceDialogState.sequence += 1
    llmWikiMaintenanceDialogState.visible = true
}

/** 关闭维护对话框（只切显隐；扫描结果随组件卸载丢弃） */
export function closeLlmWikiMaintenanceDialog(): void {
    llmWikiMaintenanceDialogState.visible = false
}

/** 仅供单元测试：重置模块单例状态 */
export function resetLlmWikiMaintenanceDialogStateForTesting(): void {
    llmWikiMaintenanceDialogState.visible = false
    llmWikiMaintenanceDialogState.activeTab = 'links'
    llmWikiMaintenanceDialogState.sequence = 0
}

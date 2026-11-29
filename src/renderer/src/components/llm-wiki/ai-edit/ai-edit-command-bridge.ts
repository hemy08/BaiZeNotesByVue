/**
 * 1.5.8 Wave 4a：命令面板 → AI 编辑动作的懒加载桥
 *
 * ## 为什么单独成模块
 * 命令注册表（`components/search/command-registry.ts`，构建期即被命令面板引入）只应做
 * 「命令元数据 + 回调」，不应把 AI 编辑执行链路（对话框 / BaseDialog / diff 视图 / Monaco 事务）
 * 拉进命令面板的同步 chunk。本桥函数内部**动态 import** `./index`，点击命令时才加载。
 *
 * ## 边界
 * - 只转发动作 id，不读编辑器 / 不发 IPC / 不构造会话；
 * - 执行失败不抛异常（对话框已展示可读错误），仅日志记录，避免命令面板出现未处理拒绝。
 */
import { logger } from '../../../common/logger'

/** 执行结果最小形状（避免静态依赖 index 的类型） */
export interface AiEditPaletteRunResult {
    ok: boolean
    code?: string
}

/** 动作执行函数（由 `./index` 的 `runAiEditAction` 提供） */
export type AiEditPaletteRunner = (actionId: string) => Promise<AiEditPaletteRunResult>

/** 懒加载器（单测可注入替身） */
export type AiEditPaletteRunnerLoader = () => Promise<AiEditPaletteRunner>

/** 默认懒加载器：动态 import 动作执行入口 */
const defaultRunnerLoader: AiEditPaletteRunnerLoader = async () => {
    const module = await import('./index')
    return (actionId: string) => module.runAiEditAction(actionId)
}

/**
 * 命令面板「AI 编辑：<动作名>」命令的执行入口。
 *
 * @param actionId 动作 id（共享注册表 `AI_EDIT_ACTIONS`）
 * @param loadRunner 懒加载器（缺省动态 import `./index`；单测注入）
 */
export async function runAiEditActionFromCommandPalette(
    actionId: string,
    loadRunner: AiEditPaletteRunnerLoader = defaultRunnerLoader
): Promise<void> {
    try {
        const runner = await loadRunner()
        const result = await runner(actionId)
        if (result && result.ok === false) {
            // 失败提示由对话框/编辑器链路承载（命令面板不重复弹错），这里仅记录
            logger.warn(
                `[AI 编辑] 命令面板动作执行未完成：${actionId}（${result.code ?? 'unknown'}）`
            )
        }
    } catch (error) {
        logger.error('[AI 编辑] 命令面板动作执行失败', error)
    }
}

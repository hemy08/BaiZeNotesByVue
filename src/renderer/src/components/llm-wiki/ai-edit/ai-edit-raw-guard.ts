/**
 * 1.5.8 Wave 4a：AI 编辑的 raw/ 只读守卫（渲染层预检查）
 *
 * ## 背景
 * `raw/` 原始资料在 llm-wiki 工作区模式下永久只读（主进程 `assertWorkspaceWritable` +
 * Path Guard 是最终权威）。AI 编辑直接经 Monaco 编辑事务修改**当前打开的文档**，不经过
 * 主进程写盘链路，因此需要在渲染层先做一次同口径预检查：raw/ 文档禁止发起 AI 编辑，
 * 右键菜单动作置灰、命令面板入口提示。
 *
 * ## 判定口径（保守原则）
 * - 仅 `llm-wiki` 工作区模式生效（`traditional` 模式零影响，与主进程守卫一致）；
 * - 无工作区根可用的渲染层按「路径段中出现 `raw` 即视为 raw/ 文档」保守判定：宁可误禁用
 *   一篇位于名为 raw 的普通目录中的笔记，也不允许把 AI 编辑写入 raw/（主进程兜底）；
 * - 编辑器路径仅为「工作区相对」无法判断时（空路径 = 未保存新文档）不拦截。
 *
 * ## 边界
 * - 纯函数 + 工作区模式只读消费；不发 IPC、不写盘、不缓存；
 * - 工作区模式可由调用方显式注入（单测/调用方已有快照时避免重复读取）。
 */
import {
    LLM_WIKI_RAW_DIR_NAME,
    normalizeWorkspaceMode,
    type WorkspaceMode
} from '../../../../../shared/constants/app/workspace-mode'
import { useWorkspaceMode } from '../../../composables/useWorkspaceMode'

/** raw 判定选项（缺省读取运行时工作区模式） */
export interface AiEditRawGuardOptions {
    /** 工作区模式；缺省读取 `useWorkspaceMode()` 的运行时单例 */
    workspaceMode?: WorkspaceMode
}

/** 把路径归一化为 posix 小写形式（Windows 盘符路径大小写不敏感） */
function normalizeComparablePath(value: string): string {
    return value.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '')
}

/** 路径段中是否存在 raw 目录段（大小写不敏感） */
function hasRawPathSegment(path: string): boolean {
    const segments = normalizeComparablePath(path).split('/')
    const rawName = LLM_WIKI_RAW_DIR_NAME.toLowerCase()
    return segments.some((segment) => segment.toLowerCase() === rawName)
}

/** 读取当前运行时工作区模式（读取失败按 traditional 处理，不阻断编辑） */
function readRuntimeWorkspaceMode(): WorkspaceMode {
    try {
        return normalizeWorkspaceMode(useWorkspaceMode().workspaceMode.value)
    } catch {
        return 'traditional'
    }
}

/**
 * 判断当前文档是否位于 raw/（llm-wiki 模式下的只读层）。
 *
 * @param documentPath 当前文档绝对路径（空 = 未保存新文档，不拦截）
 * @param options 工作区模式注入（单测/调用方快照）
 */
export function isLlmWikiRawDocumentPath(
    documentPath: unknown,
    options: AiEditRawGuardOptions = {}
): boolean {
    if (typeof documentPath !== 'string' || documentPath.trim().length === 0) {
        return false
    }
    const workspaceMode =
        options.workspaceMode !== undefined
            ? normalizeWorkspaceMode(options.workspaceMode)
            : readRuntimeWorkspaceMode()
    if (workspaceMode !== 'llm-wiki') {
        return false
    }
    return hasRawPathSegment(documentPath)
}

/**
 * AI 编辑是否因 raw/ 只读被禁用（语义化别名，供菜单/执行链路共用）。
 *
 * @param documentPath 当前文档绝对路径
 * @param options 工作区模式注入
 */
export function isAiEditRawReadonly(
    documentPath: unknown,
    options: AiEditRawGuardOptions = {}
): boolean {
    return isLlmWikiRawDocumentPath(documentPath, options)
}

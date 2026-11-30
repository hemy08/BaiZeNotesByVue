/**
 * 1.5.8 Wave 2：AI 写工具审批 diff 计算（渲染层，纯函数）
 *
 * ## 背景
 * 写工具审批框需要展示「现有内容 → 写入后内容」的行级 diff（write_file/create_page/
 * insert_generated），以及 apply_edit 的「原文片段 → 新文本」精确替换对比。主进程
 * `main/ai/diff.ts` 的 LCS 实现无法直接复用（主进程模块，渲染层导入会拉起 Node 依赖），
 * 因此本模块提供**渲染层专用**的轻量 LCS 行级 diff（与主进程同一算法与截断口径）。
 *
 * ## 边界
 * - 纯函数：不发起 IPC、不写盘、不依赖 DOM；
 * - 规模保护：旧/新行数乘积超过上限时降级为「整体删除 + 整体新增」，避免审批框卡顿；
 * - 输出行数上限 {@link AI_TOOL_DIFF_RENDER_MAX_LINES}，超出置 `truncated` 由 UI 提示。
 */
import type { AiDiffLine } from '../../../../../shared/types/ai'
import { AI_DIFF_MAX_LINES } from '../../../../../shared/constants/ai/ai'

/** LCS 动态规划最大单元格数（超出降级为粗略 diff） */
const MAX_DIFF_CELLS = 400_000

/** 审批框 diff 计算前的新旧总行数上限（超出降级） */
const MAX_TOTAL_LINES = 2_000

/** diff 结果（行 + 统计 + 截断标记） */
export interface AiToolDiffResult {
    lines: AiDiffLine[]
    truncated: boolean
    additions: number
    deletions: number
}

/** 拆分为行（统一换行；丢弃末尾空行，避免「文件末尾换行」被误判为改动） */
export function splitToolDiffLines(text: string): string[] {
    if (typeof text !== 'string' || text.length === 0) {
        return []
    }
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    const lines = normalized.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') {
        lines.pop()
    }
    return lines
}

/** 粗略 diff（规模过大时）：旧行全部删除 + 新行全部新增 */
function buildCoarseDiff(
    oldLines: readonly string[],
    newLines: readonly string[]
): AiToolDiffResult {
    const lines: AiDiffLine[] = []
    let truncated = false
    for (let index = 0; index < oldLines.length; index += 1) {
        if (lines.length >= AI_DIFF_MAX_LINES) {
            truncated = true
            break
        }
        lines.push({ type: 'del', content: oldLines[index], oldLine: index + 1 })
    }
    if (!truncated) {
        for (let index = 0; index < newLines.length; index += 1) {
            if (lines.length >= AI_DIFF_MAX_LINES) {
                truncated = true
                break
            }
            lines.push({ type: 'add', content: newLines[index], newLine: index + 1 })
        }
    }
    return {
        lines,
        truncated,
        additions: newLines.length,
        deletions: oldLines.length
    }
}

/**
 * 计算旧文本 → 新文本的行级 diff（LCS；规模过大降级为粗略 diff）。
 *
 * @param oldText 现有内容（新建文件传空串）
 * @param newText 写入后内容
 */
export function buildLineDiff(oldText: string, newText: string): AiToolDiffResult {
    const oldLines = splitToolDiffLines(oldText)
    const newLines = splitToolDiffLines(newText)
    if (oldLines.length + newLines.length > MAX_TOTAL_LINES) {
        return buildCoarseDiff(oldLines, newLines)
    }
    if (oldLines.length * newLines.length > MAX_DIFF_CELLS) {
        return buildCoarseDiff(oldLines, newLines)
    }
    const oldCount = oldLines.length
    const newCount = newLines.length
    // matrix[i][j] = oldLines[i..] 与 newLines[j..] 的 LCS 长度
    const matrix: Uint32Array[] = new Array(oldCount + 1)
    for (let i = 0; i <= oldCount; i += 1) {
        matrix[i] = new Uint32Array(newCount + 1)
    }
    for (let i = oldCount - 1; i >= 0; i -= 1) {
        const row = matrix[i]
        const nextRow = matrix[i + 1]
        for (let j = newCount - 1; j >= 0; j -= 1) {
            row[j] =
                oldLines[i] === newLines[j] ? nextRow[j + 1] + 1 : Math.max(nextRow[j], row[j + 1])
        }
    }
    const lines: AiDiffLine[] = []
    let additions = 0
    let deletions = 0
    let truncated = false
    let i = 0
    let j = 0
    while (i < oldCount || j < newCount) {
        if (lines.length >= AI_DIFF_MAX_LINES) {
            truncated = true
            break
        }
        if (i < oldCount && j < newCount && oldLines[i] === newLines[j]) {
            lines.push({
                type: 'context',
                content: oldLines[i],
                oldLine: i + 1,
                newLine: j + 1
            })
            i += 1
            j += 1
            continue
        }
        if (i < oldCount && (j >= newCount || matrix[i + 1][j] >= matrix[i][j + 1])) {
            lines.push({ type: 'del', content: oldLines[i], oldLine: i + 1 })
            deletions += 1
            i += 1
            continue
        }
        lines.push({ type: 'add', content: newLines[j], newLine: j + 1 })
        additions += 1
        j += 1
    }
    if (truncated) {
        for (let rest = i; rest < oldCount; rest += 1) {
            deletions += 1
        }
        for (let rest = j; rest < newCount; rest += 1) {
            additions += 1
        }
    }
    return { lines, truncated, additions, deletions }
}

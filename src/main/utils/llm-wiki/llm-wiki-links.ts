/**
 * 1.5.8 Wave 4b：LLM Wiki 断链自动修复服务（主进程，REQ-WIKI-01）
 *
 * ## 职责
 * - `previewLlmWikiLinkFixes()`：只读扫描 `<root>/wiki/` 下 Markdown 页面，找出**目标已
 *   失效**的 `[[Wiki 链接]]` / 相对 Markdown 与图片链接，再按「文件名 / 词干」在当前工作区
 *   的 `raw/`、`wiki/` 文件索引中反查候选目标，生成 `旧目标 → 新目标` 清单（不写盘）；
 * - `applyLlmWikiLinkFixes()`：**重新扫描（同口径权威结果）** → 写前快照（备份原文件到
 *   `userData/backups/llm-wiki-links/<logId>/`）→ 原子写回（tmp + rename）→ 记录操作日志
 *   （`userData/link-fixes/<timestamp>.json`）→ 返回逐文件结果；
 * - `rollbackLlmWikiLinkFixes()`：按操作日志把写前快照恢复回 wiki 页面（最近一次或指定
 *   logId），日志状态更新为 `rolled-back`。
 *
 * ## 为什么只写 wiki/
 * 迁移/编译的落点是 LLM Wiki 结构；`raw/` 是原始资料区，**任何情况下都不改写**。渲染层
 * 传入的页面清单只用于提示，apply 始终以主进程重新扫描的结果为准（不信任渲染层路径）。
 *
 * ## 安全边界（测试守护）
 * - 工作区根只取主进程 `appState.rootPath`（渲染层不传根）；
 * - 只处理 `<root>/wiki/` 子树内的 Markdown 普通文件：词法根内 + realpath 根内 + 非符号
 *   链接 + 非隐藏/回收目录（`.trash` / `.archive`）+ 单文件 ≤1 MiB；
 * - 断链扫描/替换只精确改写「目标片段」，不重排、不改写目标片段以外的内容；
 * - apply 前做范围上限（最多 100 个文件 / 原始内容合计 ≤16 MiB），快照失败的文件不写盘；
 * - 日志不含页面正文（只记录页面相对路径、字节数、快照文件名与替换条数）；
 * - 所有可预期失败返回结构化结果，不向渲染层抛异常/堆栈。
 */
import { promises as fs } from 'fs'
import * as path from 'path'
import { logger } from '../logger'
import {
    atomicWriteLlmWikiText,
    collectLlmWikiFiles,
    createLlmWikiLog,
    findLatestLlmWikiLog,
    LLM_WIKI_FS_ERROR,
    readLlmWikiLogRaw,
    resolveLlmWikiDepsRoot,
    resolveLlmWikiLogDir,
    resolveLlmWikiLogFilePath,
    resolveLlmWikiNow,
    safeLlmWikiRealpath,
    toPosixRelativePath,
    updateLlmWikiLog,
    type LlmWikiFsDeps
} from './llm-wiki-fs'
import { isSameOrWithin } from '../security/security'
import {
    LLM_WIKI_RAW_DIR_NAME,
    LLM_WIKI_WIKI_DIR_NAME
} from '../../../shared/constants/app/workspace-mode'
import type {
    LlmWikiBrokenLink,
    LlmWikiFixLinksFileResult,
    LlmWikiFixLinksMode,
    LlmWikiFixLinksRequest,
    LlmWikiFixLinksResult
} from '../../../shared/types/ipc'

/* ============================================================================
 * 一、常量与类型
 * ========================================================================== */

/** 断链扫描的最大 wiki 页面数（超出截断） */
export const LLM_WIKI_LINK_SCAN_MAX_FILES = 2_000

/** 单个 Markdown 页面参与断链扫描/修复的最大字节数（超限跳过，避免大文件拖死主进程） */
export const LLM_WIKI_LINK_MAX_FILE_BYTES = 1024 * 1024

/** 预览清单最大条数（完整计数放 total；UI 只渲染前 N 条） */
export const LLM_WIKI_LINK_MAX_ITEMS = 200

/** 单次 apply 最多改写的页面数（超出拒绝，提示分次处理） */
export const LLM_WIKI_LINK_APPLY_MAX_FILES = 100

/** 单次 apply 写前快照的原始内容合计上限（字节） */
export const LLM_WIKI_LINK_APPLY_MAX_TOTAL_BYTES = 16 * 1024 * 1024

/** 断链修复操作日志目录（相对 userData） */
export const LLM_WIKI_LINK_LOG_DIR_SEGMENT = 'link-fixes'

/** 写前快照目录（相对 userData） */
export const LLM_WIKI_LINK_BACKUP_DIR_SEGMENT = 'backups/llm-wiki-links'

/** 日志类型标记（回滚时校验，避免跨功能误用日志） */
export const LLM_WIKI_LINK_LOG_KIND = 'link-fix'

/** 日志状态 */
export type LlmWikiLinkFixLogStatus = 'applied' | 'rolled-back'

/** 操作日志中的单条文件映射（回滚依据；不含页面正文） */
export interface LlmWikiLinkFixLogEntry {
    /** wiki 页面工作区相对路径（POSIX 分隔符） */
    page: string
    /** 写前快照文件（绝对路径；位于 userData/backups/llm-wiki-links/<logId>/） */
    backupFile: string
    /** 原文件字节数 */
    bytes: number
    /** 替换的链接条数 */
    replaced: number
}

/** 操作日志记录（userData/link-fixes/<timestamp>.json） */
export interface LlmWikiLinkFixLogRecord {
    version: number
    kind: typeof LLM_WIKI_LINK_LOG_KIND
    id: string
    createdAt: string
    updatedAt?: string
    /** 工作区根（归一化绝对路径；回滚时校验） */
    rootPath: string
    status: LlmWikiLinkFixLogStatus
    rolledBackAt?: string
    entries: LlmWikiLinkFixLogEntry[]
}

/** 断链修复依赖（在通用依赖上追加备份目录注入；单测用临时目录） */
export interface LlmWikiLinkFixDeps extends LlmWikiFsDeps {
    /** 写前快照根目录（缺省 `userData/backups/llm-wiki-links`；null = 快照不可用） */
    backupDir?: string | null
}

/** 页面内的链接匹配（含精确替换区间） */
export interface LlmWikiLinkMatch {
    /** 行号（1-based） */
    line: number
    /** 列号（1-based，匹配起点） */
    column: number
    /** 整段链接语法（含 `[[..]]` / `[..](..)`）起始下标（含） */
    matchStart: number
    /** 整段链接语法结束下标（不含） */
    matchEnd: number
    /** 目标片段（不含角度括号）在 content 中的起始下标（含） */
    targetStart: number
    /** 目标片段结束下标（不含） */
    targetEnd: number
    /** 目标原文（已去角度括号；wiki 链接含 `|别名` / `#锚点`） */
    target: string
    /** 是否为 `[[Wiki 链接]]` */
    wiki: boolean
}

/** 内部扫描结果：清单 + 每个文件的替换后内容 */
interface LinkFixPlan {
    items: LlmWikiBrokenLink[]
    total: number
    /** 需要改写的文件（绝对路径 → 原内容 + 新内容 + 替换数） */
    files: Array<{
        absolutePath: string
        relativePath: string
        content: string
        nextContent: string
        replaced: number
    }>
}

/* ============================================================================
 * 二、链接解析（与迁移批次同一口径：围栏代码块不参与、行号保持原文）
 * ========================================================================== */

/** 去掉 Markdown 围栏代码块内容（保留行数，行号不偏移） */
function stripFencedCodeBlocks(content: string): string {
    const lines = content.split('\n')
    let fence: string | null = null
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]
        const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
        if (fence === null && match) {
            fence = match[1][0]
            lines[index] = ''
            continue
        }
        if (fence !== null) {
            if (match && match[1][0] === fence) {
                fence = null
            }
            lines[index] = ''
        }
    }
    return lines.join('\n')
}

/** `[[Wiki 链接]]` 正则（目标不含换行） */
const WIKI_LINK_PATTERN = /\[\[([^\]\n]+)\]\]/g

/** 行内链接/图片正则（与迁移批次一致；target 可为 `<...>` 包裹） */
const MARKDOWN_LINK_PATTERN =
    /!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g

/**
 * 提取 Markdown 内容中的链接匹配（纯函数，便于单测）。
 *
 * 同时返回 `[[Wiki 链接]]` 与行内链接/图片；围栏代码块内容不参与；行号/列号保持原文，
 * `targetStart/targetEnd` 指向可精确替换的目标片段（不含 `<...>` 角度括号）。
 */
export function findLlmWikiLinkMatches(content: string): LlmWikiLinkMatch[] {
    const stripped = stripFencedCodeBlocks(content)
    const newlinePositions: number[] = []
    for (let index = 0; index < stripped.length; index += 1) {
        if (stripped.charCodeAt(index) === 10) {
            newlinePositions.push(index)
        }
    }
    /** 任意下标 → 行号/列号（二分查找换行位置） */
    const locate = (matchIndex: number): { line: number; column: number } => {
        let low = 0
        let high = newlinePositions.length
        while (low < high) {
            const middle = (low + high) >> 1
            if (newlinePositions[middle]! < matchIndex) {
                low = middle + 1
            } else {
                high = middle
            }
        }
        const lineStart = low === 0 ? 0 : newlinePositions[low - 1]! + 1
        return { line: low + 1, column: matchIndex - lineStart + 1 }
    }
    const matches: LlmWikiLinkMatch[] = []
    for (const match of stripped.matchAll(WIKI_LINK_PATTERN)) {
        const target = match[1] ?? ''
        if (target.trim().length === 0) {
            continue
        }
        const matchIndex = match.index ?? 0
        const position = locate(matchIndex)
        const targetStart = matchIndex + 2
        matches.push({
            line: position.line,
            column: position.column,
            matchStart: matchIndex,
            matchEnd: matchIndex + match[0].length,
            targetStart,
            targetEnd: targetStart + target.length,
            target,
            wiki: true
        })
    }
    for (const match of stripped.matchAll(MARKDOWN_LINK_PATTERN)) {
        const fullText = match[0]
        const rawTarget = match[1] ?? ''
        if (rawTarget.trim().length === 0) {
            continue
        }
        const matchIndex = match.index ?? 0
        const closeIndex = fullText.indexOf('](')
        if (closeIndex < 0) {
            continue
        }
        let cursor = closeIndex + 2
        while (cursor < fullText.length && /\s/.test(fullText[cursor]!)) {
            cursor += 1
        }
        const wrapped = fullText[cursor] === '<'
        if (wrapped) {
            cursor += 1
        }
        const innerTarget = wrapped ? rawTarget.slice(1, -1) : rawTarget
        if (innerTarget.trim().length === 0) {
            continue
        }
        const innerLength = wrapped ? rawTarget.length - 2 : rawTarget.length
        const position = locate(matchIndex)
        matches.push({
            line: position.line,
            column: position.column,
            matchStart: matchIndex,
            matchEnd: matchIndex + fullText.length,
            targetStart: matchIndex + cursor,
            targetEnd: matchIndex + cursor + innerLength,
            target: innerTarget,
            wiki: false
        })
    }
    matches.sort((left, right) => left.targetStart - right.targetStart)
    return matches
}

/** 链接目标规范化后的路径部分（去锚点/查询串 + URL 解码；无法解析返回 null） */
function normalizeLinkPathPart(rawTarget: string): string | null {
    let target = rawTarget.trim()
    const hashIndex = target.indexOf('#')
    if (hashIndex >= 0) {
        target = target.slice(0, hashIndex)
    }
    const queryIndex = target.indexOf('?')
    if (queryIndex >= 0) {
        target = target.slice(0, queryIndex)
    }
    if (target.length === 0) {
        return null
    }
    try {
        target = decodeURIComponent(target)
    } catch {
        // 非法转义按原文处理
    }
    // 绝对路径 / 远程 URL / 协议链接不参与断链修复
    if (
        target.startsWith('/') ||
        target.startsWith('\\') ||
        /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target)
    ) {
        return null
    }
    return target
}

/** Wiki 链接的目标路径部分（去 `|别名` / `#锚点`；空返回 null） */
function normalizeWikiPathPart(rawTarget: string): string | null {
    const pipeIndex = rawTarget.indexOf('|')
    const hashIndex = rawTarget.indexOf('#')
    const indexes = [pipeIndex, hashIndex].filter((index) => index >= 0)
    const endIndex = indexes.length > 0 ? Math.min(...indexes) : rawTarget.length
    const target = rawTarget.slice(0, endIndex).trim()
    return target.length > 0 ? target : null
}

/** Markdown 链接目标的锚点/查询串后缀（`#x` / `?q=1`；无则空串） */
function readMarkdownTargetSuffix(rawTarget: string): string {
    const indexes = [rawTarget.indexOf('#'), rawTarget.indexOf('?')].filter((index) => index >= 0)
    if (indexes.length === 0) {
        return ''
    }
    return rawTarget.slice(Math.min(...indexes))
}

/** 常见扩展名补全候选（链接省略扩展名时） */
const LINK_TARGET_EXTENSION_CANDIDATES = ['.md', '.markdown', '.txt', '.html', '.htm'] as const

/** wiki 词干可接受的扩展名（去掉后作为 wiki 链接词干） */
const WIKI_STEM_EXTENSIONS = ['.md', '.markdown', '.txt'] as const

/** 去掉 wiki 词干扩展名（无匹配返回 null） */
function toWikiStem(fileName: string): string | null {
    const lower = fileName.toLowerCase()
    for (const extension of WIKI_STEM_EXTENSIONS) {
        if (lower.endsWith(extension) && lower.length > extension.length) {
            return fileName.slice(0, fileName.length - extension.length).toLowerCase()
        }
    }
    return null
}

/* ============================================================================
 * 三、工作区文件索引（raw/ + wiki/，供断链目标反查）
 * ========================================================================== */

/** 单个候选目标文件 */
interface LinkTargetCandidate {
    absolutePath: string
    relativePath: string
    name: string
    zone: 'raw' | 'wiki'
}

/** 目标反查索引 */
interface LinkTargetIndex {
    /** 按完整文件名（小写）索引（raw/ + wiki/；Markdown 相对链接反查用） */
    byName: Map<string, LinkTargetCandidate[]>
    /** 按 wiki 词干（小写，去掉 md/txt 扩展名）索引（仅 wiki/ 页面；wiki 链接可解析判定） */
    byWikiStem: Map<string, LinkTargetCandidate[]>
    /** 按标识符索引 raw/ 候选（Markdown 词干或完整文件名；wiki 链接转 Markdown 修复用） */
    rawByIdentifier: Map<string, LinkTargetCandidate[]>
}

/** 构建目标反查索引（raw/ + wiki/ 内普通文件；跳过回收目录与符号链接） */
async function buildLinkTargetIndex(root: string): Promise<LinkTargetIndex> {
    const byName = new Map<string, LinkTargetCandidate[]>()
    const byWikiStem = new Map<string, LinkTargetCandidate[]>()
    const rawByIdentifier = new Map<string, LinkTargetCandidate[]>()
    for (const directoryName of [LLM_WIKI_RAW_DIR_NAME, LLM_WIKI_WIKI_DIR_NAME]) {
        const collected = await collectLlmWikiFiles(root, {
            topDirectoryName: directoryName,
            extensions: []
        })
        for (const file of collected.files) {
            const candidate: LinkTargetCandidate = {
                absolutePath: file.absolutePath,
                relativePath: file.relativePath,
                name: file.name,
                zone: directoryName === LLM_WIKI_RAW_DIR_NAME ? 'raw' : 'wiki'
            }
            const name = candidate.name.toLowerCase()
            byName.set(name, [...(byName.get(name) ?? []), candidate])
            const stem = toWikiStem(candidate.name)
            if (candidate.zone === 'wiki') {
                if (stem !== null) {
                    byWikiStem.set(stem, [...(byWikiStem.get(stem) ?? []), candidate])
                }
            } else {
                const identifier = stem ?? name
                rawByIdentifier.set(identifier, [
                    ...(rawByIdentifier.get(identifier) ?? []),
                    candidate
                ])
            }
        }
    }
    return { byName, byWikiStem, rawByIdentifier }
}

/** 目标是否真实存在（相对源文件目录；含常见扩展名补全） */
async function linkTargetExists(sourceAbsolutePath: string, targetPath: string): Promise<boolean> {
    const direct = path.resolve(path.dirname(sourceAbsolutePath), targetPath)
    const candidates = [direct, ...LINK_TARGET_EXTENSION_CANDIDATES.map((ext) => direct + ext)]
    for (const candidate of candidates) {
        try {
            const stats = await fs.lstat(candidate)
            if (stats.isFile() && !stats.isSymbolicLink()) {
                return true
            }
        } catch {
            // 不存在继续尝试下一个候选
        }
    }
    return false
}

/** 把绝对路径转为相对源文件目录的 POSIX 相对链接 */
function toRelativeLinkTarget(sourceAbsolutePath: string, targetAbsolutePath: string): string {
    return path
        .relative(path.dirname(sourceAbsolutePath), targetAbsolutePath)
        .split(path.sep)
        .join('/')
}

/** wiki 链接标识符（去 md/txt 扩展名的词干；其它类型用完整文件名小写） */
function toWikiLinkIdentifier(pathPart: string): string {
    const name = pathPart.split('/').pop() ?? pathPart
    return toWikiStem(name) ?? name.toLowerCase()
}

/**
 * 判断 wiki 链接是否仍可解析。
 *
 * 口径与工作区索引一致：raw/ 被索引排除，wiki 链接按「全库 basename（去扩展名）唯一」
 * 解析——只有 wiki/ 页面词干命中才算未断链；raw/ 副本存在时该链接在真实预览中仍解析
 * 不到（这正是迁移后需要修复的断链）。
 */
function wikiLinkStillResolves(pathPart: string, index: LinkTargetIndex): boolean {
    return index.byWikiStem.has(toWikiLinkIdentifier(pathPart))
}

/** 单条链接的替换动作（替换 [start, end) 区间的原文） */
export interface LlmWikiLinkReplacement {
    /** 替换区间起点（含） */
    start: number
    /** 替换区间终点（不含） */
    end: number
    /** 替换文本 */
    text: string
    /** 预览清单条目 */
    item: LlmWikiBrokenLink
}

/**
 * 为单条断链构造替换动作（无安全候选返回 null）。
 *
 * - Markdown 相对链接：按文件名（唯一）在 raw/ + wiki/ 反查，改写为相对新目标的路径；
 * - Wiki 链接：断链时若同名 raw 副本唯一存在，转换为指向该副本的 Markdown 相对链接
 *   （`[[foo]]` → `[foo](../raw/foo.md)`；别名/锚点保留）——因为 raw/ 不参与 wiki 链接解析；
 * - 多候选（歧义）/无候选：保守跳过（不猜测）。
 */
function buildLinkReplacement(params: {
    match: LlmWikiLinkMatch
    /** 引用所在 wiki 页面工作区相对路径（预览清单展示用） */
    relativeFilePath: string
    sourceAbsolutePath: string
    index: LinkTargetIndex
}): LlmWikiLinkReplacement | null {
    const { match, relativeFilePath, sourceAbsolutePath, index } = params
    if (match.wiki) {
        const pathPart = normalizeWikiPathPart(match.target)
        if (pathPart === null) {
            return null
        }
        const candidates = index.rawByIdentifier.get(toWikiLinkIdentifier(pathPart)) ?? []
        if (candidates.length !== 1) {
            return null
        }
        const candidate = candidates[0]!
        const relativeTarget = toRelativeLinkTarget(sourceAbsolutePath, candidate.absolutePath)
        const pipeIndex = match.target.indexOf('|')
        const hashIndex = match.target.indexOf('#')
        const aliasPart = pipeIndex >= 0 ? match.target.slice(pipeIndex + 1).split('#')[0] : ''
        const anchorPart =
            hashIndex >= 0 ? `#${match.target.slice(hashIndex + 1).split('|')[0]}` : ''
        const label = aliasPart.length > 0 ? aliasPart : pathPart
        const markdownTarget = `${relativeTarget}${anchorPart}`
        return {
            start: match.matchStart,
            end: match.matchEnd,
            text: `[${label}](${markdownTarget})`,
            item: {
                file: relativeFilePath,
                line: match.line,
                oldTarget: match.target.slice(0, 200),
                newTarget: markdownTarget.slice(0, 200),
                kind: 'wiki',
                targetFile: candidate.relativePath,
                targetZone: candidate.zone
            }
        }
    }
    const pathPart = normalizeLinkPathPart(match.target)
    if (pathPart === null) {
        return null
    }
    const pathPartName = pathPart.split('/').pop() ?? ''
    if (pathPartName.length === 0) {
        return null
    }
    const candidates = index.byName.get(pathPartName.toLowerCase()) ?? []
    if (candidates.length !== 1) {
        return null
    }
    const candidate = candidates[0]!
    const relativeTarget = toRelativeLinkTarget(sourceAbsolutePath, candidate.absolutePath)
    const keepDotPrefix = match.target.startsWith('./') && !relativeTarget.startsWith('.')
    const nextTarget = `${keepDotPrefix ? './' : ''}${relativeTarget}${readMarkdownTargetSuffix(match.target)}`
    return {
        start: match.targetStart,
        end: match.targetEnd,
        text: nextTarget,
        item: {
            file: relativeFilePath,
            line: match.line,
            oldTarget: match.target.slice(0, 200),
            newTarget: nextTarget.slice(0, 200),
            kind: 'markdown',
            targetFile: candidate.relativePath,
            targetZone: candidate.zone
        }
    }
}

/**
 * 扫描 wiki/ 页面断链（内部权威结果，供 preview 与 apply 共用）。
 */
async function buildLinkFixPlan(root: string, realRoot: string): Promise<LinkFixPlan> {
    const wikiDirectory = path.join(root, LLM_WIKI_WIKI_DIR_NAME)
    const realWikiDirectory = await safeLlmWikiRealpath(wikiDirectory)
    if (realWikiDirectory === null || !isSameOrWithin(realWikiDirectory, realRoot)) {
        // 尚未初始化 wiki/：没有可修复页面（不是错误）
        return { items: [], total: 0, files: [] }
    }
    const collected = await collectLlmWikiFiles(root, {
        topDirectoryName: LLM_WIKI_WIKI_DIR_NAME,
        extensions: ['.md', '.markdown'],
        maxFiles: LLM_WIKI_LINK_SCAN_MAX_FILES
    })
    const index = await buildLinkTargetIndex(root)
    const items: LlmWikiBrokenLink[] = []
    const files: LinkFixPlan['files'] = []
    let total = 0
    for (const file of collected.files) {
        if (file.bytes > LLM_WIKI_LINK_MAX_FILE_BYTES) {
            continue
        }
        const realFile = await safeLlmWikiRealpath(file.absolutePath)
        if (realFile === null || !isSameOrWithin(realFile, realWikiDirectory)) {
            continue
        }
        let content: string
        try {
            content = await fs.readFile(file.absolutePath, 'utf-8')
        } catch (error) {
            logger.warn('[LLM Wiki 断链] 读取 wiki 页面失败，已跳过：', file.absolutePath, error)
            continue
        }
        const replacements: LlmWikiLinkReplacement[] = []
        for (const match of findLlmWikiLinkMatches(content)) {
            const pathPart = match.wiki
                ? normalizeWikiPathPart(match.target)
                : normalizeLinkPathPart(match.target)
            if (pathPart === null) {
                continue
            }
            const stillResolves = match.wiki
                ? wikiLinkStillResolves(pathPart, index)
                : await linkTargetExists(file.absolutePath, pathPart)
            if (stillResolves) {
                continue
            }
            const replacement = buildLinkReplacement({
                match,
                relativeFilePath: file.relativePath,
                sourceAbsolutePath: file.absolutePath,
                index
            })
            if (replacement === null) {
                continue
            }
            replacements.push(replacement)
        }
        if (replacements.length === 0) {
            continue
        }
        let nextContent = content
        // 从后往前替换，避免前面的替换影响后面的下标
        const sorted = [...replacements].sort((left, right) => right.start - left.start)
        for (const replacement of sorted) {
            nextContent =
                nextContent.slice(0, replacement.start) +
                replacement.text +
                nextContent.slice(replacement.end)
        }
        total += replacements.length
        for (const replacement of replacements) {
            if (items.length < LLM_WIKI_LINK_MAX_ITEMS) {
                items.push(replacement.item)
            }
        }
        files.push({
            absolutePath: file.absolutePath,
            relativePath: file.relativePath,
            content,
            nextContent,
            replaced: replacements.length
        })
    }
    files.sort((left, right) => left.relativePath.localeCompare(right.relativePath))
    return { items, total, files }
}

/* ============================================================================
 * 四、日志与依赖解析
 * ========================================================================== */

/** 归一化断链修复请求（非法返回 null） */
export function normalizeLlmWikiFixLinksRequest(payload: unknown): LlmWikiFixLinksRequest | null {
    if (payload === undefined || payload === null || typeof payload !== 'object') {
        return null
    }
    const record = payload as { mode?: unknown; logId?: unknown }
    const mode = record.mode
    if (mode !== 'preview' && mode !== 'apply' && mode !== 'rollback') {
        return null
    }
    if (record.logId === undefined || record.logId === null) {
        return { mode }
    }
    if (typeof record.logId !== 'string' || record.logId.trim().length === 0) {
        return null
    }
    return { mode, logId: record.logId.trim() }
}

/** 解析生效的备份目录（显式注入优先；undefined = 缺省 userData；null = 不可用） */
function resolveBackupDir(deps: LlmWikiLinkFixDeps): string | null {
    if (deps.backupDir === null) {
        return null
    }
    if (typeof deps.backupDir === 'string' && deps.backupDir.trim().length > 0) {
        return deps.backupDir
    }
    const userDataBase = resolveLlmWikiLogDir(
        { logDir: undefined, now: deps.now },
        LLM_WIKI_LINK_BACKUP_DIR_SEGMENT
    )
    return userDataBase
}

/** 校验并读取日志记录（缺失/损坏/类型或根不匹配返回结构化错误） */
async function readLinkFixLog(
    logDir: string,
    logId: string,
    root: string
): Promise<{ ok: true; record: LlmWikiLinkFixLogRecord } | { ok: false; error: string }> {
    const filePath = resolveLlmWikiLogFilePath(logDir, logId)
    if (filePath === null) {
        return { ok: false, error: LLM_WIKI_FS_ERROR.logNotFound }
    }
    const raw = await readLlmWikiLogRaw(logDir, logId)
    if (raw === null) {
        let exists = false
        try {
            await fs.lstat(filePath)
            exists = true
        } catch {
            // 不存在：返回 logNotFound
        }
        return {
            ok: false,
            error: exists ? LLM_WIKI_FS_ERROR.logInvalid : LLM_WIKI_FS_ERROR.logNotFound
        }
    }
    if (raw.kind !== LLM_WIKI_LINK_LOG_KIND || !Array.isArray(raw.entries)) {
        return { ok: false, error: LLM_WIKI_FS_ERROR.logInvalid }
    }
    if (typeof raw.rootPath !== 'string' || raw.rootPath !== root) {
        return { ok: false, error: LLM_WIKI_FS_ERROR.logRootMismatch }
    }
    return { ok: true, record: raw as unknown as LlmWikiLinkFixLogRecord }
}

/** 查找最近一次未回滚的断链修复日志 */
async function findLatestAppliedLinkFixLog(
    logDir: string,
    root: string
): Promise<{ id: string; record: LlmWikiLinkFixLogRecord } | null> {
    const found = await findLatestLlmWikiLog(
        logDir,
        (record) =>
            record.kind === LLM_WIKI_LINK_LOG_KIND &&
            record.status === 'applied' &&
            record.rootPath === root
    )
    if (found === null) {
        return null
    }
    return { id: found.id, record: found.record as unknown as LlmWikiLinkFixLogRecord }
}

/* ============================================================================
 * 五、对外服务入口
 * ========================================================================== */

/** 失败结果构造 */
function failLinkResult(mode: LlmWikiFixLinksMode | null, error: string): LlmWikiFixLinksResult {
    return { ok: false, mode, items: [], total: 0, files: [], logId: null, restored: 0, error }
}

/**
 * 断链预览（`LLM_WIKI.FIX_LINKS`，mode=preview）。
 */
export async function previewLlmWikiLinkFixes(
    deps: LlmWikiLinkFixDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return failLinkResult('preview', resolution.error)
    }
    const plan = await buildLinkFixPlan(resolution.root, resolution.realRoot)
    return {
        ok: true,
        mode: 'preview',
        items: plan.items,
        total: plan.total,
        files: [],
        logId: null,
        restored: 0
    }
}

/**
 * 批量应用断链修复（`LLM_WIKI.FIX_LINKS`，mode=apply）。
 *
 * 重新扫描 → 范围上限校验 → 写前快照 → 原子写 → 操作日志 → 逐文件结果。
 */
export async function applyLlmWikiLinkFixes(
    deps: LlmWikiLinkFixDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return failLinkResult('apply', resolution.error)
    }
    const logDir = resolveLlmWikiLogDir(deps, LLM_WIKI_LINK_LOG_DIR_SEGMENT)
    if (logDir === null) {
        return failLinkResult('apply', LLM_WIKI_FS_ERROR.logUnavailable)
    }
    const backupDir = resolveBackupDir(deps)
    if (backupDir === null) {
        return failLinkResult('apply', LLM_WIKI_FS_ERROR.logUnavailable)
    }
    const plan = await buildLinkFixPlan(resolution.root, resolution.realRoot)
    if (plan.files.length === 0) {
        return {
            ok: true,
            mode: 'apply',
            items: plan.items,
            total: plan.total,
            files: [],
            logId: null,
            restored: 0
        }
    }
    if (plan.files.length > LLM_WIKI_LINK_APPLY_MAX_FILES) {
        return failLinkResult(
            'apply',
            `本次需修改 ${plan.files.length} 个页面，超过单次 ${LLM_WIKI_LINK_APPLY_MAX_FILES} 个上限；请分次处理。`
        )
    }
    const totalBytes = plan.files.reduce(
        (sum, file) => sum + Buffer.byteLength(file.content, 'utf8'),
        0
    )
    if (totalBytes > LLM_WIKI_LINK_APPLY_MAX_TOTAL_BYTES) {
        return failLinkResult('apply', '本次修复内容合计过大（超过 16 MiB 快照上限），请分次处理。')
    }
    const now = resolveLlmWikiNow(deps)
    const createdAt = now()
    const handle = await createLlmWikiLog(
        logDir,
        {
            version: 1,
            kind: LLM_WIKI_LINK_LOG_KIND,
            createdAt: createdAt.toISOString(),
            rootPath: resolution.root,
            status: 'applied',
            entries: []
        },
        createdAt
    )
    if (handle === null) {
        return failLinkResult('apply', LLM_WIKI_FS_ERROR.logUnavailable)
    }
    const logId = handle.id
    const backupRoot = path.join(backupDir, logId)
    const entries: LlmWikiLinkFixLogEntry[] = []
    const files: LlmWikiFixLinksFileResult[] = []
    let index = 0
    for (const file of plan.files) {
        index += 1
        const relativeDirectory = path
            .dirname(toPosixRelativePath(resolution.root, file.absolutePath))
            .replace(/^\.$/, '')
        const backupFile = path.join(
            backupRoot,
            ...relativeDirectory.split('/').filter((segment) => segment.length > 0),
            `${index}-${path.basename(file.absolutePath)}.bak`
        )
        try {
            await fs.mkdir(path.dirname(backupFile), { recursive: true })
            await fs.writeFile(backupFile, file.content, 'utf-8')
        } catch (error) {
            files.push({
                file: file.relativePath,
                replaced: 0,
                ok: false,
                error: `写前快照失败，已跳过该文件：${error instanceof Error ? error.message : String(error)}`
            })
            continue
        }
        try {
            await atomicWriteLlmWikiText(file.absolutePath, file.nextContent)
        } catch (error) {
            files.push({
                file: file.relativePath,
                replaced: 0,
                ok: false,
                error: `写入失败：${error instanceof Error ? error.message : String(error)}`
            })
            continue
        }
        entries.push({
            page: file.relativePath,
            backupFile,
            bytes: Buffer.byteLength(file.content, 'utf8'),
            replaced: file.replaced
        })
        files.push({ file: file.relativePath, replaced: file.replaced, ok: true })
    }
    const record: LlmWikiLinkFixLogRecord = {
        version: 1,
        kind: LLM_WIKI_LINK_LOG_KIND,
        id: logId,
        createdAt: createdAt.toISOString(),
        updatedAt: now().toISOString(),
        rootPath: resolution.root,
        status: 'applied',
        entries
    }
    await updateLlmWikiLog(handle, record as unknown as Record<string, unknown>)
    const failed = files.filter((file) => !file.ok).length
    return {
        ok: failed === 0,
        mode: 'apply',
        items: plan.items,
        total: plan.total,
        files,
        logId,
        restored: 0,
        ...(failed > 0 ? { error: `${failed} 个页面修复失败（已跳过），其余页面已写入。` } : {})
    }
}

/**
 * 回滚断链修复（`LLM_WIKI.FIX_LINKS`，mode=rollback）。
 *
 * 只接受本功能日志（kind/rootPath/status 校验）；备份文件必须位于本工作区的
 * `userData/backups/llm-wiki-links/<logId>/` 内，页面必须仍在 wiki/ 内，逐项失败跳过。
 */
export async function rollbackLlmWikiLinkFixes(
    payload: unknown,
    deps: LlmWikiLinkFixDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const normalized = normalizeLlmWikiFixLinksRequest(payload)
    if (normalized === null || normalized.mode !== 'rollback') {
        return failLinkResult('rollback', '回滚参数不合法（需要 mode=rollback 与可选 logId）。')
    }
    const resolution = await resolveLlmWikiDepsRoot(deps)
    if (!resolution.ok) {
        return failLinkResult('rollback', resolution.error)
    }
    const logDir = resolveLlmWikiLogDir(deps, LLM_WIKI_LINK_LOG_DIR_SEGMENT)
    if (logDir === null) {
        return failLinkResult('rollback', LLM_WIKI_FS_ERROR.logUnavailable)
    }
    const backupDir = resolveBackupDir(deps)
    if (backupDir === null) {
        return failLinkResult('rollback', LLM_WIKI_FS_ERROR.logUnavailable)
    }
    let logId = normalized.logId ?? null
    let record: LlmWikiLinkFixLogRecord
    if (logId === null) {
        const latest = await findLatestAppliedLinkFixLog(logDir, resolution.root)
        if (latest === null) {
            return failLinkResult('rollback', LLM_WIKI_FS_ERROR.noLog)
        }
        logId = latest.id
        record = latest.record
    } else {
        const outcome = await readLinkFixLog(logDir, logId, resolution.root)
        if (!outcome.ok) {
            return failLinkResult('rollback', outcome.error)
        }
        if (outcome.record.status !== 'applied') {
            return failLinkResult('rollback', '该操作记录已回滚过，或状态不可回滚。')
        }
        record = outcome.record
    }
    const wikiDirectory = path.join(resolution.root, LLM_WIKI_WIKI_DIR_NAME)
    const realWikiDirectory = await safeLlmWikiRealpath(wikiDirectory)
    if (realWikiDirectory === null || !isSameOrWithin(realWikiDirectory, resolution.realRoot)) {
        return failLinkResult('rollback', '当前工作区 wiki/ 目录不可用，无法回滚。')
    }
    const backupLogDirectory = path.join(backupDir, logId)
    const realBackupLogDirectory = await safeLlmWikiRealpath(backupLogDirectory)
    const realBackupRoot = await safeLlmWikiRealpath(backupDir)
    if (
        realBackupLogDirectory === null ||
        realBackupRoot === null ||
        !isSameOrWithin(realBackupLogDirectory, realBackupRoot)
    ) {
        return failLinkResult('rollback', LLM_WIKI_FS_ERROR.logInvalid)
    }
    const files: LlmWikiFixLinksFileResult[] = []
    let restored = 0
    for (const entry of record.entries) {
        const page = typeof entry.page === 'string' ? entry.page : ''
        const pageAbsolute = path.resolve(resolution.root, ...page.split('/'))
        if (page.length === 0 || !isSameOrWithin(pageAbsolute, wikiDirectory)) {
            files.push({ file: page, replaced: 0, ok: false, error: '页面不在 wiki/ 内，已拒绝' })
            continue
        }
        const backupFile = typeof entry.backupFile === 'string' ? entry.backupFile : ''
        const backupAbsolute = path.resolve(backupFile)
        if (backupFile.length === 0 || !isSameOrWithin(backupAbsolute, backupLogDirectory)) {
            files.push({ file: page, replaced: 0, ok: false, error: '快照路径不合法，已拒绝' })
            continue
        }
        let backupContent: string
        try {
            backupContent = await fs.readFile(backupAbsolute, 'utf-8')
        } catch (error) {
            files.push({
                file: page,
                replaced: 0,
                ok: false,
                error: `读取写前快照失败：${error instanceof Error ? error.message : String(error)}`
            })
            continue
        }
        try {
            const pageReal = await safeLlmWikiRealpath(pageAbsolute)
            if (pageReal !== null && !isSameOrWithin(pageReal, realWikiDirectory)) {
                files.push({
                    file: page,
                    replaced: 0,
                    ok: false,
                    error: '页面真实路径越界，已拒绝'
                })
                continue
            }
            await atomicWriteLlmWikiText(pageAbsolute, backupContent)
        } catch (error) {
            files.push({
                file: page,
                replaced: 0,
                ok: false,
                error: `恢复失败：${error instanceof Error ? error.message : String(error)}`
            })
            continue
        }
        restored += 1
        files.push({ file: page, replaced: 0, ok: true })
    }
    const allRestored = restored > 0 && restored === record.entries.length
    const updated: LlmWikiLinkFixLogRecord = allRestored
        ? {
              ...record,
              status: 'rolled-back',
              rolledBackAt: resolveLlmWikiNow(deps)().toISOString()
          }
        : { ...record, updatedAt: resolveLlmWikiNow(deps)().toISOString() }
    const logFilePath = resolveLlmWikiLogFilePath(logDir, logId)
    if (logFilePath !== null) {
        await updateLlmWikiLog(
            { id: logId, filePath: logFilePath },
            updated as unknown as Record<string, unknown>
        )
    }
    const failed = files.filter((file) => !file.ok).length
    return {
        ok: failed === 0,
        mode: 'rollback',
        items: [],
        total: 0,
        files,
        logId,
        restored,
        ...(failed > 0 ? { error: `${failed} 个页面恢复失败（已跳过）。` } : {})
    }
}

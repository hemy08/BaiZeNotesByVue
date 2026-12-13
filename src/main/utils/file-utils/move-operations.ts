/**
 * 文件 / 文件夹移动操作模块（主进程）
 *
 * 用户需求（2026-12-13）：左侧资源管理器支持文件移动，两种交互入口——
 * ① 右键「移动到…」弹窗选择目标目录；② 鼠标拖拽文件/文件夹到其他目录。
 * 本模块只负责主进程文件系统移动与状态迁移，渲染层交互经
 * `IPC.FILE_MANAGER.MOVE`（send，主窗口可信）调用 {@link MoveFileFolder}。
 *
 * ## 校验顺序（任一失败即提示并 return，禁止半更新）
 * 1. 入参防御：sourcePath / targetDir 必须为非空 string（渲染层载荷不可信）；
 * 2. Path Guard：源与目标目录都必须通过 `isPathAllowed`（工作区根 / 临时目录 /
 *    用户经系统对话框选择过的受信路径），越界走 `notifyPathAccessDenied`；
 * 3. 存在性：源必须存在（fs.stat）；目标必须是已存在目录；
 * 4. 语义校验（path.resolve + path.normalize 归一化比较）：源与目标同路径、目录移入
 *    自身/子目录、移动到源当前所在目录（无意义移动）一律拒绝；
 * 5. 工作区根拒绝：源等于 `appState.rootPath` 时不允许移动（工作区根不可搬移）；
 * 6. LLM Wiki L1（T1.3）：复用 `ensureWorkspaceWritable`——llm-wiki 模式下源与目标
 *    （含最终目标路径）都不得位于 `raw/` 只读子树；
 * 7. 最终目标路径（targetDir/basename）再次过 Path Guard 与文件名白名单，并拒绝覆盖同名项；
 * 8. 移动：`fsExtra.move`（默认不覆盖；跨盘时 fs-extra 自动回退为 copy+remove）。
 *
 * ## PF-05 / 目录刷新
 * 移动前后用 `beginSelfWrite` / `endSelfWrite` 标记自身改目录，watcher 回环事件合并到
 * 成功后统一的 `ScheduleReloadFromDisk()`（禁止复制 watcher 逻辑）。
 *
 * ## 活动文件迁移
 * 移动成功后，若当前活动文件正好是源文件或位于源目录子树内，直接改写
 * `appState.currentActiveFile.path/name` 到新路径：**不重读磁盘内容、不通知渲染层
 * 重新打开文件**，避免覆盖未保存修改。同时把 PF-17 磁盘签名迁移到新路径，让随后的
 * 目录刷新命中「磁盘未变化」快路径，不再无意义重读/重发整篇内容。
 *
 * ## Wiki 链接（尽力而为）
 * 文件移动（.md / .markdown / .txt）复用 Rename 已在用的两阶段计划：移动前
 * `buildWikiLinkRenamePlan`、成功后 `applyWikiLinkRenamePlan`，失败只 warn 不阻断移动。
 * 目录移动暂不更新 Wiki 链接（见 {@link MoveFileFolder} 内联注释与已知限制说明）。
 *
 * 依赖方向：move-operations → { shared, file-encoding, path-utils, dialog-helpers,
 * directory-tree } + security + app-state + llm-wiki 服务，均为叶子/单向依赖；
 * 本模块不依赖 file-operations.ts，避免形成循环。
 */

import path from 'path'
import { promises as fs } from 'fs'
import * as fsExtra from 'fs-extra'
import { appState } from '../app/app-state'
import { logger } from '../logger'
import { tMain } from '../i18n'
import { isPathAllowed, isSafeFileName } from '../security/security'
import { applyWikiLinkRenamePlan, buildWikiLinkRenamePlan } from '../llm-wiki/wiki-link-rename'
import { DescribeFileSystemError } from './file-encoding'
import { showErrorMessageBox } from './dialog-helpers'
import { ParserFileName } from './path-utils'
// CQ-7：路径守卫提示 / 自身写入抑制窗口 / PF-17 磁盘签名等共享小工具（叶子依赖）
import {
    beginSelfWrite,
    endSelfWrite,
    ensureWorkspaceWritable,
    notifyInvalidFileName,
    notifyPathAccessDenied,
    refreshActiveFileDiskStamp
} from './shared'
// CQ-7：PF-05 统一目录刷新调度（合并同一批目录变更）
import { ScheduleReloadFromDisk } from './directory-tree'

/** 可与 Wiki 链接联动更新的文本扩展名（与 Rename 的 B4 行为同口径） */
const WIKI_LINK_TEXT_EXTENSION_PATTERN = /\.(md|markdown|txt)$/i

/** 归一化路径用于比较：折叠 `.`/`..` 与重复分隔符，Windows 下大小写不敏感（与 Path Guard 同口径） */
function normalizeForCompare(inputPath: string): string {
    const normalized = path.normalize(path.resolve(inputPath))
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/**
 * child 是否等于 parent 或位于 parent 子树内（纯词法判定，不解析符号链接）。
 *
 * 用 `path.relative` 判定并显式排除 `..` / `..${sep}` 前缀，避免把名为 `..foo` 的
 * 普通子目录误判为父级逃逸（不能简单用 startsWith('..')）。
 */
function isSameOrWithin(child: string, parent: string): boolean {
    const relative = path.relative(path.resolve(parent), path.resolve(child))
    if (relative.length === 0) {
        return true
    }
    if (path.isAbsolute(relative) || relative === '..') {
        return false
    }
    return !relative.startsWith(`..${path.sep}`) && !relative.startsWith('../')
}

/**
 * 活动文件路径迁移（j 步）：源本身或源目录子树内的当前活动文件改为新路径。
 *
 * 只改路径与名称，不重读/覆盖 content，也不触发渲染层重新打开文件（避免丢未保存内容）；
 * 迁移后同步刷新 PF-17 磁盘签名（磁盘内容未变，新路径即可命中「未变化」快路径）。
 * 日志只记录路径（logger 自动脱敏主目录），不记录文件内容。
 *
 * @param sourcePath 移动前的源绝对路径
 * @param destPath 移动后的目标绝对路径
 * @param sourceIsDirectory 源是否为目录（目录才会做子树内活动文件映射）
 */
async function migrateActiveFileAfterMove(
    sourcePath: string,
    destPath: string,
    sourceIsDirectory: boolean
): Promise<void> {
    const activeFile = appState.currentActiveFile
    if (!activeFile || typeof activeFile.path !== 'string' || activeFile.path.length === 0) {
        return
    }
    const activeKey = normalizeForCompare(activeFile.path)
    const sourceKey = normalizeForCompare(sourcePath)
    const isSameFile = activeKey === sourceKey
    if (!isSameFile && !(sourceIsDirectory && isSameOrWithin(activeFile.path, sourcePath))) {
        return
    }
    const nextPath = isSameFile
        ? destPath
        : path.resolve(
              path.join(
                  destPath,
                  path.relative(path.resolve(sourcePath), path.resolve(activeFile.path))
              )
          )
    activeFile.path = nextPath
    activeFile.name = ParserFileName(nextPath)
    // PF-17：磁盘内容未变化，仅路径变更——把签名迁移到新路径，避免目录刷新重读整篇内容
    await refreshActiveFileDiskStamp(nextPath)
    logger.info('移动后已迁移当前活动文件路径（不重读内容）：', nextPath)
}

/**
 * 移动文件或文件夹到目标目录。
 *
 * 目标路径固定为 `targetDir/basename(sourcePath)`（保持原名称）；同名目标已存在时拒绝，
 * 不覆盖、不改名。跨盘移动由 fs-extra 内部回退为「复制 + 删除」。
 *
 * @param sourcePath 要移动的文件/文件夹绝对路径
 * @param targetDir 目标目录绝对路径（必须已存在）
 */
export async function MoveFileFolder(sourcePath: string, targetDir: string): Promise<void> {
    // a. 入参防御（渲染层载荷可能不是字符串/为空）：复用既有明确文案，不新增例外词条
    if (typeof sourcePath !== 'string' || sourcePath.trim().length === 0) {
        showErrorMessageBox(tMain('mainMsg.file.moveSourceNotFound'))
        return
    }
    if (typeof targetDir !== 'string' || targetDir.trim().length === 0) {
        showErrorMessageBox(tMain('mainMsg.file.moveTargetNotDirectory'))
        return
    }
    // 归一化为绝对路径后参与后续校验与磁盘操作（折叠 ../ 与重复分隔符）
    const source = path.resolve(sourcePath)
    const target = path.resolve(targetDir)

    // b. P1-AS-1：源与目标目录都必须在受信范围内，越界状态栏提示并中止
    if (!isPathAllowed(source)) {
        notifyPathAccessDenied(source, 'mainMsg.status.operationFailed')
        return
    }
    if (!isPathAllowed(target)) {
        notifyPathAccessDenied(target, 'mainMsg.status.operationFailed')
        return
    }

    // c. 源必须存在；目标必须是已存在目录（stat 失败同样按对应文案提示）
    let sourceStats: Awaited<ReturnType<typeof fs.stat>>
    try {
        sourceStats = await fs.stat(source)
    } catch {
        showErrorMessageBox(tMain('mainMsg.file.moveSourceNotFound'))
        return
    }
    let targetStats: Awaited<ReturnType<typeof fs.stat>>
    try {
        targetStats = await fs.stat(target)
    } catch {
        showErrorMessageBox(tMain('mainMsg.file.moveTargetNotDirectory'))
        return
    }
    if (!targetStats.isDirectory()) {
        showErrorMessageBox(tMain('mainMsg.file.moveTargetNotDirectory'))
        return
    }

    // d. 归一化比较：同一路径 / 目录移入自身或子目录 / 目标就是源当前所在目录
    const sourceKey = normalizeForCompare(source)
    const targetKey = normalizeForCompare(target)
    if (sourceKey === targetKey) {
        showErrorMessageBox(tMain('mainMsg.file.moveSameDirectory'))
        return
    }
    if (sourceStats.isDirectory() && isSameOrWithin(target, source)) {
        showErrorMessageBox(tMain('mainMsg.file.moveTargetInsideSource'))
        return
    }
    if (normalizeForCompare(path.dirname(source)) === targetKey) {
        showErrorMessageBox(tMain('mainMsg.file.moveSameDirectory'))
        return
    }

    // e. 工作区根不可移动（工作区根是所有受信路径的锚点）
    if (appState.rootPath && normalizeForCompare(appState.rootPath) === sourceKey) {
        showErrorMessageBox(tMain('mainMsg.file.moveRootNotAllowed'))
        return
    }

    // f. 1.5.7 LLM Wiki L1（T1.3）：llm-wiki 模式下 raw/ 只读——源（移出）与目标目录
    // （移入）都不得位于 raw/ 子树；traditional 模式零影响。
    if (!ensureWorkspaceWritable(source) || !ensureWorkspaceWritable(target)) {
        return
    }

    // g. 最终目标路径：再次过 Path Guard + 文件名白名单，并拒绝覆盖同名项
    const sourceBaseName = path.basename(source)
    const destPath = path.resolve(path.join(target, sourceBaseName))
    if (!isPathAllowed(destPath)) {
        notifyPathAccessDenied(destPath, 'mainMsg.status.operationFailed')
        return
    }
    if (!isSafeFileName(sourceBaseName)) {
        notifyInvalidFileName(sourceBaseName)
        return
    }
    // 防御纵深：最终写盘目标同样过 raw/ 只读守卫（targetDir 合法但 basename 拼接后仍可能命中）
    if (!ensureWorkspaceWritable(destPath)) {
        return
    }
    let destExists = true
    try {
        await fs.access(destPath)
    } catch {
        destExists = false
    }
    if (destExists) {
        // 目标已存在：复用既有明确文案，不覆盖磁盘内容
        showErrorMessageBox(tMain('mainMsg.file.fileOrFolderAlreadyExists', { path: destPath }))
        return
    }

    // PF-05：标记自身正在改目录，watcher 该窗口内的回环事件由下方统一刷新覆盖
    beginSelfWrite()
    let wikiMovePlan: Awaited<ReturnType<typeof buildWikiLinkRenamePlan>> | null = null
    // k. Wiki 链接（尽力而为）：仅单文件移动接入两阶段计划；目录移动不更新链接——
    // buildWikiLinkRenamePlan 每次都会重建整个工作区索引，若逐个子文件构建计划，
    // 成本随目录规模近似 O(n²) 且存在部分写回风险，故本期不覆盖（已知限制，见任务汇报）。
    // 必须在移动前构建：旧链接此时仍能解析到旧路径。
    if (
        !sourceStats.isDirectory() &&
        WIKI_LINK_TEXT_EXTENSION_PATTERN.test(source) &&
        appState.rootPath
    ) {
        try {
            wikiMovePlan = await buildWikiLinkRenamePlan(appState.rootPath, source, destPath)
        } catch (error) {
            logger.warn('[B4] 移动前构建 Wiki 链接更新计划失败（已跳过链接更新）：', error)
        }
    }
    try {
        // h. 移动（fs-extra 默认不覆盖；跨盘时内部回退为 copy + remove）
        await fsExtra.move(source, destPath)
    } catch (error) {
        // FE-32：文件系统错误码 → 中文可读原因（未知错误保留原文 + 错误码）
        showErrorMessageBox(
            tMain('mainMsg.file.moveFailed', { message: DescribeFileSystemError(error) })
        )
        return
    } finally {
        // PF-05：无论移动成功/失败都结束自身写入抑制窗口
        endSelfWrite()
    }

    // j. 活动文件路径迁移（必须，防保存到旧路径）：放在目录刷新调度之前
    await migrateActiveFileAfterMove(source, destPath, sourceStats.isDirectory())

    // B4：移动成功后再写回链接，失败时不产生半更新；单个文件失败只 warn
    if (wikiMovePlan && wikiMovePlan.updates.length > 0) {
        try {
            const applied = await applyWikiLinkRenamePlan(wikiMovePlan)
            if (applied.updatedFiles > 0) {
                logger.info(
                    `[B4] 移动后已更新 ${applied.updatedFiles} 个文件/${applied.replacements} 处 Wiki 链接`
                )
            }
            if (applied.failedFiles.length > 0) {
                logger.warn(`[B4] 有 ${applied.failedFiles.length} 个文件链接更新失败（已跳过）`)
            }
        } catch (error) {
            logger.warn('[B4] 应用 Wiki 链接更新计划失败（已跳过）：', error)
        }
    }

    logger.info('文件/文件夹移动成功：', source, '→', destPath)
    // i. PF-05：统一走 ScheduleReloadFromDisk，合并同一批目录变更，避免事件风暴下重复全量重扫
    ScheduleReloadFromDisk()
}

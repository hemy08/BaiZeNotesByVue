/**
 * 图片操作模块
 * 提供图片保存、复制链接等功能
 */

import { promises as fs } from 'fs'
import { clipboard } from 'electron'
import { ParseDirectoryPath } from './path-utils'
import { showErrorMessageBox } from './dialog-helpers'
// 4.4（M2）：图片路径越界提示与 file-utils/shared 的 notifyPathAccessDenied 是同一条
// 文案/类型，原独立实现 notifyImagePathDenied 已删除，统一复用共享 helper
// （name 参数非法时复用 notifyInvalidFileName，状态栏文案与原实现逐字一致、日志更准确）。
import { notifyInvalidFileName, notifyPathAccessDenied, notifyWorkspaceRawReadOnly } from './shared'
import { appState } from '../app/app-state'
import { tMain } from '../i18n'
// P1-AS-1：图片落盘同样受文件路径守卫约束（活动文件目录之外一律拒绝）
// 1.5.7 LLM Wiki L1：llm-wiki 模式下 raw/ 只读，图片写入同样受 T1.3 写入守卫约束
import {
    assertWorkspaceWritable,
    isPathAllowed,
    isSafeFileName,
    PathAccessDeniedError
} from '../security/security'
// 公共接口归位第 2 批：纯数字随机串迁移到 shared/utils/random（字符集与循环语义逐字对齐）
import { randomDigits } from '../../../shared/utils/random'
// 2026-12-13（粘贴图片手动命名）：用户显式输入的扩展名必须命中 shared 的图片扩展名白名单
import { IMAGE_EXTENSIONS } from '../../../shared/constants/files/file-extensions'
// 第 4 批 P3 清理：分隔符归一化复用 shared/utils/path.normalizeSlashes
//（FE-14：必须是全局替换，原 `replace('\\', '/')` 只替换首个反斜杠，嵌套目录会生成带反斜杠的链接）
import { normalizeSlashes } from '../../../shared/utils/path'

import path from 'path'

/**
 * 解析图片 Buffer
 * @param content Base64 图片内容
 * @returns 图片 Buffer 或 null
 */
function ParserImageBuffer(content: string): Buffer | null {
    const supportImages = [
        { prefix: 'data:image/png;base64,', reg: /^data:image\/png;base64,/ },
        { prefix: 'data:image/jpeg;base64,', reg: /^data:image\/jpeg;base64,/ },
        { prefix: 'data:image/gif;base64,', reg: /^data:image\/gif;base64,/ },
        { prefix: 'data:image/bmp;base64,', reg: /^data:image\/bmp;base64,/ },
        { prefix: 'data:image/x-icon;base64,', reg: /^data:image\/x-icon;base64,/ }
    ]
    for (const item of supportImages) {
        if (content.startsWith(item.prefix)) {
            const newContent = content.replace(item.reg, '')
            return Buffer.from(newContent, 'base64')
        }
    }

    return null
}

/**
 * 创建 images 目录
 * @returns images 目录路径；未打开文件或创建失败时返回空字符串
 */
async function CreateImagesDir(): Promise<string> {
    // P2 非空断言治理：图片保存/插入可能在文件被关闭后异步到达，
    // 这里显式判空并早退，避免 currentActiveFile!.path 在 null 时抛 TypeError。
    const activeFile = appState.currentActiveFile
    if (!activeFile || !activeFile.path) {
        showErrorMessageBox(tMain('mainMsg.file.noFileOpen'))
        return ''
    }
    const curDir = ParseDirectoryPath(activeFile.path)
    const outDir = path.join(curDir, 'images')
    // P1-AS-1：图片目录必须位于受信范围（活动文件目录/工作区/临时目录/对话框选择路径）；
    // 活动文件目录由 security.ts 依据「活动文件本身已受信」派生，正常场景不会被拒。
    if (!isPathAllowed(outDir)) {
        notifyPathAccessDenied(outDir)
        return ''
    }
    // 1.5.7 LLM Wiki L1（T1.3）：llm-wiki 模式下 raw/ 只读——禁止在 raw/ 内创建 images 目录
    try {
        assertWorkspaceWritable(appState.rootPath, outDir)
    } catch (error) {
        if (error instanceof PathAccessDeniedError) {
            notifyWorkspaceRawReadOnly(outDir)
            return ''
        }
        throw error
    }
    try {
        await fs.access(outDir)
    } catch {
        try {
            await fs.mkdir(outDir, { recursive: true })
        } catch (err) {
            showErrorMessageBox(
                tMain('mainMsg.file.createImagesDirFailed', { path: outDir, error: String(err) })
            )
            return ''
        }
    }

    return outDir
}

/**
 * 保存图片文件
 * @param outFilePath 输出文件路径
 * @param base64Image Base64 图片内容
 * @returns 是否保存成功
 */
async function SaveImagesFile(outFilePath: string, base64Image: string): Promise<boolean> {
    // P1-AS-1：写入目标必须在受信范围内（文件名由调用方经白名单校验，这里再守一层）。
    // 1.5.7 LLM Wiki L1（T1.3）：raw/ 只读守卫已在 CreateImagesDir 对 images 目录整体
    // 拦截（outFilePath 必位于 outDir 下），此处不再重复判定。
    if (!isPathAllowed(outFilePath)) {
        notifyPathAccessDenied(outFilePath)
        return false
    }
    const imgBuffer = ParserImageBuffer(base64Image)
    if (imgBuffer === null) {
        showErrorMessageBox(tMain('mainMsg.file.imageFormatUnsupported'))
        return false
    }

    try {
        await fs.writeFile(outFilePath, imgBuffer)
    } catch (err) {
        showErrorMessageBox(tMain('mainMsg.file.saveImageFailed', { error: String(err) }))
        return false
    }

    return true
}

/**
 * 保存图片数据到文件
 * @param name 文件名
 * @param base64Image Base64 图片内容
 * @returns 是否保存成功
 */
export async function SaveImageDataToFile(name: string, base64Image: string): Promise<boolean> {
    if (!appState.currentActiveFile) {
        showErrorMessageBox(tMain('mainMsg.file.noFileOpen'))
        return false
    }
    // P1-AS-1：渲染层传入的 name 可能是 `..\\..\\x.png` 等路径片段，先做文件名白名单校验
    if (!isSafeFileName(name)) {
        notifyInvalidFileName(name)
        return false
    }

    const outDir = await CreateImagesDir()
    if (outDir.length === 0) {
        return false
    }

    const outFilePath = path.join(outDir, name)
    try {
        await fs.access(outFilePath)
        showErrorMessageBox(tMain('mainMsg.file.fileAlreadyExists', { name }))
        // FE-30：目标图片已存在时提示错误后应返回 false（原实现返回 true，
        // 调用方会把「未落盘」误判为保存成功；与 InsertImagesToFile 的空串语义对齐）。
        return false
    } catch {
        return await SaveImagesFile(outFilePath, base64Image)
    }
}

/**
 * 手动命名时按 data URL MIME 补全扩展名（渲染层建议名不带扩展名，由主进程补全）。
 *
 * 补全映射只产出 shared `IMAGE_EXTENSIONS` 白名单内的扩展名：
 * png→`.png`、jpeg→`.jpg`、gif→`.gif`、bmp→`.bmp`、webp→`.webp`；
 * x-icon 及其它未知/不支持 MIME → `.png`（与既有自动随机文件名链路「一律 .png」兼容；
 * 白名单无 `.ico`，禁止产出 `.ico`）。图片内容是否可解析仍由 SaveImagesFile 的
 * ParserImageBuffer 兜底，本函数只决定文件名后缀。
 * @param base64Image 图片 data URL
 * @returns 小写、带点且在图片白名单内的扩展名
 */
function ParseImageExtensionFromDataUrl(base64Image: string): string {
    if (base64Image.startsWith('data:image/jpeg;base64,')) {
        return '.jpg'
    }
    if (base64Image.startsWith('data:image/gif;base64,')) {
        return '.gif'
    }
    if (base64Image.startsWith('data:image/bmp;base64,')) {
        return '.bmp'
    }
    if (base64Image.startsWith('data:image/webp;base64,')) {
        return '.webp'
    }
    // png / x-icon / 未知或不支持的 MIME：回落 .png（白名单内，与自动链路一致）
    return '.png'
}

/**
 * 归一化「粘贴图片手动命名」的用户输入（2026-12-13 用户需求，能力开关默认关闭）。
 *
 * 校验顺序（任一不通过即提示「文件名非法」并返回空串，调用方不再写盘）：
 * 1. 去首尾空白；空串 → 拒绝；
 * 2. 扩展名取 path.extname 并小写：
 *    - 无扩展名 → 按 data URL MIME 自动补全（见 ParseImageExtensionFromDataUrl）；
 *    - 有扩展名 → 必须命中 shared `IMAGE_EXTENSIONS` 白名单（大小写不敏感），否则拒绝
 *      （`.exe/.tiff` 等一律不落盘）；
 *    - `.png` 这类「整个名称就是点后缀」的隐藏文件（path.extname 为空）没有基础名 → 拒绝；
 * 3. 基础名（去扩展名）为空或仅点（如 `.png`、`..png`）→ 拒绝；
 * 4. 最终文件名必须通过既有 isSafeFileName（路径片段 / Windows 保留设备名 / 尾随点空格 /
 *    控制字符等），安全边界与 SaveImageDataToFile 完全一致、不放宽。
 * @param rawName 渲染层输入的原始文件名（可能带空白/扩展名/非法字符）
 * @param base64Image 图片 data URL（无扩展名时按 MIME 补全）
 * @returns 规范化后的文件名；非法时已提示并返回空字符串
 */
function NormalizeManualImageFileName(rawName: string, base64Image: string): string {
    const trimmed = rawName.trim()
    if (trimmed.length === 0) {
        notifyInvalidFileName(rawName)
        return ''
    }

    const rawExtension = path.extname(trimmed)
    // path.extname 对 `.png` / `.hidden` 这类隐藏文件返回空串（Windows 语义下点前缀不是扩展名）：
    // 去掉扩展名后没有基础名，按非法文件名拒绝（与需求「`.png` 拒绝」口径一致）。
    if (rawExtension.length === 0 && trimmed.startsWith('.')) {
        notifyInvalidFileName(rawName)
        return ''
    }

    const extension =
        rawExtension.length === 0
            ? ParseImageExtensionFromDataUrl(base64Image)
            : rawExtension.toLowerCase()
    // 用户显式输入的扩展名必须命中图片白名单（未知扩展名不落盘）
    if (rawExtension.length > 0 && !IMAGE_EXTENSIONS.includes(extension)) {
        notifyInvalidFileName(rawName)
        return ''
    }

    const baseName = rawExtension.length === 0 ? trimmed : trimmed.slice(0, -rawExtension.length)
    if (baseName.trim().length === 0 || baseName === '.' || baseName === '..') {
        notifyInvalidFileName(rawName)
        return ''
    }

    const normalizedName = baseName + extension
    if (!isSafeFileName(normalizedName)) {
        notifyInvalidFileName(normalizedName)
        return ''
    }
    return normalizedName
}

/**
 * 插入图片到文件
 * @param base64Image Base64 图片内容
 * @param fileName 可选：手动命名（2026-12-13 粘贴图片手动命名，能力开关默认关闭）；
 *                 不传时保持既有自动随机文件名行为
 * @returns 保存的文件名；失败返回空字符串
 */
export async function InsertImagesToFile(base64Image: string, fileName?: string): Promise<string> {
    if (!appState.currentActiveFile) {
        showErrorMessageBox(tMain('mainMsg.file.noFileOpen'))
        return ''
    }

    // 2026-12-13（用户需求）：粘贴图片手动命名分支。渲染层仅在能力开关开启时传第二参；
    // 未传时继续走下方既有自动随机文件名链路（行为逐字节不变）。
    if (typeof fileName === 'string') {
        const normalizedName = NormalizeManualImageFileName(fileName, base64Image)
        if (normalizedName.length === 0) {
            return ''
        }
        // 写盘复用既有 SaveImageDataToFile（内部 CreateImagesDir + SaveImagesFile）：
        // Path Guard / raw/ 只读守卫 / 图片格式解析 / 重名不覆盖全部沿用既有实现。
        return (await SaveImageDataToFile(normalizedName, base64Image)) ? normalizedName : ''
    }

    const outDir = await CreateImagesDir()
    if (outDir.length === 0) {
        return ''
    }

    // 公共接口归位第 2 批：16 位纯数字随机文件名片段改由 shared 的 randomDigits 生成
    const autoFileName = randomDigits(16) + '.png'
    const outFilePath = path.join(outDir, autoFileName)
    try {
        await fs.access(outFilePath)
        showErrorMessageBox(tMain('mainMsg.file.fileAlreadyExists', { name: autoFileName }))
        return ''
    } catch {
        if ((await SaveImagesFile(outFilePath, base64Image)) === false) {
            return ''
        }
        return autoFileName
    }
}

/**
 * 复制相对路径到剪贴板
 * @param toPath 目标路径
 */
export function CopyRelativePath(toPath: string): void {
    if (!appState.currentActiveFile) {
        showErrorMessageBox(tMain('mainMsg.file.openFileFirst'))
        return
    }
    let relative = path.relative(appState.currentActiveFile.path, toPath)
    if (relative.startsWith('../') || relative.startsWith('..\\')) {
        relative = relative.substring(3)
    }
    relative = normalizeSlashes(relative)
    clipboard.writeText(relative)
}

/**
 * 复制文件链接到剪贴板
 * @param toPath 目标路径
 */
export function CopyFileLink(toPath: string): void {
    if (!appState.currentActiveFile) {
        showErrorMessageBox(tMain('mainMsg.file.openFileFirst'))
        return
    }
    let relative = path.relative(appState.currentActiveFile.path, toPath)
    if (relative.startsWith('../') || relative.startsWith('..\\')) {
        relative = relative.substring(3)
    }
    let fileLink = '[' + path.basename(toPath) + '](' + relative + ')'
    fileLink = normalizeSlashes(fileLink)
    clipboard.writeText(fileLink)
}

/**
 * 复制图片链接到剪贴板
 * @param toPath 目标路径
 */
export function CopyImageLink(toPath: string): void {
    if (!appState.currentActiveFile) {
        showErrorMessageBox(tMain('mainMsg.file.openFileFirst'))
        return
    }
    let relative = path.relative(appState.currentActiveFile.path, toPath)
    if (relative.startsWith('../') || relative.startsWith('..\\')) {
        relative = relative.substring(3)
    }
    let fileLink = '![' + path.basename(toPath) + '](' + relative + ')'
    fileLink = normalizeSlashes(fileLink)
    clipboard.writeText(fileLink)
}

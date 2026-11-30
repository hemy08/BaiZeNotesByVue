/**
 * 1.5.7 设置菜单分类重组（方案 B）：「关于」对话框信息常量与外部链接打开链路。
 *
 * ## 常量集中（不在模板中内联 URL）
 * - 项目主页 / 版本发布页 / 许可文件地址全部来自本模块常量，模板只消费
 *   `openAboutLink(...)` 与展示用文案，符合「禁止硬编码内联 URL 于模板」约束；
 * - 仓库地址与主进程帮助菜单（`src/main/ipc/menu/menu-help.ts` 的 issues/home handler）
 *   一致：`https://github.com/hemy08/BaiZeNotesByVue`；
 * - 开源许可：仓库根 `LICENSE` 文件为 MIT License（Copyright (c) 2026 hemy08），
 *   此处仅展示名称/版权与仓库许可文件链接，不复制全文（避免双份真源漂移）。
 *
 * ## 外链打开链路
 * 沿用渲染层既有链路：`window.open(url, '_blank', ...)` → 主窗口
 * `webContents.setWindowOpenHandler` 拦截（`src/main/index.ts`）→
 * `isSafeExternalUrl` 白名单校验 → `openExternalSafely` 交给系统浏览器。
 * 不新增 IPC 通道，也不在主进程新增处理器。
 */

/** 项目主页（与主进程帮助菜单 home handler 同源） */
export const ABOUT_PROJECT_HOME_URL = 'https://github.com/hemy08/BaiZeNotesByVue'

/** 版本发布页（「检查更新」打开 GitHub Releases） */
export const ABOUT_RELEASES_URL = `${ABOUT_PROJECT_HOME_URL}/releases`

/** 仓库许可文件（「查看许可」打开仓库根 LICENSE） */
export const ABOUT_LICENSE_URL = `${ABOUT_PROJECT_HOME_URL}/blob/main/LICENSE`

/** 开源许可名称（真源：仓库根 LICENSE 文件首行） */
export const ABOUT_LICENSE_NAME = 'MIT License'

/**
 * 打开外部链接（渲染层统一入口）。
 *
 * - 非浏览器环境（jsdom 缺失 window.open 等）静默跳过，不抛异常；
 * - `noopener, noreferrer` 避免新窗口拿到 opener 引用（与仓库既有外链调用一致）；
 * - 实际打开由主进程 setWindowOpenHandler 的协议白名单兜底（主进程不信任渲染层入参）。
 *
 * @param url 目标 https 地址（来自本模块常量）
 */
export function openAboutLink(url: string): void {
    if (typeof window === 'undefined' || typeof window.open !== 'function') {
        return
    }
    window.open(url, '_blank', 'noopener, noreferrer')
}

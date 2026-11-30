import { fileMenuHandlers, codingMenuHandlers } from './menu-file'
import { editMenuHandlers } from './menu-edit'
import { viewMenuHandlers, insertMenuHandlers } from './menu-view'
import {
    toolsMenuHandlers,
    onlineMenuHandlers,
    githubMenuHandlers,
    aiMenuHandlers
} from './menu-tools'
import { helpMenuHandlers } from './menu-help'
// CQ-10：主进程统一日志出口。注意本文件另有 2 处 console.error/warn 被
// tests/unit/menu/menu-handle.test.ts 以「精确参数」断言（Unknown menu action / Error executing
// menu action），迁移会改变 console 实参形态导致断言失败，故按任务约定保留。
import { logger } from '../../utils/logger'
// 4.4（M2）：状态栏发送与错误文案归一化统一 helper。注意本文件不得静态 import i18n
// （启动早期加载链），因此只复用 status-notify 的纯发送/归一化能力，翻译仍走动态 import。
import { notifyStatus, toUserError } from '../../utils/ipc/status-notify'

export type MenuActionHandler = (mainWindow: Electron.CrossProcessExports.BrowserWindow) => unknown

/**
 * 1.5.7 菜单可配置化批次 B：动态菜单处理器节点。
 *
 * 背景：在线 / AI 导航 / GitHub 三个菜单的条目由用户配置决定（可增删改序、可禁用），
 * 动作 id 不再一一对应静态树路径，因此这三棵「handler 子树」改为动态节点：点击时按
 * **完整动作 id**（= 配置项 id）从 `menu-config-store` 查 URL（见 menu-tools.ts）。
 *
 * 约定：
 * - `resolve(action)` 同步返回 handler；handler 内部异步读取配置（menu-handle 的
 *   Promise 消费/错误上报逻辑对 async handler 已生效），避免在启动早期静态 import
 *   配置模块（沿用本文件既有的延迟加载约定）；
 * - 未命中（未知/已删除/禁用）与 URL 非法时 handler 不打开任何网页，只记录日志；
 * - 标记字段用普通布尔属性（不是 Symbol）便于测试替身构造，静态 handler 树的键全部是
 *   动作段名（小写/连字符），不存在 `dynamicMenuHandlers` 撞键。
 */
export interface DynamicMenuHandlerNode {
    readonly dynamicMenuHandlers: true
    resolve: (action: string) => MenuActionHandler
}

/** 判定动态菜单处理器节点（静态树节点 / 函数叶子一律返回 false） */
export function isDynamicMenuHandlerNode(value: unknown): value is DynamicMenuHandlerNode {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const candidate = value as { dynamicMenuHandlers?: unknown; resolve?: unknown }
    return candidate.dynamicMenuHandlers === true && typeof candidate.resolve === 'function'
}

// 菜单处理器树节点：叶子为处理函数，中间节点为按 id 索引的子树
type MenuHandlerValue = MenuActionHandler | MenuHandlerNode
interface MenuHandlerNode {
    [key: string]: MenuHandlerValue
}

class MenuActionParser {
    static parse(action: string): string[] {
        if (!action.startsWith('baize:menu:')) {
            return []
        }
        return action.split(':').slice(2)
    }

    static getMainMenu(action: string): string {
        return this.parse(action)[0] || ''
    }

    static getSubMenu(action: string): string {
        return this.parse(action)[1] || ''
    }

    static getActionName(action: string): string {
        const parts = this.parse(action)
        return parts[parts.length - 1] || ''
    }
}

// P2 死代码清理：
// - setting:* 四个设置对话框 handler 已删除（渲染层 menu_actions.ts 全部接管）；
// - plugins:* 整个子树已删除——渲染层 menu_actions.ts 对所有 plugins:* 动作 emit
//   EventBus 的 PLUGIN_TOOL_SHOW 直接展示组件，主进程 pluginsMenuHandlers 唯一实现
//   是向已无监听方的 'baize:dialog:open-plugin-tool' 通道 send，属死路径；
// - insert 树的 md-table/web-link 仍在渲染层拦截列表内，保持原剔除逻辑。
const insertHandlers: MenuHandlerNode = { ...insertMenuHandlers }
delete insertHandlers['md-table']
delete insertHandlers['web-link']

const menuHandlers = {
    file: fileMenuHandlers,
    edit: editMenuHandlers,
    view: viewMenuHandlers,
    coding: codingMenuHandlers,
    insert: insertHandlers,
    tools: toolsMenuHandlers,
    online: onlineMenuHandlers,
    ai: aiMenuHandlers,
    github: githubMenuHandlers,
    help: helpMenuHandlers
}

function findHandler(action: string): MenuActionHandler | undefined {
    const parts = MenuActionParser.parse(action)
    if (parts.length === 0) {
        return undefined
    }

    // 1.5.7 批次 B：在线 / AI 导航 / GitHub 为动态节点——动作 id 由用户配置决定
    //（可新增自定义条目），无法按 `:` 段展开为静态树；交给节点按完整动作 id 查询配置。
    const domainValue: unknown = (menuHandlers as Record<string, unknown>)[parts[0]]
    if (isDynamicMenuHandlerNode(domainValue)) {
        return domainValue.resolve(action)
    }

    let current: MenuHandlerNode = menuHandlers as unknown as MenuHandlerNode
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i]
        const value = current[part]
        if (!value) {
            return undefined
        }
        if (i === parts.length - 1) {
            return typeof value === 'function' ? value : undefined
        }
        if (typeof value === 'function') {
            return undefined
        }
        current = value
    }

    return undefined
}

/**
 * FE-08：把菜单动作失败文案写入状态栏（主窗口可能已销毁，全部判空 + 兜底）。
 * tMain 经动态 import 加载：menu-handle 被 handlers.ts 在启动早期引用，
 * 静态 import i18n 链会提前带入 config 模块（与既有 lazy import 约定一致）；
 * 翻译模块不可用时退化为直接展示原始错误信息（仅供排查，不阻塞提示）。
 * 4.4：发送统一走 notifyStatus（窗口判活/发送异常兜底由 helper 负责）。
 */
function notifyMenuActionError(
    mainWindow: Electron.CrossProcessExports.BrowserWindow | undefined,
    rawMessage: string
): void {
    const send = (message: string): void => {
        notifyStatus({ message, type: 'error' }, mainWindow)
    }

    if (rawMessage === 'No active file') {
        void import('../../utils/i18n.js')
            .then(({ tMain }) => tMain('mainMsg.status.noActiveFileSave'))
            .catch(() => rawMessage)
            .then(send)
        return
    }
    void import('../../utils/i18n.js')
        .then(({ tMain }) => tMain('mainMsg.status.menuActionFailed', { message: rawMessage }))
        .catch(() => rawMessage)
        .then(send)
}

/**
 * FE-08：菜单动作执行失败的统一上报。
 *
 * 1. 记录日志（保持原错误日志格式）；
 * 2. 经 STATUS_BAR_UPDATE 通知渲染层状态栏（窗口已销毁时静默跳过）；
 * 3. "无活动文件"这类已知受控错误给出明确文案（不从主进程把英文内部异常透出）。
 * 4.4：非 Error 的 reject 值统一经 toUserError 归一化（Error→message，字符串原样，
 * 其它→String），不再手写 describeMenuActionError。
 */
function reportMenuActionError(
    action: string,
    mainWindow: Electron.CrossProcessExports.BrowserWindow | undefined,
    error: unknown
): void {
    console.error('Error executing menu action: ', action, ', error: ', error)

    try {
        notifyMenuActionError(mainWindow, toUserError(error))
    } catch (notifyError) {
        // 上报失败（窗口销毁/IPC 不可用）不得再次抛出，避免异常循环
        logger.error('Failed to report menu action error: ', action, notifyError)
    }
}

export function HandleBaiZeMenuAction(
    action: string,
    mainWindow: Electron.CrossProcessExports.BrowserWindow
): void {
    const handler = findHandler(action)

    if (handler) {
        try {
            const result = handler(mainWindow)
            // FE-08：async 菜单 handler（保存/打开/导入等）的 Promise 必须消费，
            // 否则失败会成为主进程未处理 Promise 拒绝（用户也看不到提示）。
            if (result && typeof (result as Promise<unknown>).then === 'function') {
                void (result as Promise<unknown>).catch((error: unknown) => {
                    reportMenuActionError(action, mainWindow, error)
                })
            }
        } catch (error) {
            reportMenuActionError(action, mainWindow, error)
        }
    } else {
        console.warn('Unknown menu action: ', action)
    }
}

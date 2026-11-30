/**
 * 1.5.8 Wave 4b LLM Wiki 收尾：断链修复 / 孤儿页面清理 / raw 受控管理 IPC
 * （主进程侧，domain=llm-wiki，5 个 invoke）
 *
 * 链路（IPC-17 六步）：
 *   1. 常量：`IPC.LLM_WIKI.FIX_LINKS / SCAN_ORPHANS / CLEAN_ORPHANS / RAW_LIST / MANAGE_RAW`
 *      （shared/ipc-channels.ts）；
 *   2. 契约：`LlmWikiFixLinksRequest/Result / LlmWikiScanOrphansResult /
 *      LlmWikiCleanOrphansRequest/Result / LlmWikiRawListResult /
 *      LlmWikiManageRawRequest/Result` + IpcRequests / IpcResponses（shared/types/ipc.ts）；
 *   3. 白名单：build/generate/generate-preload-whitelist.js 生成（禁止手改）；
 *   4. 主进程：本模块注册 handler（withSenderCheck）→ utils/llm-wiki-links.ts（断链修复）、
 *      utils/llm-wiki-maintenance.ts（孤儿页面 + raw 受控管理）；
 *   5. 渲染层：common/llm-wiki-maintenance-actions.ts（IPC 适配 + 归一化）+
 *      components/llm-wiki/wiki/LlmWikiMaintenanceDialog.vue（命令面板 / 迁移结果页入口）；
 *   6. 测试：llm-wiki-maintenance-ipc / llm-wiki-links / llm-wiki-maintenance +
 *      通道命名/契约/白名单/注册门禁。
 *
 * 安全边界：
 * - 仅主窗口可信调用（withSenderCheck，`kind: 'handle'` 拒绝返回统一错误对象）；
 * - 工作区根只取主进程 `appState.rootPath`（渲染层不传根，无法指定任意目录）；
 * - 断链修复只写 wiki/、孤儿只在 wiki/ 内移动、raw 只在 raw/ 内移动，路径/符号链接校验
 *   全部在服务内部完成；所有失败返回结构化结果，不向渲染层抛异常/堆栈。
 */
import { IPC } from '../../../shared/ipc-channels'
import type {
    LlmWikiCleanOrphansResult,
    LlmWikiFixLinksResult,
    LlmWikiManageRawResult,
    LlmWikiRawListResult,
    LlmWikiScanOrphansResult
} from '../../../shared/types/ipc'
import { withSenderCheck } from '../../utils/ipc/ipc-security'
import {
    applyLlmWikiLinkFixes,
    normalizeLlmWikiFixLinksRequest,
    previewLlmWikiLinkFixes,
    rollbackLlmWikiLinkFixes,
    type LlmWikiLinkFixDeps
} from '../../utils/llm-wiki/llm-wiki-links'
import {
    cleanLlmWikiOrphans,
    listLlmWikiRawFiles,
    manageLlmWikiRawFile,
    rollbackLlmWikiOrphanCleanup,
    scanLlmWikiOrphans
} from '../../utils/llm-wiki/llm-wiki-maintenance'
import type { LlmWikiFsDeps } from '../../utils/llm-wiki/llm-wiki-fs'
import { ipcListenerManager } from '../ipc-listener-manager'

/** 监听台账组件 ID（与各独立域模块口径一致：global-<domain>-ipc） */
export const LLM_WIKI_MAINTENANCE_IPC_COMPONENT_ID = 'global-llm-wiki-maintenance-ipc'

/** 收尾 IPC 业务入口的可注入依赖（生产缺省取 appState / userData；单测注入替身） */
export interface LlmWikiMaintenanceIpcDeps {
    /** 工作区根（缺省 `appState.rootPath`；生产不传，单测可注入） */
    rootPath?: string
    /** 操作日志目录（各功能使用自己的目录段；显式注入主要供单测） */
    logDir?: string | null
    /** 断链修复写前快照目录（显式注入主要供单测） */
    backupDir?: string | null
    /** 时间源（日志 id / 时间戳；单测固定） */
    now?: () => Date
}

/** 透传给通用文件系统服务（字段同名，显式声明避免隐式耦合） */
function toFsDeps(deps: LlmWikiMaintenanceIpcDeps): LlmWikiFsDeps {
    return {
        rootPath: deps.rootPath,
        logDir: deps.logDir,
        now: deps.now
    }
}

/** 透传给断链修复服务（额外带快照目录） */
function toLinkFixDeps(deps: LlmWikiMaintenanceIpcDeps): LlmWikiLinkFixDeps {
    return {
        rootPath: deps.rootPath,
        logDir: deps.logDir,
        backupDir: deps.backupDir,
        now: deps.now
    }
}

/**
 * `LLM_WIKI.FIX_LINKS` 业务入口（按 mode 分派 preview / apply / rollback）。
 */
export async function llmWikiFixLinks(
    payload: unknown,
    deps: LlmWikiMaintenanceIpcDeps = {}
): Promise<LlmWikiFixLinksResult> {
    const normalized = normalizeLlmWikiFixLinksRequest(payload)
    if (normalized === null) {
        return {
            ok: false,
            mode: null,
            items: [],
            total: 0,
            files: [],
            logId: null,
            restored: 0,
            error: '断链修复参数不合法（需要 mode=preview|apply|rollback）。'
        }
    }
    if (normalized.mode === 'preview') {
        return previewLlmWikiLinkFixes(toLinkFixDeps(deps))
    }
    if (normalized.mode === 'apply') {
        return applyLlmWikiLinkFixes(toLinkFixDeps(deps))
    }
    return rollbackLlmWikiLinkFixes(payload, toLinkFixDeps(deps))
}

/** `LLM_WIKI.SCAN_ORPHANS` 业务入口（只读扫描） */
export async function llmWikiScanOrphans(
    deps: LlmWikiMaintenanceIpcDeps = {}
): Promise<LlmWikiScanOrphansResult> {
    return scanLlmWikiOrphans(toFsDeps(deps))
}

/** `LLM_WIKI.CLEAN_ORPHANS` 业务入口（按 mode 分派 archive / delete / rollback） */
export async function llmWikiCleanOrphans(
    payload: unknown,
    deps: LlmWikiMaintenanceIpcDeps = {}
): Promise<LlmWikiCleanOrphansResult> {
    const isRollback =
        typeof payload === 'object' &&
        payload !== null &&
        (payload as { mode?: unknown }).mode === 'rollback'
    if (isRollback) {
        return rollbackLlmWikiOrphanCleanup(payload, toFsDeps(deps))
    }
    return cleanLlmWikiOrphans(payload, toFsDeps(deps))
}

/** `LLM_WIKI.RAW_LIST` 业务入口（只读扫描） */
export async function llmWikiRawList(
    deps: LlmWikiMaintenanceIpcDeps = {}
): Promise<LlmWikiRawListResult> {
    return listLlmWikiRawFiles(toFsDeps(deps))
}

/** `LLM_WIKI.MANAGE_RAW` 业务入口（rename / delete / archive / rollback） */
export async function llmWikiManageRaw(
    payload: unknown,
    deps: LlmWikiMaintenanceIpcDeps = {}
): Promise<LlmWikiManageRawResult> {
    return manageLlmWikiRawFile(payload, toFsDeps(deps))
}

/**
 * 注册 LLM Wiki 收尾 IPC（5 个 invoke 通道）。
 *
 * @param componentId 监听台账组件 ID（来源 registry 编排；缺省用本域常量）
 */
export function registerLlmWikiMaintenanceIpc(
    componentId: string = LLM_WIKI_MAINTENANCE_IPC_COMPONENT_ID
): void {
    ipcListenerManager.registerHandleOnce(
        IPC.LLM_WIKI.FIX_LINKS,
        withSenderCheck(
            IPC.LLM_WIKI.FIX_LINKS,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                llmWikiFixLinks(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.LLM_WIKI.SCAN_ORPHANS,
        withSenderCheck(IPC.LLM_WIKI.SCAN_ORPHANS, async () => llmWikiScanOrphans(), {
            kind: 'handle'
        }),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.LLM_WIKI.CLEAN_ORPHANS,
        withSenderCheck(
            IPC.LLM_WIKI.CLEAN_ORPHANS,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                llmWikiCleanOrphans(payload),
            { kind: 'handle' }
        ),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.LLM_WIKI.RAW_LIST,
        withSenderCheck(IPC.LLM_WIKI.RAW_LIST, async () => llmWikiRawList(), {
            kind: 'handle'
        }),
        componentId
    )
    ipcListenerManager.registerHandleOnce(
        IPC.LLM_WIKI.MANAGE_RAW,
        withSenderCheck(
            IPC.LLM_WIKI.MANAGE_RAW,
            async (_event: Electron.IpcMainInvokeEvent, payload: unknown) =>
                llmWikiManageRaw(payload),
            { kind: 'handle' }
        ),
        componentId
    )
}

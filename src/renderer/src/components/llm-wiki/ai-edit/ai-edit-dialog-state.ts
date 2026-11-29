/**
 * 1.5.8 Wave 4a：AI 编辑 diff 预览对话框的显隐状态与决策通道
 *
 * ## 为什么独立成模块
 * 对话框由 `components/llm-wiki/ai-edit/index.ts` 在 body 下独立 Vue 应用挂载（与
 * `front-matter` / `batch-compile` 对话框同构），执行链路（`useAiEditActions.ts`）与
 * 对话框组件（`AiEditDiffDialog.vue`）不直接互相 import：
 * - 执行链路经 {@link applyAiEditDialogSession} 推进阶段（生成中 / diff / 校验失败 / 错误）；
 * - 对话框按钮经 {@link submitAiEditDialogDecision} 回传「应用 / 重试 / 取消」；
 * - 生成中「取消」经 {@link submitAiEditDialogCancel} 触发执行链路注册的中断回调。
 *
 * ## 边界
 * - 纯 Vue reactive 状态 + Promise 决策通道：不发 IPC、不读编辑器、不依赖 DOM；
 * - 决策 Promise 由执行链路在等待用户操作时创建（{@link waitAiEditDialogDecision}），
 *   对话框关闭（遮罩/Esc/×）一律按「取消」处理，绝不放行修改。
 */
import { reactive } from 'vue'
import type { AiDiffLine } from '../../../../../shared/types/ai'

/** 对话框阶段：空闲 / 生成中 / diff 预览 / 校验失败 / 失败 / 应用中 */
export type AiEditDialogPhase = 'idle' | 'generating' | 'diff' | 'invalid' | 'error' | 'applying'

/** 用户决策：应用修改 / 取消 / 重试 */
export type AiEditDialogDecision = 'apply' | 'cancel' | 'retry'

/** 应用方式（对话框展示位置标签） */
export type AiEditDialogApplyMode = 'replace-selection' | 'insert-start' | 'insert-end'

/** 对话框状态（模块单例，执行链路写入、组件只读渲染） */
export interface AiEditDialogState {
    /** 显隐 */
    visible: boolean
    /** 当前阶段 */
    phase: AiEditDialogPhase
    /** 动作 id（组件按共享注册表解析显示名；空 = 无动作） */
    actionId: string
    /** 实际输入范围：选区 / 全文 */
    resolvedScope: 'selection' | 'document'
    /** 输入字符数 */
    inputChars: number
    /** 输入是否因超长被截断 */
    inputTruncated: boolean
    /** 输出是否因超长被截断 */
    outputTruncated: boolean
    /** 当前生成尝试序号（从 1 开始） */
    attempt: number
    /** 最大生成尝试次数 */
    maxAttempts: number
    /** 校验/归一化后的输出文本 */
    outputText: string
    /** 行级 diff（替换选区 / 插入文档两种口径） */
    diff: AiDiffLine[]
    /** diff 是否被截断 */
    diffTruncated: boolean
    /** 新增行数 */
    additions: number
    /** 删除行数 */
    deletions: number
    /** 应用方式（决定「替换选区 / 插入到开头/末尾」标签） */
    applyMode: AiEditDialogApplyMode
    /** 是否允许重试（尝试次数未达上限 / 错误可重试） */
    canRetry: boolean
    /** 是否显示「前往 AI 设置」按钮（未配置模型时） */
    showSettings: boolean
    /** 错误提示 i18n key（`editorUi.aiEdit.*`；空 = 无错误） */
    errorKey: string
    /** 错误细节（主进程返回的可读消息，原样展示次级说明） */
    errorDetail: string
    /** 校验失败时模型原始输出（截断展示，供用户判断是否重试） */
    rawOutput: string
}

/** 对话框状态补丁（执行链路按阶段推进） */
export type AiEditDialogPatch = Partial<AiEditDialogState>

/** 默认状态（关闭态） */
function createInitialState(): AiEditDialogState {
    return {
        visible: false,
        phase: 'idle',
        actionId: '',
        resolvedScope: 'selection',
        inputChars: 0,
        inputTruncated: false,
        outputTruncated: false,
        attempt: 0,
        maxAttempts: 0,
        outputText: '',
        diff: [],
        diffTruncated: false,
        additions: 0,
        deletions: 0,
        applyMode: 'replace-selection',
        canRetry: false,
        showSettings: false,
        errorKey: '',
        errorDetail: '',
        rawOutput: ''
    }
}

/** 对话框状态单例（组件只读渲染，写入统一走本模块函数） */
export const aiEditDialogState = reactive<AiEditDialogState>(createInitialState())

/** 待用户决策的 resolver（null = 当前没有等待中的决策） */
let pendingDecisionResolver: ((decision: AiEditDialogDecision) => void) | null = null

/** 生成中阶段的取消回调（null = 无进行中的生成） */
let generationCancelHandler: (() => void) | null = null

/** 打开对话框（保持当前阶段信息，由调用方随后应用补丁） */
export function openAiEditDialogState(): void {
    aiEditDialogState.visible = true
}

/** 关闭对话框（只切显隐；阶段在下一次打开时由补丁重置） */
export function closeAiEditDialogState(): void {
    aiEditDialogState.visible = false
}

/** 应用状态补丁（undefined 字段忽略；diff 数组按值替换） */
export function applyAiEditDialogSession(patch: AiEditDialogPatch): void {
    for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) {
            continue
        }
        Object.assign(aiEditDialogState, { [key]: value })
    }
}

/** 重置为关闭态（应用卸载 / 测试清理用） */
export function resetAiEditDialogState(): void {
    Object.assign(aiEditDialogState, createInitialState())
    pendingDecisionResolver = null
    generationCancelHandler = null
}

/** 登记生成中阶段的取消回调（执行链路在发起模型请求前调用） */
export function setAiEditGenerationCancelHandler(handler: (() => void) | null): void {
    generationCancelHandler = handler
}

/**
 * 创建「等待用户决策」Promise（执行链路在进入 diff / 校验失败 / 可重试错误阶段时调用）。
 *
 * 同一个 Promise 只 resolve 一次；若已有等待中的决策，旧 resolver 被取消（按 cancel 处理），
 * 避免重试流程残留悬挂 Promise。
 */
export function waitAiEditDialogDecision(): Promise<AiEditDialogDecision> {
    if (pendingDecisionResolver !== null) {
        const previous = pendingDecisionResolver
        pendingDecisionResolver = null
        previous('cancel')
    }
    return new Promise<AiEditDialogDecision>((resolve) => {
        pendingDecisionResolver = resolve
    })
}

/**
 * 提交用户决策（对话框按钮调用）。
 *
 * @returns true = 已消费（存在等待中的决策）；false = 无等待中的决策（调用方自行关闭）
 */
export function submitAiEditDialogDecision(decision: AiEditDialogDecision): boolean {
    if (pendingDecisionResolver === null) {
        return false
    }
    const resolver = pendingDecisionResolver
    pendingDecisionResolver = null
    resolver(decision)
    return true
}

/**
 * 提交「取消」：生成中优先触发中断回调；否则作为决策 cancel 回传。
 *
 * @returns true = 已处理；false = 既无生成回调也无等待中的决策（调用方直接关闭）
 */
export function submitAiEditDialogCancel(): boolean {
    if (generationCancelHandler !== null) {
        const handler = generationCancelHandler
        generationCancelHandler = null
        handler()
        return true
    }
    return submitAiEditDialogDecision('cancel')
}

/** 当前是否有等待中的决策（测试/组件按钮状态判定） */
export function hasPendingAiEditDecision(): boolean {
    return pendingDecisionResolver !== null
}

// @vitest-environment jsdom
/**
 * 1.5.8 Wave 2：AI 工具审批对话框（`AiToolApprovalDialog.vue`）组件测试
 *
 * 覆盖：
 * 1. 写审批（file 模式）：标题「AI 请求写入」、工具名、目标路径、新建/覆盖徽标、
 *    内容大小提示、diff 渲染与折叠切换；
 * 2. apply_edit（snippet 模式）「原文片段 → 新文本」标签与编辑器可撤销提示；
 * 3. insert 模式：插入预览 + 位置标签；
 * 4. 执行确认（exec 模式）：标题「AI 请求执行命令」、命令原文等宽展示、
 *    红色风险提示（role=alert）、按钮「执行 / 取消」；
 * 5. 决策事件：应用/执行 → confirm；拒绝/取消/关闭 → cancel（关闭绝不放行）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import AiToolApprovalDialog from '../../../../src/renderer/src/components/llm-wiki/ai/AiToolApprovalDialog.vue'
import { buildLineDiff } from '../../../../src/renderer/src/components/llm-wiki/ai/ai-tool-diff'
import { t } from '../../../../src/renderer/src/common/i18n'

/** BaseDialog 默认 Teleport 到 body；stub 成内联渲染便于断言与清理 */
const mountOptions = { global: { stubs: { teleport: true } }, attachTo: document.body }

let wrappers: VueWrapper[] = []

/** 挂载审批框并等待首帧 */
async function mountDialog(props: Record<string, unknown>): Promise<VueWrapper> {
    const wrapper = mount(AiToolApprovalDialog, {
        ...mountOptions,
        props: { visible: true, ...props }
    })
    wrappers.push(wrapper)
    await flushPromises()
    await nextTick()
    return wrapper
}

beforeEach(() => {
    vi.stubGlobal('electron', {
        ipcRenderer: { on: vi.fn(), removeListener: vi.fn(), invoke: vi.fn() }
    })
    vi.stubGlobal('api', {
        config: { read: vi.fn().mockResolvedValue(null), write: vi.fn() }
    })
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
})

afterEach(async () => {
    for (const wrapper of wrappers) {
        if (wrapper.exists()) {
            wrapper.unmount()
        }
    }
    wrappers = []
    await nextTick()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    document.body.style.removeProperty('overflow')
})

describe('AiToolApprovalDialog：写工具 diff 审批', () => {
    const diff = buildLineDiff('# 旧内容\n第二行', '# 新内容\n第二行')

    it('渲染标题/工具名/目标路径/新建徽标/大小提示与 diff', async () => {
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'file',
            toolName: '写入 Wiki 页面',
            targetPath: 'wiki/topics/topic.md',
            isNew: true,
            diff: diff.lines,
            contentChars: 128
        })
        const dialog = wrapper.find('[data-testid="ai-tool-approval"]')
        expect(dialog.exists()).toBe(true)
        // 标题（BaseDialog title-bar 文本）
        expect(wrapper.find('.title-text').text()).toBe(t('editorUi.aiAgent.approval.writeTitle'))
        expect(wrapper.find('[data-testid="ai-tool-approval-tool"]').text()).toContain(
            '写入 Wiki 页面'
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-target"]').text()).toBe(
            'wiki/topics/topic.md'
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-new"]').text()).toBe(
            t('editorUi.aiAgent.approval.newBadge')
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-size"]').text()).toContain('128')
        // diff 渲染（默认展开；含新增/删除行）
        const diffView = wrapper.find('[data-testid="ai-tool-approval-diff-view"]')
        expect(diffView.exists()).toBe(true)
        expect(diffView.findAll('.ai-tool-diff-line.is-add').length).toBeGreaterThan(0)
        expect(diffView.findAll('.ai-tool-diff-line.is-del').length).toBeGreaterThan(0)
        // 按钮文案
        expect(wrapper.find('[data-testid="ai-tool-approval-confirm"]').text()).toBe(
            t('editorUi.aiAgent.approval.apply')
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-cancel"]').text()).toBe(
            t('editorUi.aiAgent.approval.reject')
        )
    })

    it('diff 可折叠：点击切换按钮后隐藏，再点恢复', async () => {
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'file',
            toolName: '写入 Wiki 页面',
            targetPath: 'wiki/a.md',
            diff: diff.lines,
            contentChars: 32
        })
        const toggle = wrapper.find('[data-testid="ai-tool-approval-diff-toggle"]')
        expect(toggle.attributes('aria-expanded')).toBe('true')
        await toggle.trigger('click')
        expect(wrapper.find('[data-testid="ai-tool-approval-diff-view"]').exists()).toBe(false)
        expect(toggle.attributes('aria-expanded')).toBe('false')
        await toggle.trigger('click')
        expect(wrapper.find('[data-testid="ai-tool-approval-diff-view"]').exists()).toBe(true)
    })

    it('覆盖已有文件显示「覆盖」徽标（非新建）', async () => {
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'file',
            toolName: '写入 Wiki 页面',
            targetPath: 'wiki/a.md',
            isNew: false,
            diff: diff.lines
        })
        expect(wrapper.find('[data-testid="ai-tool-approval-new"]').exists()).toBe(false)
        expect(wrapper.find('.ai-tool-approval-badge--update').text()).toBe(
            t('editorUi.aiAgent.approval.updateBadge')
        )
    })

    it('apply_edit（snippet 模式）：替换对比标签 + 编辑器可撤销提示', async () => {
        const snippetDiff = buildLineDiff('旧片段', '新片段')
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'snippet',
            toolName: '编辑当前文档片段',
            targetPath: 'wiki/current.md',
            diff: snippetDiff.lines,
            contentChars: 3,
            editorApply: true
        })
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.approval.replaceLabel'))
        expect(wrapper.find('[data-testid="ai-tool-approval-diff-view"]').exists()).toBe(true)
        expect(wrapper.find('.ai-tool-approval-hint').text()).toBe(
            t('editorUi.aiAgent.approval.editorHint')
        )
    })

    it('insert 模式：插入预览 + 位置标签（无 diff）', async () => {
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'insert',
            toolName: '插入生成内容',
            targetPath: '当前文档',
            position: 'cursor',
            previewContent: '```mermaid\ngraph TD;\n```',
            editorApply: true
        })
        expect(wrapper.find('[data-testid="ai-tool-approval-preview"]').text()).toContain(
            'graph TD'
        )
        expect(wrapper.text()).toContain(t('editorUi.aiAgent.approval.positionCursor'))
        expect(wrapper.find('[data-testid="ai-tool-approval-diff-view"]').exists()).toBe(false)
    })
})

describe('AiToolApprovalDialog：执行类命令确认', () => {
    it('渲染标题/命令原文/红色风险提示与「执行 / 取消」按钮', async () => {
        const wrapper = await mountDialog({
            kind: 'exec',
            toolName: '执行终端命令',
            command: 'npm run build'
        })
        expect(wrapper.find('.title-text').text()).toBe(t('editorUi.aiAgent.approval.execTitle'))
        expect(wrapper.find('[data-testid="ai-tool-approval-command"]').text()).toBe(
            'npm run build'
        )
        const risk = wrapper.find('[data-testid="ai-tool-approval-risk"]')
        expect(risk.attributes('role')).toBe('alert')
        expect(risk.text()).toBe(t('editorUi.aiAgent.approval.execRisk'))
        expect(wrapper.find('[data-testid="ai-tool-approval-confirm"]').text()).toBe(
            t('editorUi.aiAgent.approval.execute')
        )
        expect(wrapper.find('[data-testid="ai-tool-approval-cancel"]').text()).toBe(
            t('editorUi.aiAgent.approval.cancel')
        )
        // 命令沙盒不允许内联 HTML 解析（文本原样）
        expect(wrapper.find('[data-testid="ai-tool-approval"]').html()).not.toContain('<script')
    })
})

describe('AiToolApprovalDialog：决策事件', () => {
    it('点击应用/执行 → 上抛 confirm', async () => {
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'file',
            toolName: '写入 Wiki 页面',
            targetPath: 'wiki/a.md',
            diff: diffLines()
        })
        await wrapper.find('[data-testid="ai-tool-approval-confirm"]').trigger('click')
        expect(wrapper.emitted('confirm')).toHaveLength(1)
        expect(wrapper.emitted('cancel')).toBeUndefined()
    })

    it('点击拒绝/取消 → 上抛 cancel', async () => {
        const wrapper = await mountDialog({
            kind: 'exec',
            toolName: '执行终端命令',
            command: 'echo hi'
        })
        await wrapper.find('[data-testid="ai-tool-approval-cancel"]').trigger('click')
        expect(wrapper.emitted('cancel')).toHaveLength(1)
        expect(wrapper.emitted('confirm')).toBeUndefined()
    })

    it('点击标题栏关闭按钮 → 上抛 cancel（关闭绝不放行）', async () => {
        const wrapper = await mountDialog({
            kind: 'write',
            mode: 'file',
            toolName: '写入 Wiki 页面',
            targetPath: 'wiki/a.md',
            diff: diffLines()
        })
        await wrapper.find('.close-btn').trigger('click')
        expect(wrapper.emitted('cancel')).toHaveLength(1)
        expect(wrapper.emitted('confirm')).toBeUndefined()
    })
})

/** 构造简单 diff 行 */
function diffLines() {
    return buildLineDiff('旧', '新').lines
}

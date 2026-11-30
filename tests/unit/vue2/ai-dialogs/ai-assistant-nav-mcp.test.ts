/**
 * AI 助手配置左右分栏纯函数单测（1.5.7 体验调整）
 *
 * 覆盖 `ai-assistant-nav.ts`（导航项真源 / 键盘焦点循环 / 首尾定位）与
 * `ai-assistant-mcp.ts`（只读工具清单 / 本地代理卡片数据与检测状态纯函数 /
 * 检测结果运行期归一化 / MCP 客户端配置 JSON）。
 */
import { describe, expect, it } from 'vitest'

import {
    AI_ASSISTANT_NAV_ITEMS,
    DEFAULT_AI_ASSISTANT_NAV_ID,
    getAiAssistantNavIndex,
    getFirstAiAssistantNavId,
    getLastAiAssistantNavId,
    moveAiAssistantNavFocus
} from '@renderer/components/dialogs/complex/system-setting/ai-assistant-nav'
import {
    MCP_LOCAL_AGENTS,
    MCP_LOCAL_AGENT_STATUS_LABEL_KEYS,
    MCP_READONLY_TOOLS,
    applyMcpLocalAgentDetections,
    buildMcpClientConfig,
    countMcpLocalAgentStatuses,
    createMcpLocalAgentStates,
    normalizeMcpLocalAgentDetections,
    serializeMcpClientConfig
} from '@renderer/components/dialogs/complex/system-setting/ai-assistant-mcp'
import type { LocalAgentDetection } from '../../../../src/shared/types/ai'

describe('ai-assistant-nav：导航树数据与键盘焦点', () => {
    it('三类节点顺序为 模型 / MCP / API，labelKey 均在 dialogRenderer.aiAssistant 命名空间', () => {
        expect(AI_ASSISTANT_NAV_ITEMS.map((item) => item.id)).toEqual(['models', 'mcp', 'api'])
        expect(DEFAULT_AI_ASSISTANT_NAV_ID).toBe('models')
        for (const item of AI_ASSISTANT_NAV_ITEMS) {
            expect(item.labelKey.startsWith('dialogRenderer.aiAssistant.')).toBe(true)
            expect(item.icon.length).toBeGreaterThan(0)
        }
    })

    it('getAiAssistantNavIndex：合法 id 返回索引，未知 id 返回 -1', () => {
        expect(getAiAssistantNavIndex('models')).toBe(0)
        expect(getAiAssistantNavIndex('mcp')).toBe(1)
        expect(getAiAssistantNavIndex('api')).toBe(2)
        expect(getAiAssistantNavIndex('unknown')).toBe(-1)
    })

    it('moveAiAssistantNavFocus：上下移动并在首尾循环，非法当前值回落默认节点', () => {
        expect(moveAiAssistantNavFocus('models', 1)).toBe('mcp')
        expect(moveAiAssistantNavFocus('mcp', 1)).toBe('api')
        expect(moveAiAssistantNavFocus('api', 1)).toBe('models')
        expect(moveAiAssistantNavFocus('api', -1)).toBe('mcp')
        expect(moveAiAssistantNavFocus('models', -1)).toBe('api')
        // 运行时防御：非法 current（旧状态/脏值）按默认节点计算
        expect(moveAiAssistantNavFocus('legacy' as 'models', 1)).toBe('mcp')
    })

    it('getFirst / getLast 返回首尾节点', () => {
        expect(getFirstAiAssistantNavId()).toBe('models')
        expect(getLastAiAssistantNavId()).toBe('api')
    })
})

describe('ai-assistant-mcp：只读工具与本地代理卡片数据', () => {
    it('7 个只读工具名与主进程 MCP tools 清单一致', () => {
        expect(MCP_READONLY_TOOLS).toHaveLength(7)
        expect(MCP_READONLY_TOOLS).toEqual([
            'search_wiki',
            'read_page',
            'list_pages',
            'read_schema',
            'list_tags',
            'get_backlinks',
            'read_raw'
        ])
    })

    it('本地代理清单：8 个品牌名（不翻译），静态定义不带检测状态', () => {
        expect(MCP_LOCAL_AGENTS).toHaveLength(8)
        expect(MCP_LOCAL_AGENTS.map((agent) => agent.name)).toEqual([
            'Claude Code',
            'Codex',
            'GitHub Copilot',
            'OpenCode',
            'Pi',
            'Antigravity CLI',
            'Kiro',
            'Hermes Agent'
        ])
        expect(new Set(MCP_LOCAL_AGENTS.map((agent) => agent.id)).size).toBe(8)
        // 静态定义只有 id/name（检测状态由组件持有，避免模块级常量被检测结果污染）
        for (const agent of MCP_LOCAL_AGENTS) {
            expect(Object.keys(agent).sort()).toEqual(['id', 'name'])
        }
    })

    it('createMcpLocalAgentStates：初始全部「未检测」（首次进入 MCP 节点不自动检测）', () => {
        const states = createMcpLocalAgentStates()
        expect(states).toHaveLength(8)
        expect(states.map((state) => state.id)).toEqual(MCP_LOCAL_AGENTS.map((agent) => agent.id))
        expect(states.every((state) => state.status === 'undetected')).toBe(true)
        expect(states.every((state) => state.version === undefined)).toBe(true)
        // 返回新数组（不共享模块级引用，组件可安全整体替换）
        expect(states).not.toBe(createMcpLocalAgentStates())
    })

    it('检测状态文案键齐全（installed / missing / undetected / error）', () => {
        expect(MCP_LOCAL_AGENT_STATUS_LABEL_KEYS).toEqual({
            installed: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusInstalled',
            missing: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusMissing',
            undetected: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusUndetected',
            error: 'dialogRenderer.aiAssistant.mcpLocalAgentStatusError'
        })
    })
})

describe('ai-assistant-mcp：检测结果归一化与状态合并', () => {
    const initial = createMcpLocalAgentStates()

    function detection(overrides: Partial<LocalAgentDetection>): LocalAgentDetection {
        return { id: 'claude-code', name: 'Claude Code', installed: false, ...overrides }
    }

    it('normalizeMcpLocalAgentDetections：非数组返回 null（调用方按检测失败处理）', () => {
        expect(normalizeMcpLocalAgentDetections(undefined)).toBeNull()
        expect(normalizeMcpLocalAgentDetections(null)).toBeNull()
        expect(normalizeMcpLocalAgentDetections({})).toBeNull()
        expect(normalizeMcpLocalAgentDetections('bad')).toBeNull()
    })

    it('normalizeMcpLocalAgentDetections：非法项/未知 id 丢弃，合法字段 trim 后保留', () => {
        const normalized = normalizeMcpLocalAgentDetections([
            { id: 'claude-code', name: 'Claude Code', installed: true, version: '  2.1.0  ' },
            { id: 'unknown-agent', name: 'X', installed: true },
            { id: 'codex', installed: 'yes' },
            null,
            'bad',
            { id: 'pi', installed: false, error: '  安装检测超时  ' }
        ])
        expect(normalized).toEqual([
            { id: 'claude-code', name: 'Claude Code', installed: true, version: '2.1.0' },
            { id: 'pi', name: 'Pi', installed: false, error: '安装检测超时' }
        ])
    })

    it('applyMcpLocalAgentDetections：installed + 版本 / installed 无版本 / missing / error 四种状态', () => {
        const merged = applyMcpLocalAgentDetections(initial, [
            detection({ id: 'claude-code', installed: true, version: '2.1.0' }),
            detection({ id: 'codex', installed: true, error: '版本检测失败（退出码 2）' }),
            detection({ id: 'github-copilot', installed: false }),
            detection({ id: 'opencode', installed: false, error: '安装检测超时（>4s），已终止' })
        ])
        const byId = new Map(merged.map((state) => [state.id, state]))
        expect(byId.get('claude-code')).toMatchObject({ status: 'installed', version: '2.1.0' })
        expect(byId.get('codex')).toMatchObject({
            status: 'installed',
            error: '版本检测失败（退出码 2）'
        })
        expect(byId.get('codex')?.version).toBeUndefined()
        expect(byId.get('github-copilot')).toMatchObject({ status: 'missing' })
        expect(byId.get('github-copilot')?.error).toBeUndefined()
        expect(byId.get('opencode')).toMatchObject({
            status: 'error',
            error: '安装检测超时（>4s），已终止'
        })
        // 未出现在检测结果中的代理保持原状态（未检测）
        expect(byId.get('pi')).toMatchObject({ status: 'undetected' })
        // 纯函数：不修改入参数组元素
        expect(initial.every((state) => state.status === 'undetected')).toBe(true)
    })

    it('applyMcpLocalAgentDetections：重复检测可覆盖旧结果（版本消失时清理旧值）', () => {
        const installed = applyMcpLocalAgentDetections(initial, [
            detection({ id: 'claude-code', installed: true, version: '2.1.0' })
        ])
        const missing = applyMcpLocalAgentDetections(installed, [
            detection({ id: 'claude-code', installed: false })
        ])
        const claude = missing.find((state) => state.id === 'claude-code')
        expect(claude).toMatchObject({ status: 'missing' })
        expect(claude?.version).toBeUndefined()
    })

    it('countMcpLocalAgentStatuses：按状态统计卡片数量（汇总文案使用）', () => {
        const merged = applyMcpLocalAgentDetections(initial, [
            detection({ id: 'claude-code', installed: true, version: '2.1.0' }),
            detection({ id: 'codex', installed: true }),
            detection({ id: 'github-copilot', installed: false }),
            detection({ id: 'opencode', installed: false, error: '安装检测超时' })
        ])
        expect(countMcpLocalAgentStatuses(merged)).toEqual({
            installed: 2,
            missing: 1,
            undetected: 4,
            error: 1
        })
    })
})

describe('ai-assistant-mcp：MCP 客户端配置生成', () => {
    const note = '需在 MCP 页面复制令牌'

    it('未运行 / 无 URL：返回 null（无法生成可连接配置）', () => {
        expect(
            buildMcpClientConfig({ running: false, port: 3847, url: '', token: '' }, note)
        ).toBeNull()
        expect(
            buildMcpClientConfig({ running: true, port: 3847, url: '   ', token: 'token' }, note)
        ).toBeNull()
        expect(
            serializeMcpClientConfig({ running: false, port: 0, url: '', token: '' }, note)
        ).toBeNull()
    })

    it('运行中且有令牌：生成 mcpServers 配置（type=http + url + Bearer Authorization）', () => {
        const config = buildMcpClientConfig(
            {
                running: true,
                port: 3847,
                url: 'http://127.0.0.1:3847/mcp',
                token: '  secret-token  '
            },
            note
        )
        expect(config).toEqual({
            mcpServers: {
                'baize-notes': {
                    type: 'http',
                    url: 'http://127.0.0.1:3847/mcp',
                    headers: { Authorization: 'Bearer secret-token' }
                }
            }
        })
        expect(config).not.toHaveProperty('_note')
    })

    it('运行中但无令牌：不伪造 Authorization，写入 _note 提示补令牌', () => {
        const config = buildMcpClientConfig(
            { running: true, port: 3847, url: 'http://127.0.0.1:3847/mcp', token: '' },
            note
        )
        expect(config).toEqual({
            mcpServers: {
                'baize-notes': { type: 'http', url: 'http://127.0.0.1:3847/mcp' }
            },
            _note: note
        })
    })

    it('serializeMcpClientConfig：输出 2 空格缩进 JSON，可被 JSON.parse 还原', () => {
        const text = serializeMcpClientConfig(
            {
                running: true,
                port: 3847,
                url: 'http://127.0.0.1:3847/mcp',
                token: 'token'
            },
            note
        )
        expect(text).not.toBeNull()
        expect(text).toContain('\n  "mcpServers"')
        expect(JSON.parse(text as string)).toMatchObject({
            mcpServers: { 'baize-notes': { url: 'http://127.0.0.1:3847/mcp' } }
        })
    })
})

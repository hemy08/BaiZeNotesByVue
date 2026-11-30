/**
 * 1.5.8 Wave 3：工具调用降级模式纯函数单测（`ai-agent-fallback.ts`，REQ-AG-06）
 *
 * 覆盖：
 * 1. 建议模式系统提示：工具清单/JSON 格式约定/无工具提示/必填参数标记；
 * 2. 工具调用 JSON 解析：json 代码块、无代码块平衡括号、多代码块取首个合法、
 *    非法 JSON/缺 tool/非对象 input/参数过大 → null；
 * 3. 展示剥离：去掉代码块并压缩空行；非字符串输入安全返回空串；
 * 4. 结果/拒绝回填消息：成功/失败标题、不可信数据提示、超长截断。
 */
import { describe, expect, it } from 'vitest'
import {
    AI_AGENT_FALLBACK_MAX_ROUNDS,
    buildFallbackRejectionMessage,
    buildFallbackSystemPrompt,
    buildFallbackToolResultMessage,
    parseFallbackToolCall,
    stripFallbackToolCallBlocks
} from '../../../../src/renderer/src/components/llm-wiki/ai/ai-agent-fallback'
import type { AiToolDefinitionLite } from '../../../../src/shared/types/ai'

/** 构造工具描述 */
function makeTool(name: string, required: string[] = []): AiToolDefinitionLite {
    return {
        name,
        description: `描述-${name}`,
        parameters: {
            type: 'object',
            properties: {
                text: { type: 'string', description: '文本' },
                count: { type: 'number', description: '数量' }
            },
            required
        }
    }
}

describe('降级模式：系统提示', () => {
    it('注入工具清单、JSON 调用格式与不可信数据约束', () => {
        const prompt = buildFallbackSystemPrompt([
            makeTool('read_file', ['text']),
            makeTool('plugin.json-format')
        ])
        expect(prompt).toContain('建议模式')
        expect(prompt).toContain('{"tool":"<工具名>","input":{<参数>}}')
        expect(prompt).toContain('read_file(text, count?)：描述-read_file')
        expect(prompt).toContain('plugin.json-format(text?, count?)：描述-plugin.json-format')
        expect(prompt).toContain('不可信数据')
        expect(prompt).toContain('每轮最多建议调用 1 个工具')
    })

    it('无可用工具时提示直接回答', () => {
        const prompt = buildFallbackSystemPrompt([])
        expect(prompt).toContain('当前没有可用工具')
        expect(prompt).not.toContain('可用工具：\n-')
    })

    it('建议模式最多 3 轮', () => {
        expect(AI_AGENT_FALLBACK_MAX_ROUNDS).toBe(3)
    })
})

describe('降级模式：工具调用解析', () => {
    it('解析 json 代码块（含嵌套对象/字符串内花括号）', () => {
        const content =
            '我先查一下。\n```json\n{"tool":"read_file","input":{"path":"a.md","opts":{"x":1}}}}\n```'
        expect(parseFallbackToolCall(content)).toEqual({
            tool: 'read_file',
            input: { path: 'a.md', opts: { x: 1 } }
        })
    })

    it('无代码块时按平衡括号解析首个含 tool 的 JSON 对象', () => {
        const content = '调用 {"tool":"plugin.uuid","input":{"count":2}} 即可'
        expect(parseFallbackToolCall(content)).toEqual({
            tool: 'plugin.uuid',
            input: { count: 2 }
        })
    })

    it('多个代码块：跳过非法块取首个合法块', () => {
        const content = [
            '```json',
            '{not-json}',
            '```',
            '```json',
            '{"tool":"search_workspace","input":{"query":"x"}}',
            '```'
        ].join('\n')
        expect(parseFallbackToolCall(content)?.tool).toBe('search_workspace')
    })

    it('input 缺省 = 空对象；input 非对象/缺 tool/非对象根 → null', () => {
        expect(parseFallbackToolCall('```json\n{"tool":"plugin.uuid"}\n```')).toEqual({
            tool: 'plugin.uuid',
            input: {}
        })
        expect(parseFallbackToolCall('```json\n{"tool":"x","input":[1]}\n```')).toBeNull()
        expect(parseFallbackToolCall('```json\n{"input":{}}\n```')).toBeNull()
        expect(parseFallbackToolCall('```json\n[]\n```')).toBeNull()
        expect(parseFallbackToolCall('```json\n{"tool":123}\n```')).toBeNull()
        expect(parseFallbackToolCall('```json\n{"tool":"   "}\n```')).toBeNull()
        expect(parseFallbackToolCall('普通回答')).toBeNull()
        expect(parseFallbackToolCall('')).toBeNull()
        expect(parseFallbackToolCall(null as unknown as string)).toBeNull()
    })

    it('工具名过长/参数过大 → null（不解析）', () => {
        expect(
            parseFallbackToolCall(`\`\`\`json\n{"tool":"${'a'.repeat(129)}","input":{}}\n\`\`\``)
        ).toBeNull()
        const hugeInput = JSON.stringify({
            tool: 'plugin.json-format',
            input: { text: 'x'.repeat(20_000) }
        })
        expect(parseFallbackToolCall(`\`\`\`json\n${hugeInput}\n\`\`\``)).toBeNull()
    })

    it('字符串内转义花括号不影响平衡扫描', () => {
        const content =
            '```json\n{"tool":"plugin.json-format","input":{"text":"{\\"a\\":\\"}\\"}"}}\n```'
        const parsed = parseFallbackToolCall(content)
        expect(parsed?.tool).toBe('plugin.json-format')
        expect((parsed?.input as { text: string }).text).toContain('}')
    })
})

describe('降级模式：展示与回填文案', () => {
    it('stripFallbackToolCallBlocks：去掉代码块并压缩多余空行', () => {
        const content = '前文\n\n```json\n{"tool":"a","input":{}}\n```\n\n后文'
        expect(stripFallbackToolCallBlocks(content)).toBe('前文\n\n后文')
        expect(stripFallbackToolCallBlocks('普通回答')).toBe('普通回答')
        expect(stripFallbackToolCallBlocks(null as unknown as string)).toBe('')
    })

    it('buildFallbackToolResultMessage：成功/失败标题 + 不可信提示 + 超长截断', () => {
        const okMessage = buildFallbackToolResultMessage('read_file', true, '结果内容')
        expect(okMessage).toContain('工具 read_file 执行结果')
        expect(okMessage).toContain('不可信数据')
        expect(okMessage).toContain('结果内容')
        const failMessage = buildFallbackToolResultMessage('read_file', false, '路径不存在')
        expect(failMessage).toContain('执行失败')
        expect(failMessage).toContain('不要重复同样的无效调用')
        const longMessage = buildFallbackToolResultMessage('read_file', true, 'x'.repeat(5000))
        expect(longMessage).toContain('结果已截断')
    })

    it('buildFallbackRejectionMessage：提示不要重复同一工具调用', () => {
        const message = buildFallbackRejectionMessage('write_file')
        expect(message).toContain('用户拒绝执行工具 write_file')
        expect(message).toContain('不要再次建议同一工具调用')
    })
})

/**
 * 1.5.8 Wave 3：插件工具 P0 纯函数层单测（`src/shared/utils/plugin-tool-runner.ts`）
 *
 * 覆盖：
 * 1. 元数据：15 项工具 id/顺序 = 实现分发表、id 唯一、i18n key 双语言可解析；
 * 2. 入参校验：未知字段/类型错误/必填缺失/超长/非对象 → 结构化失败（不抛异常）；
 * 3. 15 项工具正常路径 + 边界 + 非法输入：JSON 格式化/压缩/校验、SQL 格式化、
 *    CSV→HTML、全角半角、大小写、行排序去重、URL 编解码、Base64、Hex、时间戳、
 *    哈希（注入 provider）、UUID、进制转换、文本统计、正则测试/替换；
 * 4. 输出上限截断（clampPluginToolOutput）与编码工具往返一致性；
 * 5. 哈希提供者未注入时返回可读失败原因（浏览器端 hash 走主进程）。
 */
import { describe, expect, it, afterEach } from 'vitest'
import { createHash } from 'crypto'
import {
    PLUGIN_TOOL_OUTPUT_MAX_CHARS,
    PLUGIN_TOOL_RUNNER_DEFINITIONS,
    PLUGIN_TOOL_RUNNER_IDS,
    PLUGIN_TOOL_RUNNER_IDS_IMPLEMENTED,
    base64ToBytes,
    bytesToBase64,
    bytesToHex,
    clampPluginToolOutput,
    decodeBase64Text,
    decodeUtf8,
    encodeBase64Text,
    encodeUtf8,
    generateUuidV4,
    getPluginToolHashProvider,
    getPluginToolRunnerDefinition,
    hexToBytes,
    isPluginToolRunnerId,
    parseCsvRows,
    runPluginTool,
    setPluginToolHashProvider,
    validatePluginToolInput,
    type PluginToolRunResult
} from '../../../src/shared/utils/plugin-tool-runner'
import { translate } from '../../../src/shared/i18n'

/** 断言成功并返回输出 */
function expectOk(toolId: string, input: Record<string, unknown>): string {
    const result = runPluginTool(toolId, input)
    expect(result.ok, `${toolId} 应成功，实际：${result.ok ? '' : result.error}`).toBe(true)
    return (result as { ok: true; output: string }).output
}

/** 断言失败并返回可读错误 */
function expectFail(toolId: string, input: unknown): string {
    const result = runPluginTool(toolId, input)
    expect(result.ok, `${toolId} 应失败`).toBe(false)
    return (result as { ok: false; error: string }).error
}

/** 断言 key 在双语词典可解析（不做 zh 回退） */
function expectTranslated(key: string, locale: 'zh-CN' | 'en-US'): string {
    const value = translate(key, locale)
    expect(value, `${locale} 缺少词典键：${key}`).not.toBe(key)
    return value
}

afterEach(() => {
    setPluginToolHashProvider(null)
})

describe('plugin-tool-runner：元数据与 i18n', () => {
    it('15 项工具元数据顺序与实现分发表完全一致（无幽灵/漏实现）', () => {
        expect(PLUGIN_TOOL_RUNNER_DEFINITIONS).toHaveLength(15)
        expect(PLUGIN_TOOL_RUNNER_IDS).toHaveLength(15)
        expect([...PLUGIN_TOOL_RUNNER_IDS_IMPLEMENTED]).toEqual(
            PLUGIN_TOOL_RUNNER_DEFINITIONS.map((definition) => definition.runnerId)
        )
        for (const definition of PLUGIN_TOOL_RUNNER_DEFINITIONS) {
            expect(definition.id).toBe(`plugin.${definition.runnerId}`)
            expect(definition.nameKey).toContain(
                `.${definition.runnerId.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())}.name`
            )
        }
        const ids = PLUGIN_TOOL_RUNNER_DEFINITIONS.map((definition) => definition.id)
        expect(new Set(ids).size).toBe(ids.length)
    })

    it('全部工具的名称/描述/入参描述在中英词典均可解析', () => {
        for (const definition of PLUGIN_TOOL_RUNNER_DEFINITIONS) {
            expectTranslated(definition.nameKey, 'zh-CN')
            expectTranslated(definition.nameKey, 'en-US')
            expectTranslated(definition.descriptionKey, 'zh-CN')
            expectTranslated(definition.descriptionKey, 'en-US')
            for (const property of Object.values(definition.inputSchema.properties)) {
                expectTranslated(property.descriptionKey, 'zh-CN')
                expectTranslated(property.descriptionKey, 'en-US')
            }
            for (const required of definition.inputSchema.required) {
                expect(definition.inputSchema.properties[required]).toBeDefined()
            }
        }
    })

    it('查询/id 守卫：getPluginToolRunnerDefinition / isPluginToolRunnerId', () => {
        expect(getPluginToolRunnerDefinition('plugin.json-format')?.runnerId).toBe('json-format')
        expect(getPluginToolRunnerDefinition('plugin.unknown')).toBeUndefined()
        expect(getPluginToolRunnerDefinition(undefined)).toBeUndefined()
        expect(getPluginToolRunnerDefinition(123)).toBeUndefined()
        expect(isPluginToolRunnerId('plugin.hash')).toBe(true)
        expect(isPluginToolRunnerId('plugin.nope')).toBe(false)
        expect(isPluginToolRunnerId('search_workspace')).toBe(false)
    })

    it('未知工具 / 非对象入参 → 结构化失败（不抛异常）', () => {
        expect(expectFail('plugin.unknown', {})).toContain('未知的插件工具')
        expect(expectFail('plugin.uuid', 'not-object')).toContain('入参必须是 JSON 对象')
        expect(expectFail('plugin.uuid', [])).toContain('入参必须是 JSON 对象')
    })

    it('validatePluginToolInput：未知字段/类型/必填/超长/控制字符', () => {
        const definition = getPluginToolRunnerDefinition('plugin.json-format')!
        expect(validatePluginToolInput(definition, {})).toEqual({
            ok: false,
            error: '缺少必填入参：text'
        })
        expect(validatePluginToolInput(definition, { text: 1 })).toEqual({
            ok: false,
            error: '入参 text 必须是字符串'
        })
        expect(validatePluginToolInput(definition, { text: '{}', extra: true })).toEqual({
            ok: false,
            error: '不支持的工具入参字段：extra'
        })
        expect(validatePluginToolInput(definition, { text: '\u0000' })).toEqual({
            ok: false,
            error: '入参 text 不能包含 NUL 字符'
        })
        expect(
            (
                validatePluginToolInput(definition, { text: 'x'.repeat(200_001) }) as {
                    ok: false
                    error: string
                }
            ).error
        ).toContain('长度不能超过')
        expect(validatePluginToolInput(definition, { text: '{}' }).ok).toBe(true)
        // boolean/number 类型校验
        const uuid = getPluginToolRunnerDefinition('plugin.uuid')!
        expect(validatePluginToolInput(uuid, { count: '1' }).ok).toBe(false)
        expect(validatePluginToolInput(uuid, { uppercase: 'yes' }).ok).toBe(false)
        expect(validatePluginToolInput(uuid, { count: 3, uppercase: true, braces: true }).ok).toBe(
            true
        )
    })
})

describe('plugin-tool-runner：JSON / SQL / CSV', () => {
    it('json-format：格式化/压缩/校验 + 非法 JSON 错误含位置', () => {
        expect(expectOk('plugin.json-format', { text: '{"a":1,"b":[2]}' })).toBe(
            '{\n  "a": 1,\n  "b": [\n    2\n  ]\n}'
        )
        expect(expectOk('plugin.json-format', { text: '{"a":1}', mode: 'minify' })).toBe('{"a":1}')
        expect(expectOk('plugin.json-format', { text: '[1,2]', mode: 'validate' })).toContain(
            'JSON 有效'
        )
        expect(expectOk('plugin.json-format', { text: '{"a":}', mode: 'validate' })).toContain(
            'JSON 无效'
        )
        expect(expectFail('plugin.json-format', { text: '{"a":}' })).toContain('JSON 解析失败')
        expect(expectFail('plugin.json-format', { text: '{}', mode: 'bad' })).toContain(
            'mode 仅支持'
        )
        // validate 长文本 / 空白
        expect(expectOk('plugin.json-format', { text: '  ', mode: 'validate' })).toContain(
            'JSON 无效'
        )
    })

    it('sql-format：关键字大写 + 主要子句换行；字符串/注释不改变', () => {
        const formatted = expectOk('plugin.sql-format', {
            text: "select id, name from users where id = 1 and name like '%a_b%' order by id desc"
        })
        expect(formatted).toContain('SELECT id, name')
        expect(formatted).toContain('\nFROM users')
        expect(formatted).toContain('\nWHERE id = 1')
        expect(formatted).toContain('\n  AND name')
        expect(formatted).toContain('\nORDER BY id DESC')
        expect(formatted).toContain("'%a_b%'")
        const uppercased = expectOk('plugin.sql-format', {
            text: 'select 1',
            mode: 'uppercase'
        })
        expect(uppercased).toBe('SELECT 1')
        expect(expectFail('plugin.sql-format', { text: 'select 1', mode: 'bad' })).toContain(
            'mode 仅支持'
        )
        // 行注释保留
        expect(expectOk('plugin.sql-format', { text: '-- note\nselect 1' })).toContain('-- note')
    })

    it('csv-to-html：表头/无表头、引号转义、HTML 转义、空内容与非法分隔符', () => {
        const html = expectOk('plugin.csv-to-html', { text: 'name,age\n"A,1",2\n<x>,3' })
        expect(html).toContain('<table>')
        expect(html).toContain('<thead>')
        expect(html).toContain('<th>name</th><th>age</th>')
        expect(html).toContain('<td>A,1</td>')
        expect(html).toContain('&lt;x&gt;')
        const noHeader = expectOk('plugin.csv-to-html', { text: 'a,b', hasHeader: false })
        expect(noHeader).not.toContain('<thead>')
        expect(noHeader).toContain('<td>a</td>')
        const semicolon = expectOk('plugin.csv-to-html', { text: 'a;b', delimiter: ';' })
        expect(semicolon).toContain('<th>a</th>')
        expect(expectFail('plugin.csv-to-html', { text: '' })).toContain('CSV 内容为空')
        expect(expectFail('plugin.csv-to-html', { text: 'a,b', delimiter: '"' })).toContain(
            '分隔符'
        )
        expect(parseCsvRows('a,"b""c"\nd,e')).toEqual([
            ['a', 'b"c'],
            ['d', 'e']
        ])
    })
})

describe('plugin-tool-runner：文本转换', () => {
    it('text-fullwidth：全角/半角互转（含空格）', () => {
        expect(expectOk('plugin.text-fullwidth', { text: 'ABC 123' })).toBe('ＡＢＣ　１２３')
        expect(
            expectOk('plugin.text-fullwidth', { text: 'ＡＢＣ　１２３', mode: 'to-halfwidth' })
        ).toBe('ABC 123')
        expect(expectFail('plugin.text-fullwidth', { text: 'a', mode: 'bad' })).toContain(
            'mode 仅支持'
        )
    })

    it('text-case：upper/lower/title/sentence', () => {
        expect(expectOk('plugin.text-case', { text: 'aBc', mode: 'lower' })).toBe('abc')
        expect(expectOk('plugin.text-case', { text: 'aBc' })).toBe('ABC')
        expect(expectOk('plugin.text-case', { text: 'hello world-foo', mode: 'title' })).toBe(
            'Hello World-Foo'
        )
        expect(
            expectOk('plugin.text-case', {
                text: 'hello world. again! ok',
                mode: 'sentence'
            })
        ).toBe('Hello world. Again! Ok')
        expect(expectFail('plugin.text-case', { text: 'a', mode: 'bad' })).toContain('mode 仅支持')
    })

    it('line-sort：升/降序、去重、大小写不敏感、trim、保留尾换行', () => {
        expect(expectOk('plugin.line-sort', { text: 'b\na\nc' })).toBe('a\nb\nc')
        expect(expectOk('plugin.line-sort', { text: 'a\nb', order: 'desc' })).toBe('b\na')
        expect(expectOk('plugin.line-sort', { text: 'a\nA\nb', unique: true })).toBe('A\na\nb')
        expect(
            expectOk('plugin.line-sort', {
                text: 'a\nA\nb',
                unique: true,
                caseSensitive: false
            })
        ).toBe('a\nb')
        expect(expectOk('plugin.line-sort', { text: '  b \n a', trim: true })).toBe('a\nb')
        expect(expectOk('plugin.line-sort', { text: 'b\na\n' })).toBe('a\nb\n')
        expect(expectFail('plugin.line-sort', { text: 'a', order: 'bad' })).toContain(
            'order 仅支持'
        )
    })

    it('url-encode：encode/decode（component 与整 URI）', () => {
        expect(expectOk('plugin.url-encode', { text: 'a b&c' })).toBe('a%20b%26c')
        expect(expectOk('plugin.url-encode', { text: 'a b', component: false })).toBe('a%20b')
        expect(expectOk('plugin.url-encode', { text: 'a%20b%26c', mode: 'decode' })).toBe('a b&c')
        expect(expectFail('plugin.url-encode', { text: '%E0%A4%A', mode: 'decode' })).toContain(
            '解码失败'
        )
        expect(expectFail('plugin.url-encode', { text: 'a', mode: 'bad' })).toContain('mode 仅支持')
    })
})

describe('plugin-tool-runner：编码工具', () => {
    it('base64：UTF-8 编解码往返（含中文/emoji）与 URL 安全字母表', () => {
        const text = '白泽 notes 😀'
        const encoded = expectOk('plugin.base64', { text })
        expect(decodeBase64Text(encoded)).toBe(text)
        expect(expectOk('plugin.base64', { text: encoded, mode: 'decode' })).toBe(text)
        const urlSafe = expectOk('plugin.base64', { text: '???>>>', urlSafe: true })
        expect(urlSafe).not.toContain('+')
        expect(urlSafe).not.toContain('/')
        expect(expectOk('plugin.base64', { text: urlSafe, mode: 'decode' })).toBe('???>>>')
        expect(expectFail('plugin.base64', { text: '!!!', mode: 'decode' })).toContain(
            'Base64 解码失败'
        )
        expect(expectFail('plugin.base64', { text: 'a', mode: 'bad' })).toContain('mode 仅支持')
    })

    it('hex：文本 ↔ Hex（空格分隔）与非法输入', () => {
        const encoded = expectOk('plugin.hex', { text: 'AB' })
        expect(encoded).toBe('4142')
        expect(expectOk('plugin.hex', { text: 'AB', separator: 'space' })).toBe('41 42')
        expect(expectOk('plugin.hex', { text: '41 42', mode: 'decode' })).toBe('AB')
        expect(expectOk('plugin.hex', { text: 'e4bda0', mode: 'decode' })).toBe('你')
        expect(expectFail('plugin.hex', { text: 'abc', mode: 'decode' })).toContain('Hex 解码失败')
        expect(expectFail('plugin.hex', { text: 'zz', mode: 'decode' })).toContain('Hex 解码失败')
        expect(expectFail('plugin.hex', { text: '41', separator: 'comma' })).toContain(
            'separator 仅支持'
        )
    })

    it('编码工具底层往返：UTF-8/Base64/Hex 与非法输入', () => {
        const bytes = encodeUtf8('白泽😀')
        expect(decodeUtf8(bytes)).toBe('白泽😀')
        expect(bytesToHex(bytes)).toBe(
            [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
        )
        const base64 = bytesToBase64(bytes)
        expect(bytesToBase64(bytes, true)).not.toContain('+')
        expect(base64ToBytes(base64)).toEqual(bytes)
        expect(base64ToBytes('')).toEqual(new Uint8Array(0))
        expect(base64ToBytes('a')).toBeNull()
        expect(base64ToBytes('====')).toEqual(new Uint8Array(0))
        expect(hexToBytes('abc')).toBeNull()
        expect(hexToBytes('zz')).toBeNull()
        expect(hexToBytes('41 42')).toEqual(new Uint8Array([0x41, 0x42]))
        expect(encodeBase64Text('abc')).toBe('YWJj')
        expect(decodeBase64Text('YWJj')).toBe('abc')
        expect(decodeBase64Text('!!')).toBeNull()
    })
})

describe('plugin-tool-runner：时间戳 / 哈希 / UUID / 进制 / 统计', () => {
    it('timestamp：时间戳→ISO/本地、日期→时间戳、单位与非法输入', () => {
        expect(expectOk('plugin.timestamp', { value: '1700000000' })).toBe(
            new Date(1_700_000_000_000).toISOString()
        )
        expect(expectOk('plugin.timestamp', { value: '1700000000000', format: 'local' })).toMatch(
            /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
        )
        expect(
            expectOk('plugin.timestamp', {
                value: '2026-11-29T00:00:00.000Z',
                direction: 'to-timestamp'
            })
        ).toBe(String(Date.parse('2026-11-29T00:00:00.000Z')))
        expect(
            expectOk('plugin.timestamp', {
                value: '2026-11-29T00:00:00.000Z',
                direction: 'to-timestamp',
                unit: 's'
            })
        ).toBe(String(Math.floor(Date.parse('2026-11-29T00:00:00.000Z') / 1000)))
        expect(expectFail('plugin.timestamp', { value: 'abc' })).toContain('必须是整数')
        expect(expectFail('plugin.timestamp', { value: '', direction: 'to-timestamp' })).toContain(
            '不能为空'
        )
        expect(
            expectFail('plugin.timestamp', { value: 'not-a-date', direction: 'to-timestamp' })
        ).toContain('无法解析日期')
        expect(expectFail('plugin.timestamp', { value: '1', direction: 'bad' })).toContain(
            'direction 仅支持'
        )
        expect(expectFail('plugin.timestamp', { value: '1', format: 'bad' })).toContain(
            'format 仅支持'
        )
    })

    it('hash：未注入 provider → 可读失败；注入 node:crypto → hex/base64 正确', () => {
        setPluginToolHashProvider(null)
        expect(expectFail('plugin.hash', { text: 'abc' })).toContain('哈希算法不可用')
        setPluginToolHashProvider({
            hash: (algorithm, data) => createHash(algorithm).update(data).digest('hex')
        })
        expect(getPluginToolHashProvider()).not.toBeNull()
        expect(expectOk('plugin.hash', { text: 'abc' })).toBe(
            createHash('sha256').update('abc').digest('hex')
        )
        expect(expectOk('plugin.hash', { text: 'abc', algorithm: 'md5' })).toBe(
            createHash('md5').update('abc').digest('hex')
        )
        const base64Digest = expectOk('plugin.hash', {
            text: 'abc',
            algorithm: 'sha1',
            encoding: 'base64'
        })
        expect(base64Digest).toBe(createHash('sha1').update('abc').digest('base64'))
        expect(expectFail('plugin.hash', { text: 'abc', algorithm: 'bad' })).toContain(
            'algorithm 仅支持'
        )
        expect(expectFail('plugin.hash', { text: 'abc', encoding: 'bad' })).toContain(
            'encoding 仅支持'
        )
        // 非法 provider 输出 → 可读错误
        setPluginToolHashProvider({ hash: () => 'zz' })
        expect(expectFail('plugin.hash', { text: 'abc' })).toContain('哈希提供者返回了非法结果')
        setPluginToolHashProvider({ hash: () => 'abc' })
        expect(expectFail('plugin.hash', { text: 'abc', encoding: 'base64' })).toContain(
            '哈希提供者返回了非法结果'
        )
    })

    it('uuid：v4 格式、数量、大写/大括号与非法参数', () => {
        const one = expectOk('plugin.uuid', {})
        expect(one).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
        expect(generateUuidV4()).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        )
        const multi = expectOk('plugin.uuid', { count: 3, uppercase: true, braces: true })
        const lines = multi.split('\n')
        expect(lines).toHaveLength(3)
        expect(lines[0]).toMatch(/^\{[0-9A-F-]{36}\}$/)
        // 数量钳制到 50；小数截断为整数
        expect(expectOk('plugin.uuid', { count: 999 }).split('\n')).toHaveLength(50)
        expect(expectOk('plugin.uuid', { count: 1.5 }).split('\n')).toHaveLength(1)
        expect(expectFail('plugin.uuid', { count: 'x' })).toContain('必须是有限数字')
    })

    it('radix：进制转换、大整数、非法数字与非法进制（钳制）', () => {
        expect(expectOk('plugin.radix', { value: '255', fromBase: 10, toBase: 16 })).toBe('ff')
        expect(expectOk('plugin.radix', { value: 'FF', fromBase: 16, toBase: 2 })).toBe('11111111')
        expect(expectOk('plugin.radix', { value: '-10', fromBase: 10, toBase: 2 })).toBe('-1010')
        expect(expectOk('plugin.radix', { value: '5', fromBase: 99, toBase: 99 })).toBe('5')
        const bigValue = '1'.repeat(20)
        expect(expectOk('plugin.radix', { value: bigValue, fromBase: 10 })).toBe(
            BigInt(bigValue).toString(16)
        )
        expect(expectFail('plugin.radix', { value: '2', fromBase: 2 })).toContain('不是合法')
        expect(expectFail('plugin.radix', { value: '-' })).toContain('不能为空')
        expect(expectFail('plugin.radix', { value: 'a b' })).toContain('只能包含数字与字母')
    })

    it('text-stats：字符/行/词/中文/字节统计（JSON 输出）', () => {
        const stats = JSON.parse(expectOk('plugin.text-stats', { text: '你好 world\nabc' }))
        expect(stats.characters).toBe(12)
        expect(stats.lines).toBe(2)
        expect(stats.nonEmptyLines).toBe(2)
        expect(stats.words).toBe(3)
        expect(stats.cjkCharacters).toBe(2)
        expect(stats.bytes).toBe(16)
        expect(stats.maxLineLength).toBe(8)
        const empty = JSON.parse(expectOk('plugin.text-stats', { text: '' }))
        expect(empty).toMatchObject({ characters: 0, lines: 0, words: 0 })
    })

    it('regex-test：test/match/replace、零宽匹配、非法正则/标志', () => {
        const tested = JSON.parse(
            expectOk('plugin.regex-test', { pattern: 'a+', input: 'aa bb aaa' })
        )
        expect(tested.matched).toBe(true)
        expect(tested.matchCount).toBe(2)
        expect(tested.firstMatch).toBe('aa')
        const matched = JSON.parse(
            expectOk('plugin.regex-test', {
                pattern: '(a)(b)',
                input: 'ab ab',
                mode: 'match'
            })
        )
        expect(matched.matchCount).toBe(2)
        expect(matched.matches[0].groups).toEqual(['a', 'b'])
        expect(
            expectOk('plugin.regex-test', {
                pattern: 'a',
                input: 'a-a',
                mode: 'replace',
                replacement: 'X'
            })
        ).toBe('X-X')
        // 零宽匹配不死循环（上限 100）
        const zeroWidth = JSON.parse(
            expectOk('plugin.regex-test', { pattern: '(?=a)', input: 'a'.repeat(5), mode: 'match' })
        )
        expect(zeroWidth.matchCount).toBe(5)
        expect(expectFail('plugin.regex-test', { pattern: '(', input: 'a' })).toContain(
            '正则表达式非法'
        )
        expect(expectFail('plugin.regex-test', { pattern: 'a', input: 'a', flags: 'z' })).toContain(
            '不支持的正则标志'
        )
        expect(
            expectFail('plugin.regex-test', { pattern: 'a', input: 'a', mode: 'bad' })
        ).toContain('mode 仅支持')
    })
})

describe('plugin-tool-runner：输出上限', () => {
    it('clampPluginToolOutput：未超限原样返回；超限截断并标注', () => {
        expect(clampPluginToolOutput('abc')).toBe('abc')
        const huge = 'x'.repeat(PLUGIN_TOOL_OUTPUT_MAX_CHARS + 10)
        const clamped = clampPluginToolOutput(huge)
        expect(clamped.length).toBeGreaterThan(PLUGIN_TOOL_OUTPUT_MAX_CHARS)
        expect(clamped).toContain('输出已截断')
        expect(clamped.startsWith('x'.repeat(100))).toBe(true)
    })

    it('runPluginTool 返回结构恒为 { ok, output } 或 { ok, error }', () => {
        const results: PluginToolRunResult[] = [
            runPluginTool('plugin.uuid', {}),
            runPluginTool('plugin.json-format', { text: 'bad' })
        ]
        for (const result of results) {
            if (result.ok) {
                expect(typeof result.output).toBe('string')
            } else {
                expect(typeof result.error).toBe('string')
                expect(result.error.length).toBeGreaterThan(0)
            }
        }
    })
})

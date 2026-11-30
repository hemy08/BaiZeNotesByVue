import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { DIALOG_WIDTH_SIZE_VALUES } from '../../../../src/renderer/src/components/dialogs/dialog-metrics'

const ROOT = path.resolve(__dirname, '../../../..')
const DIALOG_DIRS = [
    'src/renderer/src/components/dialogs',
    'src/renderer/src/components/llm-wiki',
    'src/renderer/src/components/Markdown',
    'src/renderer/src/components/Graph',
    'src/renderer/src/components/search'
]

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full, out)
        else if (entry.name.endsWith('.vue')) out.push(full)
    }
    return out
}

function baseDialogTags(): Array<{ file: string; tag: string }> {
    const result: Array<{ file: string; tag: string }> = []
    for (const dir of DIALOG_DIRS) {
        for (const file of walk(path.join(ROOT, dir))) {
            const source = fs.readFileSync(file, 'utf8')
            for (const match of source.matchAll(/<BaseDialog\b[\s\S]*?>/g)) {
                result.push({ file: path.relative(ROOT, file).replace(/\\/g, '/'), tag: match[0] })
            }
        }
    }
    return result
}

describe('2.0 对话框宽度阶梯（P2）', () => {
    const tags = baseDialogTags()

    it('BaseDialog 数量 >= 52（棘轮只增不减）', () => {
        expect(tags.length).toBeGreaterThanOrEqual(52)
    })

    it('不再使用静态像素 width（统一 width-size 语义档）', () => {
        const offenders = tags.filter(({ tag }) => /\swidth="\d+px"/.test(tag))
        expect(offenders.map((item) => item.file)).toEqual([])
    })

    it('width-size 取值均属于五档', () => {
        const allowed = new Set<string>(DIALOG_WIDTH_SIZE_VALUES)
        const offenders = tags
            .map(({ tag }) => /\swidth-size="([^"]+)"/.exec(tag)?.[1])
            .filter((value): value is string => Boolean(value))
            .filter((value) => !allowed.has(value))
        expect(offenders).toEqual([])
    })
})

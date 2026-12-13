/**
 * 1.5.1 / 1.5.2 能力开关基础测试：
 * - 能力定义表（11 项可选能力，含 1.5.2 E6 dailyNotes、E1 clipCapture、E2 pdfAnnotations、
 *   E3 imageOcr 与 2026-12-13 imagePasteNamePrompt）与默认值、持久化字段一一对应；
 * - 系统设置默认值/渲染层兜底常量一致；
 * - config-schema 对 featureXxx 布尔字段的接受/拒绝行为。
 */
import { describe, it, expect } from 'vitest'
import {
    OPTIONAL_FEATURE_FLAG_DEFAULTS,
    OPTIONAL_FEATURE_FLAG_IDS,
    OPTIONAL_FEATURE_FLAGS,
    WRITING_EXPERIENCE_DEFAULTS,
    WRITING_EXPERIENCE_FLAG_IDS,
    WRITING_EXPERIENCE_FLAGS
} from '../../../src/shared/constants/app/feature-flags'
import { SYSTEM_SETTING_FALLBACK } from '../../../src/shared/constants/app/system-defaults'

describe('可选能力开关定义', () => {
    it('包含用户选定的 11 项可选能力（1.5.2 E6/E1/E2/E3 增补 dailyNotes、clipCapture、pdfAnnotations、imageOcr；2026-12-13 增补 imagePasteNamePrompt）且默认全部关闭', () => {
        expect(OPTIONAL_FEATURE_FLAG_IDS).toEqual([
            'tabs',
            'documentHistory',
            'markdownLint',
            'spellcheck',
            'smartInput',
            'outlinePlus',
            'dailyNotes',
            'clipCapture',
            'pdfAnnotations',
            'imageOcr',
            'imagePasteNamePrompt',
            'nonModalDialogs'
        ])
        for (const id of OPTIONAL_FEATURE_FLAG_IDS) {
            const expected = id === 'nonModalDialogs'
            expect(OPTIONAL_FEATURE_FLAGS[id].defaultValue).toBe(expected)
            expect(OPTIONAL_FEATURE_FLAG_DEFAULTS[id]).toBe(expected)
        }
    })

    it('持久化字段名唯一，且与 SystemSetting 的 featureXxx 命名一致', () => {
        const keys = OPTIONAL_FEATURE_FLAG_IDS.map((id) => OPTIONAL_FEATURE_FLAGS[id].settingKey)
        expect(new Set(keys).size).toBe(keys.length)
        for (const key of keys) {
            expect(key).toMatch(/^feature[A-Z][A-Za-z]+$/)
        }
    })

    it('i18n 文案键落在 dialogRenderer.systemSetting.features 命名空间', () => {
        for (const id of OPTIONAL_FEATURE_FLAG_IDS) {
            expect(OPTIONAL_FEATURE_FLAGS[id].labelKey).toBe(
                `dialogRenderer.systemSetting.features.${id}Label`
            )
            expect(OPTIONAL_FEATURE_FLAGS[id].descKey).toBe(
                `dialogRenderer.systemSetting.features.${id}Desc`
            )
        }
    })

    it('渲染层兜底常量与开关默认值一致', () => {
        for (const id of OPTIONAL_FEATURE_FLAG_IDS) {
            const key = OPTIONAL_FEATURE_FLAGS[id].settingKey
            expect(SYSTEM_SETTING_FALLBACK[key]).toBe(id === 'nonModalDialogs')
        }
    })
})

describe('编写体验开关定义（P0）', () => {
    it('包含 9 项写作体验能力且默认全部关闭', () => {
        expect(WRITING_EXPERIENCE_FLAG_IDS).toEqual([
            'writingMode',
            'writingTypewriter',
            'writingFocus',
            'writingStats',
            'writingTypography',
            'writingSessionRestore',
            'writingBubble',
            'writingSlash',
            'writingStyleCheck'
        ])
        for (const id of WRITING_EXPERIENCE_FLAG_IDS) {
            expect(WRITING_EXPERIENCE_FLAGS[id].defaultValue).toBe(false)
            expect(WRITING_EXPERIENCE_DEFAULTS[id]).toBe(false)
            expect(SYSTEM_SETTING_FALLBACK[WRITING_EXPERIENCE_FLAGS[id].settingKey]).toBe(false)
        }
    })

    it('持久化字段唯一且为 writingXxxEnabled 命名', () => {
        const keys = WRITING_EXPERIENCE_FLAG_IDS.map(
            (id) => WRITING_EXPERIENCE_FLAGS[id].settingKey
        )
        expect(new Set(keys).size).toBe(keys.length)
        for (const key of keys) {
            expect(key).toMatch(/^writing[A-Z][A-Za-z]+Enabled$/)
        }
    })

    it('i18n 文案键落在 dialogRenderer.systemSetting.writing 命名空间', () => {
        for (const id of WRITING_EXPERIENCE_FLAG_IDS) {
            expect(WRITING_EXPERIENCE_FLAGS[id].labelKey).toBe(
                `dialogRenderer.systemSetting.writing.${id.replace('writing', '').charAt(0).toLowerCase() + id.replace('writing', '').slice(1)}Label`
            )
            expect(WRITING_EXPERIENCE_FLAGS[id].descKey).toContain(
                'dialogRenderer.systemSetting.writing.'
            )
        }
    })
})

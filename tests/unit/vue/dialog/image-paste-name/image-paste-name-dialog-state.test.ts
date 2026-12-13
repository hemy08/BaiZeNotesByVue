/**
 * 2026-12-13（用户需求）：粘贴图片手动命名对话框状态（模块单例）单测。
 *
 * 状态模块负责「打开文件名对话框 → 等待用户确认/取消」的 Promise 请求/响应协议，
 * 本文件锁定以下契约（纯 Node 环境，无需 DOM）：
 * 1. request 打开对话框并回填建议名，在用户响应前请求保持未决；
 * 2. confirm 以 trim 后的文件名结算并隐藏；空/纯空白按取消处理（防御）；
 * 3. cancel 以 null 结算并隐藏；
 * 4. 重入：已有未决请求时再次 request，旧请求先按取消（null）结算，避免 Promise 悬挂；
 * 5. reset 复位状态并结算未决请求；无未决请求时 confirm/cancel/reset 均为空操作不抛错。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import {
    cancelImagePasteName,
    confirmImagePasteName,
    imagePasteNameDialogState,
    requestImagePasteFileName,
    resetImagePasteNameDialogForTesting
} from '../../../../../src/renderer/src/components/dialogs/simple/image-paste-name-dialog-state'

beforeEach(() => {
    resetImagePasteNameDialogForTesting()
})

describe('image-paste-name-dialog-state 请求/响应', () => {
    it('request 打开对话框并回填建议名；用户响应前保持未决', async () => {
        let settled = false
        const pending = requestImagePasteFileName('image-20261213-113500')
        void pending.then(() => {
            settled = true
        })

        expect(imagePasteNameDialogState.visible).toBe(true)
        expect(imagePasteNameDialogState.suggestedName).toBe('image-20261213-113500')
        await Promise.resolve()
        expect(settled).toBe(false)

        cancelImagePasteName()
        await expect(pending).resolves.toBeNull()
        expect(imagePasteNameDialogState.visible).toBe(false)
    })

    it('confirm 以 trim 后的文件名结算并隐藏对话框', async () => {
        const pending = requestImagePasteFileName('建议名')
        confirmImagePasteName('  my-shot  ')

        await expect(pending).resolves.toBe('my-shot')
        expect(imagePasteNameDialogState.visible).toBe(false)
    })

    it('confirm 空/纯空白名按取消处理（防御，对话框侧已校验）', async () => {
        const pending = requestImagePasteFileName('建议名')
        confirmImagePasteName('   ')

        await expect(pending).resolves.toBeNull()
        expect(imagePasteNameDialogState.visible).toBe(false)
    })

    it('cancel 以 null 结算并隐藏对话框', async () => {
        const pending = requestImagePasteFileName('建议名')
        cancelImagePasteName()

        await expect(pending).resolves.toBeNull()
        expect(imagePasteNameDialogState.visible).toBe(false)
    })
})

describe('image-paste-name-dialog-state 重入与清理', () => {
    it('重入：旧请求先按取消结算，新请求替换建议名并可正常确认', async () => {
        const first = requestImagePasteFileName('image-20261213-113500')
        const second = requestImagePasteFileName('image-20261213-113501')

        // 旧请求（上一次粘贴）不会悬挂：按取消（null）结算
        await expect(first).resolves.toBeNull()
        expect(imagePasteNameDialogState.visible).toBe(true)
        expect(imagePasteNameDialogState.suggestedName).toBe('image-20261213-113501')

        confirmImagePasteName('second-shot')
        await expect(second).resolves.toBe('second-shot')
        expect(imagePasteNameDialogState.visible).toBe(false)
    })

    it('reset 复位显隐/建议名并按取消结算未决请求', async () => {
        const pending = requestImagePasteFileName('建议名')
        resetImagePasteNameDialogForTesting()

        await expect(pending).resolves.toBeNull()
        expect(imagePasteNameDialogState.visible).toBe(false)
        expect(imagePasteNameDialogState.suggestedName).toBe('')
    })

    it('无未决请求时 confirm/cancel/reset 均为空操作且不抛错', () => {
        expect(() => confirmImagePasteName('x')).not.toThrow()
        expect(() => cancelImagePasteName()).not.toThrow()
        expect(() => resetImagePasteNameDialogForTesting()).not.toThrow()
        expect(imagePasteNameDialogState.visible).toBe(false)
    })

    it('取消后再次 request 可正常打开新请求', async () => {
        const first = requestImagePasteFileName('第一次')
        cancelImagePasteName()
        await expect(first).resolves.toBeNull()

        const second = requestImagePasteFileName('第二次')
        expect(imagePasteNameDialogState.visible).toBe(true)
        expect(imagePasteNameDialogState.suggestedName).toBe('第二次')

        confirmImagePasteName('第二次')
        await expect(second).resolves.toBe('第二次')
    })
})

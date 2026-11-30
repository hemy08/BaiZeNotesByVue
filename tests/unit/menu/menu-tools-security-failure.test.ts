/**
 * menu-tools.ts 安全模块加载失败降级（1.5.7 批次 B 动态 URL 查询的安全兜底分支）。
 *
 * 单独成文件的原因：需要把「安全工具模块动态 import 失败」注入到 handler 执行链中，
 * 而 menu-tools.test.ts 的正常用例需要安全模块可用（两套 mock 不能共存于同一模块图）。
 *
 * 期望行为：URL 安全校验模块不可用时**失败关闭**——记录 error 日志、不调用
 * OpenOnlineWebPage（不绕过协议白名单），handler 返回 false。
 */
import { describe, it, expect, vi } from 'vitest'

const failureMocks = vi.hoisted(() => ({
    openOnlineWebPage: vi.fn(),
    loggerError: vi.fn()
}))

vi.mock('../../../src/main/dialogs/dialogs', () => ({
    OpenOnlineWebPage: failureMocks.openOnlineWebPage
}))

vi.mock('../../../src/main/utils/logger', () => ({
    logger: {
        debug: vi.fn(),
        info: vi.fn(),
        log: vi.fn(),
        warn: vi.fn(),
        error: failureMocks.loggerError
    }
}))

// 菜单配置读取正常（默认配置含目标条目），仅安全模块不可用
vi.mock('../../../src/main/config/menu-config-store', () => ({
    getMenuConfigStore: () => ({
        getMenuBarConfig: async () => ({
            ok: true,
            config: {
                version: 1,
                groups: [
                    {
                        id: 'docs',
                        labelKey: 'menu.online.group.docs',
                        items: [
                            {
                                id: 'baize:menu:online:docs:docsmall',
                                labelKey: 'menu.online.docs.docsmall',
                                url: 'https://docsmall.com/'
                            }
                        ]
                    }
                ]
            },
            source: 'user'
        })
    })
}))

// 关键：安全工具模块加载失败（动态 import 抛错）
vi.mock('../../../src/main/utils/security/security', () => {
    throw new Error('security module unavailable')
})

import type { DynamicMenuHandlerNode } from '../../../src/main/ipc/menu/menu-handle'
import { onlineMenuHandlers } from '../../../src/main/ipc/menu/menu-tools'

describe('openConfiguredMenuUrl：安全模块不可用时失败关闭', () => {
    it('should not open any page and should log an error when the security module fails to load', async () => {
        const node = onlineMenuHandlers as unknown as DynamicMenuHandlerNode
        const handler = node.resolve('baize:menu:online:docs:docsmall')
        const result = await (handler({} as never) as Promise<boolean>)

        expect(result).toBe(false)
        expect(failureMocks.openOnlineWebPage).not.toHaveBeenCalled()
        expect(failureMocks.loggerError).toHaveBeenCalledWith(
            expect.stringContaining('安全校验模块不可用')
        )
    })
})

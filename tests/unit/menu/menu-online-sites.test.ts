/**
 * 1.5.7（用户需求）：在线菜单按用途域重构——新增站点 URL 映射与安全校验。
 *
 * 覆盖：
 * 1) 14 个新增站点（文档处理 6 / 开发工具 2 / 在线编辑器 3 / 团队与资源 1 / 云与部署 2）
 *    的「动作 id → 官方 https URL」映射逐条锁定（渲染层菜单只存 id/labelKey，URL 只在主进程）；
 * 2) 每个新增 URL 均为规范 https：通过真实 `isSafeExternalUrl`（仅 http/https 协议白名单）
 *    且经 `normalizeSafeExternalUrl` 规范化后与声明值一致（无 query/hash 推广参数）；
 * 3) 危险协议（javascript/file/data/vbscript/非法串）被既有安全层拒绝（断言保持）；
 * 4) 在线 handler 树全部 59 个入口（既有 45 + 新增 14）打开的 URL 均通过安全校验。
 *
 * 说明：`isSafeExternalUrl` 是「协议白名单」纯函数（仅 http/https），不负责内网地址判定；
 * 不可信网页窗口的导航/权限边界由 OpenOnlineWebPages 的独立 session + deny-all 处理器
 * 与既有 window-security / open-online-web-pages 测试守护（本文件不重复实现）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

const siteMocks = vi.hoisted(() => ({
    openOnlineWebPage: vi.fn(),
    getMenuBarConfig: vi.fn()
}))

vi.mock('../../../src/main/dialogs/dialogs', () => ({
    OpenOnlineWebPage: siteMocks.openOnlineWebPage
}))

// security.ts 仅使用 electron 的 shell（openExternalSafely）；单测环境无 Electron 运行时，
// 提供最小替身即可直接加载真实安全纯函数（不在 mock 范围内）。
vi.mock('electron', () => ({
    shell: { openExternal: vi.fn() },
    BrowserWindow: class {}
}))

// 1.5.7 批次 B：在线 handler 改为动态节点，点击时内部动态 import 配置 store；
// 替身默认返回内置默认配置（等于旧静态映射），使本文件继续锁定「动作 id → URL」契约。
vi.mock('../../../src/main/config/menu-config-store', () => ({
    getMenuConfigStore: () => ({ getMenuBarConfig: siteMocks.getMenuBarConfig })
}))

import {
    isSafeExternalUrl,
    normalizeSafeExternalUrl
} from '../../../src/main/utils/security/security'
import { onlineMenuHandlers, onlineSiteUrlMaps } from '../../../src/main/ipc/menu/menu-tools'
import type { DynamicMenuHandlerNode } from '../../../src/main/ipc/menu/menu-handle'
import { DEFAULT_MENU_CONFIGS } from '../../../src/shared/constants/ui/default-menu-configs'
import type { MenuBarConfigKey } from '../../../src/shared/constants/ui/default-menu-configs'

/** 执行一次在线菜单动作（动态 handler：按完整动作 id 查配置） */
async function openOnlineAction(action: string): Promise<unknown> {
    const node = onlineMenuHandlers as unknown as DynamicMenuHandlerNode
    expect(node.dynamicMenuHandlers).toBe(true)
    const handler = node.resolve(action)
    expect(typeof handler).toBe('function')
    return await (handler({} as never) as Promise<unknown>)
}

beforeEach(() => {
    siteMocks.openOnlineWebPage.mockClear()
    siteMocks.getMenuBarConfig.mockReset()
    siteMocks.getMenuBarConfig.mockImplementation(async (key: MenuBarConfigKey) => ({
        ok: true,
        config: DEFAULT_MENU_CONFIGS[key],
        source: 'default'
    }))
})

describe('在线菜单新增站点 URL（1.5.7）', () => {
    it('should declare exactly fourteen new sites in the five purpose domains', () => {
        expect(Object.keys(onlineSiteUrlMaps).sort()).toEqual([
            'cloud',
            'dev',
            'docs',
            'editor',
            'team'
        ])
        expect(Object.keys(onlineSiteUrlMaps.docs)).toHaveLength(6)
        expect(Object.keys(onlineSiteUrlMaps.dev)).toHaveLength(2)
        expect(Object.keys(onlineSiteUrlMaps.editor)).toHaveLength(3)
        expect(Object.keys(onlineSiteUrlMaps.team)).toHaveLength(1)
        expect(Object.keys(onlineSiteUrlMaps.cloud)).toHaveLength(2)
        const allUrls = Object.values(onlineSiteUrlMaps).flatMap((sites) => Object.values(sites))
        expect(allUrls).toHaveLength(14)
    })

    it('should route each new action id to its official https URL', async () => {
        const expected: Array<[string, string, string]> = [
            // 文档处理（PDF / 图片 / 格式转换）
            ['docs', 'docsmall', 'https://docsmall.com/'],
            ['docs', 'ilovepdf', 'https://www.ilovepdf.com/'],
            ['docs', 'smallpdf', 'https://smallpdf.com/'],
            ['docs', 'pdf24', 'https://tools.pdf24.org/'],
            ['docs', 'tinypng', 'https://tinypng.com/'],
            ['docs', 'cloudconvert', 'https://cloudconvert.com/'],
            // 开发工具
            ['dev', 'json-cn', 'https://www.json.cn/'],
            ['dev', 'regex101', 'https://regex101.com/'],
            // 在线编辑器
            ['editor', 'excalidraw', 'https://excalidraw.com/'],
            ['editor', 'drawio', 'https://app.diagrams.net/'],
            ['editor', 'codesandbox', 'https://codesandbox.io/'],
            // 团队与资源
            ['team', 'aotu', 'https://aotu.io/'],
            // 云与部署
            ['cloud', 'baidu-cloud', 'https://cloud.baidu.com/'],
            ['cloud', 'volcengine', 'https://www.volcengine.com/']
        ]
        expect(expected).toHaveLength(14)

        for (const [group, slug, url] of expected) {
            expect(onlineSiteUrlMaps[group][slug], `URL 映射缺失：${group}:${slug}`).toBe(url)
            siteMocks.openOnlineWebPage.mockClear()
            const action = `baize:menu:online:${group}:${slug}`
            const opened = await openOnlineAction(action)
            expect(opened, `在线动作应打开网页：${action}`).toBe(true)
            expect(siteMocks.openOnlineWebPage).toHaveBeenLastCalledWith(url)
        }
    })

    it('should use canonical https URLs accepted by isSafeExternalUrl', () => {
        for (const [group, sites] of Object.entries(onlineSiteUrlMaps)) {
            for (const [slug, url] of Object.entries(sites)) {
                expect(url, `${group}:${slug} 必须为 https`).toMatch(/^https:\/\/[^\s?#]+$/)
                // 真实安全纯函数校验（OpenOnlineWebPage 打开前使用同一判定）
                expect(isSafeExternalUrl(url), `${group}:${slug} 未通过安全校验`).toBe(true)
                // 规范化后与声明值一致：无协议混淆、无 query/hash 推广或跟踪参数
                expect(normalizeSafeExternalUrl(url)).toBe(url)
            }
        }
    })

    it('should keep the existing dangerous-protocol rejection behaviour', () => {
        // 既有安全断言保持：非 http/https 一律拒绝（OpenOnlineWebPage 打开前拦截）
        for (const dangerous of [
            'javascript:alert(1)',
            'file:///C:/Windows/System32/calc.exe',
            'data:text/html,<script>alert(1)</script>',
            'vbscript:msgbox(1)',
            'app://baize/index.html',
            'not a url',
            ''
        ]) {
            expect(isSafeExternalUrl(dangerous), `危险/非法 URL 不应通过：${dangerous}`).toBe(false)
        }
        expect(isSafeExternalUrl('https://docsmall.com/')).toBe(true)
        expect(isSafeExternalUrl('http://www.67tool.com/')).toBe(true)
    })

    it('should open only safe http(s) URLs from every online menu action (existing + new)', async () => {
        const items = DEFAULT_MENU_CONFIGS.online.groups.flatMap((group) => group.items)
        // 既有 45 + 新增 14
        expect(items).toHaveLength(59)
        for (const item of items) {
            siteMocks.openOnlineWebPage.mockClear()
            const opened = await openOnlineAction(item.id)
            expect(opened, `在线动作应打开网页：${item.id}`).toBe(true)
            const url = siteMocks.openOnlineWebPage.mock.calls[0]?.[0] as string
            expect(url).toMatch(/^https?:\/\//)
            expect(isSafeExternalUrl(url)).toBe(true)
        }
    })
})

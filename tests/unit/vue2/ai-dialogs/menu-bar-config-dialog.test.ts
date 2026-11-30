// @vitest-environment jsdom
/**
 * 1.5.7 菜单可配置化批次 C：菜单栏配置对话框单测
 * （`dialogs/complex/MenuBarConfigDialog.vue` + `dialogs/complex/menu-bar-config/*`）。
 *
 * 覆盖（对应需求验收）：
 * 1. 打开初始化：调用 loadMenuBarConfigs、三份配置深拷贝（编辑不污染 store 快照）、加载中占位、
 *    store 错误提示条、GitHub 单分组提示、默认配置同 URL 重复仅 warning 不阻断保存；
 * 2. tab：点击/键盘左右切换、三个 tab 各自草稿在切换后保留；
 * 3. 分组：新增（默认名「新分组」）、重命名（默认名称只读 + 自定义名称切换 + 恢复默认名称）、
 *    上下移、删除（空分组直接删 / 含条目二次确认可取消）；
 * 4. 条目：新增表单校验（名称必填 / URL 必填 / 协议 / 同组重复 / 上限）、启用开关、
 *    名称自定义/恢复默认、URL 编辑、上下移、删除、自动生成动作 id 前缀；
 * 5. 底部按钮：保存（成功 toast 且保持打开 / 失败错误提示 / 校验阻断）、重置二次确认、
 *    从磁盘重新加载、导入、导出、打开配置文件目录、关闭（不落盘）；
 * 6. 上限：分组达 20 / 组内达 100 时新增按钮禁用并提示。
 *
 * 说明：菜单配置 store 整体替身（配置内容可控、不触达受限 IPC）；Toast 使用真实模块，
 * 通过 toastState 断言「已保存，菜单已更新」等应用内提示。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'

/** 菜单配置 store 替身（渲染层唯一数据入口） */
const storeMocks = vi.hoisted(() => ({
    configs: {} as Record<string, unknown>,
    loadMenuBarConfigs: vi.fn(),
    getMenuBarConfigOrDefault: vi.fn(),
    saveMenuBarConfig: vi.fn(),
    resetMenuBarConfig: vi.fn(),
    reloadMenuBarConfig: vi.fn(),
    importMenuBarConfig: vi.fn(),
    exportMenuBarConfig: vi.fn(),
    openMenuBarConfigDir: vi.fn()
}))

vi.mock('@renderer/components/MenuBar/menu-bar-config-store', async () => {
    const { reactive } = await import('vue')
    const state = reactive<{ loading: boolean; loaded: boolean; error?: string }>({
        loading: false,
        loaded: true
    })
    return {
        __mockMenuBarConfigState: state,
        menuBarConfigState: state,
        loadMenuBarConfigs: storeMocks.loadMenuBarConfigs,
        getMenuBarConfigOrDefault: storeMocks.getMenuBarConfigOrDefault,
        saveMenuBarConfig: storeMocks.saveMenuBarConfig,
        resetMenuBarConfig: storeMocks.resetMenuBarConfig,
        reloadMenuBarConfig: storeMocks.reloadMenuBarConfig,
        importMenuBarConfig: storeMocks.importMenuBarConfig,
        exportMenuBarConfig: storeMocks.exportMenuBarConfig,
        openMenuBarConfigDir: storeMocks.openMenuBarConfigDir
    }
})

import MenuBarConfigDialog from '@renderer/components/dialogs/complex/MenuBarConfigDialog.vue'
import * as storeModule from '@renderer/components/MenuBar/menu-bar-config-store'
import { t } from '@renderer/common/i18n'
import { resetToastsForTesting, toastState } from '@renderer/common/toast'
import { DEFAULT_MENU_CONFIGS } from '../../../../src/shared/constants/ui/default-menu-configs'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuGroupConfig
} from '../../../../src/shared/constants/ui/default-menu-configs'

/** mock 工厂内的响应式 state（测试直接读写，模拟 store 的 loading/error） */
const mockState = (
    storeModule as unknown as {
        __mockMenuBarConfigState: { loading: boolean; loaded: boolean; error?: string }
    }
).__mockMenuBarConfigState

const ONLINE_LABEL = (): string => t('menu.online.group.docs')
const DEV_LABEL = (): string => t('menu.online.group.dev')

let wrapper: VueWrapper | null = null

/** 深拷贝默认配置（每个用例独立的 store 快照） */
function cloneDefault(key: MenuBarConfigKey): MenuBarConfig {
    return JSON.parse(JSON.stringify(DEFAULT_MENU_CONFIGS[key])) as MenuBarConfig
}

/** 安装 store 替身默认行为（GET 返回 configs 快照、写操作默认成功） */
function installStoreDefaults(): void {
    storeMocks.configs = {
        online: cloneDefault('online'),
        'ai-nav': cloneDefault('ai-nav'),
        github: cloneDefault('github')
    }
    storeMocks.loadMenuBarConfigs.mockResolvedValue(undefined)
    storeMocks.getMenuBarConfigOrDefault.mockImplementation(
        (key: MenuBarConfigKey) => storeMocks.configs[key] as MenuBarConfig
    )
    storeMocks.saveMenuBarConfig.mockResolvedValue({ ok: true })
    storeMocks.resetMenuBarConfig.mockResolvedValue({ ok: true })
    storeMocks.reloadMenuBarConfig.mockResolvedValue({
        ok: true,
        config: cloneDefault('online'),
        source: 'user'
    })
    storeMocks.importMenuBarConfig.mockResolvedValue({ ok: true, canceled: false })
    storeMocks.exportMenuBarConfig.mockResolvedValue({
        ok: true,
        canceled: false,
        filePath: 'C:/export/menu.json'
    })
    storeMocks.openMenuBarConfigDir.mockResolvedValue({
        ok: true,
        dir: 'C:/Users/me/.baizenotes/config'
    })
}

/** 挂载对话框（默认打开；teleport stub 便于 querySelector 断言） */
function mountDialog(visible = true): VueWrapper {
    wrapper = mount(MenuBarConfigDialog, {
        global: { stubs: { teleport: true } },
        props: { visible },
        attachTo: document.body
    })
    return wrapper
}

/** 打开对话框并等待初始化完成 */
async function mountAndReady(): Promise<VueWrapper> {
    const mounted = mountDialog()
    await flushPromises()
    return mounted
}

/** 点击选择器并等待异步落定 */
async function click(selector: string): Promise<void> {
    await wrapper!.find(selector).trigger('click')
    await flushPromises()
}

/** 最近一条 toast 文案 */
function lastToastMessage(): string | undefined {
    return toastState.toasts.at(-1)?.message
}

/** 取 store 替身里在线菜单配置快照（用于断言「未落盘」） */
function onlineSnapshot(): MenuBarConfig {
    return storeMocks.configs.online as MenuBarConfig
}

beforeEach(() => {
    for (const mock of Object.values(storeMocks)) {
        if (typeof mock === 'function' && 'mockReset' in mock) {
            ;(mock as ReturnType<typeof vi.fn>).mockReset()
        }
    }
    installStoreDefaults()
    mockState.loading = false
    mockState.error = undefined
    resetToastsForTesting()
})

afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
    resetToastsForTesting()
    vi.restoreAllMocks()
})

describe('打开初始化与加载态', () => {
    it('未打开时不渲染对话框内容，也不读取配置', async () => {
        mountDialog(false)
        await flushPromises()
        expect(wrapper!.find('.dialog-container').exists()).toBe(false)
        expect(storeMocks.loadMenuBarConfigs).not.toHaveBeenCalled()
    })

    it('打开后渲染三 tab / 分组列表 / 条目列表，并读取三份配置深拷贝', async () => {
        const sourceOnline = onlineSnapshot()
        const mounted = await mountAndReady()

        expect(storeMocks.loadMenuBarConfigs).toHaveBeenCalledTimes(1)
        expect(storeMocks.getMenuBarConfigOrDefault).toHaveBeenCalledWith('online')
        expect(storeMocks.getMenuBarConfigOrDefault).toHaveBeenCalledWith('ai-nav')
        expect(storeMocks.getMenuBarConfigOrDefault).toHaveBeenCalledWith('github')

        // 三个 tab + 默认选中在线
        const tabs = mounted.findAll('.mbc-tab')
        expect(tabs).toHaveLength(3)
        expect(tabs[0].attributes('aria-selected')).toBe('true')
        expect(mounted.find('.mbc-tabs').attributes('role')).toBe('tablist')
        expect(mounted.find('.mbc-panel').attributes('role')).toBe('tabpanel')

        // 在线默认 6 组，选中第一组「文档处理」
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(
            DEFAULT_MENU_CONFIGS.online.groups.length
        )
        expect(mounted.find('.mbc-group-row.is-selected')).toBeTruthy()
        expect(mounted.find('.mbc-group-name').text()).toBe(ONLINE_LABEL())
        // 第一组条目数 = 默认文档组条目数，首条 URL 完整渲染（title 悬浮可看全文）
        const firstItem = mounted.find('.mbc-item-row')
        expect(firstItem.find('.mbc-item-url').attributes('title')).toBe(
            DEFAULT_MENU_CONFIGS.online.groups[0].items[0].url
        )
        expect(firstItem.find('.mbc-item-id').text()).toBe(
            DEFAULT_MENU_CONFIGS.online.groups[0].items[0].id
        )
        // 深拷贝：修改草稿不污染 store 快照（未保存关闭不落盘的前提）
        await click('.mbc-add-group')
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(
            DEFAULT_MENU_CONFIGS.online.groups.length + 1
        )
        expect(sourceOnline.groups).toHaveLength(DEFAULT_MENU_CONFIGS.online.groups.length)
    })

    it('配置加载中显示 loading 占位（首开 store 仍在读取）', async () => {
        let resolveLoad!: () => void
        storeMocks.loadMenuBarConfigs.mockImplementation(
            () => new Promise<void>((resolve) => (resolveLoad = resolve))
        )
        mountDialog()
        await flushPromises()
        expect(wrapper!.find('[data-testid="mbc-loading"]').exists()).toBe(true)
        expect(wrapper!.find('.mbc-panel').exists()).toBe(false)

        resolveLoad()
        await flushPromises()
        expect(wrapper!.find('[data-testid="mbc-loading"]').exists()).toBe(false)
        expect(wrapper!.find('.mbc-panel').exists()).toBe(true)
    })

    it('store 错误以提示条展示（配置读取失败已回退默认，不阻塞编辑）', async () => {
        mockState.error = 'online: 读取菜单配置失败'
        const mounted = await mountAndReady()
        const banner = mounted.find('[data-testid="mbc-store-error"]')
        expect(banner.exists()).toBe(true)
        expect(banner.text()).toContain('读取菜单配置失败')
    })

    it('默认在线配置中的同组 URL 重复仅提示 warning，不阻断保存', async () => {
        const mounted = await mountAndReady()
        const warning = mounted.find('[data-testid="mbc-validation-warning"]')
        expect(warning.exists()).toBe(true)
        expect(warning.text()).toContain('同一分组内已存在相同 URL')
        // 保存按钮仍可用（warning 不阻断）
        expect(mounted.find('.mbc-save').attributes('disabled')).toBeUndefined()
    })
})

describe('tab 切换', () => {
    it('点击切换 tab，显示对应配置；切换回来后在线草稿保留', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-add-group')
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(
            DEFAULT_MENU_CONFIGS.online.groups.length + 1
        )

        await click('.mbc-tab[data-tab="ai-nav"]')
        expect(mounted.find('.mbc-panel').attributes('id')).toBe('mbc-panel-ai-nav')
        expect(mounted.find('.mbc-group-name').text()).toBe(t('menu.ai.group.hot'))
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(
            DEFAULT_MENU_CONFIGS['ai-nav'].groups.length
        )

        await click('.mbc-tab[data-tab="online"]')
        // 在线 tab 的新增分组草稿仍在（未保存但切换保留编辑状态）
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(
            DEFAULT_MENU_CONFIGS.online.groups.length + 1
        )
    })

    it('键盘左右方向键在三个 tab 之间循环切换', async () => {
        const mounted = await mountAndReady()
        expect(mounted.find('.mbc-tab[data-tab="online"]').attributes('aria-selected')).toBe('true')

        await mounted.find('.mbc-tabs').trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(mounted.find('.mbc-tab[data-tab="ai-nav"]').attributes('aria-selected')).toBe('true')

        await mounted.find('.mbc-tabs').trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(mounted.find('.mbc-tab[data-tab="github"]').attributes('aria-selected')).toBe('true')

        // 循环：GitHub 再向右回到在线
        await mounted.find('.mbc-tabs').trigger('keydown', { key: 'ArrowRight' })
        await flushPromises()
        expect(mounted.find('.mbc-tab[data-tab="online"]').attributes('aria-selected')).toBe('true')

        await mounted.find('.mbc-tabs').trigger('keydown', { key: 'ArrowLeft' })
        await flushPromises()
        expect(mounted.find('.mbc-tab[data-tab="github"]').attributes('aria-selected')).toBe('true')
    })

    it('GitHub tab 显示单分组平铺说明', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-tab[data-tab="github"]')
        const hint = mounted.find('.mbc-github-hint')
        expect(hint.exists()).toBe(true)
        expect(hint.text()).toContain('GitHub 菜单只有一个分组')
    })
})

describe('分组操作', () => {
    it('新增分组：默认名「新分组」并自动选中', async () => {
        const mounted = await mountAndReady()
        const before = mounted.findAll('.mbc-group-row').length
        await click('.mbc-add-group')

        const rows = mounted.findAll('.mbc-group-row')
        expect(rows).toHaveLength(before + 1)
        const added = rows.at(-1)!
        expect(added.find('.mbc-group-name').text()).toBe('新分组')
        expect(added.classes()).toContain('is-selected')
        // 新分组无条目 → 空态提示
        expect(mounted.find('.mbc-empty').text()).toContain('该分组还没有条目')
    })

    it('分组重命名：默认名称只读 + 切换自定义名称 + 恢复默认名称', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-group-rename')

        const form = mounted.find('[data-testid="mbc-group-form"]')
        expect(form.exists()).toBe(true)
        // 内置分组默认模式：只读展示默认多语言名称（带默认徽标）
        const defaultName = form.find('[data-testid="mbc-group-default-name"]')
        expect(defaultName.exists()).toBe(true)
        expect(defaultName.text()).toContain(ONLINE_LABEL())
        expect(defaultName.find('.mbc-badge').text()).toBe('默认')
        expect(form.find('#mbc-group-name-input').exists()).toBe(false)

        // 切到自定义名称 → 输入框预填当前展示名
        await click('.mbc-group-custom-name')
        const input = wrapper!.find('#mbc-group-name-input')
        expect(input.exists()).toBe(true)
        expect((input.element as HTMLInputElement).value).toBe(ONLINE_LABEL())
        await input.setValue('我的文档组')
        await click('.mbc-group-name-save')

        expect(mounted.find('.mbc-group-row.is-selected .mbc-group-name').text()).toBe('我的文档组')
        expect(mounted.find('[data-testid="mbc-group-form"]').exists()).toBe(false)

        // 再次重命名：已是自定义名称 → 直接输入框 + 恢复默认名称按钮
        await click('.mbc-group-rename')
        expect(wrapper!.find('#mbc-group-name-input').exists()).toBe(true)
        expect(wrapper!.find('.mbc-group-restore-name').exists()).toBe(true)
        await click('.mbc-group-restore-name')
        expect(wrapper!.find('[data-testid="mbc-group-default-name"]').exists()).toBe(true)
        await click('.mbc-group-name-save')
        expect(mounted.find('.mbc-group-row.is-selected .mbc-group-name').text()).toBe(
            ONLINE_LABEL()
        )
    })

    it('分组重名校验：保存名称时内联提示并保持表单打开', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-group-rename')
        await click('.mbc-group-custom-name')
        await wrapper!.find('#mbc-group-name-input').setValue(DEV_LABEL())
        await click('.mbc-group-name-save')

        expect(wrapper!.find('[data-testid="mbc-group-form"]').exists()).toBe(true)
        const error = wrapper!.find('.mbc-group-name-error')
        expect(error.exists()).toBe(true)
        expect(error.text()).toContain('重复')
        expect(mounted.find('.mbc-group-row.is-selected .mbc-group-name').text()).toBe(
            ONLINE_LABEL()
        )

        // 空名称同样被拦截
        await wrapper!.find('#mbc-group-name-input').setValue('   ')
        await click('.mbc-group-name-save')
        expect(wrapper!.find('.mbc-group-name-error').text()).toContain('不能为空')

        await click('.mbc-group-name-cancel')
        expect(wrapper!.find('[data-testid="mbc-group-form"]').exists()).toBe(false)
    })

    it('分组上移下移调整顺序', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-group-row:nth-child(2) .mbc-group-down')
        // 第二组（开发工具）下移后与第三组交换位置
        expect(mounted.findAll('.mbc-group-row')[2].find('.mbc-group-name').text()).toBe(
            DEV_LABEL()
        )
        await click('.mbc-group-row:nth-child(3) .mbc-group-up')
        expect(mounted.findAll('.mbc-group-row')[1].find('.mbc-group-name').text()).toBe(
            DEV_LABEL()
        )
        // 首组上移按钮禁用、末组下移按钮禁用
        const first = mounted.find('.mbc-group-row:first-child')
        expect(first.find('.mbc-group-up').attributes('disabled')).toBeDefined()
    })

    it('删除含条目的分组需二次确认（可取消）', async () => {
        const mounted = await mountAndReady()
        const before = mounted.findAll('.mbc-group-row').length
        await click('.mbc-group-delete')
        expect(mounted.find('[data-testid="mbc-confirm"]').exists()).toBe(true)
        expect(mounted.find('.mbc-confirm-message').text()).toContain('包含')
        expect(mounted.find('.mbc-confirm-message').text()).toContain('确定删除')

        // 取消：不删除
        await click('.mbc-confirm-cancel')
        expect(mounted.find('[data-testid="mbc-confirm"]').exists()).toBe(false)
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(before)

        // 确认：删除
        await click('.mbc-group-delete')
        await click('.mbc-confirm-ok')
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(before - 1)
    })

    it('删除空分组直接执行（无需二次确认）', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-add-group')
        const emptyIndex = mounted.findAll('.mbc-group-row').length
        await click(`.mbc-group-row:nth-child(${emptyIndex}) .mbc-group-delete`)
        expect(mounted.find('[data-testid="mbc-confirm"]').exists()).toBe(false)
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(emptyIndex - 1)
    })

    it('分组数量达上限（20）时新增按钮禁用并提示', async () => {
        const online = cloneDefault('online')
        const groups: MenuGroupConfig[] = Array.from({ length: 20 }, (_, index) => ({
            id: `group-${index}`,
            label: `分组 ${index}`,
            items: []
        }))
        online.groups = groups
        storeMocks.configs.online = online
        const mounted = await mountAndReady()

        expect(mounted.find('.mbc-add-group').attributes('disabled')).toBeDefined()
        expect(mounted.find('.mbc-limit-hint').text()).toContain('分组数量已达上限')
        const before = mounted.findAll('.mbc-group-row').length
        await click('.mbc-add-group')
        expect(mounted.findAll('.mbc-group-row')).toHaveLength(before)
    })
})

describe('条目操作', () => {
    it('新增条目：名称/URL 校验（必填、协议、同组重复）后追加自动 id', async () => {
        const mounted = await mountAndReady()
        const before = mounted.findAll('.mbc-item-row').length
        await click('.mbc-add-item')
        expect(mounted.find('[data-testid="mbc-add-item-form"]').exists()).toBe(true)

        // 空表单：名称与 URL 各自报错
        await click('.mbc-add-item-save')
        expect(mounted.find('.mbc-add-item-name-error').text()).toContain('不能为空')
        expect(mounted.find('.mbc-add-item-url-error').text()).toContain('URL 不能为空')
        expect(mounted.findAll('.mbc-item-row')).toHaveLength(before)

        // 非 http(s) URL
        await wrapper!.find('#mbc-add-item-name').setValue('新站点')
        await wrapper!.find('#mbc-add-item-url').setValue('ftp://example.com/')
        await click('.mbc-add-item-save')
        expect(mounted.find('.mbc-add-item-url-error').text()).toContain('http')

        // 同组内 URL 重复
        const existingUrl = DEFAULT_MENU_CONFIGS.online.groups[0].items[0].url
        await wrapper!.find('#mbc-add-item-url').setValue(existingUrl)
        await click('.mbc-add-item-save')
        expect(mounted.find('.mbc-add-item-url-error').text()).toContain('相同 URL')

        // 合法输入：追加到末尾，自动生成域内 custom- 动作 id
        await wrapper!.find('#mbc-add-item-url').setValue('https://new-site.example/')
        await click('.mbc-add-item-save')
        const rows = mounted.findAll('.mbc-item-row')
        expect(rows).toHaveLength(before + 1)
        const added = rows.at(-1)!
        expect(added.find('.mbc-item-name').text()).toBe('新站点')
        expect(added.find('.mbc-item-url').text()).toBe('https://new-site.example/')
        expect(added.find('.mbc-item-id').text()).toMatch(/^baize:menu:online:custom-[a-z0-9]{6}$/)
        expect(mounted.find('[data-testid="mbc-add-item-form"]').exists()).toBe(false)
    })

    it('新增条目名称超长（>80）被拦截', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-add-item')
        await wrapper!.find('#mbc-add-item-name').setValue('x'.repeat(81))
        await wrapper!.find('#mbc-add-item-url').setValue('https://long-name.example/')
        await click('.mbc-add-item-save')
        expect(mounted.find('.mbc-add-item-name-error').text()).toContain('80')
    })

    it('启用开关切换（仅改草稿，不落盘；禁用行标记）', async () => {
        const mounted = await mountAndReady()
        const checkbox = mounted.find('.mbc-item-enabled')
        expect((checkbox.element as HTMLInputElement).checked).toBe(true)
        await checkbox.trigger('change')
        await flushPromises()
        expect((mounted.find('.mbc-item-enabled').element as HTMLInputElement).checked).toBe(false)
        expect(mounted.find('.mbc-item-row').classes()).toContain('is-disabled')
        // 深拷贝：store 快照未被修改
        expect(onlineSnapshot().groups[0].items[0].enabled).toBeUndefined()
    })

    it('条目重命名（自定义名称 ↔ 恢复默认名称）与 URL 编辑', async () => {
        const mounted = await mountAndReady()
        const originalName = t('menu.online.docs.docsmall')
        await click('.mbc-item-edit')
        expect(mounted.find('[data-testid="mbc-item-form"]').exists()).toBe(true)
        // 默认模式：只读展示默认名称 + 默认徽标 + 动作 id
        expect(mounted.find('[data-testid="mbc-item-default-name"]').text()).toContain(originalName)
        expect(mounted.find('.mbc-item-form .mbc-item-id').text()).toBe(
            'baize:menu:online:docs:docsmall'
        )

        await click('.mbc-item-custom-name')
        await wrapper!.find('#mbc-item-name-input').setValue('我的文档转换')
        await wrapper!.find('#mbc-item-url-input').setValue('https://my-doc.example/')
        await click('.mbc-item-save')

        const firstItem = mounted.find('.mbc-item-row')
        expect(firstItem.find('.mbc-item-name').text()).toBe('我的文档转换')
        expect(firstItem.find('.mbc-item-url').text()).toBe('https://my-doc.example/')
        // 自定义名称后不再展示默认徽标
        expect(firstItem.find('.mbc-item-default-badge').exists()).toBe(false)

        // 恢复默认名称
        await click('.mbc-item-edit')
        expect(wrapper!.find('.mbc-item-restore-name').exists()).toBe(true)
        await click('.mbc-item-restore-name')
        expect(wrapper!.find('[data-testid="mbc-item-default-name"]').exists()).toBe(true)
        await click('.mbc-item-save')
        expect(mounted.find('.mbc-item-row .mbc-item-name').text()).toBe(originalName)
        expect(mounted.find('.mbc-item-row .mbc-item-default-badge').exists()).toBe(true)
    })

    it('条目编辑 URL 非法时拦截并保持表单打开', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-item-edit')
        await wrapper!.find('#mbc-item-url-input').setValue('javascript:alert(1)')
        await click('.mbc-item-save')
        expect(mounted.find('[data-testid="mbc-item-form"]').exists()).toBe(true)
        expect(mounted.find('.mbc-item-url-error').text()).toContain('http')
        expect(mounted.find('.mbc-item-row .mbc-item-url').text()).toBe(
            DEFAULT_MENU_CONFIGS.online.groups[0].items[0].url
        )
        await click('.mbc-item-cancel')
        expect(mounted.find('[data-testid="mbc-item-form"]').exists()).toBe(false)
    })

    it('条目上移下移与删除', async () => {
        const mounted = await mountAndReady()
        const names = (): string[] =>
            mounted.findAll('.mbc-item-row .mbc-item-name').map((item) => item.text())
        const original = names()

        await click('.mbc-item-row:nth-child(2) .mbc-item-up')
        expect(names()[0]).toBe(original[1])
        expect(names()[1]).toBe(original[0])

        await click('.mbc-item-row:nth-child(1) .mbc-item-down')
        expect(names()[0]).toBe(original[0])

        const before = names().length
        await click('.mbc-item-row:nth-child(1) .mbc-item-delete')
        expect(names()).toHaveLength(before - 1)
    })

    it('组内条目达上限（100）时新增按钮禁用并提示', async () => {
        const online = cloneDefault('online')
        online.groups = [
            {
                id: 'full-group',
                label: '满组',
                items: Array.from({ length: 100 }, (_, index) => ({
                    id: `baize:menu:online:full:${index}`,
                    label: `条目 ${index}`,
                    url: `https://full.example/${index}`
                }))
            }
        ]
        storeMocks.configs.online = online
        const mounted = await mountAndReady()

        expect(mounted.find('.mbc-add-item').attributes('disabled')).toBeDefined()
        expect(mounted.find('.mbc-limit-hint').text()).toContain('条目数量已达上限')
        await click('.mbc-add-item')
        expect(mounted.find('[data-testid="mbc-add-item-form"]').exists()).toBe(false)
    })
})

describe('底部按钮：保存 / 重置 / 重载 / 导入 / 导出 / 打开目录 / 关闭', () => {
    it('保存成功：调用 saveMenuBarConfig、toast「已保存，菜单已更新」且保持对话框打开', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-group-rename')
        await click('.mbc-group-custom-name')
        await wrapper!.find('#mbc-group-name-input').setValue('改名后的分组')
        await click('.mbc-group-name-save')
        await click('.mbc-save')

        expect(storeMocks.saveMenuBarConfig).toHaveBeenCalledTimes(1)
        const [menuKey, savedConfig] = storeMocks.saveMenuBarConfig.mock.calls[0] as [
            MenuBarConfigKey,
            MenuBarConfig
        ]
        expect(menuKey).toBe('online')
        // 保存载荷按数组顺序重排 order（1-based 连续）
        expect(savedConfig.groups.map((group) => group.order)).toEqual(
            savedConfig.groups.map((_group, index) => index + 1)
        )
        expect(savedConfig.groups[0].label).toBe('改名后的分组')
        expect(lastToastMessage()).toBe('已保存，菜单已更新')
        // 保持打开：未 emit close，面板仍在
        expect(wrapper!.emitted('close')).toBeUndefined()
        expect(mounted.find('.mbc-panel').exists()).toBe(true)
        // 保存成功后按 store 最新值刷新当前 tab 草稿
        expect(storeMocks.getMenuBarConfigOrDefault).toHaveBeenCalledTimes(4)
    })

    it('保存失败：展示主进程权威错误，不 toast、不关闭', async () => {
        storeMocks.saveMenuBarConfig.mockResolvedValue({
            ok: false,
            error: '写入菜单配置文件失败（请检查配置目录权限）'
        })
        const mounted = await mountAndReady()
        await click('.mbc-save')

        const banner = mounted.find('[data-testid="mbc-error"]')
        expect(banner.exists()).toBe(true)
        expect(banner.text()).toContain('保存失败')
        expect(banner.text()).toContain('写入菜单配置文件失败')
        expect(lastToastMessage()).toBeUndefined()
        expect(wrapper!.emitted('close')).toBeUndefined()
    })

    it('客户端校验阻断保存：存在必填/格式错误时不调用保存并提示', async () => {
        const online = cloneDefault('online')
        // 构造阻断问题：分组名称缺失（labelKey/label 都没有）
        delete online.groups[0].labelKey
        delete online.groups[0].label
        storeMocks.configs.online = online
        const mounted = await mountAndReady()

        // 保存按钮保持可点击（点击后给出校验未通过的明确原因，而非静默禁用）
        expect(mounted.find('.mbc-save').attributes('disabled')).toBeUndefined()
        await click('.mbc-save')
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
        expect(mounted.find('[data-testid="mbc-error"]').text()).toContain('校验未通过')
        // 可通过关闭按钮清除错误提示
        await click('[data-testid="mbc-error"] .mbc-banner-dismiss')
        expect(mounted.find('[data-testid="mbc-error"]').exists()).toBe(false)
    })

    it('重置为默认：二次确认（取消不重置 / 确认后重置并 toast）', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-reset')
        expect(mounted.find('[data-testid="mbc-confirm"]').exists()).toBe(true)
        expect(mounted.find('.mbc-confirm-message').text()).toContain('恢复为内置默认配置')

        await click('.mbc-confirm-cancel')
        expect(storeMocks.resetMenuBarConfig).not.toHaveBeenCalled()

        await click('.mbc-reset')
        await click('.mbc-confirm-ok')
        expect(storeMocks.resetMenuBarConfig).toHaveBeenCalledWith('online')
        expect(lastToastMessage()).toContain('已恢复默认菜单配置')
        expect(mounted.find('[data-testid="mbc-confirm"]').exists()).toBe(false)
    })

    it('从磁盘重新加载：调用 reload 并刷新草稿（保留损坏回退提示）', async () => {
        const updated = cloneDefault('online')
        updated.groups = [
            {
                id: 'reloaded',
                label: '磁盘上的新分组',
                items: [
                    {
                        id: 'baize:menu:online:reloaded:a',
                        label: '新条目',
                        url: 'https://r.example/'
                    }
                ]
            }
        ]
        storeMocks.reloadMenuBarConfig.mockResolvedValue({
            ok: true,
            config: updated,
            source: 'default',
            error: '菜单配置文件不是合法 JSON（已回退默认配置）'
        })
        storeMocks.getMenuBarConfigOrDefault.mockImplementation(
            (key: MenuBarConfigKey) =>
                (key === 'online' ? updated : storeMocks.configs[key]) as MenuBarConfig
        )
        const mounted = await mountAndReady()

        await click('.mbc-reload')
        expect(storeMocks.reloadMenuBarConfig).toHaveBeenCalledWith('online')
        expect(mounted.find('.mbc-group-name').text()).toBe('磁盘上的新分组')
        expect(mounted.find('[data-testid="mbc-status"]').text()).toContain('不是合法 JSON')
        expect(lastToastMessage()).toContain('已从磁盘重新加载配置')
    })

    it('重新加载失败：展示错误提示', async () => {
        storeMocks.reloadMenuBarConfig.mockResolvedValue({ ok: false, error: '读取失败' })
        const mounted = await mountAndReady()
        await click('.mbc-reload')
        expect(mounted.find('[data-testid="mbc-error"]').text()).toContain('重新加载失败')
        expect(lastToastMessage()).toBeUndefined()
    })

    it('导入：成功后刷新草稿并 toast；用户取消不提示', async () => {
        const imported = cloneDefault('online')
        imported.groups = [{ id: 'imported', label: '导入分组', items: [] }]
        storeMocks.importMenuBarConfig.mockResolvedValue({ ok: true, canceled: false })
        storeMocks.getMenuBarConfigOrDefault.mockImplementation(
            (key: MenuBarConfigKey) =>
                (key === 'online' ? imported : storeMocks.configs[key]) as MenuBarConfig
        )
        const mounted = await mountAndReady()
        await click('.mbc-import')
        expect(storeMocks.importMenuBarConfig).toHaveBeenCalledWith('online')
        expect(mounted.find('.mbc-group-name').text()).toBe('导入分组')
        expect(lastToastMessage()).toContain('导入成功')

        // 取消导入：不再 toast、不刷新
        resetToastsForTesting()
        storeMocks.importMenuBarConfig.mockResolvedValue({ ok: true, canceled: true })
        await click('.mbc-import')
        expect(lastToastMessage()).toBeUndefined()
    })

    it('导入失败：展示错误提示', async () => {
        storeMocks.importMenuBarConfig.mockResolvedValue({
            ok: false,
            error: '导入文件不是合法 JSON'
        })
        const mounted = await mountAndReady()
        await click('.mbc-import')
        expect(mounted.find('[data-testid="mbc-error"]').text()).toContain('导入失败')
        expect(mounted.find('[data-testid="mbc-error"]').text()).toContain('不是合法 JSON')
    })

    it('导出：成功 toast 文件路径；取消不提示', async () => {
        await mountAndReady()
        await click('.mbc-export')
        expect(storeMocks.exportMenuBarConfig).toHaveBeenCalledWith('online')
        expect(lastToastMessage()).toContain('C:/export/menu.json')

        resetToastsForTesting()
        storeMocks.exportMenuBarConfig.mockResolvedValue({ ok: true, canceled: true })
        await click('.mbc-export')
        expect(lastToastMessage()).toBeUndefined()
    })

    it('导出失败：展示错误提示', async () => {
        storeMocks.exportMenuBarConfig.mockResolvedValue({ ok: false, error: '写入失败' })
        const mounted = await mountAndReady()
        await click('.mbc-export')
        expect(mounted.find('[data-testid="mbc-error"]').text()).toContain('导出失败')
    })

    it('打开配置文件目录：调用 OPEN_DIR 封装并 toast；失败展示错误', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-open-dir')
        expect(storeMocks.openMenuBarConfigDir).toHaveBeenCalledTimes(1)
        expect(lastToastMessage()).toContain('已打开配置文件目录')

        storeMocks.openMenuBarConfigDir.mockResolvedValue({ ok: false, error: '系统无文件管理器' })
        await click('.mbc-open-dir')
        expect(mounted.find('[data-testid="mbc-error"]').text()).toContain('打开配置文件目录失败')
    })

    it('关闭：未保存改动不落盘（不调用 save，emit close，store 快照不变）', async () => {
        await mountAndReady()
        const sourceBefore = JSON.stringify(onlineSnapshot())
        await click('.mbc-add-group')
        await click('.mbc-group-rename')
        await click('.mbc-group-custom-name')
        await wrapper!.find('#mbc-group-name-input').setValue('临时改名')
        await click('.mbc-group-name-save')

        await click('.mbc-close')

        expect(wrapper!.emitted('close')).toHaveLength(1)
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
        expect(JSON.stringify(onlineSnapshot())).toBe(sourceBefore)
    })

    it('右上角关闭按钮同样只 emit close（显隐真源在宿主）', async () => {
        await mountAndReady()
        await wrapper!.find('.title-bar .close-btn').trigger('click')
        await flushPromises()
        expect(wrapper!.emitted('close')).toHaveLength(1)
        expect(storeMocks.saveMenuBarConfig).not.toHaveBeenCalled()
    })

    it('关闭后重新打开按 store 最新配置重新初始化（未保存草稿不跨打开保留）', async () => {
        const mounted = await mountAndReady()
        await click('.mbc-add-group')
        const groupCountWithDraft = mounted.findAll('.mbc-group-row').length
        await wrapper!.setProps({ visible: false })
        await flushPromises()
        await wrapper!.setProps({ visible: true })
        await flushPromises()

        expect(mounted.findAll('.mbc-group-row')).toHaveLength(
            DEFAULT_MENU_CONFIGS.online.groups.length
        )
        expect(groupCountWithDraft).toBe(DEFAULT_MENU_CONFIGS.online.groups.length + 1)
        // 重新打开会再次读取三份配置
        expect(storeMocks.loadMenuBarConfigs).toHaveBeenCalledTimes(2)
    })
})

describe('异步操作进行中禁用按钮（busy）', () => {
    it('保存进行中保存按钮禁用，完成后恢复', async () => {
        let resolveSave!: (value: { ok: boolean }) => void
        storeMocks.saveMenuBarConfig.mockImplementation(
            () => new Promise((resolve) => (resolveSave = resolve))
        )
        const mounted = await mountAndReady()
        expect(mounted.find('.mbc-save').attributes('disabled')).toBeUndefined()

        await mounted.find('.mbc-save').trigger('click')
        await flushPromises()
        expect(mounted.find('.mbc-save').attributes('disabled')).toBeDefined()

        resolveSave({ ok: true })
        await flushPromises()
        expect(mounted.find('.mbc-save').attributes('disabled')).toBeUndefined()
        expect(lastToastMessage()).toBe('已保存，菜单已更新')
    })
})

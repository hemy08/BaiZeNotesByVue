/**
 * 1.5.7 菜单可配置化批次 C：菜单栏配置对话框的共享草稿 / 校验 / 异步操作编排。
 *
 * ## 职责
 * - 三个 tab（在线 / AI 导航 / GitHub）各自维护一份**打开时深拷贝的草稿**；tab 切换保留各自
 *   编辑状态（未保存改动不落盘、关闭即丢弃）；
 * - 分组 / 条目的新增、重命名（默认名称 ↔ 自定义名称）、删除、上下移、启用开关；
 * - 保存前客户端校验（名称必填 ≤80 / URL http(s) 必填 / 组名重复 / 组内 URL 重复 / 上限），
 *   保存失败展示主进程权威校验 error（双保险）；成功后 toast「已保存，菜单已更新」且对话框保持打开；
 * - 重置（二次确认）/ 从磁盘重新加载 / 导入 / 导出 / 打开配置目录。
 *
 * ## 与 store 的关系
 * 所有落盘操作都经 `MenuBar/config/menu-bar-config-store.ts` 的封装函数（内部走受限 IPC）：
 * SAVE / RESET / RELOAD / IMPORT 成功后 store 会刷新响应式状态，菜单即时重建；
 * 本 composable 随后把当前 tab 的草稿替换为 store 中的最新值（其它 tab 的未保存草稿保留）。
 *
 * ## 纯逻辑分层
 * 草稿操作/校验的纯函数在 `./model.ts`（无 Vue/IPC），本文件只做响应式编排与 i18n 文案映射，
 * 便于两层分别单测。
 */
import { computed, reactive, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type {
    MenuBarConfig,
    MenuBarConfigKey,
    MenuGroupConfig,
    MenuItemConfig
} from '../../../../../../shared/constants/ui/default-menu-configs'
import { DEFAULT_MENU_CONFIGS } from '../../../../../../shared/constants/ui/default-menu-configs'
import { t } from '../../../../common/i18n'
import { showToast } from '../../../../common/toast'
import {
    exportMenuBarConfig,
    getMenuBarConfigOrDefault,
    importMenuBarConfig,
    loadMenuBarConfigs,
    menuBarConfigState,
    openMenuBarConfigDir,
    reloadMenuBarConfig,
    resetMenuBarConfig,
    saveMenuBarConfig
} from '../../../MenuBar/menu-bar-config-store'
import {
    addGroup,
    addItem,
    buildMenuBarConfigForSave,
    canAddGroup,
    canAddItem,
    cloneMenuBarConfig,
    deleteGroup,
    deleteItem,
    findDefaultGroup,
    findDefaultItem,
    hasCustomName,
    isBlockingIssue,
    MENU_BAR_CONFIG_LIMITS,
    MENU_BAR_CONFIG_TAB_LABEL_KEYS,
    MENU_BAR_CONFIG_TABS,
    moveGroup,
    moveItem,
    resolveEntryDisplayName,
    restoreGroupDefaultName,
    restoreItemDefaultName,
    setGroupCustomName,
    setItemCustomName,
    setItemEnabled,
    setItemUrl,
    validateGroupName,
    validateItemUrl,
    validateMenuBarConfigDraft
} from './model'
import type { LabelTranslator, MenuConfigValidationIssue } from './model'

/** 默认新增分组名（i18n key：对话框文案与草稿默认值同源） */
const DEFAULT_NEW_GROUP_NAME_KEY = 'dialogRenderer.menuBarConfig.newGroupDefaultName'

/** 分组重命名表单状态（mode=default 表示只读展示默认多语言名称） */
export interface MenuGroupNameForm {
    groupIndex: number
    /** default：显示默认 labelKey 文本（只读）；custom：编辑 label 原文 */
    mode: 'default' | 'custom'
    /** 输入框草稿（mode=default 时为当前展示文本，仅用于切到自定义时预填） */
    text: string
    /** 校验错误文案（空 = 无错误） */
    error?: string
}

/** 条目编辑表单状态（名称 + URL；名称同样支持默认/自定义两种模式） */
export interface MenuItemEditForm {
    groupIndex: number
    itemIndex: number
    mode: 'default' | 'custom'
    name: string
    url: string
    nameError?: string
    urlError?: string
}

/** 新增条目表单的校验错误（表单字段值本身由组件持有） */
export interface MenuAddItemErrors {
    name?: string
    url?: string
}

/** 二次确认动作（重置 / 删除含条目的分组） */
export type MenuBarConfigConfirmAction = 'reset' | 'delete-group'

/** 对话框内二次确认状态 */
export interface MenuBarConfigConfirmState {
    action: MenuBarConfigConfirmAction
    /** 删除分组时的目标下标 */
    groupIndex?: number
}

/** i18n 参数里的数字统一为 number（translate 支持 string | number） */
function issueParams(issue: MenuConfigValidationIssue): Record<string, string | number> {
    return { ...(issue.params ?? {}) }
}

/**
 * 把校验问题编码映射为当前语言文案（对话框顶部汇总与表单内联提示共用）。
 *
 * @param issue `./model` 的校验问题
 */
export function describeMenuConfigIssue(issue: MenuConfigValidationIssue): string {
    switch (issue.code) {
        case 'groupsExceeded':
            return t('dialogRenderer.menuBarConfig.groupsExceeded', issueParams(issue))
        case 'groupNameRequired':
            return t('dialogRenderer.menuBarConfig.groupNameRequired')
        case 'groupNameTooLong':
            return t('dialogRenderer.menuBarConfig.nameTooLong', issueParams(issue))
        case 'groupNameDuplicate':
            return t('dialogRenderer.menuBarConfig.groupNameDuplicate', issueParams(issue))
        case 'groupItemsExceeded':
            return t('dialogRenderer.menuBarConfig.groupItemsExceeded', issueParams(issue))
        case 'totalItemsExceeded':
            return t('dialogRenderer.menuBarConfig.totalItemsExceeded', issueParams(issue))
        case 'itemNameRequired':
            return t('dialogRenderer.menuBarConfig.nameRequired')
        case 'itemNameTooLong':
            return t('dialogRenderer.menuBarConfig.nameTooLong', issueParams(issue))
        case 'itemUrlRequired':
            return t('dialogRenderer.menuBarConfig.urlRequired')
        case 'itemUrlInvalid':
            return t('dialogRenderer.menuBarConfig.urlInvalid')
        case 'itemUrlTooLong':
            return t('dialogRenderer.menuBarConfig.urlTooLong', issueParams(issue))
        case 'itemUrlDuplicate':
            return t('dialogRenderer.menuBarConfig.itemUrlDuplicate', issueParams(issue))
        default:
            return t('dialogRenderer.menuBarConfig.validationTitle')
    }
}

/** 菜单栏配置对话框控制器（组件模板绑定与单测共用的唯一契约） */
export interface MenuBarConfigDialogController {
    // ============ tab / 配置草稿 ============
    activeTab: Ref<MenuBarConfigKey>
    configs: Record<MenuBarConfigKey, MenuBarConfig>
    activeConfig: ComputedRef<MenuBarConfig>
    selectedGroupIndex: ComputedRef<number>
    selectedGroup: ComputedRef<MenuGroupConfig | undefined>
    activeItems: ComputedRef<MenuItemConfig[]>
    // ============ 加载 / 异步 / 提示 ============
    loading: Ref<boolean>
    busy: ComputedRef<boolean>
    statusMessage: Ref<string | undefined>
    errorMessage: Ref<string | undefined>
    storeError: ComputedRef<string | undefined>
    // ============ 校验与上限 ============
    validationIssues: ComputedRef<MenuConfigValidationIssue[]>
    validationSummary: ComputedRef<string | undefined>
    validationWarnings: ComputedRef<MenuConfigValidationIssue[]>
    validationWarningSummary: ComputedRef<string | undefined>
    canSave: ComputedRef<boolean>
    canAddGroup: ComputedRef<boolean>
    canAddItem: ComputedRef<boolean>
    // ============ 表单 / 确认状态 ============
    groupForm: Ref<MenuGroupNameForm | null>
    itemForm: Ref<MenuItemEditForm | null>
    addItemOpen: Ref<boolean>
    addItemErrors: Ref<MenuAddItemErrors>
    confirmState: Ref<MenuBarConfigConfirmState | null>
    confirmTitle: ComputedRef<string>
    confirmMessage: ComputedRef<string>
    // ============ 生命周期与 tab ============
    initialize: () => Promise<void>
    setActiveTab: (key: MenuBarConfigKey) => void
    selectTabByOffset: (offset: -1 | 1) => void
    selectGroup: (index: number) => void
    displayGroupName: (group: MenuGroupConfig) => string
    displayItemName: (item: MenuItemConfig) => string
    isBuiltinGroup: (group: MenuGroupConfig) => boolean
    isBuiltinItem: (item: MenuItemConfig) => boolean
    /** 该分组在默认配置中存在同名默认项（可「恢复默认名称」，即使当前已被自定义） */
    hasDefaultGroupName: (group: MenuGroupConfig) => boolean
    /** 该条目在默认配置中存在同名默认项（可「恢复默认名称」） */
    hasDefaultItemName: (item: MenuItemConfig) => boolean
    // ============ 分组操作 ============
    requestAddGroup: () => boolean
    startGroupRename: (index: number) => void
    groupFormSwitchToCustom: () => void
    groupFormRestoreDefault: () => void
    submitGroupRename: () => boolean
    cancelGroupForm: () => void
    requestDeleteGroup: (index: number) => void
    moveGroupBy: (index: number, delta: -1 | 1) => void
    // ============ 条目操作 ============
    startItemEdit: (itemIndex: number) => void
    itemFormSwitchToCustom: () => void
    itemFormRestoreDefault: () => void
    submitItemEdit: () => boolean
    cancelItemForm: () => void
    openAddItem: () => boolean
    cancelAddItem: () => void
    submitAddItem: (name: string, url: string) => boolean
    moveItemBy: (itemIndex: number, delta: -1 | 1) => void
    deleteItemAt: (itemIndex: number) => void
    toggleItemEnabled: (itemIndex: number) => void
    // ============ 底部操作 ============
    save: () => Promise<boolean>
    requestReset: () => void
    confirmAction: () => Promise<void>
    cancelConfirm: () => void
    reload: () => Promise<void>
    importFromFile: () => Promise<void>
    exportToFile: () => Promise<void>
    openConfigDir: () => Promise<void>
}

/** 取当前语言文案翻译器（模型层校验重名/展示名时使用） */
const translate: LabelTranslator = (labelKey) => t(labelKey)

/**
 * 创建菜单栏配置对话框控制器（每个对话框实例一份；组件 `setup` 内调用）。
 */
export function useMenuBarConfigDialog(): MenuBarConfigDialogController {
    /** 三个 tab 的草稿（初始用默认配置占位，`initialize()` 时替换为 store 深拷贝） */
    const configs = reactive<Record<MenuBarConfigKey, MenuBarConfig>>({
        online: cloneMenuBarConfig(DEFAULT_MENU_CONFIGS.online),
        'ai-nav': cloneMenuBarConfig(DEFAULT_MENU_CONFIGS['ai-nav']),
        github: cloneMenuBarConfig(DEFAULT_MENU_CONFIGS.github)
    })
    /** 每个 tab 当前选中的分组下标（切换 tab 保留各自选择） */
    const selectedIndexByTab = reactive<Record<MenuBarConfigKey, number>>({
        online: 0,
        'ai-nav': 0,
        github: 0
    })
    const activeTab = ref<MenuBarConfigKey>('online')
    const loading = ref(false)
    const operating = ref(false)
    const statusMessage = ref<string>()
    const errorMessage = ref<string>()

    const groupForm = ref<MenuGroupNameForm | null>(null)
    const itemForm = ref<MenuItemEditForm | null>(null)
    const addItemOpen = ref(false)
    const addItemErrors = ref<MenuAddItemErrors>({})
    const confirmState = ref<MenuBarConfigConfirmState | null>(null)

    const activeConfig = computed<MenuBarConfig>(() => configs[activeTab.value])
    const selectedGroupIndex = computed(() => selectedIndexByTab[activeTab.value])
    const selectedGroup = computed<MenuGroupConfig | undefined>(() => {
        const index = selectedGroupIndex.value
        return index >= 0 ? activeConfig.value.groups[index] : undefined
    })
    const activeItems = computed<MenuItemConfig[]>(() => selectedGroup.value?.items ?? [])
    const busy = computed(() => loading.value || operating.value)
    const storeError = computed(() => menuBarConfigState.error)
    /** 全量校验结果（含 error + warning；保存判断只看 error） */
    const allValidationIssues = computed(() =>
        validateMenuBarConfigDraft(activeConfig.value, translate)
    )
    /** 阻断保存的问题（必填/格式/超长/上限） */
    const validationIssues = computed(() => allValidationIssues.value.filter(isBlockingIssue))
    /** 仅提示的问题（分组重名 / 同组 URL 重复；不阻断保存） */
    const validationWarnings = computed(() =>
        allValidationIssues.value.filter((issue) => !isBlockingIssue(issue))
    )
    const validationSummary = computed(() => {
        const first = validationIssues.value[0]
        return first
            ? t('dialogRenderer.menuBarConfig.validationBlocked', {
                  error: describeMenuConfigIssue(first)
              })
            : undefined
    })
    const validationWarningSummary = computed(() => {
        const first = validationWarnings.value[0]
        return first ? describeMenuConfigIssue(first) : undefined
    })
    const canSave = computed(() => validationIssues.value.length === 0 && !busy.value)
    const canAddGroupValue = computed(() => canAddGroup(activeConfig.value))
    const canAddItemValue = computed(() => canAddItem(activeConfig.value, selectedGroupIndex.value))

    const confirmTitle = computed(() => {
        if (confirmState.value?.action === 'reset') {
            return t('dialogRenderer.menuBarConfig.resetConfirmTitle')
        }
        return t('dialogRenderer.menuBarConfig.deleteGroupConfirmTitle')
    })
    const confirmMessage = computed(() => {
        const state = confirmState.value
        if (!state) {
            return ''
        }
        if (state.action === 'reset') {
            return t('dialogRenderer.menuBarConfig.resetConfirmMessage', {
                menu: t(MENU_BAR_CONFIG_TAB_LABEL_KEYS[activeTab.value])
            })
        }
        const group = activeConfig.value.groups[state.groupIndex ?? -1]
        return t('dialogRenderer.menuBarConfig.deleteGroupConfirmMessage', {
            name: group ? displayGroupName(group) : '',
            count: group?.items.length ?? 0
        })
    })

    /** 清空临时状态（打开时 / 关闭表单时） */
    function resetTransientState(): void {
        groupForm.value = null
        itemForm.value = null
        addItemOpen.value = false
        addItemErrors.value = {}
        confirmState.value = null
        errorMessage.value = undefined
        statusMessage.value = undefined
    }

    /** 按当前草稿校正每个 tab 的选中分组下标（删除分组/重新加载后调用） */
    function normalizeSelections(): void {
        for (const key of MENU_BAR_CONFIG_TABS) {
            const groups = configs[key].groups
            const current = selectedIndexByTab[key]
            if (groups.length === 0) {
                selectedIndexByTab[key] = -1
            } else if (current < 0 || current >= groups.length) {
                selectedIndexByTab[key] = 0
            }
        }
    }

    /** 用 store 最新配置替换某个 tab 的草稿（保存/重置/重读/导入成功后） */
    function applyConfigFromStore(key: MenuBarConfigKey): void {
        configs[key] = cloneMenuBarConfig(getMenuBarConfigOrDefault(key))
        normalizeSelections()
    }

    /** 取分组/条目的展示文本（labelKey → 当前语言；label → 原文） */
    function displayGroupName(group: MenuGroupConfig): string {
        return resolveEntryDisplayName(group, translate)
    }

    function displayItemName(item: MenuItemConfig): string {
        return resolveEntryDisplayName(item, translate)
    }

    /** 是否内置默认名称（带 labelKey；用户点「自定义名称」后为 false） */
    function isBuiltinGroup(group: MenuGroupConfig): boolean {
        return !hasCustomName(group)
    }

    function isBuiltinItem(item: MenuItemConfig): boolean {
        return !hasCustomName(item)
    }

    /** 默认配置中是否存在同 id 分组（决定「恢复默认名称」按钮是否可用） */
    function hasDefaultGroupName(group: MenuGroupConfig): boolean {
        return findDefaultGroup(activeTab.value, group.id) !== undefined
    }

    /** 默认配置中是否存在同 id 条目（决定「恢复默认名称」按钮是否可用） */
    function hasDefaultItemName(item: MenuItemConfig): boolean {
        return findDefaultItem(activeTab.value, item.id) !== undefined
    }

    /** 打开对话框：读取三份配置 → 三份深拷贝 → 复位选中/表单/提示 */
    async function initialize(): Promise<void> {
        loading.value = true
        resetTransientState()
        activeTab.value = 'online'
        try {
            await loadMenuBarConfigs()
            for (const key of MENU_BAR_CONFIG_TABS) {
                configs[key] = cloneMenuBarConfig(getMenuBarConfigOrDefault(key))
            }
            for (const key of MENU_BAR_CONFIG_TABS) {
                selectedIndexByTab[key] = configs[key].groups.length > 0 ? 0 : -1
            }
        } finally {
            loading.value = false
        }
    }

    // ============ tab ============
    function setActiveTab(key: MenuBarConfigKey): void {
        activeTab.value = key
        // 切 tab 时收起当前表单/确认（避免状态跨 tab 串扰），但保留草稿与选中项
        groupForm.value = null
        itemForm.value = null
        addItemOpen.value = false
        addItemErrors.value = {}
        confirmState.value = null
        errorMessage.value = undefined
        statusMessage.value = undefined
    }

    /** 键盘左右方向键切换 tab（ARIA tabs 键盘交互） */
    function selectTabByOffset(offset: -1 | 1): void {
        const current = MENU_BAR_CONFIG_TABS.indexOf(activeTab.value)
        const total = MENU_BAR_CONFIG_TABS.length
        const next = (current + offset + total) % total
        setActiveTab(MENU_BAR_CONFIG_TABS[next])
    }

    function selectGroup(index: number): void {
        if (index >= 0 && index < activeConfig.value.groups.length) {
            selectedIndexByTab[activeTab.value] = index
            groupForm.value = null
            itemForm.value = null
            addItemOpen.value = false
            addItemErrors.value = {}
        }
    }

    // ============ 分组操作 ============
    function requestAddGroup(): boolean {
        if (!canAddGroupValue.value) {
            errorMessage.value = t('dialogRenderer.menuBarConfig.groupsExceeded', {
                max: MENU_BAR_CONFIG_LIMITS.maxGroups
            })
            return false
        }
        const result = addGroup(activeTab.value, activeConfig.value, t(DEFAULT_NEW_GROUP_NAME_KEY))
        if (!result.added) {
            return false
        }
        configs[activeTab.value] = result.config
        selectedIndexByTab[activeTab.value] = result.groupIndex
        groupForm.value = null
        itemForm.value = null
        addItemOpen.value = false
        errorMessage.value = undefined
        statusMessage.value = undefined
        return true
    }

    function startGroupRename(index: number): void {
        const group = activeConfig.value.groups[index]
        if (!group) {
            return
        }
        groupForm.value = {
            groupIndex: index,
            mode: hasCustomName(group) ? 'custom' : 'default',
            text: displayGroupName(group)
        }
    }

    /** 分组重命名表单：从默认多语言名称切到自定义原文 */
    function groupFormSwitchToCustom(): void {
        if (!groupForm.value) {
            return
        }
        groupForm.value = {
            ...groupForm.value,
            mode: 'custom',
            text: displayGroupName(activeConfig.value.groups[groupForm.value.groupIndex]),
            error: undefined
        }
    }

    /** 分组重命名表单：恢复默认多语言名称（内置分组；新增分组无默认值，保持自定义） */
    function groupFormRestoreDefault(): void {
        if (!groupForm.value) {
            return
        }
        const group = activeConfig.value.groups[groupForm.value.groupIndex]
        if (!group || !findDefaultGroup(activeTab.value, group.id)) {
            return
        }
        groupForm.value = {
            groupIndex: groupForm.value.groupIndex,
            mode: 'default',
            text: displayGroupName(group)
        }
    }

    /** 提交分组重命名：默认模式=恢复默认名称；自定义模式=校验后写入 label */
    function submitGroupRename(): boolean {
        const form = groupForm.value
        if (!form) {
            return false
        }
        const candidate = activeConfig.value
        const name = form.text.trim()
        if (form.mode === 'default') {
            configs[activeTab.value] = restoreGroupDefaultName(
                activeTab.value,
                candidate,
                form.groupIndex
            )
            groupForm.value = null
            return true
        }
        if (name === '') {
            groupForm.value = {
                ...form,
                error: t('dialogRenderer.menuBarConfig.groupNameRequired')
            }
            return false
        }
        if (name.length > MENU_BAR_CONFIG_LIMITS.maxNameLength) {
            groupForm.value = {
                ...form,
                error: t('dialogRenderer.menuBarConfig.nameTooLong', {
                    max: MENU_BAR_CONFIG_LIMITS.maxNameLength
                })
            }
            return false
        }
        const candidateConfig = setGroupCustomName(candidate, form.groupIndex, name)
        const issue = validateGroupName(candidateConfig, form.groupIndex, translate)
        if (issue) {
            groupForm.value = { ...form, error: describeMenuConfigIssue(issue) }
            return false
        }
        configs[activeTab.value] = candidateConfig
        groupForm.value = null
        return true
    }

    function cancelGroupForm(): void {
        groupForm.value = null
    }

    /** 删除分组：含条目时二次确认，空分组直接删除 */
    function requestDeleteGroup(index: number): void {
        const group = activeConfig.value.groups[index]
        if (!group) {
            return
        }
        if (group.items.length > 0) {
            confirmState.value = { action: 'delete-group', groupIndex: index }
            return
        }
        applyDeleteGroup(index)
    }

    /** 执行删除分组（确认后或空分组直接删除） */
    function applyDeleteGroup(index: number): void {
        configs[activeTab.value] = deleteGroup(activeConfig.value, index)
        normalizeSelections()
        groupForm.value = null
        itemForm.value = null
        confirmState.value = null
    }

    function moveGroupBy(index: number, delta: -1 | 1): void {
        configs[activeTab.value] = moveGroup(activeConfig.value, index, delta)
        selectedIndexByTab[activeTab.value] = index + delta
    }

    // ============ 条目操作 ============
    function startItemEdit(itemIndex: number): void {
        const groupIndex = selectedGroupIndex.value
        const item = activeConfig.value.groups[groupIndex]?.items[itemIndex]
        if (!item) {
            return
        }
        itemForm.value = {
            groupIndex,
            itemIndex,
            mode: hasCustomName(item) ? 'custom' : 'default',
            name: displayItemName(item),
            url: item.url
        }
    }

    function itemFormSwitchToCustom(): void {
        const form = itemForm.value
        if (!form) {
            return
        }
        const item = activeConfig.value.groups[form.groupIndex]?.items[form.itemIndex]
        if (!item) {
            return
        }
        itemForm.value = {
            ...form,
            mode: 'custom',
            name: displayItemName(item),
            nameError: undefined
        }
    }

    function itemFormRestoreDefault(): void {
        const form = itemForm.value
        if (!form) {
            return
        }
        const item = activeConfig.value.groups[form.groupIndex]?.items[form.itemIndex]
        if (!item || !findDefaultItem(activeTab.value, item.id)) {
            return
        }
        itemForm.value = {
            ...form,
            mode: 'default',
            name: displayItemName(item),
            nameError: undefined
        }
    }

    /**
     * 提交条目编辑：名称（自定义模式校验必填/长度）+ URL（必填/http(s)/长度/同组重复）。
     *
     * @returns 是否通过校验并写入草稿
     */
    function submitItemEdit(): boolean {
        const form = itemForm.value
        if (!form) {
            return false
        }
        let candidate = activeConfig.value
        if (form.mode === 'custom') {
            const name = form.name.trim()
            if (name === '') {
                itemForm.value = {
                    ...form,
                    nameError: t('dialogRenderer.menuBarConfig.nameRequired')
                }
                return false
            }
            if (name.length > MENU_BAR_CONFIG_LIMITS.maxNameLength) {
                itemForm.value = {
                    ...form,
                    nameError: t('dialogRenderer.menuBarConfig.nameTooLong', {
                        max: MENU_BAR_CONFIG_LIMITS.maxNameLength
                    })
                }
                return false
            }
            candidate = setItemCustomName(candidate, form.groupIndex, form.itemIndex, name)
        } else {
            // 默认名称模式：内置项从「自定义名称」恢复为默认 labelKey（按 id 回查默认配置，
            // 新增项无默认值时 restore 为无操作，名称保持自定义原文）
            candidate = restoreItemDefaultName(
                activeTab.value,
                candidate,
                form.groupIndex,
                form.itemIndex
            )
        }
        candidate = setItemUrl(candidate, form.groupIndex, form.itemIndex, form.url)
        const urlIssue = validateItemUrl(candidate, form.groupIndex, form.itemIndex)
        if (urlIssue) {
            itemForm.value = {
                ...form,
                nameError: undefined,
                urlError: describeMenuConfigIssue(urlIssue)
            }
            return false
        }
        configs[activeTab.value] = candidate
        itemForm.value = null
        return true
    }

    function cancelItemForm(): void {
        itemForm.value = null
    }

    /**
     * 新增条目不可用时的原因提示：区分「当前分组满 100 条」与「总条目达 500 上限」，
     * 避免在总数受限时误报组内上限（与对话框模板的 `addItemLimitHint` 同一口径）。
     */
    function describeAddItemLimit(): string {
        const groupItemCount = selectedGroup.value?.items.length ?? 0
        if (groupItemCount >= MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup) {
            return t('dialogRenderer.menuBarConfig.itemsLimit', {
                max: MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup
            })
        }
        return t('dialogRenderer.menuBarConfig.totalItemsExceeded', {
            max: MENU_BAR_CONFIG_LIMITS.maxTotalItems
        })
    }

    /** 打开新增条目表单（达到组内/总数上限时禁用并提示） */
    function openAddItem(): boolean {
        if (!canAddItemValue.value) {
            errorMessage.value = describeAddItemLimit()
            return false
        }
        addItemOpen.value = true
        addItemErrors.value = {}
        errorMessage.value = undefined
        statusMessage.value = undefined
        return true
    }

    function cancelAddItem(): void {
        addItemOpen.value = false
        addItemErrors.value = {}
    }

    /**
     * 提交新增条目：名称必填 ≤80；URL 必填 / http(s) / ≤2048 / 同组内不重复。
     * 校验通过后追加到当前选中分组末尾并选中新分组内该条目。
     */
    function submitAddItem(name: string, url: string): boolean {
        const groupIndex = selectedGroupIndex.value
        if (groupIndex < 0) {
            return false
        }
        const errors: MenuAddItemErrors = {}
        const trimmedName = name.trim()
        const trimmedUrl = url.trim()
        if (trimmedName === '') {
            errors.name = t('dialogRenderer.menuBarConfig.nameRequired')
        } else if (trimmedName.length > MENU_BAR_CONFIG_LIMITS.maxNameLength) {
            errors.name = t('dialogRenderer.menuBarConfig.nameTooLong', {
                max: MENU_BAR_CONFIG_LIMITS.maxNameLength
            })
        }
        if (trimmedUrl === '') {
            errors.url = t('dialogRenderer.menuBarConfig.urlRequired')
        } else if (trimmedUrl.length > MENU_BAR_CONFIG_LIMITS.maxUrlLength) {
            errors.url = t('dialogRenderer.menuBarConfig.urlTooLong', {
                max: MENU_BAR_CONFIG_LIMITS.maxUrlLength
            })
        } else if (!canAddItemValue.value) {
            errors.url = describeAddItemLimit()
        }
        if (Object.keys(errors).length > 0) {
            addItemErrors.value = errors
            return false
        }
        const result = addItem(activeTab.value, activeConfig.value, groupIndex, {
            name: trimmedName,
            url: trimmedUrl
        })
        if (!result.added) {
            addItemErrors.value = { url: describeAddItemLimit() }
            return false
        }
        const urlIssue = validateItemUrl(result.config, groupIndex, result.itemIndex)
        if (urlIssue) {
            addItemErrors.value = { url: describeMenuConfigIssue(urlIssue) }
            return false
        }
        configs[activeTab.value] = result.config
        addItemOpen.value = false
        addItemErrors.value = {}
        return true
    }

    function moveItemBy(itemIndex: number, delta: -1 | 1): void {
        configs[activeTab.value] = moveItem(
            activeConfig.value,
            selectedGroupIndex.value,
            itemIndex,
            delta
        )
    }

    function deleteItemAt(itemIndex: number): void {
        configs[activeTab.value] = deleteItem(
            activeConfig.value,
            selectedGroupIndex.value,
            itemIndex
        )
        if (itemForm.value?.itemIndex === itemIndex) {
            itemForm.value = null
        }
    }

    function toggleItemEnabled(itemIndex: number): void {
        const item = activeItems.value[itemIndex]
        if (!item) {
            return
        }
        configs[activeTab.value] = setItemEnabled(
            activeConfig.value,
            selectedGroupIndex.value,
            itemIndex,
            item.enabled === false
        )
    }

    // ============ 底部操作 ============
    /** 保存当前 tab（失败展示主进程 error，成功 toast 并保持对话框打开） */
    async function save(): Promise<boolean> {
        if (validationIssues.value.length > 0) {
            errorMessage.value = validationSummary.value
            return false
        }
        operating.value = true
        errorMessage.value = undefined
        statusMessage.value = undefined
        try {
            const result = await saveMenuBarConfig(
                activeTab.value,
                buildMenuBarConfigForSave(activeConfig.value)
            )
            if (!result.ok) {
                errorMessage.value = t('dialogRenderer.menuBarConfig.saveFailed', {
                    error: result.error ?? t('common.unknown')
                })
                return false
            }
            applyConfigFromStore(activeTab.value)
            showToast(t('dialogRenderer.menuBarConfig.saveSuccess'))
            if (result.warnings && result.warnings.length > 0) {
                statusMessage.value = result.warnings.join('；')
            }
            return true
        } finally {
            operating.value = false
        }
    }

    /** 请求重置（二次确认） */
    function requestReset(): void {
        confirmState.value = { action: 'reset' }
    }

    /** 执行当前二次确认动作（重置 / 删除分组） */
    async function confirmAction(): Promise<void> {
        const state = confirmState.value
        if (!state) {
            return
        }
        if (state.action === 'delete-group') {
            applyDeleteGroup(state.groupIndex ?? -1)
            return
        }
        confirmState.value = null
        operating.value = true
        errorMessage.value = undefined
        statusMessage.value = undefined
        try {
            const result = await resetMenuBarConfig(activeTab.value)
            if (!result.ok) {
                errorMessage.value = t('dialogRenderer.menuBarConfig.resetFailed', {
                    error: result.error ?? t('common.unknown')
                })
                return
            }
            applyConfigFromStore(activeTab.value)
            showToast(t('dialogRenderer.menuBarConfig.resetSuccess'))
        } finally {
            operating.value = false
        }
    }

    function cancelConfirm(): void {
        confirmState.value = null
    }

    /** 从磁盘重新加载当前 tab（丢弃未保存草稿） */
    async function reload(): Promise<void> {
        operating.value = true
        errorMessage.value = undefined
        statusMessage.value = undefined
        try {
            const result = await reloadMenuBarConfig(activeTab.value)
            if (!result.ok) {
                errorMessage.value = t('dialogRenderer.menuBarConfig.reloadFailed', {
                    error: result.error ?? t('common.unknown')
                })
                return
            }
            applyConfigFromStore(activeTab.value)
            if (result.error) {
                // source=default 且带 error：用户配置文件损坏已回退默认，保留提示
                statusMessage.value = result.error
            }
            showToast(t('dialogRenderer.menuBarConfig.reloadSuccess'))
        } finally {
            operating.value = false
        }
    }

    /** 导入 JSON 配置（用户取消不提示；成功后刷新当前 tab 草稿） */
    async function importFromFile(): Promise<void> {
        operating.value = true
        errorMessage.value = undefined
        statusMessage.value = undefined
        try {
            const result = await importMenuBarConfig(activeTab.value)
            if (!result.ok) {
                errorMessage.value = t('dialogRenderer.menuBarConfig.importFailed', {
                    error: result.error ?? t('common.unknown')
                })
                return
            }
            if (result.canceled) {
                return
            }
            applyConfigFromStore(activeTab.value)
            showToast(t('dialogRenderer.menuBarConfig.importSuccess'))
            if (result.warnings && result.warnings.length > 0) {
                statusMessage.value = result.warnings.join('；')
            }
        } finally {
            operating.value = false
        }
    }

    /** 导出当前 tab 配置（取消不提示；成功 toast 文件路径） */
    async function exportToFile(): Promise<void> {
        operating.value = true
        errorMessage.value = undefined
        statusMessage.value = undefined
        try {
            const result = await exportMenuBarConfig(activeTab.value)
            if (!result.ok) {
                errorMessage.value = t('dialogRenderer.menuBarConfig.exportFailed', {
                    error: result.error ?? t('common.unknown')
                })
                return
            }
            if (result.canceled) {
                return
            }
            showToast(
                t('dialogRenderer.menuBarConfig.exportSuccess', {
                    path: result.filePath ?? ''
                })
            )
        } finally {
            operating.value = false
        }
    }

    /** 打开配置文件所在目录 */
    async function openConfigDir(): Promise<void> {
        operating.value = true
        errorMessage.value = undefined
        try {
            const result = await openMenuBarConfigDir()
            if (!result.ok) {
                errorMessage.value = t('dialogRenderer.menuBarConfig.openDirFailed', {
                    error: result.error ?? t('common.unknown')
                })
                return
            }
            showToast(t('dialogRenderer.menuBarConfig.openDirSuccess'))
        } finally {
            operating.value = false
        }
    }

    return {
        activeTab,
        configs,
        activeConfig,
        selectedGroupIndex,
        selectedGroup,
        activeItems,
        loading,
        busy,
        statusMessage,
        errorMessage,
        storeError,
        validationIssues,
        validationSummary,
        validationWarnings,
        validationWarningSummary,
        canSave,
        canAddGroup: canAddGroupValue,
        canAddItem: canAddItemValue,
        groupForm,
        itemForm,
        addItemOpen,
        addItemErrors,
        confirmState,
        confirmTitle,
        confirmMessage,
        initialize,
        setActiveTab,
        selectTabByOffset,
        selectGroup,
        displayGroupName,
        displayItemName,
        isBuiltinGroup,
        isBuiltinItem,
        hasDefaultGroupName,
        hasDefaultItemName,
        requestAddGroup,
        startGroupRename,
        groupFormSwitchToCustom,
        groupFormRestoreDefault,
        submitGroupRename,
        cancelGroupForm,
        requestDeleteGroup,
        moveGroupBy,
        startItemEdit,
        itemFormSwitchToCustom,
        itemFormRestoreDefault,
        submitItemEdit,
        cancelItemForm,
        openAddItem,
        cancelAddItem,
        submitAddItem,
        moveItemBy,
        deleteItemAt,
        toggleItemEnabled,
        save,
        requestReset,
        confirmAction,
        cancelConfirm,
        reload,
        importFromFile,
        exportToFile,
        openConfigDir
    }
}

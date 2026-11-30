/**
 * 应用主题明暗分组共享常量（第 2 批契约重构 2.5：主题分类清单唯一真源）。
 *
 * ## 为什么需要本文件
 * 应用主题的明暗/护眼归属此前在渲染层被**三处**各自维护，且已互相矛盾（1.6.1 精简前共 34 套，
 * 精简后 26 套；本文件始终是分组口径唯一真源）：
 * 1. `ThemeSettingDialog.vue` 的浅色/深色/护眼 3 组硬编码清单（主题设置对话框的展示口径）；
 * 2. `BaiZeNotes.vue` 的 `darkThemeTypes`（决定标题栏 logo 用深色版还是浅色版）；
 * 3. `useConfigStore.ts` 的 `isDarkTheme`（按主题 id 是否含 `dark` / `深` 猜明暗）。
 * 三处归属不一致（`baize-text` / `baize-starry` 在 ①② 中相反；`forest` 只在 ① 中为深色），
 * 导致同一主题在不同界面/不同组件里被当成不同明暗类别。
 *
 * ## 真源调查结论（2026-11-19，第 2 批）
 * - 主进程主题定义 `src/main/config/theme-config.ts` 的 `ThemeStyles` **不含** `isDark` /
 *   `type` 等明暗标志字段，`resources/themes/` 下只有 Monaco 主题 JSON（含 base 字段），
 *   没有应用主题的 JSON/CSS 配置——即不存在结构化明暗标志真源；
 * - 因此按任务约定「无真源时以主题设置对话框 UI 分类为准」：本文件的 3 组清单**逐项照抄**
 *   `ThemeSettingDialog.vue` 迁移前的 3 组硬编码清单（浅色 14 / 深色 7 / 护眼 7），
 *   值保持不变，仅把「清单维护的位置」从渲染层组件收敛到 shared 常量。
 *
 * ## 分组声明修正（2026-11-28，1.5.6 方案一批次 A / REQ-02）
 * 上述 2026-11-19 遗留的「声明分组与实测明暗相反」问题已由产品口径确认：**以配色的实测
 * 明暗为准修正声明分组**（不改任何主题颜色，避免改变用户已选择的观感）。修正内容：
 * - `forest`（森林秘境）：实测浅色底（backgroundColor #f5f8f5 / cardBackground #ffffff），
 *   由「深色主题」移入「浅色主题」；
 * - `baize-text`（白泽文字）：实测深色底（#1a1625 / #2d2640，描述自述「深色主题」），
 *   由「浅色主题」移入「深色主题」；
 * - `baize-starry`（白泽星空）：实测深色底（#0d1421 / #1a237e，描述「深蓝星空」），
 *   由「浅色主题」移入「深色主题」；
 * - 修正后三组为 **浅色 13 / 深色 8 / 护眼 7**（合计 28）；明暗判定口径与
 *   `shared/theme-tokens.ts#resolveSemanticThemeGroup` 一致（按卡片面相对亮度 < 0.45 判深色），
 *   `build/checks/check-theme-contrast.js` 已把「声明分组 = 实测明暗」纳入硬门禁防回退。
 *
 * 修正后本文件同时是主题设置对话框分组、标题栏 logo 明暗变体（`isDarkThemeType`）与
 * `useConfigStore.isDarkTheme` 的单一真源。
 *
 * ## 消费方
 * - `ThemeSettingDialog.vue`：按 `THEME_GROUPS` 生成主题设置对话框的 3 个分组；
 * - `BaiZeNotes.vue`：标题栏 logo 明暗切换改用 `isDarkThemeType`；
 * - `useConfigStore.ts`：`isDarkTheme` 计算属性改用 `isDarkThemeType`。
 *
 * 说明：本文件只被渲染层与测试引用（主进程主题实现不依赖分组口径），是纯常量 + 纯函数，
 * 与 shared/constants 其余文件一样零运行时副作用。
 *
 * ## 分组基线更新（2026-11-30，第 32~34 套主题）
 * 新增 night-voyage（夜航蓝，实测深色底）→ 深色组；mist-pine（雾松青）/ terracotta（赤陶）
 * （均实测浅色底）→ 浅色组。三组基线由浅色 15 / 深色 9 / 护眼 7 = 31 更新为
 * 浅色 17 / 深色 10 / 护眼 7 = 34（历史时点，已由下方 1.6.1 精简覆盖）。
 *
 * ## 1.6.1 主题精简（删除/合并 8 套重叠主题，2026-11-30）
 * 产品口径：重叠主题不再隐藏，直接删除并合并式收敛。删除
 * `warm` / `light` / `baize-beast` / `baize-mirror-light` / `baize-mirror-dark` / `icon` /
 * `coral` / `mint` 共 8 套，保留 **26 套 = 浅色 11 / 深色 8 / 护眼 7**：
 * - 浅色 11：baize、lavender、sunset、rose、forest、baize-clear、baize-data-light、
 *   chengzhi、warm-sand、mist-pine、terracotta；
 * - 深色 8：dark、deepdark、ocean、baize-text、baize-starry、baize-data-dark、
 *   chengzhi-dark、night-voyage；
 * - 护眼 7：不变。
 * 旧配置中的已删除主题不做逐项迁移：主进程 `normalizeThemeType` 与渲染层读取主题配置时
 * 统一按「非现存主题 → 默认主题 `baize`」回退（见 main/config/theme-config.ts 与
 * renderer/src/common/useConfigStore.ts）。对比度门禁同步为 26 主题 × 6 组 = 156 项 +
 * 26 项分组一致性；浅色组 11 套卡片面两两唯一、组内 RGB 欧氏距离 ≥ 8（最小 8.60）。
 */
import type { ThemeType } from '../../types/theme'

/** 主题分组标识（与主题设置对话框的 3 个分组一一对应） */
export type ThemeGroupId = 'light' | 'dark' | 'eyecare'

/** 主题分组：labelKey 为分组标题的 i18n key，types 为该组包含的主题标识（有序） */
export interface ThemeGroup {
    /** 分组标识 */
    readonly id: ThemeGroupId
    /** 分组标题 i18n key（dialogRenderer.themeSetting.category*） */
    readonly labelKey: string
    /** 分组主题标识清单（顺序即 UI 展示顺序） */
    readonly types: readonly ThemeType[]
}

/**
 * 浅色系主题（11 项，主题设置对话框「浅色主题」分组；1.6.1 精简后基线）。
 * 2026-11-28 REQ-02：`baize-text` / `baize-starry`（实测深色底）移入深色组，
 * `forest`（实测浅色底）由深色组移入本组。
 * 2026-11-30 第 31 套：`warm-sand`（暖沙纸感，实测浅色底）追加到本组末尾。
 * 2026-11-30 第 32~34 套：`mist-pine`（雾松青）/ `terracotta`（赤陶，均实测浅色底）追加。
 * 2026-11-30（1.6.1 精简）：删除 warm / light / coral / mint / baize-beast /
 * baize-mirror-light 共 6 项，浅色 17 → 11。
 */
export const LIGHT_THEME_TYPES = [
    'baize',
    'lavender',
    'sunset',
    'rose',
    'forest',
    'baize-clear',
    'baize-data-light',
    'chengzhi',
    'warm-sand',
    'mist-pine',
    'terracotta'
] as const satisfies readonly ThemeType[]

/**
 * 深色系主题（8 项，主题设置对话框「深色主题」分组；1.6.1 精简后基线）。
 * 2026-11-28 REQ-02：`forest`（实测浅色底）移出本组；`baize-text` / `baize-starry`
 * （实测深色底，描述也自述深色主题）移入本组。
 * 2026-11-30 第 32~34 套：`night-voyage`（夜航蓝，实测深色底）追加到本组末尾。
 * 2026-11-30（1.6.1 精简）：删除 icon / baize-mirror-dark 共 2 项，深色 10 → 8。
 */
export const DARK_THEME_TYPES = [
    'dark',
    'deepdark',
    'ocean',
    'baize-text',
    'baize-starry',
    'baize-data-dark',
    'chengzhi-dark',
    'night-voyage'
] as const satisfies readonly ThemeType[]

/**
 * 护眼系主题（7 项，主题设置对话框「护眼主题」分组；迁移前基线为
 * ThemeSettingDialog.vue 的 eyecareThemes 清单）。
 */
export const EYECARE_THEME_TYPES = [
    'eyecare-green',
    'eyecare-beige',
    'eyecare-blue',
    'eyecare-pink',
    'eyecare-amber',
    'eyecare-teal',
    'eyecare-lilac'
] as const satisfies readonly ThemeType[]

/**
 * 主题设置对话框的 3 个分组（顺序：浅色 → 深色 → 护眼，与 UI 展示顺序一致）。
 */
export const THEME_GROUPS: readonly ThemeGroup[] = [
    {
        id: 'light',
        labelKey: 'dialogRenderer.themeSetting.categoryLight',
        types: LIGHT_THEME_TYPES
    },
    {
        id: 'dark',
        labelKey: 'dialogRenderer.themeSetting.categoryDark',
        types: DARK_THEME_TYPES
    },
    {
        id: 'eyecare',
        labelKey: 'dialogRenderer.themeSetting.categoryEyecare',
        types: EYECARE_THEME_TYPES
    }
]

/** 全部现存应用主题标识（`THEME_GROUPS` 展平，1.6.1 精简后 26 套） */
export const ALL_THEME_TYPES: readonly ThemeType[] = THEME_GROUPS.flatMap((group) => [
    ...group.types
])

/** 现存主题标识集合（配置读取校验用；模块级常量，避免每次调用重建） */
const KNOWN_THEME_TYPE_SET: ReadonlySet<string> = new Set(ALL_THEME_TYPES)

/**
 * 是否为现存应用主题标识（26 套真源清单）。
 *
 * 用途：渲染层读取主题配置时校验 `currentTheme`——1.6.1 删除 8 套重叠主题后，旧配置中
 * 可能残留已删除主题 id，此处判定为 false 后统一回退默认主题 `baize`（不做逐项映射）。
 */
export function isKnownAppThemeType(value: unknown): value is ThemeType {
    return typeof value === 'string' && KNOWN_THEME_TYPE_SET.has(value)
}

/**
 * 是否为深色系主题（供标题栏 logo 与 `isDarkTheme` 等明暗判断统一使用）。
 *
 * 未知主题值（历史损坏配置 / 非主题 id）一律按非深色处理（返回 false），
 * 与主进程 `normalizeThemeType` 的兜底方向一致：默认主题 `baize` 属浅色。
 */
export function isDarkThemeType(themeType: string): boolean {
    return (DARK_THEME_TYPES as readonly string[]).includes(themeType)
}

/** 是否为护眼系主题（语义令牌分组 / 玻璃材质降级判定使用） */
export function isEyecareThemeType(themeType: string): boolean {
    return (EYECARE_THEME_TYPES as readonly string[]).includes(themeType)
}

/**
 * 高饱和/渐变主题清单（玻璃材质自动降级依据，视觉升级方案 §5.1）。
 *
 * 判定依据（背景或卡片色相饱和度高、且与顶栏渐变同色系）：
 * - `sunset`（日落余晖）：暖橙渐变底，玻璃模糊会把渐变糊成脏黄色；
 * - `rose`（玫瑰花园）：高饱和粉底，半透明叠色后文字对比度下降；
 * - `forest`（森林秘境）：深绿强调色 + 浅绿底，透明叠加后分区线不可辨。
 *
 * 1.6.1 精简后仅保留上述 3 套（原 `coral` / `mint` 已删除，旧配置回退默认主题 baize）。
 * 其余主题（26 套中的中性浅色/深色主题与 7 套护眼主题）不在此列；护眼主题单独按
 * 「降低透明度、提高对比」处理（见 ui-style 常量与视觉升级方案 §5.1 表格）。
 */
export const SATURATED_THEME_TYPES = [
    'sunset',
    'rose',
    'forest'
] as const satisfies readonly ThemeType[]

/** 是否为高饱和/渐变主题（玻璃材质自动降级为纸感材质的判定口径） */
export function isSaturatedThemeType(themeType: string): boolean {
    return (SATURATED_THEME_TYPES as readonly string[]).includes(themeType)
}

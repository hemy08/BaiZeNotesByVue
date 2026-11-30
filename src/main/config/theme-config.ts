/**
 * 主题配置管理模块
 * 用于管理应用的主题设置
 */

import Store from 'electron-store'
import * as path from 'path'
import * as fs from 'fs'
import { createStore } from '../utils/storage/store-factory'
import { getUserDataPath } from '../utils/app/app-paths'
import { logger } from '../utils/logger'
// ARC-13 / 第 2 批契约重构：主题领域类型（ThemeStyles / ThemeType / ThemeConfig /
// MonacoThemeType / ThemeListResult）已收敛到 src/shared/types/theme.ts（唯一真源），
// 此处仅 import type 并 re-export，保持既有 `import type { ThemeType } from '../config'`
// 等引用路径不变。
import type {
    MonacoThemeListItem,
    MonacoThemeType,
    ThemeConfig,
    ThemeListResult,
    ThemeStyles,
    ThemeType
} from '../../shared/types'
// Monaco 主题注册表（内置/磁盘主题元信息的实际实现）；本模块只做委托与共享类型 re-export
import { getAllMonacoThemes as registryGetAllMonacoThemes } from './theme-registry'
import type { MonacoThemeConfig } from './theme-registry'

// ARC-13：re-export 保持既有 `import type { ThemeStyles } from '../config'` 等引用路径不变
export type { MonacoThemeType, ThemeConfig, ThemeStyles, ThemeType }

/**
 * 34 套应用主题配色真源（1.5.6 方案一批次 A：主题可读性治理 / REQ-01、REQ-03）
 *
 * 2026-11-28 对比度修复（依据 out/tmp/fix-dark-theme/theme-consistency-scan.json 实测）：
 * - 14 套浅色主题的「按钮文字（白）/按钮底（原强调色）」对比度仅 2.30~4.23:1，不足 WCAG AA。
 *   按「对比度优先 + 主色尽量保留」策略，把这 14 套的 accentColor 与 buttonBackground 同步压暗
 *   （保持 HSL 色相与饱和度、只降低亮度），白字对比度提升到 ≥4.55:1，色相仍可识别为原主题强调色；
 *   buttonTextColor 保持白色——它同时被 `--button-text-color` 用于 `--ui-danger`（深红）等
 *   固定底色按钮，若改为深色会让危险按钮（浅色组 danger #c62828 + 深字）不可读。
 * - baize-clear 的 accentColor（原亮金 #ffed4e）在浅底上仅 1.17:1；且对话框主按钮以
 *   `--ui-accent`（= accentColor）为底色、`--button-text-color` 为文字色（白），亮金 + 白字
 *   仅 1.20:1。本次把 accentColor 压暗为深金 #827500（强调/底 4.56、白字 4.67），保留「金色
 *   强调」语义；其 buttonBackground 紫色已达标（6.37）故不动。
 * - 其余 14 套主题的 buttonBackground/buttonTextColor 实测已达标，未改动；主题 id/name/
 *   nameKey/descKey 均保持不变（三套主题的分组声明修正见 shared/constants/ui/theme.ts）。
 * - 防回退硬门禁：build/checks/check-theme-contrast.js（30 主题 × 6 组对比度 + 声明分组一致性），
 *   已接入质量基线 --check 与 tests/unit/theme/theme-contrast.test.ts。
 *
 * 2026-11-30 配色批次（浅色卡片可辨识治理）：
 * - 14 套浅色主题的 cardBackground 原值多为近白（#ffffff/#f5f2fa/#fef5f5 等），彼此几乎不可辨，
 *   编辑器跟随应用主题时与页面底也看不出层次。本批次按「同色相、提饱和、降亮度一档」统一改为
 *   高辨识度浅色卡片面（见各主题 cardBackground），hoverBackground 同步加深一档，避免悬停态与
 *   卡片面同色而不可见；页面底色除 coral 外全部保持不变。
 * - coral（珊瑚暖阳）：页面底/卡片面原与 lavender 完全相同（#e8e4f8 / #f5f2fa），改为珊瑚语义的
 *   #fff1ec / #ffd4c4，并同步 hover #ffc2ae、border #f4c9bc。
 * - baize-text（白泽文字）：页面底/卡片面/悬停/边框原与 icon 完全相同，改为更深一档的
 *   #1f1830 / #342b4d / #3e3458 / #4a3f68（其余字段不动），保证深色组 9 张卡片面唯一。
 * - 对比度门禁结果不变：30 主题 × 6 组对比度 + 30 项分组一致性仍全部通过（非阻断观察项数量不增）；
 *   防回退由 tests/unit/theme/theme-config.test.ts 新增的「30 套卡片面唯一 / 浅色组 RGB 距离 /
 *   coral 与 lavender 差异化 / baize-text 与 icon 差异化」断言守护。
 *
 * 2026-11-30 第 31 套主题（warm-sand / 暖沙纸感）：
 * - 取色自 2.0 UI 高保真原型 v2 的浅色令牌（页面底 #F4F1EA、卡片面 #FFFDF8、正文 #211F1B、
 *   次要文字 #5B564C、边框 #E5DFD2、强调 #6D5AE0、悬停 #F0ECE2、顶栏渐变 #6D5AE0→#5B48C9）；
 * - 归入浅色组（LIGHT_THEME_TYPES 末尾）：浅色 14→15、深色 9、护眼 7，合计 31 套；
 * - 对比度门禁同步扩展为 31 主题 × 6 组 = 186 项对比度 + 31 项分组一致性。
 *
 * 2026-11-30 第 32~34 套主题（night-voyage / mist-pine / terracotta）：
 * - night-voyage（夜航蓝，深色）：深蓝与琥珀点缀的夜间主题；页面底 #0B1220、卡片面 #121C2D、
 *   正文 #DCE6F5、次要文字 #92A4BC、强调 #E0A458、悬停 #1A273C，归入深色组（深色 9→10）；
 * - mist-pine（雾松青，浅色）：低饱和灰绿的浅色主题；页面底 #EDF3EE、卡片面 #F7FAF7、
 *   正文 #1E2A24、次要文字 #5B6B60、强调 #3F7D68、悬停 #E2EDE5，归入浅色组（浅色 15→17）；
 * - terracotta（赤陶，浅色）：赤陶暖橙的浅色主题；页面底 #F8EEE8、卡片面 #FFEDE2、
 *   正文 #2E201A、次要文字 #6C5448、强调 #B55432、悬停 #F6D9C9，归入浅色组；
 * - 三套均通过对比度硬门禁 6 项组合（正文/底 13.21~14.87、正文/卡 13.56~14.15、
 *   次要/底 5.02~7.36、次要/卡 5.37~6.72、按钮文字/底 4.83~8.13、强调/底 4.29~8.58）；
 * - 分组基线更新为浅色 17 / 深色 10 / 护眼 7 = 34 套；对比度门禁同步扩展为
 *   34 主题 × 6 组 = 204 项对比度 + 34 项分组一致性；
 * - 浅色组 17 套卡片面两两唯一、组内 RGB 欧氏距离 ≥ 8（当前最小 8.60，warm-sand ↔ mist-pine）。
 */
export const themes: Record<ThemeType, ThemeStyles> = {
    baize: {
        name: '白泽紫韵',
        nameKey: 'themeNames.app.baize.name',
        description: '优雅的紫色渐变主题',
        descKey: 'themeNames.app.baize.description',
        titleBarGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        backgroundColor: '#f5f0ff',
        cardBackground: '#e9dcff',
        textColor: '#2d2d2d',
        secondaryTextColor: '#666666',
        borderColor: '#e0d4f0',
        accentColor: '#764ba2',
        buttonBackground: '#764ba2',
        buttonTextColor: '#ffffff',
        hoverBackground: '#ddc9ff'
    },
    warm: {
        name: '暖白温馨',
        nameKey: 'themeNames.app.warm.name',
        description: '温暖的米白色主题',
        descKey: 'themeNames.app.warm.description',
        titleBarGradient: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)',
        backgroundColor: '#faf8f5',
        cardBackground: '#f7e3c6',
        textColor: '#3d3d3d',
        secondaryTextColor: '#777777',
        borderColor: '#e8e0d8',
        accentColor: '#cd4a28',
        buttonBackground: '#cd4a28',
        buttonTextColor: '#ffffff',
        hoverBackground: '#efd4ad'
    },
    light: {
        name: '清新简约',
        nameKey: 'themeNames.app.light.name',
        description: '简洁明亮的浅色主题',
        descKey: 'themeNames.app.light.description',
        titleBarGradient: 'linear-gradient(135deg, #e3f2fd 0%, #bbdefb 50%, #90caf9 100%)',
        backgroundColor: '#ffffff',
        cardBackground: '#dceafa',
        textColor: '#212121',
        secondaryTextColor: '#757575',
        borderColor: '#e0e0e0',
        accentColor: '#1976d2',
        buttonBackground: '#1976d2',
        buttonTextColor: '#ffffff',
        hoverBackground: '#c8def7'
    },
    lavender: {
        name: '薰衣草梦',
        nameKey: 'themeNames.app.lavender.name',
        description: '浅蓝浅紫渐变护眼主题',
        descKey: 'themeNames.app.lavender.description',
        titleBarGradient: 'linear-gradient(135deg, #b8c5e8 0%, #d4b8e8 100%)',
        backgroundColor: '#e8e4f8',
        cardBackground: '#dfd3fa',
        textColor: '#3a3550',
        secondaryTextColor: '#6a6580',
        borderColor: '#d0c8e8',
        accentColor: '#7869bf',
        buttonBackground: '#7869bf',
        buttonTextColor: '#ffffff',
        hoverBackground: '#d2c3f5'
    },
    coral: {
        name: '珊瑚暖阳',
        nameKey: 'themeNames.app.coral.name',
        description: '温暖的珊瑚色主题',
        descKey: 'themeNames.app.coral.description',
        titleBarGradient: 'linear-gradient(135deg, #ffb8a3 0%, #ff9a8b 100%)',
        // 2026-11-30 配色批次：页面底/卡片面原与 lavender 完全相同（#e8e4f8 / #f5f2fa），
        // 改为珊瑚语义的暖白底 + 珊瑚浅卡片面，并同步边框/hover 保持珊瑚识别度。
        backgroundColor: '#fff1ec',
        cardBackground: '#ffd4c4',
        textColor: '#4a3530',
        secondaryTextColor: '#7a6555',
        borderColor: '#f4c9bc',
        accentColor: '#c55023',
        buttonBackground: '#c55023',
        buttonTextColor: '#ffffff',
        hoverBackground: '#ffc2ae'
    },
    mint: {
        name: '薄荷清风',
        nameKey: 'themeNames.app.mint.name',
        description: '清新的薄荷绿主题',
        descKey: 'themeNames.app.mint.description',
        titleBarGradient: 'linear-gradient(135deg, #a8e6cf 0%, #7fcdbb 100%)',
        backgroundColor: '#f0faf5',
        cardBackground: '#c9f2df',
        textColor: '#2a4a3a',
        secondaryTextColor: '#5a7a6a',
        borderColor: '#c8e8d8',
        accentColor: '#2c8453',
        buttonBackground: '#2c8453',
        buttonTextColor: '#ffffff',
        hoverBackground: '#b5ebd2'
    },
    sunset: {
        name: '日落余晖',
        nameKey: 'themeNames.app.sunset.name',
        description: '温暖的橙红渐变主题',
        descKey: 'themeNames.app.sunset.description',
        titleBarGradient: 'linear-gradient(135deg, #ffd89b 0%, #f9a86b 100%)',
        backgroundColor: '#fff8e8',
        cardBackground: '#ffdfa3',
        textColor: '#4a3a2a',
        secondaryTextColor: '#7a6a5a',
        borderColor: '#f0e0c8',
        accentColor: '#b2601d',
        buttonBackground: '#b2601d',
        buttonTextColor: '#ffffff',
        hoverBackground: '#ffd485'
    },
    rose: {
        name: '玫瑰花园',
        nameKey: 'themeNames.app.rose.name',
        description: '浪漫的玫瑰粉主题',
        descKey: 'themeNames.app.rose.description',
        titleBarGradient: 'linear-gradient(135deg, #f5b7b1 0%, #ec7063 100%)',
        backgroundColor: '#fff0f0',
        cardBackground: '#ffd5e2',
        textColor: '#4a2a2a',
        secondaryTextColor: '#7a5a5a',
        borderColor: '#f8d8d8',
        accentColor: '#c05050',
        buttonBackground: '#c05050',
        buttonTextColor: '#ffffff',
        hoverBackground: '#ffbfd3'
    },
    dark: {
        name: '深邃夜空',
        nameKey: 'themeNames.app.dark.name',
        description: '护眼深色主题',
        descKey: 'themeNames.app.dark.description',
        titleBarGradient: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
        // 2026-11-27 数据修复：历史值误用 rose 主题的浅粉 #fff0f0（与深色卡片 #1a1a2e 明暗相反，
        // 正文 #e0e0e0/页面底仅 1.19:1 不可读）。按「深邃夜空」设计意图改为与卡片同色相（240°）
        // 的更深底色（页面底暗于卡片面，保持悬浮层次；正文 14.6:1、次要文字 5.44:1）。
        backgroundColor: '#0d0d1a',
        cardBackground: '#1a1a2e',
        textColor: '#e0e0e0',
        secondaryTextColor: '#888888',
        borderColor: '#2a2a4a',
        accentColor: '#4fc3f7',
        buttonBackground: '#4fc3f7',
        buttonTextColor: '#1e1e1e',
        hoverBackground: '#252540'
    },
    deepdark: {
        name: '极简深黑',
        nameKey: 'themeNames.app.deepdark.name',
        description: '纯黑背景深色主题',
        descKey: 'themeNames.app.deepdark.description',
        titleBarGradient: 'linear-gradient(135deg, #1f1f1f 0%, #0a0a0a 100%)',
        backgroundColor: '#000000',
        cardBackground: '#121212',
        textColor: '#ffffff',
        secondaryTextColor: '#aaaaaa',
        borderColor: '#333333',
        accentColor: '#bb86fc',
        buttonBackground: '#bb86fc',
        buttonTextColor: '#000000',
        hoverBackground: '#1f1f1f'
    },
    icon: {
        name: '白泽图标',
        nameKey: 'themeNames.app.icon.name',
        description: '与白泽图标一致的紫粉渐变主题',
        descKey: 'themeNames.app.icon.description',
        titleBarGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%)',
        backgroundColor: '#1a1625',
        cardBackground: '#2d2640',
        textColor: '#e8e0f8',
        secondaryTextColor: '#b8b0c8',
        borderColor: '#3d3560',
        accentColor: '#f093fb',
        buttonBackground: '#f093fb',
        buttonTextColor: '#1a1625',
        hoverBackground: '#352d50'
    },
    ocean: {
        name: '深海蔚蓝',
        nameKey: 'themeNames.app.ocean.name',
        description: '深邃的海洋蓝主题',
        descKey: 'themeNames.app.ocean.description',
        titleBarGradient: 'linear-gradient(135deg, #4a90a4 0%, #2a6070 100%)',
        backgroundColor: '#0a1a20',
        cardBackground: '#152530',
        textColor: '#d0e0e8',
        secondaryTextColor: '#809098',
        borderColor: '#2a4050',
        accentColor: '#40a0c0',
        buttonBackground: '#40a0c0',
        buttonTextColor: '#0a1a20',
        hoverBackground: '#203540'
    },
    forest: {
        name: '森林秘境',
        nameKey: 'themeNames.app.forest.name',
        description: '深邃的森林绿主题',
        descKey: 'themeNames.app.forest.description',
        titleBarGradient: 'linear-gradient(135deg, #4a7a50 0%, #2a5030 100%)',
        backgroundColor: '#f5f8f5',
        cardBackground: '#d8ecd8',
        textColor: '#1a1a1a',
        secondaryTextColor: '#4a4a4a',
        borderColor: '#d8e8d8',
        accentColor: '#50a050',
        buttonBackground: '#50a050',
        buttonTextColor: '#0a150a',
        hoverBackground: '#c7e2c8'
    },
    'eyecare-green': {
        name: '护眼绿洲',
        nameKey: 'themeNames.app.eyecare-green.name',
        description: '柔和的绿色护眼主题',
        descKey: 'themeNames.app.eyecare-green.description',
        titleBarGradient: 'linear-gradient(135deg, #a8e6cf 0%, #88d8b0 100%)',
        backgroundColor: '#e8f5e9',
        cardBackground: '#f1f8f2',
        textColor: '#2e4a2f',
        secondaryTextColor: '#5a7a5b',
        borderColor: '#c8e6c9',
        accentColor: '#3a853d',
        buttonBackground: '#3a853d',
        buttonTextColor: '#ffffff',
        hoverBackground: '#d4edda'
    },
    'eyecare-beige': {
        name: '护眼米黄',
        nameKey: 'themeNames.app.eyecare-beige.name',
        description: '温和的米黄色护眼主题',
        descKey: 'themeNames.app.eyecare-beige.description',
        titleBarGradient: 'linear-gradient(135deg, #f5e6d3 0%, #e8d5b7 100%)',
        backgroundColor: '#faf6f0',
        cardBackground: '#fff9f0',
        textColor: '#4a4035',
        secondaryTextColor: '#7a7065',
        borderColor: '#e5ddd0',
        accentColor: '#926f35',
        buttonBackground: '#926f35',
        buttonTextColor: '#ffffff',
        hoverBackground: '#f5efe5'
    },
    'eyecare-blue': {
        name: '护眼淡蓝',
        nameKey: 'themeNames.app.eyecare-blue.name',
        description: '舒适的淡蓝色护眼主题',
        descKey: 'themeNames.app.eyecare-blue.description',
        titleBarGradient: 'linear-gradient(135deg, #b8d4e8 0%, #9fc5d8 100%)',
        backgroundColor: '#f0f7fc',
        cardBackground: '#f5fafd',
        textColor: '#2c4a5e',
        secondaryTextColor: '#5a7a8e',
        borderColor: '#d0e4f0',
        accentColor: '#347bae',
        buttonBackground: '#347bae',
        buttonTextColor: '#ffffff',
        hoverBackground: '#e0eff8'
    },
    'eyecare-pink': {
        name: '护眼樱粉',
        nameKey: 'themeNames.app.eyecare-pink.name',
        description: '柔和的樱花粉护眼主题',
        descKey: 'themeNames.app.eyecare-pink.description',
        titleBarGradient: 'linear-gradient(135deg, #ffd1dc 0%, #ffb6c1 100%)',
        backgroundColor: '#fff5f8',
        cardBackground: '#fffafb',
        textColor: '#4a2a35',
        secondaryTextColor: '#7a5a65',
        borderColor: '#f5d8e0',
        accentColor: '#d04058',
        buttonBackground: '#d04058',
        buttonTextColor: '#ffffff',
        hoverBackground: '#f8e8ec'
    },
    'eyecare-amber': {
        name: '护眼琥珀',
        nameKey: 'themeNames.app.eyecare-amber.name',
        description: '温暖的琥珀色护眼主题',
        descKey: 'themeNames.app.eyecare-amber.description',
        titleBarGradient: 'linear-gradient(135deg, #ffe4b5 0%, #ffd9a0 100%)',
        backgroundColor: '#fffbf0',
        cardBackground: '#fffdf5',
        textColor: '#4a3a20',
        secondaryTextColor: '#7a6a50',
        borderColor: '#f0e5d0',
        accentColor: '#9a6c26',
        buttonBackground: '#9a6c26',
        buttonTextColor: '#ffffff',
        hoverBackground: '#f8f0e0'
    },
    'eyecare-teal': {
        name: '护眼青瓷',
        nameKey: 'themeNames.app.eyecare-teal.name',
        description: '清雅的青瓷色护眼主题',
        descKey: 'themeNames.app.eyecare-teal.description',
        titleBarGradient: 'linear-gradient(135deg, #b2dfdb 0%, #80cbc4 100%)',
        backgroundColor: '#f0faf8',
        cardBackground: '#f5fcfa',
        textColor: '#2a4a45',
        secondaryTextColor: '#5a7a75',
        borderColor: '#c8e8e0',
        accentColor: '#1e8379',
        buttonBackground: '#1e8379',
        buttonTextColor: '#ffffff',
        hoverBackground: '#e0f5f0'
    },
    'eyecare-lilac': {
        name: '护眼丁香',
        nameKey: 'themeNames.app.eyecare-lilac.name',
        description: '淡雅的丁香紫护眼主题',
        descKey: 'themeNames.app.eyecare-lilac.description',
        titleBarGradient: 'linear-gradient(135deg, #d8bfd8 0%, #c8a8c8 100%)',
        backgroundColor: '#faf5fa',
        cardBackground: '#fdf8fd',
        textColor: '#3a2a40',
        secondaryTextColor: '#6a5a70',
        borderColor: '#e8d8e8',
        accentColor: '#936699',
        buttonBackground: '#936699',
        buttonTextColor: '#ffffff',
        hoverBackground: '#f5e8f5'
    },
    'baize-text': {
        name: '白泽文字',
        nameKey: 'themeNames.app.baize-text.name',
        description: '紫粉渐变配金色文字深色主题',
        descKey: 'themeNames.app.baize-text.description',
        titleBarGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%)',
        // 2026-11-30 配色批次：页面底/卡片面/悬停/边框原与 icon 完全相同（#1a1625 / #2d2640 /
        // #352d50 / #3d3560），改为更深一档区分；其余字段（含金色强调）不动。
        backgroundColor: '#1f1830',
        cardBackground: '#342b4d',
        textColor: '#e8e0f8',
        secondaryTextColor: '#b8b0c8',
        borderColor: '#4a3f68',
        accentColor: '#ffd700',
        buttonBackground: '#764ba2',
        buttonTextColor: '#ffffff',
        hoverBackground: '#3e3458'
    },
    'baize-starry': {
        name: '白泽星空',
        nameKey: 'themeNames.app.baize-starry.name',
        description: '深蓝星空配金色主题',
        descKey: 'themeNames.app.baize-starry.description',
        titleBarGradient: 'linear-gradient(135deg, #0a1929 0%, #1a237e 50%, #283593 100%)',
        backgroundColor: '#0d1421',
        cardBackground: '#1a237e',
        textColor: '#e8e8e8',
        secondaryTextColor: '#b8b8b8',
        borderColor: '#2a3a5e',
        accentColor: '#ffd700',
        buttonBackground: '#ffd700',
        buttonTextColor: '#0a1929',
        hoverBackground: '#252e5e'
    },
    'baize-beast': {
        name: '白泽神兽',
        nameKey: 'themeNames.app.baize-beast.name',
        description: '紫粉渐变配白色神兽主题',
        descKey: 'themeNames.app.baize-beast.description',
        titleBarGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%)',
        backgroundColor: '#f5f0fa',
        cardBackground: '#f9dbff',
        textColor: '#3d3d3d',
        secondaryTextColor: '#6d6d6d',
        borderColor: '#e0d8f0',
        accentColor: '#764ba2',
        buttonBackground: '#764ba2',
        buttonTextColor: '#ffffff',
        hoverBackground: '#f3c4ff'
    },
    'baize-clear': {
        name: '白泽清晰',
        nameKey: 'themeNames.app.baize-clear.name',
        description: '紫粉渐变配金色高对比主题',
        descKey: 'themeNames.app.baize-clear.description',
        titleBarGradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%)',
        backgroundColor: '#fffcf5',
        cardBackground: '#ffedc4',
        textColor: '#1a1a1a',
        secondaryTextColor: '#4a4a4a',
        borderColor: '#f0e8d8',
        accentColor: '#827500',
        buttonBackground: '#764ba2',
        buttonTextColor: '#ffffff',
        hoverBackground: '#ffe49f'
    },
    'baize-data-light': {
        name: '白泽数据浅色',
        nameKey: 'themeNames.app.baize-data-light.name',
        description: '清新数据主题，青紫渐变，浅色背景',
        descKey: 'themeNames.app.baize-data-light.description',
        titleBarGradient: 'linear-gradient(135deg, #0EA5E9 0%, #8B5CF6 100%)',
        backgroundColor: '#F8FAFC',
        cardBackground: '#cfe0f4',
        textColor: '#1E293B',
        secondaryTextColor: '#64748B',
        borderColor: '#E2E8F0',
        accentColor: '#0B7CB0',
        buttonBackground: '#0B7CB0',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#bdd4ef'
    },
    'baize-mirror-light': {
        name: '白泽镜像浅色',
        nameKey: 'themeNames.app.baize-mirror-light.name',
        description: '科技镜像主题，透镜设计，纯净白色',
        descKey: 'themeNames.app.baize-mirror-light.description',
        titleBarGradient: 'linear-gradient(135deg, #8B5CF6 0%, #0EA5E9 100%)',
        backgroundColor: '#FFFFFF',
        cardBackground: '#dfe5ed',
        textColor: '#0F172A',
        secondaryTextColor: '#475569',
        borderColor: '#CBD5E1',
        accentColor: '#8553F6',
        buttonBackground: '#8553F6',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#cfd8e5'
    },
    'baize-data-dark': {
        name: '白泽数据深色',
        nameKey: 'themeNames.app.baize-data-dark.name',
        description: '数据科技主题，青紫光晕，深色背景',
        descKey: 'themeNames.app.baize-data-dark.description',
        titleBarGradient: 'linear-gradient(135deg, #00E0FF 0%, #6C5CE7 100%)',
        backgroundColor: '#020617',
        cardBackground: '#0F172A',
        textColor: '#E2E8F0',
        secondaryTextColor: '#94A3B8',
        borderColor: '#1E293B',
        accentColor: '#00E0FF',
        buttonBackground: '#00E0FF',
        buttonTextColor: '#020617',
        hoverBackground: '#1E293B'
    },
    'baize-mirror-dark': {
        name: '白泽镜像深色',
        nameKey: 'themeNames.app.baize-mirror-dark.name',
        description: '科技洞察主题，透镜光效，深邃夜空',
        descKey: 'themeNames.app.baize-mirror-dark.description',
        titleBarGradient: 'linear-gradient(135deg, #6C5CE7 0%, #00E0FF 100%)',
        backgroundColor: '#0B1120',
        cardBackground: '#111B33',
        textColor: '#F8FAFC',
        secondaryTextColor: '#CBD5E1',
        borderColor: '#1E3A5F',
        accentColor: '#6C5CE7',
        buttonBackground: '#6C5CE7',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#1E293B'
    },
    // 2.0「澄纸」新增（UI-04 主题计数 28 → 30；只新增，不改存量 28 套）
    chengzhi: {
        name: '澄纸·浅色',
        nameKey: 'themeNames.app.chengzhi.name',
        description: '低对比、hairline、三层面的澄纸浅色',
        descKey: 'themeNames.app.chengzhi.description',
        titleBarGradient: 'linear-gradient(135deg, #6D5AE0 0%, #8E7BFF 100%)',
        backgroundColor: '#F5F6F8',
        cardBackground: '#e8e5de',
        textColor: '#1E2229',
        secondaryTextColor: '#5C6472',
        borderColor: '#E3E6EC',
        accentColor: '#6D5AE0',
        buttonBackground: '#6D5AE0',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#ddd6c9'
    },
    'chengzhi-dark': {
        name: '澄纸·深色',
        nameKey: 'themeNames.app.chengzhi-dark.name',
        description: '低对比、hairline、三层面的澄纸深色',
        descKey: 'themeNames.app.chengzhi-dark.description',
        titleBarGradient: 'linear-gradient(135deg, #4B3FA0 0%, #6D5AE0 100%)',
        backgroundColor: '#15171C',
        cardBackground: '#1D2027',
        textColor: '#E8EAF0',
        secondaryTextColor: '#A7AFBD',
        borderColor: '#313641',
        accentColor: '#9B8BFF',
        buttonBackground: '#9B8BFF',
        buttonTextColor: '#15171C',
        hoverBackground: '#2A2545'
    },
    // 2026-11-30 第 31 套主题（warm-sand / 暖沙纸感）：暖沙纸感、低对比的浅色主题，
    // 取色自 2.0 UI 高保真原型 v2 的浅色令牌；归入浅色组（浅色 15 / 深色 9 / 护眼 7）。
    'warm-sand': {
        name: '暖沙纸感',
        nameKey: 'themeNames.app.warm-sand.name',
        description: '暖沙纸感、低对比的浅色主题',
        descKey: 'themeNames.app.warm-sand.description',
        titleBarGradient: 'linear-gradient(135deg, #6D5AE0 0%, #5B48C9 100%)',
        backgroundColor: '#F4F1EA',
        cardBackground: '#FFFDF8',
        textColor: '#211F1B',
        secondaryTextColor: '#5B564C',
        borderColor: '#E5DFD2',
        accentColor: '#6D5AE0',
        buttonBackground: '#6D5AE0',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#F0ECE2'
    },
    // 2026-11-30 第 32~34 套主题（只新增，不改存量 31 套）：
    // night-voyage（深色，深色 9→10）、mist-pine / terracotta（浅色，浅色 15→17），
    // 合计 34 套；四步真源（themes + ThemeType + THEME_GROUPS + 双语 themeNames）同步。
    'night-voyage': {
        name: '夜航蓝',
        nameKey: 'themeNames.app.night-voyage.name',
        description: '深蓝与琥珀点缀的夜间主题',
        descKey: 'themeNames.app.night-voyage.description',
        titleBarGradient: 'linear-gradient(135deg, #16243A 0%, #0B1220 100%)',
        backgroundColor: '#0B1220',
        cardBackground: '#121C2D',
        textColor: '#DCE6F5',
        secondaryTextColor: '#92A4BC',
        borderColor: '#27364A',
        accentColor: '#E0A458',
        buttonBackground: '#E0A458',
        buttonTextColor: '#101828',
        hoverBackground: '#1A273C'
    },
    'mist-pine': {
        name: '雾松青',
        nameKey: 'themeNames.app.mist-pine.name',
        description: '低饱和灰绿的浅色主题',
        descKey: 'themeNames.app.mist-pine.description',
        titleBarGradient: 'linear-gradient(135deg, #3F7D68 0%, #2E5C4C 100%)',
        backgroundColor: '#EDF3EE',
        cardBackground: '#F7FAF7',
        textColor: '#1E2A24',
        secondaryTextColor: '#5B6B60',
        borderColor: '#D8E2DA',
        accentColor: '#3F7D68',
        buttonBackground: '#3F7D68',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#E2EDE5'
    },
    terracotta: {
        name: '赤陶',
        nameKey: 'themeNames.app.terracotta.name',
        description: '赤陶暖橙的浅色主题',
        descKey: 'themeNames.app.terracotta.description',
        titleBarGradient: 'linear-gradient(135deg, #B55432 0%, #8A3D24 100%)',
        backgroundColor: '#F8EEE8',
        cardBackground: '#FFEDE2',
        textColor: '#2E201A',
        secondaryTextColor: '#6C5448',
        borderColor: '#E8D3C6',
        accentColor: '#B55432',
        buttonBackground: '#B55432',
        buttonTextColor: '#FFFFFF',
        hoverBackground: '#F6D9C9'
    }
}

/**
 * 安全创建 electron-store 实例（D-6/FUN-11，供 config 目录各配置文件复用）
 * 读取损坏时：把原文件改名备份为 <name>.json.corrupt-<时间戳>，再重建默认值。
 * @param name 存储文件名（不含扩展名）
 * @param defaults 默认值
 * @param filePath 配置文件完整路径（用于损坏备份）
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- electron-store 的 Store<T> 约束为 Record<string, any>，接口类型（无索引签名）仅在 any 约束下满足（TS 对 Record<string, any> 有隐式索引签名特例），属第三方库类型边界
export function createConfigStoreSafely<T extends Record<string, any>>(
    name: string,
    defaults: T,
    filePath: string
): Store<T> {
    try {
        return createStore(name, defaults)
    } catch (err) {
        logger.error(`配置文件 ${name} 损坏，尝试备份并重建:`, err)
        try {
            if (fs.existsSync(filePath)) {
                const backupPath = `${filePath}.corrupt-${Date.now()}`
                fs.renameSync(filePath, backupPath)
                logger.warn(`损坏的配置文件已备份为: ${backupPath}`)
            }
        } catch (backupErr) {
            logger.error('备份损坏的配置文件失败:', backupErr)
        }
        return createStore(name, defaults)
    }
}

/**
 * ARC-12：共享配置模块工厂——把四个 config 模块（system-setting / theme-config /
 * editor-setting / quick-link-config）的初始化与更新策略收敛为同一实现：
 * - 创建：统一走 createConfigStoreSafely（损坏时备份重建，D-6/FUN-11）；
 * - 初始化：统一延迟初始化（需要立即建 store 的模块可自行调用 getStore()）；
 * - 更新：统一"浅合并"策略——只覆盖传入字段，绝不整体覆盖丢字段
 *   （修复 setTheme 历史缺陷：整体覆盖 themeConfig 会丢弃 separateEditorTheme/editorTheme）；
 * - 默认值：由 electron-store 的 defaults 注入 + 读取时兜底合并。
 *
 * @param options.name 存储文件名（不含扩展名）
 * @param options.filePath 配置文件完整路径（用于损坏备份）
 * @param options.defaults 默认值（整体形状）
 * @param options.storageKey 配置在 store 中的承载键；省略表示配置平铺在 store 根部
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 与 createConfigStoreSafely 相同的 electron-store 泛型约束边界
export function createSafeConfigModule<T extends Record<string, any>>(options: {
    name: string
    filePath: string
    defaults: T
    storageKey?: keyof T
}) {
    let store: Store<T> | null = null

    function getStore(): Store<T> {
        if (!store) {
            store = createConfigStoreSafely<T>(options.name, options.defaults, options.filePath)
        }
        return store
    }

    /** 读取完整配置（storageKey 模式读键值；平铺模式逐键合并默认值） */
    function getConfig(): T {
        const s = getStore()
        if (options.storageKey) {
            return (s.get(options.storageKey) ?? options.defaults[options.storageKey]) as T
        }
        const result: Record<string, unknown> = { ...options.defaults }
        // 注意：用闭包调用 s.get 保持 this 绑定
        const getField = (key: string): unknown => s.get(key as never)
        for (const key of Object.keys(options.defaults)) {
            const value = getField(key)
            if (value !== undefined) {
                result[key] = value
            }
        }
        return result as T
    }

    /** 合并写入配置：storageKey 模式在键内浅合并；平铺模式逐字段跳过 undefined */
    function updateConfig(partial: Partial<T>): void {
        const s = getStore()
        // 注意：必须用闭包调用 s.set（保持 this 绑定），不能把方法解构成裸函数
        const setField = (key: string, value: unknown): void => {
            s.set(key as never, value as never)
        }
        if (options.storageKey) {
            const key = options.storageKey as string
            const current = (s.get(key) ?? {}) as Record<string, unknown>
            setField(key, { ...current, ...(partial[key] as Record<string, unknown>) })
            return
        }
        for (const key of Object.keys(partial)) {
            const value = (partial as Record<string, unknown>)[key]
            if (value !== undefined) {
                setField(key, value)
            }
        }
    }

    return { getStore, getConfig, updateConfig }
}

// 存储结构：theme-config.json 在 themeConfig 键下承载主题配置
// 第 2 批：本接口原先在文件中重复定义两次（createConfigStoreSafely 前一处零引用副本），
// 已合并为唯一一处，供下方 themeModule 泛型使用。
interface ThemeStoreShape {
    themeConfig: ThemeConfig
}

// ARC-12：主题模块经共享工厂创建（延迟初始化 + 浅合并更新）
const themeModule = createSafeConfigModule<ThemeStoreShape>({
    name: 'theme-config',
    filePath: path.join(getUserDataPath(), 'config', 'theme-config.json'),
    defaults: {
        themeConfig: {
            currentTheme: 'baize',
            separateEditorTheme: false,
            editorTheme: 'vs'
        }
    },
    storageKey: 'themeConfig'
})

function getStore(): Store<ThemeStoreShape> {
    return themeModule.getStore()
}

/**
 * 全部应用主题（34 项，顺序即 `themes` 注册表定义顺序）。
 * 第 2 批：返回类型改用 shared 的 `ThemeListResult`（= ThemeListItem[]），
 * 与 IPC.THEME.GET_ALL_THEMES 的响应契约同一真源。
 */
export function getAllThemes(): ThemeListResult {
    return Object.entries(themes).map(([type, styles]) => ({
        type: type as ThemeType,
        styles
    }))
}

/** 默认回退主题（AS-4：存储中出现非法主题值时的兜底） */
export const DEFAULT_THEME_TYPE: ThemeType = 'baize'

/**
 * AS-4：是否为已知主题类型（currentTheme 枚举校验 + 存储值兜底的单一真源）。
 */
export function isKnownThemeType(value: unknown): value is ThemeType {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(themes, value)
}

/**
 * AS-4：把任意输入收敛为已知主题类型；未知值回退默认主题 'baize'。
 * 用于兜底历史损坏配置（如手工改坏 theme-config.json、旧版本写入非法值），
 * 避免 getCurrentThemeStyles() 返回 undefined 后在 HTML 对话框模板中抛 TypeError。
 */
export function normalizeThemeType(value: unknown): ThemeType {
    return isKnownThemeType(value) ? value : DEFAULT_THEME_TYPE
}

export function getCurrentTheme(): ThemeType {
    const s = getStore()
    const config = s.get('themeConfig')
    return normalizeThemeType(config?.currentTheme)
}

export function getCurrentThemeStyles(): ThemeStyles {
    return themes[getCurrentTheme()]
}

export function getThemeStylesByType(themeType: ThemeType): ThemeStyles {
    return themes[normalizeThemeType(themeType)]
}

/**
 * ARC-04：读取完整主题配置（渲染层 'theme' 配置经 config:read 路由到本函数，
 * 与主进程 store 同源）。
 */
export function getThemeConfig(): ThemeConfig {
    const s = getStore()
    return s.get('themeConfig')
}

/**
 * ARC-04：合并写入主题配置（渲染层 'theme' 配置经 config:write 路由到本函数）。
 * 只覆盖传入字段，保留 separateEditorTheme/editorTheme 等未传字段。
 */
export function setThemeConfig(partial: Partial<ThemeConfig>): void {
    // CQ-15：themeModule.updateConfig 的入参是 ThemeStoreShape 的递归 Partial，而
    // ThemeConfig 是"业务视图类型"（字段更宽/含派生项）；双重断言仅用于跨这两套
    // 类型声明，updateConfig 内部按字段浅合并，不会整体替换 store 结构。
    themeModule.updateConfig({ themeConfig: partial } as unknown as Partial<ThemeStoreShape>)
}

export function setTheme(theme: ThemeType): void {
    setThemeConfig({ currentTheme: theme })
}

export type { MonacoThemeConfig }

/**
 * 全部 Monaco 编辑器主题（内置 3 套 + 磁盘动态主题）。
 * 第 2 批：返回类型改用 shared 的 `MonacoThemeListItem[]`，
 * 与 IPC.THEME.GET_ALL_MONACO_THEMES 的响应契约同一真源；实现委托 theme-registry。
 */
export function getAllMonacoThemes(): MonacoThemeListItem[] {
    return registryGetAllMonacoThemes()
}

export function getSeparateEditorTheme(): boolean {
    const s = getStore()
    const config = s.get('themeConfig')
    return config.separateEditorTheme || false
}

export function setSeparateEditorTheme(separate: boolean): void {
    setThemeConfig({ separateEditorTheme: separate })
}

export function getMonacoTheme(): MonacoThemeType {
    const s = getStore()
    const config = s.get('themeConfig')
    return config.editorTheme || 'vs'
}

export function setMonacoTheme(theme: MonacoThemeType): void {
    setThemeConfig({ editorTheme: theme })
}

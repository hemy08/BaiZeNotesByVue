/**
 * dialogMain 命名空间（中）
 * 主进程 HTML 对话框（src/main/dialogs/**）的标题、按钮、标签、占位符、提示与动态文案。
 * 词典值必须与提取前的中文原文逐字一致（保证中文界面 HTML 输出零变化）。
 */
export default {
    common: {
        alreadyExists: {
            title: '错误！',
            message: '出错啦',
            detail: '已经有一个相同的对话框，请先关闭！！！'
        }
    },
    // 用户反馈 2026-11-27：非模态工具窗右上角新增最小化 / 最大化 / 还原按钮（BaseDialog）
    toolWindow: {
        minimize: '最小化',
        maximize: '最大化',
        restore: '还原'
    },
    // 用户反馈 2026-11-27：插件工具面板顶部工具条标题（PluginTools）
    pluginTools: {
        title: '插件工具'
    },
    confirmDelete: {
        title: '确认',
        message: '确定要删除[{path}]吗？',
        yes: '是',
        no: '否'
    },
    createFileFolder: {
        windowTitle: '新建',
        title: '新建',
        nameLabel: '名称：',
        namePlaceholder: '请输入名称',
        fileSuffixHint: '文件默认后缀 .md',
        // FE-09：空名称校验与创建失败提示
        nameRequired: '名称不能为空',
        createFailed: '创建「{name}」失败：{error}'
    },
    rename: {
        windowTitle: '重命名',
        title: '重命名',
        newNameLabel: '新名称：',
        newNamePlaceholder: '请输入新名称',
        // FE-09：空名称校验与重命名失败提示
        nameRequired: '新名称不能为空',
        renameFailed: '重命名「{path}」失败：{error}'
    },
    // FE-07：帮助 → 快捷键说明（此前 handler 仅 console.warn，菜单点击无任何界面反馈）
    shortcutKeys: {
        windowTitle: '键盘快捷键 - 白泽笔记',
        title: '键盘快捷键',
        intro: '以下为当前版本可用的快捷键；部分快捷键在编辑器聚焦时生效。',
        close: '关闭',
        groups: {
            file: '文件',
            edit: '编辑',
            format: 'Markdown 格式',
            view: '视图'
        },
        items: {
            newFile: '新建文件 / 文件夹',
            openFolder: '打开文件夹',
            save: '保存当前文件',
            reload: '从磁盘重新加载',
            relaunch: '重启应用',
            exit: '退出应用',
            undo: '撤销',
            redo: '重做',
            cut: '剪切',
            copy: '复制',
            paste: '粘贴',
            pasteImage: '粘贴剪贴板中的图片',
            find: '查找',
            replace: '替换',
            goLine: '跳转到行',
            headings: '一级 ~ 六级标题',
            bold: '粗体',
            italic: '斜体',
            underline: '下划线',
            strikethrough: '删除线',
            keyboard: '键盘按键样式',
            link: '插入链接',
            editMode: '纯编辑模式',
            previewMode: '纯预览模式',
            editPreviewMode: '编辑 + 预览模式',
            devTools: '开发者工具'
        }
    },
    helpContactUs: {
        windowTitle: '联系我们',
        title: '联系我们',
        authorDesc: '白泽笔记开发者',
        emailLabel: '邮箱',
        issueLabel: '问题反馈',
        issueAction: '提交 Issue 或建议',
        footer: '感谢您使用白泽笔记'
    },
    updateLog: {
        windowTitle: '更新日志 - 白泽笔记',
        title: '更新日志 - 白泽笔记',
        heading: '更新日志',
        updateDate: '更新日期：2026年11月15日 · 版本 1.3.0',
        updateSummary:
            '本版本完成安全加固、国际化、预览本地渲染与架构收口：127 项检查清单中 105 项完全修复、22 项部分修复，质量门禁全绿',
        highlightsTitle: '1.3.0 重大更新',
        highlights: {
            h1: '安全加固：P0 攻击链闭环（预览 DOMPurify 消毒 + IPC sender/路径校验 + 导航边界 + CSP）',
            h2: '国际化：中英双语全覆盖，系统设置切换即时生效（12 命名空间词典）',
            h3: '预览性能：本地单跳渲染（IPC 4 跳→0）+ 行内代码高亮提速约 124 倍 + KaTeX 缓存',
            h4: '本地图片预览修复：images/ 相对路径图片在预览区正常显示',
            h5: '架构收口：IPC 通道唯一真源（123→86）、注册一次性化、监听台账全纳管、配置单真源',
            h6: '质量门禁：类型检查 0 错误、ESLint 0 错误/0 警告、依赖审计 0 漏洞、2243 用例全通过',
            h7: '包体积：安装包 233MB → 109.8MB（-53%）；死代码清理 10,403 行'
        },
        groups: {
            coreFramework: '核心框架',
            electronEcosystem: 'Electron 生态',
            editorRendering: '编辑器与渲染',
            dataTools: '数据与工具库',
            devTools: '开发工具'
        },
        table: {
            dependency: '依赖',
            oldVersion: '旧版本',
            newVersion: '新版本',
            type: '类型'
        },
        typeLabels: {
            major: '大版本',
            minor: '小版本',
            patch: '补丁',
            keep: '保持',
            added: '新增',
            removed: '移除'
        },
        codeFixesTitle: '代码适配修复',
        codeFixes: {
            materialRender:
                'mkdocs-material：admonition/tabbed set 重构为 markdown-it 原生 block 插件',
            editorOptions:
                'preview-markdown-it.ts：关闭 highlightAuto 全语言探测（auto:false）+ 高亮守卫',
            hemyEditorRender:
                'preview-local-render.ts：本地图片 file:// URL 转换（toFileUrl + encodeURI）',
            tsconfigWeb: 'tsconfig.*：开启 noImplicitAny 并修复 46 处隐式 any 诊断',
            vitest: 'tsconfig.test.json：测试目录纳入类型检查（235 处诊断修复）',
            encryptDecrypt: 'DOMPurify 配置：URI 白名单追加 file: 协议（本地图片 src 不再被剥离）',
            useConfigStore: 'CSP：img-src 增加 file:，放行本地相对路径图片',
            preloadTypes: 'IPC 通道常量：123→86 统一 baize:<domain>:<name> 并清理死通道',
            quickLinkXss: '安全修复：TOC/NaviTab/Mermaid 预览 v-html 移除或消毒（XSS 纵深）',
            cleanup: '死代码清理 10,403 行；主进程产物 -44%；@ts-ignore 清零'
        },
        verifyTitle: '验证结果',
        verify: {
            typescriptNode: 'TypeScript (main+preload): 0 错误',
            typescriptWeb: 'TypeScript (renderer): 0 错误',
            eslint: 'ESLint: 0 错误 / 0 警告',
            unitTests: '单元测试: 133 文件 / 2243 用例全通过',
            audit: '依赖审计: 全量与生产 0 漏洞',
            build: '打包构建: 安装包 109.8MB（-53%）'
        },
        footer: '白泽笔记 v1.3.0 · 基于 Electron 43 + Vue 3.5 + TypeScript 6.0'
    },
    releaseNotes: {
        windowTitle: '版本发布 v{version} - 白泽笔记',
        notFound: '未找到版本 {version} 的发布说明',
        releaseDate: '发布日期：{date}',
        footer: '白泽笔记 v{version} · {date}',
        featuresTitle: '新功能',
        fixesTitle: '问题修复',
        improvementsTitle: '优化改进',
        techStackTitle: '技术栈',
        // REL-16：1.6.1 开发中（最新发布版本为 1.6.0），发布时定稿日期与内容。
        v161: {
            title: '1.6.1 主题可辨识与四套新主题',
            highlights: {
                h1: '浅色主题卡片与编辑器背景可辨识：14 套浅色主题的卡片/悬停底色改为带主题色的浅色面，编辑器跟随应用主题时可感知差异',
                h2: '新增四套应用主题：暖沙纸感（warm-sand）、夜航蓝（night-voyage）、雾松青（mist-pine）、赤陶（terracotta）；浅色 17 / 深色 10 / 护眼 7 = 34',
                h3: '配色去重：修正 coral 与 lavender 完全重复的页面/卡片底色、baize-text 与 icon 重复的深色面；34 套主题卡片面两两唯一，浅色组最小 RGB 距离 8.60',
                h4: '深色主题 Monaco 编辑器基色改为按卡片实际亮度判定；帮助截图 20 张重新采集、HTML / PDF 重建；主题对比度门禁扩展为 34×6=204 项'
            },
            features: {
                f1: '四套新主题：暖沙纸感（#F4F1EA / #FFFDF8 / #6D5AE0）、夜航蓝（#0B1220 / #121C2D / #E0A458）、雾松青（#EDF3EE / #F7FAF7 / #3F7D68）、赤陶（#F8EEE8 / #FFEDE2 / #B55432）；同步 theme-config、ThemeType、浅/深分组、中英 themeNames 四步真源',
                f2: '浅色主题配色调整：baize / warm / light / lavender / coral / mint / sunset / rose / forest / baize-beast / baize-clear / baize-data-light / baize-mirror-light / chengzhi 共 14 套的 cardBackground 与 hoverBackground 改为带主题色的浅色面',
                f3: '主题对比度门禁扩展：34 套主题 × 6 项对比度组合 = 204 项 + 34 项分组一致性校验，新增主题必须通过全部门禁',
                f4: '帮助文档同步：20 张帮助截图重新采集（webp + PDF 用 png），HTML / PDF 由生成脚本重建，截图与当前主题一致'
            },
            improvements: {
                i1: '新增配色可辨识度回归测试：34 套主题卡片面两两唯一、浅色组两两 RGB 欧氏距离 ≥ 8、coral 与 lavender 底色不同、baize-text 与 icon 深色面不同',
                i2: '深色主题 Monaco custom-theme 基色改为按 cardBackground 实际亮度选择 vs/vs-dark，修正白泽图标 / 白泽文字 / 白泽星空等深色表面误用亮色基色的问题',
                i3: '同步 E2E 主题卡片数量（34 套、浅 17 / 深 10 / 护眼 7）与单测 / 契约 / i18n / 视觉计数；质量基线同步测试 492 文件 / 9,252 用例',
                i4: 'README / 设计文档 DESIGN / 开发规范的主题数量口径统一为 34 套（浅色 17），历史报告保留时点数字'
            },
            fixes: {
                x1: '修复浅色主题卡片与页面底色过于接近导致卡片 / 编辑器背景难以辨识的问题（14 套浅色主题）',
                x2: '修复 coral 与 lavender 页面/卡片底色完全重复、baize-text 与 icon 深色面完全重复，以及深色主题误用 vs 亮色基色的问题'
            }
        },
        // REL-16：1.6.0 已发布（2026-11-30），与 CHANGELOG / RELEASE-NOTES / 菜单同序同源。
        v160: {
            title: '1.6.0 工程结构治理与发布文档收尾',
            highlights: {
                h1: '目录结构治理：约 660 个文件按「单目录直接文件数 ≤ 20」重组，同步约 4,000 处引用；纯移动等价性校验通过，行为零变化',
                h2: '目录规模 CI 门禁：新增 check-dir-size.js（npm run dir:check），单目录直接文件数 ≤ 20，当前 179 个目录全部通过并纳入 CI',
                h3: '发布文档链路补齐：应用内「帮助 → 版本发布」新增 1.5.7 / 1.5.8 / 1.6.0 三个版本（版本项 19 → 22），与 CHANGELOG / RELEASE-NOTES / 菜单同源',
                h4: '帮助文档重采集与重建：20 张帮助截图重新采集、HTML/PDF 重新生成；移除旧「提示块（Admonition）」独立插入对话框（Markdown admonition 渲染与 Material 语法对话框保留）'
            },
            features: {
                f1: '目录治理覆盖 tests/unit（273 文件 → 33 个领域目录）、main/utils（42 → 6 + 5 子目录）、main/ipc（32 → 5 + 5）、shared/constants（25 → 4）、build（24 → 7）等；package.json / CI / 构建与测试配置路径同步',
                f2: '目录规模门禁脚本 388 行 + 15 例单测，作为 CI quality-gate 独立 step；扫描 src/、tests/、build/、e2e/，排除 node_modules/out/.git/dist，符号链接不跟随',
                f3: '应用内版本说明与版本子菜单保持同序（最新在前）：1.5.7 / 1.5.8 / 1.6.0 中英词条结构完全对称，菜单动作与主进程 handler 逐项对齐',
                f4: '帮助截图脚本修复失效选择器后重新采集 20 张（webp + PDF 用 png），旧提示块相关配图同步删除；帮助 HTML / PDF 由生成脚本重建'
            },
            improvements: {
                i1: 'UiTable 清理无消费者的 editable prop 与死分支，只读路径提升为主路径；TableEditorDialog 移除多余 editable 属性，新增「始终渲染只读表格」回归用例',
                i2: '全仓 Prettier 存量漂移修复 48 文件；目录拆分后残留的源码 / 测试注释旧路径清理 59 文件 70 处（历史报告按快照保留）',
                i3: '统一 README / 开发规范 / 报告 / 对话框数量基线（报告 md 35 篇 / HTML 36 页）；忽略其他包管理器锁文件（package-lock.json 为唯一锁）',
                i4: '本版本不含 UI 视觉改造：UI 2.0 设计基线（docs/design/ui-2.0/ 设计文档与界面清单）已就绪，视觉改造按后续版本推进'
            },
            fixes: {
                x1: '修复 E2E 陈旧断言误报：应用主题数量 28 → 30、预览一级异步分块形态变化，以及帮助截图脚本失效选择器',
                x2: '修复启动恢复 E2E 顺序性误报：仅过滤已知的 Monaco 内部服务初始化噪声并记录诊断 annotation，其它未捕获异常仍严格失败，不使用重试'
            }
        },
        v158: {
            title: '1.5.8 AI 助手能力进化',
            highlights: {
                h1: 'AI 助手工具调用（Agent）：AI 可读取工作区文件、搜索 wiki、查看当前文档与选区，多步完成任务；对话中显示工具调用轨迹，随时可停止',
                h2: '写操作安全可控：写入 wiki 页面 / 改写选中文本 / 插入生成内容前显示行级差异，确认后才应用（可撤销）；raw/ 原始资料区永不写入',
                h3: '操作历史与撤销 + 连接外部 MCP 工具：所有 AI 写操作可查看并一键撤销（写入前自动快照）；MCP 客户端支持 HTTP / stdio 服务器',
                h4: 'AI 调用内置插件工具（15 项纯计算 + 文件加解密 / 图片 / PDF）与终端联动：命令只在可见终端面板执行（执行前确认 + 风险提示）'
            },
            features: {
                f1: 'Agent 工具集：10 个只读工具 + 4 个写工具 + 1 个执行工具；写操作 diff 审批、命令二次确认，拒绝/取消结果回填模型并继续',
                f2: 'AI 编辑 30 项动作：改写 / 润色 / 纠错 / 缩写 / 扩写 / 语气调整 / 翻译 / 双语对照 / 术语表 / 转表格 / 转流程图 / 摘要等，入口为编辑器右键「AI 编辑」+ 命令面板',
                f3: 'MCP 客户端：设置 → AI 设置 → MCP →「MCP 客户端」可添加 HTTP 或 stdio 服务器（stdio 默认关闭，启用前确认命令）；模型不支持函数调用时自动进入「建议-确认」模式',
                f4: '知识库维护与 PDF：断链自动修复、增量编译（raw 指纹）、孤儿页面清理、raw 受控管理（重命名 / 删除到回收站 / 归档，可回滚）；PDF 摘要（≤8 MB、≤200 页、有文本层）'
            },
            improvements: {
                i1: '工具调用轨迹 / 审批对话框 / 维护对话框统一视觉与交互；命令面板可搜索全部 AI 编辑动作',
                i2: '帮助文档新增 26.10~26.13 四节：AI Agent 工具与审批、AI 编辑 30 项、LLM Wiki 维护、PDF 摘要',
                i3: '所有 AI 写操作可审批、可回滚、可审计：写前快照保留最新 100 个，审计日志只记录元信息（不含正文与密钥）',
                i4: '首次启动自动生成 MCP 客户端配置文件（默认为空，不影响使用）；AI 配置、操作历史与备份目录均兼容升级'
            },
            fixes: {
                x1: '修复 AI 多轮工具调用结果串位：无 id 的工具调用使用稳定占位，迟到事件按请求序号丢弃，旧响应不再覆盖新结果',
                x2: '修复旧版增量编译记录缺少 raw 指纹的兼容问题：旧记录自动归一化并编译一次补齐指纹，避免被误判为未变化'
            }
        },
        v157: {
            title: '1.5.7 LLM Wiki 工作模式与工作台升级',
            highlights: {
                h1: 'LLM Wiki 工作模式：新增「传统工作区 / LLM Wiki」双模式，raw/ 保存原始资料（只读、不被搜索到），wiki/ 存放 AI 编译出的结构化知识；帮助文档第 26 章有完整说明',
                h2: '一键迁移向导：可选择「不迁移 / 复制到 raw / 移动到 raw」，按文件格式勾选迁移范围，并决定是否立即编译（全量 / 指定目录 / 分批）；支持断链预警、回滚与已初始化工作区直接切换',
                h3: 'AI 编译 + diff 审批：raw 资料 → AI 生成 wiki 页面草案 → 逐个/分批查看行级差异 → 确认才写入；支持增量跳过、人工修改保护（不覆盖手改内容）与远程模型隐私提示',
                h4: 'AI 助手配置页全新布局：左侧导航（模型 / MCP / API），本地模型与 API 模型分开添加，API 密钥掩码显示；MCP 只读桥提供 7 个只读工具（仅本机回环 + 令牌鉴权）'
            },
            features: {
                f1: 'LLM Wiki 初始化：一键生成 raw/、wiki/ 与 schema.md（幂等、不覆盖既有 schema.md）；raw/ 只读守卫统一拦截 14 类写盘入口，索引/搜索/反链/图谱显式排除 raw/',
                f2: '迁移向导：扫描与复制/移动、断链扫描、批量编译队列（审批 / 人工修改保护 / 增量 / 隐私提示）、迁移结果页与回滚',
                f3: 'AI 助手配置页：MCP 页可检测本机已安装的 AI CLI 代理（Claude Code / Codex / GitHub Copilot / OpenCode 等）并「复制 MCP 配置」，API 页管理远程模型密钥（掩码显示、清除）',
                f4: 'MCP 只读桥：开启后外部 AI 客户端可只读访问 wiki（search_wiki / read_page / list_pages / read_schema / list_tags / get_backlinks / read_raw 7 个工具），仅本机回环 + 令牌鉴权'
            },
            improvements: {
                i1: '右侧边栏终端：常驻终端按钮一键打开系统命令提示符（运行目录 = 当前打开的文件夹），支持重启/清屏/复制/粘贴，与 AI 面板同布局',
                i2: '菜单栏可配置：设置 → 菜单栏配置，在线 / AI 导航 / GitHub 三个菜单可自行增删分组和条目、启用/排序、导入/导出配置',
                i3: '编辑器/预览/编辑+预览三态与「传统 / LLM Wiki」快速切换按钮移至顶部菜单栏右侧；AI 与终端面板宽度可自由拖动、可收起至右侧边栏',
                i4: '设置菜单重新分类（外观与主题合并、界面定制、AI 设置、新增关于）；在线菜单按用途重组并新增 14 个站点；「查询运行中模型」支持自定义查询命令'
            },
            fixes: {
                x1: '修复本地模型「连接测试」误报成功：服务可达但未安装/未加载模型时会明确失败并提示处理方式',
                x2: '修复 AI 面板宽度拖到一定距离后无法继续拖动的问题'
            }
        },
        v156: {
            title: '1.5.6 工具窗体验',
            highlights: {
                h1: '8 个非模态工具窗标题栏新增 [最小化][最大化][关闭] 三按钮：折叠为标题栏 / 铺满主窗口 / 还原后回到原位置',
                h2: '38 项插件工具面板新增 44px 顶部工具条：最小化折叠、最大化内容铺满、返回编辑器一键回到编辑视图',
                h3: '表格编辑器窗口缩放修复：正文 content-box 溢出把右下角缩放手柄挤出裁剪区，现已可正常拖拽调整大小',
                h4: '使用指导第 9/17 章补充按钮说明并重新生成 HTML/PDF；不新增 IPC 通道与运行时依赖'
            },
            features: {
                f1: '工具窗标题栏按钮统一为 28×28 令牌图标，带 aria-label 与键盘焦点环；最小化后仅保留标题栏（实测 42px）',
                f2: '最大化铺满主窗口可用区（视口−32 / 偏移 16，实测 1248×768@16,16）；再次点击还原并回到最大化前的拖拽位置',
                f3: '插件面板最小化折叠为 44px 工具条、最大化让工具内容铺满工作区宽度（内容预留 100→16px，实测 798→882px）',
                f4: '表格编辑器同样支持标题栏最小化/最大化；右下角缩放手柄可正常拖拽（E2E 实测 1002×509→1164×631）'
            },
            improvements: {
                i1: '非模态工具窗统一「最小化 / 最大化 / 还原」状态与中英文案，兼容既有拖拽、缩放与 Esc 语义',
                i2: '插件面板标题栏与工作区宽度自适应，最大化/还原不改变工具输入输出与既有 IPC 调用链',
                i3: '帮助文档同步：usage-guide 第 9 章（非模态工具窗）与第 17 章（插件工具）补充按钮说明，HTML/PDF 重新生成',
                i4: '回归：新增 tool-window-controls 单测 18 用例 + 2 个真实 Electron E2E；表格编辑器测试 +1 静态契约'
            },
            fixes: {
                f1: '修复表格编辑器无法拖拽调整窗口大小：正文 content-box + padding 溢出 32px，把右下角缩放手柄挤出 overflow:hidden 裁剪区',
                f2: '正文根节点改为 box-sizing: border-box，手柄内缩 2px 并提升 z-index；E2E 实测窗口 1002×509→1164×631'
            }
        },
        v155: {
            title: '1.5.5 界面视觉升级',
            highlights: {
                h1: '4 种界面风格 × 3 档密度：paper 纸感 / glass 轻玻璃 / workbench 高密度 / hybrid 混合，设置 → 外观一键切换',
                h2: '18 组语义颜色令牌 × 28 套主题：全部由主题派生，深色 / 高饱和 / 护眼主题自动降级',
                h3: '6 个核心组件统一升级：菜单栏、非模态工具窗、对话框、命令面板、状态栏 / 空态、表格编辑器',
                h4: '菜单栏键盘可达（方向键 / Enter / Esc）+ 写作模式纸感版式'
            },
            features: {
                f1: '设置 → 外观新增「界面风格」「界面密度」「减少透明效果」三项',
                f2: '菜单栏键盘导航与焦点可视；命令面板、工具窗键盘操作补齐',
                f3: '四风格统一的圆角 / 阴影 / 边框 / 动效规范（DESIGN / MOTION / COMPONENTS 文档）',
                f4: '写作模式纸感版式：行高 1.75、引用条、代码块圆角；Monaco 编辑器主题仍独立'
            },
            improvements: {
                i1: '清理 161 处硬编码颜色（−17.9%），颜色统一走 --ui-* 令牌',
                i2: '真实 Electron 截图 37 张验收（4 风格 × 3 密度），连续两次 0 diff',
                i3: '28 主题 × 4 风格对比度扫描全部通过（正文 ≥4.5:1）',
                i4: '菜单栏高度、宽度阶梯、z-index 收敛统一'
            },
            fixes: {
                x1: '修复工具窗 Esc 语义：焦点在窗内时只关闭最顶层',
                x2: '修复菜单栏与写作模式层级 / 尺寸不一致问题'
            }
        },
        v152: {
            title: '1.5.2 捕获与日常入口',
            highlights: {
                h1: 'E6 今日日记 / 快速收件箱：模板变量、目录约定、独占创建不覆盖',
                h2: 'E1 剪贴板剪藏 + E2 PDF 标注与摘录：来源元数据、文本层标注、摘录插入',
                h3: 'E3 图片 OCR（MVP）：剪贴板截图本地识别、插入/复制，首次按需下载英文语言包',
                h4: '帮助使用指导 HTML/PDF + 第一/第二层能力：打印、自包含 HTML、布局配置、EPUB、幻灯片、文件关联'
            },
            features: {
                f1: '今日日记 / 快速收件箱：工具菜单与命令面板入口，可选能力默认关闭',
                f2: '剪藏到新笔记 / 插入当前笔记；PDF 高亮、标注列表、备注与摘录插入',
                f3: '图片 OCR：识别并插入当前笔记或复制；识别在本地 worker/wasm 完成，不上传图片',
                f4: '文件 → 打印/打印预览；导出为 HTML（自包含）/EPUB/幻灯片；视图 → 布局配置；双击关联文件打开'
            },
            improvements: {
                i1: '帮助文档提供 HTML/PDF 双版本，均带导航，覆盖全部功能、配置矩阵与功能联动',
                i2: '预览区全宽渲染、滚动条按需出现；修复无缩进 === Tab 空面板与右侧导航间距',
                i3: 'IPC 108 通道 / 18 组；preload 白名单 send 74 + receive 28；体积预算全过',
                i4: '工作区布局支持内置写作/研究/项目与自定义 profile 保存/应用/删除'
            },
            fixes: {
                x1: '移除预览右侧固定空白带，以及滚动条与右侧导航之间重复预留的 40px',
                x2: '修复无缩进 === 内容生成空 Tab 面板、列表落到 Tab 外的问题'
            }
        },
        v151: {
            title: '1.5.1 本地知识库基座',
            highlights: {
                h1: 'A5 文档属性 + 主进程工作区索引：标题/标签/Wiki 链接/摘要/附件引用',
                h2: 'B1 双链与反链：Ctrl/Cmd+Click 跳转、歧义选择、缺失页创建',
                h3: 'B4/B5：链接检查与重命名自动更新；附件审计、回收站清理、附件重命名',
                h4: 'E10 Wiki 链接悬浮预览；B2 全文检索继续走 A2 按需搜索'
            },
            features: {
                f1: '文档属性面板：front matter 字段编辑，正文/BOM/CRLF 保真',
                f2: '标签索引、链接检查、反向链接、Wiki 链接点击/创建',
                f3: '附件管理：孤儿审计、批量移入系统回收站、事务式重命名',
                f4: 'Wiki 链接 hover：标题/路径/摘要/反链数量'
            },
            improvements: {
                i1: '工作区索引改为主进程内存缓存，5s TTL + 显式刷新',
                i2: '重命名链接更新按原编码写回并保留 BOM，避免 GBK/UTF-16 损坏',
                i3: 'A2 搜索新增 elapsedMs 指标与慢搜索日志',
                i4: 'IPC 103 通道 / 17 组，白名单 send 69 + receive 28，门禁全覆盖'
            },
            fixes: {
                x1: 'front matter 保存不再破坏正文、BOM 与 CRLF',
                x2: '索引/附件操作增加工作区边界、路径与 symlink 校验'
            }
        },
        v150: {
            title: '1.5.0 滚动同步与安全工程升级',
            highlights: {
                h1: '编辑器→预览滚动同步：输入与滚动时自动定位',
                h2: '全面去原生化：关闭确认、消息确认、提示与按钮统一',
                h3: '首屏与预览按需加载：i18n 拆包、KaTeX/hljs 按需',
                h4: '安全与工程纵深：app:// + Fuses 8 项 + 全量门禁'
            },
            features: {
                f1: '编辑器→预览滚动同步（标题/段落/列表/表格锚点）',
                f2: '未保存关闭确认应用内对话框（保存并关闭/不保存/取消）',
                f3: '应用内消息确认服务，替换 6 处原生确认框',
                f4: 'alert/prompt 应用内化；对话框按钮样式统一'
            },
            improvements: {
                i1: '首屏初始 JS 487.5→321.9 KiB，词典按语言异步加载',
                i2: 'Word 导入导出移入 worker，主线程阻塞大幅降低',
                i3: '大文档分级降级；KaTeX CSS / hljs 按需加载',
                i4: 'asar 裁剪 + 启动期依赖惰性加载'
            },
            fixes: {
                x1: '页面填满回车时光标/新行不再被状态栏遮挡',
                x2: '主题设置首次打开列表为空等首开问题修复'
            }
        },
        v139: {
            title: '1.3.9 结构治理与工程优化',
            highlights: {
                h1: 'Electron locales 55→2，安装包显著瘦身',
                h2: 'E2E 覆盖扩展与启动稳定性改善',
                h3: '中英词条补齐与 BaseDialog 可访问性'
            },
            features: {
                f1: '关闭/退出未保存修改确认框（保存并关闭/不保存/取消）',
                f2: '自动保存默认关闭，旧配置自动迁移',
                f3: 'HTML 查看器导航与路径切换修复'
            },
            improvements: {
                i1: 'Setup 109.98 MiB / portable 99.83 MiB（locales 55→2）',
                i2: '启动性能基线（开发/打包 preview-ready）',
                i3: 'CI 体积预算；E2E 启动恢复/设置持久化/打包启动',
                i4: '中英词条补齐、硬编码文案清理'
            },
            fixes: {
                x1: 'HTML 查看器顶部导航跳转后消失、路径不切换',
                x2: 'E2E preload 偶发未注入定位为 Electron 上游竞态'
            }
        },
        v135: {
            title: '1.3.5 菜鸟常用工具插件集成',
            highlights: {
                h1: '集成菜鸟工具站（jyshare.com）18 个离线常用工具',
                h2: '编解码 / 转换 / 文本 / 格式化 / 常用小工具五大类',
                h3: '全部零第三方依赖，纯前端离线可用'
            },
            features: {
                f1: '编解码：Base64 / URL / HTML 实体 / Unicode / 图片转 Base64',
                f2: '格式转换：颜色 / 单位 / 人民币大写 / 时间戳 / 进制转换',
                f3: '文本工具：繁简互转 / 汉字转拼音 / 字数统计 / 文本比对',
                f4: '格式化与解析：JSON 工具 / XML 格式化 / 正则表达式测试',
                f5: '常用小工具：随机生成器 / 在线计算器'
            },
            improvements: {
                i1: '插件工具总数 19 → 37，全部按需懒加载不占首屏',
                i2: '新增 154 个单元测试用例'
            },
            fixes: {
                x1: '修正菜鸟原站 CMYK 转 RGB 计算缺陷',
                x2: '修正菜鸟原站 JSON 去转义处理缺陷'
            }
        },
        v130: {
            title: '1.3.0 全面治理版',
            highlights: {
                h1: 'P0 安全攻击链闭环：预览消毒 + IPC 校验 + 路径守卫',
                h2: '国际化（i18n）：中英双语全覆盖',
                h3: '预览本地单跳渲染，性能大幅提升',
                h4: '质量门禁全绿：类型检查/ESLint/审计 0 问题'
            },
            features: {
                f1: '新增 IPC 授权与 Path Guard 路径守卫',
                f2: '新增 CSP 与导航边界安全加固',
                f3: '新增国际化词典（12 命名空间双语）'
            },
            improvements: {
                i1: '预览渲染 IPC 4 跳→0，行内代码高亮提速约 124 倍',
                i2: '目录树 fs.watch 增量重扫（单文件变更快 94.8%）',
                i3: '安装包体积 233MB→约 110MB',
                i4: 'IPC 通道 123→86 统一命名，死代码清理 10,403 行'
            },
            fixes: {
                x1: '修复自动保存开关反向、间隔不生效问题',
                x2: '修复文件编码探测缺失导致 GBK 覆盖乱码问题'
            }
        },
        v122: {
            title: 'Electron 43 重大升级',
            highlights: {
                h1: 'Electron 38 → 43，跨 5 个大版本升级',
                h2: '同步升级 40+ 依赖包到最新版本',
                h3: '修复 78 个 TypeScript 类型错误',
                h4: '修复 3 个 XSS 安全风险'
            },
            features: {
                f1: '新增"更新日志"对话框，展示依赖升级详情',
                f2: '关于页面新增 Monaco Editor 和 markdown-it 版本显示',
                f3: '版本发布子菜单，支持查看各版本发布说明'
            },
            improvements: {
                i1: 'markdown-it 14 → 15，适配 highlight 选项 API 变化',
                i2: 'monaco-editor 0.55 → 0.56，适配 hover 类型变化',
                i3: 'vue-tsc 2 → 3，关闭 noUnusedLocals 适配',
                i4: 'vitest 3 → 4，解决 Node.js 24 兼容性',
                i5: 'electron-store 8 → 11，electron-builder 24 → 26'
            },
            fixes: {
                x1: '修复 generate-version-config.js 在 Node.js 环境下 electron/chrome 版本为空的问题',
                x2: '修复 ShowQuickLinkSettingDialog.ts XSS 安全风险',
                x3: '修复 encrypt_decrypt.ts crypto API 类型安全问题',
                x4: '修复 MermaidEditDialog.vue handleClose 生命周期 bug'
            }
        },
        v121: {
            title: '全量扫描与代码优化',
            highlights: {
                h1: '使用 Deepseek 进行全量代码扫描和优化',
                h2: '修复多个 bug 和缺陷',
                h3: '代码质量全面提升'
            },
            improvements: {
                i1: '项目代码全量扫描优化',
                i2: '修复编译和运行时缺陷'
            }
        },
        v120: {
            title: '图标与主题优化',
            highlights: {
                h1: '应用图标全面更新',
                h2: '新增四个主题',
                h3: '主题设置支持选择后立即更新'
            },
            features: {
                f1: '新增四个主题样式',
                f2: '应用图标重新设计'
            },
            improvements: {
                i1: '主题设置选择后立即生效，无需重启',
                i2: '删除不使用的文件，清理项目'
            }
        },
        v115: {
            title: '对话框架构重大更新',
            highlights: {
                h1: '将部分对话框从 JSDOM 转换为 Vue 对话框',
                h2: '项目架构变更',
                h3: 'IPC 通信优化'
            },
            features: {
                f1: '对话框组件从 JSDOM 迁移到 Vue 组件',
                f2: '消息处理逻辑重构'
            },
            improvements: {
                i1: 'IPC 通信机制优化',
                i2: '对话框组件更新',
                i3: '项目架构整体变更'
            }
        },
        v113: {
            title: '进程与文件修复',
            highlights: {
                h1: '修复进程残留问题',
                h2: '修复文件重新打开后未加载最新内容问题',
                h3: '修复从磁盘重新加载后文件内容未更新问题'
            },
            fixes: {
                x1: '修复应用关闭后进程残留问题',
                x2: '修复文件重新打开后未加载最新内容的问题',
                x3: '修复从磁盘重新加载后文件内容未更新的问题'
            }
        },
        v112: {
            title: '项目优化与 UI 样式更新',
            highlights: {
                h1: '优化项目，删除冗余文件和函数',
                h2: '更新主题 UI 样式标准',
                h3: '增加窗口的模态/非模态控制'
            },
            improvements: {
                i1: '删除冗余文件和函数',
                i2: '主题 UI 样式标准化',
                i3: '窗口模态/非模态控制'
            }
        },
        v111: {
            title: '主题配置与文件记忆',
            highlights: {
                h1: '主题配置支持应用主题和编辑器主题分开设置',
                h2: '增加保存文件和目录记忆功能',
                h3: '编辑区适配主题更改'
            },
            features: {
                f1: '应用主题和编辑器主题分开设置',
                f2: '应用再次打开后自动加载上次的文件和目录'
            },
            improvements: {
                i1: '编辑区适配主题更改'
            }
        },
        v110: {
            title: '文件导入导出功能',
            highlights: {
                h1: '增加文件导入导出基本功能框架',
                h2: '修正编译打包错误'
            },
            features: {
                f1: '文件导入导出基本功能框架'
            },
            fixes: {
                x1: '修正编译打包错误'
            }
        },
        v102: {
            title: '图标与文字调整',
            highlights: {
                h1: '修改文字图标大小',
                h2: '界面细节调整'
            },
            improvements: {
                i1: '修改文字图标大小'
            }
        },
        v101: {
            title: '图标设计与快速链接',
            highlights: {
                h1: '增加图标设计',
                h2: '编译输出安装包可指定安装目录',
                h3: '增加支持自定义快速链接'
            },
            features: {
                f1: '应用图标设计',
                f2: '编译输出安装包支持自定义安装目录',
                f3: '自定义快速链接功能'
            }
        },
        v100: {
            title: '初始版本发布',
            highlights: {
                h1: '白泽笔记初始版本',
                h2: '基于 Electron + Vue + TypeScript 的 Markdown 笔记应用'
            },
            features: {
                f1: 'Markdown 编辑与预览',
                f2: '文件管理器',
                f3: '主题系统',
                f4: '插件系统'
            }
        }
    }
}

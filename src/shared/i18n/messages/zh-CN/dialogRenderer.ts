/**
 * dialogRenderer 命名空间（中）
 * 渲染层对话框（src/renderer/src/components/dialogs/**）的用户可见文案。
 *
 * 约定：
 * - 通用按钮复用 common.*（确定/取消/保存/关闭/应用/重置/浏览/删除/添加等）；
 * - 数据常量（下拉选项/主题分组/技术栈描述等）存 labelKey/descKey，渲染处 t() 翻译；
 * - 品牌名（白泽/白泽笔记）与格式名/技术名（Markdown/Mermaid/Electron 等）不翻译。
 */
const dialogRenderer = {
    common: {
        title: '对话框',
        insert: '插入',
        edit: '编辑',
        select: '选择',
        format: '格式化',
        clear: '清空',
        preview: '预览',
        titleLabel: '标题',
        content: '内容',
        name: '名称',
        previewPlaceholder: '预览区域',
        insertChart: '插入图表',
        zoomIn: '放大',
        zoomOut: '缩小',
        downloadImage: '下载图片',
        retry: '重试',
        loading: '加载中...',
        versionLabel: '版本: {version}',
        docs: '文档',
        followUs: '关注我们'
    },
    // P2 功能错误处理修复：编码菜单（以指定编码重新打开 / 转换编码）失败提示。
    // 失败后由消息对话框的「重试」按钮再次执行同一编码操作，不再静默失败。
    encoding: {
        reopenFailedTitle: '按编码重新打开失败',
        reopenFailedMessage: '无法按「{encoding}」编码重新打开当前文件：{error}',
        convertFailedTitle: '编码转换失败',
        convertFailedMessage: '无法把当前文件转换为「{encoding}」编码并保存：{error}'
    },
    rename: {
        currentPath: '当前路径',
        newName: '新名称',
        newNamePlaceholder: '请输入新名称'
    },
    webUrl: {
        defaultTitle: '插入链接',
        linkText: '链接文本',
        linkTextPlaceholder: '请输入链接显示文本',
        linkUrl: '链接地址',
        linkUrlPlaceholder: '请输入URL地址，如：https://example.com'
    },
    createFileFolder: {
        defaultTitle: '新建文件/文件夹',
        dirLabel: '目录',
        nameLabel: '名称',
        namePlaceholder: '请输入名称',
        createFile: '新建文件',
        createFolder: '新建文件夹'
    },
    admonition: {
        title: '插入 Admonition',
        titlePlaceholder: '可选的标题',
        contentPlaceholder: 'Admonition 内容',
        contentFallback: 'Admonition 内容',
        defaultContent: '这里是内容...'
    },
    importOption: {
        title: '导入选项',
        header: '选择导入方式',
        subtitle: '请选择如何处理导入的内容',
        replaceTitle: '替换当前内容',
        replaceDesc: '清空当前编辑区，使用导入的内容替换',
        newFileTitle: '新建文件',
        newFileDesc: '创建新文件并导入内容（需要选择保存位置）',
        insertTitle: '插入到当前位置',
        insertDesc: '在当前光标位置插入导入的内容'
    },
    insertImage: {
        title: '插入图片',
        filePath: '文件路径',
        chooseFile: '选择文件',
        imageUrl: '图片 URL',
        imageUrlPlaceholder: '输入图片 URL',
        altText: 'Alt 文本',
        altPlaceholder: '图片描述',
        titlePlaceholder: '可选的图片标题',
        width: '宽度（px）',
        widthPlaceholder: '留空则使用原始尺寸',
        alignment: '对齐方式',
        alignNone: '默认',
        alignLeft: '左对齐',
        alignCenter: '居中',
        alignRight: '右对齐',
        caption: '图注',
        captionPlaceholder: '可选的图片说明',
        localFile: '本地文件',
        networkImage: '网络图片'
    },
    mathText: {
        title: '数学公式',
        formulaEdit: '公式编辑',
        formulaPlaceholder: '输入 LaTeX 公式...',
        insertInline: '插入行内公式',
        insertBlock: '插入公式块',
        insertMath: '插入Math',
        insertKatex: '插入Katex',
        insertLatex: '插入Latex',
        cancelEdit: '取消编辑',
        syntaxError: '公式语法错误'
    },
    tableEditor: {
        title: '表格编辑器',
        insertTitle: '插入表格',
        editTitle: '编辑表格',
        insertHint: '填写表格内容，应用后插入到当前光标位置。',
        editHint: '修改表头、单元格与列对齐，应用后替换当前表格。',
        header: '表头',
        cell: '单元格',
        column: '列',
        row: '行',
        alignment: '列对齐',
        alignDefault: '默认对齐',
        alignLeft: '左对齐',
        alignCenter: '居中',
        alignRight: '右对齐',
        alignShortDefault: '默认',
        alignShortLeft: '左',
        alignShortCenter: '居中',
        alignShortRight: '右',
        addRow: '添加行',
        addColumn: '添加列',
        deleteRow: '删除行',
        deleteColumn: '删除列',
        applyInsert: '插入表格',
        applyEdit: '应用修改',
        rowsCount: '{count} 行',
        columnsCount: '{count} 列',
        rows: '行数',
        columns: '列数',
        settingsTitle: '表格设置',
        allColumnsAlign: '所有列对齐',
        importFile: '导入 Excel/CSV',
        importing: '正在导入…',
        importEmpty: '文件中没有可导入的表格数据',
        importSuccess: '已导入 {rows} 行数据、{columns} 列',
        sortBy: '按列排序',
        sortAsc: '升序',
        sortDesc: '降序',
        sort: '排序',
        transpose: '行列互换',
        insertRowBelow: '在下方插入行',
        insertColumnRight: '在右侧插入列',
        dragRow: '拖动调整行顺序',
        dragColumn: '拖动调整列顺序',
        resizeColumn: '拖动调整列宽',
        taskToggle: '切换任务完成状态',
        cellRichHint:
            '单元格支持 Markdown：换行、加粗、斜体、行内代码、链接、图片、公式；也可用 - [ ] / - [x] 写任务',
        resizeHint: '拖动调整窗口大小',
        shortcutHint: 'Ctrl + Enter 应用，Esc 取消',
        keyboardHint: '方向键 / Tab 移动单元格，Enter 或 F2 进入编辑，Esc 取消编辑'
    },
    mdSheet: {
        title: '插入表格',
        rows: '行数',
        cols: '列数',
        alignDefault: '默认对齐',
        alignLeft: '左对齐',
        alignCenter: '居中对齐',
        alignRight: '右对齐',
        columnLabel: '列{index}'
    },
    editorSetting: {
        title: '编辑器设置',
        sidebarBasic: '基础设置',
        sidebarAppearance: '外观设置',
        sidebarAdvanced: '高级设置',
        markdown: 'Markdown',
        panelBasicTitle: '基础设置',
        panelBasicDesc: '编辑器的基本配置选项',
        panelAppearanceTitle: '外观设置',
        panelAppearanceDesc: '编辑器的视觉配置',
        // 1.5.7 设置菜单分类重组（方案 B）：编辑器主题（Monaco 配色）入口改为跳转
        // 「外观与主题 → 编辑器主题」页签，避免两处主题入口。
        labelEditorTheme: '编辑器主题',
        hintEditorThemeManaged:
            '编辑器主题（Monaco 配色）在「外观与主题 → 编辑器主题」中统一设置，本页签只保留光标与编辑器字号',
        labelOpenAppearanceTheme: '打开外观与主题',
        panelMarkdownTitle: 'Markdown 设置',
        panelMarkdownDesc: 'Markdown 特定配置',
        panelAdvancedTitle: '高级设置',
        panelAdvancedDesc: '高级编辑器配置',
        groupAutoSave: '自动保存',
        labelEnableAutoSave: '启用自动保存',
        labelAutoSaveInterval: '自动保存间隔（秒）',
        groupEditing: '编辑体验',
        labelEnableFolding: '启用代码折叠',
        labelShowLineNumbers: '显示行号',
        labelEnableAutoComplete: '启用自动补全',
        groupCursor: '光标与选择',
        labelCursorStyle: '光标样式',
        cursorLine: '线条',
        cursorBlock: '方块',
        cursorUnderline: '下划线',
        cursorBlink: '闪烁',
        labelCursorWidth: '光标宽度',
        groupFont: '字体设置',
        labelFontSize: '字体大小',
        labelLineHeight: '行高',
        groupLivePreview: '实时预览',
        labelEnableLivePreview: '启用实时预览',
        labelPreviewDelay: '预览延迟（毫秒）',
        groupSyntaxHighlight: '语法高亮',
        labelEnableCodeHighlight: '启用代码块高亮',
        labelEnableLinkHighlight: '启用链接高亮',
        groupPerformance: '性能',
        labelMaxFileSize: '最大文件大小（MB）',
        labelRenderDelay: '渲染延迟（毫秒）',
        groupExperimental: '实验性功能',
        labelEnableExperimental: '启用实验性功能',
        // P1-FE-05：无 Monaco 对应项的遗留字段统一禁用并标注，避免「假开关」误导
        hintNotImplemented: '该选项暂未接入实际功能，保存后不会产生效果，后续版本支持',
        hintAppliedImmediately: '保存后立即应用到当前编辑器',
        // P2 功能错误处理修复：保存失败时消息对话框提示，且设置对话框保持打开供用户重试
        saveFailedTitle: '编辑器设置保存失败',
        saveFailedMessage: '编辑器设置写入磁盘失败：{error}。修改尚未保存，请重试。'
    },
    fontSelect: {
        title: '特殊文字编辑',
        labelFontFamily: '选择字体：',
        labelFontSize: '字体大小：',
        labelAlign: '对齐方式：',
        alignLeft: '左对齐',
        alignCenter: '居中对齐',
        alignRight: '右对齐',
        alignJustify: '两端对齐',
        bold: '加粗',
        italic: '斜体',
        underline: '下划线',
        strikethrough: '删除线',
        fontColor: '字体颜色：',
        backgroundColor: '背景色：',
        editArea: '编辑区域：',
        editPlaceholder: '请输入要编辑的文字...',
        preview: '效果预览：',
        previewText: '这是一段预览文字。'
    },
    mermaidEdit: {
        title: 'Mermaid 图表编辑',
        definition: '图表定义',
        // FE-15：预览区只做「源码」展示（不渲染 SVG，避免把用户输入交给 HTML/SVG 渲染面），
        // 文案明确标注为源码预览，避免用户误以为此处应出现图形。
        sourcePreview: '图表预览',
        sourcePreviewHint: '实时渲染 Mermaid 图表；错误会显示在下方。',
        chartPreview: '图表预览',
        chartPreviewHint: '实时渲染 Mermaid 图表；错误会显示在下方。',
        rendering: '正在渲染…',
        renderFailed: 'Mermaid 渲染失败',
        codePlaceholder: '输入 Mermaid 图表代码...',
        chartGraph: '流程图',
        chartSequence: '时序图',
        chartClass: '类图',
        chartState: '状态图',
        chartEr: 'ER图',
        chartPie: '饼图',
        chartGantt: '甘特图'
    },
    systemSetting: {
        title: '系统设置',
        sidebarGeneral: '通用设置',
        sidebarFile: '文件设置',
        sidebarAppearance: '外观设置',
        sidebarBackup: '备份与恢复',
        sidebarFeatures: '功能',
        sidebarWriting: '编写体验',
        panelWritingTitle: '编写体验',
        panelWritingDesc:
            '用于提升写作过程体验的辅助能力，默认全部关闭；开启后可在状态栏/菜单中使用。',
        groupWritingFeatures: '写作辅助',
        hintWritingFeatures:
            '以下能力默认关闭，按你的写作习惯逐项开启；涉及外观的能力仅在写作模式内生效。',
        writing: {
            modeLabel: '写作模式',
            modeDesc: '进入沉浸写作布局：隐藏侧栏与菜单、正文限宽，并显示写作控制条。',
            typewriterLabel: '打字机模式',
            typewriterDesc: '光标保持在屏幕垂直中部附近，适合长文连续输入。',
            focusLabel: '段落聚焦',
            focusDesc: '高亮当前正在编辑的段落，降低周围内容的视觉干扰。',
            statsLabel: '写作统计',
            statsDesc: '在状态栏显示中文字符、英文词、总字符与预计阅读时间。',
            typographyLabel: '写作排版',
            typographyDesc: '写作模式下使用独立的正文宽度、字号与行高。',
            sessionRestoreLabel: '光标与滚动恢复',
            sessionRestoreDesc: '按文件记住光标、滚动和选区位置，重新打开时回到上次位置。',
            bubbleLabel: '选中文本气泡工具栏',
            bubbleDesc: '选中文字时显示格式工具栏（加粗、斜体、链接、标题、列表等）。',
            slashLabel: 'Slash 命令',
            slashDesc: '在编辑器输入 / 打开插入命令菜单（标题、表格、公式、图片等）。',
            styleCheckLabel: '写作风格检查',
            styleCheckDesc: '检查长句、重复词、口头禅等写作问题，只提示不自动修改。'
        },
        panelFeaturesTitle: '功能开关',
        panelFeaturesDesc:
            '默认能力始终开启；可选能力按需开启，关闭时不注册界面与编辑行为，不增加启动负担。',
        groupDefaultFeatures: '默认能力',
        hintDefaultFeatures: '以下能力随编辑器提供，无需配置：',
        groupOptionalFeatures: '可选能力',
        hintOptionalFeatures:
            '默认关闭。开启后立即生效；涉及文件/历史的能力会写入本机应用数据目录。',
        // 1.5.7 LLM Wiki L1：工作区模式（功能页签顶部「工作区」分组）
        groupWorkspace: '工作区',
        features: {
            workspaceSearchLabel: '全工作区搜索 / 替换',
            pasteEnhanceLabel: '粘贴 / 复制增强',
            commandPaletteLabel: '命令面板 / Quick Open',
            // 1.5.7 LLM Wiki L1：工作区模式下拉 + 切换确认/初始化反馈
            workspaceMode: '工作区模式',
            workspaceModeTraditional: '传统模式',
            workspaceModeLlmWiki: 'LLM Wiki 模式',
            workspaceModeHint:
                'LLM Wiki 模式会在当前工作区创建 raw/（只读原始资料）与 wiki/（结构化知识库）目录。',
            workspaceModeConfirmTitle: '切换到 LLM Wiki 模式',
            workspaceModeConfirmMessage:
                '将创建 raw/ 与 wiki/ 目录，并开启 raw 只读模式。是否继续？',
            workspaceModeConfirmOk: '确认初始化',
            workspaceModeInitSuccess: '已初始化 LLM Wiki 工作区：raw/ 与 wiki/ 目录已就绪。',
            workspaceModeInitFailed: '初始化 LLM Wiki 失败：{error}',
            workspaceModeInitUnavailable: '当前环境不支持初始化 LLM Wiki，请重启应用后重试。',
            tabsLabel: '多标签 / 会话恢复',
            tabsDesc:
                '在编辑器顶部打开多个文件标签，切换文件不丢失编辑状态；重启后恢复上次打开的标签列表。',
            documentHistoryLabel: '文档历史 / diff / 回滚',
            documentHistoryDesc: '保存时记录文档快照，可查看历史版本、行级 diff 并恢复为当前内容。',
            markdownLintLabel: 'Markdown 检查 / 格式化',
            markdownLintDesc:
                '检查标题层级、列表/代码块空行、行尾空格等常见问题，并支持一键格式化。',
            spellcheckLabel: '拼写检查',
            spellcheckDesc: '在编辑器中启用系统拼写检查（浏览器/系统词典），关闭后不加载拼写检查。',
            smartInputLabel: 'Markdown 智能输入',
            smartInputDesc:
                '有序列表递增/后续重编号、引用/嵌套/任务列表续行、空列表项回车/退格退出、标题后空行；输入法组合期不介入，自动修改可一次撤销。',
            outlinePlusLabel: '大纲增强',
            outlinePlusDesc: '大纲支持 setext 标题、层级缩进和快速过滤，便于长文档导航。',
            // 1.5.2 E6：今日日记 / 快速收件箱（工作区 diary/ 与 inbox/ 目录）
            dailyNotesLabel: '日常记录（今日日记 / 快速收件箱）',
            dailyNotesDesc:
                '一键在工作区 diary/ 目录打开或创建今日日记、在 inbox/ 目录创建带时间戳的快速收件笔记；默认关闭，开启后「工具」菜单与命令面板出现入口。',
            // 1.5.2 E1：剪贴板剪藏（新笔记 / 插入当前笔记）
            clipCaptureLabel: '剪贴板剪藏（新笔记 / 插入当前）',
            clipCaptureDesc:
                '开启后可通过「工具 → 剪藏」或命令面板把剪贴板 HTML/文本转为 Markdown：在 inbox/ 新建带时间戳的剪藏笔记，或插入当前笔记光标处并附来源引用；剪贴板仅在手动触发时读取，默认关闭。',
            // 1.5.2 E2：PDF 标注与摘录（第 9 项）
            pdfAnnotationsLabel: 'PDF 标注与摘录',
            pdfAnnotationsDesc:
                '开启后 PDF 预览支持文本选择、为当前页添加标注（保存在 PDF 同目录的 .annotations.json 侧车文件）并显示高亮，标注列表可跳页、删除或一键摘录到当前笔记；关闭时 PDF 预览与现状完全一致，默认关闭。',
            // 1.5.2 E3：图片 OCR（第 10 项，MVP 仅剪贴板截图识别）
            imageOcrLabel: '图片文字识别（OCR）',
            imageOcrDesc:
                '开启后可通过「工具 → 图片文字识别」或命令面板识别剪贴板截图中的文字，并把结果插入当前笔记或复制到剪贴板；图片只在本地用 tesseract.js 识别、不会上传，首次使用需联网下载约 10 MB 的英文语言包（缓存在本机用户数据目录）。默认关闭，关闭时不加载识别引擎、不下载语言包。',
            // 1.5.3：非模态工具对话框
            nonModalDialogsLabel: '非模态工具对话框',
            nonModalDialogsDesc:
                '插入/编辑工具对话框打开后不阻塞底层编辑器：点击外部、悬停或按 Esc 不关闭，可继续编辑 Markdown；仅通过关闭按钮和插入/应用操作关闭。默认开启。'
            // 1.5.7 体验升级 B：MCP 服务与 AI 助手配置已迁移到独立页签
            // （dialogRenderer.aiAssistant.*），功能开关页只保留纯功能开关。
        },
        panelGeneralTitle: '通用设置',
        panelGeneralDesc: '应用程序的基本配置',
        groupStartup: '启动选项',
        labelAutoOpenLastFile: '启动时自动打开上次文件',
        labelAutoOpenLastFolder: '启动时自动打开上次工作目录',
        labelAutoStart: '开机自启动',
        // 开机自启动：开发模式（未打包）系统 API 无效，安装后生效
        hintAutoStart: '开机自启动需安装应用后生效（开发模式下系统接口不可用）',
        groupWindow: '窗口行为',
        labelMinimizeToTray: '关闭时最小化到托盘',
        labelRememberWindowSize: '记住窗口位置和大小',
        panelFileTitle: '文件设置',
        panelFileDesc: '文件相关的配置选项',
        groupDefaultPath: '默认路径',
        labelDefaultFilePath: '默认文件保存路径',
        groupFileOperations: '文件操作',
        labelEnableAutoSave: '启用自动保存',
        labelAutoSaveInterval: '自动保存间隔（秒）',
        labelRecentFilesCount: '最近文件列表数量',
        hintRecentFilesCount: '「最近打开」列表的保留条数（5~20，默认 10），保存后立即裁剪存量列表',
        panelAppearanceTitle: '外观设置',
        panelAppearanceDesc: '应用程序的视觉配置',
        groupTheme: '主题',
        labelAppTheme: '应用主题',
        themeDark: '深色',
        themeLight: '浅色',
        labelUseSystemTheme: '使用系统主题',
        // 批次 B #7：跟随系统主题——与手动切换主题互斥（主题设置对话框选择主题会
        // 自动关闭本开关），通过 tooltip 向用户说明该语义
        hintUseSystemTheme:
            '开启后应用主题跟随系统深浅色自动切换；在「主题设置」对话框中手动选择主题会自动关闭本开关',
        groupFont: '字体',
        labelSystemFont: '系统字体',
        fontMicrosoftYaHei: '微软雅黑',
        fontPingFang: '苹方',
        labelFontSize: '字体大小',
        // 视觉升级（P0）：界面风格 / 界面密度 / 减少透明效果（默认 workbench + default = 现状）
        groupUiAppearance: '界面风格与密度',
        hintUiAppearance:
            '默认「高密度工作台 + 默认密度」与当前外观一致；玻璃风格为实验性（仅悬浮层小面积模糊），深色、护眼与高饱和主题会自动降级为纸感材质。',
        labelUiStyle: '界面风格',
        uiStylePaper: '静默纸感',
        uiStyleGlass: '轻玻璃',
        uiStyleWorkbench: '高密度工作台',
        uiStyleHybrid: '混合（正文纸感）',
        labelUiDensity: '界面密度',
        uiDensityCompact: '紧凑',
        uiDensityDefault: '默认',
        uiDensitySpacious: '宽松',
        labelReduceTransparency: '减少透明效果',
        hintReduceTransparency:
            '开启后玻璃风格不使用半透明与模糊，回退为不透明纸感材质（性能与可读性优先）',
        panelBackupTitle: '备份与恢复',
        panelBackupDesc: '数据备份和恢复选项',
        groupAutoBackup: '自动备份',
        labelEnableAutoBackup: '启用自动备份',
        labelBackupInterval: '备份间隔（小时）',
        labelBackupCount: '保留备份数量',
        groupOperations: '操作',
        backupNow: '立即备份',
        restoreFromBackup: '从备份恢复',
        // 批次 C：#8/#9 自动备份已实现（enableAutoBackup/backupInterval 已启用），
        // 本词条暂无代码引用，保留以备后续新增未实现设置项复用
        hintNotImplemented: '该设置暂无对应功能实现，保存后不会产生效果，后续版本支持',
        // 批次 C #10：应用主题收口为「只读显示 + 打开主题设置」按钮，
        // 本词条现仅作只读主题名的 tooltip 说明
        hintThemeManaged: '应用主题请使用「主题设置」对话框调整',
        // 批次 C #10：打开主题设置对话框的按钮文案
        labelOpenThemeSetting: '打开主题设置',
        // 批次 C #8/#9：自动备份组的行为说明（替换原「暂未实现」提示）；
        // P2-11：默认关闭（opt-in），仅用户显式开启后才备份
        hintAutoBackupGroup:
            '默认关闭；开启后按设定间隔把活动文件（含未保存修改）与已打开工作区的 .md 文件备份到用户数据目录，并按「保留备份数量」滚动清理旧备份',
        hintBackupInterval:
            '自动备份间隔（1~72 小时，默认 24），保存后重启定时器，首次备份在下一个间隔到点时执行',
        hintDefaultFilePath: '用于「打开文件夹」对话框的默认起始位置',
        hintBackupRetention: '「立即备份」时按此数量保留最近的备份',
        backupStatusSuccess: '备份完成：{name}（{count} 个配置文件）',
        backupStatusFailed: '备份失败：配置目录为空或不可写',
        restoreStatusSuccess: '已从备份 {name} 恢复配置并重新载入',
        restoreStatusFailed: '恢复失败：备份不存在或不可读取',
        restoreStatusNoBackup: '暂无可恢复的备份，请先执行「立即备份」',
        // AS-9（P3 隐私）：远程图片加载开关（默认关闭，预览中的远程图片替换为占位块）
        groupPrivacy: '隐私',
        labelAllowRemoteImages: '允许加载远程图片',
        hintAllowRemoteImages:
            '开启后预览会加载文档中的远程图片（可能被第三方统计像素追踪阅读行为）；默认关闭，仅加载本地图片',
        remoteImageBlocked: '远程图片已拦截（可在「系统设置 → 隐私」中开启加载）',
        // P2 功能错误处理修复：保存失败时消息对话框提示，且设置对话框保持打开供用户重试
        saveFailedTitle: '设置保存失败',
        saveFailedMessage: '设置写入磁盘失败：{error}。修改尚未保存，请重试或检查配置目录权限。',
        // P2 剩余静默失败提示：文件页签「浏览默认路径」与自动保存运行时开关同步失败
        // （原实现只写日志，用户无任何反馈；开关同步失败时回滚 UI 并提供重试）
        browseFailedTitle: '选择默认路径失败',
        browseFailedMessage: '无法选择默认保存路径：{error}。可重试。',
        autoSaveSyncFailedTitle: '自动保存开关同步失败',
        autoSaveSyncFailedMessage:
            '自动保存开关未能同步到主进程：{error}。开关已恢复为原状态，可重试或稍后在「应用」时重新保存。',
        // P2 剩余静默失败提示：外观页签「应用主题」只读显示名读取失败时的内联降级提示
        // （非阻断；显示名回退为主题标识，不误导为具体主题名）
        themeDisplayFallbackHint:
            '无法读取当前应用主题的显示名，已回退显示主题标识；可关闭设置后重新打开重试。'
    },
    // 1.5.7 体验升级 B：AI 助手配置块（多模型管理 + MCP 服务配置）。
    // 1.5.7 体验微调（用户反馈 2026-11-28）：原为系统设置第 7 页签，现改为
    // 菜单「设置 → AI 助手」打开的独立对话框（../AiAssistantDialog.vue 复用同一面板）。
    // 原「功能」页签的 AI/MCP 分组在此之前已整体迁移到本块。
    aiAssistant: {
        // 1.5.7 设置菜单分类重组（方案 B）：菜单项与配置对话框标题统一为「AI 设置」，
        // 内部面板标题/组件名保留「AI 助手」（功能未变，仅为入口文案收口）。
        title: 'AI 设置',
        panelTitle: 'AI 助手',
        panelDesc:
            '集中管理 AI 模型与 MCP 服务：可添加多个模型（本地 Ollama / LM Studio 或远程 OpenAI 兼容接口），并让外部 Agent 通过 MCP 只读访问当前工作区。配置独立保存、立即生效。',
        groupModels: '模型',
        enabledLabel: '启用 AI 助手',
        storageSafe: 'API Key 存储：系统安全存储（加密保存，可跨重启使用）',
        storageMemory: 'API Key 存储：仅本次会话内存（不落盘，重启后需重新输入）',
        privacyNote:
            '隐私提示：本地模型（Ollama / LM Studio）的请求只发送到本机；使用远程 API 时，对话内容与要处理的资料会发送到所配置的服务商，请自行确认其隐私政策与数据处理方式。',
        modelsEmptyTitle: '还没有添加模型',
        addModel: '添加模型',
        defaultBadge: '默认',
        keyConfiguredBadge: '密钥已配置',
        setDefault: '设为默认',
        editModel: '编辑',
        deleteModel: '删除',
        saveModel: '保存模型',
        formTitleEdit: '编辑模型',
        formName: '显示名称',
        formNameRequired: '请输入模型显示名称',
        formProvider: '类型',
        formProviderLocal: '本地模型',
        formProviderRemote: '远程 API',
        formLocalProvider: '本地服务',
        formBaseUrl: '接口基址（baseUrl）',
        formBaseUrlPlaceholderLocal: '留空使用默认基址（Ollama 11434 / LM Studio 1234）',
        formBaseUrlPlaceholderRemote: '例如 https://api.openai.com/v1',
        formBaseUrlRequired: '远程模型需要填写接口基址（建议 https）',
        formModel: '模型名称',
        formModelPlaceholder: '例如 qwen2.5 / deepseek-chat',
        formModelRequired: '请输入模型名称',
        formApiKey: '远程 API Key',
        formApiKeyPlaceholder: '输入远程 API Key（新增必填；编辑时留空保持不变）',
        formApiKeyRequired: '远程模型首次添加需要填写 API Key',
        clearKey: '清除密钥',
        saved: '配置已保存。',
        saveFailed: '保存 AI 配置失败：{error}',
        loadFailed: '读取 AI 配置失败：{error}',
        unavailable: '当前环境不支持 AI 配置，请重启应用后重试。',
        testConnection: '测试连接',
        testing: '测试中…',
        // 1.5.7 缺陷修复（用户反馈「本地 Ollama 模型未启动却提示连接成功」）：
        // 小字说明「测试连接」到底测什么——只测服务连通性 + 模型是否已安装/加载，不做推理；
        // 结果文案由主进程返回（区分「模型已校验」与「服务未提供模型列表接口、未校验模型」）。
        testHint:
            '测试内容：服务连通性 + 模型是否已安装/加载；不会进行推理，实际可用性由发送消息验证',
        testFailed: '连接失败：{error}',
        groupMcp: 'MCP 服务',
        mcpEnabled: '启用 MCP 服务（只读桥）',
        mcpHint:
            '让外部 AI Agent（Claude Code、DSH、Cursor 等）通过 MCP 协议读取当前 LLM Wiki 工作区：仅绑定本机回环地址、需 Bearer 令牌、只提供只读工具。默认关闭；开关立即生效（无需点「应用」保存）。',
        mcpRunning: '运行中',
        mcpStopped: '已停止',
        mcpPort: '端口',
        mcpUrl: 'MCP 地址',
        mcpToken: '访问令牌',
        mcpCopyToken: '复制令牌',
        mcpTokenCopied: '已复制',
        mcpRegenerateToken: '重置令牌',
        mcpToolsTitle: '只读工具',
        mcpPortAuto: '自动选择端口（优先 3847）',
        mcpPortPlaceholder: '1~65535',
        mcpPortInvalid: '端口必须是 1~65535 之间的整数',
        mcpApplyPort: '应用端口',
        mcpPortPending: '端口配置已记录，将在下次启用 MCP 服务时生效。',
        mcpSecurityNote:
            '安全说明：服务只监听本机回环地址（127.0.0.1），每次请求都必须携带 Bearer 令牌；7 个工具全部只读（检索、读取页面/约定/原始资料、标签、反链），不接受绝对路径，不会写入、重命名或删除任何文件。令牌不落盘，关闭服务或重启应用后立即失效。',
        mcpRestartHint:
            '重启应用后需在本页重新启用（会生成新令牌），请同步更新外部 Agent 的 MCP 配置。',
        mcpToggleFailed: 'MCP 服务操作失败：{error}',
        mcpCopyFailed: '复制令牌失败，请手动选择令牌文本后复制。',
        mcpUnavailable: '当前环境不支持 MCP 服务控制，请重启应用后重试。',
        // 1.5.7 新功能（用户需求）：查询当前运行的模型 + 用户可配置查询命令。
        // 命令来源：模型配置了 statusCommand 时执行用户命令（每次执行前必须二次确认），
        // 未配置时走内置只读查询（Ollama /api/ps、OpenAI 兼容 /v1/models）。
        queryRunningModels: '查询运行中模型',
        queryRunning: '查询中…',
        queryHint:
            '查询方式由模型配置决定：配置了「运行状态查询命令」时执行该命令（每次执行前会要求确认），未配置时使用内置查询（Ollama /api/ps、OpenAI 兼容 /v1/models）。',
        queryDisabledHint: '启用 AI 助手后可查询运行中的模型。',
        queryConfirmTitle: '执行运行状态查询',
        queryConfirmCommandLabel: '将执行以下命令：',
        queryConfirmBuiltinLabel: '将使用内置查询（不执行本机命令）：',
        queryConfirmBuiltinDetail:
            'Ollama 使用 GET /api/ps；OpenAI 兼容 / LM Studio 使用 GET /models（语义为服务端可用模型）。',
        queryConfirmWarning: '命令将在本机执行，请只配置可信命令。',
        queryConfirmExecute: '执行查询',
        querySourceCommand: '用户命令',
        querySourceBuiltin: '内置查询',
        queryNoRunning: '未检测到运行中的模型',
        queryFailed: '查询失败：{error}',
        queryCopyOutput: '复制输出',
        queryCopied: '已复制',
        queryCopyFailed: '复制失败，请手动选择文本后复制。',
        formStatusCommand: '运行状态查询命令（可选）',
        formStatusCommandHint:
            '可选：查询本机运行中模型的命令，如 Ollama「ollama ps」、LM Studio「lms ps」。留空则使用内置查询：Ollama /api/ps、OpenAI 兼容 /v1/models；命令在每次查询前都会要求确认。',
        formStatusCommandPlaceholderOllama: '例如 ollama ps',
        formStatusCommandPlaceholderLmStudio: '例如 lms ps',
        formStatusCommandPlaceholderRemote: '可选：自定义命令；留空使用内置 /v1/models 查询',
        formStatusCommandTooLong: '查询命令不能超过 {max} 个字符',
        // ==================== 1.5.7 体验调整：左右分栏 + 三节点导航树 ====================
        // 左侧导航树（模型 / MCP / API）+ 模型页「本地模型 / API 模型」两 tab 表单 +
        // MCP 页本地代理检测 + API 页远程模型管理。统一 dialogRenderer.aiAssistant.* 命名空间。
        navLabel: 'AI 助手配置导航',
        navModels: '模型',
        navMcp: 'MCP',
        navApi: 'API',
        navBadgeModelsAria: '模型：共 {count} 个',
        navBadgeMcpAria: 'MCP 服务：{status}',
        modelKindTabsLabel: '模型类型',
        modelKindLocal: '本地模型',
        modelKindApi: 'API 模型',
        localProviderField: '提供商',
        remoteProviderField: '提供商',
        remoteProviderCustom: '自定义 OpenAI 兼容',
        addLocalModel: '添加本地模型',
        addApiModel: '添加 API 模型',
        testModel: '测试模型',
        testModelNeedsSave: '请先添加并保存模型，再在模型列表或 API 页中测试连接。',
        formKeyStorageLabel: 'API 密钥存储',
        formLocalKeyStorageNone: '无密钥（本地模型无需 API 密钥）',
        formRemoteKeyStorageLocal: '本地保存（系统安全存储加密）',
        formLocalModelHint:
            '本地模型保持聊天模式：无论是否配置 API 密钥都可以运行，请求只发送到本机的本地提供程序（Ollama / LM Studio）。如需密钥，请保存在本地文件或环境变量中。',
        formRemoteModelHint:
            'API 密钥仅保存在本地应用数据的系统安全存储中，当前用户可读、不同步到任何云端。对话内容与要处理的资料会发送给所配置的服务商，请先确认其隐私政策与数据处理方式。',
        formModelPlaceholderLocal: '例如 llama3.2',
        formModelPlaceholderRemote: '例如 gpt-4.1-mini',
        // 模型列表中的类型徽标（本地 / API），与完整类型文案（本地模型 · Ollama 等）并存
        modelTypeBadgeLocal: '本地',
        modelTypeBadgeApi: 'API',
        // MCP 页：本地代理（1.5.7 新功能：真实自动检测；点击「检测本地代理」才扫描，进入页面不自动检测）
        mcpLocalAgentsTitle: '本地代理',
        mcpLocalAgentsHint:
            '为本地 AI 代理提供 MCP 配置：启用 MCP 服务后可复制包含地址、端口与访问令牌的客户端配置；点击「检测本地代理」可扫描本机已安装的代理。',
        mcpLocalAgentStatusUndetected: '未检测',
        mcpLocalAgentStatusInstalled: '已安装',
        mcpLocalAgentStatusInstalledVersion: '已安装 · 版本 {version}',
        mcpLocalAgentStatusInstalledUnknown: '已安装 · 版本未知',
        mcpLocalAgentStatusMissing: '缺失',
        mcpLocalAgentStatusError: '检测失败',
        mcpLocalAgentDetect: '检测本地代理',
        mcpLocalAgentDetecting: '检测中…',
        mcpLocalAgentDetectHint:
            '检测只扫描本机 PATH 中固定的代理命令（不执行任何自定义命令），每次点击都会重新检测。',
        mcpLocalAgentDetectSummary:
            '检测完成：已安装 {installed} 个 · 缺失 {missing} 个 · 失败 {failed} 个',
        mcpLocalAgentDetectError: '检测本地代理失败：{error}',
        mcpLocalAgentDetectErrorItem: '{name}：{error}',
        mcpCopyConfig: '复制 MCP 配置',
        mcpConfigCopied: '已复制',
        mcpConfigCopyFailed: '复制 MCP 配置失败，请重试。',
        mcpConfigNeedsRunning:
            '启用 MCP 服务后可复制客户端配置（配置包含当前地址、端口与访问令牌）。',
        mcpConfigTokenMissingNote:
            '当前配置不含访问令牌，需在 MCP 页面复制令牌后手动补充 Authorization 请求头。',
        // API 页：远程（provider=remote）模型管理
        apiPageTitle: 'API 连接与密钥',
        apiPageDesc:
            '管理远程 API 模型：查看连接端点与密钥状态，编辑或测试连接。本地模型请在「模型 → 本地模型」中配置。',
        apiConnectionModesTitle: '连接方式',
        apiConnectionLocalTitle: '本地模型',
        apiConnectionLocalDesc: 'Ollama / LM Studio 服务地址，默认只监听本机，不需要 API 密钥。',
        apiConnectionRemoteTitle: '远程 API',
        apiConnectionRemoteDesc:
            'OpenAI 兼容接口：baseUrl + API 密钥，可对接 OpenAI、DeepSeek 等服务商。',
        apiGoModels: '去模型页配置',
        apiGoModelsHint: '本地模型与 API 模型的新增、编辑入口都在「模型」页。',
        apiAddApiModel: '去模型页添加 API 模型',
        apiRemoteModelsTitle: 'API 模型列表',
        apiEndpointLabel: '端点',
        apiEndpointDefault: '默认地址（未自定义 baseUrl）',
        apiKeyStatusLabel: '密钥状态',
        apiKeyMissingStatus: '未配置',
        apiEmptyTitle: '还没有 API 模型',
        apiEmptyDesc: 'API 模型通过远程 OpenAI 兼容服务提供能力，需要填写 baseUrl 与 API 密钥。',
        apiSecurityTitle: '密钥与隐私'
    },
    themeSetting: {
        // 1.5.7 设置菜单分类重组（方案 B）：原「主题设置」对话框扩展为「外观与主题」——
        // 合并应用主题 / 编辑器主题 / 界面风格与密度（迁移自系统设置外观页签）/ 字体。
        title: '外观与主题',
        sidebarAppTheme: '应用主题',
        sidebarEditorTheme: '编辑器主题',
        sidebarInterface: '界面风格与密度',
        sidebarFontSettings: '字体设置',
        // 界面风格与密度页签（数据仍写入 system 配置；与系统设置保存链路同源）
        panelInterfaceTitle: '界面风格与密度',
        panelInterfaceDesc:
            '调整应用外壳的材质风格、信息密度与透明效果；保存后立即生效（与主题正交）。',
        panelFontTitle: '字体设置',
        panelFontDesc:
            '分别设置界面字体（系统配置，保存后生效）与编辑器/预览字体（本次会话内生效）。',
        groupUiFont: '界面字体',
        groupEditorFont: '编辑器与预览字体',
        // 系统默认字体栈（主进程 systemSettingDefaults 真源，选择后恢复默认界面字体）
        systemFontDefault: '系统默认字体',
        // 编辑器/预览字号（与界面字号区分，避免同名）
        labelEditorFontSize: '编辑器字号',
        // 2026-11-28 用户反馈「编辑器主题设置不生效」修复：独立编辑器主题开关与两种语义说明。
        // 关闭（默认）时编辑器跟随应用主题配色；开启时使用下方所选 Monaco 主题。
        separateEditorThemeLabel: '独立编辑器主题',
        separateEditorThemeHintOn: '编辑器使用下方所选主题，不再跟随应用主题。',
        separateEditorThemeHintOff:
            '编辑器跟随应用主题配色；点选下方主题会自动开启独立编辑器主题。',
        customTheme: '自定义主题',
        editorThemeFallback: '编辑器主题',
        colorBackground: '背景色',
        colorAccent: '强调色',
        colorText: '文字色',
        labelEditorFont: '编辑器字体',
        labelPreviewFont: '预览字体',
        labelFontSize: '字体大小',
        categoryLight: '浅色主题',
        categoryDark: '深色主题',
        categoryEyecare: '护眼主题',
        // P2 功能错误处理修复：主题列表加载失败时页签显示错误文案 + 「重试」按钮；
        // 加载成功但列表为空时显示空态提示（同样可重试）
        loadFailed: '主题列表加载失败：{error}',
        emptyState: '暂无可显示的主题，请重试',
        // P2 剩余静默失败提示：用户切换主题时样式拉取 / 编辑器主题加载失败
        // （原实现只写日志并静默回退，用户误以为主题切换成功）
        applyFailedTitle: '应用主题失败',
        applyFailedMessage: '无法加载主题「{theme}」的样式，界面已保持原主题：{error}。可重试。',
        applyFailedReasonNotFound: '主进程未返回该主题的样式数据',
        editorThemeApplyFailedTitle: '编辑器主题加载失败',
        editorThemeApplyFailedMessage:
            '编辑器主题「{theme}」加载失败，编辑器已回退为默认主题（界面主题不受影响）。可重试。'
    },
    // 1.5.7 设置菜单分类重组（方案 B）：新增「设置 → 关于」独立对话框
    //（版本 / 运行环境 / 项目主页 / 检查更新 / 开源许可）。
    about: {
        title: '关于白泽笔记',
        appName: '白泽笔记',
        versionLabel: '当前版本',
        runtimeTitle: '运行环境',
        licenseTitle: '开源许可',
        licenseCopyright: 'Copyright © 2026 hemy08',
        projectDescription: '基于 Electron + Vue 3 的 Markdown 笔记应用',
        projectHome: '项目主页',
        checkUpdates: '检查更新',
        viewLicense: '查看许可',
        versionUnavailable: '无法读取版本信息，请重启应用后重试。',
        licenseText: '本软件以 MIT 许可证开源发布，可自由使用、修改与分发（需保留版权与许可声明）。'
    },
    helpAbout: {
        windowTitle: '关于白泽笔记',
        descLine1: '一款简洁优雅的',
        descLine2: '笔记应用',
        descLine3: '请尽情书写吧！！！',
        versionInfo: '版本信息',
        appVersion: '应用版本',
        releaseDate: '发布日期',
        devFramework: '开发框架',
        systemEnvironment: '系统环境',
        os: '操作系统',
        platform: '平台'
    },
    helpContactUs: {
        title: '联系我们',
        subtitle: '我们很乐意收到您的反馈和建议',
        feedback: '问题反馈',
        feedbackDesc: '在 GitHub 上提交 Issue',
        star: 'Star 项目',
        starDesc: '在 GitHub 上给我们一个 Star',
        contribute: '贡献代码',
        contributeDesc: '提交 Pull Request',
        email: '发送邮件'
    },
    quickLink: {
        title: '快捷链接设置',
        listTitle: '快捷链接列表',
        editLink: '编辑链接',
        addLink: '添加链接',
        namePlaceholder: '链接名称',
        iconLabel: '图标（emoji）',
        descLabel: '描述',
        descPlaceholder: '可选的描述信息',
        emptyState: '暂无快捷链接',
        addFirst: '添加第一个链接',
        defaultGitHubDesc: '代码托管平台',
        defaultGoogleDesc: '搜索引擎',
        defaultStackOverflowDesc: '程序员问答社区',
        // P2 功能错误处理修复：快捷链接保存失败时消息对话框提示，且设置对话框保持打开供用户重试
        saveFailedTitle: '快捷链接保存失败',
        saveFailedMessage: '快捷链接写入磁盘失败：{error}。修改尚未保存，请重试。'
    },
    techStack: {
        title: '技术栈',
        intro: '白泽笔记使用以下技术构建',
        sectionCore: '核心框架',
        sectionEditors: '编辑器与渲染',
        sectionData: '数据与存储',
        sectionUtilities: '工具库',
        footer: '点击卡片访问官网了解更多信息',
        descElectron: '跨平台桌面应用框架',
        descVue: '渐进式 JavaScript 框架',
        descTypeScript: 'JavaScript 的超集',
        descVite: '下一代前端构建工具',
        descElectronVite: 'Electron 专用 Vite 构建工具',
        descMonaco: 'VS Code 同款代码编辑器',
        descMarkdownIt: 'Markdown 解析器',
        descMermaid: '流程图/时序图渲染',
        descKaTeX: '数学公式渲染',
        descHighlight: '代码语法高亮',
        descElectronStore: 'Electron 数据持久化',
        descElectronUpdater: '应用自动更新',
        descCryptoJs: 'JavaScript 加密库',
        descMammoth: 'Word 文档解析',
        descTurndown: 'HTML 转 Markdown'
    },
    // Material 语法插入对话框：覆盖 15 项 mkdocs-material 扩展语法。
    // features.* 为左侧功能列表名称；labels/placeholders/types 等供右侧表单与下拉复用；
    // defaults.* 为各表单的预填示例值（打开即点「插入」也能产出合法片段）。
    materialSyntax: {
        title: 'Material 语法插入',
        previewEmptyHint: '填写上方内容后，此处实时预览将要插入的 Markdown',
        iconNameRequired: '请先填写图标名（如 pencil、github）',
        features: {
            collapsible: '折叠提示块',
            taskList: '任务列表',
            highlight: '文本高亮',
            insertDelete: '插入/删除标记',
            supSub: '上标/下标',
            keys: '键盘按键',
            attrList: '属性列表',
            footnote: '脚注',
            definitionList: '定义列表',
            gridCards: '网格卡片',
            codeBlock: '代码块增强',
            icon: 'Material 图标',
            blocks: '块语法',
            snippet: '文件片段',
            tabLink: '标签页深链'
        },
        labels: {
            type: '类型',
            expanded: '默认展开',
            completed: '已完成',
            mode: '模式',
            text: '文本',
            url: 'URL',
            className: 'class',
            align: '对齐',
            keys: '按键',
            refText: '引用处文本',
            footnoteContent: '脚注内容',
            term: '术语',
            definition: '定义',
            cards: '卡片列表',
            language: '语言',
            codeTitle: '代码块标题',
            code: '代码',
            linenums: '显示行号',
            hlLines: '高亮行号',
            iconName: '图标名',
            iconText: '文本（可选）',
            tabLabel: 'Tab 标签',
            path: '文件路径',
            startLine: '起始行',
            endLine: '结束行',
            linkText: '链接文本',
            setId: 'Set 序号',
            tabIndex: 'Tab 序号'
        },
        placeholders: {
            title: '可选的标题',
            content: '内容（支持多行）',
            text: '要包裹的文本',
            taskContent: '每行一项待办事项',
            keys: '如 ctrl+alt+del',
            url: '如 https://example.com',
            className: '如 highlight',
            footnoteContent: '脚注的具体说明',
            definition: '术语的解释说明',
            cards: '每行一项：图标名|标题|描述（图标可留空）',
            language: '如 python',
            code: '代码内容',
            hlLines: '如 2 3',
            iconName: '如 pencil',
            tabLabel: '如 标签一',
            path: '如 snippets/example.md',
            linkText: '显示在链接上的文本'
        },
        types: {
            note: '提示（note）',
            tip: '技巧（tip）',
            warning: '警告（warning）',
            danger: '危险（danger）',
            info: '信息（info）',
            success: '成功（success）',
            example: '示例（example）',
            question: '疑问（question）',
            quote: '引用（quote）',
            details: '折叠详情（details）',
            tabbed: '标签页（tabbed）'
        },
        insertDeleteModes: {
            insert: '插入（^^）',
            delete: '删除（~~）',
            criticInsert: 'Critic 插入（{++ ++}）',
            criticDelete: 'Critic 删除（{-- --}）',
            criticHighlight: 'Critic 高亮（{== ==}）',
            criticComment: 'Critic 注释（{>> <<}）'
        },
        scriptModes: {
            superscript: '上标（^ ^）',
            subscript: '下标（~ ~）'
        },
        attrModes: {
            button: '按钮（{ .md-button }）',
            inline: '行内 class（{ .class }）',
            align: '段落/图片对齐（{ align=center }）'
        },
        alignOptions: {
            left: '左对齐',
            center: '居中',
            right: '右对齐'
        },
        defaults: {
            collapsibleContent: '这里是折叠内容，展开后可见。',
            taskContent: '待办事项一\n待办事项二',
            highlightText: '需要高亮的文本',
            insertDeleteText: '需要标记的文本',
            attrText: '按钮文本',
            footnoteText: '需要注释的文本',
            footnoteContent: '脚注的具体说明。',
            definitionTerm: '术语',
            definitionText: '对术语的解释说明。',
            cards: 'pencil|快速开始|几分钟内完成安装与配置。\nrocket|开箱即用|无需额外依赖，可直接用 Markdown 书写。',
            codeTitle: '示例代码',
            blocksTitle: '块标题',
            blocksContent: '块内容，内部支持 Markdown。',
            blocksTabLabel: '标签一',
            tabLinkText: '查看标签页'
        }
    },
    workspaceLayout: {
        title: '工作区布局',
        description:
            '把当前视图模式与资源管理器状态保存为布局，在写作、研究、项目之间快速切换。布局只影响界面，不修改笔记内容。',
        current: '当前布局',
        viewMode: '视图模式',
        resourceManager: '资源管理器',
        viewModes: {
            edit: '仅编辑',
            preview: '仅预览',
            'edit-preview': '编辑 + 预览'
        },
        resourceVisible: '显示',
        resourceHidden: '隐藏',
        width: '宽度 {width}px',
        apply: '应用',
        delete: '删除',
        builtin: '内置',
        savePlaceholder: '输入布局名称，例如：长文写作',
        saveCurrent: '保存当前布局',
        saved: '已保存布局「{name}」',
        saveFailed: '保存布局失败（名称不能为空、超长或数量已达上限）',
        deleted: '已删除布局「{name}」',
        deleteFailed: '删除布局失败',
        noCustom: '还没有自定义布局，保存当前布局后会显示在这里。'
    },
    untitledDraft: {
        title: '保存未命名内容',
        message: '当前内容还没有保存到文件。打开所选文件前，是否先保存这些内容？',
        detail: '选择「保存并打开」会弹出保存位置和文件名；选择「不保存」会清空当前未命名内容。',
        save: '保存并打开',
        discard: '不保存',
        cancel: '取消'
    },
    // 1.5.6：使用指导对话框（应用内搜索由父页面代理实现，见 UsageGuideDialog.vue）。
    // 键名统一 usageGuide.*，单独成块追加在文件末尾，便于并行批次合入与整块搬移。
    usageGuide: {
        loading: '正在加载使用指导…',
        unavailable:
            '使用指导内容不可用：应用内搜索暂不可用，可关闭对话框后重试，或从「帮助 → 使用指导」查看 PDF 版。',
        noIndex: '未能读取使用指导目录：应用内搜索暂不可用，可直接点击页面内的静态目录跳转章节。',
        searchPlaceholder: '搜索标题与正文，Enter 跳转，Esc 清空',
        searchAriaLabel: '搜索使用指导内容',
        searchClear: '清空搜索',
        searchResults: '搜索结果',
        searchEmpty: '没有找到匹配的章节，按 Esc 清空',
        searchMatches: '匹配 {count} 个章节',
        searchMatchesCapped: '匹配 {count} 个章节，仅显示前 {limit} 个'
    },
    // 1.5.7 迁移批次：迁移弹窗（切换传统 → LLM Wiki 时弹出，三处入口统一）。
    // 键名统一 migrationWizard.*，单独成块追加在文件末尾，便于并行批次合入与整块搬移。
    migrationWizard: {
        title: '切换到 LLM Wiki',
        subtitle: '请选择现有文件的迁移方式与范围；迁移会写入操作日志，可随时回滚。',
        loading: '正在扫描可迁移文件…',
        scanFailed: '扫描可迁移文件失败：{error}',
        noFiles: '未检测到可迁移文件，可直接完成初始化。',
        truncated: '文件数量超过扫描上限：本次仅处理已扫描到的文件，可稍后再次迁移继续。',
        stepMigrationMode: '① 迁移方式',
        modeNone: '不迁移',
        modeNoneHint: '现有文件保持原位，仅初始化 raw/ 与 wiki/ 目录。',
        modeCopy: '复制到 raw/',
        modeCopyHint: '原文件保留，raw/ 中生成一份副本；安全、可回滚。',
        modeMove: '移动到 raw/',
        modeMoveHint: '原路径失效（可回滚）；请先阅读顶部警告。',
        moveWarningTitle: '移动到 raw/ 后原路径将失效',
        moveWarningBody: '历史链接、最近文件与收藏可能失效；迁移会写入操作日志，可随时回滚。',
        linkImpactTitle: '迁移后约 {count} 处链接将失效',
        linkImpactHint:
            '迁移后这些引用需要改为 raw/ 路径；自动修复引用将在后续批次提供，本次可先保留原文件或手动修正。',
        linkItem: '{file}:{line} → {target}',
        linkMore: '仅展示前 {limit} 条，共 {total} 处。',
        stepScope: '② 迁移范围',
        scopeHint: '按文件格式选择（显示各格式文件数量与大小）；至少选择一种格式。',
        formatMarkdown: 'Markdown',
        formatImage: '图片',
        formatPdf: 'PDF',
        formatHtml: 'HTML',
        formatText: '其他文本',
        formatCount: '{count} 个 · {size}',
        scopeRequired: '请至少选择一种文件格式。',
        stepCompile: '③ 启动编译',
        compileEnable: '迁移完成后启动编译（生成 wiki/ 页面）',
        aiNotConfiguredTitle: '未检测到已配置的 AI 模型',
        aiNotConfiguredBody:
            '本次可先迁移文件；配置模型后再通过命令面板「AI 编译」生成 wiki/ 页面。',
        aiConfigFailed: '读取 AI 配置失败，已按未配置处理；可稍后配置模型再编译。',
        aiConfigure: '去配置 AI 助手',
        aiConfigureHint: '将关闭本次迁移设置并打开「AI 助手」配置对话框，之后可重新切换。',
        compileUnavailable: '编译将在迁移完成后由批量编译队列执行（由后续批次提供）。',
        stepCompileScope: '④ 编译范围',
        compileScopeAll: '全量编译',
        compileScopeDirectory: '指定目录编译',
        compileScopeBatch: '分批编译',
        compileDirectoryLabel: '目录（工作区相对路径）',
        compileDirectoryPlaceholder: '如 notes/ 或 notes/子目录',
        compileDirectoryInvalid: '目录需为工作区内的相对路径（不能以 / 开头、不能包含 ..）。',
        compileBatchSizeLabel: '每批文件数',
        compileBatchSizeInvalid: '每批数量需为 1–500 的整数。',
        startMigrate: '开始迁移',
        startInit: '完成初始化',
        submitting: '正在迁移并初始化工作区…',
        resultTitle: '迁移完成',
        resultSummary:
            '已迁移 {migrated} 个文件（复制 {copied} / 移动 {moved}），跳过 {skipped}，失败 {failed}。',
        resultSkipped: '跳过明细',
        resultFailed: '失败明细',
        rollback: '回滚迁移',
        rollbackConfirmTitle: '确认回滚本次迁移？',
        rollbackConfirmBody:
            '将把 {move} 个文件移回原位置、删除 {copy} 份复制体；迁移后被修改过的文件会被跳过并逐项报告。',
        rollbackRunning: '正在回滚…',
        rollbackSuccess: '回滚完成：已恢复 {restored} 个文件。',
        rollbackPartial: '回滚部分完成：恢复 {restored} 个，{failed} 个冲突未回滚。',
        viewResult: '查看结果',
        hideResult: '收起结果',
        copyFollowUpTitle: '② 原文件如何处理？',
        copyFollowUpKeep: '保留原文件（推荐）',
        copyFollowUpMove: '将原文件移动到 raw/（升级为移动方案）',
        copyFollowUpDelete: '删除原文件（暂不支持，后续批次提供）',
        copyFollowUpHint:
            '选择「移动到 raw」会先删除本次复制体，再把原文件移动到 raw/；该升级操作可回滚。',
        copyFollowUpMoveConfirm: '确认升级为移动方案',
        copyFollowUpMoveConfirmBody:
            '将删除 raw/ 中本次复制的 {count} 份副本，并把原文件移动到 raw/。',
        copyFollowUpMoving: '正在升级为移动方案…',
        copyFollowUpKeepDone: '已保留原文件，raw/ 中的副本可正常用于编译。',
        copyGuide: '文件已迁移到 raw/；配置模型后可通过命令面板「AI 编译」生成 wiki/ 页面。',
        compileRequestRecorded: '已记录编译选择：{scope}；批量编译队列由后续批次执行。',
        switchFailed: '切换到 LLM Wiki 失败：{error}',
        resultGuide:
            '迁移的文件位于 raw/（只读）；编译生成的 wiki/ 页面可在资源管理器中查看。如需撤销，可按结果页的「回滚迁移」恢复（移动方式），或重新打开弹窗选择复制方式。',
        ipcUnavailable: '当前环境无法访问迁移通道，请重启应用后重试。',
        ipcUnavailableReason: '当前环境无法访问迁移通道：{reason}。请重启应用后重试。',
        ipcUnavailableBridge: '当前环境无法访问迁移通道（preload 桥不可用），请重启应用后重试。',
        unknownError: '未知错误'
    },
    // 1.5.7 菜单可配置化批次 C：设置 → 菜单栏配置（在线 / AI 导航 / GitHub 三个 tab）。
    // 分组/条目的默认名称走 labelKey（menu.* 命名空间）随界面语言变化；用户点「自定义名称」
    // 后改为 label 原文并清掉 labelKey（与主进程 store 的 labelKey ∪ label 规则一致）。
    menuBarConfig: {
        title: '菜单栏配置',
        tabOnline: '在线',
        tabAiNav: 'AI 导航',
        tabGithub: 'GitHub',
        tablistLabel: '菜单类型',
        groupsTitle: '分组',
        itemsTitle: '条目',
        addGroup: '新增分组',
        newGroupDefaultName: '新分组',
        groupNameLabel: '分组名称',
        groupNamePlaceholder: '输入分组名称',
        itemNameLabel: '名称',
        itemNamePlaceholder: '输入条目名称',
        itemUrlLabel: 'URL',
        itemUrlPlaceholder: 'https://example.com',
        itemIdLabel: '动作 ID',
        defaultBadge: '默认',
        defaultNameHint: '默认名称随界面语言自动切换',
        customName: '自定义名称',
        restoreDefaultName: '恢复默认名称',
        addItem: '新增条目',
        enableItem: '启用该条目',
        moveUp: '上移',
        moveDown: '下移',
        rename: '重命名',
        delete: '删除',
        save: '保存',
        reset: '重置为默认',
        reload: '从磁盘重新加载',
        importConfig: '导入',
        exportConfig: '导出',
        openConfigDir: '打开配置文件目录',
        close: '关闭',
        loading: '正在加载菜单配置…',
        githubSingleGroupHint: 'GitHub 菜单只有一个分组，条目在菜单栏中平铺展示。',
        noGroups: '还没有分组，点击「新增分组」创建。',
        emptyGroup: '该分组还没有条目，点击「新增条目」添加。',
        groupsExceeded: '分组数量已达上限（最多 {max} 个）',
        itemsLimit: '条目数量已达上限（最多 {max} 个）',
        groupItemsExceeded: '分组「{name}」的条目数超过上限（{max} 个）',
        totalItemsExceeded: '条目总数超过上限（共 {max} 个）',
        saveSuccess: '已保存，菜单已更新',
        saveFailed: '保存失败：{error}',
        resetSuccess: '已恢复默认菜单配置，菜单已更新',
        resetFailed: '重置失败：{error}',
        reloadSuccess: '已从磁盘重新加载配置',
        reloadFailed: '重新加载失败：{error}',
        importSuccess: '导入成功，菜单已更新',
        importFailed: '导入失败：{error}',
        exportSuccess: '已导出到 {path}',
        exportFailed: '导出失败：{error}',
        openDirSuccess: '已打开配置文件目录',
        openDirFailed: '打开配置文件目录失败：{error}',
        resetConfirmTitle: '重置为默认配置',
        resetConfirmMessage:
            '将把「{menu}」菜单恢复为内置默认配置，当前未保存的修改会丢失。确定重置？',
        deleteGroupConfirmTitle: '删除分组',
        deleteGroupConfirmMessage: '分组「{name}」包含 {count} 个条目，删除后不可恢复。确定删除？',
        confirm: '确定',
        cancelConfirm: '取消',
        validationTitle: '配置校验未通过',
        validationBlocked: '配置校验未通过：{error}',
        groupNameRequired: '分组名称不能为空',
        nameRequired: '名称不能为空',
        nameTooLong: '名称不能超过 {max} 个字符',
        urlRequired: 'URL 不能为空',
        urlInvalid: 'URL 必须以 http:// 或 https:// 开头',
        urlTooLong: 'URL 不能超过 {max} 个字符',
        groupNameDuplicate: '分组名称「{name}」重复',
        itemUrlDuplicate: '同一分组内已存在相同 URL：{url}'
    }
}

export default dialogRenderer

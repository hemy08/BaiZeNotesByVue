/**
 * editorUi 命名空间（中）
 * Markdown 编辑器区 UI 文案：工具栏提示、文档大纲、图表渲染降级提示、快捷插入菜单分类，
 * 以及 1.5.1 新增能力（A2 工作区搜索、A9 命令面板 / Quick Open、A3 文档历史、A4 Markdown
 * 检查、A8 复制增强、A10 大纲过滤）的对话框与操作文案。
 */
export default {
    toolbar: {
        h1: '一级标题',
        h2: '二级标题',
        h3: '三级标题',
        h4: '四级标题',
        h5: '五级标题',
        h6: '六级标题',
        fontFamily: '字体样式',
        fontSize: '字体大小',
        bold: '加粗',
        italic: '倾斜',
        deleteLine: '删除线',
        underline: '下划线',
        quote: '引用',
        superscript: '上标',
        subscript: '下标',
        alignLeft: '左对齐',
        alignCenter: '文字居中',
        alignJustify: '两边对齐',
        alignRight: '右对齐',
        listNumbered: '有序列表',
        listBulleted: '无序列表',
        lineScan: '水平线',
        lineEnter: '段内换行',
        codeLine: '行内代码',
        codeBlock: '代码块',
        mathLine: '行内公式',
        mathBlock: '公式块',
        webLinks: '网站链接',
        taskLists: '任务列表',
        insertImages: '插入图片',
        insertTable: '表格',
        insertEmoji: 'Emoji',
        insertSymbol: '特殊符号',
        insertMermaid: 'mermaid',
        insertPlantuml: 'plantuml'
    },
    monacoOutline: {
        title: '文档大纲',
        lineTitle: '第 {line} 行',
        empty: '未检测到标题（# 开头的行）',
        emptyTitle: '(空标题)',
        filterPlaceholder: '过滤标题'
    },
    editor: {
        ariaLabel: '白泽笔记编辑器'
    },
    render: {
        mermaidFailed: 'Mermaid 图表渲染失败',
        plantumlFailed: 'PlantUML 图表渲染失败',
        errorInfo: '错误信息：',
        plantumlInvalidResult: '主进程返回了无效的 PlantUML 渲染结果',
        plantumlLocalFailed: 'PlantUML 本地渲染失败',
        plantumlTimeout: 'PlantUML 本地渲染超时（{ms}ms）',
        plantumlUnknownError: '未知错误'
    },
    emojiCategories: {
        phone: '手机 📱',
        plant: '植物 💐',
        gesture: '手势 💪',
        daily: '日常 🌂',
        common: '公共 🚮',
        heartShaped: '心形 💖',
        terror: '恐怖 😈',
        expression: '表情 😀',
        people: '人物 👦',
        goods: '物品 🎀',
        marks: '标志 🔶',
        travel: '旅游 🚅',
        animal: '动物 🐶',
        nature: '自然 🌍',
        food: '饮食 🍇',
        stylistics: '文体 ⚽',
        zodiac: '生肖星座',
        timepiece: '钟表 🕛',
        architecture: '建筑 🏠',
        arrow: '箭头 🔝'
    },
    symbolCategories: {
        spcial1: '特殊字符 ☆',
        spcial2: '特殊字符 ◎',
        spcial3: '特殊字符 ◤',
        spcial4: '特殊字符 ❉',
        number1: '数字序号 ①',
        number2: '数字序号 ⑴',
        number3: '数字序号 ⒈',
        number4: '数字序号 Ⅰ',
        number5: '数字序号 ❶㈠',
        math1: '数学运算 ㏒',
        math2: '数学符号 ∰',
        math3: '数学单位 ￡',
        greece: '希腊字母 Ω',
        greeceLow: '希腊字母 ω',
        latin: '拉丁字母 Œ',
        latinLow: '拉丁字母 œ',
        chinesePhonetic: '中文注音',
        chineseUnit: '中文单位',
        chineseCharacters: '中文字符',
        remoteRadical: '偏僻部首',
        tabls1: '制表符 ╬',
        tabls2: '制表符 ┆',
        tabls3: '制表符 ╫'
    },
    /**
     * A8 编辑器右键菜单动作（复制增强）。
     * 源码 `hemy-editor-actions.ts` 的动作 id 固定为 `baize.copyAsMarkdown` / `baize.copyAsHtml`。
     */
    editorActions: {
        copyAsMarkdown: '复制为 Markdown',
        copyAsHtml: '复制为 HTML',
        editTable: '插入/编辑表格'
    },
    /** A2 全工作区搜索 / 替换对话框（`components/search/WorkspaceSearchDialog.vue`） */
    workspaceSearch: {
        title: '全工作区搜索 / 替换',
        placeholder: '输入要搜索的内容',
        search: '搜索',
        caseSensitive: '区分大小写',
        wholeWord: '全字匹配',
        useRegex: '使用正则表达式',
        replacePlaceholder: '输入替换内容',
        replaceAll: '全部替换',
        replaceAllConfirm: '确认替换 {count} 处匹配？该操作会写入磁盘。',
        confirm: '确认替换',
        cancel: '取消',
        resultsLabel: '搜索结果',
        searching: '正在搜索…',
        initialHint: '输入关键词开始搜索工作区中的 Markdown 文件',
        noResults: '未找到匹配项',
        replaceOne: '替换',
        truncated: '匹配结果过多，仅显示前一部分（请缩小搜索范围）',
        close: '关闭',
        resultSummary: '在 {files} 个文件中找到 {matches} 处匹配',
        resultSummaryTruncated: '在 {files} 个文件中找到至少 {matches} 处匹配（结果已截断）',
        replacedSummary: '已完成替换：{count} 处匹配',
        error: {
            noWorkspace: '请先打开工作区文件夹再搜索',
            invalidQuery: '搜索内容无效，请检查输入',
            invalidRegex: '正则表达式无效，请检查语法',
            internal: '搜索失败：内部错误，请稍后重试',
            searchFailed: '搜索失败，请稍后重试',
            invalidInput: '替换参数无效，请检查输入',
            pathDenied: '目标文件不在工作区内，已拒绝替换',
            fileChanged: '文件内容已在磁盘上变化，请重新搜索后再替换',
            writeFailed: '写入文件失败，请检查文件权限',
            noMatch: '未找到可替换的匹配项'
        }
    },
    /** A9 命令面板 / 文件 Quick Open（`components/search/CommandPalette.vue`） */
    commandPalette: {
        placeholder: '输入命令名称或关键词',
        filePlaceholder: '输入文件名，快速打开工作区文件',
        noResults: '没有匹配的命令',
        loading: '正在加载文件列表…',
        noFiles: '工作区中没有可打开的文件',
        hint: '↑↓ 选择，Enter 执行，Esc 关闭',
        fileHint: '↑↓ 选择，Enter 打开文件，Esc 关闭',
        ariaLabel: '命令面板',
        fileAriaLabel: '快速打开文件',
        listLabel: '命令列表',
        fileListLabel: '文件列表',
        executeFailed: '命令执行失败',
        openFileFailed: '打开文件失败，请稍后重试',
        // 1.5.6 P2 批次 C：REQ-10 最近使用分区 / REQ-11 空态相关命令建议
        recentTitle: '最近使用',
        suggestionsTitle: '相关命令',
        suggestionsHint: '没有完全匹配的命令，以下为相近建议（回车执行）',
        suggestionBadge: '建议',
        command: {
            save: '保存',
            openFolder: '打开文件夹',
            openFile: '打开文件',
            // 1.5.7 LLM Wiki L1：初始化工作区（raw/ 与 wiki/）
            initializeLlmWiki: '初始化 LLM Wiki',
            find: '查找',
            replace: '替换',
            gotoLine: '跳转到行',
            outline: '显示/隐藏文章大纲',
            insertTable: '插入 Markdown 表格',
            insertMath: '插入数学公式',
            insertMermaid: '插入 Mermaid 图表',
            // 2026-12-13（用户需求）：并排图片（一行多图特殊格式块）
            insertImageRow: '插入并排图片',
            workspaceSearch: '工作区搜索/替换',
            quickOpen: '快速打开文件',
            showCommandPalette: '显示命令面板',
            frontMatter: '编辑文档属性',
            knowledgeTags: '浏览标签索引',
            knowledgeLinks: '检查缺失/歧义链接',
            knowledgeBacklinks: '查看当前文件反向链接',
            attachments: '附件管理',
            // 1.5.2 E6：日常记录（可选能力 featureDailyNotes，默认关闭）
            dailyNote: '打开今日日记',
            inboxCapture: '新建快速收件箱笔记',
            // 1.5.2 E1：剪贴板剪藏（可选能力 featureClipCapture，默认关闭）
            clipToNote: '剪藏剪贴板为新笔记',
            clipToEditor: '剪藏剪贴板并插入当前笔记',
            // 1.5.2 E3：图片 OCR（可选能力 featureImageOcr，默认关闭；MVP 仅剪贴板截图）
            ocrInsert: '识别剪贴板图片文字并插入当前笔记',
            ocrCopy: '识别剪贴板图片文字并复制到剪贴板',
            // 1.5.7 LLM Wiki L3：AI 编译（raw/ 原始资料 → wiki/ 页面草案 + diff 审批）
            llmIngest: 'AI 编译（raw → wiki）',
            // 1.5.7 LLM Wiki L4：关系图谱 / 嵌入 raw 资料
            openGraph: '打开关系图谱',
            insertRawEmbed: '嵌入 raw 资料',
            // 1.5.8 Wave 4b：LLM Wiki 收尾（断链修复 / 孤儿页面 / raw 受控管理）
            llmWikiFixLinks: 'LLM Wiki：扫描/修复断链',
            llmWikiOrphans: 'LLM Wiki：孤儿页面',
            llmWikiRawManage: 'LLM Wiki：管理 raw 资料'
        },
        category: {
            file: '文件',
            edit: '编辑',
            view: '视图',
            insert: '插入',
            search: '搜索',
            knowledge: '知识库',
            // 1.5.2 E6：日常记录（今日日记 / 快速收件箱）
            capture: '日常记录',
            // 1.5.8 Wave 4a：AI 编辑动作（30 项命令按此分组展示）
            aiEdit: 'AI 编辑'
        }
    },
    /** 1.5.2 E6 今日日记 / 快速收件箱（工具菜单 + 命令面板共用入口与失败提示） */
    dailyEntries: {
        disabledTitle: '功能未开启',
        disabledMessage:
            '「今日日记 / 快速收件箱」当前处于关闭状态，请在「系统设置 → 功能」页签开启「日常记录」后重试。',
        failedTitle: '打开或创建笔记失败',
        failedMessage: '主进程返回了未识别的失败原因，请稍后重试。',
        noWorkspace: '请先打开工作区文件夹，再创建日记或收件箱笔记。',
        invalidKind: '请求类型无效，请通过「工具」菜单或命令面板重试。',
        writeFailed: '写入笔记文件失败，请检查工作区目录权限后重试。',
        invokeFailed: '调用主进程失败：{error}',
        unavailable: '应用 IPC 通道不可用，请重启应用后重试。'
    },
    /** 1.5.2 E1 剪贴板剪藏（工具菜单 + 命令面板共用入口与失败提示） */
    clipCapture: {
        disabledTitle: '功能未开启',
        disabledMessage:
            '「剪贴板剪藏」当前处于关闭状态，请在「系统设置 → 功能」页签开启「剪贴板剪藏」后重试。',
        failedTitle: '剪藏失败',
        emptyClipboard: '剪贴板中没有可剪藏的文本或 HTML 内容，请先复制一段内容后重试。',
        unavailable: '剪贴板接口不可用，请先在编辑器内按 Ctrl+V 粘贴，或重启应用后重试。',
        readFailed:
            '读取剪贴板失败，请检查系统剪贴板权限后重试（也可先在编辑器内按 Ctrl+V 粘贴）。',
        contentTooLarge: '剪贴板内容超过剪藏上限（{max}），请缩小复制范围后重试。',
        noWorkspace: '请先打开工作区文件夹，再剪藏到新笔记。',
        invalidKind: '请求类型无效，请通过「工具」菜单或命令面板重试。',
        writeFailed: '写入剪藏笔记失败，请检查工作区目录权限后重试。',
        failedMessage: '主进程返回了未识别的失败原因，请稍后重试。',
        editorUnavailable: '当前没有可用的编辑器，请先打开一篇笔记后再执行「剪藏并插入当前笔记」。',
        insertFailed: '插入当前笔记失败，请确认编辑器处于可编辑状态后重试。',
        invokeFailed: '调用主进程失败：{error}',
        sourceLine: '剪藏自：{source} · {date}'
    },
    /** 1.5.2 E3 图片 OCR（剪贴板截图识别：命令面板 / 工具菜单共用入口与失败提示） */
    imageOcr: {
        disabledTitle: '功能未开启',
        disabledMessage:
            '「图片文字识别（OCR）」当前处于关闭状态，请在「系统设置 → 功能」页签开启「图片文字识别（OCR）」后重试。',
        failedTitle: '图片文字识别失败',
        noImage: '剪贴板中没有图片，请先截图或复制一张图片后再试。',
        unavailable: '剪贴板接口不可用，请重启应用后重试。',
        readFailed: '读取剪贴板图片失败，请检查系统剪贴板权限后重试（也可先重新截图复制）。',
        tooLarge: '剪贴板图片超过大小上限（{max}），请缩小截图范围后重试。',
        notPng: '剪贴板图片格式不受支持（仅支持 PNG 截图），请重新截图后重试。',
        downloadFailed:
            'OCR 语言包下载失败（首次使用需联网下载约 10 MB），请检查网络后重试；识别在本地进行，图片不会上传。',
        initFailed: 'OCR 语言包损坏，已自动清除缓存；请重试（将重新下载语言包）。',
        recognitionFailed: '图片文字识别失败，请重试；若反复失败可重启应用后再试。',
        engineUnavailable: 'OCR 识别引擎不可用，请重启应用后重试。',
        invalidLanguage: 'OCR 语言设置无效，请检查系统语言设置后重试。',
        failedMessage: '识别失败，请稍后重试。',
        invokeFailed: '调用主进程失败：{error}',
        emptyTitle: '未识别到文字',
        emptyMessage: '截图中未识别到可提取的文字，请确认图片清晰、包含文字后重试。',
        copyFailed: '写入剪贴板失败，请重试。',
        insertFailed: '插入当前笔记失败，请确认编辑器处于可编辑状态后重试。',
        copiedTitle: '已复制到剪贴板',
        copiedMessage: '图片文字识别结果已复制到剪贴板，可直接粘贴到需要的位置。',
        noEditorCopiedMessage:
            '当前没有可插入的编辑器，识别结果已复制到剪贴板，可直接粘贴到需要的位置。',
        sourceLine: '来自图片文字识别'
    },
    /** 1.5.2 E2 PDF 标注与摘录（ShowPdfEditor 标注列表 / 摘录动作共用失败提示） */
    pdfAnnotations: {
        loadFailedTitle: '读取 PDF 标注失败',
        loadFailed: '读取标注文件失败，本次以空白标注打开：{error}',
        saveFailedTitle: '保存 PDF 标注失败',
        saveFailed: '写入标注文件失败，请检查 PDF 所在目录的写入权限后重试：{error}',
        addFailedTitle: '添加标注失败',
        addInvalid: '选中的文本为空或页码无效，请重新选择 PDF 文本后再试。',
        failedMessage: '主进程返回了未识别的失败原因，请稍后重试。',
        invalidPath: 'PDF 路径无效，无法读取或保存标注。',
        invalidExtension: '仅支持为 .pdf 文件保存标注。',
        pathDenied: 'PDF 所在位置不在受信任范围内，无法读写标注。',
        invalidPayload: '标注数据格式无效，已取消保存。',
        tooLarge: '标注数据超过大小上限，已取消保存。',
        readFailed: '读取标注文件失败，请稍后重试。',
        writeFailed: '写入标注文件失败，请稍后重试。',
        invokeFailed: '调用主进程失败：{error}',
        unavailable: '应用 IPC 通道不可用，请重启应用后重试。',
        excerptFailedTitle: '摘录失败',
        excerptInvalid: '当前标注没有可摘录的文本。',
        excerptInsertFailed: '插入当前笔记失败，且复制到剪贴板也失败；请先打开一篇笔记后重试。',
        copiedTitle: '已复制到剪贴板',
        copiedMessage:
            '当前没有可插入的 Markdown 编辑器，摘录内容已复制到剪贴板，可直接粘贴到需要的位置。'
    },
    /** A3 文档历史 / diff / 回滚对话框（`components/Markdown/history/FileHistoryDialog.vue`） */
    fileHistory: {
        title: '文档历史',
        loading: '正在加载历史版本…',
        loadFailed: '加载历史版本失败，请稍后重试',
        noActiveFile: '当前没有打开的文件，保存文件后才会生成历史快照',
        empty: '暂无历史版本（保存文件后自动生成快照，最多保留 20 版/文件）',
        timeColumn: '保存时间',
        sizeColumn: '大小',
        latestBadge: '最新',
        compareTitle: '版本 {time} 与当前内容比对',
        diffTitle: '行级差异',
        noDiff: '该版本与当前编辑内容一致',
        selectHint: '请选择左侧历史版本查看差异',
        tooLarge: '文档过大，无法生成行级 diff',
        gapLines: '… 省略 {count} 行',
        restore: '恢复此版本',
        deleteVersion: '删除此版本',
        restoreConfirm: '确认恢复',
        restoreConfirmMessage:
            '恢复将用该历史版本覆盖编辑器当前内容，未保存的修改会丢失。是否继续？',
        clear: '清空该文件历史',
        clearConfirm: '确认清空',
        clearConfirmMessage: '将清空当前文件的全部历史版本，此操作不可撤销。是否继续？',
        cancel: '取消',
        close: '关闭',
        usage: '历史占用 {used} / {limit}，共 {count} 个版本',
        pathLabel: '文件：{path}'
    },
    /** A4 Markdown 检查 / 一键格式化对话框（`components/Markdown/lint/MarkdownLintDialog.vue`） */
    markdownLint: {
        title: 'Markdown 检查',
        checking: '正在检查…',
        loadFailed: '读取编辑器内容失败，请稍后重试',
        noContent: '当前没有可检查的文档，请先打开或新建 Markdown 文件',
        tooLarge: '文档过大，已跳过检查（超过 512K 字符）',
        noIssues: '未发现 Markdown 规范问题',
        recheck: '重新检查',
        applyFormat: '一键格式化',
        issueListTitle: '问题列表',
        ruleStatsTitle: '规则统计',
        ruleStatsTotal: '共 {total} 项：错误 {errors} / 警告 {warnings}',
        summary: '共 {total} 项：错误 {errors} / 警告 {warnings}，可自动修复 {fixable} 项',
        fixableHint: '可自动修复',
        formatConfirmMessage:
            '将对文档执行安全格式化：修复 {count} 项可自动修复问题（行尾空格、空行、围栏语言），不改标题层级/表格结构。是否继续？',
        formatConfirm: '确认格式化',
        cancel: '取消',
        appliedStatus: '已应用格式化，修复 {count} 项可自动修复问题',
        nochangeStatus: '没有可自动修复的内容（格式化结果与原文一致）',
        savedContentHint: '编辑器未就绪，当前检查基于已保存内容',
        targetEditor: '目标：{path}',
        targetEditorFallback: '当前编辑器',
        close: '关闭',
        rules: {
            headingIncrement: '标题层级跳跃：H{previous} → H{current}（标题应逐级递增）',
            trailingSpaces: '行尾存在多余空格',
            multipleBlanks: '存在连续多个空行（最多允许 1 个空行）',
            blanksAroundHeadings: '标题前后需要空行',
            blanksAroundFences: '代码围栏前后需要空行',
            blanksAroundLists: '列表前后需要空行',
            fencedCodeLanguage: '代码围栏缺少语言标识',
            tableColumnCount: '表格列数与表头不一致（表头 {expected} 列，实际 {actual} 列）',
            tableSeparator: '表格分隔行格式不正确（每列应为 --- / :-- / --: / :-:）'
        }
    },
    /** P0 写作模式（顶部控制条 + 状态栏入口） */
    writingMode: {
        enter: '写作模式',
        exit: '退出写作',
        label: '写作模式',
        typewriter: '打字机',
        focusParagraph: '段落聚焦',
        typography: '排版',
        toolbar: '工具栏',
        preview: '预览',
        goalHint: '今日写作目标与完成情况',
        contentWidth: '正文宽度',
        fontSize: '字号',
        lineHeight: '行高',
        dailyGoal: '每日目标',
        charsUnit: '字',
        today: '今日',
        reset: '恢复默认排版'
    },
    /** P0-8 写作风格/语法检查 */
    writingStyle: {
        title: '写作风格检查',
        checking: '正在检查…',
        loadFailed: '读取编辑器内容失败，请稍后重试',
        noContent: '没有可检查的文档',
        tooLarge: '文档过大（超过 2 MiB），暂不支持风格检查',
        noIssues: '未发现明显的写作风格问题',
        recheck: '重新检查',
        issueListTitle: '问题列表',
        ruleStatsTitle: '规则统计',
        ruleStatsTotal: '共 {total} 项，已启用 {enabled}/{all} 条规则',
        summary: '共 {total} 项：警告 {warnings} / 提示 {infos}',
        truncatedHint: '结果过多，已截断，仅显示前 {count} 项',
        savedContentHint: '编辑器未就绪，当前检查基于已保存内容',
        targetEditor: '目标：{path}',
        targetEditorFallback: '当前编辑器',
        close: '关闭',
        rules: {
            longSentence: '长句共 {count} 字（建议不超过 {limit} 字）',
            longSentenceWords: '长句共 {count} 词（建议不超过 {limit} 词）',
            repeatedWord: '词语连续重复：「{word}」',
            frequentCatchphrase: '高频口头禅：「{phrase}」出现 {count} 次（建议不超过 {limit} 次）',
            fillerWord: '填充词：「{word}」',
            consecutivePunctuation: '连续标点：「{punctuation}」',
            longParagraph: '段落过长：约 {count} 字（建议不超过 {limit} 字）',
            mixedScriptSpacing: '中英混排建议加空格',
            punctuationWidthMix: '全角/半角标点混用'
        },
        ruleLabels: {
            longSentence: '长句',
            repeatedWord: '重复词',
            frequentCatchphrase: '高频口头禅',
            fillerWord: '填充词',
            consecutivePunctuation: '连续标点',
            longParagraph: '超长段落',
            mixedScriptSpacing: '中英混排空格',
            punctuationWidthMix: '全半角标点混用'
        }
    },
    /** A5 Front matter 属性对话框 */
    frontMatter: {
        title: '文档属性',
        loading: '正在读取文档属性…',
        loadFailed: '读取当前文档内容失败，请稍后重试',
        noContent: '没有可编辑的 Markdown 文档',
        retry: '重试',
        target: '目标：{path}',
        targetFallback: '当前编辑器',
        savedContentHint: '编辑器未就绪，当前基于已保存内容',
        presentHint: '已有 front matter 属性；修改后保存到文件头部，正文保持不变',
        absentHint: '没有 front matter；填写后自动在正文前插入',
        scalarPlaceholder: '输入值',
        listPlaceholder: '多个值用逗号分隔',
        customTitle: '自定义属性',
        customEmpty: '没有其他自定义属性',
        remove: '删除属性',
        save: '保存',
        saveFailed: '保存失败，请稍后重试',
        cancel: '取消',
        fields: {
            title: '标题',
            date: '日期',
            tags: '标签',
            status: '状态',
            summary: '摘要',
            aliases: '别名'
        }
    },
    /** B2/B1/B4 知识库查询对话框 */
    knowledge: {
        titleTags: '标签浏览',
        titleLinks: '链接问题',
        titleBacklinks: '反向链接',
        loading: '正在加载工作区索引…',
        loadFailed: '加载工作区索引失败，请稍后重试',
        noWorkspace: '尚未打开工作区，无法查询知识库（请先打开一个文件夹）',
        emptyWorkspace: '工作区中没有可索引的 Markdown / TXT 文件',
        emptyTags: '工作区中还没有任何标签',
        emptyLinks: '没有缺失或歧义的 Wiki 链接',
        noActiveFile: '当前没有打开的文件',
        emptyBacklinks: '当前文件还没有反向链接',
        retry: '重试',
        refresh: '刷新索引',
        refreshing: '正在刷新工作区索引…',
        refreshFailed: '刷新索引失败，以下为上次索引结果',
        openFailed: '打开文件失败，请稍后重试',
        close: '关闭',
        statusMissing: '缺失',
        statusAmbiguous: '歧义',
        summaryTags: '共 {tags} 个标签 / {files} 个文件',
        summaryLinks: '缺失 {missing} 个 / 歧义 {ambiguous} 个',
        summaryBacklinks: '共 {count} 条反向链接',
        targetWorkspace: '工作区：{path}',
        targetWorkspaceUnknown: '工作区索引',
        targetActiveFile: '当前文件：{path}',
        targetNoActiveFile: '当前没有打开的文件',
        tagListLabel: '标签列表',
        tagFilesLabel: '包含该标签的文件',
        linkListLabel: '链接问题列表',
        backlinkListLabel: '反向链接列表'
    },
    /** B5 附件管理对话框 */
    attachments: {
        title: '附件管理',
        loading: '正在加载工作区索引（附件）…',
        loadFailed: '加载工作区索引失败（附件索引），请稍后重试',
        noWorkspace: '尚未打开工作区，无法扫描附件（请先打开一个文件夹）',
        unsupported: '当前索引版本不支持附件信息，请升级或刷新索引',
        empty: '工作区中没有引用任何附件',
        retry: '重试',
        refresh: '刷新索引',
        refreshing: '正在刷新工作区索引…',
        refreshFailed: '刷新索引失败，以下为上次索引结果',
        reveal: '在资源管理器中显示',
        revealFailed: '无法在资源管理器中显示（主进程不可用或路径不受信任）',
        close: '关闭',
        summary: '共 {total} 个附件：缺失 {missing} / 正常 {available}，引用 {references} 处',
        missingSection: '缺失附件',
        missingSectionLabel: '缺失附件列表',
        missingBadge: '缺失',
        availableSection: '正常附件',
        availableSectionLabel: '正常附件列表',
        refCount: '{count} 处引用',
        refToggleLabel: '展开/收起引用来源',
        refListLabel: '引用来源文件',
        targetWorkspace: '工作区：{path}',
        targetWorkspaceUnknown: '工作区索引',
        titleOrphans: '孤儿附件（{count}）',
        orphanSection: '孤儿附件',
        orphanHint:
            '孤儿指工作区中未被任何 Markdown 引用的附件（审计已做保守排除）；移入系统回收站后仍可恢复。',
        auditLoading: '正在审计孤儿附件…',
        auditFailed: '孤儿附件审计失败，请稍后重试',
        auditUnsupported: '当前主进程版本不支持孤儿审计，请更新应用后重试',
        auditTruncated: '审计结果已截断，仅显示部分孤儿附件',
        emptyOrphans: '没有发现孤儿附件',
        retryAudit: '重新审计',
        noWorkspaceOrphans: '尚未打开工作区，无法审计孤儿附件',
        selectAll: '全选',
        selectOrphan: '选择孤儿附件：{path}',
        selectedCount: '已选 {selected} 个 / 共 {total} 个',
        sizeLabel: '大小',
        mtimeLabel: '修改时间',
        trash: '移入回收站',
        trashConfirm: '确认移入回收站',
        trashConfirmMessage: '确认将 {count} 个孤儿附件（共 {size}）移入系统回收站？',
        trashConfirmHint: '主进程会重新校验路径与引用；移入系统回收站后可从系统回收站恢复。',
        trashOperating: '正在移入回收站…',
        trashSuccess: '已将 {count} 个孤儿附件移入系统回收站',
        trashPartial: '已移入回收站 {trashed} 个，失败 {failed} 个',
        trashFailed: '移入回收站失败，请稍后重试',
        trashItemFailed: '{path}：{reason}',
        trashReasonPathDenied: '路径不受信任',
        trashReasonNotFile: '不是普通文件',
        trashReasonStillReferenced: '仍被 Markdown 引用',
        trashReasonTrashFailed: '系统回收站不可用',
        trashReasonLimitExceeded: '超出单次数量或大小上限',
        rename: '重命名',
        renameConfirm: '确认重命名',
        renamePlaceholder: '输入新文件名（不含扩展名）',
        renameInputLabel: '新文件名（不含扩展名）',
        renamePrompt: '重命名：{path}',
        renameNameRequired: '请输入新文件名',
        renameInvalidName: '文件名不合法（不能包含路径分隔符或特殊字符）',
        renameConflict: '目标名称已存在，请换一个名称',
        renamePathDenied: '路径不受信任，无法重命名',
        renameNotFile: '目标不是普通文件，无法重命名',
        renameFailed: '重命名失败，请稍后重试',
        renameSuccess: '已重命名为 {name}，并更新 {files} 个文件 / {replacements} 处引用',
        renameRefUpdateFailed:
            '有 {count} 个来源文件引用更新失败（文件已改名，需手动修复）：{files}',
        cancel: '取消'
    },
    /** B1 Wiki 链接点击/创建对话框 */
    wikiLinkAction: {
        commandOpen: '打开光标处的 Wiki 链接',
        titleAmbiguous: '链接目标不唯一',
        titleMissing: '目标笔记不存在',
        titleBlocked: '无法创建目标笔记',
        titleError: 'Wiki 链接操作失败',
        ambiguousHint: '链接目标不唯一，请选择要打开的笔记：',
        ambiguousEmpty: '目标候选已失效，请刷新索引后重试',
        candidateListLabel: '候选笔记列表',
        missingHint: '目标笔记不存在，是否创建？',
        createNotice: '将创建 {path}',
        createLocation: '保存到：{dir}',
        blockedDirectoryMissing: '目录不存在，请先创建目录：{dir}',
        blockedAlreadyExists: '目标文件已存在：{path}',
        blockedInvalidTarget: '目标路径不合法，无法创建',
        blockedDefault: '无法创建目标笔记',
        noWorkspace: '尚未打开工作区，无法打开 Wiki 链接',
        indexError: '加载工作区索引失败，请稍后重试',
        openFailed: '打开文件失败，请稍后重试',
        createFailed: '创建目标笔记失败，请稍后重试',
        createIpcUnavailable: '主进程不可用，无法创建目标笔记',
        createInvalidPlan: '创建参数不合法，无法创建',
        errorHint: '操作失败，请刷新索引后重试',
        cancel: '取消',
        create: '创建',
        creating: '创建中…',
        close: '关闭'
    },
    /**
     * 1.5.7 LLM Wiki L5：工作台 AI 输入面板。
     * 本批次只交付 UI 骨架，AI 调用经可注入 transport（默认「尚未接入」提示）。
     * 1.5.7 体验微调（用户反馈批次 A4）：工作区模式快速切换提供纯图标快捷入口
     * （A6 起由编辑工具条迁移到菜单栏右侧）；右侧边栏 AI 入口在**两种工作区模式下**
     * 都只负责打开 / 收起 AI 助手（用户反馈：打开 AI 助手不应切换工作区模式；模式切换
     * 只由菜单栏切换按钮 / 设置页下拉完成）。
     */
    llmWikiPanel: {
        ariaLabel: 'AI 输入面板',
        title: 'AI 助手',
        modelLabel: '模型',
        modelSelectHint: '选择本次对话使用的模型',
        modelLoading: '正在读取模型列表…',
        modelUnconfigured: '未配置模型',
        modelUnconfiguredHint: 'AI 助手尚未启用或未配置模型，请在「设置 → AI 助手」中配置后再试',
        modelFallback: '默认模型（配置读取失败）',
        modelLoadFailedHint:
            '读取 AI 模型配置失败，将使用默认模型；可重新打开面板或到设置页检查配置',
        resetWidth: '恢复默认面板宽度',
        splitterLabel: '调整 AI 面板宽度',
        splitterHint: '拖动调整 AI 面板宽度（方向键微调，双击恢复默认宽度）',
        clear: '清空对话',
        contextTitle: '上下文引用',
        contextDocument: '当前文档',
        contextSelection: '选中文本',
        contextEmpty: '暂无上下文引用（打开文档或选中文本后自动引用）',
        emptyTitle: '开始与 AI 对话',
        emptyHint: '输入问题或指令，生成结果可复制或应用到编辑器（应用能力待接入）。',
        userRole: '你',
        assistantRole: 'AI 助手',
        thinking: '正在生成…',
        messageListLabel: 'AI 对话消息列表',
        inputLabel: 'AI 输入框',
        inputPlaceholder: '输入问题或指令（Enter 发送，Shift+Enter 换行）',
        inputHint: 'Enter 发送 / Shift+Enter 换行',
        send: '发送',
        stop: '停止',
        copy: '复制',
        copied: '已复制',
        copyFailed: '复制失败',
        apply: '应用到编辑器',
        applyComingSoon: '结果应用尚未接入（L3 批次提供）',
        notConnected: 'AI 功能尚未接入（L3 批次提供）',
        emptyReply: 'AI 未返回内容，请稍后重试',
        transportError: 'AI 请求失败，请稍后重试',
        aiNotConfigured: 'AI 助手尚未启用或配置不完整，请在「设置 → AI 助手」中完成配置后再试',
        aiUnavailable: '当前环境不可用：无法访问 AI 服务通道',
        aiError: 'AI 请求失败，请稍后重试',
        collapse: '收起 AI 面板',
        expand: '展开 AI 面板',
        // 1.5.7 体验调整（用户需求）：右侧边栏 AI 入口常驻，点击在「打开 / 收起」两态间切换
        // （两种工作区模式语义一致；打开 AI 助手不触发工作区模式切换）
        entryOpen: '打开 AI 助手',
        entryClose: '收起 AI 助手',
        switchToLlmWiki: '切换到 LLM Wiki 模式',
        switchToTraditional: '切换到传统模式',
        // 1.5.7 迁移批次 M3：工作区已初始化过 LLM Wiki 时再次切换 → 不弹迁移问询，直接切换
        switchAlreadyInitializedTitle: '已切换到 LLM Wiki 模式',
        switchAlreadyInitializedMessage:
            '本工作区此前已初始化（raw/ 与 wiki/ 已就绪），无需再次迁移。可随时手动编译：打开命令面板执行「AI 编译」；需要按目录/批量编译时请使用「批量编译」。',
        // 1.5.7 体验优化（减少弹窗）：LLM Wiki → 传统模式切换成功用轻量 Toast 提示（非模态）
        switchToTraditionalSuccess: '已切换回传统模式',
        workspaceModeSwitchFailedTitle: '工作区模式切换失败',
        workspaceModeSwitchFailedMessage:
            '保存工作区模式配置失败：{error}。当前仍保持原模式，请重试。',
        workspaceModeSwitchUnavailable: '当前环境无法读写系统配置，工作区模式未切换',
        workspaceModeSwitchBusy: '正在切换工作区模式，请稍候',
        workspaceModeSwitchInitFailed: '初始化 LLM Wiki 工作区失败，工作区模式未切换',
        workspaceModeSwitchConfigFailed: '保存工作区模式配置失败，工作区模式未切换'
    },
    /**
     * 1.5.8 Wave 1：AI 助手 Agent（工具注册表名称/描述 + 工具调用轨迹 + 循环提示）。
     * 工具元数据唯一真源在 `src/shared/constants/ai/ai-tools.ts`：
     * 工具 id → 本块 `tools.<id>.name` / `tools.<id>.description`（中英必须同键）。
     */
    aiAgent: {
        tools: {
            common: {
                pathDescription: '工作区相对路径（如 wiki/topics/topic.md）；禁止绝对路径与 ..',
                queryDescription: '检索关键词（1~512 字符）',
                limitDescription: '返回条数上限（默认 20，最大 50）',
                writePathDescription:
                    '要写入的 wiki 页面路径（工作区相对路径，必须位于 wiki/ 下，仅 .md/.markdown；raw/ 只读）',
                contentDescription:
                    '要写入的完整内容（Markdown 正文，最多 32768 字符；不会记录到审计日志）'
            },
            search_workspace: {
                name: '搜索工作区',
                description: '在当前工作区内全文检索笔记，返回命中文件、行号与行预览。只读。'
            },
            read_file: {
                name: '读取文件',
                description: '读取工作区内的文本文件内容（只读；仅文本类扩展名）。',
                maxBytesDescription: '最多读取的字节数（默认 65536，最大 2097152）'
            },
            list_dir: {
                name: '列出目录',
                description: '列出工作区内某个目录下的文件与子目录（默认工作区根）。只读。',
                pathDescription: '工作区相对目录（缺省为工作区根）'
            },
            search_wiki: {
                name: '搜索 Wiki',
                description: '在 wiki/ 目录内全文检索页面，返回分页命中结果。只读。'
            },
            read_wiki_page: {
                name: '读取 Wiki 页面',
                description: '读取 wiki/ 内的一个页面（Markdown 原文 + front matter）。只读。'
            },
            read_schema: {
                name: '读取 Wiki 规范',
                description: '读取工作区根目录的 schema.md（LLM Wiki 编写规范）。只读。'
            },
            list_tags: {
                name: '列出标签',
                description: '列出 wiki/ 页面使用到的标签与计数。只读。'
            },
            get_backlinks: {
                name: '查询反链',
                description: '查询某个 wiki 页面的入链（反链）与出链。只读。'
            },
            read_raw: {
                name: '读取原始资料',
                description: '读取 raw/ 下的原始资料文件（只读证据层，不写入）。'
            },
            get_current_document: {
                name: '读取当前文档',
                description: '读取用户当前打开的文档内容与选中文本（来自本次会话上下文）。只读。'
            },
            // 1.5.8 Wave 2：写工具（需用户 diff 审批后生效，仅 wiki/ 下 Markdown）
            write_file: {
                name: '写入 Wiki 页面',
                description:
                    '写入（新建或覆盖）wiki/ 下的一个 Markdown 页面。会先向用户展示 diff 审批，用户同意后才生效；raw/ 永久只读。'
            },
            create_page: {
                name: '创建 Wiki 页面',
                description:
                    '在 wiki/ 下创建一个页面（可带标题）。会先向用户展示 diff 审批，用户同意后才生效。',
                titleDescription:
                    '页面标题（可选；正文没有 front matter 时会自动补 title，最多 200 字符）'
            },
            apply_edit: {
                name: '编辑当前文档片段',
                description:
                    '把当前打开文档中的一段原文替换为新文本（原文片段必须在该文档中唯一出现）。会先向用户展示替换对比审批，应用后可在编辑器中撤销。',
                oldTextDescription:
                    '要被替换的原文精确片段（最多 4096 字符；必须在当前文档中唯一出现）',
                newTextDescription: '替换后的新文本（最多 32768 字符）'
            },
            insert_generated: {
                name: '插入生成内容',
                description:
                    '把生成的表格 / Mermaid 图 / 摘要插入当前文档（末尾或光标处），或追加到 wiki/ 页面末尾。会先向用户展示审批预览。',
                targetDescription:
                    '插入目标：current-document（当前文档）或 wiki/ 下的工作区相对路径（追加到页面末尾）',
                positionDescription: '插入位置：end（文档末尾，默认）或 cursor（光标处）'
            },
            // 1.5.8 Wave 2：执行类工具（需用户确认后在可见终端执行）
            run_terminal_command: {
                name: '执行终端命令',
                description:
                    '在用户可见的终端面板中执行一条命令（会先向用户展示命令原文并确认；主进程不执行命令）。',
                commandDescription:
                    '要执行的单条命令（最多 2048 字符；在用户当前终端会话中执行，输出回传）'
            }
        },
        trace: {
            title: '工具调用轨迹',
            running: '调用中…',
            done: '完成',
            failed: '失败',
            stopped: '已停止',
            rejected: '已拒绝',
            approvalBadge: '待审批',
            confirmBadge: '需确认',
            step: '第 {step} 步',
            arguments: '参数',
            result: '结果',
            duration: '{ms} 毫秒',
            empty: '本次对话暂无工具调用',
            expand: '展开详情',
            collapse: '收起详情'
        },
        notice: {
            stepLimit: '已达到单次任务最多 {max} 步上限，本次任务已停止',
            timeout: '任务超时（{seconds} 秒），已停止',
            canceled: '已停止本次任务',
            duplicate: '检测到重复调用同一工具且参数相同（超过 {max} 次），已停止',
            fallback: '当前模型不支持工具调用，已降级为普通对话',
            /** 1.5.8 Wave 3：建议模式（REQ-AG-06） */
            fallbackMode:
                '当前模型不支持原生工具调用，已使用「建议-确认」模式（每轮最多 1 个工具，需你确认后执行）。',
            fallbackRoundsLimit: '建议模式最多 {max} 轮，本次任务已停止'
        },
        /**
         * 1.5.8 Wave 2：审批矩阵文案（写工具 diff 审批 / 执行类命令确认）。
         * 审批框「应用 / 拒绝」与「执行 / 取消」的结果经 tool 消息回填模型。
         */
        approval: {
            writeTitle: 'AI 请求写入',
            execTitle: 'AI 请求执行命令',
            toolLabel: '工具',
            targetLabel: '目标',
            currentDocument: '当前文档',
            newBadge: '新建',
            updateBadge: '覆盖',
            sizeHint: '内容大小：{chars} 字符',
            diffLabel: '行级改动',
            replaceLabel: '原文片段 → 新文本',
            insertLabel: '将插入以下内容',
            positionEnd: '文档末尾',
            positionCursor: '光标处',
            expandDiff: '展开 diff',
            collapseDiff: '收起 diff',
            additions: '+{count} 行',
            deletions: '-{count} 行',
            diffTruncated: '（diff 已截断，另有 {count} 行未展示）',
            diffEmpty: '没有可展示的行级改动',
            apply: '应用',
            reject: '拒绝',
            execute: '执行',
            cancel: '取消',
            writeNote: '仅在你确认后才会应用；拒绝不会修改任何内容。',
            editorHint: '该操作在编辑器中执行，应用后可随时撤销（Ctrl+Z）。',
            execRisk: '命令将在终端执行，请确认可信。',
            commandLabel: '命令原文',
            /** 回填模型：用户拒绝写操作 */
            rejectedResult: '用户拒绝执行该工具调用，未做任何修改。',
            /** 回填模型：用户取消执行类命令 */
            execCanceled: '用户取消了命令执行，命令未运行。',
            /** 审批回调缺失（非面板环境） */
            unavailable: '当前界面无法发起写操作审批，已取消本次写入。',
            /** 命令确认回调缺失 */
            execUnavailable: '当前界面无法发起命令执行确认，命令未执行。',
            /** 编辑器执行器缺失 */
            editorUnavailable: '编辑器不可用（未打开文档或编辑器未就绪），未做任何修改。',
            /** 终端执行器缺失 */
            terminalUnavailable: '终端不可用（无法打开终端面板），命令未执行。',
            /** 编辑器执行：原文片段未找到 */
            oldTextNotFound: '要替换的原文片段未在当前文档中找到，未做任何修改。',
            /** 编辑器执行：原文片段出现多次 */
            oldTextAmbiguous: '原文片段在当前文档中出现多次，请提供更长的唯一片段后重试。',
            /** 编辑器执行：目标不是当前文档 */
            targetNotCurrentDocument: 'apply_edit 只支持当前打开的文档，未做任何修改。',
            /** 编辑器执行：入参不完整 */
            invalidEditPayload: '替换参数不完整（path/oldText 不能为空）。',
            /** 编辑器执行：插入内容为空 */
            invalidInsertPayload: '插入内容不能为空。',
            /** 编辑器执行：不支持的工具 */
            unsupportedEditorTool: '工具「{toolId}」不支持在编辑器中执行。',
            /** 执行命令长度非法 */
            invalidCommand: '命令不能为空且长度不超过 {max} 个字符。'
        },
        /**
         * 1.5.8 Wave 3：插件工具执行桥（REQ-AG-07）——P0 15 项纯计算工具的名称/描述与
         * 入参描述（模型工具描述与轨迹 UI 共用；key 由 `plugin-tool-runner.ts` 元数据引用）。
         */
        pluginTools: {
            common: {
                textDescription: '要处理的文本内容',
                delimiterDescription: 'CSV 分隔符（单个字符，缺省逗号）',
                hasHeaderDescription: '首行是否为表头（缺省 true）',
                orderDescription: '排序方向：asc 升序（缺省）/ desc 降序',
                uniqueDescription: '是否去重（缺省 false，保留首次出现的行）',
                caseSensitiveDescription: '是否区分大小写（缺省 true）',
                trimDescription: '是否先去除每行首尾空白（缺省 false）',
                urlSafeDescription: '是否使用 URL 安全 Base64（- 与 _ 替代 + 与 /）',
                separatorDescription: '十六进制字节分隔方式：none 无分隔（缺省）/ space 空格',
                valueDescription: '要转换的时间戳（Unix 秒或毫秒）或日期文本',
                unitOptionalDescription: '单位：s 秒 / ms 毫秒（缺省按数值长度自动判断）',
                formatDescription: '输出格式：iso ISO 字符串（缺省）/ local 本地时间',
                countDescription: '生成数量（1~50，缺省 1）',
                uppercaseDescription: '是否输出大写（缺省 false）',
                bracesDescription: '是否用大括号包裹（缺省 false）',
                numericValueDescription: '待转换的数值（可带负号）',
                fromBaseDescription: '源进制（2~36，缺省 10）',
                toBaseDescription: '目标进制（2~36，缺省 16）',
                patternDescription: '正则表达式（不含首尾斜杠）',
                regexInputDescription: '用于匹配/替换的输入文本',
                flagsDescription: '正则标志（g/i/m/s/u/y，缺省 g）',
                replacementDescription: '替换文本（支持 $1 等捕获组引用；replace 模式使用）'
            },
            jsonFormat: {
                name: 'JSON 格式化',
                description: '格式化（2 空格缩进）、压缩或校验 JSON 文本；解析失败会给出错误位置',
                modeDescription: '模式：format 格式化（缺省）/ minify 压缩 / validate 仅校验'
            },
            sqlFormat: {
                name: 'SQL 格式化',
                description: 'SQL 关键字大写并按主要子句换行缩进（简单格式化，不改变语义）',
                modeDescription: '模式：format 格式化（缺省）/ uppercase 仅关键字大写'
            },
            csvToHtml: {
                name: 'CSV 转 HTML 表格',
                description: '把 CSV 文本转换为 HTML 表格（支持引号包裹与 HTML 转义）'
            },
            textFullwidth: {
                name: '全角/半角转换',
                description: '文本全角与半角互换（ASCII 可见字符与空格）',
                modeDescription: '模式：to-fullwidth 转全角（缺省）/ to-halfwidth 转半角'
            },
            textCase: {
                name: '文本大小写转换',
                description: '文本大写/小写/单词首字母大写/句首字母大写',
                modeDescription:
                    '模式：upper 大写（缺省）/ lower 小写 / title 单词首字母 / sentence 句首字母'
            },
            lineSort: {
                name: '行排序去重',
                description: '按行排序与去重，支持升降序、大小写敏感与行首尾空白处理'
            },
            urlEncode: {
                name: 'URL 编码解码',
                description: 'URL 百分号编码或解码（encodeURIComponent / encodeURI）',
                modeDescription: '模式：encode 编码（缺省）/ decode 解码',
                componentDescription: '是否按 URI 组件编码（缺省 true；false 使用 encodeURI）'
            },
            base64: {
                name: 'Base64 编解码',
                description: 'UTF-8 文本与 Base64 互转，支持 URL 安全字母表',
                modeDescription: '模式：encode 编码（缺省）/ decode 解码'
            },
            hex: {
                name: '文本 Hex 编解码',
                description: 'UTF-8 文本与十六进制互转（编码可空格分隔）',
                modeDescription: '模式：encode 编码（缺省）/ decode 解码'
            },
            timestamp: {
                name: '时间戳转换',
                description: 'Unix 时间戳与日期文本互转（ISO / 本地时间）',
                directionDescription:
                    '方向：to-date 时间戳转日期（缺省）/ to-timestamp 日期转时间戳'
            },
            hash: {
                name: '哈希计算',
                description: '计算文本的 MD5 / SHA-1 / SHA-256 摘要（主进程 Node crypto 执行）',
                algorithmDescription: '算法：md5 / sha1 / sha256（缺省 sha256）',
                encodingDescription: '输出编码：hex 十六进制（缺省）/ base64'
            },
            uuid: {
                name: 'UUID 生成',
                description: '生成 UUID v4（1~50 个，可大写/大括号包裹）'
            },
            radix: {
                name: '进制转换',
                description: '任意进制（2~36）整数转换，支持大整数（BigInt 语义）'
            },
            textStats: {
                name: '文本统计',
                description: '统计字符数、行数、词数、中文字符数、字节数与最长行长度（JSON 输出）'
            },
            regexTest: {
                name: '正则测试',
                description: '正则匹配测试 / 提取匹配项 / 文本替换',
                modeDescription: '模式：test 测试（缺省）/ match 提取匹配 / replace 替换'
            }
        },
        /**
         * 1.5.8 Wave 3：P1 插件文件工具（渲染层执行桥）的模型描述与审批展示文案。
         */
        pluginFile: {
            common: {
                pathDescription: '输入文件路径（工作区相对路径）',
                outputPathDescription: '输出文件路径（工作区相对路径；raw/ 禁止写入）',
                passphraseDescription: '加密/解密口令（审批框只显示掩码，不写入日志）',
                imageFormatDescription: '输出图片格式：png / jpeg / webp',
                qualityDescription: '输出质量 0.05~1（jpeg/webp 生效，缺省 0.82）',
                maxWidthDescription: '最大宽度（像素；缺省 1280，0 = 不缩放）',
                pdfMaxPagesDescription: '最多提取页数（1~200；缺省 50）',
                dataBase64Description: '文件内容（Base64；文件桥内部使用）'
            },
            encrypt: {
                name: '加密文本文件',
                description: '用口令（AES-GCM + PBKDF2）加密工作区内文本文件并写出加密文件',
                passphraseDescription: '加密口令（不会写入日志）'
            },
            decrypt: {
                name: '解密文本文件',
                description: '用口令解密白泽加密文件并写出明文文件',
                passphraseDescription: '解密口令（不会写入日志）'
            },
            imageCompress: {
                name: '图片压缩',
                description: '按最大宽度与质量压缩工作区内图片（jpeg/webp 有损，png 仅缩放）'
            },
            imageConvert: {
                name: '图片格式转换',
                description: '把工作区内图片转换为 png / jpeg / webp 格式'
            },
            /** 1.5.8 Wave 4b：PDF 文本提取（只读、不写盘；结果截断 8 KB 回填模型） */
            pdfExtract: {
                name: 'PDF 文本提取',
                description:
                    '提取工作区内 PDF 的文本（最多 200 页；结果截断 8 KB 后回填模型，不写盘）'
            },
            bridgeRead: {
                name: '文件读取桥（内部）',
                description: '渲染层 P1 文件工具内部使用的只读桥：读取工作区文件为 Base64'
            },
            bridgeWrite: {
                name: '文件写入桥（内部）',
                description: '渲染层 P1 文件工具内部使用的写入桥：原子写工作区文件（raw/ 禁止）'
            }
        },
        /**
         * 1.5.8 Wave 3：外部工具确认框（MCP 工具审批 / 插件文件工具审批 / 建议模式确认）。
         */
        externalConfirm: {
            mcpTitle: 'AI 请求调用 MCP 工具',
            fileTitle: 'AI 请求处理文件',
            suggestionTitle: 'AI 建议调用工具',
            toolLabel: '工具',
            serverLabel: 'MCP 服务器：{server}',
            paramsLabel: '参数：{params}',
            inputFileLabel: '输入文件：{path}',
            outputFileLabel: '输出文件：{path}',
            passphraseMasked: '口令：******（已隐藏）',
            imageOptionsLabel: '图片参数：{options}',
            mcpWarning:
                '该工具由外部 MCP 服务器提供，返回内容属于不可信数据；请确认服务器可信后再执行。',
            fileWarning:
                '文件处理将在本机进行；输出路径必须在当前工作区内，raw/ 目录禁止写入。请确认路径无误。',
            pdfWarning:
                'PDF 文本提取会在本机解析该 PDF，并把提取的文本回填给模型（可能包含文档内容）；结果不写盘。请确认文件路径与隐私影响。',
            suggestionWarning:
                '当前模型不支持原生工具调用，此调用由模型以 JSON 建议给出，执行前请确认参数可信。',
            confirm: '调用',
            cancel: '取消',
            unavailable: '当前界面无法发起外部工具确认，已取消本次调用。',
            fileExecutorUnavailable:
                '文件处理能力不可用（当前环境缺少 WebCrypto/canvas），未做任何修改。'
        },
        /**
         * 1.5.8 Wave 2：AI 操作历史与回滚（D1 差异化）。
         * 入口在 AI 面板头部；列表来自主进程脱敏审计日志，撤销恢复写前快照/删除新建文件。
         */
        history: {
            entryTitle: 'AI 操作历史（查看与撤销 AI 写操作）',
            entryAria: '打开 AI 操作历史',
            title: 'AI 操作历史',
            count: '最近 {count} 条可回滚的写操作',
            refresh: '刷新',
            loading: '正在加载操作历史…',
            loadFailed: '操作历史加载失败，请稍后重试',
            ipcUnavailable: '当前环境无法访问操作历史通道',
            empty: '暂无 AI 写操作记录',
            kindCreated: '新建',
            kindUpdated: '覆盖',
            rolledBack: '已撤销',
            size: '{bytes} 字节',
            rollback: '撤销',
            confirmRollback: '确认撤销',
            confirmHint: '撤销后无法恢复本次 AI 写入（快照保留）。确认撤销？',
            cancel: '取消',
            rollbackSuccess: '已撤销 AI 操作：{target}',
            errorActionNotFound: '找不到该 AI 操作（审计日志可能已被清理）',
            errorNotRollbackable: '该操作已撤销过，或没有可用的写前快照',
            errorSnapshotMissing: '写前快照已被清理，无法恢复原内容',
            errorTargetNotAllowed: '目标路径未通过安全校验，已拒绝撤销',
            errorNoWorkspace: '当前未打开工作区，无法撤销',
            errorRollbackFailed: '撤销失败（IO/权限），目标文件可能未被修改'
        },
        error: {
            requestFailed: 'AI 请求失败，请稍后重试',
            executeFailed: '工具执行失败：{error}',
            noContent: 'AI 未返回内容，请稍后重试',
            /** 1.5.8 Wave 3：建议模式解析到不存在的工具（回填模型，不中断） */
            fallbackToolMissing: '工具「{tool}」不存在或当前不可用，请从工具清单中选择其它工具。'
        }
    },
    /**
     * 1.5.7 终端工具（阶段 B）：工作区右侧终端面板（与 AI 助手面板同布局）。
     * 入口在工作区右侧边栏（传统模式与 LLM Wiki 模式都可用）；面板宽度可拖动/键盘微调/
     * 双击复位，收起后回到右侧边栏入口；运行目录固定为当前打开的工作区根（主进程解析，
     * 渲染层不传路径），默认 shell 为系统命令提示符。
     */
    terminalPanel: {
        ariaLabel: '终端面板',
        title: '终端',
        entryTitle: '打开终端（运行目录为当前工作区目录）',
        entryAriaLabel: '打开终端',
        // 1.5.7 体验调整（用户需求）：右侧边栏终端入口常驻，点击在「打开 / 收起」两态间切换
        // （收起只隐藏面板，运行中的终端会话保持；再次点击入口恢复显示）
        entryCloseTitle: '收起终端（会话保持运行，可再次打开）',
        entryClose: '收起终端',
        cwdLabel: '目录',
        shellLabel: 'Shell',
        splitterLabel: '调整终端面板宽度',
        splitterHint: '拖动调整终端面板宽度（方向键微调，双击恢复默认宽度）',
        cwdPending: '读取中…',
        shellPending: '读取中…',
        loading: '正在启动终端…',
        restarting: '正在重启终端…',
        createFailed: '终端启动失败：{error}',
        createFailedUnknown: '未知原因，请稍后重试',
        ipcUnavailable: '当前环境无法访问主进程，终端不可用',
        retry: '重试',
        restart: '重新启动终端',
        restartProcess: '重启进程',
        clear: '清屏',
        copy: '复制选中内容',
        paste: '粘贴',
        collapse: '收起终端面板',
        copied: '已复制',
        copyEmpty: '终端中没有选中的内容',
        copyFailed: '复制失败',
        pasteFailed: '粘贴失败：无法读取剪贴板',
        exited: '进程已退出（代码 {code}）',
        exitedUnknown: '进程已退出（退出码未知）'
    },
    /**
     * 1.5.7 体验修正（用户反馈批次 A6）：「编辑 / 预览 / 编辑+预览」三态视图切换按钮
     * （位于菜单栏右侧，A6 起从编辑工具条迁移）。传统模式与 LLM Wiki 模式共用（状态真源为
     * workspace-layout 的 currentWorkspaceLayout.viewMode，与视图菜单 F9/F10/F11 同步）；
     * title 同时说明当前视图与点击后的目标视图。
     */
    workspaceModeSwitch: {
        traditional: '传统工作区',
        llmWiki: 'LLM Wiki'
    },
    viewModeToggle: {
        title: '{current}；点击{next}',
        currentEdit: '当前：仅编辑',
        currentPreview: '当前：仅预览',
        currentEditPreview: '当前：编辑 + 预览',
        switchToEdit: '切换到仅编辑',
        switchToPreview: '切换到仅预览',
        switchToEditPreview: '切换到编辑 + 预览'
    },
    /**
     * 1.5.7 LLM Wiki L3：AI 编译 diff 审批 UI（Markdown/llm-ingest-diff.vue）。
     * 独立区块追加在 L5 llmWikiPanel 之后，避免与 L5 的 AI 面板词条互相影响。
     */
    llmIngest: {
        title: 'AI 编译审批',
        loading: '正在编译原始资料并生成草案…',
        preparing: '准备中…',
        sourceLabel: '原始资料',
        targetLabel: '目标页面',
        newBadge: '新建页面',
        updateBadge: '更新既有页面',
        diffLabel: '草案与目标文件的差异',
        addCount: '新增 {count} 行',
        delCount: '删除 {count} 行',
        truncated: '差异过大，仅展示前 {count} 行；应用后将写入完整草案内容。',
        empty: '草案内容为空，无法审批。',
        apply: '确认应用',
        applying: '正在写入…',
        cancel: '取消',
        applied: '已写入 {path}',
        applyFailed: '写入失败：{error}',
        loadFailed: 'AI 编译失败：{error}',
        notConfiguredHint: '请先在「系统设置 → 功能 → AI 助手」中启用 AI 助手并完成配置。',
        noWorkspaceHint: '请先打开一个 LLM Wiki 工作区并初始化 raw/ 与 wiki/ 目录。',
        ipcUnavailable: '主进程不可用，无法执行 AI 编译，请重启应用后重试。',
        close: '关闭',
        retry: '重试'
    },
    /**
     * 1.5.7 迁移批次 M2：批量编译对话框（components/llm-wiki/batch/BatchCompileDialog.vue）。
     * 覆盖准备摘要 / 远程模型隐私提示 / 增量模式 / 进度与队列控制 / 逐批 diff 审批 /
     * 人工修改冲突（跳过·覆盖·手动确认）/ 完成汇总与失败重试。
     */
    batchCompile: {
        title: '批量编译（raw → wiki）',
        subtitle:
            '按所选范围编译 raw/ 资料：逐批生成 wiki 草案，经 diff 审批后写入；取消后已应用内容不回滚、未应用内容不写盘。',
        preparing: '正在准备编译队列…',
        blockedTitle: '无法开始批量编译',
        blockedNotConfigured:
            'AI 助手未启用或未配置可用模型，无法编译。请先在「系统设置 → 功能 → AI 助手」中启用并添加模型。',
        blockedConfigReadFailed:
            '读取 AI 配置失败，无法确认编译可用性。请稍后重试，或检查「系统设置 → 功能 → AI 助手」。',
        blockedWorkspace:
            '当前工作区尚未初始化 raw/ 目录，无法批量编译。请先执行「初始化 LLM Wiki」。',
        blockedNoFiles:
            '所选范围内没有可编译的原始资料（仅支持 Markdown / 文本），请调整编译范围后重试。',
        blockedLoadFailed: '读取工作区目录树失败：{error}',
        blockedDetail: '详细信息：{detail}',
        blockedRetry: '重试',
        openAiConfig: '去配置 AI 助手',
        unknownError: '未知错误',
        scopeLabel: '编译范围',
        scopeAll: '全量编译',
        scopeDirectory: '指定目录：{directory}',
        scopeBatch: '分批编译（每批 {size} 个）',
        degraded: '编译范围参数不完整，本次已按「全量编译」处理。',
        fileCountLabel: '待编译文件',
        fileCount: '共 {count} 个文件',
        aiModelLabel: '本次使用的模型',
        aiModelUnknown: '未获取到默认模型',
        remoteTitle: '远程模型隐私提示',
        remoteBody:
            '本次编译会把 raw/ 资料内容发送到配置的远程模型服务（{model}）。请确认资料中不包含不希望外发的敏感信息。',
        remoteContinue: '我已知晓，继续编译',
        remoteLocalHint:
            '提示：AI.INGEST 固定使用默认模型，当前批次无法按文件切换模型；如需避免外发，请先在「系统设置 → 功能 → AI 助手」中把默认模型切换为本地模型，再重新打开批量编译。',
        incrementalTitle: '编译模式',
        incrementalLabel: '增量编译：仅编译新增或内容变化的文件（推荐）',
        incrementalHint:
            '已有编译记录且 wiki 页面未被修改的文件会直接跳过，不重复调用模型；页面被人工修改时会先提示冲突。',
        previewSkip: '预计跳过 {count} 个已编译且未被修改的文件',
        previewConflict: '{count} 个目标页面需要人工确认（人工修改或缺少编译记录）',
        // 1.5.8 Wave 4b（REQ-WIKI-02）：源指纹增量编译摘要
        previewIncremental: '增量：{skip} 个跳过 / {compile} 个待编译',
        previewSourceUnchanged: '跳过依据：raw 源文件未变化 + wiki 页面未被人工修改',
        previewSourceChanged: '{count} 个文件的 raw 源已变化，将重新编译',
        previewFingerprintMissing:
            '{count} 个文件的编译记录缺少源指纹（旧记录），本次会重新编译一次',
        previewForceAll: '强制全量重编译：忽略源指纹与编译记录，所有目标重新生成',
        summaryIncrementalSkipped: '增量跳过 {count}（源未变化且页面未修改）',
        recompileAllLabel: '重新编译全部文件',
        recompileAllHint:
            '忽略已有编译记录，所有目标文件重新生成草案并审批（更慢、消耗更多模型调用）。',
        start: '开始编译',
        cancel: '取消',
        cancelRun: '取消编译',
        pause: '暂停',
        pausePending: '将在当前文件完成后暂停',
        pausedHint: '已暂停（当前文件已完成；未应用的草案不会写盘）',
        resume: '继续',
        progressLabel: '批量编译进度',
        progress: '已处理 {processed}/{total}',
        batchProgress: '第 {current}/{total} 批',
        currentFile: '当前文件：{path}',
        none: '无',
        statusPending: '待处理',
        statusSkipped: '已跳过（增量）',
        statusGenerating: '生成中',
        statusWaiting: '待审批',
        statusApplying: '写入中',
        statusApplied: '已写入',
        statusSkippedManual: '已跳过',
        statusConflictSkipped: '冲突跳过',
        statusFailed: '失败',
        statusCanceled: '已取消',
        approvalTitle: '审批本批草案',
        approvalCount: '待审批 {count} 项',
        approvalListLabel: '待审批草案列表',
        approvalSelectHint: '选择列表中的文件查看 diff，逐项应用或跳过；全部处理完后进入下一批。',
        conflictBadge: '冲突',
        conflictTitle: '检测到人工修改冲突',
        conflictManualEdit: '目标页面在上次 AI 编译后被人工修改，直接应用会覆盖人工内容。',
        conflictManualCreate:
            '目标页面存在但没有 AI 编译记录（人工创建或旧版本产物），直接应用会覆盖现有内容。',
        conflictSourceMismatch:
            '目标页面的来源记录与本次原始资料不一致，直接应用可能覆盖其他资料的编译结果。',
        conflictUnverified: '目标页面读取失败，无法确认是否被人工修改。',
        conflictSkip: '跳过该文件',
        conflictOverwrite: '仍要覆盖',
        conflictReviewHint: '也可以查看下方 diff 后点击「应用本项」手动确认覆盖。',
        applyItem: '应用本项',
        applying: '正在写入…',
        skipItem: '跳过本项',
        applyFailed: '写入失败：{error}',
        summaryTitle: '批量编译完成',
        summaryApplied: '已写入 {count}',
        summarySkipped: '跳过 {count}',
        summaryConflictSkipped: '冲突跳过 {count}',
        summaryFailed: '失败 {count}',
        summaryCanceled: '取消 {count}',
        canceledTitle: '批量编译已取消',
        canceledHint: '已应用的内容不会回滚，未应用的草案不会写盘。',
        failedListTitle: '失败清单（可单项重试）',
        skippedListTitle: '跳过清单',
        retry: '重试',
        retrying: '重试中…',
        restartAll: '重新编译全部',
        openWikiHome: '打开编译结果',
        openWikiHomeEmpty: '暂无可打开的 wiki 页面',
        openWikiHomeFailed: '打开 wiki 页面失败，请稍后在资源管理器中打开。',
        ipcUnavailable: '主进程不可用，无法执行批量编译，请重启应用后重试。',
        noWorkspace: '尚未打开工作区，无法批量编译。',
        invalidTree: '工作区目录树数据无效，请刷新后重试。',
        treeTimeout: '读取工作区目录树超时，请稍后重试。',
        invalidIngestResult: 'AI 编译返回结果不完整，请稍后重试。',
        invalidApplyResult: '写入结果不完整，请稍后重试。',
        close: '关闭'
    },
    /**
     * 1.5.7 LLM Wiki L4：关系图谱对话框（components/Graph/GraphDialog.vue）。
     * 独立区块追加在 L3 llmIngest 之后，不与既有知识库/AI 面板词条互相影响。
     */
    graphDialog: {
        title: '关系图谱',
        menuLabel: '关系图谱',
        filterLabel: '范围',
        filterAll: '全部文件',
        filterWiki: '仅 Wiki 页面',
        summary: '共 {files} 个文件 · {edges} 条关系',
        summaryFiltered: '展示 {shown}/{total} 个文件 · {edges} 条关系',
        truncated:
            '节点/关系过多，已按链接数量截断展示（{shownNodes}/{totalNodes} 个节点，省略 {omittedEdges} 条关系）；可切换「仅 Wiki 页面」缩小范围。',
        loading: '正在加载工作区索引并计算图谱…',
        noWorkspace: '尚未打开工作区，无法生成关系图谱（请先打开一个文件夹）',
        emptyWorkspace: '工作区中没有可索引的 Markdown / TXT 文件',
        emptyWiki: '当前工作区没有 wiki/ 目录下的页面（可切换到「全部文件」查看）',
        emptyGraph: '当前范围没有可展示的文件节点',
        emptyLinks: '当前工作区还没有可解析的 Wiki 链接关系（在笔记中使用 [[页面名]] 建立链接）',
        loadFailed: '加载工作区索引失败，请稍后重试',
        retry: '重试',
        refresh: '刷新索引',
        refreshing: '正在刷新工作区索引…',
        refreshFailed: '刷新索引失败，以下为上次索引结果',
        openFailed: '打开文件失败，请稍后重试',
        opened: '已打开：{title}',
        close: '关闭',
        canvasLabel: '关系图谱画布：拖拽平移，滚轮缩放，点击节点打开文件',
        panelLabel: '图谱关系说明',
        edgePanelTitle: '链接关系',
        edgeSource: '来源',
        edgeTarget: '目标',
        edgeOccurrenceCount: '出现次数',
        edgeOccurrenceListLabel: '链接出现位置列表',
        nodePanelTitle: '节点信息',
        nodeDegree: '连接数：{count}',
        nodeTags: '标签',
        legendTitle: '操作说明',
        legendPan: '拖拽空白处平移画布',
        legendZoom: '滚轮或右上角按钮缩放',
        legendNodeClick: '点击节点打开对应文件',
        legendEdge: '悬停或点击连线查看关系明细',
        legendWikiFilter: '切换「仅 Wiki 页面」只看 wiki/ 下的页面',
        zoomGroupLabel: '图谱缩放',
        zoomIn: '放大',
        zoomOut: '缩小',
        zoomReset: '复位缩放'
    },
    /**
     * 1.5.7 LLM Wiki L4：嵌入 raw/ 资料对话框（components/Markdown/embed/EmbedDialog.vue）。
     * 文件清单来自既有目录树 IPC 事件，预览复用 FILE.READ_HTML，插入复用 A8 插入链路。
     */
    embedDialog: {
        title: '嵌入 raw 资料',
        workspace: '工作区：{path}',
        workspaceUnknown: '工作区目录树',
        summary: '共 {count} 个可嵌入文件',
        loading: '正在读取工作区目录树…',
        timeout: '读取工作区目录树超时（可能尚未打开工作区），请先打开工作区后重试',
        ipcUnavailable: '主进程不可用，无法读取目录树，请重启应用后重试',
        invalidTree: '工作区目录树数据无效，请刷新后重试',
        loadFailed: '读取工作区目录树失败，请稍后重试',
        retry: '重试',
        noWorkspace: '尚未打开工作区，无法读取 raw/ 资料（请先打开一个文件夹）',
        emptyRaw: '当前工作区尚未初始化 raw/ 目录，请先执行「初始化 LLM Wiki」',
        emptyFiles: 'raw/ 目录中暂无可嵌入文件（支持 Markdown / 文本 / 图片 / PDF / HTML）',
        listLabel: 'raw/ 文件列表',
        previewTitle: '只读预览',
        previewEmpty: '请选择左侧文件查看只读预览',
        previewLoading: '正在读取文件内容…',
        previewFailed: '读取文件内容失败，请稍后重试',
        previewTruncated: '文件内容较长，仅展示前 {count} 个字符',
        previewOther: '该类型文件不支持内联预览，可直接插入引用链接',
        activeFile: '插入位置：{path}',
        noActiveFileHint: '尚未打开文件：请先打开一篇 wiki/ 页面再插入引用',
        noActiveFile: '请先打开一篇 wiki/ 页面，再插入 raw/ 资料引用',
        differentDrive: 'raw/ 文件与当前文件不在同一磁盘，无法生成相对路径引用',
        editorUnavailable: '当前没有可插入的编辑器，请先打开并聚焦一篇笔记',
        insert: '插入到编辑器',
        inserted: '已插入 Markdown 引用到当前编辑器',
        insertFailed: '插入失败，请确认编辑器处于可编辑状态后重试',
        copy: '复制 Markdown',
        copied: '已复制',
        copyFailed: '复制失败，请检查系统剪贴板权限',
        kindText: '文本',
        kindImage: '图片',
        kindOther: '其他',
        kindTextBadge: '文',
        kindImageBadge: '图',
        kindOtherBadge: '他',
        refresh: '刷新列表',
        close: '关闭'
    },
    /**
     * 1.5.8 Wave 4a：AI 原生编辑（REQ-AI-EDIT-01/02/03）。
     *
     * 30 项动作元数据唯一真源在 `src/shared/constants/ai/ai-edit-actions.ts`：
     * - `categories.*` 与 `actions.<id>.name/description` 由动作注册表的 nameKey/descriptionKey
     *   动态解析（本词典只提供文案，不复制动作清单）；
     * - 右键菜单分组 / 命令面板「AI 编辑」命令 / diff 预览对话框 / 状态与校验提示共用。
     */
    aiEdit: {
        /** Monaco 原生右键菜单入口项 + 对话框标题前缀 */
        menuTitle: 'AI 编辑',
        categories: {
            rewrite: '改写',
            translate: '翻译',
            structure: '结构',
            generate: '生成',
            analyze: '分析'
        },
        actions: {
            rewrite: {
                name: '改写',
                description: '重写为更清晰的表达，保留原意与 Markdown 结构'
            },
            polish: {
                name: '润色',
                description: '优化语法与用词，使文字更自然流畅'
            },
            proofread: {
                name: '纠错',
                description: '修正错别字、标点与语法错误'
            },
            condense: {
                name: '缩写',
                description: '压缩为更简洁的表达，保留关键要点'
            },
            expand: {
                name: '扩写',
                description: '补充细节与例子，使内容更完整'
            },
            tone: {
                name: '语气调整',
                description: '调整为正式、专业的中文书面语气'
            },
            'remove-redundancy': {
                name: '去重精简',
                description: '删除重复与冗余表述，保留有效信息'
            },
            'translate-en': {
                name: '翻译为英文',
                description: '翻译为英文并保留 Markdown 结构'
            },
            'translate-zh': {
                name: '翻译为中文',
                description: '翻译为简体中文并保留 Markdown 结构'
            },
            bilingual: {
                name: '双语对照',
                description: '按段落生成中英双语对照'
            },
            glossary: {
                name: '术语表提取',
                description: '抽取术语并生成建议译法表格'
            },
            table: {
                name: '转表格',
                description: '把文本内容转换为 Markdown 表格'
            },
            flowchart: {
                name: '转 Mermaid 流程图',
                description: '把流程/步骤转换为 Mermaid 流程图'
            },
            'sequence-mindmap': {
                name: '转时序图/思维导图',
                description: '把交互或层级关系转换为 Mermaid 图'
            },
            'list-todo': {
                name: '转列表/待办',
                description: '把文本整理为列表或任务清单'
            },
            'code-block': {
                name: '转代码块',
                description: '推断语言并用带语言标识的代码围栏包裹'
            },
            'format-snippet': {
                name: '格式化片段',
                description: '规范化 JSON/YAML/XML/SQL 等片段格式'
            },
            'front-matter': {
                name: '生成 front matter',
                description: '为当前笔记生成 YAML front matter'
            },
            summary: {
                name: '摘要',
                description: '生成总述与要点摘要，可插入到页首'
            },
            title: {
                name: '标题生成',
                description: '为内容生成候选标题'
            },
            outline: {
                name: '大纲生成',
                description: '生成分层大纲与每节要点'
            },
            'continue-writing': {
                name: '续写',
                description: '基于已有上下文继续写作'
            },
            'qa-pairs': {
                name: '问答对生成',
                description: '生成知识卡片问答对'
            },
            'table-data': {
                name: '表格数据生成',
                description: '根据描述生成表格数据'
            },
            keywords: {
                name: '提取关键词/标签',
                description: '建议关键词与标签集合'
            },
            todos: {
                name: '提取待办事项',
                description: '从正文提取可执行待办清单'
            },
            'reading-outline': {
                name: '阅读笔记提纲',
                description: '生成结构化阅读笔记提纲'
            },
            critique: {
                name: '批判性审阅',
                description: '指出逻辑漏洞、事实存疑与改进建议'
            },
            backlinks: {
                name: '双链建议',
                description: '建议可建立的双向链接'
            },
            'style-check': {
                name: '写作风格检查',
                description: '基于写作规则给出问题与改写建议'
            }
        },
        /** diff 预览 / 应用 / 校验失败对话框（AiEditDiffDialog.vue） */
        dialog: {
            title: 'AI 编辑：{action}',
            genericTitle: 'AI 编辑',
            actionLabel: '动作',
            inputSelection: '选中文本（{chars} 字符）',
            inputDocument: '整篇文档（{chars} 字符）',
            attempt: '第 {attempt}/{max} 次生成',
            inputTruncated: '输入内容过长，已截断为前 {chars} 个字符',
            outputTruncated: '生成结果过长，已截断',
            generating: '正在生成…',
            generatingHint: '长文本动作可能需要较长时间，可随时取消',
            replaceSelection: '应用方式：替换选中文本',
            insertAtStart: '应用方式：插入到文档开头（front matter 之后）',
            insertAtEnd: '应用方式：插入到文档末尾',
            applyHint: '应用后可在编辑器中撤销（Ctrl+Z）；取消不会修改文档。',
            invalidHint: '可以重试让模型重新生成，或取消（不会修改文档）。',
            applying: '正在应用修改…',
            cancel: '取消',
            retry: '重试',
            apply: '应用',
            close: '关闭',
            success: '已应用 AI 编辑（可用 Ctrl+Z 撤销）'
        },
        /** 执行链路状态提示（无模型 / raw 只读 / 空输入 / 超时 / 取消 / 失败等） */
        status: {
            busy: '已有 AI 编辑动作进行中，请稍候再试',
            rawReadonly: 'raw/ 原始资料为只读，禁止 AI 编辑；请编辑 wiki/ 下的页面。',
            noModel: '尚未配置可用的 AI 模型，请先在「设置 → AI 助手」中添加并启用模型。',
            openAiSettings: '前往 AI 设置',
            noSelection: '该动作需要先选中文本，请选择要处理的段落。',
            inputEmpty: '没有可处理的内容：请先选中文本，或打开一篇包含内容的笔记。',
            editorUnavailable: '当前编辑器不可用，无法应用修改。',
            timeout: 'AI 请求超时，请重试或稍后再试。',
            canceled: '已取消 AI 编辑。',
            requestFailed: 'AI 请求失败：{error}',
            unknownAction: '未知的 AI 编辑动作。',
            retryLimit: '已达到最大重试次数，请稍后再试。',
            invalidInput: 'AI 编辑参数无效。',
            oldTextNotFound: '原文已发生变化，无法定位要替换的片段（未修改文档）。',
            oldTextAmbiguous: '原文片段在文档中不唯一，为避免误改已取消（未修改文档）。'
        },
        /** 输出通用校验器提示（4 类校验失败） */
        validation: {
            empty: '模型返回为空，请重试。',
            markdownFence: 'Markdown 代码围栏不配对，结果可能不完整，请重试。',
            tableInvalid: '未识别到合法的 Markdown 表格（需要表头行、分隔行且至少 2 列），请重试。',
            mermaidInvalid:
                '未识别到合法的 Mermaid 图（首行需为 graph/flowchart/sequenceDiagram/mindmap 等图类型关键字），请重试。',
            yamlInvalid: '未识别到合法的 YAML front matter（需要 --- 包裹的键值对），请重试。'
        }
    },
    /**
     * 1.5.8 Wave 4b：LLM Wiki 维护对话框（断链修复 / 孤儿页面清理 / raw 受控管理）。
     * 入口：命令面板 3 条命令 + 迁移结果页「修复断链」；所有写操作均二次确认、可回滚。
     */
    llmWikiMaintenance: {
        title: 'LLM Wiki 维护',
        tabsLabel: '维护功能',
        tabLinks: '断链修复',
        tabOrphans: '孤儿页面',
        tabRaw: 'raw 管理',
        close: '关闭',
        refresh: '刷新',
        retry: '重试',
        loading: '正在读取…',
        unknownError: '未知错误',
        ipcUnavailable: '主进程不可用，请重启应用后重试。',
        noWorkspace: '尚未打开工作区，请先打开一个 LLM Wiki 工作区。',
        linksTitle: '断链修复（只写 wiki/，raw/ 永不修改）',
        linksDescription:
            '扫描 wiki/ 页面中目标已失效的链接，并按 raw/ 副本或 wiki/ 页面反查建议目标；预览确认后批量原子改写，写前自动快照、可回滚。',
        linksScan: '扫描断链',
        linksRescan: '重新扫描',
        linksPreviewSummary: '共 {total} 条断链；以下是可自动修复的明细（最多 {limit} 条）',
        linksEmpty: '未发现可自动修复的断链。',
        linksFileHeader: '文件',
        linksTargetHeader: '链接',
        linksOldHeader: '旧目标',
        linksNewHeader: '新目标',
        linksZoneRaw: 'raw',
        linksZoneWiki: 'wiki',
        linksApply: '应用修复',
        linksApplying: '正在写入…',
        linksApplyConfirm:
            '确认批量修复 {links} 条断链？将修改 {files} 个 wiki/ 页面（写前自动快照，可回滚）。',
        linksApplyConfirmBtn: '确认修复',
        linksApplied: '已修复 {files} 个页面、{links} 条链接（日志：{logId}）',
        linksApplyFailed: '修复失败：{error}',
        linksRollback: '回滚最近修复',
        linksRollingBack: '正在回滚…',
        linksRollbackConfirm: '确认回滚最近一次断链修复？将把相关 wiki/ 页面恢复为写前内容。',
        linksRollbackConfirmBtn: '确认回滚',
        linksRolledBack: '已恢复 {count} 个页面',
        linksRollbackFailed: '回滚失败：{error}',
        linksResultPartial: '{failed} 个页面失败：',
        orphansTitle: '孤儿页面清理（raw 来源已删除）',
        orphansDescription:
            '扫描 wiki/ 页面 front matter 的 source 字段，列出 raw 来源已不存在的页面；归档/删除均移动到工作区内独立目录（wiki/.archive、wiki/.trash），可回滚。',
        orphansScan: '扫描孤儿页面',
        orphansRescan: '重新扫描',
        orphansEmpty: '未发现孤儿页面。',
        orphansSummary: '共 {total} 个孤儿页面',
        orphansPageHeader: 'wiki 页面',
        orphansSourceHeader: '已删除来源',
        orphansSelect: '选择',
        orphansArchive: '归档',
        orphansDelete: '删除',
        orphansArchiving: '正在归档…',
        orphansDeleting: '正在删除…',
        orphansConfirmArchive: '确认归档选中的 {count} 个孤儿页面到 wiki/.archive/？',
        orphansConfirmDelete:
            '确认删除选中的 {count} 个孤儿页面到 wiki/.trash/？删除后可通过「回滚」恢复。',
        orphansConfirmBtn: '确认',
        orphansCancelBtn: '取消',
        orphansArchived: '已归档 {count} 个页面到 {destination}',
        orphansDeleted: '已删除 {count} 个页面到 {destination}',
        orphansCleanFailed: '清理失败：{error}',
        orphansRollback: '回滚最近清理',
        orphansRollbackConfirm:
            '确认回滚最近一次孤儿清理？将把页面移回原位置（原位置被占用时跳过）。',
        orphansRolledBack: '已恢复 {count} 个页面',
        orphansRollbackFailed: '回滚失败：{error}',
        rawTitle: 'raw 受控管理（唯一受控写入口；普通编辑通道仍只读）',
        rawDescription:
            '列出 raw/ 资料文件；重命名/删除/归档仅移动文件，不修改文件内容。删除进入 raw/.trash/，归档进入 raw/.archive/，均可回滚最近一次操作。',
        rawScan: '刷新列表',
        rawEmpty: 'raw/ 中没有文件。',
        rawSummary: '共 {count} 个文件',
        rawTruncated: '文件过多，仅显示前 {count} 个。',
        rawNameHeader: '文件名',
        rawSizeHeader: '大小',
        rawTimeHeader: '修改时间',
        rawRename: '重命名',
        rawRenameHint:
            '仅修改文件名（同目录），不会更新页面中的引用；改名后引用可能失效，请手动检查。',
        rawRenameInput: '新文件名',
        rawRenameConfirmBtn: '确认重命名',
        rawCancel: '取消',
        rawRenameSuccess: '已重命名：{path}',
        rawRenameFailed: '重命名失败：{error}',
        rawDelete: '删除',
        rawArchive: '归档',
        rawDeleting: '正在删除…',
        rawArchiving: '正在归档…',
        rawConfirmDelete: '确认把「{name}」移入 raw/.trash/？可通过「回滚最近操作」恢复。',
        rawConfirmArchive: '确认把「{name}」归档到 raw/.archive/？可通过「回滚最近操作」恢复。',
        rawConfirmBtn: '确认',
        rawDeleteSuccess: '已移入回收目录：{path}',
        rawArchiveSuccess: '已归档：{path}',
        rawManageFailed: 'raw 操作失败：{error}',
        rawRollback: '回滚最近操作',
        rawRollbackConfirm: '确认回滚最近一次 raw 操作？将把文件移回原位置。',
        rawRolledBack: '已恢复：{path}',
        rawRollbackFailed: '回滚失败：{error}'
    }
}

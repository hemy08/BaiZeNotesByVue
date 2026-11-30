/**
 * menu namespace (en)
 *
 * Shell menu entries: top-level groups and all menu item labels.
 * Menu data files store only labelKey; MenuBar.vue resolves them via t(labelKey).
 */
export default {
    // Accessible name of the menubar itself (visual upgrade P1-B2; consumed by
    // MenuBar.vue aria-label only, never rendered as visible copy)
    menubar: {
        label: 'Menu bar'
    },
    file: {
        label: 'File',
        new: 'New',
        openFile: 'Open File',
        openFolder: 'Open Folder',
        // 1.5.7 LLM Wiki L1: File → Initialize LLM Wiki (creates workspace raw/ and wiki/, idempotent)
        initializeLlmWiki: 'Initialize LLM Wiki',
        // File menu → recent files/folders (submenu injected dynamically when opened,
        // max 20 each; shows a disabled recentEmpty placeholder when the list is empty)
        recentFiles: 'Recent Files',
        recentFolders: 'Recent Folders',
        recentEmpty: '(No recent items)',
        import: {
            label: 'Import from File',
            word: 'Import from Word',
            html: 'Import from HTML',
            json: 'Import from JSON',
            yaml: 'Import from YAML',
            xml: 'Import from XML',
            text: 'Import from Text File'
        },
        export: {
            label: 'Export to File',
            word: 'Export as Word',
            json: 'Export as JSON',
            xml: 'Export as XML',
            yaml: 'Export as YAML',
            html: 'Export as HTML (self-contained)',
            pdf: 'Export as PDF',
            epub: 'Export as EPUB',
            slides: 'Export as Slides (HTML)'
        },
        printPreview: 'Print Preview',
        print: 'Print',
        saveAs: 'Save As',
        reload: 'Reload from Disk',
        relaunch: 'Restart Application',
        exit: 'Exit'
    },
    edit: {
        label: 'Edit',
        goLine: 'Go to Line',
        find: 'Find',
        replace: 'Replace',
        workspaceSearch: 'Search in Workspace',
        commandPalette: 'Command Palette',
        quickOpen: 'Quick Open File',
        documentHistory: 'Document History…',
        markdownLint: 'Markdown Lint/Format…',
        writingStyleCheck: 'Writing Style Check…',
        frontMatter: 'Document Properties…',
        knowledge: 'Knowledge Base',
        knowledgeTags: 'Tag Index…',
        knowledgeLinks: 'Link Check…',
        knowledgeBacklinks: 'Backlinks…',
        attachments: 'Attachment Manager…'
    },
    view: {
        label: 'View',
        editMode: 'Edit Mode',
        previewMode: 'Preview Mode',
        editPreviewMode: 'Edit/Preview Mode',
        devTools: 'Developer Tools',
        toggleResourceManager: 'Show/Hide Explorer',
        toggleLineNumber: 'Show/Hide Line Numbers',
        toggleWhitespace: 'Show/Hide Whitespace',
        toggleOutline: 'Show/Hide Outline',
        writingMode: 'Writing Mode',
        layoutProfiles: 'Layout Configurations…',
        fold: {
            label: 'Collapse/Expand Headings',
            foldLabel: 'Collapse Headings',
            expandLabel: 'Expand Headings',
            allFold: 'Collapse All',
            allExpand: 'Expand All',
            level1: 'Heading 1',
            level2: 'Heading 2',
            level3: 'Heading 3',
            level4: 'Heading 4',
            level5: 'Heading 5',
            level6: 'Heading 6'
        }
    },
    coding: {
        label: 'Encoding',
        reopen: 'Reopen with Encoding...',
        convert: 'Convert Encoding...',
        utf8: 'UTF-8',
        utf16le: 'UTF-16LE',
        utf16be: 'UTF-16BE',
        gbk: 'GBK (Simplified Chinese)',
        gb2312: 'GB2312 (Simplified Chinese)',
        gb18030: 'GB18030 (Simplified Chinese)',
        big5: 'Big5 (Traditional Chinese)',
        big5hkscs: 'Big5-HKSCS (Traditional Chinese)',
        hex: 'Hexadecimal',
        warning: 'Note: do not edit garbled files directly.'
    },
    insert: {
        label: 'Insert',
        specialText: 'Special Text',
        math: 'Math Formula',
        mdTable: 'Markdown Table',
        webLink: 'Web Link',
        writing: 'Writing Templates',
        textBlock: 'Text Blocks',
        fromFile: 'From File',
        material: {
            label: 'Material',
            admonition: 'Admonition',
            // mkdocs-material syntax insert entries (15 items, keys mirror menu-config.ts
            // Material submenu and menu-actions.ts MATERIAL_SYNTAX_FEATURE_IDS)
            collapsible: 'Collapsible admonition',
            taskList: 'Task list',
            highlight: 'Highlight',
            insertDelete: 'Insert/Delete',
            supSub: 'Superscript/Subscript',
            keys: 'Keyboard keys',
            attrList: 'Attribute list',
            footnote: 'Footnote',
            definitionList: 'Definition list',
            gridCards: 'Grid cards',
            codeBlock: 'Enhanced code block',
            icon: 'Material icons',
            blocks: 'Block syntax (///)',
            snippet: 'Snippets',
            tabLink: 'Tab deep link'
        },
        mermaid: {
            label: 'Mermaid',
            part1: 'Mermaid Part 1',
            part2: 'Mermaid Part 2'
        },
        plantuml: {
            label: 'PlantUML',
            part1: 'PlantUML Part 1',
            part2: 'PlantUML Part 2'
        }
    },
    setting: {
        label: 'Settings',
        system: 'System Settings',
        // 1.5.7 Settings menu reorganization (plan B): the Appearance tab is removed from
        // System Settings; app theme + editor theme + interface style/density + fonts are
        // merged into the standalone Appearance & Theme dialog.
        appearanceTheme: 'Appearance & Theme',
        editor: 'Editor Settings',
        // 1.5.7 Settings menu reorganization: Quick Links / Menu Bar Config moved into
        // an "Interface Customization" submenu.
        interfaceCustomize: 'Interface Customization',
        quickLink: 'Quick Link Settings',
        // 1.5.7 Configurable menu batch C: visual configuration entry for the Online /
        // AI Navigation / GitHub menus (renderer-only dialog).
        menuBarConfig: 'Menu Bar Configuration',
        // 1.5.7 Settings menu reorganization: "AI Assistant" renamed to "AI Settings"
        // (the configuration dialog title is synced).
        aiSettings: 'AI Settings',
        // 1.5.7 Settings menu reorganization: new "About" entry (version / updates / license)
        about: 'About'
    },
    tools: {
        label: 'Tools',
        mermaid: 'Mermaid Diagram',
        katex: 'Formula Editor',
        table: 'Spreadsheet',
        images: 'Image Creation',
        // 1.5.2 E6: daily entries (optional feature featureDailyNotes, off by default)
        dailyNote: 'Daily Note',
        inboxCapture: 'Quick Inbox',
        // 1.5.2 E1: clipboard capture (optional feature featureClipCapture, off by default)
        clipToNote: 'Clip to Note',
        clipToEditor: 'Clip into Current Note',
        // 1.5.2 E3: image OCR (optional feature featureImageOcr, off by default; MVP clipboard screenshots)
        imageOcrInsert: 'Recognize Clipboard Image Text and Insert',
        imageOcrCopy: 'Recognize Clipboard Image Text and Copy',
        drawing: {
            label: 'Drawing Tools',
            mermaid: 'Mermaid Drawing',
            plantuml: 'PlantUML Drawing'
        }
    },
    plugins: {
        label: 'Plugins',
        // 1.5.6: first Plugins-menu item "Plugin Search" (opens the panel search entry view)
        search: 'Plugin Search',
        group: {
            languageKeywords: 'Language Syntax Keyword Reference',
            encrypt: 'Encryption Plugins',
            converters: 'Converters',
            codec: 'Codec Conversion',
            formatConvert: 'Format Converters',
            caseConvert: 'Case Conversion',
            formatTools: 'Formatters',
            textConvert: 'Text Conversion',
            miscTools: 'Common Tools',
            network: 'Network Calculators',
            addressConverter: 'Address Converters',
            parsers: 'Parsers',
            cheatSheets: 'Common Reference Tables',
            cheatSheet1: 'Reference Tables 1',
            dataCommand: 'Data and Command Tables',
            science: 'Scientific Symbol Tables'
        },
        encrypt: {
            uuids: 'UUIDs Generator',
            ulid: 'ULID Generator',
            tokenGenerator: 'Token Generator',
            hashText: 'Hash Text',
            encryptDecrypt: 'Encrypt/Decrypt Text',
            cryptoEncryptDecrypt: 'Crypto Encrypt/Decrypt Text',
            hmac: 'HMAC Generator',
            rsa: 'RSA Key Pair Generator'
        },
        net: {
            ipv4SubnetCalculator: 'IPv4 Subnet Calculator',
            // FE-17：网络对照表工具菜单项（task-23 补齐）
            httpStatusCodes: 'HTTP Status Code Table',
            subnetMaskMapTable: 'Subnet Mask Table',
            regexTester: 'Regex tester'
        },
        codec: {
            base64Codec: 'Base64 Encode/Decode',
            urlCodec: 'URL Encode/Decode',
            htmlCodec: 'HTML Entity Encode/Decode',
            unicode: 'Unicode & Chinese Converter',
            imageBase64: 'Image to Base64'
        },
        convert: {
            colorConvert: 'Color Converter',
            unitConvert: 'Unit Converter',
            rmbCase: 'RMB Uppercase',
            timestampConvert: 'Timestamp Converter',
            baseConvert: 'Base Converter'
        },
        misc: {
            randomGenerator: 'Random Generator',
            calculator: 'Calculator',
            pdfPreview: 'PDF Preview'
        },
        text: {
            chineseText: 'Chinese text tool',
            wordCount: 'Word count',
            textDiff: 'Text diff'
        },
        format: {
            jsonTool: 'JSON tool',
            xmlFormatter: 'XML formatter'
        },
        info: {
            asciiTable: 'ASCII Table',
            fileExtensionTable: 'File Extension Table',
            greeceLetterTable: 'Greek Letter Reference',
            htmlEntityTable: 'HTML Entity Table',
            mathSymbolTable: 'Math Symbol Table',
            physicalConstantTable: 'Physical Constant Table',
            // FE-17：常用对照表工具菜单项（task-23 补齐）
            numericCaseTable: 'Numeric Case Table',
            normalFontStyleTable: 'Normal Font Styles'
        }
    },
    online: {
        label: 'Online',
        // 1.5.7：按用途域重构为 6 组（旧 cainiao / w3school / encode / ide group 键随重构删除）
        group: {
            docs: 'Document Tools',
            dev: 'Developer Tools',
            editor: 'Online Editors',
            station: 'Toolbox Sites',
            team: 'Teams & Resources',
            cloud: 'Cloud & Deployment'
        },
        // 文档处理（PDF / 图片 / 格式转换）：docsmall 起 6 个为 1.5.7 新增站点（品牌名不翻译）
        docs: {
            docsmall: 'docsmall',
            ilovepdf: 'iLovePDF',
            smallpdf: 'Smallpdf',
            pdf24: 'PDF24',
            tinypng: 'TinyPNG',
            cloudconvert: 'CloudConvert',
            officeTools: 'Cainiao Online Office Tools',
            tableGenerator: 'Cainiao Online Table Generator'
        },
        // 开发工具（编码 / JSON / 校验 / 格式化 / 转换）
        dev: {
            bejson: 'BeJson JSON Toolbox',
            sojson: 'SoJSON Online Parser',
            jsonCn: 'JSON.cn',
            regex101: 'Regex101',
            encodingConverter: 'Online URL Encode/Decode',
            sqlFormatter: 'SQL Formatter',
            csvToHtml: 'CSV to HTML',
            fullwidthHalfwidth: 'Full-width/Half-width Converter',
            jwtDecoder: 'JWT Online Decoder',
            linuxCrontab: 'Linux Crontab',
            imageFormatConverter: 'Image Format Converter',
            prettyQrcode: 'Beautiful QR Code Generator',
            qrcodeDecoderBox3: 'QR Code Decoder',
            qrcodeGenerator: 'Online QR Code Generator',
            qrcodeDecoder: 'Online QR Code Decoder'
        },
        // 在线编辑器（图表 / 公式 / 代码）
        editor: {
            latexEditor: 'LaTeX Formula Editor',
            mermaidEditor: 'Mermaid Live Editor',
            planttextEditor: 'PlantText Editor',
            plantumlServer: 'PlantUML Web Server',
            mindmapTool: 'Online Mind Map Tool',
            diagramsTool: 'Online Flowchart Drawing',
            svgEditor: 'Cainiao SVG Image Editor',
            drawTool: 'Cainiao Drawing Tool',
            html: 'HTML',
            python: 'Python',
            c: 'C',
            go: 'Go',
            excalidraw: 'Excalidraw',
            drawio: 'draw.io',
            codesandbox: 'CodeSandbox'
        },
        // 综合工具站
        station: {
            cainiaoTools: 'Cainiao Tools',
            w3cschoolTools: 'W3CSchool Tools',
            baibaoxiang: 'Baibaoxiang Toolbox',
            toolfk: 'ToolFK',
            tool67: '67tool Instant Tools',
            toollu: 'ToolLu Online Tools',
            chuiziTools: 'ToolHelper Online Tools'
        },
        // 团队与资源
        team: {
            taobaoFed: 'Taobao FED Team',
            tmallFe: 'Tmall Frontend',
            aliNodejs: 'Alibaba Node.js Performance Platform',
            baiduFex: 'Baidu FEX',
            // 1.5.7 新增：京东凹凸实验室
            aotu: 'JDC Aotu Lab'
        },
        // 云与部署
        cloud: {
            aliyun: 'Alibaba Cloud',
            tencent: 'Tencent Cloud',
            huawei: 'Huawei Cloud',
            tianyi: 'Tianyi Cloud',
            jinshan: 'Kingsoft Cloud',
            // 1.5.7 新增：百度智能云 / 火山引擎
            baiduCloud: 'Baidu AI Cloud',
            volcengine: 'Volcengine'
        }
    },
    ai: {
        label: 'AI Navigation',
        group: {
            hot: 'Popular AI',
            coding: 'AI Coding',
            image: 'AI Image',
            writing: 'AI Writing',
            office: 'AI Office',
            media: 'AI Media',
            agent: 'AI Agents',
            model: 'AI Models & Leaderboards',
            more: 'More AI Tools'
        },
        // Popular AI (mainstream as of 2026)
        hot: {
            chatgpt: 'ChatGPT',
            deepseek: 'DeepSeek',
            doubao: 'Doubao',
            kimi: 'Kimi',
            tongyi: 'Qwen (Tongyi)',
            wenxin: 'ERNIE Bot (Wenxin)',
            yuanbao: 'Tencent Yuanbao',
            claude: 'Claude',
            gemini: 'Gemini',
            grok: 'Grok',
            copilot: 'Microsoft Copilot',
            perplexity: 'Perplexity',
            chatglm: 'Zhipu ChatGLM',
            tiangong: 'Tiangong AI'
        },
        // AI Coding
        coding: {
            cursor: 'Cursor',
            trae: 'TRAE',
            qoder: 'Qoder',
            githubCopilot: 'GitHub Copilot',
            opencode: 'OpenCode',
            googleAiStudio: 'Google AI Studio',
            codingPlan: 'ByteDance Coding Plan',
            zcode: 'ZCode',
            deepseekHarness: 'DeepSeek Harness'
        },
        // AI Image
        image: {
            midjourney: 'Midjourney',
            stableDiffusion: 'Stable Diffusion',
            leonardo: 'Leonardo',
            adobeFirefly: 'Adobe Firefly',
            runway: 'Runway',
            canva: 'Canva',
            figma: 'Figma',
            removeBg: 'RemoveBG',
            clipdrop: 'Clipdrop',
            civitai: 'Civitai'
        },
        // AI Writing
        writing: {
            notionAi: 'Notion AI',
            grammarly: 'Grammarly',
            quillbot: 'QuillBot',
            gamma: 'Gamma',
            notebooklm: 'NotebookLM',
            metaso: 'Metaso AI Search',
            poe: 'Poe'
        },
        // AI Office
        office: {
            miro: 'Miro',
            imaCopilot: 'ima copilot',
            manus: 'Manus'
        },
        // AI Media
        media: {
            suno: 'Suno',
            elevenlabs: 'ElevenLabs',
            veed: 'VEED',
            reccloud: 'RecCloud',
            turboscribe: 'TurboScribe',
            genmo: 'Genmo',
            kling: 'Kling AI',
            hailuo: 'Hailuo AI'
        },
        // AI Agents
        agent: {
            openclaw: 'OpenClaw',
            kimiclaw: 'KimiClaw',
            autoclaw: 'AutoClaw',
            maxclaw: 'MaxClaw',
            arkclaw: 'ArkClaw',
            easyclaw: 'EasyClaw',
            qoderwork: 'QoderWork',
            miaoda: 'Baidu Miaoda',
            agentSkills: 'Agent Skills Directory',
            skillhubQq: 'Tencent SkillHub'
        },
        // AI Models & Leaderboards
        model: {
            huggingFace: 'Hugging Face',
            openrouter: 'OpenRouter',
            arena: 'Arena Leaderboard',
            artificialAnalysis: 'Artificial Analysis',
            sweBench: 'SWE-bench'
        },
        // More AI tools (Jyshare AI navigation homepage / AI communities and labs)
        more: {
            jyshareAi: 'Jyshare AI Navigation',
            googleLabs: 'Google Labs',
            skillsmp: 'SkillsMP',
            characterAi: 'Character AI'
        }
    },
    github: {
        itTools: 'IT TOOLS for Developers and IT Workers',
        ghost: 'Ghost Personal Website Builder',
        priospace: 'Priospace - All-in-one Productivity Tools',
        plane: 'Plane - Developer-friendly Project Management',
        openproject: 'OpenProject - Powerful Enterprise Project Management'
    },
    help: {
        label: 'Help',
        release: 'Release Notes',
        updateLog: 'Changelog',
        updateLogItem: 'Major Version Upgrade',
        shortkeys: 'Keyboard Shortcuts',
        usage: 'hemy08.github.io',
        guide: 'Usage Guide',
        guideHtml: 'HTML version',
        guidePdf: 'PDF version',
        issues: 'Submit Ideas/Feedback',
        techStack: 'Tech Stack',
        about: 'About',
        home: 'Homepage',
        update: 'Check for Updates',
        contactUs: 'Contact Us'
    },
    template: {
        mermaid: {
            basic: 'Basic framework',
            c4: 'C4 diagram',
            classDiagram: 'Class diagram',
            erDiagram: 'ER diagram',
            gantt: 'Gantt chart',
            gitGraph: 'Git graph',
            graph: 'Basic flowchart',
            journey: 'User journey',
            mindmap: 'Mind map',
            pie: 'Pie chart',
            quadrantChart: 'Quadrant chart',
            requirementDiagram: 'Requirement diagram',
            sankey: 'Sankey diagram',
            sequenceDiagram: 'Sequence diagram',
            stateDiagram: 'State diagram',
            timeline: 'Timeline'
        },
        plantuml: {
            basic: 'Basic framework',
            activityDiagram: 'Activity diagram',
            sdl: 'Specification and Description Language (SDL)',
            archimateDiagram: 'Architecture diagram',
            classDiagram: 'Class diagram',
            componentDiagram: 'Component diagram',
            deploymentDiagram: 'Deployment diagram',
            ditaaDiagram: 'Ditaa diagram',
            entityRelationship: 'ER diagram',
            ebnf: 'EBNF diagram',
            ganttDiagram: 'Gantt chart',
            informationEngineering: 'Information engineering diagram',
            jsonDiagram: 'JSON data',
            mindmapDiagram: 'Mind map',
            nwdiag: 'Network diagram',
            objectDiagram: 'Object diagram',
            regex: 'Regex diagram',
            salt: 'UI mockup',
            sequenceDiagram: 'Sequence diagram',
            stateDiagram: 'State diagram',
            timingDiagram: 'Timing diagram',
            useCaseDiagram: 'Use case diagram',
            wbsDiagram: 'WBS diagram',
            yamlDiagram: 'YAML data'
        },
        textblock: {
            imageLinks: 'Image links',
            blockcode: 'Collapsible code block',
            linksList: 'Ordered link list',
            updateDate: 'Article update date'
        },
        writing: {
            leetcode: 'LeetCode solution template',
            problemResolving: 'Problem solving template',
            thesisCoverPage: 'Article cover',
            thesisTemplates: 'Thesis template'
        }
    }
}

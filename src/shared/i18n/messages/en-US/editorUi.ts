/**
 * editorUi namespace (en)
 * Markdown editor UI copy: toolbar tooltips, document outline, diagram rendering fallbacks,
 * quick-insert menu categories, plus dialogs/actions added in 1.5.1 (A2 workspace search,
 * A9 command palette / Quick Open, A3 document history, A4 Markdown lint, A8 copy actions,
 * A10 outline filter).
 */
export default {
    toolbar: {
        h1: 'Heading 1',
        h2: 'Heading 2',
        h3: 'Heading 3',
        h4: 'Heading 4',
        h5: 'Heading 5',
        h6: 'Heading 6',
        fontFamily: 'Font family',
        fontSize: 'Font size',
        bold: 'Bold',
        italic: 'Italic',
        deleteLine: 'Strikethrough',
        underline: 'Underline',
        quote: 'Blockquote',
        superscript: 'Superscript',
        subscript: 'Subscript',
        alignLeft: 'Align left',
        alignCenter: 'Center',
        alignJustify: 'Justify',
        alignRight: 'Align right',
        listNumbered: 'Ordered list',
        listBulleted: 'Bullet list',
        lineScan: 'Horizontal rule',
        lineEnter: 'Line break',
        codeLine: 'Inline code',
        codeBlock: 'Code block',
        mathLine: 'Inline math',
        mathBlock: 'Math block',
        webLinks: 'Web link',
        taskLists: 'Task list',
        insertImages: 'Insert image',
        insertTable: 'Table',
        insertEmoji: 'Emoji',
        insertSymbol: 'Special symbol',
        insertMermaid: 'mermaid',
        insertPlantuml: 'plantuml'
    },
    monacoOutline: {
        title: 'Document outline',
        lineTitle: 'Line {line}',
        empty: 'No headings found (lines starting with #)',
        emptyTitle: '(Untitled)',
        filterPlaceholder: 'Filter headings'
    },
    editor: {
        ariaLabel: 'Baize Notes editor'
    },
    render: {
        mermaidFailed: 'Mermaid diagram rendering failed',
        plantumlFailed: 'PlantUML diagram rendering failed',
        errorInfo: 'Error: ',
        plantumlInvalidResult: 'The main process returned an invalid PlantUML render result',
        plantumlLocalFailed: 'PlantUML local rendering failed',
        plantumlTimeout: 'PlantUML local rendering timed out ({ms}ms)',
        plantumlUnknownError: 'Unknown error'
    },
    emojiCategories: {
        phone: 'Phone 📱',
        plant: 'Plants 💐',
        gesture: 'Gestures 💪',
        daily: 'Daily 🌂',
        common: 'Common 🚮',
        heartShaped: 'Hearts 💖',
        terror: 'Horror 😈',
        expression: 'Expressions 😀',
        people: 'People 👦',
        goods: 'Goods 🎀',
        marks: 'Signs 🔶',
        travel: 'Travel 🚅',
        animal: 'Animals 🐶',
        nature: 'Nature 🌍',
        food: 'Food 🍇',
        stylistics: 'Styles ⚽',
        zodiac: 'Zodiac',
        timepiece: 'Clocks 🕛',
        architecture: 'Buildings 🏠',
        arrow: 'Arrows 🔝'
    },
    symbolCategories: {
        spcial1: 'Special characters ☆',
        spcial2: 'Special characters ◎',
        spcial3: 'Special characters ◤',
        spcial4: 'Special characters ❉',
        number1: 'Numbers ①',
        number2: 'Numbers ⑴',
        number3: 'Numbers ⒈',
        number4: 'Numbers Ⅰ',
        number5: 'Numbers ❶㈠',
        math1: 'Math operators ㏒',
        math2: 'Math symbols ∰',
        math3: 'Math units ￡',
        greece: 'Greek letters Ω',
        greeceLow: 'Greek letters ω',
        latin: 'Latin letters Œ',
        latinLow: 'Latin letters œ',
        chinesePhonetic: 'Chinese phonetics',
        chineseUnit: 'Chinese units',
        chineseCharacters: 'Chinese characters',
        remoteRadical: 'Rare radicals',
        tabls1: 'Box drawing ╬',
        tabls2: 'Box drawing ┆',
        tabls3: 'Box drawing ╫'
    },
    /**
     * A8 editor context-menu actions (copy enhancements).
     * Action ids in `hemy-editor-actions.ts` are fixed as `baize.copyAsMarkdown` / `baize.copyAsHtml`.
     */
    editorActions: {
        copyAsMarkdown: 'Copy as Markdown',
        copyAsHtml: 'Copy as HTML',
        editTable: 'Insert / edit table'
    },
    /** A2 workspace search / replace dialog (`components/search/WorkspaceSearchDialog.vue`) */
    workspaceSearch: {
        title: 'Search / replace in workspace',
        placeholder: 'Search for',
        search: 'Search',
        caseSensitive: 'Match case',
        wholeWord: 'Match whole word',
        useRegex: 'Use regular expression',
        replacePlaceholder: 'Replace with',
        replaceAll: 'Replace all',
        replaceAllConfirm: 'Replace {count} matches? This writes changes to disk.',
        confirm: 'Replace',
        cancel: 'Cancel',
        resultsLabel: 'Search results',
        searching: 'Searching…',
        initialHint: 'Enter a keyword to search Markdown files in the workspace',
        noResults: 'No matches found',
        replaceOne: 'Replace',
        truncated: 'Too many results; only part of the matches are shown (narrow your search)',
        close: 'Close',
        resultSummary: '{matches} matches in {files} files',
        resultSummaryTruncated: 'At least {matches} matches in {files} files (truncated)',
        replacedSummary: 'Replacements completed: {count} matches',
        error: {
            noWorkspace: 'Open a workspace folder before searching',
            invalidQuery: 'The search query is invalid. Check your input.',
            invalidRegex: 'The regular expression is invalid. Check the syntax.',
            internal: 'Search failed due to an internal error. Try again later.',
            searchFailed: 'Search failed. Try again later.',
            invalidInput: 'The replace parameters are invalid. Check your input.',
            pathDenied:
                'The target file is outside the workspace, so the replacement was rejected.',
            fileChanged: 'The file changed on disk. Search again before replacing.',
            writeFailed: 'Failed to write the file. Check the file permissions.',
            noMatch: 'No matches available to replace'
        }
    },
    /** A9 command palette / file Quick Open (`components/search/CommandPalette.vue`) */
    commandPalette: {
        placeholder: 'Type a command name or keyword',
        filePlaceholder: 'Type a file name to open it quickly',
        noResults: 'No matching commands',
        loading: 'Loading file list…',
        noFiles: 'No files available in the workspace',
        hint: '↑↓ to select, Enter to run, Esc to close',
        fileHint: '↑↓ to select, Enter to open, Esc to close',
        ariaLabel: 'Command palette',
        fileAriaLabel: 'Quick open file',
        listLabel: 'Command list',
        fileListLabel: 'File list',
        executeFailed: 'Command failed',
        openFileFailed: 'Failed to open the file. Try again later.',
        // 1.5.6 P2 batch C: REQ-10 recently used section / REQ-11 related command suggestions
        recentTitle: 'Recently used',
        suggestionsTitle: 'Related commands',
        suggestionsHint: 'No exact match. These related suggestions run with Enter.',
        suggestionBadge: 'Suggestion',
        command: {
            save: 'Save',
            openFolder: 'Open folder',
            openFile: 'Open file',
            // 1.5.7 LLM Wiki L1: initialize workspace (raw/ and wiki/)
            initializeLlmWiki: 'Initialize LLM Wiki',
            find: 'Find',
            replace: 'Replace',
            gotoLine: 'Go to line',
            outline: 'Toggle document outline',
            insertTable: 'Insert Markdown table',
            insertMath: 'Insert math formula',
            insertMermaid: 'Insert Mermaid diagram',
            // 2026-12-13 (user request): side-by-side images (one-row multi-image HTML block)
            insertImageRow: 'Insert side-by-side images',
            workspaceSearch: 'Workspace search / replace',
            quickOpen: 'Quick open file',
            showCommandPalette: 'Show command palette',
            frontMatter: 'Edit document properties',
            knowledgeTags: 'Browse tag index',
            knowledgeLinks: 'Check missing/ambiguous links',
            knowledgeBacklinks: 'Show backlinks for current file',
            attachments: 'Attachment manager',
            // 1.5.2 E6: daily entries (optional feature featureDailyNotes, off by default)
            dailyNote: "Open today's daily note",
            inboxCapture: 'Create a quick inbox note',
            // 1.5.2 E1: clipboard capture (optional feature featureClipCapture, off by default)
            clipToNote: 'Clip clipboard to a new note',
            clipToEditor: 'Clip clipboard into the current note',
            // 1.5.2 E3: image OCR (optional feature featureImageOcr, off by default; MVP clipboard screenshots)
            ocrInsert: 'Recognize clipboard image text and insert into the current note',
            ocrCopy: 'Recognize clipboard image text and copy it',
            // 1.5.7 LLM Wiki L3: AI compile (raw/ source material -> wiki/ draft + diff approval)
            llmIngest: 'AI compile (raw -> wiki)',
            // 1.5.7 LLM Wiki L4: relationship graph / embed raw source material
            openGraph: 'Open relationship graph',
            insertRawEmbed: 'Embed raw source material',
            // 1.5.8 Wave 4b: LLM Wiki wrap-up (broken links / orphan pages / raw management)
            llmWikiFixLinks: 'LLM Wiki: scan / fix broken links',
            llmWikiOrphans: 'LLM Wiki: orphan pages',
            llmWikiRawManage: 'LLM Wiki: manage raw files'
        },
        category: {
            file: 'File',
            edit: 'Edit',
            view: 'View',
            insert: 'Insert',
            search: 'Search',
            knowledge: 'Knowledge base',
            // 1.5.2 E6: daily entries (daily note / quick inbox)
            capture: 'Daily entries',
            // 1.5.8 Wave 4a: AI edit actions (the 30 commands are grouped under it)
            aiEdit: 'AI Edit'
        }
    },
    /** 1.5.2 E6 daily note / quick inbox (shared entry + failure prompts for the Tools menu and command palette) */
    dailyEntries: {
        disabledTitle: 'Feature disabled',
        disabledMessage:
            'Daily notes and quick inbox are turned off. Enable "Daily notes" in Settings → Features and try again.',
        failedTitle: 'Failed to open or create the note',
        failedMessage: 'The main process returned an unknown failure reason. Try again later.',
        noWorkspace: 'Open a workspace folder before creating a daily note or inbox note.',
        invalidKind: 'Invalid request type. Try again from the Tools menu or the command palette.',
        writeFailed:
            'Failed to write the note file. Check the workspace folder permissions and try again.',
        invokeFailed: 'Main process call failed: {error}',
        unavailable: 'The app IPC channel is unavailable. Restart the app and try again.'
    },
    /** 1.5.2 E1 clipboard capture (shared entry + failure prompts for the Tools menu and command palette) */
    clipCapture: {
        disabledTitle: 'Feature disabled',
        disabledMessage:
            'Clipboard capture is turned off. Enable "Clipboard capture" in Settings → Features and try again.',
        failedTitle: 'Clip capture failed',
        emptyClipboard:
            'The clipboard has no text or HTML to clip. Copy some content first and try again.',
        unavailable:
            'Clipboard access is unavailable. Press Ctrl+V in the editor first, or restart the app and try again.',
        readFailed:
            'Failed to read the clipboard. Check the system clipboard permission and try again (you can also paste with Ctrl+V in the editor first).',
        contentTooLarge:
            'Clipboard content exceeds the clip limit ({max}). Copy a smaller range and try again.',
        noWorkspace: 'Open a workspace folder before clipping to a new note.',
        invalidKind: 'Invalid request type. Try again from the Tools menu or the command palette.',
        writeFailed:
            'Failed to write the clip note. Check the workspace folder permissions and try again.',
        failedMessage: 'The main process returned an unknown failure reason. Try again later.',
        editorUnavailable:
            'No editable note is available. Open a note first, then run "Clip into current note".',
        insertFailed:
            'Failed to insert into the current note. Make sure the editor is editable and try again.',
        invokeFailed: 'Main process call failed: {error}',
        sourceLine: 'Clipped from: {source} · {date}'
    },
    /** 1.5.2 E3 image OCR (clipboard screenshot recognition: entries and failure prompts) */
    imageOcr: {
        disabledTitle: 'Feature disabled',
        disabledMessage:
            'Image text recognition (OCR) is currently disabled. Enable "Image text recognition (OCR)" in System Settings → Features and try again.',
        failedTitle: 'Image text recognition failed',
        noImage:
            'The clipboard does not contain an image. Take a screenshot or copy an image first.',
        unavailable: 'The clipboard API is unavailable. Restart the application and try again.',
        readFailed:
            'Failed to read the clipboard image. Check the system clipboard permission and try again (or copy the screenshot again).',
        tooLarge:
            'The clipboard image exceeds the size limit ({max}). Reduce the screenshot area and try again.',
        notPng: 'Unsupported clipboard image format (only PNG screenshots are supported). Take the screenshot again.',
        downloadFailed:
            'Failed to download the OCR language data (about 10 MB on first use). Check your network and try again; recognition runs locally and images are never uploaded.',
        initFailed:
            'The OCR language data is corrupted and the cache has been cleared. Try again to download it again.',
        recognitionFailed:
            'Failed to recognize the image text. Try again, or restart the application if it keeps failing.',
        engineUnavailable: 'The OCR engine is unavailable. Restart the application and try again.',
        invalidLanguage:
            'Invalid OCR language setting. Check the system language settings and try again.',
        failedMessage: 'Recognition failed. Try again later.',
        invokeFailed: 'Main process call failed: {error}',
        emptyTitle: 'No text recognized',
        emptyMessage:
            'No extractable text was recognized in the screenshot. Make sure the image is clear and contains text.',
        copyFailed: 'Failed to write to the clipboard. Try again.',
        insertFailed:
            'Failed to insert into the current note. Make sure the editor is editable and try again.',
        copiedTitle: 'Copied to clipboard',
        copiedMessage:
            'The recognized text has been copied to the clipboard and can be pasted anywhere.',
        noEditorCopiedMessage:
            'There is no editor available to insert into, so the recognized text has been copied to the clipboard.',
        sourceLine: 'From image text recognition'
    },
    /** 1.5.2 E2 PDF annotations and excerpts (failure prompts shared by the viewer and excerpt action) */
    pdfAnnotations: {
        loadFailedTitle: 'Failed to read PDF annotations',
        loadFailed: 'Failed to read the annotations file; opened with no annotations: {error}',
        saveFailedTitle: 'Failed to save PDF annotations',
        saveFailed:
            'Failed to write the annotations file. Check write permission of the PDF folder and try again: {error}',
        addFailedTitle: 'Failed to add annotation',
        addInvalid: 'The selected text is empty or the page number is invalid. Select text again.',
        failedMessage: 'The main process returned an unknown failure reason. Try again later.',
        invalidPath: 'The PDF path is invalid, so annotations cannot be read or saved.',
        invalidExtension: 'Annotations can only be saved for .pdf files.',
        pathDenied:
            'The PDF location is outside the trusted roots; annotations cannot be read or saved.',
        invalidPayload: 'The annotation payload is invalid, so the save was cancelled.',
        tooLarge: 'The annotation data exceeds the size limit, so the save was cancelled.',
        readFailed: 'Failed to read the annotations file. Try again later.',
        writeFailed: 'Failed to write the annotations file. Try again later.',
        invokeFailed: 'Main process call failed: {error}',
        unavailable: 'The app IPC channel is unavailable. Restart the app and try again.',
        excerptFailedTitle: 'Excerpt failed',
        excerptInvalid: 'This annotation has no text to excerpt.',
        excerptInsertFailed:
            'Failed to insert into the current note and failed to copy to the clipboard. Open a note first and try again.',
        copiedTitle: 'Copied to clipboard',
        copiedMessage:
            'No Markdown editor is available to insert into, so the excerpt was copied to the clipboard. Paste it where you need it.'
    },
    /** A3 document history / diff / restore dialog (`components/Markdown/history/FileHistoryDialog.vue`) */
    fileHistory: {
        title: 'Document history',
        loading: 'Loading history versions…',
        loadFailed: 'Failed to load history versions. Try again later.',
        noActiveFile: 'No file is open. History snapshots are created after you save a file.',
        empty: 'No history versions yet (snapshots are created on save, up to 20 per file)',
        timeColumn: 'Saved at',
        sizeColumn: 'Size',
        latestBadge: 'Latest',
        compareTitle: 'Version from {time} compared with current content',
        diffTitle: 'Line-level diff',
        noDiff: 'This version matches the current editor content',
        selectHint: 'Select a history version on the left to view the diff',
        tooLarge: 'The document is too large to generate a line-level diff',
        gapLines: '… {count} lines omitted',
        restore: 'Restore this version',
        deleteVersion: 'Delete this version',
        restoreConfirm: 'Restore',
        restoreConfirmMessage:
            'Restoring overwrites the current editor content with this history version, so unsaved changes are lost. Continue?',
        clear: 'Clear history for this file',
        clearConfirm: 'Clear',
        clearConfirmMessage:
            'All history versions of the current file will be cleared. This cannot be undone. Continue?',
        cancel: 'Cancel',
        close: 'Close',
        usage: 'History storage {used} / {limit}, {count} versions',
        pathLabel: 'File: {path}'
    },
    /** A4 Markdown lint / one-click format dialog (`components/Markdown/lint/MarkdownLintDialog.vue`) */
    markdownLint: {
        title: 'Markdown lint',
        checking: 'Checking…',
        loadFailed: 'Failed to read the editor content. Try again later.',
        noContent: 'No document to check. Open or create a Markdown file first.',
        tooLarge: 'The document is too large and was skipped (over 512K characters)',
        noIssues: 'No Markdown style issues found',
        recheck: 'Check again',
        applyFormat: 'Format now',
        issueListTitle: 'Issues',
        ruleStatsTitle: 'Rule statistics',
        ruleStatsTotal: '{total} issues: {errors} errors / {warnings} warnings',
        summary: '{total} issues: {errors} errors / {warnings} warnings, {fixable} auto-fixable',
        fixableHint: 'Auto-fixable',
        formatConfirmMessage:
            'Safe formatting will fix {count} auto-fixable issues (trailing spaces, blank lines, fenced code language) without changing heading levels or table structure. Continue?',
        formatConfirm: 'Format',
        cancel: 'Cancel',
        appliedStatus: 'Formatting applied: {count} auto-fixable issues fixed',
        nochangeStatus: 'Nothing to auto-fix (the formatted output matches the original)',
        savedContentHint: 'The editor is not ready, so the saved content is checked instead',
        targetEditor: 'Target: {path}',
        targetEditorFallback: 'Current editor',
        close: 'Close',
        rules: {
            headingIncrement:
                'Heading level skipped: H{previous} → H{current} (headings should increase one level at a time)',
            trailingSpaces: 'Trailing spaces at the end of the line',
            multipleBlanks: 'Multiple consecutive blank lines (at most 1 allowed)',
            blanksAroundHeadings: 'Headings should be surrounded by blank lines',
            blanksAroundFences: 'Code fences should be surrounded by blank lines',
            blanksAroundLists: 'Lists should be surrounded by blank lines',
            fencedCodeLanguage: 'Fenced code block is missing a language tag',
            tableColumnCount:
                'Table column count differs from the header ({expected} header columns, {actual} actual columns)',
            tableSeparator:
                'Invalid table separator row (each column should be --- / :-- / --: / :-:)'
        }
    },
    /** P0 writing mode (floating controls + status bar entry) */
    writingMode: {
        enter: 'Writing Mode',
        exit: 'Exit Writing',
        label: 'Writing Mode',
        typewriter: 'Typewriter',
        focusParagraph: 'Paragraph Focus',
        typography: 'Typography',
        toolbar: 'Toolbar',
        preview: 'Preview',
        goalHint: 'Today’s writing goal and progress',
        contentWidth: 'Text width',
        fontSize: 'Font size',
        lineHeight: 'Line height',
        dailyGoal: 'Daily goal',
        charsUnit: 'chars',
        today: 'Today',
        reset: 'Reset typography'
    },
    /** P0-8 writing style / grammar check */
    writingStyle: {
        title: 'Writing Style Check',
        checking: 'Checking…',
        loadFailed: 'Failed to read editor content. Please try again.',
        noContent: 'No document to check',
        tooLarge: 'Document exceeds 2 MiB; style check is unavailable',
        noIssues: 'No obvious writing style issues found',
        recheck: 'Check again',
        issueListTitle: 'Issues',
        ruleStatsTitle: 'Rule summary',
        ruleStatsTotal: '{total} issues, {enabled}/{all} rules enabled',
        summary: '{total} issues: {warnings} warnings / {infos} hints',
        truncatedHint: 'Too many results; showing the first {count}',
        savedContentHint: 'Editor unavailable; checking saved content',
        targetEditor: 'Target: {path}',
        targetEditorFallback: 'Current editor',
        close: 'Close',
        rules: {
            longSentence: 'Long sentence: {count} chars (suggested max {limit})',
            longSentenceWords: 'Long sentence: {count} words (suggested max {limit})',
            repeatedWord: 'Possible repeated word: {word}',
            frequentCatchphrase:
                'Frequent phrase: "{phrase}" appears {count} times (suggested max {limit})',
            fillerWord: 'Filler word: {word}',
            consecutivePunctuation: 'Consecutive punctuation: "{punctuation}"',
            longParagraph: 'Long paragraph: about {count} chars (suggested max {limit})',
            mixedScriptSpacing: 'Consider a space in mixed Chinese/Latin text',
            punctuationWidthMix: 'Mixed full-width and half-width punctuation'
        },
        ruleLabels: {
            longSentence: 'Long sentence',
            repeatedWord: 'Repeated word',
            frequentCatchphrase: 'Frequent phrase',
            fillerWord: 'Filler word',
            consecutivePunctuation: 'Consecutive punctuation',
            longParagraph: 'Long paragraph',
            mixedScriptSpacing: 'Mixed script spacing',
            punctuationWidthMix: 'Punctuation width mix'
        }
    },
    /** A5 Front matter properties dialog */
    frontMatter: {
        title: 'Document properties',
        loading: 'Reading document properties…',
        loadFailed: 'Failed to read current document. Try again later.',
        noContent: 'No editable Markdown document',
        retry: 'Retry',
        target: 'Target: {path}',
        targetFallback: 'Current editor',
        savedContentHint: 'Editor unavailable; using saved content',
        presentHint: 'Front matter found; saving updates the file header only',
        absentHint: 'No front matter; filling fields inserts a front matter block',
        scalarPlaceholder: 'Enter a value',
        listPlaceholder: 'Separate values with commas',
        customTitle: 'Custom properties',
        customEmpty: 'No other custom properties',
        remove: 'Remove property',
        save: 'Save',
        saveFailed: 'Save failed. Try again later.',
        cancel: 'Cancel',
        fields: {
            title: 'Title',
            date: 'Date',
            tags: 'Tags',
            status: 'Status',
            summary: 'Summary',
            aliases: 'Aliases'
        }
    },
    /** B2/B1/B4 knowledge base query dialog */
    knowledge: {
        titleTags: 'Tags',
        titleLinks: 'Link issues',
        titleBacklinks: 'Backlinks',
        loading: 'Loading workspace index…',
        loadFailed: 'Failed to load workspace index. Try again later.',
        noWorkspace: 'No workspace open; open a folder to query the knowledge base',
        emptyWorkspace: 'No indexable Markdown / TXT files in the workspace',
        emptyTags: 'No tags in the workspace yet',
        emptyLinks: 'No missing or ambiguous Wiki links',
        noActiveFile: 'No file is currently open',
        emptyBacklinks: 'The current file has no backlinks yet',
        retry: 'Retry',
        refresh: 'Refresh index',
        refreshing: 'Refreshing workspace index…',
        refreshFailed: 'Index refresh failed; showing the previous result',
        openFailed: 'Failed to open the file. Try again later.',
        close: 'Close',
        statusMissing: 'Missing',
        statusAmbiguous: 'Ambiguous',
        summaryTags: '{tags} tags / {files} files',
        summaryLinks: '{missing} missing / {ambiguous} ambiguous',
        summaryBacklinks: '{count} backlinks',
        targetWorkspace: 'Workspace: {path}',
        targetWorkspaceUnknown: 'Workspace index',
        targetActiveFile: 'Current file: {path}',
        targetNoActiveFile: 'No file is currently open',
        tagListLabel: 'Tag list',
        tagFilesLabel: 'Files with this tag',
        linkListLabel: 'Link issue list',
        backlinkListLabel: 'Backlink list'
    },
    /** B5 attachment manager dialog */
    attachments: {
        title: 'Attachment Manager',
        loading: 'Loading workspace index (attachments)…',
        loadFailed: 'Failed to load workspace index (attachments). Try again later.',
        noWorkspace: 'No workspace open; open a folder to scan attachments',
        unsupported: 'The current index does not include attachment data; refresh or upgrade',
        empty: 'No attachments referenced in this workspace',
        retry: 'Retry',
        refresh: 'Refresh index',
        refreshing: 'Refreshing workspace index…',
        refreshFailed: 'Index refresh failed; showing the previous result',
        reveal: 'Show in Explorer',
        revealFailed: 'Cannot reveal in Explorer (IPC unavailable or path not trusted)',
        close: 'Close',
        summary:
            '{total} attachments: {missing} missing / {available} available, {references} references',
        missingSection: 'Missing attachments',
        missingSectionLabel: 'Missing attachment list',
        missingBadge: 'Missing',
        availableSection: 'Available attachments',
        availableSectionLabel: 'Available attachment list',
        refCount: '{count} references',
        refToggleLabel: 'Toggle source references',
        refListLabel: 'Source files',
        targetWorkspace: 'Workspace: {path}',
        targetWorkspaceUnknown: 'Workspace index',
        titleOrphans: 'Orphan attachments ({count})',
        orphanSection: 'Orphan attachments',
        orphanHint:
            'Orphans are attachments not referenced by any Markdown file (the audit is conservative); items moved to the system recycle bin can be restored.',
        auditLoading: 'Auditing orphan attachments…',
        auditFailed: 'Orphan attachment audit failed. Try again later.',
        auditUnsupported: 'The current main process does not support orphan audit; update the app',
        auditTruncated: 'Audit results are truncated; only some orphans are shown',
        emptyOrphans: 'No orphan attachments found',
        retryAudit: 'Audit again',
        noWorkspaceOrphans: 'No workspace open; cannot audit orphan attachments',
        selectAll: 'Select all',
        selectOrphan: 'Select orphan attachment: {path}',
        selectedCount: '{selected} selected / {total} total',
        sizeLabel: 'Size',
        mtimeLabel: 'Modified',
        trash: 'Move to Recycle Bin',
        trashConfirm: 'Confirm move to Recycle Bin',
        trashConfirmMessage:
            'Move {count} orphan attachments ({size} total) to the system Recycle Bin?',
        trashConfirmHint:
            'The main process will revalidate paths and references; items can be restored from the system Recycle Bin.',
        trashOperating: 'Moving to Recycle Bin…',
        trashSuccess: 'Moved {count} orphan attachments to the system Recycle Bin',
        trashPartial: 'Moved {trashed}; {failed} failed',
        trashFailed: 'Failed to move to Recycle Bin. Try again later.',
        trashItemFailed: '{path}: {reason}',
        trashReasonPathDenied: 'Path is not trusted',
        trashReasonNotFile: 'Not a regular file',
        trashReasonStillReferenced: 'Still referenced by Markdown',
        trashReasonTrashFailed: 'System Recycle Bin unavailable',
        trashReasonLimitExceeded: 'Batch count or size limit exceeded',
        rename: 'Rename',
        renameConfirm: 'Confirm rename',
        renamePlaceholder: 'Enter a new file name (without extension)',
        renameInputLabel: 'New file name (without extension)',
        renamePrompt: 'Rename: {path}',
        renameNameRequired: 'Enter a new file name',
        renameInvalidName: 'Invalid file name (path separators or special characters)',
        renameConflict: 'Target name already exists; choose another name',
        renamePathDenied: 'Path is not trusted; cannot rename',
        renameNotFile: 'Target is not a regular file; cannot rename',
        renameFailed: 'Rename failed. Try again later.',
        renameSuccess: 'Renamed to {name}; updated {files} files / {replacements} references',
        renameRefUpdateFailed:
            '{count} source files failed to update references (file was renamed; manual fix required): {files}',
        cancel: 'Cancel'
    },
    /** B1 Wiki link click/create dialog */
    wikiLinkAction: {
        commandOpen: 'Open Wiki link at cursor',
        titleAmbiguous: 'Ambiguous link target',
        titleMissing: 'Target note does not exist',
        titleBlocked: 'Cannot create target note',
        titleError: 'Wiki link action failed',
        ambiguousHint: 'The link target is ambiguous; choose a note to open:',
        ambiguousEmpty: 'Candidates are stale; refresh the index and retry',
        candidateListLabel: 'Candidate notes',
        missingHint: 'Target note does not exist. Create it?',
        createNotice: 'Will create {path}',
        createLocation: 'Save to: {dir}',
        blockedDirectoryMissing: 'Directory does not exist; create it first: {dir}',
        blockedAlreadyExists: 'Target file already exists: {path}',
        blockedInvalidTarget: 'Invalid target path; cannot create',
        blockedDefault: 'Cannot create target note',
        noWorkspace: 'No workspace open; cannot open Wiki links',
        indexError: 'Workspace index is unavailable. Try again later.',
        openFailed: 'Failed to open file. Try again later.',
        createFailed: 'Failed to create target note. Try again later.',
        createIpcUnavailable: 'Main process unavailable; cannot create target note',
        createInvalidPlan: 'Invalid creation plan',
        errorHint: 'Action failed; refresh the index and retry',
        cancel: 'Cancel',
        create: 'Create',
        creating: 'Creating…',
        close: 'Close'
    },
    /**
     * 1.5.7 LLM Wiki L5: workbench AI input panel.
     * UI skeleton batch only; AI calls go through an injectable transport (placeholder by default).
     * 1.5.7 UX fine-tuning (user feedback batch A4): the workspace mode quick switch has an
     * icon-only shortcut (moved from the edit toolbar to the right of the menu bar in batch A6);
     * in both workspace modes the right sidebar AI entry only opens / collapses the AI assistant
     * (user feedback: opening the AI assistant must not switch the workspace mode; mode switching
     * is done only by the menu bar toggle / the settings dropdown).
     */
    llmWikiPanel: {
        ariaLabel: 'AI input panel',
        title: 'AI Assistant',
        modelLabel: 'Model',
        modelSelectHint: 'Choose the model used for this conversation',
        modelLoading: 'Loading models…',
        modelUnconfigured: 'No model configured',
        modelUnconfiguredHint:
            'The AI assistant is not enabled or has no model configured. Configure it in Settings > AI Assistant and try again.',
        modelFallback: 'Default model (config unavailable)',
        modelLoadFailedHint:
            'Failed to read the AI model configuration; the default model will be used. Reopen the panel or check the configuration in Settings.',
        resetWidth: 'Reset panel width',
        splitterLabel: 'Resize the AI panel',
        splitterHint:
            'Drag to resize the AI panel (arrow keys for fine adjustment, double-click to reset)',
        clear: 'Clear conversation',
        contextTitle: 'Context',
        contextDocument: 'Current document',
        contextSelection: 'Selected text',
        contextEmpty: 'No context yet (open a document or select text to reference it)',
        emptyTitle: 'Start a conversation with AI',
        emptyHint:
            'Type a question or instruction; results can be copied or applied to the editor (apply is not connected yet).',
        userRole: 'You',
        assistantRole: 'AI Assistant',
        thinking: 'Generating…',
        messageListLabel: 'AI conversation messages',
        inputLabel: 'AI input',
        inputPlaceholder:
            'Type a question or instruction (Enter to send, Shift+Enter for a new line)',
        inputHint: 'Enter to send / Shift+Enter for a new line',
        send: 'Send',
        stop: 'Stop',
        copy: 'Copy',
        copied: 'Copied',
        copyFailed: 'Copy failed',
        apply: 'Apply to editor',
        applyComingSoon: 'Applying results is not connected yet (available in the L3 batch)',
        notConnected: 'AI features are not connected yet (available in the L3 batch)',
        emptyReply: 'AI returned no content. Try again later.',
        transportError: 'AI request failed. Try again later.',
        aiNotConfigured:
            'The AI assistant is not enabled or is incompletely configured. Finish the configuration in Settings > AI Assistant and try again.',
        aiUnavailable: 'Unavailable in this environment: the AI service channel cannot be reached.',
        aiError: 'AI request failed. Try again later.',
        collapse: 'Collapse AI panel',
        expand: 'Expand AI panel',
        // 1.5.7 UX tuning (user request): the right sidebar AI entry is always visible; clicking
        // it toggles between "open" and "collapse" in both workspace modes (opening the AI
        // assistant never switches the workspace mode).
        entryOpen: 'Open AI assistant',
        entryClose: 'Collapse AI assistant',
        switchToLlmWiki: 'Switch to LLM Wiki mode',
        switchToTraditional: 'Switch to traditional mode',
        // 1.5.7 migration batch M3: workspace already initialized → switch directly without the
        // migration questionnaire and remind the user to compile manually.
        switchAlreadyInitializedTitle: 'Switched to LLM Wiki mode',
        switchAlreadyInitializedMessage:
            'This workspace was already initialized (raw/ and wiki/ are ready), so no migration was needed. You can compile manually at any time: run "AI Compile" from the command palette, and use "Batch Compile" for directory/batch compilation.',
        // 1.5.7 UX tuning (fewer modals): switching back to traditional mode uses a lightweight
        // non-modal toast instead of a modal confirmation dialog.
        switchToTraditionalSuccess: 'Switched back to Traditional mode',
        workspaceModeSwitchFailedTitle: 'Failed to switch workspace mode',
        workspaceModeSwitchFailedMessage:
            'Failed to save the workspace mode configuration: {error}. The previous mode is still active; please try again.',
        workspaceModeSwitchUnavailable:
            'The system configuration cannot be read or written in this environment, so the workspace mode was not switched',
        workspaceModeSwitchBusy: 'Switching the workspace mode; please wait',
        workspaceModeSwitchInitFailed:
            'Failed to initialize the LLM Wiki workspace, so the workspace mode was not switched',
        workspaceModeSwitchConfigFailed:
            'Failed to save the workspace mode configuration, so the workspace mode was not switched'
    },
    /**
     * 1.5.8 Wave 1: AI assistant agent (tool registry names/descriptions, tool-call trace,
     * loop notices). Tool metadata single source of truth:
     * `src/shared/constants/ai/ai-tools.ts` (tool id → `tools.<id>.name` / `.description`).
     */
    aiAgent: {
        tools: {
            common: {
                pathDescription:
                    'Workspace-relative path (e.g. wiki/topics/topic.md); absolute paths and .. are rejected',
                queryDescription: 'Search keyword (1-512 characters)',
                limitDescription: 'Maximum number of results (default 20, max 50)',
                writePathDescription:
                    'Wiki page path to write (workspace-relative, must be under wiki/, .md/.markdown only; raw/ is read-only)',
                contentDescription:
                    'Full content to write (Markdown body, at most 32768 characters; never recorded in audit logs)'
            },
            search_workspace: {
                name: 'Search workspace',
                description:
                    'Full-text search over notes in the current workspace; returns matching files, line numbers and line previews. Read-only.'
            },
            read_file: {
                name: 'Read file',
                description:
                    'Read a text file inside the workspace (read-only; text file extensions only).',
                maxBytesDescription: 'Maximum bytes to read (default 65536, max 2097152)'
            },
            list_dir: {
                name: 'List directory',
                description:
                    'List files and subdirectories under a workspace directory (defaults to the workspace root). Read-only.',
                pathDescription: 'Workspace-relative directory (defaults to the workspace root)'
            },
            search_wiki: {
                name: 'Search wiki',
                description:
                    'Full-text search over pages inside wiki/; returns paginated matches. Read-only.'
            },
            read_wiki_page: {
                name: 'Read wiki page',
                description:
                    'Read one page inside wiki/ (raw Markdown plus front matter). Read-only.'
            },
            read_schema: {
                name: 'Read wiki schema',
                description:
                    'Read schema.md at the workspace root (LLM Wiki authoring conventions). Read-only.'
            },
            list_tags: {
                name: 'List tags',
                description: 'List tags used by pages inside wiki/ with their counts. Read-only.'
            },
            get_backlinks: {
                name: 'Get backlinks',
                description:
                    'Get incoming backlinks and outgoing links of one wiki page. Read-only.'
            },
            read_raw: {
                name: 'Read raw source',
                description:
                    'Read a source file under raw/ (the read-only evidence layer; never writes).'
            },
            get_current_document: {
                name: 'Read current document',
                description:
                    'Read the document currently open in the editor and the selected text (provided by this session context). Read-only.'
            },
            // 1.5.8 Wave 2: write tools (require user diff approval; wiki/ Markdown only)
            write_file: {
                name: 'Write wiki page',
                description:
                    'Write (create or overwrite) a Markdown page under wiki/. A diff approval is shown first and changes apply only after the user accepts; raw/ stays read-only.'
            },
            create_page: {
                name: 'Create wiki page',
                description:
                    'Create a page under wiki/ (optionally with a title). A diff approval is shown first and changes apply only after the user accepts.',
                titleDescription:
                    'Page title (optional; a front matter title is added when missing, at most 200 characters)'
            },
            apply_edit: {
                name: 'Edit current document snippet',
                description:
                    'Replace an exact snippet in the currently open document with new text (the snippet must occur exactly once). A replacement comparison approval is shown first; applying can be undone in the editor.',
                oldTextDescription:
                    'Exact original snippet to replace (at most 4096 characters; must occur exactly once in the current document)',
                newTextDescription: 'New replacement text (at most 32768 characters)'
            },
            insert_generated: {
                name: 'Insert generated content',
                description:
                    'Insert generated tables / Mermaid diagrams / summaries into the current document (end or cursor) or append them to a wiki/ page. An approval preview is shown first.',
                targetDescription:
                    'Insertion target: current-document or a workspace-relative path under wiki/ (appended to the end of the page)',
                positionDescription: 'Insertion position: end (document end, default) or cursor'
            },
            // 1.5.8 Wave 2: exec tool (runs in the visible terminal after user confirmation)
            run_terminal_command: {
                name: 'Run terminal command',
                description:
                    'Run one command in the user-visible terminal panel (the exact command is confirmed by the user first; the main process never executes commands).',
                commandDescription:
                    'Single command to run (at most 2048 characters; executed in the current terminal session, output returned)'
            }
        },
        trace: {
            title: 'Tool call trace',
            running: 'Running…',
            done: 'Done',
            failed: 'Failed',
            stopped: 'Stopped',
            rejected: 'Rejected',
            approvalBadge: 'Needs approval',
            confirmBadge: 'Needs confirmation',
            step: 'Step {step}',
            arguments: 'Arguments',
            result: 'Result',
            duration: '{ms} ms',
            empty: 'No tool calls in this conversation yet',
            expand: 'Show details',
            collapse: 'Hide details'
        },
        notice: {
            stepLimit: 'Reached the maximum of {max} steps for one task; the task was stopped',
            timeout: 'Task timed out ({seconds} seconds); stopped',
            canceled: 'The task was stopped',
            duplicate:
                'Detected repeated calls of the same tool with identical arguments (more than {max} times); stopped',
            fallback:
                'The current model does not support tool calling; fell back to a normal conversation',
            /* 1.5.8 Wave 3: suggestion mode (REQ-AG-06) */
            fallbackMode:
                'The current model has no native tool calling, so suggestion/confirm mode is used (at most 1 tool per round; it runs only after you confirm).',
            fallbackRoundsLimit: 'Suggestion mode is limited to {max} rounds; the task was stopped'
        },
        /**
         * 1.5.8 Wave 2: approval matrix copy (write-tool diff approval / exec-tool confirmation).
         * The apply/reject and execute/cancel results are fed back to the model as tool messages.
         */
        approval: {
            writeTitle: 'AI requests a write',
            execTitle: 'AI requests to run a command',
            toolLabel: 'Tool',
            targetLabel: 'Target',
            currentDocument: 'Current document',
            newBadge: 'New',
            updateBadge: 'Overwrite',
            sizeHint: 'Content size: {chars} characters',
            diffLabel: 'Line changes',
            replaceLabel: 'Original snippet → new text',
            insertLabel: 'Content to insert',
            positionEnd: 'End of document',
            positionCursor: 'At cursor',
            expandDiff: 'Show diff',
            collapseDiff: 'Hide diff',
            additions: '+{count} lines',
            deletions: '-{count} lines',
            diffTruncated: ' (diff truncated; {count} more lines not shown)',
            diffEmpty: 'No line changes to show',
            apply: 'Apply',
            reject: 'Reject',
            execute: 'Run',
            cancel: 'Cancel',
            writeNote: 'Nothing is applied until you confirm; rejecting changes nothing.',
            editorHint: 'This operation runs in the editor and can be undone at any time (Ctrl+Z).',
            execRisk: 'The command will run in the terminal. Make sure you trust it.',
            commandLabel: 'Command',
            rejectedResult: 'The user rejected this tool call; nothing was modified.',
            execCanceled: 'The user canceled command execution; the command did not run.',
            unavailable: 'The current UI cannot request write approval; this write was canceled.',
            execUnavailable:
                'The current UI cannot request command confirmation; the command did not run.',
            editorUnavailable:
                'The editor is unavailable (no open document or editor not ready); nothing was modified.',
            terminalUnavailable:
                'The terminal is unavailable (cannot open the terminal panel); the command did not run.',
            oldTextNotFound:
                'The original snippet to replace was not found in the current document; nothing was modified.',
            oldTextAmbiguous:
                'The original snippet occurs multiple times in the current document; provide a longer unique snippet and retry.',
            targetNotCurrentDocument:
                'apply_edit only supports the currently open document; nothing was modified.',
            invalidEditPayload:
                'Replacement arguments are incomplete (path/oldText must not be empty).',
            invalidInsertPayload: 'The content to insert must not be empty.',
            unsupportedEditorTool: 'Tool "{toolId}" cannot run inside the editor.',
            invalidCommand: 'The command must not be empty and must be at most {max} characters.'
        },
        /**
         * 1.5.8 Wave 3: plugin tool execution bridge (REQ-AG-07) — names/descriptions and input
         * descriptions for the 15 P0 pure-computation tools (shared by model tool descriptions
         * and the trace UI; the keys are referenced by `plugin-tool-runner.ts` metadata).
         */
        pluginTools: {
            common: {
                textDescription: 'Text to process',
                delimiterDescription: 'CSV delimiter (single character; comma by default)',
                hasHeaderDescription: 'Whether the first row is a header (default true)',
                orderDescription: 'Sort order: asc ascending (default) / desc descending',
                uniqueDescription: 'Whether to de-duplicate (default false; keeps the first line)',
                caseSensitiveDescription: 'Whether the comparison is case-sensitive (default true)',
                trimDescription: 'Whether to trim each line first (default false)',
                urlSafeDescription: 'Use URL-safe Base64 (- and _ instead of + and /)',
                separatorDescription: 'Hex byte separator: none (default) / space',
                valueDescription: 'Timestamp to convert (Unix seconds or ms) or a date string',
                unitOptionalDescription:
                    'Unit: s seconds / ms milliseconds (auto-detected by size)',
                formatDescription: 'Output format: iso ISO string (default) / local local time',
                countDescription: 'How many to generate (1~50; default 1)',
                uppercaseDescription: 'Output in uppercase (default false)',
                bracesDescription: 'Wrap in braces (default false)',
                numericValueDescription: 'Number to convert (a leading minus sign is allowed)',
                fromBaseDescription: 'Source radix (2~36; default 10)',
                toBaseDescription: 'Target radix (2~36; default 16)',
                patternDescription: 'Regular expression (without surrounding slashes)',
                regexInputDescription: 'Input text to match/replace',
                flagsDescription: 'Regex flags (g/i/m/s/u/y; default g)',
                replacementDescription:
                    'Replacement text (supports $1 group references; replace mode)'
            },
            jsonFormat: {
                name: 'JSON formatter',
                description:
                    'Format (2-space indent), minify, or validate JSON text; parse errors include the location',
                modeDescription: 'Mode: format (default) / minify / validate'
            },
            sqlFormat: {
                name: 'SQL formatter',
                description:
                    'Uppercase SQL keywords and re-indent major clauses (simple formatting; semantics unchanged)',
                modeDescription: 'Mode: format (default) / uppercase keywords only'
            },
            csvToHtml: {
                name: 'CSV to HTML table',
                description:
                    'Convert CSV text into an HTML table (quoted fields and HTML escaping supported)'
            },
            textFullwidth: {
                name: 'Full-width / half-width converter',
                description:
                    'Convert between full-width and half-width ASCII characters and spaces',
                modeDescription: 'Mode: to-fullwidth (default) / to-halfwidth'
            },
            textCase: {
                name: 'Text case converter',
                description: 'Uppercase / lowercase / title case / sentence case',
                modeDescription:
                    'Mode: upper (default) / lower / title (word capitals) / sentence (sentence capitals)'
            },
            lineSort: {
                name: 'Sort and de-duplicate lines',
                description:
                    'Sort lines and remove duplicates; supports ascending/descending order, case sensitivity and trimming'
            },
            urlEncode: {
                name: 'URL encoder / decoder',
                description: 'Percent-encode or decode URLs (encodeURIComponent / encodeURI)',
                modeDescription: 'Mode: encode (default) / decode',
                componentDescription:
                    'Whether to encode as a URI component (default true; false uses encodeURI)'
            },
            base64: {
                name: 'Base64 codec',
                description: 'Convert UTF-8 text to/from Base64 with optional URL-safe alphabet',
                modeDescription: 'Mode: encode (default) / decode'
            },
            hex: {
                name: 'Text / Hex codec',
                description:
                    'Convert UTF-8 text to/from hexadecimal (encoding can use space separators)',
                modeDescription: 'Mode: encode (default) / decode'
            },
            timestamp: {
                name: 'Timestamp converter',
                description: 'Convert between Unix timestamps and date strings (ISO / local time)',
                directionDescription:
                    'Direction: to-date timestamp → date (default) / to-timestamp date → timestamp'
            },
            hash: {
                name: 'Hash calculator',
                description:
                    'Compute MD5 / SHA-1 / SHA-256 digests of text (Node crypto in the main process)',
                algorithmDescription: 'Algorithm: md5 / sha1 / sha256 (default sha256)',
                encodingDescription: 'Output encoding: hex (default) / base64'
            },
            uuid: {
                name: 'UUID generator',
                description: 'Generate UUID v4 values (1~50; optional uppercase and braces)'
            },
            radix: {
                name: 'Radix converter',
                description:
                    'Convert integers between arbitrary radixes (2~36) with BigInt semantics'
            },
            textStats: {
                name: 'Text statistics',
                description:
                    'Count characters, lines, words, CJK characters, bytes and the longest line (JSON output)'
            },
            regexTest: {
                name: 'Regex tester',
                description: 'Test regex matches / extract matches / replace text',
                modeDescription: 'Mode: test (default) / match (extract matches) / replace'
            }
        },
        /**
         * 1.5.8 Wave 3: P1 plugin file tools (renderer execution bridge) — model descriptions and
         * approval copy.
         */
        pluginFile: {
            common: {
                pathDescription: 'Input file path (workspace-relative)',
                outputPathDescription:
                    'Output file path (workspace-relative; writing into raw/ is forbidden)',
                passphraseDescription:
                    'Encryption/decryption passphrase (masked in the approval dialog; never logged)',
                imageFormatDescription: 'Output image format: png / jpeg / webp',
                qualityDescription: 'Output quality 0.05~1 (jpeg/webp; default 0.82)',
                maxWidthDescription: 'Maximum width in pixels (default 1280; 0 = no scaling)',
                pdfMaxPagesDescription: 'Maximum pages to extract (1~200; default 50)',
                dataBase64Description: 'File content (Base64; used internally by the file bridge)'
            },
            encrypt: {
                name: 'Encrypt text file',
                description:
                    'Encrypt a text file in the workspace with a passphrase (AES-GCM + PBKDF2) and write the encrypted file',
                passphraseDescription: 'Encryption passphrase (never logged)'
            },
            decrypt: {
                name: 'Decrypt text file',
                description:
                    'Decrypt a Baize-encrypted file with a passphrase and write the plaintext file',
                passphraseDescription: 'Decryption passphrase (never logged)'
            },
            imageCompress: {
                name: 'Compress image',
                description:
                    'Compress an image in the workspace by maximum width and quality (jpeg/webp are lossy; png is only scaled)'
            },
            imageConvert: {
                name: 'Convert image format',
                description: 'Convert an image in the workspace to png / jpeg / webp'
            },
            /** 1.5.8 Wave 4b: PDF text extraction (read-only, nothing written; result truncated to 8 KB) */
            pdfExtract: {
                name: 'Extract PDF text',
                description:
                    'Extract text from a workspace PDF (up to 200 pages; result truncated to 8 KB for the model; nothing is written)'
            },
            bridgeRead: {
                name: 'File read bridge (internal)',
                description:
                    'Read-only bridge used internally by P1 file tools: read a workspace file as Base64'
            },
            bridgeWrite: {
                name: 'File write bridge (internal)',
                description:
                    'Write bridge used internally by P1 file tools: atomically write a workspace file (raw/ forbidden)'
            }
        },
        /**
         * 1.5.8 Wave 3: external tool confirmation dialog (MCP tool approval / plugin file tool
         * approval / suggestion-mode confirmation).
         */
        externalConfirm: {
            mcpTitle: 'AI requests an MCP tool call',
            fileTitle: 'AI requests file processing',
            suggestionTitle: 'AI suggests a tool call',
            toolLabel: 'Tool',
            serverLabel: 'MCP server: {server}',
            paramsLabel: 'Arguments: {params}',
            inputFileLabel: 'Input file: {path}',
            outputFileLabel: 'Output file: {path}',
            passphraseMasked: 'Passphrase: ****** (hidden)',
            imageOptionsLabel: 'Image options: {options}',
            mcpWarning:
                'This tool is provided by an external MCP server and its output is untrusted data. Only run it if you trust the server.',
            fileWarning:
                'File processing happens locally; the output path must stay inside the current workspace and raw/ is forbidden. Verify the paths before continuing.',
            pdfWarning:
                'PDF text extraction parses the file locally and sends the extracted text back to the model (it may contain document content). Nothing is written to disk. Confirm the path and privacy impact.',
            suggestionWarning:
                'The current model has no native tool calling; this call is suggested as JSON by the model. Verify the arguments before running it.',
            confirm: 'Call',
            cancel: 'Cancel',
            unavailable:
                'The current UI cannot request external tool confirmation; this call was canceled.',
            fileExecutorUnavailable:
                'File processing is unavailable (no WebCrypto/canvas in this environment); nothing was modified.'
        },
        /**
         * 1.5.8 Wave 2: AI operation history and rollback (D1 differentiation).
         * The entry lives in the AI panel header; the list comes from redacted main-process audit
         * logs, and rollback restores the pre-write snapshot or deletes a newly created file.
         */
        history: {
            entryTitle: 'AI operation history (view and undo AI writes)',
            entryAria: 'Open AI operation history',
            title: 'AI operation history',
            count: 'Latest {count} rollbackable write operations',
            refresh: 'Refresh',
            loading: 'Loading operation history…',
            loadFailed: 'Failed to load operation history. Try again later.',
            ipcUnavailable: 'The operation history channel is unavailable in this environment',
            empty: 'No AI write operations recorded yet',
            kindCreated: 'New',
            kindUpdated: 'Overwrite',
            rolledBack: 'Undone',
            size: '{bytes} bytes',
            rollback: 'Undo',
            confirmRollback: 'Confirm undo',
            confirmHint: 'Undoing cannot restore this AI write (the snapshot is kept). Undo?',
            cancel: 'Cancel',
            rollbackSuccess: 'Undid AI operation: {target}',
            errorActionNotFound: 'AI operation not found (audit logs may have been cleaned up)',
            errorNotRollbackable: 'This operation was already undone or has no usable snapshot',
            errorSnapshotMissing:
                'The pre-write snapshot was cleaned up; the original content cannot be restored',
            errorTargetNotAllowed: 'The target path failed security validation; undo rejected',
            errorNoWorkspace: 'No workspace is open; cannot undo',
            errorRollbackFailed:
                'Undo failed (IO/permission); the target file may not have been modified'
        },
        error: {
            requestFailed: 'AI request failed. Try again later.',
            executeFailed: 'Tool execution failed: {error}',
            noContent: 'AI returned no content. Try again later.',
            /* 1.5.8 Wave 3: suggestion mode referenced an unknown tool (fed back to the model) */
            fallbackToolMissing:
                'Tool "{tool}" does not exist or is unavailable. Choose another tool from the list.'
        }
    },
    /**
     * 1.5.7 Terminal tool (phase B): terminal panel on the right side of the workspace, laid out
     * like the AI assistant panel. The entry lives in the workspace right sidebar (available in
     * both traditional and LLM Wiki modes); the panel width can be dragged / nudged with the
     * keyboard / reset by double-clicking, and collapsing it returns to the sidebar entry. The
     * working directory is fixed to the currently opened workspace root (resolved by the main
     * process; the renderer never passes a path) and the default shell is the system command
     * prompt.
     */
    terminalPanel: {
        ariaLabel: 'Terminal panel',
        title: 'Terminal',
        entryTitle: 'Open terminal (runs in the current workspace directory)',
        entryAriaLabel: 'Open terminal',
        // 1.5.7 UX tuning (user request): the right sidebar terminal entry is always visible;
        // clicking it toggles between "open" and "collapse" (collapsing only hides the panel;
        // the running session keeps going and the entry reopens it).
        entryCloseTitle: 'Collapse terminal (the session keeps running; click again to reopen)',
        entryClose: 'Collapse terminal',
        cwdLabel: 'Directory',
        shellLabel: 'Shell',
        splitterLabel: 'Resize the terminal panel',
        splitterHint:
            'Drag to resize the terminal panel (arrow keys for fine adjustment, double-click to reset)',
        cwdPending: 'Reading…',
        shellPending: 'Reading…',
        loading: 'Starting terminal…',
        restarting: 'Restarting terminal…',
        createFailed: 'Failed to start terminal: {error}',
        createFailedUnknown: 'Unknown error. Try again later.',
        ipcUnavailable:
            'The main process is unavailable in this environment; the terminal cannot be used',
        retry: 'Retry',
        restart: 'Restart terminal',
        restartProcess: 'Restart process',
        clear: 'Clear screen',
        copy: 'Copy selection',
        paste: 'Paste',
        collapse: 'Collapse terminal panel',
        copied: 'Copied',
        copyEmpty: 'Nothing is selected in the terminal',
        copyFailed: 'Copy failed',
        pasteFailed: 'Paste failed: the clipboard cannot be read',
        exited: 'Process exited (code {code})',
        exitedUnknown: 'Process exited (exit code unknown)'
    },
    /**
     * 1.5.7 UX tuning (user feedback batch A6): three-state "editor / preview / editor+preview"
     * view switch button (at the right of the menu bar; moved from the edit toolbar in batch A6).
     * Shared by traditional and LLM Wiki modes (single source of truth: workspace-layout's
     * currentWorkspaceLayout.viewMode, kept in sync with the View menu F9/F10/F11); the title
     * shows the current view and the click target.
     */
    workspaceModeSwitch: {
        traditional: 'Traditional Workspace',
        llmWiki: 'LLM Wiki'
    },
    viewModeToggle: {
        title: '{current}. Click to {next}.',
        currentEdit: 'Current: editor only',
        currentPreview: 'Current: preview only',
        currentEditPreview: 'Current: editor + preview',
        switchToEdit: 'switch to editor only',
        switchToPreview: 'switch to preview only',
        switchToEditPreview: 'switch to editor + preview'
    },
    /**
     * 1.5.7 LLM Wiki L3: AI compile diff approval UI (Markdown/llm-ingest-diff.vue).
     * Appended after L5's llmWikiPanel block so the two AI surfaces stay independent.
     */
    llmIngest: {
        title: 'AI compile approval',
        loading: 'Compiling the raw source and generating a draft…',
        preparing: 'Preparing…',
        sourceLabel: 'Source material',
        targetLabel: 'Target page',
        newBadge: 'New page',
        updateBadge: 'Update existing page',
        diffLabel: 'Diff between the draft and the target file',
        addCount: '+{count} lines',
        delCount: '-{count} lines',
        truncated:
            'The diff is large, showing the first {count} lines; the full draft will be written.',
        empty: 'The draft is empty and cannot be approved.',
        apply: 'Approve and apply',
        applying: 'Writing…',
        cancel: 'Cancel',
        applied: 'Written to {path}',
        applyFailed: 'Failed to write: {error}',
        loadFailed: 'AI compile failed: {error}',
        notConfiguredHint:
            'Enable the AI assistant and finish its configuration in System Settings -> Features -> AI Assistant first.',
        noWorkspaceHint:
            'Open an LLM Wiki workspace and initialize the raw/ and wiki/ directories first.',
        ipcUnavailable:
            'The main process is unavailable, so AI compile cannot run. Restart the app and try again.',
        close: 'Close',
        retry: 'Retry'
    },
    /**
     * 1.5.7 migration batch M2: batch compile dialog (components/llm-wiki/batch/BatchCompileDialog.vue).
     * Covers the pre-start summary, remote-model privacy prompt, incremental mode, progress and
     * queue controls, per-batch diff approval, manual-edit conflicts (skip / overwrite / review),
     * and the completion summary with single-item retry.
     */
    batchCompile: {
        title: 'Batch compile (raw -> wiki)',
        subtitle:
            'Compile raw/ material within the selected scope: drafts are generated batch by batch and written only after diff approval. Canceling never rolls back applied pages and never writes unapplied drafts.',
        preparing: 'Preparing the compile queue…',
        blockedTitle: 'Batch compile cannot start',
        blockedNotConfigured:
            'The AI assistant is not enabled or has no usable model. Enable it and add a model in System Settings -> Features -> AI Assistant first.',
        blockedConfigReadFailed:
            'Failed to read the AI configuration, so compile availability cannot be confirmed. Try again later or check System Settings -> Features -> AI Assistant.',
        blockedWorkspace:
            'The current workspace has not initialized the raw/ directory. Run "Initialize LLM Wiki" first.',
        blockedNoFiles:
            'No compilable raw material exists in the selected scope (Markdown / text only). Adjust the compile scope and try again.',
        blockedLoadFailed: 'Failed to read the workspace file tree: {error}',
        blockedDetail: 'Details: {detail}',
        blockedRetry: 'Retry',
        openAiConfig: 'Configure AI assistant',
        unknownError: 'Unknown error',
        scopeLabel: 'Compile scope',
        scopeAll: 'All files',
        scopeDirectory: 'Directory: {directory}',
        scopeBatch: 'In batches of {size}',
        degraded:
            'The compile scope payload was incomplete, so this run uses the full compile scope.',
        fileCountLabel: 'Files to compile',
        fileCount: '{count} files',
        aiModelLabel: 'Model for this run',
        aiModelUnknown: 'Default model unavailable',
        remoteTitle: 'Remote model privacy notice',
        remoteBody:
            'This compile sends the content of raw/ material to the configured remote model service ({model}). Make sure the material contains no sensitive information you do not want to send out.',
        remoteContinue: 'Continue compiling',
        remoteLocalHint:
            'Note: AI.INGEST always uses the default model, so this batch cannot switch models per file. To avoid sending data out, switch the default model to a local model in System Settings -> Features -> AI Assistant, then reopen batch compile.',
        incrementalTitle: 'Compile mode',
        incrementalLabel: 'Incremental: compile only new or changed files (recommended)',
        incrementalHint:
            'Files with a compile record whose wiki page is unchanged are skipped without calling the model; manually modified pages are reported as conflicts first.',
        previewSkip: '{count} compiled and unmodified files will be skipped',
        previewConflict:
            '{count} target pages need manual confirmation (manually modified or missing a compile record)',
        // 1.5.8 Wave 4b (REQ-WIKI-02): source-fingerprint incremental compile summary
        previewIncremental: 'Incremental: {skip} skipped / {compile} to compile',
        previewSourceUnchanged:
            'Skipped because the raw source is unchanged and the wiki page was not edited manually',
        previewSourceChanged: '{count} file sources changed and will be recompiled',
        previewFingerprintMissing:
            '{count} compile records lack a source fingerprint (legacy records) and will compile once',
        previewForceAll:
            'Force full recompile: ignore source fingerprints and compile records; regenerate every target',
        summaryIncrementalSkipped:
            'Incrementally skipped {count} (source unchanged, page unmodified)',
        recompileAllLabel: 'Recompile all files',
        recompileAllHint:
            'Ignore existing compile records and regenerate drafts for every target file (slower, more model calls).',
        start: 'Start compiling',
        cancel: 'Cancel',
        cancelRun: 'Cancel compile',
        pause: 'Pause',
        pausePending: 'Will pause after the current file finishes',
        pausedHint: 'Paused (the current file finished; unapplied drafts are not written to disk)',
        resume: 'Resume',
        progressLabel: 'Batch compile progress',
        progress: 'Processed {processed}/{total}',
        batchProgress: 'Batch {current}/{total}',
        currentFile: 'Current file: {path}',
        none: 'None',
        statusPending: 'Pending',
        statusSkipped: 'Skipped (incremental)',
        statusGenerating: 'Generating',
        statusWaiting: 'Awaiting approval',
        statusApplying: 'Writing',
        statusApplied: 'Written',
        statusSkippedManual: 'Skipped',
        statusConflictSkipped: 'Skipped on conflict',
        statusFailed: 'Failed',
        statusCanceled: 'Canceled',
        approvalTitle: 'Approve this batch',
        approvalCount: '{count} item(s) awaiting approval',
        approvalListLabel: 'Draft approval list',
        approvalSelectHint:
            'Select a file in the list to inspect its diff, then apply or skip each item; the next batch starts after all items are handled.',
        conflictBadge: 'Conflict',
        conflictTitle: 'Manual modification conflict detected',
        conflictManualEdit:
            'The target page was manually modified after the last AI compile; applying directly overwrites that manual work.',
        conflictManualCreate:
            'The target page exists but has no AI compile record (manually created or produced by an older version); applying directly overwrites its current content.',
        conflictSourceMismatch:
            'The target page records a different source than this raw file; applying directly may overwrite another source compile result.',
        conflictUnverified:
            'The target page could not be read, so manual modifications cannot be ruled out.',
        conflictSkip: 'Skip this file',
        conflictOverwrite: 'Overwrite anyway',
        conflictReviewHint:
            'Alternatively, review the diff below and click "Apply this item" to confirm the overwrite manually.',
        applyItem: 'Apply this item',
        applying: 'Writing…',
        skipItem: 'Skip this item',
        applyFailed: 'Failed to write: {error}',
        summaryTitle: 'Batch compile finished',
        summaryApplied: 'Written: {count}',
        summarySkipped: 'Skipped: {count}',
        summaryConflictSkipped: 'Skipped on conflict: {count}',
        summaryFailed: 'Failed: {count}',
        summaryCanceled: 'Canceled: {count}',
        canceledTitle: 'Batch compile canceled',
        canceledHint:
            'Already applied content is not rolled back; unapplied drafts are not written to disk.',
        failedListTitle: 'Failures (retry individually)',
        skippedListTitle: 'Skipped files',
        retry: 'Retry',
        retrying: 'Retrying…',
        restartAll: 'Recompile all',
        openWikiHome: 'Open compile result',
        openWikiHomeEmpty: 'No wiki page available to open',
        openWikiHomeFailed: 'Failed to open the wiki page; open it from the file explorer later.',
        ipcUnavailable:
            'The main process is unavailable, so batch compile cannot run. Restart the app and try again.',
        noWorkspace: 'No workspace is open, so batch compile cannot run.',
        invalidTree: 'The workspace file tree data is invalid. Refresh and try again.',
        treeTimeout: 'Timed out while reading the workspace file tree. Try again later.',
        invalidIngestResult: 'The AI compile result is incomplete. Try again later.',
        invalidApplyResult: 'The write result is incomplete. Try again later.',
        close: 'Close'
    },
    /**
     * 1.5.7 LLM Wiki L4: relationship graph dialog (components/Graph/GraphDialog.vue).
     * Appended after L3 llmIngest so existing knowledge-base / AI panel entries stay untouched.
     */
    graphDialog: {
        title: 'Relationship graph',
        menuLabel: 'Relationship graph',
        filterLabel: 'Scope',
        filterAll: 'All files',
        filterWiki: 'Wiki pages only',
        summary: '{files} files · {edges} relationships',
        summaryFiltered: 'Showing {shown}/{total} files · {edges} relationships',
        truncated:
            'Too many nodes/relationships, so the graph is truncated by link count ({shownNodes}/{totalNodes} nodes, {omittedEdges} relationships omitted); switch to "Wiki pages only" to narrow the scope.',
        loading: 'Loading the workspace index and computing the graph…',
        noWorkspace: 'Open a workspace folder before viewing the relationship graph',
        emptyWorkspace: 'The workspace has no indexable Markdown / TXT files',
        emptyWiki:
            'No pages under wiki/ in this workspace (switch to "All files" to browse everything)',
        emptyGraph: 'No file nodes to display in the current scope',
        emptyLinks:
            'No resolvable Wiki links in this workspace yet (use [[page name]] in a note to create links)',
        loadFailed: 'Failed to load the workspace index. Try again later.',
        retry: 'Retry',
        refresh: 'Refresh index',
        refreshing: 'Refreshing the workspace index…',
        refreshFailed: 'Failed to refresh the index; showing the previous snapshot',
        openFailed: 'Failed to open the file. Try again later.',
        opened: 'Opened: {title}',
        close: 'Close',
        canvasLabel:
            'Relationship graph canvas: drag to pan, scroll to zoom, click a node to open the file',
        panelLabel: 'Graph relationship details',
        edgePanelTitle: 'Link relationship',
        edgeSource: 'Source',
        edgeTarget: 'Target',
        edgeOccurrenceCount: 'Occurrences',
        edgeOccurrenceListLabel: 'Link occurrence list',
        nodePanelTitle: 'Node details',
        nodeDegree: 'Connections: {count}',
        nodeTags: 'Tags',
        legendTitle: 'How to use',
        legendPan: 'Drag empty space to pan the canvas',
        legendZoom: 'Scroll or use the buttons at the top right to zoom',
        legendNodeClick: 'Click a node to open the corresponding file',
        legendEdge: 'Hover or click a line to inspect the relationship',
        legendWikiFilter: 'Switch to "Wiki pages only" to focus on pages under wiki/',
        zoomGroupLabel: 'Graph zoom',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        zoomReset: 'Reset zoom'
    },
    /**
     * 1.5.7 LLM Wiki L4: embed raw/ source material dialog
     * (components/Markdown/embed/EmbedDialog.vue). The file list comes from the existing
     * directory-tree IPC event, preview reuses FILE.READ_HTML, insertion reuses A8.
     */
    embedDialog: {
        title: 'Embed raw source material',
        workspace: 'Workspace: {path}',
        workspaceUnknown: 'Workspace file tree',
        summary: '{count} embeddable files',
        loading: 'Reading the workspace file tree…',
        timeout:
            'Timed out while reading the workspace file tree (the workspace may not be open). Open a workspace and try again.',
        ipcUnavailable:
            'The main process is unavailable, so the file tree cannot be read. Restart the app and try again.',
        invalidTree: 'The workspace file tree payload is invalid. Refresh and try again.',
        loadFailed: 'Failed to read the workspace file tree. Try again later.',
        retry: 'Retry',
        noWorkspace: 'Open a workspace folder before reading raw/ files',
        emptyRaw:
            'This workspace has not initialized the raw/ directory yet. Run "Initialize LLM Wiki" first.',
        emptyFiles:
            'No embeddable files in raw/ yet (Markdown / text / image / PDF / HTML are supported)',
        listLabel: 'raw/ file list',
        previewTitle: 'Read-only preview',
        previewEmpty: 'Select a file on the left to preview it',
        previewLoading: 'Reading file content…',
        previewFailed: 'Failed to read the file content. Try again later.',
        previewTruncated: 'The file is long, so only the first {count} characters are shown',
        previewOther: 'This file type cannot be previewed inline; insert a reference link instead',
        activeFile: 'Insert into: {path}',
        noActiveFileHint: 'No file open: open a wiki/ page before inserting a reference',
        noActiveFile: 'Open a wiki/ page before inserting a raw/ reference',
        differentDrive:
            'The raw/ file and the current file are on different drives, so a relative path cannot be built',
        editorUnavailable: 'No editor is available. Open and focus a note first.',
        insert: 'Insert into editor',
        inserted: 'Inserted the Markdown reference into the current editor',
        insertFailed: 'Insert failed. Make sure the editor is editable and try again.',
        copy: 'Copy Markdown',
        copied: 'Copied',
        copyFailed: 'Copy failed. Check the system clipboard permission.',
        kindText: 'Text',
        kindImage: 'Image',
        kindOther: 'Other',
        kindTextBadge: 'T',
        kindImageBadge: 'I',
        kindOtherBadge: 'O',
        refresh: 'Refresh list',
        close: 'Close'
    },
    /**
     * 1.5.8 Wave 4a: AI native editing (REQ-AI-EDIT-01/02/03).
     *
     * The single source of truth for the 30 action metadata entries lives in
     * `src/shared/constants/ai/ai-edit-actions.ts`; this dictionary only provides copy
     * for `categories.*` and `actions.<id>.name/description` keys resolved from it.
     */
    aiEdit: {
        menuTitle: 'AI Edit',
        categories: {
            rewrite: 'Rewrite',
            translate: 'Translate',
            structure: 'Structure',
            generate: 'Generate',
            analyze: 'Analyze'
        },
        actions: {
            rewrite: {
                name: 'Rewrite',
                description: 'Rewrite more clearly while keeping the original meaning'
            },
            polish: {
                name: 'Polish',
                description: 'Improve grammar and wording for smoother, more natural text'
            },
            proofread: {
                name: 'Proofread',
                description: 'Fix typos, punctuation and grammar mistakes'
            },
            condense: {
                name: 'Condense',
                description: 'Compress the text while keeping the key points'
            },
            expand: {
                name: 'Expand',
                description: 'Add details and examples to make the content complete'
            },
            tone: {
                name: 'Adjust tone',
                description: 'Rewrite in a formal, professional written style'
            },
            'remove-redundancy': {
                name: 'Remove redundancy',
                description: 'Delete repeated or redundant wording while keeping useful information'
            },
            'translate-en': {
                name: 'Translate to English',
                description: 'Translate to English while preserving Markdown structure'
            },
            'translate-zh': {
                name: 'Translate to Chinese',
                description: 'Translate to Simplified Chinese while preserving Markdown structure'
            },
            bilingual: {
                name: 'Bilingual layout',
                description: 'Produce a paragraph-by-paragraph bilingual layout'
            },
            glossary: {
                name: 'Extract glossary',
                description: 'Extract terms into a table with suggested translations'
            },
            table: {
                name: 'Convert to table',
                description: 'Convert the text into a Markdown table'
            },
            flowchart: {
                name: 'Convert to Mermaid flowchart',
                description: 'Convert processes or steps into a Mermaid flowchart'
            },
            'sequence-mindmap': {
                name: 'Convert to sequence/mind map',
                description: 'Convert interactions or hierarchy into a Mermaid diagram'
            },
            'list-todo': {
                name: 'Convert to list/todo',
                description: 'Turn the text into a list or task checklist'
            },
            'code-block': {
                name: 'Convert to code block',
                description: 'Infer the language and wrap the content in a fenced code block'
            },
            'format-snippet': {
                name: 'Format snippet',
                description: 'Format JSON/YAML/XML/SQL snippets consistently'
            },
            'front-matter': {
                name: 'Generate front matter',
                description: 'Generate YAML front matter for the current note'
            },
            summary: {
                name: 'Summary',
                description: 'Generate an overview and key-point summary (insertable at the top)'
            },
            title: {
                name: 'Generate titles',
                description: 'Suggest candidate titles for the content'
            },
            outline: {
                name: 'Generate outline',
                description: 'Generate a hierarchical outline with section highlights'
            },
            'continue-writing': {
                name: 'Continue writing',
                description: 'Continue writing based on the existing context'
            },
            'qa-pairs': {
                name: 'Generate Q&A pairs',
                description: 'Generate knowledge-card question and answer pairs'
            },
            'table-data': {
                name: 'Generate table data',
                description: 'Generate table data from the description'
            },
            keywords: {
                name: 'Extract keywords/tags',
                description: 'Suggest keywords and tags'
            },
            todos: {
                name: 'Extract todos',
                description: 'Extract an actionable todo list from the content'
            },
            'reading-outline': {
                name: 'Reading notes outline',
                description: 'Generate a structured reading-notes outline'
            },
            critique: {
                name: 'Critical review',
                description: 'Point out logic gaps, questionable facts and improvements'
            },
            backlinks: {
                name: 'Backlink suggestions',
                description: 'Suggest bidirectional links to create'
            },
            'style-check': {
                name: 'Writing style check',
                description: 'Report style issues with rewrite suggestions'
            }
        },
        dialog: {
            title: 'AI Edit: {action}',
            genericTitle: 'AI Edit',
            actionLabel: 'Action',
            inputSelection: 'Selected text ({chars} chars)',
            inputDocument: 'Whole document ({chars} chars)',
            attempt: 'Attempt {attempt}/{max}',
            inputTruncated: 'The input was too long and has been truncated to {chars} characters',
            outputTruncated: 'The generated result was too long and has been truncated',
            generating: 'Generating…',
            generatingHint: 'Long-text actions may take a while; you can cancel at any time',
            replaceSelection: 'Apply mode: replace the selected text',
            insertAtStart: 'Apply mode: insert at the document start (after front matter)',
            insertAtEnd: 'Apply mode: append to the document end',
            applyHint:
                'You can undo the applied change with Ctrl+Z in the editor; canceling leaves the document untouched.',
            invalidHint:
                'Retry to let the model generate again, or cancel (the document will not be modified).',
            applying: 'Applying changes…',
            cancel: 'Cancel',
            retry: 'Retry',
            apply: 'Apply',
            close: 'Close',
            success: 'AI edit applied (press Ctrl+Z to undo)'
        },
        status: {
            busy: 'Another AI edit action is running. Please try again later.',
            rawReadonly:
                'Files under raw/ are read-only and cannot be AI-edited. Edit pages under wiki/ instead.',
            noModel:
                'No AI model is configured. Add and enable a model in Settings → AI Assistant first.',
            openAiSettings: 'Open AI settings',
            noSelection:
                'This action requires selected text. Select the paragraph to process first.',
            inputEmpty:
                'Nothing to process: select some text or open a note that contains content.',
            editorUnavailable: 'The editor is not available, so the change cannot be applied.',
            timeout: 'The AI request timed out. Please retry.',
            canceled: 'AI edit canceled.',
            requestFailed: 'AI request failed: {error}',
            unknownAction: 'Unknown AI edit action.',
            retryLimit: 'The retry limit has been reached. Please try again later.',
            invalidInput: 'Invalid AI edit input.',
            oldTextNotFound:
                'The original text has changed and could not be located (the document was not modified).',
            oldTextAmbiguous:
                'The original text appears more than once, so the change was canceled to avoid editing the wrong place (the document was not modified).'
        },
        validation: {
            empty: 'The model returned an empty result. Please retry.',
            markdownFence:
                'Markdown code fences are unbalanced, so the result may be incomplete. Please retry.',
            tableInvalid:
                'No valid Markdown table found (a header row, an alignment row and at least 2 columns are required). Please retry.',
            mermaidInvalid:
                'No valid Mermaid diagram found (the first line must be a diagram keyword such as graph/flowchart/sequenceDiagram/mindmap). Please retry.',
            yamlInvalid:
                'No valid YAML front matter found (key/value lines wrapped by ---). Please retry.'
        }
    },
    /**
     * 1.5.8 Wave 4b: LLM Wiki maintenance dialog (broken links / orphan pages / raw management).
     * Entries: three command palette commands + "Fix broken links" on the migration result page;
     * every write operation requires confirmation and can be rolled back.
     */
    llmWikiMaintenance: {
        title: 'LLM Wiki maintenance',
        tabsLabel: 'Maintenance sections',
        tabLinks: 'Broken links',
        tabOrphans: 'Orphan pages',
        tabRaw: 'raw management',
        close: 'Close',
        refresh: 'Refresh',
        retry: 'Retry',
        loading: 'Loading…',
        unknownError: 'Unknown error',
        ipcUnavailable: 'The main process is unavailable. Restart the app and try again.',
        noWorkspace: 'Open a workspace folder first (an LLM Wiki workspace is required).',
        linksTitle: 'Fix broken links (writes wiki/ only; raw/ is never modified)',
        linksDescription:
            'Scan wiki/ pages for links whose targets no longer exist, resolve suggested targets from raw/ copies or wiki/ pages, then preview and atomically rewrite them in one batch (snapshot before writing, rollback supported).',
        linksScan: 'Scan broken links',
        linksRescan: 'Rescan',
        linksPreviewSummary:
            '{total} broken links found; the fixable ones are listed below (at most {limit})',
        linksEmpty: 'No auto-fixable broken links found.',
        linksFileHeader: 'File',
        linksTargetHeader: 'Link',
        linksOldHeader: 'Old target',
        linksNewHeader: 'New target',
        linksZoneRaw: 'raw',
        linksZoneWiki: 'wiki',
        linksApply: 'Apply fixes',
        linksApplying: 'Writing…',
        linksApplyConfirm:
            'Fix {links} broken links? This modifies {files} wiki/ pages (snapshots are taken first and can be rolled back).',
        linksApplyConfirmBtn: 'Fix now',
        linksApplied: 'Fixed {links} links in {files} pages (log: {logId})',
        linksApplyFailed: 'Fix failed: {error}',
        linksRollback: 'Roll back last fix',
        linksRollingBack: 'Rolling back…',
        linksRollbackConfirm:
            'Roll back the latest broken-link fix? The affected wiki/ pages are restored to their pre-fix content.',
        linksRollbackConfirmBtn: 'Roll back',
        linksRolledBack: 'Restored {count} pages',
        linksRollbackFailed: 'Rollback failed: {error}',
        linksResultPartial: '{failed} pages failed:',
        orphansTitle: 'Clean orphan pages (raw source deleted)',
        orphansDescription:
            'Scan the front matter `source` field of wiki/ pages and list pages whose raw source no longer exists. Archive/delete moves pages to dedicated workspace folders (wiki/.archive, wiki/.trash) and can be rolled back.',
        orphansScan: 'Scan orphan pages',
        orphansRescan: 'Rescan',
        orphansEmpty: 'No orphan pages found.',
        orphansSummary: '{total} orphan pages in total',
        orphansPageHeader: 'Wiki page',
        orphansSourceHeader: 'Deleted source',
        orphansSelect: 'Select',
        orphansArchive: 'Archive',
        orphansDelete: 'Delete',
        orphansArchiving: 'Archiving…',
        orphansDeleting: 'Deleting…',
        orphansConfirmArchive: 'Archive the {count} selected orphan pages into wiki/.archive/?',
        orphansConfirmDelete:
            'Delete the {count} selected orphan pages into wiki/.trash/? You can restore them with "Roll back".',
        orphansConfirmBtn: 'Confirm',
        orphansCancelBtn: 'Cancel',
        orphansArchived: 'Archived {count} pages into {destination}',
        orphansDeleted: 'Deleted {count} pages into {destination}',
        orphansCleanFailed: 'Cleanup failed: {error}',
        orphansRollback: 'Roll back last cleanup',
        orphansRollbackConfirm:
            'Roll back the latest orphan cleanup? Pages are moved back to their original locations (skipped if occupied).',
        orphansRolledBack: 'Restored {count} pages',
        orphansRollbackFailed: 'Rollback failed: {error}',
        rawTitle:
            'Controlled raw management (the only controlled write path; normal editing stays read-only)',
        rawDescription:
            'List raw/ files. Rename/delete/archive only move files and never modify their content. Deleted files go to raw/.trash/, archived files to raw/.archive/, and the last operation can be rolled back.',
        rawScan: 'Refresh list',
        rawEmpty: 'There are no files under raw/.',
        rawSummary: '{count} files in total',
        rawTruncated: 'Too many files; only the first {count} are shown.',
        rawNameHeader: 'File name',
        rawSizeHeader: 'Size',
        rawTimeHeader: 'Modified',
        rawRename: 'Rename',
        rawRenameHint:
            'Only the file name is changed (same folder); references inside pages are not updated and may break. Check them manually.',
        rawRenameInput: 'New file name',
        rawRenameConfirmBtn: 'Rename',
        rawCancel: 'Cancel',
        rawRenameSuccess: 'Renamed: {path}',
        rawRenameFailed: 'Rename failed: {error}',
        rawDelete: 'Delete',
        rawArchive: 'Archive',
        rawDeleting: 'Deleting…',
        rawArchiving: 'Archiving…',
        rawConfirmDelete:
            'Move "{name}" to raw/.trash/? You can restore it with "Roll back last operation".',
        rawConfirmArchive:
            'Archive "{name}" into raw/.archive/? You can restore it with "Roll back last operation".',
        rawConfirmBtn: 'Confirm',
        rawDeleteSuccess: 'Moved to recycle folder: {path}',
        rawArchiveSuccess: 'Archived: {path}',
        rawManageFailed: 'raw operation failed: {error}',
        rawRollback: 'Roll back last operation',
        rawRollbackConfirm:
            'Roll back the latest raw operation? The file is moved back to its original location.',
        rawRolledBack: 'Restored: {path}',
        rawRollbackFailed: 'Rollback failed: {error}'
    }
}

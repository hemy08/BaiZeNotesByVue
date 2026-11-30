/**
 * dialogMain namespace (en)
 * Titles, buttons, labels, placeholders, hints and dynamic messages of the
 * main-process HTML dialogs (src/main/dialogs/**).
 */
export default {
    common: {
        alreadyExists: {
            title: 'Error!',
            message: 'Something went wrong',
            detail: 'A dialog of the same kind is already open. Please close it first!'
        }
    },
    // Feedback 2026-11-27: minimize / maximize / restore buttons in the top-right of non-modal tool windows (BaseDialog)
    toolWindow: {
        minimize: 'Minimize',
        maximize: 'Maximize',
        restore: 'Restore'
    },
    // Feedback 2026-11-27: plugin tools panel top bar title (PluginTools)
    pluginTools: {
        title: 'Plugin Tools'
    },
    confirmDelete: {
        title: 'Confirm',
        message: 'Are you sure you want to delete [{path}]?',
        yes: 'Yes',
        no: 'No'
    },
    createFileFolder: {
        windowTitle: 'New',
        title: 'New',
        nameLabel: 'Name:',
        namePlaceholder: 'Enter a name',
        fileSuffixHint: 'Default file extension: .md',
        nameRequired: 'Name cannot be empty',
        createFailed: 'Failed to create "{name}": {error}'
    },
    rename: {
        windowTitle: 'Rename',
        title: 'Rename',
        newNameLabel: 'New name:',
        newNamePlaceholder: 'Enter a new name',
        nameRequired: 'New name cannot be empty',
        renameFailed: 'Failed to rename "{path}": {error}'
    },
    shortcutKeys: {
        windowTitle: 'Keyboard Shortcuts - BaiZe Notes',
        title: 'Keyboard Shortcuts',
        intro: 'Shortcuts available in the current version; some of them work when the editor is focused.',
        close: 'Close',
        groups: {
            file: 'File',
            edit: 'Edit',
            format: 'Markdown Format',
            view: 'View'
        },
        items: {
            newFile: 'New file / folder',
            openFolder: 'Open folder',
            save: 'Save current file',
            reload: 'Reload from disk',
            relaunch: 'Restart application',
            exit: 'Quit application',
            undo: 'Undo',
            redo: 'Redo',
            cut: 'Cut',
            copy: 'Copy',
            paste: 'Paste',
            pasteImage: 'Paste image from clipboard',
            find: 'Find',
            replace: 'Replace',
            goLine: 'Go to line',
            headings: 'Heading 1 - 6',
            bold: 'Bold',
            italic: 'Italic',
            underline: 'Underline',
            strikethrough: 'Strikethrough',
            keyboard: 'Keyboard key style',
            link: 'Insert link',
            editMode: 'Editor only',
            previewMode: 'Preview only',
            editPreviewMode: 'Editor + preview',
            devTools: 'Developer tools'
        }
    },
    helpContactUs: {
        windowTitle: 'Contact us',
        title: 'Contact us',
        authorDesc: 'BaiZe Notes developer',
        emailLabel: 'Email',
        issueLabel: 'Feedback',
        issueAction: 'Submit an issue or suggestion',
        footer: 'Thank you for using BaiZe Notes'
    },
    updateLog: {
        windowTitle: 'Update log - BaiZe Notes',
        title: 'Update log - BaiZe Notes',
        heading: 'Update log',
        updateDate: 'Updated: November 15, 2026 · Version 1.3.0',
        updateSummary:
            'This release delivers security hardening, i18n, local preview rendering and architecture consolidation: 105 of 127 audit items fully fixed, 22 partially fixed, with all quality gates green',
        highlightsTitle: '1.3.0 Major Updates',
        highlights: {
            h1: 'Security hardening: P0 attack chain closed (DOMPurify sanitization + IPC sender/path validation + navigation guard + CSP)',
            h2: 'Internationalization: full zh-CN / en-US support with instant switching (12 namespaces)',
            h3: 'Preview performance: single-hop local rendering (IPC 4→0) + inline code highlight ~124× faster + KaTeX cache',
            h4: 'Local image preview fixed: relative images/ paths now render correctly',
            h5: 'Architecture: single IPC channel source (123→86), one-time registration, listener ledger, single config source',
            h6: 'Quality gates: typecheck 0 errors, ESLint 0/0, audit 0 vulnerabilities, 2243 test cases passing',
            h7: 'Package size: installer 233MB → 109.8MB (-53%); 10,403 lines of dead code removed'
        },
        groups: {
            coreFramework: 'Core framework',
            electronEcosystem: 'Electron ecosystem',
            editorRendering: 'Editor & rendering',
            dataTools: 'Data & utility libraries',
            devTools: 'Development tools'
        },
        table: {
            dependency: 'Dependency',
            oldVersion: 'Old version',
            newVersion: 'New version',
            type: 'Type'
        },
        typeLabels: {
            major: 'Major',
            minor: 'Minor',
            patch: 'Patch',
            keep: 'Kept',
            added: 'Added',
            removed: 'Removed'
        },
        codeFixesTitle: 'Code adaptations',
        codeFixes: {
            materialRender:
                'mkdocs-material: admonition/tabbed set rebuilt as native markdown-it block plugins',
            editorOptions:
                'preview-markdown-it.ts: highlightAuto disabled (auto:false) with highlight guard',
            hemyEditorRender:
                'preview-local-render.ts: local image file:// URL conversion (toFileUrl + encodeURI)',
            tsconfigWeb: 'tsconfig.*: noImplicitAny enabled with 46 implicit any diagnostics fixed',
            vitest: 'tsconfig.test.json: test directory included in typecheck (235 diagnostics fixed)',
            encryptDecrypt:
                'DOMPurify config: file: protocol added to URI allowlist (local image src no longer stripped)',
            useConfigStore: 'CSP: img-src allows file: for local relative images',
            preloadTypes:
                'IPC channels: 123→86 unified as baize:<domain>:<name> with dead channels removed',
            quickLinkXss:
                'Security: TOC/NaviTab/Mermaid preview v-html removed or sanitized (XSS hardening)',
            cleanup: '10,403 dead-code lines removed; main bundle -44%; @ts-ignore cleared'
        },
        verifyTitle: 'Verification results',
        verify: {
            typescriptNode: 'TypeScript (main+preload): 0 errors',
            typescriptWeb: 'TypeScript (renderer): 0 errors',
            eslint: 'ESLint: 0 errors / 0 warnings',
            unitTests: 'Unit tests: 133 files / 2243 cases passed',
            audit: 'Dependency audit: 0 vulnerabilities (all & prod)',
            build: 'Packaging: installer 109.8MB (-53%)'
        },
        footer: 'BaiZe Notes v1.3.0 · Built with Electron 43 + Vue 3.5 + TypeScript 6.0'
    },
    releaseNotes: {
        windowTitle: 'Release v{version} - BaiZe Notes',
        notFound: 'No release notes found for version {version}',
        releaseDate: 'Release date: {date}',
        footer: 'BaiZe Notes v{version} · {date}',
        featuresTitle: 'New features',
        fixesTitle: 'Bug fixes',
        improvementsTitle: 'Improvements',
        techStackTitle: 'Tech stack',
        // REL-16: 1.6.1 is still in development (latest released version is 1.6.0); content will be finalized at release.
        v161: {
            title: '1.6.1 Theme Legibility and Theme Cleanup',
            highlights: {
                h1: 'Light theme cards and editor backgrounds are now distinguishable: card and hover backgrounds of light themes use theme-tinted light surfaces, so the difference is visible when the editor follows the app theme',
                h2: 'Theme cleanup: added four app themes (Warm Sand Paper, Night Voyage, Mist Pine and Terracotta) while removing/merging eight overlapping themes, keeping 26 in total (11 light + 8 dark + 7 eye-care)',
                h3: 'Old config fallback: a config that points to a removed theme now falls back to the default theme "Baize Violet" at startup, with no manual migration; theme cards and semantics follow correctly',
                h4: 'Gates synced: the theme contrast gate is now 26 themes × 6 checks = 156 items plus 26 grouping-consistency checks; 20 help screenshots were re-captured and the HTML/PDF rebuilt'
            },
            features: {
                f1: 'Four new themes: Warm Sand Paper (#F4F1EA / #FFFDF8 / #6D5AE0), Night Voyage (#0B1220 / #121C2D / #E0A458), Mist Pine (#EDF3EE / #F7FAF7 / #3F7D68) and Terracotta (#F8EEE8 / #FFEDE2 / #B55432); theme-config, ThemeType, light/dark groups and the Chinese/English themeNames were synced as the four sources of truth',
                f2: 'Removed/merged eight overlapping themes: Warm White (warm), Fresh Minimal (light), Baize Beast (baize-beast), Baize Mirror Light/Dark (baize-mirror-light / baize-mirror-dark), Baize Icon (icon), Coral Sun (coral) and Mint Breeze (mint); registry, type union, groups and Chinese/English dictionary entries were removed together with no orphan keys',
                f3: 'Theme contrast gate converged: 26 themes × 6 contrast checks = 156 items plus 26 grouping-consistency checks; all 26 card backgrounds stay pairwise unique and the 11 light themes keep a pairwise RGB distance of at least 8',
                f4: 'Help docs synced: 20 help screenshots re-captured (webp plus png for PDF) and the HTML/PDF regenerated, so the screenshots match the current themes'
            },
            improvements: {
                i1: 'Color-legibility regression tests updated for the cleanup: 26 card backgrounds pairwise unique, the 11 light themes keep a pairwise RGB distance of at least 8, hover differs from the card surface, and a removed theme id now reads back as the default theme baize',
                i2: 'The renderer normalizes an invalid/removed currentTheme to the default theme baize when reading the theme config and syncs it into the in-memory config; the main process normalizeThemeType falls back to baize for any non-registry value',
                i3: 'Synced the E2E theme card count (26 themes; 11 light / 8 dark / 7 eye-care) and unit/contract/i18n/visual counts; the quality baseline now records 492 test files / 9,252 cases',
                i4: 'Unified the 26-theme (11 light) wording across README, the DESIGN documentation and the development standard; historical reports keep their point-in-time numbers'
            },
            fixes: {
                x1: 'Fixed light themes whose card background was too close to the page background, making cards and editor backgrounds hard to distinguish',
                x2: 'Removed the eight overlapping themes and converged to 26 themes; a config pointing to a removed theme falls back to the default theme baize, avoiding broken leftover theme ids'
            }
        },
        // REL-16: 1.6.0 was released on 2026-11-30; keep it in the same order/source as CHANGELOG, RELEASE-NOTES and the menus.
        v160: {
            title: '1.6.0 Engineering Structure Governance and Release Docs Wrap-up',
            highlights: {
                h1: 'Directory structure governance: about 660 files reorganized under a "no more than 20 direct files per directory" rule with about 4,000 references updated; move-only equivalence checks passed with zero behavior change',
                h2: 'Directory-size CI gate: added check-dir-size.js (npm run dir:check) enforcing at most 20 direct files per directory; all 179 directories pass and the check runs as a dedicated CI quality-gate step',
                h3: 'Release documentation chain completed: Help → Release Notes now includes 1.5.7, 1.5.8 and 1.6.0 (19 → 22 entries), aligned with CHANGELOG, RELEASE-NOTES and the menus',
                h4: 'Help docs re-captured and rebuilt: 20 help screenshots were re-captured and the HTML/PDF regenerated; the old Admonition insert dialog was removed while Markdown admonition rendering and the Material syntax dialog remain'
            },
            features: {
                f1: 'Governance covered tests/unit (273 files into 33 domain folders), main/utils (42 into 6 + 5 subfolders), main/ipc (32 into 5 + 5), shared/constants (25 into 4) and build (24 into 7); package.json, CI and build/test config paths were synced',
                f2: 'The directory-size check is a 388-line script with 15 unit tests and runs as a dedicated CI quality-gate step; it scans src/, tests/, build/ and e2e/, excludes node_modules, out, .git and dist, and does not follow symlinks',
                f3: 'The in-app release notes and version submenu keep the same order (newest first): the Chinese and English entries for 1.5.7, 1.5.8 and 1.6.0 are structurally symmetric, and menu actions map to main-process handlers one by one',
                f4: 'After a broken selector was fixed, the help screenshot script re-captured 20 screenshots (webp plus png for PDF); Admonition-related images were deleted and the help HTML/PDF were regenerated by the build scripts'
            },
            improvements: {
                i1: 'UiTable dropped the unused editable prop and dead branch, making the read-only path the main path; TableEditorDialog dropped the redundant editable attribute and a regression test now asserts read-only tables always render',
                i2: 'Fixed 48 files of accumulated Prettier drift; cleaned 70 stale old-path references in source and test comments across 59 files (historical reports stay as snapshots)',
                i3: 'Unified baseline numbers across README, the development standard and the report index (35 Markdown reports / 36 HTML pages) and ignored other package-manager lock files (package-lock.json is the only lock file)',
                i4: 'This release contains no UI visual redesign: the UI 2.0 design baseline (docs/design/ui-2.0/ design docs and screen inventory) is ready, and visual work continues in later releases'
            },
            fixes: {
                x1: 'Fixed stale E2E assertions: the app theme count now expects 30 themes (was 28), the preview top-level async chunk shape assertion was updated, and a broken help screenshot selector was fixed',
                x2: 'Fixed order-dependent startup-restore E2E false positives by filtering only known Monaco internal-service initialization noise and recording a diagnostic annotation; all other uncaught errors still fail and no retries are used'
            }
        },
        v158: {
            title: '1.5.8 AI Assistant Capability Evolution',
            highlights: {
                h1: 'AI assistant tool calling (Agent): reads workspace files, searches the wiki, inspects the current document and selection, and completes multi-step tasks; the tool-call trace is visible and can be stopped at any time',
                h2: 'Safe and controllable writes: line-level diffs are shown before writing wiki pages, rewriting selections or inserting generated content, and changes apply only after confirmation (undoable); the raw/ source area is never written',
                h3: 'Operation history and rollback + external MCP tools: every AI write can be reviewed and undone in one click (snapshot taken before writing); the MCP client supports HTTP and stdio servers',
                h4: 'AI calls built-in plugin tools (15 pure-compute tools plus file encryption, image and PDF) and drives the terminal: commands run only in the visible terminal panel with confirmation and risk hints'
            },
            features: {
                f1: 'Agent tool set: 10 read-only tools, 4 write tools and 1 execution tool; writes require diff approval and commands require confirmation, while rejected or cancelled actions are fed back to the model and the loop continues',
                f2: 'AI editing with 30 actions: rewrite, polish, proofread, shorten, expand, adjust tone, translate, bilingual comparison, glossary, to table, to diagram, summary and more; entry points are the editor context menu AI Edit and the command palette',
                f3: 'MCP client: Settings → AI Settings → MCP → MCP Client adds HTTP or stdio servers (stdio disabled by default and commands confirmed before enabling); models without function calling automatically use Suggest and Confirm mode',
                f4: 'Knowledge base maintenance and PDF: automatic broken-link repair, incremental compile based on raw fingerprints, orphan page cleanup, controlled raw management (rename, move to Recycle Bin, archive, all rollbackable); PDF summaries (up to 8 MB, 200 pages, text layer required)'
            },
            improvements: {
                i1: 'Unified visuals and interactions for the tool-call trace, approval dialog and maintenance dialog; the command palette can search all AI editing actions',
                i2: 'Help docs add sections 26.10 to 26.13: AI Agent tools and approval, AI editing actions, LLM Wiki maintenance, and PDF summaries',
                i3: 'Every AI write is approvable, rollbackable and auditable: the latest 100 pre-write snapshots are kept and audit logs record metadata only (no content or keys)',
                i4: 'The MCP client config file is generated on first launch (empty by default and harmless); AI config, operation history and backup directories upgrade compatibly'
            },
            fixes: {
                x1: 'Fixed tool results being mismatched across multi-step AI rounds: tool calls without ids get stable placeholders and late events are dropped by request sequence so old responses never overwrite new results',
                x2: 'Fixed compatibility with legacy incremental compile records that lacked raw fingerprints: old records are normalized and compiled once to backfill the fingerprint, avoiding false unchanged results'
            }
        },
        v157: {
            title: '1.5.7 LLM Wiki Mode and Workbench Upgrade',
            highlights: {
                h1: 'LLM Wiki workspace mode: a new choice between Traditional Workspace and LLM Wiki; raw/ holds source material (read-only and excluded from search) while wiki/ stores AI-compiled structured knowledge, documented in chapter 26 of the help guide',
                h2: 'One-click migration wizard: choose Do not migrate, Copy to raw or Move to raw, pick formats to migrate, and decide whether to compile immediately (all, selected folders or batches); includes broken-link warnings, rollback and direct switching for initialized workspaces',
                h3: 'AI compile with diff approval: raw material becomes AI-generated wiki page drafts, reviewed one by one or in batches with line-level diffs before writing; supports incremental skipping, protection of manual edits and privacy hints for remote models',
                h4: 'Redesigned AI assistant settings: left navigation for Models, MCP and API, separate local and API models, masked API keys; the read-only MCP bridge exposes 7 read-only tools over loopback with token authentication'
            },
            features: {
                f1: 'LLM Wiki initialization: one click creates raw/, wiki/ and schema.md (idempotent, never overwrites an existing schema.md); the raw/ read-only guard blocks 14 write entry points and index, search, backlink and graph features exclude raw/',
                f2: 'Migration wizard: scan and copy or move, broken-link scan, batch compile queue (approval, manual edit protection, incremental, privacy hints), result page and rollback',
                f3: 'AI assistant settings: the MCP page detects installed AI CLI agents (Claude Code, Codex, GitHub Copilot, OpenCode and others) and copies the MCP config, while the API page manages remote model keys with masked display and clearing',
                f4: 'Read-only MCP bridge: external AI clients can read the wiki through search_wiki, read_page, list_pages, read_schema, list_tags, get_backlinks and read_raw, with loopback-only binding and token authentication'
            },
            improvements: {
                i1: 'Right sidebar terminal: a persistent button opens the system command prompt in the current folder, with restart, clear, copy and paste, sharing the AI panel layout',
                i2: 'Configurable menu bar: Settings → Menu Bar lets users add, remove, enable, reorder, import and export groups and items for the Online, AI Navigation and GitHub menus',
                i3: 'Edit, Preview and Edit plus Preview toggles plus the Traditional and LLM Wiki quick switch moved to the right side of the top menu bar; AI and terminal panels resize freely and collapse into the right sidebar',
                i4: 'Settings menu regrouped (appearance and themes merged, interface customization, AI settings, new About); the Online menu regrouped by purpose with 14 new sites; custom status commands for querying running models'
            },
            fixes: {
                x1: 'Fixed false success in local model connection tests: when the service is reachable but no model is installed or loaded, the test now fails with clear guidance',
                x2: 'Fixed the AI panel becoming impossible to drag wider past a certain point'
            }
        },
        v156: {
            title: '1.5.6 Tool Window Usability',
            highlights: {
                h1: 'Minimize / maximize / close buttons added to 8 non-modal tool windows: collapse to the title bar, fill the main window, restore to the previous position',
                h2: '38-tool plugin panel gains a 44px top toolbar: minimize, maximize the tool content, and return to the editor in one click',
                h3: 'Table editor resize fixed: the content-box overflow pushed the resize grip out of the clipped area, and the window can be resized by dragging again',
                h4: 'Usage guide chapters 9/17 updated and the HTML/PDF regenerated; no new IPC channels or runtime dependencies'
            },
            features: {
                f1: 'Tool-window title-bar buttons use 28×28 token icons with aria-label and a keyboard focus ring; minimized windows keep only the title bar (42px measured)',
                f2: 'Maximize fills the main window work area (viewport −32 / offset 16; 1248×768@16,16 measured); click again to restore to the previous drag position',
                f3: 'The plugin panel collapses to a 44px toolbar and expands the tool content across the workspace (padding 100→16px, 798→882px measured)',
                f4: 'The table editor supports the same minimize/maximize controls; the bottom-right resize grip drags normally again (E2E 1002×509→1164×631)'
            },
            improvements: {
                i1: 'Unified minimize / maximize / restore states and bilingual labels for all non-modal tool windows, compatible with existing drag, resize and Esc behavior',
                i2: 'The plugin panel toolbar adapts to the workspace width; tool inputs/outputs and existing IPC call chains are unchanged',
                i3: 'Help docs synced: usage guide chapters 9 (non-modal tool windows) and 17 (plugin tools) describe the new buttons; HTML/PDF regenerated',
                i4: 'Regression: 18 new tool-window-controls unit cases + 2 real-Electron E2E specs; table editor test +1 static contract'
            },
            fixes: {
                f1: 'Fixed the table editor window being impossible to resize: the content-box + padding overflowed by 32px and pushed the bottom-right resize grip outside the overflow:hidden clip area',
                f2: 'The body root now uses box-sizing: border-box and the grip is inset by 2px with a higher z-index; E2E window size 1002×509→1164×631'
            }
        },
        v155: {
            title: '1.5.5 Visual Upgrade',
            highlights: {
                h1: '4 UI styles × 3 densities: Paper / Glass / Workbench / Hybrid, switchable in Settings → Appearance',
                h2: '18 semantic color tokens across 28 themes, all derived from the active theme with automatic fallback for dark, high-saturation and eye-care themes',
                h3: '6 core components upgraded together: menu bar, non-modal tool windows, dialogs, command palette, status bar & empty states, table editor',
                h4: 'Keyboard-accessible menu bar (arrows / Enter / Esc) and paper-style writing mode'
            },
            features: {
                f1: 'New Appearance options: UI style, UI density and reduce transparency',
                f2: 'Keyboard navigation and visible focus for the menu bar; command palette and tool windows are now fully keyboard-operable',
                f3: 'Unified radius / shadow / border / motion rules across all four styles (DESIGN / MOTION / COMPONENTS docs)',
                f4: 'Paper-style writing mode: 1.75 line height, quote bars, rounded code blocks; Monaco editor themes stay independent'
            },
            improvements: {
                i1: 'Cleaned up 161 hardcoded colors (−17.9%); colors now flow through --ui-* tokens',
                i2: 'Verified with 37 real Electron screenshots (4 styles × 3 densities), 0 diff across two consecutive runs',
                i3: 'Contrast scan passes for 28 themes × 4 styles (body text ≥ 4.5:1)',
                i4: 'Converged menu bar height, width scale and z-index handling'
            },
            fixes: {
                x1: 'Fixed tool-window Esc semantics: closes the topmost window only when focus is inside it',
                x2: 'Fixed hierarchy and sizing inconsistencies in the menu bar and writing mode'
            }
        },
        v152: {
            title: '1.5.2 Capture and Daily Entry',
            highlights: {
                h1: 'E6 daily note / quick inbox: template variables, directory conventions, exclusive create without overwrite',
                h2: 'E1 clipboard clip + E2 PDF annotations and excerpts: source metadata, text-layer annotations, excerpt insertion',
                h3: 'E3 image OCR (MVP): local clipboard screenshot recognition, insert/copy, first-use English language pack download',
                h4: 'HTML/PDF usage guides; first/second-layer capabilities: print, self-contained HTML, layouts, EPUB, slides, file associations'
            },
            features: {
                f1: 'Daily note / quick inbox entries in Tools menu and command palette; optional features default off',
                f2: 'Clip to new note / insert into current note; PDF highlights, annotation list, notes and excerpts',
                f3: 'Image OCR: recognize and insert or copy; recognition runs locally in worker/wasm and never uploads images',
                f4: 'File → Print/Print Preview; export self-contained HTML/EPUB/slides; View → Layout Configurations; open associated files by double-click'
            },
            improvements: {
                i1: 'HTML/PDF usage guides with navigation, covering all features, configuration matrix and interactions',
                i2: 'Full-width preview with on-demand scrollbar; fixed empty unindented === tabs and right sidebar gap',
                i3: '108 IPC channels / 18 groups; preload whitelist send 74 + receive 28; all size budgets pass',
                i4: 'Workspace layouts: built-in writing/research/project plus custom profile save/apply/delete'
            },
            fixes: {
                x1: 'Removed the fixed preview right gutter and the duplicate 40px gap between scrollbar and right sidebar',
                x2: 'Fixed empty tab panels and content falling outside tabs for unindented === blocks'
            }
        },
        v151: {
            title: '1.5.1 Local Knowledge Base Foundation',
            highlights: {
                h1: 'A5 document properties + main-process workspace index: title/tags/Wiki links/excerpt/attachments',
                h2: 'B1 wiki links and backlinks: Ctrl/Cmd+Click, ambiguity picker, missing-page creation',
                h3: 'B4/B5: link checks and rename updates; attachment audit, Recycle Bin cleanup, attachment rename',
                h4: 'E10 wiki link hover; B2 full-text search continues to use on-demand A2 search'
            },
            features: {
                f1: 'Document properties panel with front matter editing and body/BOM/CRLF preservation',
                f2: 'Tag index, link checks, backlinks, wiki link click/create',
                f3: 'Attachment manager: orphan audit, batch move to Recycle Bin, transactional rename',
                f4: 'Wiki link hover: title/path/excerpt/backlink count'
            },
            improvements: {
                i1: 'Workspace index cached in main process with 5s TTL and explicit refresh',
                i2: 'Rename link updates preserve source encoding and BOM (GBK/UTF-16 safe)',
                i3: 'A2 search adds elapsedMs metric and slow-search logging',
                i4: '103 IPC channels / 17 groups; preload whitelist send 69 + receive 28'
            },
            fixes: {
                x1: 'Front matter saves no longer damage body, BOM, or CRLF',
                x2: 'Index/attachment operations enforce workspace, path, and symlink boundaries'
            }
        },
        v150: {
            title: '1.5.0 Scroll Sync and Security Engineering',
            highlights: {
                h1: 'Editor-to-preview scroll sync follows input and scrolling',
                h2: 'Native dialogs replaced: close confirm, messages, alerts and unified buttons',
                h3: 'On-demand first screen and preview: i18n split, KaTeX/hljs lazy loading',
                h4: 'Security and engineering depth: app:// + 8 Fuses + full gates'
            },
            features: {
                f1: 'Editor-to-preview scroll sync (heading/paragraph/list/table anchors)',
                f2: 'In-app unsaved-changes close dialog (save and close / discard / cancel)',
                f3: 'In-app message confirmation service replacing 6 native prompts',
                f4: 'alert/prompt moved in-app; unified dialog button styles'
            },
            improvements: {
                i1: 'First-screen JS 487.5→321.9 KiB; dictionaries load per language',
                i2: 'Word import/export moved to workers; main-thread blocking greatly reduced',
                i3: 'Large-document staged degradation; KaTeX CSS / hljs on demand',
                i4: 'asar trimming + lazy loading of startup dependencies'
            },
            fixes: {
                x1: 'Cursor/new line no longer hidden by the status bar when the page is full',
                x2: 'Fixed empty theme list on first open and other first-open issues'
            }
        },
        v139: {
            title: '1.3.9 Structural Governance and Engineering Optimization',
            highlights: {
                h1: 'Electron locales 55→2, installer significantly slimmer',
                h2: 'Broader E2E coverage and better startup stability',
                h3: 'Bilingual dictionary gaps closed and BaseDialog accessibility'
            },
            features: {
                f1: 'Unsaved-changes confirmation on close/exit (save and close / discard / cancel)',
                f2: 'Auto-save off by default; existing configs migrated',
                f3: 'HTML viewer navigation and path switching fixed'
            },
            improvements: {
                i1: 'Setup 109.98 MiB / portable 99.83 MiB (locales 55→2)',
                i2: 'Startup performance baseline (dev/packaged preview-ready)',
                i3: 'CI bundle budget; E2E startup restore/settings persistence/packaged launch',
                i4: 'Bilingual dictionary gaps closed; hardcoded strings removed'
            },
            fixes: {
                x1: 'HTML viewer top navigation no longer disappears after navigation; path updates',
                x2: 'Intermittent missing preload in E2E traced to an upstream Electron race'
            }
        },
        v135: {
            title: '1.3.5 Jyshare Common Tools Plugins',
            highlights: {
                h1: 'Integrated 18 offline tools from the Jyshare tool site',
                h2: 'Five categories: codec / convert / text / format / misc',
                h3: 'Zero third-party dependencies, fully offline'
            },
            features: {
                f1: 'Codec: Base64 / URL / HTML entities / Unicode / image to Base64',
                f2: 'Convert: color / unit / RMB uppercase / timestamp / base',
                f3: 'Text: traditional-simplified / pinyin / word count / text diff',
                f4: 'Format & parse: JSON tool / XML formatter / regex tester',
                f5: 'Misc: random generator / calculator'
            },
            improvements: {
                i1: 'Plugin tools 19 → 37, all lazy-loaded on demand',
                i2: '154 new unit test cases'
            },
            fixes: {
                x1: 'Fixed the CMYK-to-RGB calculation flaw of the original site',
                x2: 'Fixed the JSON unescape flaw of the original site'
            }
        },
        v130: {
            title: '1.3.0 Comprehensive Governance',
            highlights: {
                h1: 'P0 security attack-chain closure: preview sanitization + IPC validation + path guard',
                h2: 'Internationalization (i18n): full Chinese-English coverage',
                h3: 'Single-hop local preview rendering with major performance gains',
                h4: 'All quality gates green: type checks / ESLint / audit with 0 issues'
            },
            features: {
                f1: 'Added IPC authorization and Path Guard path protection',
                f2: 'Added CSP and navigation boundary security hardening',
                f3: 'Added the i18n dictionary (12 bilingual namespaces)'
            },
            improvements: {
                i1: 'Preview rendering IPC hops 4→0; inline code highlighting ~124× faster',
                i2: 'Directory tree fs.watch incremental rescan (single-file changes 94.8% faster)',
                i3: 'Installer size 233MB→~110MB',
                i4: 'IPC channels unified 123→86 with consistent naming; 10,403 dead lines removed'
            },
            fixes: {
                x1: 'Fixed inverted auto-save toggle and ineffective interval',
                x2: 'Fixed missing file encoding detection causing GBK overwrite corruption'
            }
        },
        v122: {
            title: 'Major Electron 43 upgrade',
            highlights: {
                h1: 'Electron 38 → 43, jumping five major versions',
                h2: 'Upgraded 40+ dependencies to the latest versions',
                h3: 'Fixed 78 TypeScript type errors',
                h4: 'Fixed 3 XSS security risks'
            },
            features: {
                f1: 'Added the "Update log" dialog with dependency upgrade details',
                f2: 'Added Monaco Editor and markdown-it versions to the About page',
                f3: 'Release notes submenu to browse notes for each version'
            },
            improvements: {
                i1: 'markdown-it 14 → 15: adapted to highlight option API changes',
                i2: 'monaco-editor 0.55 → 0.56: adapted to hover type changes',
                i3: 'vue-tsc 2 → 3: disabled noUnusedLocals',
                i4: 'vitest 3 → 4: fixed Node.js 24 compatibility',
                i5: 'electron-store 8 → 11, electron-builder 24 → 26'
            },
            fixes: {
                x1: 'Fixed empty electron/chrome versions in generate-version-config.js when running under Node.js',
                x2: 'Fixed XSS security risks in ShowQuickLinkSettingDialog.ts',
                x3: 'Fixed crypto API type safety issues in encrypt_decrypt.ts',
                x4: 'Fixed handleClose lifecycle bug in MermaidEditDialog.vue'
            }
        },
        v121: {
            title: 'Full codebase scan and optimization',
            highlights: {
                h1: 'Ran a full code scan and optimization with Deepseek',
                h2: 'Fixed multiple bugs and defects',
                h3: 'Overall code quality improved'
            },
            improvements: {
                i1: 'Full codebase scan and optimization',
                i2: 'Fixed compile-time and runtime defects'
            }
        },
        v120: {
            title: 'Icon and theme improvements',
            highlights: {
                h1: 'App icons fully updated',
                h2: 'Added four new themes',
                h3: 'Theme changes apply immediately after selection'
            },
            features: {
                f1: 'Added four theme styles',
                f2: 'Redesigned app icons'
            },
            improvements: {
                i1: 'Theme changes take effect immediately without restart',
                i2: 'Removed unused files and cleaned up the project'
            }
        },
        v115: {
            title: 'Major dialog architecture update',
            highlights: {
                h1: 'Converted some dialogs from JSDOM to Vue',
                h2: 'Project architecture changes',
                h3: 'IPC communication improvements'
            },
            features: {
                f1: 'Migrated dialog components from JSDOM to Vue components',
                f2: 'Refactored message handling logic'
            },
            improvements: {
                i1: 'Improved the IPC communication mechanism',
                i2: 'Updated dialog components',
                i3: 'Overall project architecture changes'
            }
        },
        v113: {
            title: 'Process and file fixes',
            highlights: {
                h1: 'Fixed lingering processes',
                h2: 'Fixed files not loading the latest content when reopened',
                h3: 'Fixed file content not updating after reloading from disk'
            },
            fixes: {
                x1: 'Fixed lingering processes after the app closes',
                x2: 'Fixed files not loading the latest content when reopened',
                x3: 'Fixed file content not updating after reloading from disk'
            }
        },
        v112: {
            title: 'Project cleanup and UI style updates',
            highlights: {
                h1: 'Cleaned up the project and removed redundant files and functions',
                h2: 'Updated theme UI style standards',
                h3: 'Added modal/non-modal window control'
            },
            improvements: {
                i1: 'Removed redundant files and functions',
                i2: 'Standardized theme UI styles',
                i3: 'Modal/non-modal window control'
            }
        },
        v111: {
            title: 'Theme settings and file memory',
            highlights: {
                h1: 'App theme and editor theme can now be configured separately',
                h2: 'Added file and directory memory',
                h3: 'Editor area adapts to theme changes'
            },
            features: {
                f1: 'Separate app theme and editor theme settings',
                f2: 'Automatically reopen the last file and directory on launch'
            },
            improvements: {
                i1: 'Editor area adapts to theme changes'
            }
        },
        v110: {
            title: 'File import and export',
            highlights: {
                h1: 'Added the basic framework for file import and export',
                h2: 'Fixed compile and packaging errors'
            },
            features: {
                f1: 'Basic framework for file import and export'
            },
            fixes: {
                x1: 'Fixed compile and packaging errors'
            }
        },
        v102: {
            title: 'Icon and text adjustments',
            highlights: {
                h1: 'Adjusted text icon sizes',
                h2: 'UI detail refinements'
            },
            improvements: {
                i1: 'Adjusted text icon sizes'
            }
        },
        v101: {
            title: 'Icon design and quick links',
            highlights: {
                h1: 'Added icon design',
                h2: 'Installer can specify a custom install directory',
                h3: 'Added support for custom quick links'
            },
            features: {
                f1: 'App icon design',
                f2: 'Installer supports a custom install directory',
                f3: 'Custom quick links'
            }
        },
        v100: {
            title: 'Initial release',
            highlights: {
                h1: 'The first version of BaiZe Notes',
                h2: 'A Markdown note-taking app built with Electron + Vue + TypeScript'
            },
            features: {
                f1: 'Markdown editing and preview',
                f2: 'File manager',
                f3: 'Theme system',
                f4: 'Plugin system'
            }
        }
    }
}

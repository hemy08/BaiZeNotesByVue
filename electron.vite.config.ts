import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
// import { copy } from 'vite-plugin-copy'
// PF-03/CMP-28：vite-plugin-monaco-editor@1.1.0（2022 年发布，面向 vite 2.x）与 vite 8 / electron-vite 6
// 不兼容（writeBundle 钩子与旧版 transformIndexHtml 返回结构已失效），弃用插件，改为手动 worker 注册：
// 见 src/renderer/src/components/Markdown/editor/monaco-worker-setup.ts（?worker 导入 + MonacoEnvironment.getWorker）。
import vue from '@vitejs/plugin-vue'
// P2-4：构建期把渲染层 CSP 从「开发口径」改写为「生产口径」（移除 unsafe-eval 与 localhost 放行）
import { applyProductionCsp } from './build/config/renderer-csp'

export default defineConfig({
    main: {
        // ET-42：electron-vite 6 稳定版已将 externalizeDepsPlugin 标记为 @deprecated
        // （类型声明中写明 use `build.externalizeDeps` config option instead），
        // 迁移到 v6 推荐的 build.externalizeDeps 配置。main 的默认值即 true，这里显式声明以保持语义清晰。
        //
        // H6（结构优化第 2 批 2.3）：jsdom 仅为 vitest 的 jsdom 测试环境保留在
        // devDependencies——它不参与主进程 bundle，src/main 已零运行时 import/require。
        // 注意：devDependency 不在 externalizeDeps 的自动外部化名单内，若 src/main 再次
        // 引入 jsdom，Rollup 会把它内联进 out/build/main/index.js（历史基线 10.50 MiB，
        // 清理后约 0.63 MiB），体积回归可用 `git grep "jsdom" -- src/main` 与构建产物大小守护。
        //
        // M7 产物治理（第 5 批）：构建产物统一收敛到 out/build/ 下——
        // electron-vite 三段（main/preload/renderer）→ out/build/{main,preload,renderer}，
        // electron-builder 安装包/解包目录 → out/build/dist（见 electron-builder.yml directories.output）；
        // out/analysis 与 out/archive 分别存放分析产物与历史归档（不入库）。
        // package.json "main"、electron-builder.yml files、E2E/CI/release 路径必须与这里保持一致。
        //
        // P2-2（2026-11-20 性能扫描）：主进程构建新增第二个入口 word-worker
        // （src/main/utils/file-utils/word-worker.ts）——Word 导入/导出的
        // mammoth/turndown/officegen 重计算在该 worker_threads 线程执行，主进程事件循环
        // 不再被 100ms 级同步计算冻结。产物固定为 out/build/main/word-worker.js
        // （与主入口 index.js 同目录，主进程按 __dirname 解析加载）；electron-builder 的
        // files 白名单已包含 out/build/main/**，该文件随 app.asar 打包，E2E 打包启动用例守护。
        // 1.5.2 E3（2026-11-22）：图片 OCR 新增第二个 worker 入口 `ocr-worker`
        // （src/main/utils/ocr/ocr-worker.ts）——tesseract.js wasm 识别与 10 MiB 语言包解压
        // 全部在 worker_threads 内执行，主进程只做消息编排与 IPC 校验。
        // 产物固定为 out/build/main/ocr-worker.js（与主入口 index.js 同目录，按 __dirname 加载）；
        // electron-builder 的 files 白名单已包含 out/build/main/**，随 app.asar 打包。
        build: {
            externalizeDeps: true,
            outDir: resolve(__dirname, 'out/build/main'),
            rollupOptions: {
                input: {
                    index: resolve(__dirname, 'src/main/index.ts'),
                    'word-worker': resolve(__dirname, 'src/main/utils/file-utils/word-worker.ts'),
                    'ocr-worker': resolve(__dirname, 'src/main/utils/ocr/ocr-worker.ts')
                }
            }
        }
    },
    preload: {
        build: {
            outDir: resolve(__dirname, 'out/build/preload'),
            // 【关键修复】Sandboxed preload 无法 require 相对路径文件：
            // 之前 index/dialog 两个入口共享 src/shared/ipc-channels.ts，Rollup 把它提取成
            // out/build/preload/chunks/ipc-channels-*.js，产物里出现 require("./chunks/...")；
            // 主窗口与对话框均为 sandbox: true，该 require 会在 preload 启动时抛错，
            // 导致 contextBridge 未执行 → 渲染层 window.electron / window.api 缺失 →
            // 欢迎页「打开文件/文件夹」与窗口「最小化/最大化/关闭」全部无反应。
            // isolatedEntries 让每个入口自包含（无共享 chunk）；按 electron-vite 要求，
            // 同时禁用 externalizeDeps，第三方依赖（@electron-toolkit/preload）一并内联，
            // 这是 Electron sandbox preload 的硬性要求。
            isolatedEntries: true,
            // electron 本身由 Electron 运行时提供（rollup 视为外部），其余依赖全部内联
            externalizeDeps: false,
            rollupOptions: {
                input: {
                    index: resolve(__dirname, 'src/preload/index.ts'),
                    dialog: resolve(__dirname, 'src/preload/dialog.ts')
                }
            }
        }
    },
    renderer: {
        // M7 产物治理：渲染进程产物 → out/build/renderer（默认 out/renderer 已废弃）
        build: {
            outDir: resolve(__dirname, 'out/build/renderer')
        },
        resolve: {
            alias: [
                {
                    find: '@renderer',
                    replacement: resolve('src/renderer/src')
                },
                // 第 4 批 P3 清理：删除 @mainer（src/main）死别名——全仓 0 引用；
                // 渲染层不再 import 主进程源码，主进程源码也不经该别名被引用。
                // PF-03/CMP-28：裸包名 'monaco-editor' 精确重定向到 editor.api（不含 LSP 客户端、
                // 全量基础语言与 css/html/json/ts 语言服务）。全量入口 editor.main 不再进入主 chunk；
                // 编辑器 contributions、精选语言与 worker 由 Markdown/monaco-worker-setup.ts 按需导入。
                // 注意：@rollup/plugin-alias 对字符串 find 会做「前缀替换」（find + '/xxx' 也命中），
                // 会破坏 'monaco-editor/esm/...' 子路径导入，因此裸包名用正则做精确匹配。
                {
                    find: /^monaco-editor$/,
                    replacement: resolve('node_modules/monaco-editor/esm/vs/editor/editor.api.js')
                },
                // monaco-editor 的 esm 子路径（contributions/语言定义/worker 入口）统一解析到
                // 本仓库 node_modules 内的 esm 目录，绕开 exports 模式映射在 vite 8 下的不确定性
                {
                    find: /^monaco-editor\//,
                    replacement: `${resolve('node_modules/monaco-editor')}/`
                }
            ]
        },
        plugins: [
            vue({}),
            // P2-4（2026-11-20 安全扫描）：生产构建剥离 CSP 中仅供开发链路的 token。
            // apply: 'build' 保证 dev server（Vite HMR / Monaco 调试）仍使用源文件的开发口径；
            // 转换函数内部会做生产口径自检（残留 unsafe-eval/localhost 直接让构建失败）。
            {
                name: 'baize-production-csp',
                apply: 'build',
                transformIndexHtml(html: string): string {
                    return applyProductionCsp(html)
                }
            }
        ]
    }
})

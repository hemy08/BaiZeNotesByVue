<script setup lang="ts">
/**
 * PlantUML 插入对话框（2.0）
 *
 * 用户从模板下拉中选择图类型，编辑代码后点「插入」直接写入编辑器并关闭。
 * 模板与菜单同源（common/templates 的 PlantUMLPart1/2），不维护第二份清单。
 * 预览走既有本地离线渲染链路（主进程隐藏窗口 → SVG），SVG 经 DOMPurify 消毒后展示。
 */
import { computed, onBeforeUnmount, ref, watch, type CSSProperties } from 'vue'
import { t } from '../../../common/i18n'
import { PlantUMLPart1, PlantUMLPart2 } from '../../../common/templates'
import { SanitizePreviewHtml } from '../../Markdown/preview/preview-sanitize'
import {
    invokePlantumlLocalRender,
    normalizePlantumlSnippet,
    tightenPlantumlSvg
} from '../../Markdown/hemy/hemy-editor-render'
import BaseDialog from '../BaseDialog.vue'

interface PlantUmlTemplate {
    labelKey?: string
    label?: string
    context: string
    menuAction: string
}

const containerStyle: CSSProperties = {
    height: '900px',
    maxHeight: 'calc(100vh - 20px)'
}

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'insert', markdown: string): void }>()

const templates = computed<PlantUmlTemplate[]>(() => [
    ...(PlantUMLPart1 as PlantUmlTemplate[]),
    ...(PlantUMLPart2 as PlantUmlTemplate[])
])

const selectedAction = ref(templates.value[0]?.menuAction ?? '')
const code = ref(templates.value[0]?.context ?? '')

const previewSvg = ref('')
const previewError = ref('')
const rendering = ref(false)
const PREVIEW_DEBOUNCE_MS = 300
let previewTimer: ReturnType<typeof setTimeout> | null = null
let renderSeq = 0

function templateLabel(item: PlantUmlTemplate): string {
    return item.labelKey ? t(item.labelKey) : (item.label ?? '')
}

function onTemplateChange(): void {
    const selected = templates.value.find((item) => item.menuAction === selectedAction.value)
    if (selected) code.value = selected.context
}

async function renderDiagram(): Promise<void> {
    const seq = ++renderSeq
    const source = normalizePlantumlSnippet(code.value)
    previewError.value = ''
    if (!source) {
        previewSvg.value = ''
        rendering.value = false
        return
    }
    rendering.value = true
    const response = await invokePlantumlLocalRender(source)
    if (seq !== renderSeq) return
    rendering.value = false
    if (response.status === 'ok' && response.svg) {
        previewSvg.value = SanitizePreviewHtml(tightenPlantumlSvg(response.svg))
        return
    }
    previewSvg.value = ''
    previewError.value =
        response.status === 'unavailable'
            ? t('dialogRenderer.plantumlEdit.previewUnavailable')
            : (response.message ?? t('dialogRenderer.plantumlEdit.previewFailed'))
}

function scheduleRender(): void {
    if (previewTimer) clearTimeout(previewTimer)
    previewTimer = setTimeout(() => {
        previewTimer = null
        void renderDiagram()
    }, PREVIEW_DEBOUNCE_MS)
}

watch(code, scheduleRender)
watch(
    () => props.visible,
    (visible) => {
        if (!visible) return
        selectedAction.value = templates.value[0]?.menuAction ?? ''
        code.value = templates.value[0]?.context ?? ''
        void renderDiagram()
    }
)

onBeforeUnmount(() => {
    if (previewTimer) clearTimeout(previewTimer)
})

function handleCancel(): void {
    emit('close')
}

function handleInsert(): void {
    if (!code.value.trim()) return
    emit('insert', code.value)
    emit('close')
}
</script>

<template>
    <BaseDialog
        :visible="visible"
        :title="t('dialogRenderer.plantumlEdit.title')"
        width-size="full"
        :container-style="containerStyle"
        @close="handleCancel"
    >
        <div class="plantuml-dialog">
            <label class="type-row">
                <span class="type-label">{{ t('dialogRenderer.plantumlEdit.type') }}</span>
                <select v-model="selectedAction" class="type-select" @change="onTemplateChange">
                    <option
                        v-for="item in templates"
                        :key="item.menuAction"
                        :value="item.menuAction"
                    >
                        {{ templateLabel(item) }}
                    </option>
                </select>
            </label>

            <div class="workbench">
                <div class="pane code-pane">
                    <label class="pane-title" for="plantuml-code">
                        {{ t('dialogRenderer.plantumlEdit.code') }}
                    </label>
                    <textarea
                        id="plantuml-code"
                        v-model="code"
                        class="code-input"
                        spellcheck="false"
                        :placeholder="t('dialogRenderer.plantumlEdit.placeholder')"
                    ></textarea>
                </div>

                <div class="pane preview-pane">
                    <div class="pane-title">{{ t('dialogRenderer.plantumlEdit.preview') }}</div>
                    <div class="preview-area">
                        <p v-if="rendering" class="preview-hint">
                            {{ t('dialogRenderer.plantumlEdit.rendering') }}
                        </p>
                        <p v-else-if="previewError" class="preview-error">
                            {{ previewError }}
                        </p>
                        <p v-else-if="!previewSvg" class="preview-hint">
                            {{ t('dialogRenderer.plantumlEdit.previewEmpty') }}
                        </p>
                        <!-- eslint-disable-next-line vue/no-v-html -- PlantUML SVG 已经 SanitizePreviewHtml(DOMPurify) 消毒 -->
                        <div v-else class="plantuml-preview" v-html="previewSvg"></div>
                    </div>
                </div>
            </div>
        </div>

        <template #footer>
            <button class="dialog-btn dialog-btn--secondary btn btn-cancel" @click="handleCancel">
                {{ t('common.cancel') }}
            </button>
            <button class="dialog-btn dialog-btn--primary btn btn-primary" @click="handleInsert">
                {{ t('dialogRenderer.common.insert') }}
            </button>
        </template>
    </BaseDialog>
</template>

<style scoped>
.plantuml-dialog {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    height: 100%;
    min-height: 0;
}
.type-row {
    display: flex;
    align-items: center;
    gap: 10px;
}
.type-label {
    flex: none;
    font-size: var(--ui-font-size-sm, 12px);
    color: var(--ui-text-secondary);
}
.type-select {
    min-width: 220px;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-elevated);
    color: var(--ui-text);
}
.workbench {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 12px;
}
.pane {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
}
.pane-title {
    font-size: var(--ui-font-size-sm, 12px);
    color: var(--ui-text-secondary);
}
.code-input {
    flex: 1;
    min-height: 220px;
    padding: 10px 12px;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-elevated);
    color: var(--ui-text);
    font-family: var(--ui-font-mono, 'Cascadia Code', monospace);
    font-size: var(--ui-font-size-sm, 12px);
    line-height: 1.6;
    resize: none;
}
.code-input:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}
.preview-area {
    flex: 1;
    min-height: 220px;
    padding: 8px;
    overflow: auto;
    border: 1px solid var(--ui-border);
    border-radius: var(--ui-radius-md, 4px);
    background: var(--ui-bg-elevated);
}
.preview-hint,
.preview-error {
    margin: 0;
    font-size: var(--ui-font-size-sm, 12px);
    color: var(--ui-text-secondary);
}
.preview-error {
    color: var(--ui-danger);
}
.plantuml-preview {
    display: flex;
    justify-content: center;
    align-items: flex-start;
    min-height: 100%;
}
.plantuml-preview :deep(svg) {
    max-width: 100%;
    height: auto;
}
</style>

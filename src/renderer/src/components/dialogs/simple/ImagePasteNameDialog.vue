<template>
    <!--
        2026-12-13（用户需求）：粘贴图片手动命名对话框。
        - 入口：系统设置 →「功能」→「粘贴图片时手动命名」开启后，编辑器 Ctrl+V 粘贴图片时
          由 editor-paste-enhance 回调打开（显隐真源为 simple/image-paste-name-dialog-state.ts
          的模块单例；本组件为受控组件，只负责输入与校验，确认/取消均上抛事件）；
        - 交互：打开时回填自动建议名并聚焦输入框；回车提交；取消/ESC/关闭 → 取消（返回 null）；
        - 校验：空、路径分隔符/Windows 非法字符、控制字符、以点结尾、超长 255 → 行内错误且保持打开；
        - 图片仍由既有 IPC.RENDER.INSERT_IMAGE 通道保存到当前文档 ./images/（本组件不碰磁盘）。
        文案复用共享词典 dialogRenderer.imagePasteName.* / mainMsg.dialog.*（中英双语）。
    -->
    <BaseDialog
        :visible="visible"
        :title="t('dialogRenderer.imagePasteName.title')"
        width-size="form"
        reset-position-on-open
        @close="handleCancel"
    >
        <div class="content">
            <div class="input-group">
                <label class="input-label" for="image-paste-name-input">
                    {{ t('dialogRenderer.imagePasteName.label') }}
                </label>
                <input
                    id="image-paste-name-input"
                    ref="inputRef"
                    v-model="fileName"
                    type="text"
                    class="name-input"
                    maxlength="255"
                    spellcheck="false"
                    autocomplete="off"
                    :placeholder="suggestedName"
                    @keyup.enter="handleConfirm"
                    @input="clearError"
                />
            </div>
            <p class="hint">{{ t('dialogRenderer.imagePasteName.hint') }}</p>
            <p v-if="errorMessage" class="error-tip" role="alert">{{ errorMessage }}</p>
        </div>

        <template #footer>
            <button class="dialog-btn dialog-btn--secondary btn btn-cancel" @click="handleCancel">
                {{ t('mainMsg.dialog.cancel') }}
            </button>
            <button class="dialog-btn dialog-btn--primary btn btn-confirm" @click="handleConfirm">
                {{ t('mainMsg.dialog.confirm') }}
            </button>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 粘贴图片命名对话框（2026-12-13 用户需求）。
 *
 * 受控组件：显隐与建议文件名来自模块单例 image-paste-name-dialog-state.ts；
 * 确认 emit('confirm', name)（trim 后）、取消/ESC/关闭 emit('close')，
 * 由宿主 BaiZeNotes.vue 结算 Promise（确认 → confirmImagePasteName；关闭 → cancelImagePasteName）。
 */
import { nextTick, ref, watch } from 'vue'
import { t } from '../../../common/i18n'
import BaseDialog from '../BaseDialog.vue'

interface Props {
    visible: boolean
    /** 打开时回填的建议文件名（不含扩展名，扩展名由主进程按图片格式补全） */
    suggestedName?: string
}

const props = withDefaults(defineProps<Props>(), {
    suggestedName: ''
})

const emit = defineEmits<{
    (e: 'close'): void
    (e: 'confirm', name: string): void
}>()

/** 输入框当前值（打开时回填建议名） */
const fileName = ref('')
/** 行内校验错误（空串表示无错误） */
const errorMessage = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

/**
 * 文件名非法字符（与主进程 isSafeFileName 的 Windows 文件名安全口径一致的子集）：
 * 路径分隔符 `/` `\`、`:` `*` `?` `"` `<` `>` `|`。控制字符与「以点结尾」另行判定。
 */
const INVALID_FILE_NAME_PATTERN = /[/\\:*?"<>|]/
/** 文件名长度上限（与 Windows 单段文件名上限一致；主进程仍会再次校验） */
const MAX_FILE_NAME_LENGTH = 255

/**
 * 是否包含控制字符（0x00-0x1F 与 DEL 0x7F）。
 *
 * 逐字符判断而非正则字符类：与仓内同类实现口径一致（避免 ESLint `no-control-regex` 告警，
 * 见 `shared/utils/validate.ts`）。
 */
function hasControlCharacter(value: string): boolean {
    for (const character of value) {
        const codePoint = character.codePointAt(0) ?? 0
        if (codePoint < 0x20 || codePoint === 0x7f) {
            return true
        }
    }
    return false
}

/**
 * 基础文件名校验。
 *
 * @param value 已 trim 的文件名
 * @returns 错误文案键翻译结果；通过时返回空串
 */
function validateFileName(value: string): string {
    if (value.length === 0) {
        return t('dialogRenderer.imagePasteName.nameRequired')
    }
    if (
        value.length > MAX_FILE_NAME_LENGTH ||
        INVALID_FILE_NAME_PATTERN.test(value) ||
        hasControlCharacter(value) ||
        // trim 已去掉结尾空格；仍以点结尾属 Windows 非法文件名
        value.endsWith('.')
    ) {
        return t('dialogRenderer.imagePasteName.nameInvalid')
    }
    return ''
}

/** 输入变化即清除行内错误（避免用户修改后仍显示旧提示） */
function clearError(): void {
    errorMessage.value = ''
}

// 打开时回填建议名并聚焦输入框；建议名为自动生成，默认全选，输入即整体替换
watch(
    () => props.visible,
    async (visible) => {
        if (!visible) {
            return
        }
        fileName.value = props.suggestedName
        errorMessage.value = ''
        await nextTick()
        const input = inputRef.value
        if (input) {
            input.focus()
            input.select()
        }
    },
    // 2026-12-13：首次挂载时 visible 直接为 true，immediate 保证回填与聚焦
    { immediate: true }
)

/** 取消（取消按钮 / ESC / 标题栏关闭按钮）：返回 null 语义由宿主结算 */
function handleCancel(): void {
    emit('close')
}

/** 确认：trim 后基础校验，失败时显示行内错误并保持打开 */
function handleConfirm(): void {
    const value = fileName.value.trim()
    const error = validateFileName(value)
    if (error) {
        errorMessage.value = error
        inputRef.value?.focus()
        return
    }
    errorMessage.value = ''
    emit('confirm', value)
}
</script>

<style scoped>
/* 外壳（overlay/container/title-bar/close-btn/footer/过渡动画）由 BaseDialog 承担；
   底栏按钮视觉见全局 assets/dialog-buttons.css（模板类 dialog-btn dialog-btn--*）。
   正文/输入区版式对齐 RenameFileFolderDialog，间距/圆角/过渡消费 UI 令牌。 */
.content {
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.input-group {
    display: flex;
    align-items: center;
    gap: 12px;
}

.input-label {
    color: var(--text-color);
    font-size: 13px;
    min-width: 56px;
}

.name-input {
    flex: 1;
    padding: 8px 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--ui-radius-sm, 4px);
    font-size: 13px;
    background: var(--card-bg);
    color: var(--text-color);
    outline: none;
    transition: border-color var(--ui-duration-fast, 0.12s) var(--ui-ease-standard, ease);
    box-sizing: border-box;
}

.name-input:focus {
    border-color: var(--accent-color);
    box-shadow: var(
        --ui-focus-shadow,
        0 0 0 3px color-mix(in srgb, var(--accent-color) 30%, transparent)
    );
}

/* 保存位置 / 扩展名补全说明（次要文本） */
.hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--secondary-text-color);
}

/* 行内校验错误：不关闭对话框，修正后即时消失 */
.error-tip {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ui-danger, var(--danger-color));
}
</style>

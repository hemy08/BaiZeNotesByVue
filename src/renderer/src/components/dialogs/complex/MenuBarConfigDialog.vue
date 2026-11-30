<template>
    <!--
        1.5.7 菜单可配置化批次 C：「设置 → 菜单栏配置」可视化配置对话框。

        - 外壳复用 BaseDialog（1000×700、regular 标题栏 + rounded 关闭按钮、四风格 × 三密度
          全部消费 --ui-* 令牌）；
        - 三个 tab（在线 / AI 导航 / GitHub）各自维护一份打开时深拷贝的草稿，切换保留编辑
          状态；未保存关闭不落盘（关闭后再次打开按 store 最新配置重新初始化）；
        - 左分组列表 + 右条目列表：分组/条目新增、重命名（默认名称 ↔ 自定义名称）、删除
          （含条目的分组二次确认）、上移下移、条目启用开关；GitHub 为单一隐式分组，顶部
          给出「条目平铺展示」说明；
        - 底部：打开配置文件目录 / 导入 / 导出 / 关闭 / 从磁盘重新加载 / 重置为默认（二次
          确认）/ 保存；保存成功后 toast「已保存，菜单已更新」且对话框保持打开；
        - 校验失败由顶部提示条 + 表单内联错误呈现（客户端先拦截，保存失败时展示主进程
          权威校验 error，服务端仍是最终防线）。
    -->
    <BaseDialog
        :visible="visible"
        :title="t('dialogRenderer.menuBarConfig.title')"
        title-bar-variant="regular"
        close-button-variant="rounded"
        width-size="complex"
        :container-style="containerStyle"
        :title-bar-style="titleBarStyle"
        :title-text-style="titleTextStyle"
        :close-button-style="closeButtonStyle"
        :footer-style="footerStyle"
        @close="handleClose"
    >
        <div class="mbc-body">
            <!-- 配置加载中（首开时 store 可能仍在读取三份配置） -->
            <div v-if="loading" class="mbc-loading" data-testid="mbc-loading">
                {{ t('dialogRenderer.menuBarConfig.loading') }}
            </div>

            <template v-else>
                <!-- 操作失败（保存/重置/重读/导入/导出/打开目录/校验） -->
                <div
                    v-if="errorMessage"
                    class="mbc-banner mbc-banner--error"
                    role="alert"
                    data-testid="mbc-error"
                >
                    <span class="mbc-banner-text">{{ errorMessage }}</span>
                    <button
                        type="button"
                        class="mbc-banner-dismiss"
                        :aria-label="t('common.close')"
                        @click="errorMessage = undefined"
                    >
                        ×
                    </button>
                </div>
                <!-- 主进程返回的 warnings / 损坏回退提示 -->
                <div
                    v-else-if="statusMessage"
                    class="mbc-banner mbc-banner--warning"
                    role="status"
                    data-testid="mbc-status"
                >
                    <span class="mbc-banner-text">{{ statusMessage }}</span>
                </div>
                <!-- store 加载错误（配置读取失败已回退默认值，不阻塞编辑） -->
                <div
                    v-if="storeError"
                    class="mbc-banner mbc-banner--warning"
                    role="status"
                    data-testid="mbc-store-error"
                >
                    <span class="mbc-banner-text">{{ storeError }}</span>
                </div>
                <!-- 非阻断校验提示（分组重名 / 同组 URL 重复；保存仍可用） -->
                <div
                    v-if="validationWarningSummary"
                    class="mbc-banner mbc-banner--warning"
                    role="status"
                    data-testid="mbc-validation-warning"
                >
                    <span class="mbc-banner-text">{{ validationWarningSummary }}</span>
                </div>

                <!-- 三个菜单 tab（ARIA tabs；左右方向键切换） -->
                <div
                    class="mbc-tabs"
                    role="tablist"
                    :aria-label="t('dialogRenderer.menuBarConfig.tablistLabel')"
                    @keydown.left.prevent="handleTabKey(-1)"
                    @keydown.right.prevent="handleTabKey(1)"
                >
                    <button
                        v-for="key in MENU_BAR_CONFIG_TABS"
                        :id="`mbc-tab-${key}`"
                        :key="key"
                        type="button"
                        role="tab"
                        class="mbc-tab"
                        :class="{ 'is-active': activeTab === key }"
                        :data-tab="key"
                        :aria-selected="activeTab === key ? 'true' : 'false'"
                        :aria-controls="`mbc-panel-${key}`"
                        :tabindex="activeTab === key ? 0 : -1"
                        @click="setActiveTab(key)"
                    >
                        {{ t(MENU_BAR_CONFIG_TAB_LABEL_KEYS[key]) }}
                    </button>
                </div>

                <p v-if="activeTab === 'github'" class="mbc-github-hint">
                    {{ t('dialogRenderer.menuBarConfig.githubSingleGroupHint') }}
                </p>

                <div
                    :id="`mbc-panel-${activeTab}`"
                    class="mbc-panel"
                    role="tabpanel"
                    :aria-labelledby="`mbc-tab-${activeTab}`"
                >
                    <!-- ==================== 左：分组列表 ==================== -->
                    <section class="mbc-groups">
                        <header class="mbc-section-header">
                            <h3 class="mbc-section-title">
                                {{ t('dialogRenderer.menuBarConfig.groupsTitle') }}
                            </h3>
                            <button
                                type="button"
                                class="mbc-btn mbc-btn--secondary mbc-add-group"
                                :disabled="!canAddGroup || busy"
                                @click="handleAddGroup"
                            >
                                {{ t('dialogRenderer.menuBarConfig.addGroup') }}
                            </button>
                        </header>
                        <p v-if="!canAddGroup" class="mbc-limit-hint">
                            {{
                                t('dialogRenderer.menuBarConfig.groupsExceeded', {
                                    max: MENU_BAR_CONFIG_LIMITS.maxGroups
                                })
                            }}
                        </p>
                        <p v-if="activeConfig.groups.length === 0" class="mbc-empty">
                            {{ t('dialogRenderer.menuBarConfig.noGroups') }}
                        </p>
                        <ul v-else class="mbc-group-list">
                            <li
                                v-for="(group, groupIndex) in activeConfig.groups"
                                :key="group.id"
                                class="mbc-group-row"
                                :class="{ 'is-selected': groupIndex === selectedGroupIndex }"
                                :data-group-index="groupIndex"
                            >
                                <button
                                    type="button"
                                    class="mbc-group-select"
                                    @click="selectGroup(groupIndex)"
                                >
                                    <span class="mbc-group-name">{{
                                        displayGroupName(group)
                                    }}</span>
                                    <span class="mbc-group-count">{{ group.items.length }}</span>
                                </button>
                                <div class="mbc-row-actions">
                                    <button
                                        type="button"
                                        class="mbc-icon-btn mbc-group-up"
                                        :title="t('dialogRenderer.menuBarConfig.moveUp')"
                                        :aria-label="t('dialogRenderer.menuBarConfig.moveUp')"
                                        :disabled="groupIndex === 0"
                                        @click.stop="moveGroupBy(groupIndex, -1)"
                                    >
                                        ↑
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-icon-btn mbc-group-down"
                                        :title="t('dialogRenderer.menuBarConfig.moveDown')"
                                        :aria-label="t('dialogRenderer.menuBarConfig.moveDown')"
                                        :disabled="groupIndex === activeConfig.groups.length - 1"
                                        @click.stop="moveGroupBy(groupIndex, 1)"
                                    >
                                        ↓
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-icon-btn mbc-group-rename"
                                        :title="t('dialogRenderer.menuBarConfig.rename')"
                                        :aria-label="t('dialogRenderer.menuBarConfig.rename')"
                                        @click.stop="handleStartGroupRename(groupIndex)"
                                    >
                                        ✎
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-icon-btn mbc-icon-btn--danger mbc-group-delete"
                                        :title="t('dialogRenderer.menuBarConfig.delete')"
                                        :aria-label="t('dialogRenderer.menuBarConfig.delete')"
                                        @click.stop="requestDeleteGroup(groupIndex)"
                                    >
                                        ×
                                    </button>
                                </div>
                            </li>
                        </ul>
                    </section>

                    <!-- ==================== 右：条目编辑 ==================== -->
                    <section class="mbc-items">
                        <template v-if="selectedGroup">
                            <header class="mbc-section-header">
                                <h3 class="mbc-section-title">
                                    {{ t('dialogRenderer.menuBarConfig.itemsTitle')
                                    }}<span class="mbc-section-subtitle"
                                        >· {{ displayGroupName(selectedGroup) }}</span
                                    >
                                </h3>
                                <button
                                    type="button"
                                    class="mbc-btn mbc-btn--secondary mbc-add-item"
                                    :disabled="!canAddItem || busy"
                                    @click="handleOpenAddItem"
                                >
                                    {{ t('dialogRenderer.menuBarConfig.addItem') }}
                                </button>
                            </header>
                            <p v-if="!canAddItem" class="mbc-limit-hint">
                                {{ addItemLimitHint }}
                            </p>

                            <!-- 分组重命名（默认名称只读展示 + 自定义名称切换） -->
                            <div
                                v-if="groupForm"
                                class="mbc-form mbc-group-form"
                                data-testid="mbc-group-form"
                            >
                                <label class="mbc-field-label" for="mbc-group-name-input">
                                    {{ t('dialogRenderer.menuBarConfig.groupNameLabel') }}
                                </label>
                                <div class="mbc-form-row">
                                    <span
                                        v-if="groupForm.mode === 'default'"
                                        class="mbc-readonly-name"
                                        data-testid="mbc-group-default-name"
                                    >
                                        {{ displayGroupName(selectedGroup) }}
                                        <UiBadge class="mbc-badge" variant="info">{{
                                            t('dialogRenderer.menuBarConfig.defaultBadge')
                                        }}</UiBadge>
                                    </span>
                                    <input
                                        v-else
                                        id="mbc-group-name-input"
                                        v-model="groupNameText"
                                        class="mbc-input"
                                        type="text"
                                        :placeholder="
                                            t('dialogRenderer.menuBarConfig.groupNamePlaceholder')
                                        "
                                    />
                                    <button
                                        v-if="groupForm.mode === 'default'"
                                        type="button"
                                        class="mbc-btn mbc-btn--secondary mbc-group-custom-name"
                                        @click="handleGroupSwitchToCustom"
                                    >
                                        {{ t('dialogRenderer.menuBarConfig.customName') }}
                                    </button>
                                    <button
                                        v-else-if="hasDefaultGroupName(selectedGroup)"
                                        type="button"
                                        class="mbc-btn mbc-btn--secondary mbc-group-restore-name"
                                        @click="handleGroupRestoreDefault"
                                    >
                                        {{ t('dialogRenderer.menuBarConfig.restoreDefaultName') }}
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-btn mbc-btn--primary mbc-group-name-save"
                                        :disabled="busy"
                                        @click="handleSubmitGroupRename"
                                    >
                                        {{ t('common.save') }}
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-btn mbc-btn--secondary mbc-group-name-cancel"
                                        @click="cancelGroupForm"
                                    >
                                        {{ t('common.cancel') }}
                                    </button>
                                </div>
                                <p
                                    v-if="groupForm.error"
                                    class="mbc-field-error mbc-group-name-error"
                                    role="alert"
                                >
                                    {{ groupForm.error }}
                                </p>
                            </div>

                            <!-- 新增条目表单（名称 + URL） -->
                            <div
                                v-if="addItemOpen"
                                class="mbc-form mbc-add-item-form"
                                data-testid="mbc-add-item-form"
                            >
                                <div class="mbc-field">
                                    <label class="mbc-field-label" for="mbc-add-item-name">
                                        {{ t('dialogRenderer.menuBarConfig.itemNameLabel') }}
                                    </label>
                                    <input
                                        id="mbc-add-item-name"
                                        v-model="addItemName"
                                        class="mbc-input"
                                        type="text"
                                        :placeholder="
                                            t('dialogRenderer.menuBarConfig.itemNamePlaceholder')
                                        "
                                    />
                                    <p
                                        v-if="addItemErrors.name"
                                        class="mbc-field-error mbc-add-item-name-error"
                                        role="alert"
                                    >
                                        {{ addItemErrors.name }}
                                    </p>
                                </div>
                                <div class="mbc-field">
                                    <label class="mbc-field-label" for="mbc-add-item-url">
                                        {{ t('dialogRenderer.menuBarConfig.itemUrlLabel') }}
                                    </label>
                                    <input
                                        id="mbc-add-item-url"
                                        v-model="addItemUrl"
                                        class="mbc-input"
                                        type="url"
                                        :placeholder="
                                            t('dialogRenderer.menuBarConfig.itemUrlPlaceholder')
                                        "
                                    />
                                    <p
                                        v-if="addItemErrors.url"
                                        class="mbc-field-error mbc-add-item-url-error"
                                        role="alert"
                                    >
                                        {{ addItemErrors.url }}
                                    </p>
                                </div>
                                <div class="mbc-form-row">
                                    <button
                                        type="button"
                                        class="mbc-btn mbc-btn--primary mbc-add-item-save"
                                        :disabled="busy"
                                        @click="handleSubmitAddItem"
                                    >
                                        {{ t('dialogRenderer.menuBarConfig.addItem') }}
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-btn mbc-btn--secondary mbc-add-item-cancel"
                                        @click="cancelAddItem"
                                    >
                                        {{ t('common.cancel') }}
                                    </button>
                                </div>
                            </div>

                            <!-- 条目编辑（名称默认/自定义 + URL） -->
                            <div
                                v-if="itemForm"
                                class="mbc-form mbc-item-form"
                                data-testid="mbc-item-form"
                            >
                                <div class="mbc-field">
                                    <label class="mbc-field-label" for="mbc-item-name-input">
                                        {{ t('dialogRenderer.menuBarConfig.itemNameLabel') }}
                                    </label>
                                    <div class="mbc-form-row">
                                        <span
                                            v-if="itemForm.mode === 'default'"
                                            class="mbc-readonly-name"
                                            data-testid="mbc-item-default-name"
                                        >
                                            {{ itemNameText }}
                                            <UiBadge class="mbc-badge" variant="info">{{
                                                t('dialogRenderer.menuBarConfig.defaultBadge')
                                            }}</UiBadge>
                                        </span>
                                        <input
                                            v-else
                                            id="mbc-item-name-input"
                                            v-model="itemNameText"
                                            class="mbc-input"
                                            type="text"
                                            :placeholder="
                                                t(
                                                    'dialogRenderer.menuBarConfig.itemNamePlaceholder'
                                                )
                                            "
                                        />
                                        <button
                                            v-if="itemForm.mode === 'default'"
                                            type="button"
                                            class="mbc-btn mbc-btn--secondary mbc-item-custom-name"
                                            @click="handleItemSwitchToCustom"
                                        >
                                            {{ t('dialogRenderer.menuBarConfig.customName') }}
                                        </button>
                                        <button
                                            v-else-if="hasDefaultItemNameForForm"
                                            type="button"
                                            class="mbc-btn mbc-btn--secondary mbc-item-restore-name"
                                            @click="handleItemRestoreDefault"
                                        >
                                            {{
                                                t('dialogRenderer.menuBarConfig.restoreDefaultName')
                                            }}
                                        </button>
                                    </div>
                                    <p
                                        v-if="itemForm.nameError"
                                        class="mbc-field-error mbc-item-name-error"
                                        role="alert"
                                    >
                                        {{ itemForm.nameError }}
                                    </p>
                                </div>
                                <div class="mbc-field">
                                    <label class="mbc-field-label" for="mbc-item-url-input">
                                        {{ t('dialogRenderer.menuBarConfig.itemUrlLabel') }}
                                    </label>
                                    <input
                                        id="mbc-item-url-input"
                                        v-model="itemUrlText"
                                        class="mbc-input"
                                        type="url"
                                        :placeholder="
                                            t('dialogRenderer.menuBarConfig.itemUrlPlaceholder')
                                        "
                                    />
                                    <p
                                        v-if="itemForm.urlError"
                                        class="mbc-field-error mbc-item-url-error"
                                        role="alert"
                                    >
                                        {{ itemForm.urlError }}
                                    </p>
                                </div>
                                <p class="mbc-item-id-line">
                                    <span class="mbc-field-label">{{
                                        t('dialogRenderer.menuBarConfig.itemIdLabel')
                                    }}</span>
                                    <code class="mbc-item-id">{{ editingItemId }}</code>
                                </p>
                                <div class="mbc-form-row">
                                    <button
                                        type="button"
                                        class="mbc-btn mbc-btn--primary mbc-item-save"
                                        :disabled="busy"
                                        @click="handleSubmitItemEdit"
                                    >
                                        {{ t('common.save') }}
                                    </button>
                                    <button
                                        type="button"
                                        class="mbc-btn mbc-btn--secondary mbc-item-cancel"
                                        @click="cancelItemForm"
                                    >
                                        {{ t('common.cancel') }}
                                    </button>
                                </div>
                            </div>

                            <!-- 条目列表 -->
                            <p v-if="activeItems.length === 0" class="mbc-empty">
                                {{ t('dialogRenderer.menuBarConfig.emptyGroup') }}
                            </p>
                            <ul v-else class="mbc-item-list">
                                <li
                                    v-for="(item, itemIndex) in activeItems"
                                    :key="item.id"
                                    class="mbc-item-row"
                                    :class="{ 'is-disabled': item.enabled === false }"
                                    :data-item-index="itemIndex"
                                >
                                    <label class="mbc-item-toggle">
                                        <input
                                            class="mbc-item-enabled"
                                            type="checkbox"
                                            :checked="item.enabled !== false"
                                            :aria-label="
                                                t('dialogRenderer.menuBarConfig.enableItem')
                                            "
                                            @change="toggleItemEnabled(itemIndex)"
                                        />
                                    </label>
                                    <div class="mbc-item-main">
                                        <div class="mbc-item-title-line">
                                            <span class="mbc-item-name">{{
                                                displayItemName(item)
                                            }}</span>
                                            <UiBadge
                                                v-if="isBuiltinItem(item)"
                                                class="mbc-badge mbc-item-default-badge"
                                                variant="info"
                                                >{{
                                                    t('dialogRenderer.menuBarConfig.defaultBadge')
                                                }}</UiBadge
                                            >
                                        </div>
                                        <span class="mbc-item-url" :title="item.url">{{
                                            item.url
                                        }}</span>
                                        <code class="mbc-item-id">{{ item.id }}</code>
                                    </div>
                                    <div class="mbc-row-actions">
                                        <button
                                            type="button"
                                            class="mbc-icon-btn mbc-item-edit"
                                            :title="t('dialogRenderer.menuBarConfig.rename')"
                                            :aria-label="t('dialogRenderer.menuBarConfig.rename')"
                                            @click="handleStartItemEdit(itemIndex)"
                                        >
                                            ✎
                                        </button>
                                        <button
                                            type="button"
                                            class="mbc-icon-btn mbc-item-up"
                                            :title="t('dialogRenderer.menuBarConfig.moveUp')"
                                            :aria-label="t('dialogRenderer.menuBarConfig.moveUp')"
                                            :disabled="itemIndex === 0"
                                            @click="moveItemBy(itemIndex, -1)"
                                        >
                                            ↑
                                        </button>
                                        <button
                                            type="button"
                                            class="mbc-icon-btn mbc-item-down"
                                            :title="t('dialogRenderer.menuBarConfig.moveDown')"
                                            :aria-label="t('dialogRenderer.menuBarConfig.moveDown')"
                                            :disabled="itemIndex === activeItems.length - 1"
                                            @click="moveItemBy(itemIndex, 1)"
                                        >
                                            ↓
                                        </button>
                                        <button
                                            type="button"
                                            class="mbc-icon-btn mbc-icon-btn--danger mbc-item-delete"
                                            :title="t('dialogRenderer.menuBarConfig.delete')"
                                            :aria-label="t('dialogRenderer.menuBarConfig.delete')"
                                            @click="deleteItemAt(itemIndex)"
                                        >
                                            ×
                                        </button>
                                    </div>
                                </li>
                            </ul>
                        </template>
                        <p v-else class="mbc-empty">
                            {{ t('dialogRenderer.menuBarConfig.noGroups') }}
                        </p>
                    </section>
                </div>

                <!-- 二次确认（重置为默认 / 删除含条目分组） -->
                <div
                    v-if="confirmState"
                    class="mbc-confirm"
                    role="alertdialog"
                    :aria-label="confirmTitle"
                    data-testid="mbc-confirm"
                >
                    <h4 class="mbc-confirm-title">{{ confirmTitle }}</h4>
                    <p class="mbc-confirm-message">{{ confirmMessage }}</p>
                    <div class="mbc-confirm-actions">
                        <button
                            type="button"
                            class="mbc-btn mbc-btn--primary mbc-confirm-ok"
                            :disabled="busy"
                            @click="confirmAction"
                        >
                            {{ t('dialogRenderer.menuBarConfig.confirm') }}
                        </button>
                        <button
                            type="button"
                            class="mbc-btn mbc-btn--secondary mbc-confirm-cancel"
                            @click="cancelConfirm"
                        >
                            {{ t('common.cancel') }}
                        </button>
                    </div>
                </div>
            </template>
        </div>

        <template #footer>
            <div class="mbc-footer">
                <div class="mbc-footer-group">
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--secondary mbc-open-dir"
                        :disabled="busy"
                        @click="openConfigDir"
                    >
                        {{ t('dialogRenderer.menuBarConfig.openConfigDir') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--secondary mbc-import"
                        :disabled="busy"
                        @click="importFromFile"
                    >
                        {{ t('dialogRenderer.menuBarConfig.importConfig') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--secondary mbc-export"
                        :disabled="busy"
                        @click="exportToFile"
                    >
                        {{ t('dialogRenderer.menuBarConfig.exportConfig') }}
                    </button>
                </div>
                <div class="mbc-footer-group">
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--secondary mbc-close"
                        @click="handleClose"
                    >
                        {{ t('dialogRenderer.menuBarConfig.close') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--secondary mbc-reload"
                        :disabled="busy"
                        @click="reload"
                    >
                        {{ t('dialogRenderer.menuBarConfig.reload') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--secondary mbc-reset"
                        :disabled="busy"
                        @click="requestReset"
                    >
                        {{ t('dialogRenderer.menuBarConfig.reset') }}
                    </button>
                    <button
                        type="button"
                        class="dialog-btn dialog-btn--primary mbc-save"
                        :disabled="busy"
                        @click="save"
                    >
                        {{ t('dialogRenderer.menuBarConfig.save') }}
                    </button>
                </div>
            </div>
        </template>
    </BaseDialog>
</template>

<script setup lang="ts">
/**
 * 菜单栏配置对话框（1.5.7 菜单可配置化批次 C）。
 *
 * 对外契约：props `visible`；emits `close`（与其它受控对话框一致，显隐真源为
 * `../menu-bar-config-dialog-state.ts` 的模块单例，菜单动作只切该状态、宿主只挂载）。
 *
 * 数据/校验/异步操作编排全部在 `./menu-bar-config/useMenuBarConfigDialog.ts`（复用纯函数
 * `./menu-bar-config/model.ts`）；本组件只负责模板渲染与少量「本地输入框草稿」同步。
 */
import { computed, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { t } from '../../../common/i18n'
import BaseDialog from '../BaseDialog.vue'
import UiBadge from '../../common/ui/display/UiBadge.vue'
import {
    MENU_BAR_CONFIG_LIMITS,
    MENU_BAR_CONFIG_TABS,
    MENU_BAR_CONFIG_TAB_LABEL_KEYS
} from './menu-bar-config/model'
import { useMenuBarConfigDialog } from './menu-bar-config/useMenuBarConfigDialog'

interface Props {
    visible: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
    (e: 'close'): void
}>()

/**
 * Electron 专有内联样式：BaseDialog 的 DialogStyleProperties 未导出，按同构方式在
 * Vue CSSProperties 上补充 -webkit-app-region（不引入 any）。
 */
interface DialogStyleOverrides extends CSSProperties {
    WebkitAppRegion?: 'drag' | 'no-drag'
}

// 容器固定高 700px（宽度由 width 属性承载 1000px），与复杂设置类对话框同一口径。
const containerStyle: CSSProperties = { height: '700px' }
// 标题栏不随内容压缩；标题 16px/600 与系统设置/AI 助手对话框一致。
const titleBarStyle: CSSProperties = { flexShrink: 0 }
const titleTextStyle: CSSProperties = { fontSize: '16px', fontWeight: 600 }
// 关闭按钮 18px 图标 + Electron no-drag（rounded 变体默认 16px）。
const closeButtonStyle: DialogStyleOverrides = {
    fontSize: '18px',
    WebkitAppRegion: 'no-drag'
}
// 底栏左右两组按钮，按钮间距 12px、不随内容压缩（内边距沿用 BaseDialog 默认）。
const footerStyle: CSSProperties = { padding: '15px 24px', gap: '12px', flexShrink: 0 }

const {
    activeTab,
    activeConfig,
    selectedGroup,
    selectedGroupIndex,
    activeItems,
    loading,
    busy,
    statusMessage,
    errorMessage,
    storeError,
    validationWarningSummary,
    canAddGroup,
    canAddItem,
    groupForm,
    itemForm,
    addItemOpen,
    addItemErrors,
    confirmState,
    confirmTitle,
    confirmMessage,
    initialize,
    setActiveTab,
    selectTabByOffset,
    selectGroup,
    displayGroupName,
    displayItemName,
    isBuiltinItem,
    hasDefaultGroupName,
    hasDefaultItemName,
    requestAddGroup,
    startGroupRename,
    groupFormSwitchToCustom,
    groupFormRestoreDefault,
    submitGroupRename,
    cancelGroupForm,
    requestDeleteGroup,
    moveGroupBy,
    startItemEdit,
    itemFormSwitchToCustom,
    itemFormRestoreDefault,
    submitItemEdit,
    cancelItemForm,
    openAddItem,
    cancelAddItem,
    submitAddItem,
    moveItemBy,
    deleteItemAt,
    toggleItemEnabled,
    save,
    requestReset,
    confirmAction,
    cancelConfirm,
    reload,
    importFromFile,
    exportToFile,
    openConfigDir
} = useMenuBarConfigDialog()

/** 分组重命名表单的本地输入草稿（提交时写回 composable 表单） */
const groupNameText = ref('')
/** 条目编辑表单的本地输入草稿（名称 + URL） */
const itemNameText = ref('')
const itemUrlText = ref('')
/** 新增条目表单的本地输入草稿 */
const addItemName = ref('')
const addItemUrl = ref('')

/** 当前编辑条目的动作 id（只读展示；小字） */
const editingItemId = computed(() => {
    const form = itemForm.value
    if (!form) {
        return ''
    }
    return activeConfig.value.groups[form.groupIndex]?.items[form.itemIndex]?.id ?? ''
})

/** 当前编辑条目在默认配置中存在同 id 条目（决定是否显示「恢复默认名称」） */
const hasDefaultItemNameForForm = computed(() => {
    const form = itemForm.value
    if (!form) {
        return false
    }
    const item = activeConfig.value.groups[form.groupIndex]?.items[form.itemIndex]
    return item ? hasDefaultItemName(item) : false
})

/**
 * 新增条目不可用时的原因提示：区分「当前分组满 100 条」与「总条目达 500 上限」，
 * 避免在总数受限时误报组内上限。
 */
const addItemLimitHint = computed(() => {
    const groupItemCount = selectedGroup.value?.items.length ?? 0
    if (groupItemCount >= MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup) {
        return t('dialogRenderer.menuBarConfig.itemsLimit', {
            max: MENU_BAR_CONFIG_LIMITS.maxItemsPerGroup
        })
    }
    return t('dialogRenderer.menuBarConfig.totalItemsExceeded', {
        max: MENU_BAR_CONFIG_LIMITS.maxTotalItems
    })
})

// 打开即重新初始化（三份深拷贝 + 复位选中/表单/提示）；关闭不落盘。
watch(
    () => props.visible,
    (visible) => {
        if (visible) {
            void initialize()
        }
    },
    { immediate: true }
)

// 表单状态由 composable 切换（默认名称 ↔ 自定义名称）时同步本地输入草稿。
watch(groupForm, (form) => {
    if (form) {
        groupNameText.value = form.text
    }
})
watch(itemForm, (form) => {
    if (form) {
        itemNameText.value = form.name
        itemUrlText.value = form.url
    }
})

/** 键盘左右方向键在三个 tab 间循环切换（ARIA tabs 键盘交互） */
function handleTabKey(offset: -1 | 1): void {
    selectTabByOffset(offset)
}

function handleAddGroup(): void {
    requestAddGroup()
}

function handleStartGroupRename(index: number): void {
    startGroupRename(index)
    if (groupForm.value) {
        groupNameText.value = groupForm.value.text
    }
}

function handleGroupSwitchToCustom(): void {
    groupFormSwitchToCustom()
    groupNameText.value = groupForm.value?.text ?? ''
}

function handleGroupRestoreDefault(): void {
    groupFormRestoreDefault()
    groupNameText.value = groupForm.value?.text ?? ''
}

function handleSubmitGroupRename(): void {
    if (!groupForm.value) {
        return
    }
    groupForm.value.text = groupNameText.value
    submitGroupRename()
}

function handleStartItemEdit(itemIndex: number): void {
    startItemEdit(itemIndex)
    if (itemForm.value) {
        itemNameText.value = itemForm.value.name
        itemUrlText.value = itemForm.value.url
    }
}

function handleItemSwitchToCustom(): void {
    itemFormSwitchToCustom()
    itemNameText.value = itemForm.value?.name ?? ''
}

function handleItemRestoreDefault(): void {
    itemFormRestoreDefault()
    itemNameText.value = itemForm.value?.name ?? ''
}

function handleSubmitItemEdit(): void {
    if (!itemForm.value) {
        return
    }
    itemForm.value.name = itemNameText.value
    itemForm.value.url = itemUrlText.value
    submitItemEdit()
}

function handleOpenAddItem(): void {
    if (openAddItem()) {
        addItemName.value = ''
        addItemUrl.value = ''
    }
}

function handleSubmitAddItem(): void {
    submitAddItem(addItemName.value, addItemUrl.value)
}

function handleClose(): void {
    emit('close')
}
</script>

<style scoped>
/* ============================================================================
 * 菜单栏配置对话框样式
 *
 * 主题：全部消费 --ui-* 设计令牌（四风格 × 三密度自适应），不写死颜色；
 * 布局：正文 = tab 栏 + 双栏面板（左分组 280px / 右条目自适应，各自滚动）；
 * 焦点：所有可交互元素 :focus-visible 使用 --ui-focus-shadow 焦点环。
 * ========================================================================== */

/* 正文容器：占满 BaseDialog 标题栏与底栏之间剩余高度（overflow hidden，内部区各自滚动） */
.mbc-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--ui-pad, 12px);
    padding: var(--ui-pad, 12px) calc(var(--ui-pad, 12px) + 4px);
    overflow: hidden;
    color: var(--ui-text, var(--text-color));
    font-size: var(--ui-font-size, 13px);
}

.mbc-loading {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

/* ==================== 提示条 ==================== */
.mbc-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px 10px;
    border-radius: var(--ui-radius-sm, 4px);
    border: var(--ui-hairline-width, 1px) solid transparent;
    font-size: var(--ui-font-size, 13px);
    line-height: 1.5;
    flex-shrink: 0;
}

.mbc-banner--error {
    background: color-mix(in srgb, var(--ui-danger) 12%, transparent);
    border-color: color-mix(in srgb, var(--ui-danger) 40%, transparent);
    color: var(--ui-danger);
}

.mbc-banner--warning {
    background: var(--ui-bg-sunken, var(--hover-bg));
    border-color: var(--ui-border, var(--border-color));
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mbc-banner-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
}

.mbc-banner-dismiss {
    flex-shrink: 0;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font-size: 15px;
    line-height: 1;
    padding: 0 2px;
    border-radius: var(--ui-radius-sm, 4px);
}

.mbc-banner-dismiss:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

/* ==================== tab 栏 ==================== */
.mbc-tabs {
    display: flex;
    gap: 4px;
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    flex-shrink: 0;
}

.mbc-tab {
    padding: 8px calc(var(--ui-pad, 12px) + 4px);
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    font-size: var(--ui-font-size, 13px);
    cursor: pointer;
    border-radius: var(--ui-radius-sm, 4px) var(--ui-radius-sm, 4px) 0 0;
}

.mbc-tab:hover {
    background: var(--ui-accent-soft, var(--hover-bg));
    color: var(--ui-text, var(--text-color));
}

.mbc-tab.is-active {
    color: var(--ui-accent, var(--accent-color));
    border-bottom-color: var(--ui-accent, var(--accent-color));
    font-weight: 600;
}

.mbc-tab:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.mbc-github-hint {
    margin: 0;
    padding: 0 2px;
    color: var(--ui-text-tertiary, var(--secondary-text-color));
    font-size: var(--ui-font-size-xs, 12px);
    flex-shrink: 0;
}

/* ==================== 双栏面板 ==================== */
.mbc-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: var(--ui-pad, 12px);
    overflow: hidden;
}

/* ==================== 左：分组 ==================== */
.mbc-groups {
    width: 280px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 6px);
    background: var(--ui-surface, var(--card-bg));
    overflow: hidden;
}

.mbc-section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    flex-shrink: 0;
}

.mbc-section-title {
    margin: 0;
    font-size: var(--ui-font-size, 13px);
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.mbc-section-subtitle {
    font-weight: 400;
    color: var(--ui-text-secondary, var(--secondary-text-color));
}

.mbc-limit-hint {
    margin: 0;
    padding: 6px 10px;
    color: var(--ui-warning);
    font-size: var(--ui-font-size-xs, 12px);
    flex-shrink: 0;
}

.mbc-group-list,
.mbc-item-list {
    list-style: none;
    margin: 0;
    padding: 6px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
}

.mbc-group-row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: var(--ui-radius-sm, 4px);
    margin-bottom: 2px;
}

.mbc-group-row:hover {
    background: var(--ui-accent-soft, var(--hover-bg));
}

.mbc-group-row.is-selected {
    background: var(--ui-accent-soft, var(--hover-bg));
    box-shadow: inset 3px 0 0 var(--ui-accent, var(--accent-color));
}

.mbc-group-select {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: var(--ui-font-size, 13px);
    text-align: left;
    cursor: pointer;
    border-radius: var(--ui-radius-sm, 4px);
}

.mbc-group-select:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.mbc-group-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.mbc-group-count {
    flex-shrink: 0;
    color: var(--ui-text-tertiary, var(--secondary-text-color));
    font-size: var(--ui-font-size-xs, 12px);
}

/* 行内操作按钮：hover/focus 可见（键盘操作同样可见） */
.mbc-row-actions {
    display: flex;
    gap: 2px;
    flex-shrink: 0;
    padding-right: 4px;
}

.mbc-icon-btn {
    width: 24px;
    height: 24px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: var(--ui-hairline-width, 1px) solid transparent;
    border-radius: var(--ui-radius-sm, 4px);
    background: transparent;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    font-size: 12px;
    line-height: 1;
    cursor: pointer;
    opacity: 0.75;
}

.mbc-icon-btn:hover:not(:disabled) {
    background: var(--ui-surface, var(--card-bg));
    border-color: var(--ui-border, var(--border-color));
    color: var(--ui-text, var(--text-color));
    opacity: 1;
}

.mbc-icon-btn:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
    opacity: 1;
}

.mbc-icon-btn:disabled {
    opacity: 0.3;
    cursor: default;
}

.mbc-icon-btn--danger:hover:not(:disabled) {
    color: var(--ui-danger);
    border-color: var(--ui-danger);
}

/* ==================== 右：条目 ==================== */
.mbc-items {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 6px);
    background: var(--ui-surface, var(--card-bg));
    overflow: hidden;
}

.mbc-item-list {
    padding: 6px;
}

.mbc-item-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--ui-radius-sm, 4px);
    border: var(--ui-hairline-width, 1px) solid transparent;
    margin-bottom: 2px;
}

.mbc-item-row:hover {
    background: var(--ui-accent-soft, var(--hover-bg));
}

.mbc-item-row:focus-within {
    border-color: var(--ui-border-strong, var(--border-color));
}

.mbc-item-row.is-disabled .mbc-item-main {
    opacity: 0.55;
}

.mbc-item-toggle {
    display: inline-flex;
    align-items: center;
    padding-top: 2px;
    cursor: pointer;
}

.mbc-item-toggle input {
    width: 14px;
    height: 14px;
    accent-color: var(--ui-accent, var(--accent-color));
    cursor: pointer;
}

.mbc-item-toggle input:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.mbc-item-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.mbc-item-title-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.mbc-item-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--ui-font-size, 13px);
}

/* URL 单行截断 + title 悬浮展示完整地址 */
.mbc-item-url {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-text-tertiary, var(--secondary-text-color));
    font-size: var(--ui-font-size-xs, 12px);
}

.mbc-item-id {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ui-text-tertiary, var(--secondary-text-color));
    font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
    font-size: 10px;
    opacity: 0.85;
}

.mbc-badge {
    display: inline-flex;
    align-items: center;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--ui-bg-sunken, var(--hover-bg));
    color: var(--ui-text-secondary, var(--secondary-text-color));
    font-size: 10px;
    line-height: 16px;
    flex-shrink: 0;
}

.mbc-item-default-badge {
    margin-left: 2px;
}

/* ==================== 表单 ==================== */
.mbc-form {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    margin: 0 6px 6px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-md, 6px);
    background: var(--ui-bg-sunken, var(--hover-bg));
}

.mbc-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.mbc-field-label {
    color: var(--ui-text-secondary, var(--secondary-text-color));
    font-size: var(--ui-font-size-xs, 12px);
}

.mbc-form-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.mbc-input {
    flex: 1;
    min-width: 160px;
    padding: 4px 8px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    border-radius: var(--ui-radius-sm, 4px);
    background: var(--ui-surface, var(--card-bg));
    color: var(--ui-text, var(--text-color));
    font-size: var(--ui-font-size, 13px);
    font-family: inherit;
}

.mbc-input:focus-visible {
    outline: none;
    border-color: var(--ui-accent, var(--accent-color));
    box-shadow: var(--ui-focus-shadow);
}

.mbc-readonly-name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 4px 0;
    color: var(--ui-text, var(--text-color));
}

.mbc-field-error {
    margin: 0;
    color: var(--ui-danger);
    font-size: var(--ui-font-size-xs, 12px);
}

.mbc-item-id-line {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    min-width: 0;
}

.mbc-item-id-line .mbc-item-id {
    margin: 0;
}

/* 正文内按钮（底栏按钮统一走全局 assets/dialog-buttons.css） */
.mbc-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 4px 10px;
    border-radius: var(--ui-radius-sm, 4px);
    border: var(--ui-hairline-width, 1px) solid var(--ui-border, var(--border-color));
    background: var(--ui-surface, var(--card-bg));
    color: var(--ui-text, var(--text-color));
    font-size: var(--ui-font-size-xs, 12px);
    cursor: pointer;
    white-space: nowrap;
}

.mbc-btn:hover:not(:disabled) {
    border-color: var(--ui-accent, var(--accent-color));
    color: var(--ui-accent, var(--accent-color));
}

.mbc-btn:focus-visible {
    outline: none;
    box-shadow: var(--ui-focus-shadow);
}

.mbc-btn:disabled {
    opacity: 0.45;
    cursor: default;
}

.mbc-btn--primary {
    background: var(--ui-accent, var(--accent-color));
    border-color: var(--ui-accent, var(--accent-color));
    /* 主题按钮文字色为已定义令牌，不写颜色兜底（T15b-2 静态门禁） */
    color: var(--theme-button-text-color);
}

.mbc-btn--primary:hover:not(:disabled) {
    background: var(--ui-accent-hover, var(--accent-color));
    color: var(--theme-button-text-color);
}

.mbc-btn--secondary {
    background: transparent;
}

/* ==================== 空状态 ==================== */
.mbc-empty {
    margin: 0;
    padding: 24px 12px;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    text-align: center;
    font-size: var(--ui-font-size, 13px);
}

/* ==================== 二次确认 ==================== */
.mbc-confirm {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: var(--ui-hairline-width, 1px) solid var(--ui-warning);
    border-radius: var(--ui-radius-md, 6px);
    background: var(--ui-bg-sunken, var(--hover-bg));
}

.mbc-confirm-title {
    margin: 0;
    font-size: var(--ui-font-size, 13px);
    font-weight: 600;
    color: var(--ui-text, var(--text-color));
}

.mbc-confirm-message {
    margin: 0;
    color: var(--ui-text-secondary, var(--secondary-text-color));
    line-height: 1.5;
    overflow-wrap: anywhere;
}

.mbc-confirm-actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
}

/* ==================== 底栏 ==================== */
.mbc-footer {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.mbc-footer-group {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}
</style>

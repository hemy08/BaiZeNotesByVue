<script setup lang="ts">
import { computed } from 'vue'
import { getQuickLinkIcon } from '../../../../../../shared/constants/ui/quick-link-icon-pack'

const props = withDefaults(defineProps<{ icon?: string; size?: number }>(), {
    icon: '',
    size: 16
})

const builtin = computed(() => {
    if (!props.icon.startsWith('builtin:')) return null
    return getQuickLinkIcon(props.icon.slice('builtin:'.length))
})
</script>

<template>
    <svg
        v-if="builtin"
        class="quick-link-icon"
        :width="size"
        :height="size"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        <component
            :is="el.tag"
            v-for="(el, index) in builtin.elements"
            :key="index"
            v-bind="el.attrs"
        >
            {{ el.text }}
        </component>
    </svg>
    <span v-else class="quick-link-icon-emoji">{{ icon }}</span>
</template>

<style scoped>
.quick-link-icon {
    display: block;
    flex: none;
}
.quick-link-icon-emoji {
    display: inline-grid;
    place-items: center;
    width: 1.15em;
    height: 1.15em;
    font-size: 13px;
    line-height: 1;
}
</style>

<script setup lang="ts">
import { watch } from 'vue'
import { store } from '@/editor/store'
import { busy, proposal, cancel } from '@/ai/conversation/session'
import { panels, tab, rightWidth, newChat } from './workspace'
import PanelDivider from './PanelDivider.vue'
import AICopilot from '@/ui/assistant/AICopilot.vue'
import Inspector from '@/ui/Inspector.vue'
watch(
  () => store.data?.project.id,
  () => (tab.value = 'Assistant')
)
watch(
  () => store.selection.length,
  (n) => {
    if (n && panels.closed && !busy.value) {
      tab.value = 'Inspector'
      panels.closed = false
    }
  }
)
</script>
<template>
  <aside
    v-show="!panels.closed"
    data-dock
    aria-label="Design dock"
    class="relative flex flex-col shrink-0 border-l border-default bg-default"
    :style="{ width: rightWidth + 'px' }"
  >
    <PanelDivider side="right" :size="rightWidth" />
    <header class="flex items-center shrink-0 h-12 px-2 border-b border-default gap-1">
      <UButton
        size="sm"
        :variant="tab === 'Assistant' ? 'soft' : 'ghost'"
        :color="tab === 'Assistant' ? 'primary' : 'neutral'"
        :aria-pressed="tab === 'Assistant'"
        :icon="busy && !proposal ? 'i-lucide-loader' : 'i-lucide-sparkles'"
        :label="proposal && tab !== 'Assistant' ? 'Review' : 'Assistant'"
        @click="tab = 'Assistant'"
      />
      <UButton
        v-if="store.data"
        size="sm"
        :variant="tab === 'Inspector' ? 'soft' : 'ghost'"
        color="neutral"
        :aria-pressed="tab === 'Inspector'"
        :label="'Inspector' + (store.selection.length ? ' · ' + store.selection.length : '')"
        @click="tab = 'Inspector'"
      />
      <div class="flex-1" />
      <UButton
        size="sm"
        icon="i-lucide-square-pen"
        title="New conversation"
        aria-label="New conversation"
        color="neutral"
        variant="ghost"
        @click="newChat"
      />
      <UButton
        size="sm"
        icon="i-lucide-panel-right-close"
        aria-label="Hide dock"
        variant="ghost"
        color="neutral"
        @click="panels.closed = true"
      />
    </header>
    <UButton
      v-if="busy && !proposal && tab === 'Inspector'"
      label="Stop request"
      color="neutral"
      variant="soft"
      @click="cancel"
    />
    <AICopilot v-show="tab === 'Assistant'" />
    <template v-if="tab === 'Inspector' && store.data">
      <Inspector />
      <p v-if="!store.selection.length" class="p-6 text-sm text-muted">Select an object on the plan to edit its properties.</p>
    </template>
  </aside>
</template>

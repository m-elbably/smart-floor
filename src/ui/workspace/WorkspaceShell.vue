<script setup lang="ts">
import RightDock from './RightDock.vue'
import { ref, nextTick, watch, onMounted, onBeforeUnmount } from 'vue'
import { store } from '@/editor/store'
import { cancelTool } from '@/editor/tools'
import { configuring, navigate, guarded, beforeClose } from '@/ai/conversation/session'
import { initPanels, visible, leftWidth, compact, drawer, chat, toggleNav } from './workspace'
import WorkspaceNav from './WorkspaceNav.vue'
import PanelDivider from './PanelDivider.vue'
import CatalogPanel from '@/ui/CatalogPanel.vue'
import HomeView from '@/ui/HomeView.vue'
import EditorView from '@/ui/EditorView.vue'
defineEmits<{ settings: [] }>()
initPanels()
beforeClose(cancelTool)
const home = ref<InstanceType<typeof HomeView>>()
function create() {
  guarded(() => {
    drawer.value = false
    if (store.data) {
      navigate(null)
    }
    nextTick(() => home.value?.openForm())
  })
}
watch(
  () => store.data?.project.id,
  () => {
    store.catalogOpen = false
    drawer.value = false
  }
)
watch(
  () => store.data?.items.length,
  () => {
    if (compact.value) store.catalogOpen = false
  }
)
function backToProjects() {
  store.catalogOpen = false
  nextTick(() => (drawer.value = compact.value))
}
function dismiss() {
  drawer.value = false
  store.catalogOpen = false
}
function shortcut(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || (!e.metaKey && !e.ctrlKey) || e.altKey || e.shiftKey) return
  if (document.querySelector('[role=dialog],[role=menu],[role=listbox]')) return
  if (e.code === 'KeyL') {
    e.preventDefault()
    configuring.value=false
    chat()
    nextTick(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label=Message]')?.focus())
  }
  if (e.code === 'KeyB' && !(e.target as Element)?.closest?.('input,textarea,[contenteditable]')) {
    e.preventDefault()
    if (store.catalogOpen) dismiss()
    else toggleNav()
  }
}
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut))
</script>
<template>
  <div class="flex h-full relative" @keydown.esc="drawer && dismiss()">
    <button
      v-if="drawer"
      aria-label="Dismiss navigation" tabindex="-1"
      class="absolute inset-0 z-20 bg-black/15"
      :class="store.catalogOpen && 'pointer-events-none'"
      @click="dismiss"
    />
    <aside
      v-if="visible"
      data-dock
      class="flex flex-col shrink-0 border-r border-default bg-muted"
      :class="compact ? 'absolute h-full z-30 shadow-xl' : 'relative'"
      :style="{ width: leftWidth + 'px' }"
      @keydown.esc.stop="dismiss"
    >
      <template v-if="store.catalogOpen && store.data">
        <UButton
          label="Back to projects"
          icon="i-lucide-arrow-left"
          variant="ghost"
          class="m-2"
          @click="backToProjects"
        />
        <CatalogPanel />
      </template>
      <WorkspaceNav v-else @create="create" />
      <PanelDivider side="left" :size="leftWidth" />
    </aside>
    <section class="flex-1 min-w-0 overflow-hidden" style="container-type: inline-size">
      <EditorView v-if="store.data" :key="store.data.project.id" @settings="$emit('settings')" />
      <HomeView v-else ref="home" @settings="$emit('settings')" />
    </section>
    <RightDock />
  </div>
</template>

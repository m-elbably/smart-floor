import { computed, reactive, ref, watch } from 'vue'
import { useWindowSize } from '@vueuse/core'
import { getSetting, setSetting } from '@/db/repo'
import { scheduleSave, useDb } from '@/db/sqlite'
import { store } from '@/editor/store'
import { guarded, select } from '@/ai/conversation/session'

const { width } = useWindowSize()
export const panels = reactive({ left: 240, right: 352, hidden: false, closed: false })
export const drawer = ref(false)
export const tab = ref<'Assistant' | 'Inspector'>('Assistant')
export const rightWidth = computed(() => (panels.closed ? 0 : Math.min(panels.right, Math.max(300, width.value - 632))))
export const compact = computed(() => width.value - rightWidth.value < 832)
export const leftWidth = computed(() => Math.min(panels.left, compact.value ? 360 : width.value - rightWidth.value - 632))
export const visible = computed(() => (compact.value ? drawer.value : !panels.hidden || store.catalogOpen))
export function resize(side: 'left' | 'right', value: number) {
  panels[side] = side === 'left' ? Math.max(200, Math.min(360, value)) : Math.max(300, Math.min(480, value))
}
export function initPanels() {
  const p = getSetting(useDb(), 'workspace', panels)
  for (const side of ['left', 'right'] as const) if (Number.isFinite(p[side])) resize(side, p[side])
  panels.hidden = p.hidden === true
  panels.closed = p.closed === true
  watch(panels, () => {
    if (store.recovery) return
    setSetting(useDb(), 'workspace', panels)
    scheduleSave()
  })
}
export function toggleNav() {
  if (compact.value) drawer.value = !drawer.value
  else panels.hidden = !panels.hidden
}
export function chat() {
  if (document.pointerLockElement) document.exitPointerLock()
  panels.closed = false
  tab.value = 'Assistant'
  drawer.value = false
}
export function newChat() {
  guarded(() => {
    select()
    chat()
  })
}
watch(compact, () => (drawer.value = false))
watch(
  () => store.catalogOpen,
  (v) => {
    drawer.value = compact.value && v
  }
)

import { computed, reactive, ref } from 'vue'
import { store } from '@/editor/store'
import { tx } from '@/db/repo'
import type { Message } from '@/ai/providers/provider'
import { useDb, scheduleSave } from '@/db/sqlite'
import * as db from '@/db/conversations'
export const reopen = ref<{ project: string; thread: string }>()
export const error = ref('')
export const transfer = ref<{ row: string; key: string; scope: string; revision?: number }>()
export const threads = ref<db.Thread[]>([])
export const activeId = ref('')
export const current = computed(() => threads.value.find((t) => t.id === activeId.value))
export const messages = ref<db.Entry[]>([])
export const owner = () => store.data?.project.id ?? null
export const draftKey = computed(() => activeId.value || 'new-' + owner())
const drafts = reactive(new Map<string, string>())
export const input = computed({
  get: () => drafts.get(draftKey.value) ?? '',
  set: (v) => drafts.set(draftKey.value, v)
})
export const consent = ref<{
  destination: string
  source?: string
  text: string
  context: string
  inspection: string
  thread: string
  model: string
  history: Message[]
}>()
export const includeHistory = ref(false)

let count = 60

export function refresh() {
  threads.value = db.threads(useDb())
  messages.value = activeId.value ? db.entries(useDb(), activeId.value, count) : []
}

export function older() {
  count += 60
  refresh()
}

export function select(id = '') {
  transfer.value = undefined
  count = 60
  reopen.value = undefined
  activeId.value = id
  consent.value = undefined
  error.value = ''
  refresh()
}

export function resume() {
  select(db.threads(useDb()).find((t) => t.projectId === owner() && !t.archivedAt)?.id)
}

export function record(turn: db.Turn, kind: db.Entry['kind'], body: string, details?: object) {
  tx(useDb(), () => db.append(useDb(), turn, kind, body, details))
  scheduleSave()
  refresh()
}

export function manageThread(id: string, action: Parameters<typeof db.manage>[2], title: string) {
  db.manage(useDb(), id, action, title)
  if (action === 'delete') drafts.delete(id)
  if (id === activeId.value && (action === 'archive' || action === 'delete')) select()
  else refresh()
  scheduleSave()
}

export function projectDeleted(id: string) {
  for (const t of threads.value) if (t.projectId === id) drafts.delete(t.id)
  drafts.delete('new-' + id)
  refresh()
}

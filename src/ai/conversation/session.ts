import { computed, ref, watch } from 'vue'
import { respond } from './approval'
import { dirty } from '@/ai/a2ui/feedback'
import { closeProject, openProject, store } from '@/editor/store'
import { useDb } from '@/db/sqlite'
import { get } from '@/db/repo'
import * as db from '@/db/conversations'
import {
  config,
  checkedAt,
  ready,
  unavailable,
  redact,
  redactor,
  invalidateConnection,
  forgetProvider,
  restoreSelection,
  useCheckedModel,
  discoverModels,
  checkConnection
} from './connections'
import {
  input,
  threads,
  activeId,
  current,
  messages,
  owner,
  draftKey,
  reopen,
  error,
  transfer,
  select,
  resume,
  refresh,
  manageThread,
  consent
} from './conversationState'
import { probe } from '@/ai/features/floor-planning/registry'
import { submitRoom, watchSurfaces } from './surfaceLifecycle'
import { prepareTurn } from './turnRouting'
import { executeTurn } from './turnCoordinator'

export { resumable } from './surfaceLifecycle'
export { approval, proposal, respond } from './approval'
export { config, activeApi, choices, checkedAt, providerLabel, selected } from './connections'
export {
  input,
  threads,
  activeId,
  current,
  messages,
  owner,
  draftKey,
  reopen,
  error,
  transfer,
  select,
  resume,
  refresh,
  older,
  projectDeleted,
  consent,
  includeHistory
} from './conversationState'
export { models, configuring, unavailable, ready, toolSupport } from './connections'

export function switchModel(id: string) {
  if (!busy.value) useCheckedModel(id)
}
export function disconnect() {
  cancel()
  forgetProvider()
}
export function restoreProvider() {
  if (busy.value) return
  consent.value = undefined
  restoreSelection()
}
export const operation = ref('')
export const status = computed(() =>
  operation.value === 'check'
    ? 'Checking…'
    : unavailable.value
      ? 'Unavailable'
      : ready.value
        ? 'Checked at ' + new Date(checkedAt.value).toLocaleTimeString()
        : 'Not checked'
)
export const busy = ref(false)
export const transferAction = ref<{ key: string; project?: string }>()
export function takeControl(id: string, project?: string) {
  const token = transfer.value
  transfer.value = undefined
  if (
    !token ||
    busy.value ||
    current.value?.archivedAt ||
    token.row !== id ||
    id !== messages.value.at(-1)?.id ||
    token.scope !== draftKey.value ||
    token.revision !== store.data?.project.updatedAt ||
    store.recovery
  )
    return
  if (project && !store.projects.some((p) => p.id === project)) return
  if (token.key === 'close project') navigate(null)
  else if (token.key === 'open project' && project) navigate(project)
  else {
    transferAction.value = { key: token.key, project }
    transferAction.value = undefined
  }
}

let controller: AbortController | undefined
export function cancel() {
  controller?.abort()
  respond(false)
  consent.value = undefined
}

watch(
  () => [input.value, store.activeFloorId, store.data?.project.updatedAt],
  () => {
    consent.value = undefined
  },
  { flush: 'sync' }
)
watch(
  config,
  () => {
    if (busy.value) cancel()
    invalidateConnection()
    consent.value = undefined
    error.value = ''
  },
  { flush: 'sync' }
)

// Invalidate authority before a synchronous surface refresh.
watchSurfaces()

export async function submitSurface(raw: string) {
  await submitRoom(raw, busy.value, () => request('continue'))
}

export async function request(action: 'discover' | 'check' | 'send' | 'consented' | 'continue', raw?: string) {
  const providerAction = action === 'discover' || action === 'check'
  const prepared = providerAction ? undefined : prepareTurn(action, raw, busy.value)
  if (providerAction) {
    if (busy.value || raw !== undefined) return
    error.value = ''
    const text = input.value.trim()
    if (redact(text) !== text) {
      error.value = 'Remove credentials from the model name and conversation.'
      return
    }
  } else if (!prepared) return
  consent.value = undefined
  operation.value = action
  busy.value = true
  controller = new AbortController()
  const { signal } = controller
  const safe = redactor()
  try {
    if (prepared) {
      const pending = executeTurn(prepared, signal, safe)
      if (pending) await pending
    } else if (action === 'discover') {
      await discoverModels(signal)
    } else {
      const warning = await checkConnection(signal, probe)
      if (warning) error.value = warning
    }
  } catch (e) {
    error.value = safe(
      signal.aborted ? 'Request cancelled.' : e instanceof Error ? e.message : 'Assistant unavailable.'
    )
    unavailable.value = !signal.aborted && providerAction
  } finally {
    operation.value = ''
    controller = undefined
    busy.value = false
  }
}

export const pendingSwitch = ref<(() => void) | null>(null)
// Recovery can start in a transaction outside the assistant. Never carry a
// queued switch, proposal or partial transcript across a connection failure.
watch(
  () => store.recovery,
  (paused) => {
    if (paused) {
      pendingSwitch.value = null
      cancel()
      activeId.value = ''
      messages.value = []
      threads.value = []
      reopen.value = undefined
    } else {
      resume()
    }
  },
  { flush: 'sync' }
)

export function guarded(action: () => void) {
  if (
    store.recovery ||
    (dirty.value && typeof window !== 'undefined' && !window.confirm('Continue and discard unsubmitted form edits?'))
  )
    return
  if (busy.value) pendingSwitch.value = action
  else action()
}
export function stopAndSwitch() {
  const next = pendingSwitch.value
  pendingSwitch.value = null
  if (!next) return
  cancel()
  if (!busy.value) next()
  else {
    const stop = watch(
      busy,
      (value) => {
        if (!value) {
          stop()
          if (!store.recovery) next()
        }
      },
      { flush: 'post' }
    )
  }
}

let settle: (() => void) | undefined
export function beforeClose(handler: () => void) {
  settle = handler
}
export function navigate(projectId: string | null, threadId?: string) {
  guarded(() => {
    const thread = threadId ? db.lookup(useDb(), threadId) : undefined
    if (
      (threadId && !thread) ||
      (thread && thread.projectId !== projectId) ||
      (projectId && !get(useDb(), 'projects', projectId))
    ) {
      refresh()
      error.value = 'Project or conversation unavailable.'
      return
    }
    if (owner() !== projectId) {
      if (store.data) {
        settle?.()
        store.view = '2d'
        store.tool = 'select'
        store.hover = null
        closeProject()
      }
      if (projectId) openProject(projectId)
    }
    if (thread) select(thread.id)
    else resume()
  })
}

export function manage(id: string, action: Parameters<typeof db.manage>[2], title = '') {
  guarded(() => {
    manageThread(id, action, title)
  })
}

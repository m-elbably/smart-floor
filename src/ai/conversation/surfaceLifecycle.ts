import { computed, watch } from 'vue'
import { resetFeedback, warning } from '@/ai/a2ui/feedback'
import { activateNative, native } from '@/ai/features/native/tasks'
import { restoredTask } from '@/ai/features/floor-planning/roomTask'
import { store } from '@/editor/store'
import { tx } from '@/db/repo'
import { config, ready, redact } from './connections'
import { activeId, messages, current, owner, consent, refresh } from './conversationState'
import { useDb, scheduleSave } from '@/db/sqlite'
import * as db from '@/db/conversations'
import { activate, detailsFor, live, roomSubmission } from '@/ai/features/floor-planning/liveRoom'

export function watchSurfaces() {
  // The current tail is the sole source of resumable facts. No persisted action is executable.
  watch(
    [
      activeId,
      () => messages.value.at(-1)?.id,
      () => current.value?.archivedAt,
      owner,
      () => store.activeFloorId,
      () => store.data?.project.updatedAt,
      () => config.provider,
      () => config.model,
      () => config.url,
      () => (native.value?.task.selection ? JSON.stringify(store.selection) : undefined)
    ],
    () => {
      const row = messages.value.at(-1)
      const visible =
        row?.conversationId === activeId.value && current.value?.projectId === owner() && !current.value?.archivedAt
          ? row
          : undefined
      resetFeedback()
      activate(visible)
      activateNative(visible)
    },
    { flush: 'sync' }
  )
}

export function savedRoom() {
  const row = messages.value.at(-1)
  const task = restoredTask(row)
  if (
    !row ||
    !task ||
    row.conversationId !== activeId.value ||
    current.value?.archivedAt ||
    current.value?.projectId !== owner() ||
    task.project !== owner() ||
    task.floor !== store.activeFloorId ||
    task.revision !== store.data?.project.updatedAt ||
    JSON.parse(row.details!).code !== 'roomReady'
  )
    return
  return { row, task }
}
export const resumable = computed(() => !!savedRoom())

export async function submitRoom(raw: string, busy: boolean, resume: () => Promise<void>) {
  const state = live.value
  const event = state?.handle.read(raw)
  if (!state || busy || consent.value) return
  if (!event) {
    warning.value = 'These details could not be accepted. Check the current form or reply in chat.'
    return
  }
  const { task, row, taskId, surface } = state
  try {
    const { merged, next, body } = roomSubmission(state, event)
    if (redact(body) !== body || redact(raw) !== raw) throw new Error('Remove the API key from the room details.')
    const turn = {
      conversationId: row.conversationId,
      turnId: crypto.randomUUID(),
      provider: 'local',
      model: ''
    }
    const dbi = useDb()
    tx(dbi, () => {
      const thread = db.lookup(dbi, row.conversationId)
      if (
        live.value !== state ||
        activeId.value !== row.conversationId ||
        !thread ||
        thread.archivedAt ||
        thread.projectId !== owner() ||
        task.project !== owner() ||
        task.floor !== store.activeFloorId ||
        task.revision !== store.data?.project.updatedAt ||
        db.entries(dbi, row.conversationId, 1)[0]?.id !== row.id
      )
        throw new Error('This form has expired.')
      db.append(dbi, turn, 'user', body, {
        code: 'roomSubmission',
        taskId,
        source: row.id,
        generation: surface.id,
        status: event.cancel ? 'cancelled' : 'completed',
        values: event.context
      })
      db.append(
        dbi,
        turn,
        'assistant',
        merged?.answer ?? (next ? 'Details saved. Ready for review.' : 'Cancelled. No changes made.'),
        next ? { ...detailsFor(next, taskId), code: merged?.answer ? 'clarify' : 'roomReady' } : undefined
      )
    })
    activate()
    scheduleSave()
    refresh()
    if (next && !merged?.answer && ready.value) await resume()
  } catch (e) {
    warning.value = e instanceof Error ? e.message : 'Unable to save these details.'
  }
}

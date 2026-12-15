import { shallowRef } from 'vue'
import type { Entry } from '@/db/conversations'
import { store, activeFloor } from '@/editor/store'
import { restoredTask, mergeRoom, missingFields, type RoomTask } from './roomTask'
import { buildRoom, rooms, roomLayout } from './surfaces'
import { channel, type Values } from '@/ai/a2ui/protocol'

export function detailsFor(task: RoomTask, taskId: string) {
  const s = buildRoom(task)
  return {
    roomTask: task,
    taskId,
    surface: s
      ? { v: 1, template: s.component, protocol: '1.0', catalog: rooms.catalogId, initial: s.initial, status: 'open' }
      : undefined
  }
}

function restore(row: Entry) {
  const task = restoredTask(row)
  if (
    !task ||
    task.project !== store.data?.project.id ||
    task.floor !== store.activeFloorId ||
    task.revision !== store.data.project.updatedAt
  )
    return
  const details = JSON.parse(row.details!)
  const meta = details.surface
  if (
    meta &&
    (meta.v !== 1 || meta.protocol !== '1.0' || meta.catalog !== rooms.catalogId || !rooms.templates.includes(meta.template))
  )
    return
  const surface = buildRoom(task)
  if (!surface || (meta && (meta.status !== 'open' || meta.template !== surface.component))) return
  const taskId = typeof details.taskId === 'string' ? details.taskId : row.id
  const layout = roomLayout(
    surface,
    activeFloor.value?.name ?? '',
    missingFields(task).some((k) => k === 'x' || k === 'y') || task.x !== undefined,
    task.outdoorOnly
  )
  return { row, task, taskId, surface, layout, handle: channel(rooms, surface) }
}

export const live = shallowRef<ReturnType<typeof restore>>()
export {dirty,warning} from '@/ai/a2ui/feedback'
export function activate(row?: Entry) {
  live.value?.handle.close()
  live.value = row ? restore(row) : undefined
}

// Only fields exposed by this layout may differ from the confirmed initial values.
export function roomSubmission(state: NonNullable<typeof live.value>, event: { cancel: boolean; context: Values }) {
  const { task, surface } = state
  const editable = new Set(state.layout.groups.flatMap((group) => group.fields.map((field) => field.key)))
  if (Object.entries(event.context).some(([key, v]) => !editable.has(key) && surface.initial[key] !== v))
    throw new Error('This form cannot change that field.')
  const merged = event.cancel ? undefined : mergeRoom(task, event.context)
  const next = merged?.task
  const body = next
    ? next.name +
      ' · ' +
      next.type +
      ' · ' +
      next.width +
      ' × ' +
      next.length +
      ' m' +
      (next.x !== undefined ? ' · X ' + next.x : '') +
      (next.y !== undefined ? ' · Y ' + next.y : '')
    : 'Cancel room'
  return { merged, next, body }
}

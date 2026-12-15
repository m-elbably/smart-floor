import type { Entry } from '@/db/conversations'
import { FLOOR_TABLES } from '@/db/repo'
import { store } from '@/editor/store'
import { object } from '@/ai/a2ui/protocol'
import { here } from './domain'

export type Family = (typeof FLOOR_TABLES)[number]
type Targets = Partial<Record<Family, string>>
export interface Focus {
  project: string
  floor: string
  revision: number
  last: Family
  ids: Targets
}

function present(family: Family, id: unknown): id is string {
  return typeof id === 'string' && !!store.data?.[family].some((e) => e.id === id && here(e))
}

// Metadata only suggests a target. Never parse display text, remote output or an
// earlier conversation. The active tool must still authorize and resolve the ID.
export function readFocus(row?: Entry): Focus | undefined {
  if (!store.data || row?.kind !== 'assistant' || !row.details) return
  try {
    const details = JSON.parse(row.details)
    if (details?.v !== 1) return
    const f =
      details.code === 'itemFocus' && row.provider === 'local'
        ? { ...details, last: 'items', ids: { items: details.id } }
        : details.focus
    if (
      f?.project !== store.data.project.id ||
      f.floor !== store.activeFloorId ||
      f.revision !== store.data.project.updatedAt ||
      !FLOOR_TABLES.includes(f.last) ||
      !object(f.ids)
    )
      return
    const ids: Targets = {}
    for (const k of FLOOR_TABLES) if (present(k, f.ids[k])) ids[k] = f.ids[k]
    return { project: f.project, floor: f.floor, revision: f.revision, last: f.last, ids }
  } catch {
    return
  }
}

export function appliedFocus(previous: Focus | undefined, family: Family | undefined, id: unknown): Focus | undefined {
  const data = store.data
  if (!data || !family || !present(family, id)) return
  const project = data.project.id,
    floor = store.activeFloorId
  const ids = previous?.project === project && previous.floor === floor ? previous.ids : {}
  return { project, floor, revision: data.project.updatedAt, last: family, ids: { ...ids, [family]: id } }
}
export const pronoun = /^(?:it|this one|that one|(?:the )?previous one)$/i
export function immediate(focus: Focus | undefined, family: Family) {
  return focus?.last === family ? focus.ids[family] : undefined
}

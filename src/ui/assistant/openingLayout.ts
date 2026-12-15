import type { EditorLayout } from '@/ai/a2ui/editorLayout'
import type { Values } from '@/ai/a2ui/protocol'
import { current, mergeFields } from '@/ai/features/native/domain'
import {
  defaultPreset,
  midpoint,
  openingCandidate,
  openingRoom,
  selectedPiece,
  wallChoices
} from '@/ai/features/native/openingPlacement'
import { native } from '@/ai/features/native/tasks'
import { segDistance } from '@/editor/geometry'
import { showWallGuide } from '@/editor/tools'
import { store } from '@/editor/store'
import { DOOR_PRESETS, WINDOW_PRESETS } from '@/editor/presets'

export function openingLayout(state: NonNullable<typeof native.value>): EditorLayout {
  const { task, tool, surface, confirm, cancel } = state
  const kind = tool.id.endsWith('door') ? 'door' : 'window'
  const editing = tool.id.startsWith('edit')
  const initial = { ...surface.initial }
  if (!editing) initial.preset ??= defaultPreset(kind)
  function suggest(v: Values) {
    if (v.host && v.along === undefined && v.preset) {
      try {
        v.along = midpoint(kind, v)
      } catch {
        /* Leave an obstructed midpoint blank. The form explains why. */
      }
    }
  }
  suggest(initial)
  return {
    surface,
    confirm,
    cancel,
    initial,
    title: (editing ? 'Edit ' : 'Add ') + kind,
    label: 'Review ' + kind,
    update(previous, patch) {
      const next = mergeFields(tool, previous, patch)
      if (patch.host || patch.preset) suggest(next)
      const pending = { ...next }
      for (const field of tool.fields(next)) {
        if (field.kind !== 'number') continue
        const value = next[field.key]
        if (value === '') delete pending[field.key]
        else if (value !== undefined) pending[field.key] = Number(value)
      }
      state.pending = pending
      return next
    },
    guide(v, picking, select) {
      const active = () => native.value === state && current(task) && !store.recovery
      if (!active()) return () => {}
      const pieces = wallChoices(openingRoom(v))
      const piece = selectedPiece(v, pieces)
      return showWallGuide({
        line: piece?.line,
        start: piece?.start,
        pick: picking
          ? (point, tolerance) => {
              if (!active()) return
              const hits = pieces.filter(
                ({ wall }) => segDistance(point, wall.a, wall.b) <= tolerance + wall.thickness / 2
              )
              if (hits.length === 1) select('host', hits[0].value)
            }
          : undefined
      })
    },
    present(v) {
      const piece = selectedPiece(v)
      const preset = (kind === 'door' ? DOOR_PRESETS : WINDOW_PRESETS)[String(v.preset)]
      const fields = tool.fields(v).filter((f) => {
        if (editing && !v.target) return f.key === 'target'
        if (f.key === 'hinge' && (v.preset === 'double' || v.preset === 'opening')) return false
        if (f.key === 'swing' && v.preset === 'opening') return false
        if (f.key === 'along' && !piece) return false
        if (f.key === 'host' && store.view === '2d' && f.options?.length) f.pick = 'Pick wall on plan'
        if (piece && f.key === 'along') f.range = { min: piece.from, max: piece.to }
        if (preset && ['width', 'height', 'sill'].includes(f.key)) {
          f.advanced =
            v[f.key] === undefined || v[f.key] === '' || +v[f.key] === preset[f.key as 'width' | 'height' | 'sill']
        }
        return true
      })
      let summary = ''
      let problem: string | undefined
      if (preset) {
        const supplied = (k: 'width' | 'height' | 'sill') => (v[k] === '' ? preset[k] : (v[k] ?? preset[k]))
        summary = supplied('width') + ' × ' + supplied('height') + ' m'
        if (kind === 'window') summary += ' · Sill ' + supplied('sill') + ' m'
      }
      if (piece && v.preset) {
        try {
          if (v.along === undefined || v.along === '') midpoint(kind, v)
          else {
            const { o } = openingCandidate(kind, v)
            if (o.preset === 'custom' && preset) summary += ' · Custom ' + kind
          }
        } catch (e) {
          problem = e instanceof Error ? e.message : 'Check the position and dimensions.'
        }
      }
      return { fields, summary, problem }
    }
  }
}

import { details } from '../details'
import { watch } from 'vue'
import { activeFloor, store } from '@/editor/store'
import { execute } from '@/editor/commands'
import { bounded } from '../providers/provider'
import type { TurnUI } from './orchestrator'
import type { Command } from '@/editor/commands'
import type { Project, Vec2 } from '@/types'

export type Change = ({ command: Command; direct?: never } | { command?: never; direct: () => void }) & {
  history?: 'undo' | 'redo'
  label: string
  polygon?: Vec2[]
  lines?: Vec2[][]
  color?: string
  opening?: NonNullable<typeof store.ui.review>['opening']
  before?: object
  after?: object
  createdId?: string
  onSuccess?(): void
}

function drawing({ label, polygon, lines, color, opening }: Change) {
  if (polygon) return { name: label, polygon, lines, color, opening, floorId: store.activeFloorId }
}

function describe(change: Change) {
  const describeValues = (v: object) =>
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => {
        if (k === 'center') return '(' + x.join(', ') + ') m'
        if (k === 'sizeM') return x.join(' × ') + ' m'
        if (k === 'rotation') return x + '°'
        if (k === 'scale' && Array.isArray(x) && new Set(x).size === 1) return x[0] + '× scale'
        const label = k.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase())
        return label[0].toUpperCase() + label.slice(1) + ' ' + details(x)
      })
      .join(' · ')
  return bounded(
    [
      change.label,
      store.data ? store.data.project.name + ' / ' + activeFloor.value!.name : 'Home',
      change.before ? 'Before · ' + describeValues(change.before) : '',
      change.after ? 'After · ' + describeValues(change.after) : '',
      change.history
        ? 'Moves this edit to ' + (change.history === 'undo' ? 'Redo.' : 'Undo.')
        : change.direct
          ? 'This action is outside design undo.'
          : 'You can undo this change.'
    ]
      .filter(Boolean)
      .join('\n'),
    8192,
    'Review'
  )
}

// Capture every design field, including nested edits that precede a revision bump.
// Reading thumbnail here (even via rest destructuring) would subscribe to background captures.
function reviewData() {
  const data = store.data
  if (!data) return null
  const { id, name, description, site, createdAt, updatedAt } = data.project
  const project: Omit<Project, 'thumbnail'> = { id, name, description, site, createdAt, updatedAt }
  return { ...data, project }
}

// Deterministic tasks never synthesize model tool calls or return project data to a provider.
export async function reviewLocal(prepare: () => Change, ui: TurnUI, signal: AbortSignal, first = prepare()) {
  const preview = describe(first)
  let stale = false
  const stop = watch(
    () => [
      store.projects,
      store.view,
      store.showLabels,
      store.showDims,
      store.floorVisibility,
      reviewData(),
      store.activeFloorId,
      store.settings,
      store.selection,
      store.recovery,
      store.customTemplates
    ],
    () => {
      stale = true
      ui.expire?.()
    },
    { deep: true, flush: 'sync' }
  )
  try {
    signal.throwIfAborted()
    ui.verify?.()
    const yes = await ui.approve(preview, drawing(first))
    signal.throwIfAborted()
    ui.verify?.()
    if (stale) throw Error('Design changed. Please review again.')
    if (!yes) {
      ui.event?.('Rejected', 'reject')
      return 'Rejected. No changes made.'
    }
    if (store.view === 'walk' || store.recovery) throw Error('Exit walk or recover the workspace first.')
    const checked = prepare()
    if (
      JSON.stringify([first.before, first.after]) !== JSON.stringify([checked.before, checked.after]) ||
      describe(checked) !== preview ||
      JSON.stringify(drawing(checked)) !== JSON.stringify(drawing(first))
    )
      throw Error('Preview changed. Review again.')
    stop()
    ui.event?.('Execution started', 'dispatch')
    if (checked.direct) checked.direct()
    else execute(checked.command)
    ui.applied('Applied · ' + preview, { entityId: checked.createdId })
    checked.onSuccess?.()
    return 'Change applied. See the confirmed details above.'
  } finally {
    stop()
  }
}

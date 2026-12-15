import { CATEGORIES, catalogItem, catalogState, thumbnail } from '@/catalog'
import { itemLimits } from '@/editor/furniture'
import { format } from '@/editor/units'
import { store } from '@/editor/store'
import type { EditorLayout } from '@/ai/a2ui/editorLayout'
import { showWallGuide } from '@/editor/tools'
import { mounts, placementDefaults } from '@/ai/features/native/furniture'
import { current, mergeFields } from '@/ai/features/native/domain'
import { openingLayout } from './openingLayout'
import { native } from '@/ai/features/native/tasks'

export function editorLayout(state: NonNullable<typeof native.value>): EditorLayout {
  const { tool, surface, confirm, cancel } = state
  if (tool.feature === 'openings' && !tool.id.startsWith('remove_')) return openingLayout(state)
  const placing = tool.id === 'place_item'
  return {
    surface,
    initial: placing ? placementDefaults({ ...surface.initial }) : undefined,
    guide(v, picking, select) {
      const active = () => native.value === state && current(state.task) && !store.recovery && store.view === '2d'
      if (!placing || !v.asset || !active()) return () => {}
      const line = v.mount ? mounts(v.room).find((m) => m.value === v.mount)?.line : undefined
      return showWallGuide({
        line,
        pick: picking
          ? ([x, y]) => {
              if (!active()) return
              select('x', String(Number(x.toFixed(3))))
              select('y', String(Number(y.toFixed(3))))
            }
          : undefined
      })
    },
    confirm,
    cancel,
    title: tool.title,
    label: tool.submitLabel ?? 'Review details',
    update(values, patch) {
      const next = mergeFields(tool, values, patch)
      if (placing) {
        if (next.asset !== values.asset) placementDefaults(next)
        const pending = { ...next }
        for (const f of tool.fields(next)) {
          if (f.kind !== 'number') continue
          if (pending[f.key] === '') delete pending[f.key]
          else if (pending[f.key] !== undefined) pending[f.key] = Number(pending[f.key])
        }
        state.pending = pending
      }
      return next
    },
    present(values) {
      const fields = tool.fields(values)
      const cards = fields.find((f) => f.kind === 'cards')
      const summary =
        +values.width > 0 && +values.length > 0
          ? 'Area ' + (+values.width * +values.length).toFixed(2) + ' m²'
          : undefined
      if (!cards) return { fields, summary }
      const items = (cards.options ?? []).flatMap((option) => {
        const def = catalogItem(option.value)
        if (!def) return []
        const { min, max } = itemLimits(def)
        return [
          {
            id: def.id,
            name: def.name,
            category: def.category,
            image: () => thumbnail(def),
            details: [
              def.size.map((n) => format(n, store.settings.units)).join(' × '),
              def.placement,
              'Scale ' + min + '–' + max + '×',
              ...(def.variants ?? []).map((v) => v.name)
            ].join(' · ')
          }
        ]
      })
      return {
        summary:
          placing && values.mount
            ? 'Pick a point on the facing side, less than 0.8 m from the selected wall.'
            : summary,
        fields: fields
          .filter(
            (f) =>
              f !== cards &&
              f.key !== 'query' &&
              (!placing || values.asset || f.key === 'room' || values[f.key] !== undefined)
          )
          .map((f) =>
            placing && f.key === 'y' && values.asset && store.view === '2d'
              ? { ...f, pick: 'Pick position on plan' }
              : f
          ),
        cards: {
          items,
          categories: CATEGORIES,
          key: cards.key,
          searchKey: fields.find((f) => f.key === 'query')?.key,
          selected: String(values[cards.key] ?? ''),
          query: String(values.query ?? ''),
          version: catalogState.version
        }
      }
    }
  }
}

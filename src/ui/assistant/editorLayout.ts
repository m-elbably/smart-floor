import { CATEGORIES, catalogItem, catalogState, thumbnail } from '@/catalog'
import { itemLimits } from '@/editor/furniture'
import { format } from '@/editor/units'
import { store } from '@/editor/store'
import type { EditorLayout } from '@/ai/a2ui/editorLayout'
import { mergeFields } from '@/ai/features/native/domain'
import type { native } from '@/ai/features/native/tasks'

export function editorLayout({ tool, surface, confirm, cancel }: NonNullable<typeof native.value>): EditorLayout {
  return {
    surface,
    confirm,
    cancel,
    title: tool.title,
    label: tool.submitLabel ?? 'Review details',
    update: (values, patch) => mergeFields(tool, values, patch),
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
        summary,
        fields: fields.filter((f) => f !== cards && f.key !== 'query'),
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

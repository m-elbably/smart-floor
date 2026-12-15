import { history } from '@/editor/commands'
import { details } from '../../details'
import { format, formatArea } from '@/editor/units'
import { itemLimits } from '@/editor/furniture'
import { activeFloor, store } from '@/editor/store'
import { floorWalls } from '@/editor/model'
import { area, dist, edges } from '@/editor/geometry'
import { summary } from '@/editor/summary'
import { buildSchedule } from '@/export/schedule'
import { catalogItem, search } from '@/catalog'
import { TEMPLATES, FLOOR_MATERIALS } from '@/editor/presets'
import { bytes } from '@/ai/providers/provider'

const length = (n: number) => format(n, store.settings.units, 4)
const surface = (n: number) =>
  store.settings.units === 'metric' ? Number(n.toFixed(4)) + ' m²' : formatArea(n, store.settings.units)
const pageSize = 8
export function inspect(text: string) {
  const data = store.data,
    floor = activeFloor.value
  if (/^save status[.?]?$/i.test(text))
    return store.recovery ? 'Local save · recovery required' : 'Local save · ' + store.saveState
  if (store.recovery) return
  if (/^(?:show|list|inspect|read) (?:the )?defaults[.?]?$/i.test(text)) {
    const { grid, floorHeight, slab, wallInterior, wallExterior, theme, units } = store.settings
    return (
      'Application defaults · metres · ' +
      details({ grid, floorHeight, slab, wallInterior, wallExterior, theme, units })
    )
  }
  const projects = /^(?:list|find) projects(?: matching (.{1,100}?))?(?: page ([1-9]\d{0,4}))?$/i.exec(text)
  if (projects && !data) {
    const rows = store.projects.filter((p) => p.name.toLowerCase().includes((projects[1] ?? '').toLowerCase()))
    const page = Number(projects[2] ?? 1)
    const reply = [
      'Local projects · ' + rows.length,
      ...rows.slice((page - 1) * pageSize, page * pageSize).map((p) => p.name + ' · ' + p.id)
    ].join('\n')
    return bytes(reply) > 12000 ? 'Narrow the project search.' : reply
  }
  if (!data || !floor) return
  const match =
    /^(?:show|list|inspect|read|measure) (?:me )?(?:the )?(?:current )?(history|view|floor summary|favorites|recent items|project details|zones|garden zones|site|walls|fences|doors|windows|openings|stairs|furniture|items|selection|templates|materials|floor details|room details|quantities|summary|catalog)(?: page ([1-9]\d{0,4}))?[.?!]?$/i.exec(
      text
    )
  if (!match) return
  const kind = match[1].toLowerCase(),
    page = Number(match[2] || 1)
  const here = (e: { floorId: string }) => e.floorId === floor.id
  const rows = (): string[] => {
    switch (kind) {
      case 'favorites':
      case 'recent items':
        return (kind === 'favorites' ? store.settings.favourites : store.settings.recent).map((id) =>
          [catalogItem(id)?.name, id].join(' · ')
        )
      case 'history':
        return ['Undo · ' + (history.undo || 'empty'), 'Redo · ' + (history.redo || 'empty')]
      case 'view':
        return [
          details({
            view: store.view,
            visibility: store.floorVisibility,
            dimensions: store.showDims,
            labels: store.showLabels
          })
        ]
      case 'project details':
        return [data.project.name, data.project.id, data.project.description ?? '']
      case 'site':
        return data.project.site ? [surface(area(data.project.site)) + ' · ' + details(data.project.site)] : []
      case 'floor summary':
      case 'summary': {
        const { floors, ...totals } = summary(data, store.settings)
        return [
          ...(kind === 'floor summary'
            ? []
            : [
                details({
                  ...totals,
                  gross: surface(totals.gross),
                  net: surface(totals.net),
                  site: totals.site === null ? null : surface(totals.site)
                })
              ]),
          ...floors
            .filter((f) => kind === 'summary' || f.id === floor.id)
            .map((f) => f.name + ' · gross ' + surface(f.gross) + ' · room polygons ' + surface(f.net))
        ]
      }
      case 'quantities':
        return buildSchedule(data, store.settings.units)
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
      case 'floor details':
        return data.floors.map(
          (f) =>
            f.name +
            ' · level ' +
            f.level +
            ' · height ' +
            length(f.height) +
            ' · slab ' +
            length(f.slab) +
            ' · elevation ' +
            length(f.elevation) +
            (f.id === floor.id ? ' · active' : '') +
            ' · visibility ' +
            store.floorVisibility +
            ' · ' +
            f.id
        )
      case 'materials':
        return Object.entries(FLOOR_MATERIALS).map(([id, m]) => m.label + ' · ' + id + ' · ' + m.color)
      case 'room details':
        return data.rooms.filter(here).map((r) =>
          [
            r.name,
            r.kind,
            r.floorMaterial,
            r.wallColor,
            r.ceiling ? 'ceiling' : 'open',
            surface(area(r.polygon)),
            edges(r.polygon)
              .map(([a, b]) => length(dist(a, b)))
              .join(', '),
            r.id
          ].join(' · ')
        )
      case 'zones':
      case 'garden zones':
        return data.zones
          .filter(here)
          .map((z) =>
            [
              z.kind,
              surface(area(z.polygon)),
              z.id,
              details(z.polygon),
              z.kind === 'pool' ? z.props.depth + ' m deep' : ''
            ].join(' ')
          )
      case 'walls':
      case 'fences':
        return floorWalls(data, floor.id, store.settings)
          .filter((w) => kind === 'walls' || w.kind === 'fence')
          .map((w) =>
            [
              w.kind,
              w.wallId ?? details(w.hosts),
              length(dist(w.a, w.b)),
              length(w.height) + ' high',
              length(w.thickness) + ' thick'
            ].join(' · ')
          )
      case 'openings':
      case 'doors':
      case 'windows':
        return data.openings
          .filter(here)
          .filter((o) => kind === 'openings' || kind === o.kind + 's')
          .map((o) =>
            [
              o.kind,
              o.preset,
              o.id,
              details(o.host),
              length(o.along),
              length(o.width) + ' × ' + length(o.height),
              length(o.sill) + ' sill'
            ].join(' · ')
          )
      case 'stairs':
        return data.stairs
          .filter(here)
          .map((s) => [s.id, s.kind, s.x, s.y, s.rotation + '°', details(s.params)].join(' · '))
      case 'items':
      case 'furniture':
        return data.items
          .filter(here)
          .map((i) =>
            [
              i.name || catalogItem(i.catalogId)?.name,
              i.catalogId,
              i.id,
              '(' + [i.x, i.y, i.z].join(', ') + ')',
              i.rotation + '°',
              i.scale.join(' × '),
              i.variant
            ].join(' · ')
          )
      case 'templates':
        return [
          ...Object.entries(TEMPLATES).map(([id, t]) => id + ' · ' + t.label),
          ...store.customTemplates.map((t) => t.id + ' · ' + t.label)
        ]
      case 'selection':
        return [data.rooms, data.items, data.stairs, data.zones, data.openings, data.walls].flatMap((list) =>
          list
            .filter(here)
            .filter((r) => store.selection.includes(r.id))
            .map((r) => r.id)
        )
      case 'catalog':
        return search('').map((d) =>
          [
            d.name,
            d.id,
            d.category,
            d.size.map(length).join(' × '),
            d.placement,
            'Scale ' + itemLimits(d).min + '–' + itemLimits(d).max + '×'
          ].join(' · ')
        )
      default:
        return []
    }
  }
  const values = rows()
  const list = values.slice((page - 1) * pageSize, page * pageSize)
  const scope = ['favorites', 'recent items'].includes(kind)
    ? 'Application'
    : ['project details', 'history', 'quantities', 'summary', 'site', 'floor details'].includes(kind)
      ? data.project.name
      : ['templates', 'materials', 'catalog'].includes(kind)
        ? 'Library'
        : floor.name
  const result = [
    scope + ' · ' + kind + ' · ' + values.length,
    ...list,
    page * pageSize < values.length ? 'Next: list ' + kind + ' page ' + (page + 1) : ''
  ]
    .join('\n')
    .trim()
  return bytes(result) > 12000 ? 'Result too large. Narrow the selection.' : result
}

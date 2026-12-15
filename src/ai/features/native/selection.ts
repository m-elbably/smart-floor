import {
  requireTarget,
  enumField,
  start,
  type Route,
  choice,
  here,
  point,
  numberField,
  validate,
  type DesignTool,
  type Field
} from './domain'
import { boxSelection } from '@/editor/box'
import { batch, locate } from '@/editor/commands'
import { fitAlong, hostLine } from '@/editor/model'
import { dist } from '@/editor/geometry'
import { store } from '@/editor/store'
import { construction, previewEdits } from './construction'
import { roomTools } from './properties'
import { itemTools, UnchangedItem } from './furniture'
import { levels } from './levels'
import { outdoorTools } from './outdoor'
import type { Values } from '../../a2ui/protocol'
export const box: DesignTool = {
  id: 'box_select',
  feature: 'selection',
  title: 'Select inside rectangle',
  fields: () => [
    ...point,
    numberField('x2', 'Opposite X (m)'),
    numberField('y2', 'Opposite Y (m)'),
    enumField('mode', 'Selection', ['replace', 'extend'])
  ],
  prepare(v) {
    const selection = boxSelection([+v.x, +v.y], [+v.x2, +v.y2], v.mode === 'extend')
    return {
      label: 'Box selection',
      before: { selection: store.selection },
      after: { selection },
      direct() {
        store.selection = selection
      }
    }
  }
}

// Restrict each edit to one shared property. Reuse the single-target validators,
// including host, scale, variant and stair limits, then validate the final batch.
const adapters = [...construction, ...roomTools, ...itemTools, ...levels, ...outdoorTools]
function editable() {
  const d = store.data!
  const ids = store.selection
  const table = locate(ids[0])?.t
  if (!table || new Set(ids).size !== ids.length || ids.some((id) => locate(id)?.t !== table || !here(locate(id)!.e)))
    return []
  const targets = ids.map((id) => ({ target: id }))
  const choices: { field: Field; tools: DesignTool[]; rows: Values[] }[] = []
  function allow(id: string | string[], rows: Values[], keys: string[]) {
    const tools = rows.map((_, i) => adapters.find((a) => a.id === (Array.isArray(id) ? id[i] : id))!)
    const lists = rows.map((row, i) => tools[i].fields(row))
    for (const key of keys) {
      const shared = lists.map((list) => list.find((f) => f.key === key)).filter((f): f is Field => !!f)
      const first = shared[0]
      if (
        !first ||
        shared.length !== rows.length ||
        shared.some((f) => f.label !== first.label || f.kind !== first.kind)
      )
        continue
      const field = { ...first, optional: false }
      if (first.options) {
        field.options = first.options.filter((o) =>
          shared.every((f) => f.options?.some((v) => v.value === o.value && v.label === o.label))
        )
        if (!field.options.length) continue
      }
      if (first.kind === 'number') {
        field.min = Math.max(...shared.map((f) => f.min!))
        field.max = Math.min(...shared.map((f) => f.max!))
        if (field.min > field.max) continue
      }
      choices.push({ field, tools, rows })
    }
  }
  if (table === 'rooms') {
    for (const t of roomTools.slice(1)) {
      if (
        ['room_ceiling', 'room_wallColor'].includes(t.id) &&
        d.rooms.some((r) => ids.includes(r.id) && r.kind === 'outdoor')
      )
        continue
      allow(t.id, targets, [t.id.slice(5)])
    }
    allow('retype_room', targets, ['kind'])
  } else if (table === 'items') {
    for (const t of itemTools)
      if (['rotate_item', 'elevate_item', 'resize_item', 'recolor_item'].includes(t.id))
        allow(t.id, targets, ['rotation', 'z', 'scale', 'variant'])
  } else if (table === 'walls') {
    allow(
      'edit_wall',
      ids.map((target) => {
        const w = d.walls.find((w) => w.id === target)!
        return { target, kind: w.kind, x: w.a[0], y: w.a[1], x2: w.b[0], y2: w.b[1] }
      }),
      ['kind', 'height', 'thickness']
    )
  } else if (table === 'zones') {
    const rows = ids.map((target) => ({ target, kind: d.zones.find((z) => z.id === target)!.kind }))
    allow('change_zone', rows, rows.every((z) => z.kind === 'pool') ? ['kind', 'depth'] : ['kind'])
  } else if (table === 'stairs') {
    allow(
      'edit_stair',
      ids.map((target) => {
        const { x, y, kind, rotation } = d.stairs.find((s) => s.id === target)!
        return { target, x, y, kind, rotation }
      }),
      ['kind', 'width', 'going', 'steps', 'rotation', 'left', 'right']
    )
  } else if (table === 'openings') {
    const selected = ids.map((id) => d.openings.find((o) => o.id === id)!)
    const kind = selected[0].kind
    allow(
      selected.map((o) => 'edit_' + o.kind),
      selected.map((o) => {
        const host = 'wallId' in o.host ? o.host.wallId : o.host.roomId + '/' + o.host.edge
        const row: Values = { target: o.id, host, along: o.along, preset: o.preset, width: o.width, height: o.height }
        if (o.kind === 'window') row.sill = o.sill
        else Object.assign(row, { hinge: o.props.hinge ?? 'left', swing: o.props.swing ?? 'in' })
        return row
      }),
      selected.every((o) => o.kind === kind)
        ? ['preset', 'height', 'width', 'hinge', 'swing', 'sill']
        : ['height', 'width']
    )
  }
  return choices
}
export const editSelection: DesignTool = {
  id: 'edit_selection',
  feature: 'selection',
  title: 'Edit a shared property',
  fields(v) {
    const all = editable()
    const option = all.find((c) => c.field.key === v.property)
    const fields = [
      choice(
        'property',
        'Shared property',
        all.map((c) => ({ value: c.field.key, label: c.field.label }))
      )
    ]
    fields[0].resets = [...all.map((c) => c.field.key), 'depth']
    if (option) {
      fields.push(option.field)
      if (option.tools[0].id === 'change_zone' && v.kind === 'pool')
        fields.push(numberField('depth', 'Pool depth (m)', 0.3, 4))
    }
    return fields
  },
  prepare(v) {
    const option = editable().find((c) => c.field.key === v.property)
    if (!option) throw Error('Choose a compatible selection.')
    const { tools, rows } = option
    const { property, ...patch } = v
    const changes = rows.flatMap((row, i) => {
      const tool = tools[i]
      if ((tool.id === 'edit_door' || tool.id === 'edit_window') && (property === 'width' || property === 'height')) {
        const data = store.data!
        const opening = requireTarget(data.openings, row.target)
        const along = fitAlong(
          opening.along,
          Number(patch.width ?? opening.width),
          dist(...hostLine(data, opening.host)!)
        )
        if (along === null) throw Error('That size does not fit on the wall.')
        row.along = along
        row.preset = 'custom'
      }
      if (property === 'preset' && patch.preset !== 'custom') {
        delete row.width
        delete row.height
        delete row.sill
      }
      const values = { ...row, ...patch }
      const missing = validate(tool, {
        operation: tool.id,
        project: store.data!.project.id,
        floor: store.activeFloorId,
        revision: store.data!.project.updatedAt,
        values
      })
      if (missing.length) throw Error('Some selected entities need different inputs.')
      try {
        return [tool.prepare(values)]
      } catch (error) {
        if (error instanceof UnchangedItem) return []
        throw error
      }
    })
    if (!changes.length) throw Error('All selected items already have that value.')
    const label = 'Edit ' + rows.length + ' selected · ' + option.field.label
    const command = batch(
      label,
      changes.map((c) => c.command!)
    )
    previewEdits(command)
    return {
      label,
      before: { targets: rows.map((r) => r.target), prior: changes.map((c) => c.before) },
      after: { changes: changes.map((c) => c.after) },
      command
    }
  }
}

export const routeSelection: Route = (text) => {
  if (/^box select$/i.test(text)) return start(box)
  if (/^edit selection$/i.test(text)) {
    if (!editSelection.fields({})[0].options?.length)
      return { kind: 'message', answer: 'Select entities of one compatible kind on this floor.' }
    return start(editSelection)
  }
}

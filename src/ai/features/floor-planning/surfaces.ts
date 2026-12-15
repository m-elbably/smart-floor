import { validName, nameError } from './names'
import type { Surface } from '@/ai/a2ui/protocol'
import type { Group, Layout } from '@/ai/a2ui/layout'
import { MIN_ROOM_SIDE } from '@/editor/rooms'
import { ROOM_KINDS } from '@/editor/presets'
import { roomFields, missingFields, requirements, type RoomTask } from './roomTask'
import { create, readSurface, type Catalog, type Values } from '@/ai/a2ui/protocol'
export const rooms: Catalog = {
  catalogId: 'urn:smart-floor:rooms:1',
  path: 'room',
  submit: 'submitRoom',
  cancel: 'cancelRoom',
  templates: ['RoomConfiguration', 'RoomTypePicker', 'DimensionInput', 'RoomName', 'StartingPoint'],
  valid: (data) =>
    Object.entries(data).every(
      ([k, v]) =>
        roomFields.some((field) => field === k) &&
        (k === 'name'
          ? validName(v)
          : k === 'type'
            ? ROOM_KINDS.some((kind) => kind === v)
            : Number.isFinite(v))
    )
}
export function template(t: RoomTask) {
  const missing = missingFields(t)
  if (!missing.length) return
  if (missing.every((k) => k === 'x' || k === 'y')) return 'StartingPoint'
  if (missing.every((k) => k === 'width' || k === 'length')) return 'DimensionInput'
  if (missing.length === 1) return missing[0] === 'name' ? 'RoomName' : 'RoomTypePicker'
  return 'RoomConfiguration'
}
export function buildRoom(t: RoomTask) {
  const component = template(t)
  if (!component) return
  const initial = Object.fromEntries(Object.entries(requirements(t)).filter(([, v]) => v !== undefined)) as Values
  return readSurface(rooms, JSON.stringify(create(rooms, component, initial)))
}

const label = (kind: string) =>
  kind === 'living' ? 'Living Room' : kind === 'dining' ? 'Dining Room' : kind[0].toUpperCase() + kind.slice(1)
const options = ROOM_KINDS.map((value) => ({ value, label: label(value) }))

// Placement slot. A future spatial picker can replace this group without changing the renderer.
function startingPoint(optional: boolean): Group {
  return {
    label: optional ? 'Starting point · optional for now' : 'Starting point',
    fields: ['x', 'y'].map((key) => ({
      kind: 'number',
      key,
      label: key.toUpperCase(),
      unit: 'm',
      optional,
      placeholder: '—'
    }))
  }
}

function dimensions(v: Values) {
  const width = Number(v.width), length = Number(v.length)
  if (width >= MIN_ROOM_SIDE && length >= MIN_ROOM_SIDE && Number.isFinite(width * length))
    return { width, length }
}

export function roomLayout(surface: Surface, floor: string, needsPoint: boolean, outdoorOnly = false): Layout {
  const mode = surface.component
  const all = mode === 'RoomConfiguration'
  const groups: Group[] = []
  if (all || mode === 'RoomTypePicker')
    groups.push({ fields: [outdoorOnly
      ? { key: 'type', kind: 'radio', label: 'Confirm the space type',
          options: [{ value: 'outdoor', label: 'Outdoor room · wood floor, no walls or ceiling' }] }
      : { key: 'type', kind: 'select', label: 'Room type', placeholder: 'Choose a type', options }] })
  if (all || mode === 'RoomName')
    groups.push({ fields: [{ key: 'name', kind: 'text', label: 'Name', placeholder: 'Room name',
      validate: value => validName(value) ? undefined : nameError }] })
  if (all || mode === 'DimensionInput')
    groups.push({
      fields: ['width', 'length'].map((key) => ({
        key,
        label: label(key),
        kind: 'number',
        unit: 'm',
        min: MIN_ROOM_SIDE,
        placeholder: '—'
      })),
      rectangle: dimensions,
      result(v) {
        const size = dimensions(v)
        return size ? 'Area · ' + Number((size.width * size.length).toFixed(2)) + ' m²' : 'Area · —'
      }
    })
  if (mode === 'StartingPoint' || (all && needsPoint))
    groups.push(startingPoint(all && surface.initial.x === undefined && surface.initial.y === undefined))
  const i = surface.initial
  const size = dimensions(i)
  return {
    title: mode === 'StartingPoint' ? 'Place ' + i.name : outdoorOnly ? 'Outdoor space' : 'Room details',
    caption: mode === 'StartingPoint' && size ? size.width + ' × ' + size.length + ' m · ' + Number((size.width * size.length).toFixed(2)) + ' m²' : floor,
    icon: outdoorOnly ? 'i-lucide-trees' : 'i-lucide-scan',
    catalog: rooms,
    groups,
    suggest(key, v) {
      if (key === 'type' && !i.name && typeof v.type === 'string') return { name: label(v.type) }
      return {} as Values
    },
    submit: (v) => (needsPoint && (v.x === undefined || v.y === undefined) ? 'Continue' : 'Use details')
  }
}

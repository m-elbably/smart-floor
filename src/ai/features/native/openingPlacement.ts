import { store } from '@/editor/store'
import { dist, EPS, projectOnSegment, rightNormal, sub } from '@/editor/geometry'
import { assertOpeningFits, fitAlong, floorWalls, hostLine, openingOnWall } from '@/editor/model'
import { makeOpening } from '@/editor/construction'
import { DOOR_PRESETS, WINDOW_PRESETS } from '@/editor/presets'
import { parse } from '@/editor/units'
import type { Opening, OpeningHost } from '@/types'
import type { Values } from '../../a2ui/protocol'
import { choice, enumField, here, numberField, type Field, type Intent } from './domain'

type Kind = Opening['kind']
const catalog = (kind: Kind) => (kind === 'door' ? DOOR_PRESETS : WINDOW_PRESETS)
const rooms = () => store.data!.rooms.filter((r) => here(r) && r.kind !== 'outdoor')
const key = (host: OpeningHost) => ('wallId' in host ? host.wallId : host.roomId + '/' + host.edge)
const rounded = (n: number) => Number(n.toFixed(6))

// Project the physical piece onto its owner's original edge. Exterior corner extensions
// are outside that edge. Opening.along is always measured from the original start.
export function wallChoices(room: Values[string] | undefined) {
  const data = store.data!
  const active = rooms()
  const walls = floorWalls(data, store.activeFloorId, store.settings)
  const pieces = walls.flatMap((wall) => {
    if (wall.kind !== 'wall' || wall.height < 0.3) return []
    const host = wall.wallId
      ? room === 'free'
        ? { wallId: wall.wallId }
        : undefined
      : wall.hosts.find((h) => h.roomId === room)
    if (!host) return []
    const [a, b] = hostLine(data, host)!
    const length = dist(a, b)
    const offsets = [wall.a, wall.b].map((p) => projectOnSegment(p, a, b).t * length)
    const from = rounded(Math.min(...offsets)),
      to = rounded(Math.max(...offsets))
    if (to - from < 0.3 - EPS || fitAlong(0, 0.3, length) === null) return []
    const neighbor = active.find((r) => r.id !== room && wall.hosts.some((h) => h.roomId === r.id))
    const [x, y] = rightNormal(sub(b, a))
    const side = wall.wallId
      ? ''
      : Math.abs(x) < EPS
        ? y > 0
          ? 'top'
          : 'bottom'
        : Math.abs(y) < EPS
          ? x > 0
            ? 'right'
            : 'left'
          : 'angled'
    const title = wall.wallId ? 'Free wall' : neighbor ? 'Facing ' + neighbor.name : 'Exterior wall'
    const label = [title, side, Number((to - from).toFixed(3)) + ' m'].filter(Boolean).join(' · ')
    const value = key(host) + (from > EPS || to < length - EPS ? '@' + from + ':' + to : '')
    const line = offsets[0] <= offsets[1] ? [wall.a, wall.b] : [wall.b, wall.a]
    return [{ value, start: a, line, host, wall, from, to, neighbor, side, label }]
  })
  return pieces.map((p, i) =>
    pieces.some((q) => q !== p && q.label === p.label) ? { ...p, label: p.label + ' · ' + (i + 1) } : p
  )
}

export function openingRoom(v: Values) {
  if (v.room) return v.room
  if (typeof v.host === 'string') return v.host.includes('/') ? v.host.split('/')[0] : 'free'
}

// Existing drafts and native callers may specify a whole host and an exact offset.
export function selectedPiece(v: Values, pieces = wallChoices(openingRoom(v))) {
  return (
    pieces.find((p) => p.value === v.host) ??
    pieces.find((p) => key(p.host) === v.host && +v.along >= p.from && +v.along <= p.to)
  )
}

export function openingFields(kind: Kind, v: Values): Field[] {
  const active = rooms()
  const room = openingRoom(v)
  const options = active.map((r) => ({
    value: r.id,
    label: active.some((s) => s !== r && s.name.toLowerCase() === r.name.toLowerCase())
      ? r.name + ' · ' + r.id.slice(0, 8)
      : r.name
  }))
  if (store.data!.walls.some((w) => here(w) && w.kind === 'wall'))
    options.push({ value: 'free', label: 'Free-standing walls' })
  const pieces = room ? wallChoices(room) : []
  const selected = selectedPiece(v, pieces)
  const presets = Object.entries(catalog(kind)).map(([value, p]) => ({
    value,
    label: p.label.replace(/\s+\d.*$/, '') + ' · ' + p.width + ' × ' + p.height + ' m'
  }))
  const passage = v.preset === 'opening'
  return [
    { ...choice('room', 'Target room', options), optional: !v.room && !!v.host, resets: ['host', 'along'] },
    ...(room
      ? [
          {
            ...choice(
              'host',
              'Wall',
              pieces.map((p) => ({
                value: p === selected ? String(v.host) : p.value,
                label: p.label
              }))
            ),
            resets: ['along']
          }
        ]
      : []),
    {
      ...choice('preset', kind === 'door' ? 'Door type' : 'Window type', [
        ...presets,
        { value: 'custom', label: 'Custom' }
      ]),
      resets: ['width', 'height', 'sill']
    },
    numberField('along', 'Position from wall start (m)', 0),
    { ...numberField('width', 'Width (m)', 0.3, 6), optional: v.preset !== 'custom' },
    { ...numberField('height', 'Height (m)', 0.3, 4), optional: v.preset !== 'custom' },
    ...(kind === 'door'
      ? [
          {
            ...choice('swing', 'Opening direction', [
              { value: 'in', label: 'Inward' },
              { value: 'out', label: 'Outward' }
            ]),
            optional: passage
          },
          { ...enumField('hinge', 'Hinge', ['left', 'right']), optional: passage || v.preset === 'double' }
        ]
      : [{ ...numberField('sill', 'Sill height (m)', 0, 3), optional: true }])
  ]
}

export function openingCandidate(kind: Kind, v: Values) {
  const piece = selectedPiece(v)
  if (!piece) throw Error('Choose a wall on this floor.')
  const p =
    v.preset === 'custom'
      ? { width: +v.width, height: +v.height, sill: Number(v.sill ?? 0), label: 'Custom' }
      : catalog(kind)[String(v.preset)]
  const o = makeOpening(
    kind,
    String(v.preset),
    p,
    piece.host,
    +v.along,
    kind === 'door' && v.preset !== 'opening' ? { ...(v.hinge ? { hinge: v.hinge } : {}), swing: v.swing } : {}
  )
  o.width = Number(v.width ?? p.width)
  o.height = Number(v.height ?? p.height)
  o.sill = Number(v.sill ?? p.sill)
  if (o.width !== p.width || o.height !== p.height) o.preset = 'custom'
  if (v.target) o.id = String(v.target)
  const data = store.data!
  assertOpeningFits(data, o, store.settings)
  const on = openingOnWall(data, o, floorWalls(data, o.floorId, store.settings))!
  if (on.wall.key !== piece.wall.key) throw Error('Choose a position on the selected wall piece.')
  const owner = data.rooms.find((r) => r.id === openingRoom(v))?.name
  return { o, on, location: [owner, piece.label].filter(Boolean).join(' · ') }
}

export function midpoint(kind: Kind, v: Values) {
  const piece = selectedPiece(v)
  if (!piece) throw Error('Choose a wall first.')
  const along = rounded((piece.from + piece.to) / 2)
  openingCandidate(kind, { ...v, preset: v.preset ?? defaultPreset(kind), along })
  return along
}
export const defaultPreset = (kind: Kind) => (kind === 'door' ? 'single' : 'standard')

const clean = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[.!?]$/, '')
const roomName = (s: string) => clean(s).replace(/^the /, '')
export function openingStart(kind: Kind, text: string): Values {
  const input = clean(text)
  const target = /\b(?:door|window)\s+(?:to|in|for|on|into)\s+(.+)$/.exec(input)?.[1]
  const matches = rooms().filter((r) =>
    target ? roomName(r.name) === roomName(target) : store.selection.includes(r.id)
  )
  const patch: Values = {}
  if (matches.length === 1 && (target || store.selection.length === 1)) patch.room = matches[0].id
  if (!target && !patch.room && store.selection.length === 1) {
    const wall = wallChoices('free').find((p) => p.value === store.selection[0])
    if (wall) Object.assign(patch, { room: 'free', host: wall.value })
  }
  const words = input.split(/\s+/)
  const preset = words[words.indexOf(kind) - 1]
  if (preset && Object.hasOwn(catalog(kind), preset)) patch.preset = preset
  return patch
}

export function openingReply(kind: Kind, v: Values, text: string): Intent | undefined {
  const t = clean(text)
  const reply = (patch: Values): Intent => ({ kind: 'reply', patch })
  const ask = (answer: string): Intent => ({ kind: 'message', answer, keep: true })
  const room = openingRoom(v)
  const facing =
    /^(?:(?:use|choose|select|on) )?(?:the )?(?:(left|right|top|bottom|other) )?wall(?: (?:facing|towards?|next to|shared with) (.+))?$/.exec(
      t
    )
  if (facing && (facing[1] || facing[2])) {
    const pieces = wallChoices(room)
    const candidates = pieces.filter((p) => {
      if (facing[2] && (!p.neighbor || roomName(p.neighbor.name) !== roomName(facing[2]))) return false
      if (facing[1] === 'other') return p.value !== v.host
      return !facing[1] || p.side === facing[1]
    })
    if (candidates.length === 1 && (facing[1] !== 'other' || v.host)) return reply({ host: candidates[0].value })
    if (facing[1] === 'other' && v.host) return reply({ room: room!, host: '' })
    return ask('Which wall? Choose a wall in the form or pick it on the plan.')
  }
  if (
    /^(?:(?:put|place|move|center) (?:it|the door|the window) )?(?:(?:in|at) (?:the )?)?(?:middle|center|centre|midpoint)$/.test(
      t
    )
  ) {
    try {
      return reply({ along: midpoint(kind, v) })
    } catch (e) {
      return ask(e instanceof Error ? e.message : 'Choose a valid position.')
    }
  }
  const dimension =
    /^(?:(?:make|set) (?:it|the door|the window) )?([\d.]+)\s*(cm|m|centimet(?:er|re)s?|met(?:er|re)s?) (wide|high|tall)$/.exec(
      t
    )
  if (dimension) {
    const n = parse(dimension[1] + (dimension[2].startsWith('c') ? 'cm' : 'm'))
    if (n !== null) return reply({ [dimension[3] === 'wide' ? 'width' : 'height']: n })
  }
  const type = /^(?:i (?:want|need)|use|make it|switch to) (?:a |the )?(\w+)(?: (door|window))?$/.exec(t)
  if (type && (!type[2] || type[2] === kind) && Object.hasOwn(catalog(kind), type[1])) return reply({ preset: type[1] })
  const swing = /^(?:open|swing) (?:it|the door) (inside|into|inwards?|outwards?|outside)(?: (.+))?$/.exec(t)
  if (kind === 'door' && swing && v.preset !== 'opening') {
    const owner = rooms().find((r) => r.id === room)
    if (!owner || (swing[2] && ![roomName(owner.name), owner.kind].includes(roomName(swing[2]))))
      return ask('Which room should the door open into? Check the target room.')
    return reply({ swing: swing[1].startsWith('in') ? 'in' : 'out' })
  }
}

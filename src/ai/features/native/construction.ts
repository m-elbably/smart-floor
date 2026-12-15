import {
  enumField,
  start,
  type Route,
  here,
  choice,
  numberField,
  point,
  options,
  requireTarget,
  textField,
  type DesignTool
} from './domain'
import { store } from '@/editor/store'
import { makeOpening, makeWall } from '@/editor/construction'
import { type Command, batch, updateEntity, removeEntity, addEntity } from '@/editor/commands'
import { roomCommand } from '@/editor/rooms'
import type { Values } from '../../a2ui/protocol'
import { ensureCCW, area, isSimple, add, scale, norm, sub, dist, interiorsOverlap } from '@/editor/geometry'
import { assertOpeningFits, floorWalls, hostLine, openingOnWall, refitOpenings } from '@/editor/model'
import { ROOM_KINDS, DOOR_PRESETS, WINDOW_PRESETS } from '@/editor/presets'
import type { Opening, OpeningHost, Vec2 } from '@/types'
import type { ProjectData } from '@/db/repo'
import { roomOptions } from './properties'
import { outline, points } from './outdoor'

const kinds = enumField('kind', 'Room type', ROOM_KINDS)
const roomTarget = () => choice('target', 'Room', roomOptions())
export function checkRoom(polygon: Vec2[], ignore?: string) {
  if (!isSimple(polygon)) throw Error('Choose a simple outline with distinct corners.')
  if (store.data!.rooms.some((r) => here(r) && r.id !== ignore && interiorsOverlap(r.polygon, polygon)))
    throw Error('Room interiors overlap. Choose a different outline.')
}
export function assertFits(d: ProjectData, o: Opening) {
  assertOpeningFits(d, o, store.settings)
}
const hostId = (h: OpeningHost) => ('roomId' in h ? h.roomId : h.wallId)
function children(id: string) {
  return store.data!.openings.filter((o) => hostId(o.host) === id)
}
function reshapeFields(v: Values) {
  const mode = {
    ...enumField('mode', 'Change', ['replace', 'insert', 'delete', 'move', 'edge']),
    optional: true,
    resets: ['points', 'index', 'x', 'y', 'dx', 'dy']
  }
  if (!v.mode || v.mode === 'replace') return [mode, points]
  const polygon = store.data!.rooms.find((r) => here(r) && r.id === v.target)?.polygon ?? []
  const index = choice(
    'index',
    v.mode === 'edge' ? 'Edge from' : v.mode === 'insert' ? 'Insert after' : 'Corner',
    polygon.map((p, i) => ({ label: i + 1 + ' · ' + p.join(', '), value: String(i) }))
  )
  return [
    mode,
    index,
    ...(v.mode === 'edge'
      ? [numberField('dx', 'Shift X (m)'), numberField('dy', 'Shift Y (m)')]
      : v.mode === 'delete'
        ? []
        : point)
  ]
}
function reshape(polygon: Vec2[], v: Values) {
  if (!v.mode || v.mode === 'replace') return outline(v.points)
  const next = polygon.slice(),
    index = +v.index
  if (!Number.isInteger(index) || !next[index]) throw Error('Choose an existing corner.')
  if (v.mode === 'insert') next.splice(index + 1, 0, [+v.x, +v.y])
  else if (v.mode === 'delete') next.splice(index, 1)
  else if (v.mode === 'move') next[index] = [+v.x, +v.y]
  else if (v.mode === 'edge') {
    for (const i of [index, (index + 1) % next.length]) next[i] = add(next[i], [+v.dx, +v.dy])
  } else throw Error('Choose an outline operation.')
  return ensureCCW(next)
}

const roomOps: DesignTool[] = [
  {
    id: 'polygon_room',
    title: 'Polygon room',
    feature: 'rooms',
    family: 'rooms',
    fields: () => [textField('name', 'Name'), kinds, points],
    prepare(v) {
      const polygon = outline(v.points)
      checkRoom(polygon)
      const { room, command } = roomCommand(polygon, { name: String(v.name), kind: String(v.kind) })
      return {
        label: 'Add ' + room.name,
        polygon,
        after: { ...v, name: room.name, areaM2: area(polygon) },
        command,
        createdId: room.id
      }
    }
  },
  ...['reshape', 'remove', 'retype'].map(
    (verb): DesignTool => ({
      id: verb + '_room',
      title: verb + ' room',
      feature: 'rooms',
      family: 'rooms',
      fields: (v) => [roomTarget(), ...(verb === 'reshape' ? reshapeFields(v) : verb === 'retype' ? [kinds] : [])],
      prepare(v) {
        const data = store.data!,
          r = requireTarget(data.rooms, v.target),
          dependent = children(r.id)
        const before = { room: r, openings: dependent }
        if (verb === 'remove')
          return {
            label: 'Remove ' + r.name + ' and ' + dependent.length + ' openings',
            polygon: r.polygon,
            before,
            command: removeEntity('rooms', r.id)
          }
        const polygon = verb === 'reshape' ? reshape(r.polygon, v) : r.polygon
        checkRoom(polygon, r.id)
        const room = {
          ...r,
          polygon,
          kind: String(v.kind ?? r.kind),
          ceiling: v.kind === 'outdoor' ? false : r.ceiling
        }
        const wallCount = (d: ProjectData) =>
          floorWalls(d, r.floorId, store.settings).filter((w) => w.hosts.some((h) => h.roomId === r.id)).length
        const changes = refitOpenings(data, r, polygon, r.polygon)
        const openings = data.openings.map((o) => ({ ...o, ...changes.find((c) => c.opening.id === o.id)?.patch }))
        if (changes.some((c) => !c.patch)) throw Error('An opening would be lost. Move or remove it first.')
        const next = { ...data, rooms: data.rooms.map((x) => (x.id === r.id ? room : x)), openings }
        for (const o of openings.filter(here)) assertFits(next, o)
        return {
          label: verb + ' ' + r.name,
          polygon,
          before,
          after: {
            areaM2: area(polygon),
            kind: room.kind,
            ceiling: room.ceiling,
            priorWalls: wallCount(data),
            walls: wallCount(next),
            polygon,
            openings: openings.filter((o) => hostId(o.host) === r.id)
          },
          command: batch('Edit room', [
            updateEntity('rooms', r.id, { polygon, kind: room.kind, ceiling: room.ceiling }),
            ...changes.map((c) => updateEntity('openings', c.opening.id, c.patch!))
          ])
        }
      }
    })
  )
]
const wallOps = ['add', 'edit', 'remove'].map(
  (verb): DesignTool => ({
    id: verb + '_wall',
    prefill:
      verb === 'edit'
        ? (id) => {
            const w = requireTarget(store.data!.walls, id)
            return {
              kind: w.kind,
              x: w.a[0],
              y: w.a[1],
              x2: w.b[0],
              y2: w.b[1],
              thickness: w.thickness,
              height: w.height
            }
          }
        : undefined,
    feature: 'walls',
    family: 'walls',
    title: verb + ' wall or fence',
    fields: () => [
      ...(verb === 'add'
        ? []
        : [
            choice(
              'target',
              'Free wall',
              store
                .data!.walls.filter(here)
                .map((w) => ({ value: w.id, label: w.kind + ' · ' + w.a + ' → ' + w.b + ' · ' + w.id }))
            )
          ]),
      ...(verb === 'remove'
        ? []
        : [
            enumField('kind', 'Type', ['wall', 'fence']),
            ...point,
            numberField('x2', 'End X (m)'),
            numberField('y2', 'End Y (m)'),
            { ...numberField('height', 'Height (m)', 0.2, 8), optional: true },
            { ...numberField('thickness', 'Thickness (m)', 0.02, 1), optional: true }
          ])
    ],
    prepare(v) {
      const data = store.data!,
        old = verb === 'add' ? undefined : requireTarget(data.walls, v.target)
      const before = old ? { wall: old, openings: children(old.id) } : undefined
      if (old && verb === 'remove')
        return {
          label: 'Remove free wall and hosted openings',
          polygon: [old.a, old.b],
          before,
          command: removeEntity('walls', old.id)
        }
      const a: Vec2 = [+v.x, +v.y],
        b: Vec2 = [+v.x2, +v.y2]
      if (dist(a, b) < 0.05) throw Error('The wall must be at least 5 cm long.')
      const wall = makeWall(a, b, v.kind === 'fence')
      wall.height = Number(v.height ?? old?.height ?? wall.height)
      wall.thickness = Number(v.thickness ?? old?.thickness ?? wall.thickness)
      const { id, floorId, ...after } = wall
      if (old) {
        wall.id = old.id
        const next = { ...data, walls: data.walls.map((w) => (w.id === old.id ? wall : w)) }
        for (const o of children(old.id)) assertFits(next, o)
      }
      return {
        label: verb + ' ' + wall.kind,
        before,
        after,
        polygon: [a, b],
        createdId: old ? undefined : id,
        command: old ? updateEntity('walls', old.id, after) : addEntity('walls', wall)
      }
    }
  })
)
function hosts() {
  const walls = floorWalls(store.data!, store.activeFloorId, store.settings)
  const map = new Map<string, OpeningHost>()
  for (const w of walls)
    for (const h of w.wallId ? [{ wallId: w.wallId }] : w.hosts) {
      const key = 'wallId' in h ? h.wallId : h.roomId + '/' + h.edge
      map.set(key, h)
    }
  return map
}
const openings = (['door', 'window'] as const).flatMap((kind) =>
  ['add', 'edit', 'remove'].map((verb): DesignTool => {
    const presets = kind === 'door' ? DOOR_PRESETS : WINDOW_PRESETS
    return {
      id: verb + '_' + kind,
      prefill:
        verb === 'edit'
          ? (id) => {
              const o = requireTarget(store.data!.openings, id)
              const host = 'wallId' in o.host ? o.host.wallId : o.host.roomId + '/' + o.host.edge
              return {
                host,
                along: o.along,
                preset: o.preset,
                width: o.width,
                height: o.height,
                ...(kind === 'window'
                  ? { sill: o.sill }
                  : { hinge: String(o.props.hinge ?? 'left'), swing: String(o.props.swing ?? 'in') })
              }
            }
          : undefined,
      title: verb + ' ' + kind,
      feature: 'openings',
      family: 'openings',
      fields: (v) => [
        ...(verb === 'add'
          ? []
          : [
              choice(
                'target',
                kind,
                store
                  .data!.openings.filter(here)
                  .filter((o) => o.kind === kind)
                  .map((o) => ({ value: o.id, label: o.preset + ' · ' + o.id }))
              )
            ]),
        ...(verb === 'remove'
          ? []
          : [
              {
                ...choice(
                  'host',
                  'Host edge',
                  [...hosts()].map(([value, h]) => ({
                    value,
                    label:
                      ('roomId' in h
                        ? store.data!.rooms.find((r) => r.id === h.roomId)?.name + ' edge ' + h.edge
                        : 'Wall') +
                      ' · ' +
                      hostLine(store.data!, h)?.join(' → ')
                  }))
                ),
                resets: ['along']
              },
              {
                ...choice('preset', 'Preset', [...options(presets), { value: 'custom', label: 'Custom' }]),
                resets: ['width', 'height', 'sill', 'hinge', 'swing']
              },
              numberField('along', 'Center from edge start (m)', 0),
              { ...numberField('width', 'Override width (m)', 0.3, 6), optional: v.preset !== 'custom' },
              { ...numberField('height', 'Override height (m)', 0.3, 4), optional: v.preset !== 'custom' },
              ...(kind === 'door'
                ? [
                    { ...enumField('hinge', 'Hinge', ['left', 'right']), optional: v.preset === 'opening' },
                    { ...enumField('swing', 'Swing', ['in', 'out']), optional: v.preset === 'opening' }
                  ]
                : [{ ...numberField('sill', 'Sill (m)', 0, 3), optional: true }])
            ])
      ],
      prepare(v) {
        const d = store.data!,
          old = verb === 'add' ? undefined : requireTarget(d.openings, v.target)
        const label = verb + ' ' + kind
        if (old && verb === 'remove') return { label, before: old, command: removeEntity('openings', old.id) }
        const host = hosts().get(String(v.host))!
        const p =
          v.preset === 'custom'
            ? { width: +v.width, height: +v.height, sill: Number(v.sill ?? 0), label: 'Custom' }
            : presets[String(v.preset)]
        const o = makeOpening(
          kind,
          String(v.preset),
          p,
          host,
          +v.along,
          kind === 'door' && v.preset !== 'opening' ? { hinge: v.hinge, swing: v.swing } : {}
        )
        o.width = Number(v.width ?? p.width)
        o.height = Number(v.height ?? p.height)
        o.sill = Number(v.sill ?? p.sill)
        if (o.width !== p.width || o.height !== p.height) o.preset = 'custom'
        if (old) o.id = old.id
        assertFits(d, o)
        const { id, floorId, ...after } = o
        const on = openingOnWall(d, o, floorWalls(d, o.floorId, store.settings))!
        return {
          label,
          before: old,
          after,
          polygon: [-1, 1].map((side) =>
            add(on.wall.a, scale(norm(sub(on.wall.b, on.wall.a)), on.center + (side * o.width) / 2))
          ),
          createdId: old ? undefined : id,
          command: old ? updateEntity('openings', id, after) : addEntity('openings', o)
        }
      }
    }
  })
)
export const construction = [...roomOps, ...wallOps, ...openings]

export function previewEdits(command: Command) {
  const next = { ...store.data! }
  if (!command.patches) throw Error('Cannot preview this group.')
  for (const { table, id, patch } of command.patches)
    Object.assign(next, { [table]: next[table].map((e) => (e.id === id ? { ...e, ...patch } : e)) })
  for (const o of next.openings.filter(here)) assertFits(next, o)
  return next
}

export const routeConstruction: Route = (text) => {
  if (/^(?:edit|remove|delete|move|resize) (?:the )?opening[.!]?$/i.test(text))
    return { kind: 'message', answer: 'Specify door or window and the action.' }
  const vertex = /^(insert|move|remove|delete) (?:a |the )?(?:room )?(corner|vertex|edge)[.!]?$/i.exec(text)
  if (vertex && (vertex[2].toLowerCase() !== 'edge' || /^move$/i.test(vertex[1])))
    return start(roomOps.find((t) => t.id === 'reshape_room')!, {
      mode: /^edge$/i.test(vertex[2]) ? 'edge' : vertex[1].toLowerCase().replace('remove', 'delete')
    })
  const build =
    /^(add|create|draw|place|move|edit|resize|reshape|remove|delete|retype) (?:a |an |the )?(wall|fence|door|window|polygon room|room)[.!]?$/i.exec(
      text
    )
  if (build) {
    const verb = build[1].toLowerCase(),
      object = build[2].toLowerCase()
    const op = ['add', 'create', 'draw', 'place'].includes(verb)
      ? 'add'
      : ['remove', 'delete'].includes(verb)
        ? 'remove'
        : verb === 'retype'
          ? 'retype'
          : object === 'room'
            ? 'reshape'
            : 'edit'
    const tool = construction.find(
      (t) =>
        t.id ===
        (object === 'polygon room' && op === 'add' ? 'polygon_room' : op + '_' + (object === 'fence' ? 'wall' : object))
    )
    if (tool) return start(tool, op === 'add' && ['wall', 'fence'].includes(object) ? { kind: object } : {})
  }
}

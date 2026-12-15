// Read-only views over the project data that several places need: derived walls, opening placement,
// snap targets. Pure functions of (data, settings) — recomputed on demand, plans are small.
import type { ProjectData } from '@/db/repo'
import type { Opening, OpeningHost, Room, Vec2 } from '@/types'
import { deriveWalls, dist, lerp, edges, pointInPolygon, dot, sub, norm, add, scale, rightNormal, type WallHost, projectOnSegment, segDistance, EPS } from './geometry'

export interface WallView {
  key: string
  a: Vec2 // centreline
  b: Vec2
  thickness: number
  height: number
  color: string
  kind: 'wall' | 'fence'
  hosts: WallHost[] // room edges this wall stands on (empty for free walls)
  wallId?: string // free-standing wall
  /** Entity that is selected when the wall is clicked. */
  ownerId: string
}

export const OPENING_MARGIN = 0.05

/** Height a stair on this floor climbs: up to the floor above, or height + default slab on the top floor. */
export function stairRise(data: ProjectData, floorId: string, defaultSlab: number) {
  const f = data.floors.find(f => f.id === floorId)
  if (!f) return 3
  const above = data.floors.find(x => x.level === f.level + 1)
  return above ? above.elevation - f.elevation : f.height + defaultSlab
}

export function floorWalls(data: ProjectData, floorId: string, s: { wallInterior: number; wallExterior: number }): WallView[] {
  const floor = data.floors.find(f => f.id === floorId)
  const height = floor?.height ?? 2.8
  const rooms = data.rooms.filter(r => r.floorId === floorId)
  const byId = new Map(rooms.map(r => [r.id, r]))
  const derived = deriveWalls(rooms, s.wallInterior, s.wallExterior).map((w, i) => ({
    key: `d${i}`,
    a: w.a,
    b: w.b,
    thickness: w.thickness,
    height,
    color: byId.get(w.hosts[0].roomId)?.wallColor ?? '#f2efe9',
    kind: 'wall' as const,
    hosts: w.hosts,
    ownerId: w.hosts[0].roomId
  }))
  const free = data.walls
    .filter(w => w.floorId === floorId)
    .map(w => ({ key: w.id, a: w.a, b: w.b, thickness: w.thickness, height: w.height, color: '#f2efe9', kind: w.kind, hosts: [], wallId: w.id, ownerId: w.id }))
  return [...derived, ...free]
}

/** The line an opening's `along` is measured on: its room edge (start → end) or free wall (a → b). */
export function hostLine(data: ProjectData, host: OpeningHost): [Vec2, Vec2] | null {
  if ('wallId' in host) {
    const w = data.walls.find(w => w.id === host.wallId)
    return w ? [w.a, w.b] : null
  }
  const r = data.rooms.find(r => r.id === host.roomId)
  return r ? (edges(r.polygon)[host.edge] ?? null) : null
}

export const sameHost = (a: OpeningHost, b: OpeningHost) =>
  'wallId' in a ? 'wallId' in b && a.wallId === b.wallId : 'roomId' in b && a.roomId === b.roomId && a.edge === b.edge

/** Opening centre in plan coordinates. */
export function openingPoint(data: ProjectData, o: Pick<Opening, 'host' | 'along'>): Vec2 | null {
  const line = hostLine(data, o.host)
  if (!line) return null
  const L = dist(line[0], line[1])
  return lerp(line[0], line[1], L ? o.along / L : 0)
}

/** The wall piece carrying an opening and the opening centre's distance from that wall's start. */
export function openingOnWall(data: ProjectData, o: Pick<Opening, 'host' | 'along'>, walls: WallView[]) {
  const c = openingPoint(data, o)
  if (!c) return null
  const candidates = walls.filter(w => ('wallId' in o.host ? w.wallId === o.host.wallId : w.hosts.some(h => sameHost(h, o.host))))
  let best: { wall: WallView; center: number } | null = null
  let bd = Infinity
  for (const w of candidates) {
    const d = segDistance(c, w.a, w.b)
    if (d < bd) (bd = d), (best = { wall: w, center: dot(sub(c, w.a), norm(sub(w.b, w.a))) })
  }
  return best
}

/** Clamp `along` so an opening of `width` fits on a host edge of length L, or null if it cannot fit. */
export function fitAlong(along: number, width: number, L: number): number | null {
  const lo = width / 2 + OPENING_MARGIN
  const hi = L - width / 2 - OPENING_MARGIN
  if (hi < lo - EPS) return null
  return Math.min(hi, Math.max(lo, along))
}

/**
 * After a room polygon change, where each of its openings goes: same edge with a clamped `along`, or
 * re-hosted onto the nearest new edge when the vertex count changed, or null when it no longer fits.
 */
export function refitOpenings(data: ProjectData, room: Room, poly: Vec2[], oldPoly: Vec2[]) {
  const sameTopology = poly.length === oldPoly.length
  const newEdges = edges(poly)
  const out: { opening: Opening; patch: Partial<Opening> | null }[] = []
  for (const o of data.openings) {
    if (!('roomId' in o.host) || o.host.roomId !== room.id) continue
    let edge = o.host.edge
    let along = o.along
    if (!sameTopology) {
      const old = edges(oldPoly)[edge]
      if (!old) continue
      const c = lerp(old[0], old[1], o.along / (dist(old[0], old[1]) || 1))
      edge = newEdges.reduce((bi, e, i) => (segDistance(c, e[0], e[1]) < segDistance(c, newEdges[bi][0], newEdges[bi][1]) ? i : bi), 0)
      const e = newEdges[edge]
      along = projectOnSegment(c, e[0], e[1]).t * dist(e[0], e[1])
    }
    const e = newEdges[edge]
    const fit = e ? fitAlong(along, o.width, dist(e[0], e[1])) : null
    if (fit === null) out.push({ opening: o, patch: null })
    else if (edge !== o.host.edge || Math.abs(fit - o.along) > 1e-9) out.push({ opening: o, patch: { host: { roomId: room.id, edge }, along: fit } })
  }
  return out
}

/** Snap targets on a floor: room vertices, free wall ends, and room edges + free wall centrelines. */
/** `skip`: the vertex being dragged (and its two edges), on a room or zone. */
export function snapTargets(data: ProjectData, floorId: string, skip?: { roomId: string; vertex: number }) {
  const vertices: Vec2[] = []
  const segments: [Vec2, Vec2][] = []
  for (const r of [...data.rooms, ...data.zones]) {
    if (r.floorId !== floorId) continue
    r.polygon.forEach((p, i) => {
      if (!(skip && skip.roomId === r.id && skip.vertex === i)) vertices.push(p)
    })
    edges(r.polygon).forEach((e, i) => {
      const n = r.polygon.length
      if (!(skip && skip.roomId === r.id && (i === skip.vertex || (i + 1) % n === skip.vertex))) segments.push(e)
    })
  }
  for (const w of data.walls) if (w.floorId === floorId) (vertices.push(w.a, w.b), segments.push([w.a, w.b]))
  if (data.project.site) (vertices.push(...data.project.site), segments.push(...edges(data.project.site)))
  return { vertices, segments }
}

// ---------- shared drawing geometry (3D builder, overlay, PDF) ----------

/** Which side of a wall is "inside" for an opening, and whether its host edge runs the same way as the wall piece. */
export function openingFrame(hostA: Vec2, hostB: Vec2, w: WallView) {
  const d = norm(sub(hostB, hostA))
  return { inward: [-d[1], d[0]] as Vec2, hingeAtStart: dot(d, sub(w.b, w.a)) > 0 }
}


export interface DoorLeaf {
  hinge: Vec2 // on the wall face the door swings toward
  toward: Vec2 // closed direction (along the wall)
  into: Vec2 // open direction (90°)
  width: number
}

/** Door leaves for the opening part [from, to] of a wall piece. `inward` points into the host room. */
export function doorLeaves(o: Pick<Opening, 'preset' | 'props'>, w: Pick<WallView, 'a' | 'b' | 'thickness'>, from: number, to: number, inward: Vec2, hingeAtStart: boolean): DoorLeaf[] {
  if (o.preset === 'opening') return []
  const dir = norm(sub(w.b, w.a))
  const at = (t: number) => add(w.a, scale(dir, t))
  const into = (o.props.swing ?? 'in') === 'in' ? inward : scale(inward, -1)
  const face = (p: Vec2) => add(p, scale(into, w.thickness / 2))
  const width = to - from
  if (o.preset === 'double')
    return [
      { hinge: face(at(from)), toward: dir, into, width: width / 2 },
      { hinge: face(at(to)), toward: scale(dir, -1), into, width: width / 2 }
    ]
  const hingeStart = hingeAtStart === ((o.props.hinge ?? 'left') === 'left')
  return [hingeStart ? { hinge: face(at(from)), toward: dir, into, width } : { hinge: face(at(to)), toward: scale(dir, -1), into, width }]
}

export interface OpeningReview {
  arcs: Vec2[][]
  wallHeight: number
  width: number
  height: number
  sill: number
  kind: Opening['kind']
}

export function openingSegment({wall, center}: NonNullable<ReturnType<typeof openingOnWall>>, width: number) {
  const dir = norm(sub(wall.b, wall.a))
  return [-1, 1].map(side => add(wall.a, scale(dir, center + side * width / 2)))
}

export function openingReview(data: ProjectData, o: Opening, on: NonNullable<ReturnType<typeof openingOnWall>>): OpeningReview {
  const { wall, center } = on
  const { width, height, sill, kind } = o
  const frame = openingFrame(...hostLine(data, o.host)!, wall)
  const leaves = kind === 'door'
    ? doorLeaves(o, wall, center - width / 2, center + width / 2, frame.inward, frame.hingeAtStart)
    : []
  return { arcs: leaves.map(leaf => [...swingArc(leaf), leaf.hinge]), wallHeight: wall.height, width, height, sill, kind }
}

/** Quarter-arc points of a door swing (closed → open). */
export const swingArc = (l: DoorLeaf, n = 16): Vec2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * (Math.PI / 2)
    return add(l.hinge, add(scale(l.toward, Math.cos(a) * l.width), scale(l.into, Math.sin(a) * l.width)))
  })

export interface WallDim {
  a: Vec2 // dimension line
  b: Vec2
  ext: [Vec2, Vec2][] // extension lines
  at: Vec2 // label position
  length: number
}

/** Outside dimension lines for every exterior room wall on a floor (FR-72). */
export function wallDimensions(data: ProjectData, floorId: string, s: { wallInterior: number; wallExterior: number }, gap = 0.45): WallDim[] {
  const out: WallDim[] = []
  const rooms = data.rooms.filter(r => r.floorId === floorId)
  for (const w of floorWalls(data, floorId, s)) {
    if (w.wallId || w.hosts.length !== 1) continue
    const line = hostLine(data, w.hosts[0])
    if (!line) continue
    const n = rightNormal(sub(line[1], line[0])) // outward (CCW rooms)
    const off = (k: number) => scale(n, w.thickness / 2 + k)
    const [a, b] = [add(w.a, off(gap)), add(w.b, off(gap))]
    if (rooms.some(r => pointInPolygon(lerp(a, b, 0.5), r.polygon))) continue // would run through a neighbouring room
    out.push({
      a,
      b,
      ext: [
        [add(w.a, off(0.05)), add(w.a, off(gap + 0.1))],
        [add(w.b, off(0.05)), add(w.b, off(gap + 0.1))]
      ],
      at: add(lerp(a, b, 0.5), scale(n, 0.05)),
      length: dist(w.a, w.b)
    })
  }
  return out
}

export class SplitOpening extends Error {}

function clipped(on: NonNullable<ReturnType<typeof openingOnWall>>, width: number) {
  return on.center < width / 2 - EPS || on.center + width / 2 > dist(on.wall.a, on.wall.b) + EPS
}

const splitMessage = 'Fit the opening within one wall piece.'

// A new neighbour can split the original wall without changing its host IDs.
export function protectCutouts(data: ProjectData, rooms: Room[], settings: Parameters<typeof floorWalls>[2]) {
  if (!rooms.length) return
  const floorId = rooms[0].floorId
  const openings = data.openings.filter(o => o.floorId === floorId && 'roomId' in o.host)
  if (!openings.length) return
  const next = { ...data, rooms: [...data.rooms, ...rooms] }
  const walls = floorWalls(next, floorId, settings)
  for (const o of openings) {
    const on = openingOnWall(next, o, walls)
    if (!on || !clipped(on, o.width)) continue
    const prior = openingOnWall(data, o, floorWalls(data, floorId, settings))
    if (prior && !clipped(prior, o.width)) throw new SplitOpening(splitMessage)
  }
}

export function checkOpening(data:ProjectData,floorId:string,walls:WallView[],host:OpeningHost,along:number,width:number,L:number,ignoreId?:string) {
  const fit = fitAlong(along, width, L)
  if (fit === null) return { host, along, valid: false, why: 'Wall too short' }
  const me = openingOnWall(data, { host, along: fit }, walls)
  // The renderer cuts one derived piece, even when the original edge is longer.
  if (me && clipped(me, width)) return { host, along: fit, valid: false, why: splitMessage }
  const clash = data.openings.some(o => {
    if (o.id === ignoreId || o.floorId !== floorId) return false
    const on = openingOnWall(data, o, walls)
    return on && me && on.wall.key === me.wall.key && Math.abs(on.center - me.center) < (o.width + width) / 2 + OPENING_MARGIN
  })
  return { host, along: fit, valid: !clash, why: clash ? 'Overlaps another opening' : undefined }
}

/** Shared by drawing, Inspector, paste, transfer and detached previews. */
export function assertOpeningFits(d: ProjectData, o: Opening, settings: Parameters<typeof floorWalls>[2]) {
  const target = 'roomId' in o.host ? o.host.roomId : o.host.wallId
  const owner = ('roomId' in o.host ? d.rooms : d.walls).find(row => row.id === target)
  if (!owner || owner.floorId !== o.floorId || owner.kind === 'outdoor' || owner.kind === 'fence' ||
      ![o.width, o.height, o.sill, o.along].every(Number.isFinite) ||
      o.width < .3 || o.width > 6 || o.height < .3 || o.height > 4 || o.sill < 0 || o.sill > 3 ||
      (o.kind === 'door' && o.sill !== 0)) throw Error('Check the opening host and dimensions.')
  const host = hostLine(d, o.host)
  const walls = floorWalls(d, o.floorId, settings)
  const on = openingOnWall(d, o, walls)
  if (!host || !on || o.height + o.sill > Math.min(on.wall.height, d.floors.find(f => f.id === o.floorId)!.height)) throw Error('The opening needs a compatible host and height.')
  const fit = checkOpening(d, o.floorId, walls, o.host, o.along, o.width, dist(...host), o.id)
  if (!fit.valid || fit.along !== o.along) throw Error(fit.why ?? 'Move the center away from the end of the wall.')
}

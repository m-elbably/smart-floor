// Pure plan geometry. Points are [x, y] metres; polygons are closed implicitly (last → first).
import type { Vec2 } from '@/types'

export const EPS = 1e-3 // 1 mm

export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]]
export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]]
export const scale = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k]
export const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0]
export const len = (a: Vec2) => Math.hypot(a[0], a[1])
export const dist = (a: Vec2, b: Vec2) => len(sub(a, b))
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
export const norm = (a: Vec2): Vec2 => scale(a, 1 / (len(a) || 1))
/** Right-hand normal; for a CCW polygon it points outward. */
export const rightNormal = (d: Vec2): Vec2 => norm([d[1], -d[0]])

export const edges = (poly: Vec2[]): [Vec2, Vec2][] => poly.map((p, i) => [p, poly[(i + 1) % poly.length]])

export function signedArea(poly: Vec2[]) {
  let s = 0
  for (const [a, b] of edges(poly)) s += cross(a, b)
  return s / 2
}

export const area = (poly: Vec2[]) => Math.abs(signedArea(poly))

export function centroid(poly: Vec2[]): Vec2 {
  const A = signedArea(poly)
  if (Math.abs(A) < 1e-9) return scale(poly.reduce(add, [0, 0]), 1 / poly.length)
  let cx = 0
  let cy = 0
  for (const [a, b] of edges(poly)) {
    const k = cross(a, b)
    cx += (a[0] + b[0]) * k
    cy += (a[1] + b[1]) * k
  }
  return [cx / (6 * A), cy / (6 * A)]
}

/** Every turn goes the same way (collinear vertices allowed). */
export function isConvex(poly: Vec2[]) {
  const n = poly.length
  let sign = 0
  for (let i = 0; i < n; i++) {
    const c = cross(sub(poly[(i + 1) % n], poly[i]), sub(poly[(i + 2) % n], poly[(i + 1) % n]))
    if (Math.abs(c) < 1e-12) continue
    if (sign && Math.sign(c) !== sign) return false
    sign = Math.sign(c)
  }
  return true
}

export const ensureCCW = (poly: Vec2[]): Vec2[] => (signedArea(poly) < 0 ? [...poly].reverse() : poly)

// Include the opposite endpoints: a sum near zero can lose precision at the
// scale of its operands. Reject uncertain comparisons before noise reaches 0.1 nm.
export function tolerance(...shapes: Vec2[][]): Vec2 {
  const scale: Vec2 = [1, 1]
  for (const shape of shapes) {
    if (shape.length < 3) throw new Error('Incomplete room geometry.')
    for (const [x, y] of shape) {
      scale[0] = Math.max(scale[0], Math.abs(x))
      scale[1] = Math.max(scale[1], Math.abs(y))
    }
  }
  const noise = scale.map(v => 4 * Number.EPSILON * v)
  if (!noise.every(n => n < 1e-10)) throw new Error('Coordinates exceed reliable room precision.')
  return [noise[0], noise[1]]
}

// Cross product in square metres. Scale each coordinate's error by
// the opposite edge component rather than using the wall snap distance.
function side(a: Vec2, b: Vec2, p: Vec2, noise: Vec2) {
  const d = sub(b, a)
  const value = cross(d, sub(p, a))
  return Math.abs(value) <= Math.abs(d[0])*noise[1] + Math.abs(d[1])*noise[0] ? 0 : Math.sign(value)
}

function segsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2, noise: Vec2 = [0,0]) {
  return side(a,b,c,noise) * side(a,b,d,noise) < 0 && side(c,d,a,noise) * side(c,d,b,noise) < 0
}

/** Neighbours may meet at their endpoint. No other edge may contain a vertex. */
export function isSimple(poly: Vec2[]) {
  if (poly.length < 3 || poly.some(p => !Array.isArray(p) || p.length !== 2 ||
      !p.every(v => Number.isFinite(v) && Math.abs(Math.fround(v) - v) <= EPS))) return false
  let noise: Vec2
  try { noise = tolerance(poly) } catch { return false }
  if (area(poly) < 1e-6) return false
  const es = edges(poly)
  for (const [a, b] of es) {
    if (dist(a, b) < EPS) return false
    for (const [c, d] of es) {
      if (segsIntersect(a, b, c, d, noise)) return false
      if (c !== a && c !== b && !side(a,b,c,noise) && noise.every((n, i) =>
        c[i] >= Math.min(a[i],b[i]) - n && c[i] <= Math.max(a[i],b[i]) + n)) return false
    }
  }
  return new Set(poly).size === poly.length
}

export function pointInPolygon(p: Vec2, poly: Vec2[]) {
  let inside = false
  for (const [a, b] of edges(poly))
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  return inside
}

/** Parameter t ∈ [0, 1] of the closest point on segment ab, plus that point. */
export function projectOnSegment(p: Vec2, a: Vec2, b: Vec2): { t: number; point: Vec2 } {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  const t = l2 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0
  return { t, point: lerp(a, b, t) }
}

export const segDistance = (p: Vec2, a: Vec2, b: Vec2) => dist(p, projectOnSegment(p, a, b).point)

export function bbox(points: Vec2[]): { min: Vec2; max: Vec2 } {
  const xs = points.map(p => p[0])
  const ys = points.map(p => p[1])
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] }
}

// ---------- derived walls ----------

export interface WallHost {
  roomId: string
  edge: number
}

export interface DerivedWall {
  a: Vec2 // centreline
  b: Vec2
  thickness: number
  exterior: boolean
  hosts: WallHost[]
  /** Exterior only: how many ends were extended to close a corner (0–2). */
  extended: number
}

interface RoomLike {
  id: string
  polygon: Vec2[] // CCW
  kind?: string // 'outdoor' edges carry no wall of their own
}

/**
 * Walls from room edges. Collinear overlapping edges are merged: the overlap becomes one interior wall
 * centred on the line (shared by both rooms); the rest are exterior walls pushed outward so the room
 * polygon stays the inner face. Exterior walls are extended by their thickness at convex corners so
 * corners close. Outdoor rooms add no walls: an edge shared with an indoor room is that room's exterior
 * wall. Tolerance 1 mm.
 */
export function deriveWalls(rooms: RoomLike[], interior: number, exterior: number): DerivedWall[] {
  type E = { a: Vec2; b: Vec2; host: WallHost; open: boolean; convexA: boolean; convexB: boolean }
  const all: E[] = []
  for (const r of rooms) {
    const n = r.polygon.length
    const convex = (i: number) => {
      const prev = r.polygon[(i - 1 + n) % n]
      const next = r.polygon[(i + 1) % n]
      return cross(sub(r.polygon[i], prev), sub(next, r.polygon[i])) > 0
    }
    edges(r.polygon).forEach(([a, b], i) => {
      if (dist(a, b) > EPS) all.push({ a, b, host: { roomId: r.id, edge: i }, open: r.kind === 'outdoor', convexA: convex(i), convexB: convex((i + 1) % n) })
    })
  }

  // Group by supporting line: canonical direction (angle in [0, π)) + signed offset.
  const groups: { dir: Vec2; origin: Vec2; list: E[] }[] = []
  for (const e of all) {
    let d = norm(sub(e.b, e.a))
    if (d[1] < -1e-9 || (Math.abs(d[1]) <= 1e-9 && d[0] < 0)) d = scale(d, -1)
    const g = groups.find(g => Math.abs(cross(g.dir, d)) < 1e-6 && Math.abs(cross(g.dir, sub(e.a, g.origin))) < EPS)
    if (g) g.list.push(e)
    else groups.push({ dir: d, origin: e.a, list: [e] })
  }

  const out: DerivedWall[] = []
  for (const g of groups) {
    const at = (p: Vec2) => dot(sub(p, g.origin), g.dir)
    const spans = g.list.map(e => {
      const [ta, tb] = [at(e.a), at(e.b)]
      return { e, lo: Math.min(ta, tb), hi: Math.max(ta, tb) }
    })
    const cuts = [...new Set(spans.flatMap(s => [s.lo, s.hi]).map(t => Math.round(t / EPS) * EPS))].sort((x, y) => x - y)
    // Elementary intervals → covering edges; merge neighbours with the same cover.
    let run: { lo: number; hi: number; cover: typeof spans } | null = null
    const flush = () => {
      if (!run) return
      const { lo, hi, cover } = run
      const p = (t: number) => add(g.origin, scale(g.dir, t))
      const solid = cover.filter(c => !c.e.open)
      const hosts = [...solid, ...cover.filter(c => c.e.open)].map(c => c.e.host)
      if (!solid.length) {
        // open edge: no wall
      } else if (solid.length > 1) {
        out.push({ a: p(lo), b: p(hi), thickness: interior, exterior: false, hosts, extended: 0 })
      } else {
        const e = solid[0].e
        const forward = at(e.b) > at(e.a)
        const shift = scale(rightNormal(sub(e.b, e.a)), exterior / 2)
        // Extend only where this piece ends at a convex polygon corner of its edge.
        const atA = Math.abs(lo - solid[0].lo) < EPS
        const atB = Math.abs(hi - solid[0].hi) < EPS
        const [convexLo, convexHi] = forward ? [e.convexA, e.convexB] : [e.convexB, e.convexA]
        // …unless another edge on this line continues from there (side-by-side rooms): then it's not a corner.
        const continues = (t: number) => spans.some(s => s.e !== e && !s.e.open && s.lo <= t + EPS && s.hi >= t - EPS)
        const extLo = atA && convexLo && !continues(lo)
        const extHi = atB && convexHi && !continues(hi)
        const lo2 = lo - (extLo ? exterior : 0)
        const hi2 = hi + (extHi ? exterior : 0)
        out.push({ a: add(p(lo2), shift), b: add(p(hi2), shift), thickness: exterior, exterior: true, hosts, extended: +extLo + +extHi })
      }
      run = null
    }
    for (let i = 0; i < cuts.length - 1; i++) {
      const [lo, hi] = [cuts[i], cuts[i + 1]]
      const mid = (lo + hi) / 2
      const cover = spans.filter(s => s.lo < mid && mid < s.hi)
      const same = run && run.cover.length === cover.length && run.cover.every(c => cover.includes(c))
      if (same) run!.hi = hi
      else {
        flush()
        if (cover.length) run = { lo, hi, cover }
      }
    }
    flush()
  }
  return out
}

// ---------- openings along a wall ----------

export interface OpeningSpan {
  id: string
  center: number // distance from wall start
  width: number
}

export interface WallPart {
  from: number
  to: number
  openingId?: string
}

/** Split a wall of length L into solid parts and opening parts. Openings are clamped to the wall; overlaps are trimmed. */
export function wallSegments(L: number, openings: OpeningSpan[]): WallPart[] {
  const parts: WallPart[] = []
  let cursor = 0
  for (const o of [...openings].sort((a, b) => a.center - b.center)) {
    const from = Math.max(cursor, o.center - o.width / 2)
    const to = Math.min(L, o.center + o.width / 2)
    if (to - from < EPS) continue
    if (from - cursor > EPS) parts.push({ from: cursor, to: from })
    parts.push({ from, to, openingId: o.id })
    cursor = to
  }
  if (L - cursor > EPS) parts.push({ from: cursor, to: L })
  return parts
}

export function outlineError(poly:Vec2[]){
  if(poly.length<3)return 'An outline needs at least 3 corners'
  if(!isSimple(poly))return 'The outline crosses itself'
}

/** Conservative footprint containment, including concave walls between the corners. */
export function insideOutline(shape:Vec2[],poly:Vec2[]){
  const border=edges(poly)
  const boundary=(p:Vec2,segments:[Vec2,Vec2][])=>segments.some(([a,b])=>segDistance(p,a,b)<1e-9)
  return shape.every(p=>pointInPolygon(p,poly)||boundary(p,border)) &&
    edges(shape).every(([a,b])=>{
      if(border.some(([c,d])=>segsIntersect(a,b,c,d))) return false
      const cuts=[0,1,...poly.filter(v=>segDistance(v,a,b)<1e-9).map(v=>projectOnSegment(v,a,b).t)].sort((x,y)=>x-y)
      return cuts.slice(1).every((t,i)=>{
        const mid=lerp(a,b,(t+cuts[i])/2)
        return pointInPolygon(mid,poly)||boundary(mid,border)
      })
    })
}

// Positive-area intersection of simple polygons. Proper edge crossings overlap.
// Otherwise vertex heights partition the remaining interior into linear strips.
export function interiorsOverlap(a:Vec2[],b:Vec2[]){
  const noise = tolerance(a,b)
  const left=edges(a),right=edges(b)
  if(left.some(([p,q])=>right.some(([r,s])=>segsIntersect(p,q,r,s,noise))))return true
  const ys=[...new Set([...a,...b].map(p=>p[1]))].sort((a,b)=>a-b)
  function spans(es:[Vec2,Vec2][],y:number){
    return es.filter(([p,q]) => (p[1] > y) !== (q[1] > y)).map(([p,q]) => {
      const slope = (q[0] - p[0]) / (q[1] - p[1])
      return { x: p[0] + slope * (y - p[1]), error: noise[0] + Math.abs(slope) * noise[1] }
    }).sort((a,b) => a.x - b.x)
  }
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] - ys[i-1] <= noise[1]) continue
    const y = (ys[i-1] + ys[i])/2, x = spans(left,y), z = spans(right,y)
    for (let j = 0; j < x.length; j += 2) for (let k = 0; k < z.length; k += 2) {
      const lo = x[j].x > z[k].x ? x[j] : z[k]
      const hi = x[j+1].x < z[k+1].x ? x[j+1] : z[k+1]
      if (hi.x - lo.x > Math.max(lo.error, hi.error)) return true
    }
  }
  return false
}

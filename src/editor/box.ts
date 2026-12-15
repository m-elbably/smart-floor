import { store } from './store'
import { bbox } from './geometry'
import { openingPoint, stairRise } from './model'
import { toPlan, solve } from './stairs'
import type { Vec2 } from '@/types'
function inBox(id: string, lo: Vec2, hi: Vec2) {
  const inside = (p: Vec2) => p[0] >= lo[0] && p[0] <= hi[0] && p[1] >= lo[1] && p[1] <= hi[1]
  const d = store.data!
  const r = d.rooms.find((r) => r.id === id)
  if (r) return r.polygon.every(inside)
  const w = d.walls.find((w) => w.id === id)
  if (w) return inside(w.a) && inside(w.b)
  const z = d.zones.find((z) => z.id === id)
  if (z) return z.polygon.every(inside)
  const it = d.items.find((i) => i.id === id)
  if (it) return inside([it.x, it.y])
  const s = d.stairs.find((s) => s.id === id)
  if (s) return toPlan(s, solve(s.kind, s.params, stairRise(d, s.floorId, store.settings.slab)).footprint).every(inside)
  const o = d.openings.find((o) => o.id === id)
  const c = o && openingPoint(d, o)
  return !!c && inside(c)
}

export function boxSelection(start: Vec2, end: Vec2, extend: boolean) {
  const { min, max } = bbox([start, end])
  const d2 = store.data!
  const ids = [...d2.rooms, ...d2.walls, ...d2.openings, ...d2.stairs, ...d2.zones, ...d2.items]
    .filter((x) => x.floorId === store.activeFloorId && inBox(x.id, min, max))
    .map((x) => x.id)
  return extend ? [...new Set([...store.selection, ...ids])] : ids
}

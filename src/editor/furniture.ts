import type { Item, Vec2 } from '@/types'
import { catalogItem, type CatalogItem } from '@/catalog'
import { validName } from './names'
import { store, activeFloor, saveSettings } from './store'
import { add, dot, norm, projectOnSegment, scale, segDistance, sub } from './geometry'
import { floorWalls } from './model'

export const itemLimits = (def?: CatalogItem) => def?.scale ?? { min: 0.5, max: 2 }
export const normalizeRotation = (v: number) => ((v % 360) + 360) % 360
export function assertItem(item: Omit<Item, 'id'>) {
  const def = catalogItem(item.catalogId)
  const { min, max } = itemLimits(def)
  if (
    !def ||
    (item.name !== null && !validName(item.name)) ||
    ![item.x, item.y, item.z, item.rotation].every(Number.isFinite) ||
    item.z < -1 ||
    item.z > 5 ||
    (item.variant !== null && !def.variants?.some((v) => v.id === item.variant))
  )
    throw Error('Invalid item or variant.')
  if (
    !Array.isArray(item.scale) ||
    item.scale.length !== 3 ||
    item.scale.some((k) => !Number.isFinite(k) || k < min || k > max)
  )
    throw Error('Invalid item scale.')
}
export function newItem(catalogId: string, at: { x: number; y: number }, rotation: number, size: number): Item {
  return {
    id: crypto.randomUUID(),
    floorId: activeFloor.value!.id,
    catalogId,
    x: at.x,
    y: at.y,
    z: 0,
    rotation,
    scale: [size, size, size],
    variant: null,
    name: null
  }
}

export function remember(catalogId: string) {
  saveSettings({ recent: [catalogId, ...store.settings.recent.filter((id) => id !== catalogId)].slice(0, 8) })
}

/** Where an item goes for a cursor position. */
export function placeItem(
  catalogId: string,
  raw: Vec2,
  ppm: number,
  free: boolean,
  rotation: number,
  mount?: string,
  factor = 1
) {
  const def = catalogItem(catalogId)
  if (!def) return null
  if (def.placement === 'wall') {
    const walls = floorWalls(store.data!, activeFloor.value!.id, store.settings)
    let best: { p: Vec2; n: Vec2; t: number } | null = null
    let bd = Math.max(0.8, 20 / ppm)
    for (const w of walls) {
      if (mount && w.key !== mount) continue
      const d = segDistance(raw, w.a, w.b)
      if (d >= bd) continue
      bd = d
      const p = projectOnSegment(raw, w.a, w.b).point
      const dir = norm(sub(w.b, w.a))
      let n: Vec2 = [-dir[1], dir[0]]
      if (dot(n, sub(raw, p)) < 0) n = scale(n, -1) // face the side the cursor is on
      best = { p, n, t: w.thickness }
    }
    if (best) {
      const c = add(best.p, scale(best.n, best.t / 2 + (def.size[1] * factor) / 2 + 0.005))
      // front (local −y) must point along n: rotate [0, −1] onto n
      const rot = (Math.atan2(best.n[0], -best.n[1]) * 180) / Math.PI
      return { x: c[0], y: c[1], rotation: ((rot % 360) + 360) % 360, wall: true }
    }
  }
  const g = free ? 0 : store.settings.grid
  const snap = (v: number) => (g ? Math.round(v / g) * g : v)
  return { x: snap(raw[0]), y: snap(raw[1]), rotation, wall: false }
}

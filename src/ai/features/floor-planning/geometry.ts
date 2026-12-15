import type { Vec2 } from '@/types'
import { tolerance, EPS, edges, pointInPolygon, isSimple, area } from '@/editor/geometry'
import { MIN_ROOM_SIDE, rectOf } from '@/editor/rooms'

export function rectangle(x: number, y: number, width: number, length: number) {
  if (![x, y, width, length].every(Number.isFinite) || Math.min(width, length) < MIN_ROOM_SIDE)
    throw new Error(`Both room sides must be at least ${MIN_ROOM_SIDE} m. Use finite coordinates.`)
  const polygon = rectOf([x, y], [x + width, y + length])
  tolerance(polygon)
  const measured = area(polygon)
  const renderable = polygon.flat().every((v) => Number.isFinite(Math.fround(v)) && Math.abs(Math.fround(v) - v) <= EPS)
  if (
    !renderable ||
    !isSimple(polygon) ||
    !Number.isFinite(measured) ||
    Math.abs(measured - width * length) > measured * 1e-7
  )
    throw new Error('These coordinates cannot represent the requested rectangle accurately.')
  return polygon
}

function boundary(value: number, low: number, high: number, noise: number) {
  if (Math.abs(value - low) <= noise) return low
  if (Math.abs(value - high) <= noise) return high
  return value
}

// Clip each edge to the open rectangle. If no boundary enters, the entire interior
// is either inside or outside the other polygon. Shared edges and corners are legal.
export function overlaps(rect: Vec2[], polygon: Vec2[]) {
  const noise = tolerance(rect, polygon)
  const [lo, , hi] = rect
  return (
    edges(polygon).some(([a, b]) => {
      let start = 0,
        end = 1
      for (const axis of [0, 1]) {
        const from = boundary(a[axis], lo[axis], hi[axis], noise[axis])
        const delta = boundary(b[axis], lo[axis], hi[axis], noise[axis]) - from
        if (!delta) {
          if (from <= lo[axis] || from >= hi[axis]) return false
          continue
        }
        const u = (lo[axis] - from) / delta
        const v = (hi[axis] - from) / delta
        start = Math.max(start, Math.min(u, v))
        end = Math.min(end, Math.max(u, v))
      }
      return start < end
    }) || pointInPolygon([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], polygon)
  )
}

// Compare the supplied rectangle with a named room. Never derive a new origin.
export function sharesEdge(rect: Vec2[], polygon: Vec2[], side?: string) {
  const noise = tolerance(rect, polygon)
  const [lo, , hi] = rect
  return edges(polygon).some(([a, b]) => {
    for (const axis of [0, 1]) {
      const along = 1 - axis
      const shared =
        Math.min(hi[along], Math.max(a[along], b[along])) - Math.max(lo[along], Math.min(a[along], b[along]))
      if (shared <= EPS) continue
      for (const end of [lo, hi]) {
        const direction = axis === 0 ? (end === lo ? 'right' : 'left') : end === lo ? 'below' : 'above'
        if (side && side !== direction) continue
        if (Math.abs(a[axis] - end[axis]) <= noise[axis] && Math.abs(b[axis] - end[axis]) <= noise[axis]) return true
      }
    }
    return false
  })
}

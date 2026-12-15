import { activeFloor, store } from './store'
import type { Vec2, Wall, Opening, OpeningHost } from '@/types'
import type { OpeningPreset } from './presets'

export function makeWall(start: Vec2, end: Vec2, isFence: boolean) {
  const wall: Wall = {
    id: crypto.randomUUID(),
    floorId: activeFloor.value!.id,
    a: start,
    b: end,
    // Fences: thin, waist-high posts and rails.
    thickness: isFence ? 0.05 : store.settings.wallInterior,
    height: isFence ? 1.2 : activeFloor.value!.height,
    kind: isFence ? 'fence' : 'wall'
  }
  return wall
}

export function makeOpening(
  kind: Opening['kind'],
  preset: string,
  p: OpeningPreset,
  host: OpeningHost,
  along: number,
  props: Opening['props']
): Opening {
  return {
    id: crypto.randomUUID(),
    floorId: activeFloor.value!.id,
    host,
    along,
    kind,
    preset,
    width: p.width,
    height: p.height,
    sill: p.sill,
    props
  }
}

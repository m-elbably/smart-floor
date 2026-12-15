import type { Zone, Vec2 } from '@/types'
import { activeFloor } from './store'
import { addEntity } from './commands'
import { ensureCCW } from './geometry'
import { ZONE_KINDS, POOL_DEPTH } from './presets'

export function makeZone(kind: Zone['kind'], polygon: Vec2[], depth = POOL_DEPTH) {
  const zone: Zone = {
    id: crypto.randomUUID(),
    floorId: activeFloor.value!.id,
    kind,
    polygon: ensureCCW(polygon),
    props: kind === 'pool' ? { depth } : {}
  }
  return { zone, command: addEntity('zones', zone, 'Add ' + ZONE_KINDS[kind].label.toLowerCase()) }
}

export function zoneKind(zone: Zone, kind: Zone['kind']) {
  return { kind, props: kind === 'pool' ? { depth: POOL_DEPTH, ...zone.props } : {} }
}

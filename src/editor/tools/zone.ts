// Garden zones (grass, patio, path, driveway, pool) and the project's site boundary — both drawn with the polygon tool.
import type { Zone } from '@/types'
import { store } from '../store'
import { execute, updateProjectCmd } from '../commands'
import { ensureCCW } from '../geometry'
import { makeZone } from '../outdoor'
import { ZONE_KINDS } from '../presets'
import { polygonTool } from './room'

polygonTool({
  id: 'zone',
  color: '#65a30d',
  first: 'Click to start a garden zone (grass, patio, path, driveway or pool)',
  done(poly) {
    const kind = (store.toolOptions.zone in ZONE_KINDS ? store.toolOptions.zone : 'grass') as Zone['kind']
    const {zone,command}=makeZone(kind,poly)
    execute(command)
    store.selection = [zone.id]
  }
})

polygonTool({
  id: 'site',
  color: '#f59e0b',
  first: 'Click to outline the plot (site boundary); drawing again replaces it',
  done(poly) {
    execute(updateProjectCmd({ site: ensureCCW(poly) }, 'Set site boundary'))
  }
})

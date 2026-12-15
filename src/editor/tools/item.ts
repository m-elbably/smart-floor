// Furniture placement: a ghost footprint follows the cursor (grid snap); wall items glue their back to
// the nearest wall and face into the room. R / Shift+R rotate ±15°. Click places; the tool stays armed.
import { placeItem, remember, newItem, itemLimits } from '../furniture'
import { COLORS, type Shape } from '@/scene/overlay'
import { catalogItem, itemFootprint } from '@/catalog'
import { store } from '../store'
import { execute, addEntity } from '../commands'
import { lerp } from '../geometry'
import { format } from '../units'
import { registerTool, type PlanEvent } from './index'

let at: { x: number; y: number; rotation: number; wall: boolean } | null = null
let turn = 0 // manual rotation (degrees) for free-standing items

registerTool({
  id: 'item',
  snaps: () => false,
  move(e: PlanEvent) {
    at = placeItem(store.toolOptions.item, e.raw, e.ppm, e.alt, turn)
  },
  up(e) {
    if (e.moved) return
    at = placeItem(store.toolOptions.item, e.raw, e.ppm, e.alt, turn)
    if (!at) return
    const def = catalogItem(store.toolOptions.item)!
    // Trees and plants are one instanced model each: a random turn and ±10 % size keep a row from looking cloned.
    const natural = def.tags.includes('natural') && !at.wall
    const size = natural ? Math.min(itemLimits(def).max, Math.max(itemLimits(def).min, 0.9 + Math.random() * 0.2)) : 1
    const it = newItem(def.id, at, natural && !turn ? Math.floor(Math.random() * 360) : at.rotation, size)
    execute(addEntity('items', it, `Add ${def.name}`))
    remember(def.id)
  },
  key(e) {
    if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) return (turn = (turn + (e.shiftKey ? -15 : 15) + 360) % 360), true
    return false
  },
  cancel() {
    at = null
    turn = 0 // each newly picked item starts unrotated
  },
  preview() {
    const def = catalogItem(store.toolOptions.item)
    if (!at || !def) return []
    const fp = itemFootprint({ catalogId: def.id, x: at.x, y: at.y, rotation: at.rotation, scale: [1, 1, 1] })
    const front = lerp(fp[0], fp[1], 0.5) // local −y edge
    const shapes: Shape[] = [
      { kind: 'fill', points: fp, color: COLORS.draw, opacity: 0.25 },
      { kind: 'line', points: fp, closed: true, color: COLORS.draw },
      { kind: 'line', points: [[at.x, at.y], front], color: COLORS.draw, width: 1, dashed: true },
      { kind: 'label', at: fp[2], text: `${def.name} · ${format(def.size[0], store.settings.units)} × ${format(def.size[1], store.settings.units)}` }
    ]
    return shapes
  },
  hint: () => {
    const def = catalogItem(store.toolOptions.item)
    if (!def) return 'Pick an item in the catalog'
    return def.placement === 'wall' ? `Move near a wall and click to place ${def.name} · Alt = free` : `Click to place ${def.name} · R / Shift+R rotate 15° · Esc stops`
  }
})

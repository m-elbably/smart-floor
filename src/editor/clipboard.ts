// Copy / cut / paste / duplicate of the selection. Pasted rooms keep their openings; everything gets new ids.
import type { Item, Opening, Room, Stair, Vec2, Wall, Zone } from '@/types'
import { store, activeFloor, notify } from './store'
import { execute, batch, addEntity, removeEntity, locate, type Command } from './commands'
import { assertOpeningFits, protectCutouts } from './model'
import { add, bbox, lerp, sub } from './geometry'

interface Clip {
  rooms: Room[]
  walls: Wall[]
  stairs: Stair[]
  zones: Zone[]
  items: Item[]
  openings: Opening[]
  center: Vec2
}
let clip: Clip | null = null
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

export function selectionClip() {
  const d = store.data
  if (!d || !store.selection.length) return false
  const rooms = d.rooms.filter(r => store.selection.includes(r.id))
  const walls = d.walls.filter(w => store.selection.includes(w.id))
  const stairs = d.stairs.filter(s => store.selection.includes(s.id))
  const zones = d.zones.filter(z => store.selection.includes(z.id))
  const items = d.items.filter(i => store.selection.includes(i.id))
  const ids = new Set([...rooms, ...walls].map(e => e.id))
  const openings = d.openings.filter(o => ids.has('roomId' in o.host ? o.host.roomId : o.host.wallId))
  const pts = [...rooms.flatMap(r => r.polygon), ...walls.flatMap(w => [w.a, w.b]), ...stairs.map(s => [s.x, s.y] as Vec2), ...zones.flatMap(z => z.polygon), ...items.map(i => [i.x, i.y] as Vec2)]
  if (d.openings.some(o => store.selection.includes(o.id) && !openings.includes(o))) return false
  if (!pts.length) return false
  const { min, max } = bbox(pts)
  return clone({rooms,walls,stairs,zones,items,openings,center:lerp(min,max,0.5)})
}
let source=''
export function localClip(){return source===store.data?.project.id?clip:null}
export function saveClip(value:Clip){
  clip=clone(value)
  source=store.data!.project.id
}
export function copy():boolean{
  const data=selectionClip()
  if(!data)return false
  saveClip(data)
  return true
}

/** Paste centred on `at` (defaults to 0.5 m right/down of the original). */
export function paste(at?: Vec2) {
  const clip = localClip()
  if (!clip || !store.data || !activeFloor.value) return
  let prepared
  try { prepared = pasteCommand(clip,at) } catch { return notify('The selection does not fit on this floor.') }
  const {command,ids} = prepared
  execute(command)
  store.selection=ids
}
export function pasteCommand(clip:Clip,at?:Vec2){
  const offset = at ? sub(at, clip.center) : ([0.5, -0.5] as Vec2)
  const ids = new Map<string, string>()
  const nid = (old: string) => ids.get(old) ?? (ids.set(old, crypto.randomUUID()), ids.get(old)!)
  const floorId = activeFloor.value!.id
  const cmds: Command[] = []
  const rooms = clip.rooms.map(r => ({ ...clone(r), id: nid(r.id), floorId, polygon: r.polygon.map(p => add(p, offset)) }))
  const walls = clip.walls.map(w => ({ ...clone(w), id: nid(w.id), floorId, a: add(w.a, offset), b: add(w.b, offset) }))
  protectCutouts(store.data!, rooms, store.settings)
  for (const r of rooms) cmds.push(addEntity('rooms', r))
  for (const w of walls) cmds.push(addEntity('walls', w))
  for (const s of clip.stairs) cmds.push(addEntity('stairs', { ...clone(s), id: nid(s.id), floorId, x: s.x + offset[0], y: s.y + offset[1] }))
  for (const z of clip.zones) cmds.push(addEntity('zones', { ...clone(z), id: nid(z.id), floorId, polygon: z.polygon.map(p => add(p, offset)) }))
  for (const it of clip.items) cmds.push(addEntity('items', { ...clone(it), id: nid(it.id), floorId, x: it.x + offset[0], y: it.y + offset[1] }))
  const openings: Opening[] = []
  for (const o of clip.openings) {
    const host = 'roomId' in o.host ? { roomId: nid(o.host.roomId), edge: o.host.edge } : { wallId: nid(o.host.wallId) }
    openings.push({ ...clone(o), id: nid(o.id), floorId, host })
  }
  if (openings.length) {
    const d = store.data!
    const next = { ...d, walls: [...d.walls, ...walls], rooms: [...d.rooms, ...rooms], openings: [...d.openings, ...openings] }
    for (const o of openings) {
      assertOpeningFits(next, o, store.settings)
      cmds.push(addEntity('openings', o))
    }
  }
  return {command:batch('Paste',cmds),offset,ids:[...clip.rooms, ...clip.walls, ...clip.stairs, ...clip.zones, ...clip.items].map(e => ids.get(e.id)!)}
}

export function deleteSelection(label = 'Delete') {
  const command=deletion(label)
  if(!command)return
  execute(command)
  store.selection=[]
}
export function deletion(label:string){
  const found = store.selection.map(id => locate(id)).filter(x => x !== null)
  if (!found.length) return
  // Openings first so a room's removal doesn't try to remove them again.
  found.sort((a, b) => Number(b.t === 'openings') - Number(a.t === 'openings'))
  return batch(label, found.map(f => removeEntity(f.t, f.e.id)))
}

export function cut() {
  if (copy()) deleteSelection('Cut')
}

export function duplicate() {
  if (copy()) paste()
  else notify('Select something to duplicate')
}

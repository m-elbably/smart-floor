import {validName,nameError} from './names'
import type {RoomTemplate} from './presets'
import type { Room, Vec2 } from '@/types'
import { store, activeFloor } from './store'
import { execute, addEntity, batch, type Command } from './commands'
import { assertItem, normalizeRotation } from './furniture'
import { protectCutouts } from './model'
import { ensureCCW, isSimple } from './geometry'

export const MIN_ROOM_SIDE = 0.3
export const rectOf = (a: Vec2, b: Vec2): Vec2[] => [a, [b[0], a[1]], b, [a[0], b[1]]]

/** "Room 3", or "Bathroom 2" when a Bathroom already exists. */
export function uniqueName(base: string) {
  if(!validName(base)) throw Error(nameError)
  const names = new Set(store.data!.rooms.map(r => r.name))
  if (base !== 'Room' && !names.has(base)) return base
  for (let i = base === 'Room' ? 1 : 2; ; i++) {
    const candidate = base.slice(0,159-String(i).length) + ' ' + i
    if(!names.has(candidate)) return candidate
  }
}

export function prepareRoom(polygon: Vec2[], extra: Partial<Room> = {}) {
  const room: Room = {
    id: crypto.randomUUID(),
    floorId: activeFloor.value!.id,
    name: '',
    kind: 'generic',
    polygon: ensureCCW(polygon),
    floorMaterial: 'wood',
    wallColor: '#f2efe9',
    ceiling: extra.kind !== 'outdoor',
    ...extra
  }
  protectCutouts(store.data!, [room], store.settings)
  room.name = uniqueName(extra.name ?? 'Room')
  return room
}

/** Adds a room (plus any `more` commands, e.g. template furniture) as one undo step. */
export function roomCommand(polygon: Vec2[], extra: Partial<Room> = {}, more: Command[] = []) {
  const room = prepareRoom(polygon, extra)
  const add = addEntity('rooms', room, `Add ${room.name}`)
  return {room,command:more.length ? batch(`Add ${room.name}`, [add, ...more]) : add}
}

export function addRoom(polygon: Vec2[], extra: Partial<Room> = {}, more: Command[] = []) {
  const {room,command}=roomCommand(polygon,extra,more)
  execute(command)
  store.selection = [room.id]
  return room
}

export function templatePoint([x,y]:Vec2,center:Vec2,turns:number):Vec2{
  let p:Vec2=[x,y]
  for(let i=0;i<turns;i++)p=[-p[1],p[0]]
  return [p[0]+center[0],p[1]+center[1]]
}
export function stampCommand(t:RoomTemplate,center:Vec2,turns:number){
  const place=(p:Vec2)=>templatePoint(p,center,turns)
  const children=(t.items??[]).map(i=>{
    const [x,y]=place(i.at)
    return {floorId:activeFloor.value!.id,catalogId:i.catalogId,x,y,z:i.z??0,rotation:normalizeRotation(i.rotation+turns*90),
      scale:i.scale??[1,1,1] as [number,number,number],variant:i.variant??null,name:i.name??null}
  })
  if (!isSimple(t.polygon.map(place))) throw Error('Invalid template outline.')
  children.forEach(assertItem)
  const furniture=children.map(i=>addEntity('items',{...i,id:crypto.randomUUID()}))
  return {...roomCommand(t.polygon.map(place),{name:t.name, kind:t.kind, floorMaterial:t.floorMaterial,wallColor:t.wallColor??'#f2efe9'},furniture),children}
}

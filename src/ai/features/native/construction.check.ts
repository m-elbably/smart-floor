import assert from 'node:assert/strict'
import { openDb, useDb } from '@/db/sqlite'
import { loadProject } from '@/db/repo'
import { createProject, openProject, store } from '@/editor/store'
import { execute, undo, redo } from '@/editor/commands'
import { DOOR_PRESETS, WINDOW_PRESETS } from '@/editor/presets'
import { localPlan, resolve } from './tasks'
import type { Values } from '@/ai/a2ui/protocol'
process.chdir('public')
await openDb()
openProject(createProject('Synthetic').id)
const d = store.data!
function apply(intent: string, values: Values) {
  const draft = localPlan(intent)!.draft!
  draft.values = { ...draft.values, ...values }
  const { tool, missing } = resolve(draft)
  assert.deepEqual(missing, [])
  const before = JSON.stringify(d)
  const effect = tool.prepare(draft.values)
  assert.equal(JSON.stringify(d), before)
  execute(effect.command!)
  assert.deepEqual(loadProject(useDb(), d.project.id), d)
  undo()
  redo()
  assert.deepEqual(loadProject(useDb(), d.project.id), d)
}
const points = '0,0;6,0;6,4;0,4'
apply('Add polygon room', { points, name: 'Room', kind: 'living' })
assert.throws(() => apply('Add polygon room', { points, name: 'Other', kind: 'bedroom' }), /overlap/)
apply('Add polygon room', { points: '6,0;8,0;8,3;6,3', name: 'Next', kind: 'office' })
const room = d.rooms[0]
for (const [kind, presets] of Object.entries({ door: DOOR_PRESETS, window: WINDOW_PRESETS })) {
  for (const preset of Object.keys(presets)) {
    const values = {
      host: room.id + '/0',
      along: 2,
      preset,
      ...(kind === 'door' ? { hinge: 'left', swing: 'in' } : {})
    }
    apply('Add ' + kind, values)
    assert.throws(() => apply('Add ' + kind, values), /overlap/i)
    const target = d.openings[0].id
    apply('Edit ' + kind, { ...values, target, along: 3 })
    assert.equal(d.openings[0].along, 3)
    assert.throws(() => apply('Reshape room', { target: room.id, points: '0,0;0.5,0;0.5,4;0,4' }), /lost/)
    apply('Remove ' + kind, { target })
    assert.equal(d.openings.length, 0)
  }
}
apply('Reshape room', { target: room.id, points: '0,0;5,0;5,4;0,4' })
apply('Retype room', { target: room.id, kind: 'office' })
for (const kind of ['wall', 'fence']) {
  const line = { kind, x: 0, y: 7, x2: 6, y2: 7 }
  apply('Add ' + kind, line)
  const target = d.walls[0].id
  apply('Edit wall', { ...line, target, x2: 5 })
  apply('Remove wall', { target })
  assert(!d.walls.length)
}
apply('Remove room', { target: room.id })

import { TEMPLATES } from '@/editor/presets'
import { saveClip, selectionClip } from '@/editor/clipboard'
for (const [template, t] of Object.entries(TEMPLATES)) {
  for (const turn of ['0', '90', '180', '270']) {
    const count = d.items.length
    apply('Stamp template', { template, turn, x: 40, y: 40 })
    assert.equal(d.items.length, count + (t.items?.length ?? 0))
    undo()
    assert.equal(d.items.length, count)
  }
}
const original = d.rooms[0]
store.selection = [original.id]
apply('Move selection', { dx: 5, dy: 10 })
assert.notDeepEqual(d.rooms[0].polygon, original.polygon)
apply('Rotate selection', { rotation: 90 })
apply('Duplicate selection', { x: 25, y: 20 })
assert.equal(d.rooms.length, 2)
store.selection = [original.id]
const copy = selectionClip()
assert(copy)
saveClip(copy)
apply('Paste', { x: 55, y: 20 })
assert.equal(d.rooms.length, 3)
store.selection = [original.id]
apply('Delete selection', {})
assert(!d.rooms.some((r) => r.id === original.id))
apply('Add floor', {})
apply('Add basement', {})
for (const kind of ['straight', 'L', 'U', 'spiral']) {
  const values = { kind, x: 4, y: 5, rotation: 0 }
  apply('Add stair', values)
  const target = d.stairs[0].id
  apply('Edit stair', { ...values, target, steps: 15 })
  apply('Remove stair', { target })
}

// Reuse single-target adapters for homogeneous Inspector changes.
const base = d.floors.find((f) => f.level === 0)!
store.activeFloorId = base.id
function edit(ids: string[], property: string, value: string | number) {
  store.selection = ids
  apply('Edit selection', { property, [property]: value })
}
for (const x of [0, 10]) apply('Add wall', { kind: 'wall', x, y: 60, x2: x + 6, y2: 60 })
edit(
  d.walls.map((w) => w.id),
  'thickness',
  0.3
)
assert(d.walls.every((w) => w.thickness === 0.3))
for (const wall of d.walls) apply('Add window', { host: wall.id, preset: 'standard', along: 3 })
edit(
  d.openings.map((o) => o.id),
  'sill',
  0.6
)
assert(d.openings.every((o) => o.sill === 0.6))
for (const x of [0, 10]) {
  apply('Add stair', { kind: 'straight', x, y: 9, rotation: 0 })
  apply('Add grass', { width: 4, length: 3, x, y: 10 })
  apply('Add furniture', { asset: 'sofa-2', room: 'floor', x, y: 9, rotation: 0 })
}
edit(
  d.stairs.map((s) => s.id),
  'width',
  1.2
)
assert(d.stairs.every((s) => s.params.width === 1.2))
edit(
  d.items.map((i) => i.id),
  'rotation',
  90
)
assert(d.items.every((i) => i.rotation === 90))
edit(
  d.zones.map((z) => z.id),
  'kind',
  'path'
)
assert(d.zones.every((z) => z.kind === 'path'))
store.selection = [d.zones[0].id, d.items[0].id]
assert(!localPlan('Edit selection')!.draft)

import { addRoom, rectOf } from '@/editor/rooms'
import { resolveTool } from './tasks'
openProject(createProject('Decimal').id)
const left = addRoom(rectOf([0.4, 0], [0.4 + 0.8, 4]))
const adjacent = resolveTool('polygon_room').prepare({
  name: 'Next',
  kind: 'bedroom',
  points: '1.2,0;4.2,0;4.2,4;1.2,4'
})
execute(adjacent.command!)
store.selection = [left.id, store.data!.rooms[1].id]
for (const rotation of [25, 34, 45]) {
  const turn = resolveTool('rotate_selection').prepare({ rotation })
  execute(turn.command!)
  undo()
  redo()
  undo()
}

import { addFloor, updateFloor } from '@/editor/store'
import { stampCommand } from '@/editor/rooms'
import { pasteCommand } from '@/editor/clipboard'
const door = resolveTool('add_door').prepare({
  host: left.id + '/1',
  preset: 'single',
  along: 2,
  hinge: 'left',
  swing: 'in'
})
execute(door.command!)
store.selection = [left.id]
const lowClip = selectionClip()
assert(lowClip)
saveClip(lowClip)
addFloor('above')
updateFloor(store.activeFloorId, { height: 1.9 })
assert.throws(() => resolveTool('paste_selection').prepare({ x: 10, y: 0 }), /height/)
assert.throws(() => pasteCommand(lowClip), /height/)
store.activeFloorId = left.floorId
const custom = { ...TEMPLATES.rect, items: [{ catalogId: 'sofa-2', at: [0, 0] as [number, number], rotation: -90 }] }
for (const x of [-5, 0, 99])
  assert.throws(
    () => stampCommand({ ...custom, items: [{ ...custom.items[0], scale: [x, 1, 1] }] }, [30, 30], 0),
    /scale/i
  )
assert.equal(stampCommand(custom, [30, 30], 0).children[0].rotation, 270)
const opening = store.data!.openings[0]
execute(
  resolveTool('edit_door').prepare({
    target: opening.id,
    host: left.id + '/1',
    along: 2,
    preset: 'single',
    width: 1.05,
    hinge: 'left',
    swing: 'in'
  }).command!
)
assert.equal(store.data!.openings[0].preset, 'custom')
store.selection = [opening.id]
execute(resolveTool('edit_selection').prepare({ property: 'hinge', hinge: 'right' }).command!)
assert.equal(store.data!.openings[0].width, 1.05)
assert.equal(store.data!.openings[0].props.hinge, 'right')
assert.throws(() => resolveTool('retype_room').prepare({ target: left.id, kind: 'outdoor' }))

import { mergeFields } from './domain'
const reshaping = resolveTool('reshape_room')
const saved = JSON.stringify(store.data)
const inserted = reshaping.prepare({ target: left.id, mode: 'insert', index: '0', x: 0.8, y: -0.4 })
assert.equal(inserted.polygon?.length, 5)
assert.equal(JSON.stringify(store.data), saved)
execute(inserted.command!)
const deleted = reshaping.prepare({ target: left.id, mode: 'delete', index: '1' })
assert.deepEqual(deleted.polygon, left.polygon)
execute(deleted.command!)
assert.equal(store.data!.openings[0].id, opening.id)
undo()
undo()
const restored = JSON.parse(saved)
assert(store.data!.project.updatedAt > restored.project.updatedAt)
restored.project.updatedAt = store.data!.project.updatedAt
assert.deepEqual(store.data, restored)
assert.throws(() => reshaping.prepare({ target: left.id, mode: 'move', index: '0', x: 1.2, y: 4 }))
const edge = reshaping.prepare({ target: left.id, mode: 'edge', index: '0', dx: 0, dy: -0.5 })
assert.equal(edge.polygon![0][1], -0.5)
assert.equal(edge.polygon![1][1], -0.5)
const stairsTool = resolveTool('add_stair')
assert.deepEqual(
  mergeFields(stairsTool, { kind: 'straight', steps: 4, left: 'on', right: 'on', width: 1 }, { kind: 'spiral' }),
  { kind: 'spiral', width: 1, right: 'on' }
)
const prefab = mergeFields(resolveTool('edit_door'), {}, { target: opening.id })
assert.equal(prefab.width, 1.05)
assert.equal(prefab.hinge, 'right')
assert.equal(mergeFields(resolveTool('edit_door'), prefab, { preset: 'double' }).width, undefined)
apply('Add furniture', { asset: 'sofa-2', room: 'floor', x: 10, y: 10, rotation: 0 })
apply('Add furniture', { asset: 'pendant', room: 'floor', x: 3, y: 2, rotation: 0 })
store.selection = store.data!.items.map((i) => i.id)
assert.equal(store.selection.length, 2)
const multi = resolveTool('edit_selection')
const shared = multi.fields({})[0].options!
assert(!shared.some((o) => o.value === 'z'))
assert(!shared.some((o) => o.value === 'variant'))
assert.deepEqual(mergeFields(multi, { property: 'scale', scale: 1.1 }, { property: 'rotation' }), {
  property: 'rotation'
})
assert.deepEqual(
  mergeFields(resolveTool('resize_item'), { target: store.selection[0], scale: 1.1 }, { target: store.selection[1] }),
  { target: store.selection[1] }
)
const mixedRotation = multi.prepare({ property: 'rotation', rotation: 30 })
execute(mixedRotation.command!)
assert(store.data!.items.every((i) => i.rotation === 30))
undo()
assert(store.data!.items.every((i) => i.rotation === 0))

const external = addRoom(rectOf([25, 0], [27, 3]), { kind: 'outdoor', name: 'Porch' })
for (const key of ['wallColor', 'ceiling'])
  assert.throws(
    () => resolveTool('room_' + key).prepare({ target: external.id, [key]: key === 'wallColor' ? '#112233' : 'on' }),
    /Outdoor/
  )
const named = store.data!.items[0]
execute(resolveTool('rename_item').prepare({ target: named.id, name: 'Lamp' }).command!)
execute(resolveTool('rename_item').prepare({ target: named.id, name: '' }).command!)
assert.equal(store.data!.items[0].name, null)
assert.throws(() => resolveTool('rename_item').prepare({ target: named.id, name: '' }), /already/)
const move = resolveTool('move_item').prepare({ target: named.id, x: 2, y: 12 })
assert.deepEqual((move.after as { sizeM: number[] }).sizeM, [1.6, 0.9, 0.85])
store.selection = [named.id, opening.id]
assert.throws(() => resolveTool('move_selection').prepare({ dx: 1, dy: 0 }), /host/)
assert.throws(() => resolveTool('cut_selection').prepare({}), /host/)
store.selection = [named.id]
const rotated = resolveTool('rotate_selection').prepare({ rotation: 90, x: 0, y: 0 })
execute(rotated.command!)
assert.deepEqual([store.data!.items[0].x, store.data!.items[0].y], [-10, 10])
undo()

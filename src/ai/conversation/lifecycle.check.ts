import assert from 'node:assert/strict'
import { nextTick, watch } from 'vue'
import { append } from '@/db/conversations'
import { openDb } from '@/db/sqlite'
import { loadProject } from '@/db/repo'
import { createProject, store } from '@/editor/store'
import { addRoom, rectOf } from '@/editor/rooms'
import { execute, updateEntity, undo, redo } from '@/editor/commands'
import { TEMPLATES } from '@/editor/presets'
import { action, type Values } from '../a2ui/protocol'
import { native } from '../features/native/tasks'
import { live } from '../features/floor-planning/liveRoom'
import {
  approval,
  input,
  request,
  config,
  ready,
  messages,
  restoreProvider,
  activeId,
  select,
  navigate,
  proposal,
  respond,
  pendingSwitch,
  stopAndSwitch
} from './session'

process.chdir('public')
const db = await openDb()
const original = globalThis.fetch
let requests = 0
globalThis.fetch = async () => {
  requests++
  throw Error('Unexpected inference')
}
config.model = ''
assert(!ready.value)
const other = createProject('Other')
const fixture = createProject('Contract')
navigate(fixture.id)
const data = store.data!
const room = addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
let approve = false,
  reviews = 0
let interrupt: (() => void) | undefined
const stop = watch(proposal, (value) => {
  if (!value) return
  reviews++
  if (interrupt) return interrupt()
  respond(approve)
  respond(true)
})
async function send(text: string) {
  input.value = text
  await request('send')
}
const task = () => native.value!.task
const raw = (patch: Values) => JSON.stringify(action(native.value!.surface, 'submitDetails', patch))
const submit = (patch: Values) => request('send', raw(patch))
const shapes = '10,0;13,0;13,4;10,4'
type Case = [string, string, Values, Values]
const cases: Case[] = [
  ['Add zone', 'add_zone', { kind: 'grass', width: 3 }, { length: 4, x: 10, y: 0 }],
  ['Set site boundary', 'set_site', {}, { points: shapes }],
  ['Add polygon room', 'polygon_room', { kind: 'office', name: 'Studio' }, { points: shapes }],
  ['Set floor material', 'room_floorMaterial', { target: room.id }, { floorMaterial: 'tile' }],
  ['Add a sofa', 'place_item', { asset: 'sofa-2', room: room.id }, { x: 3, y: 2, rotation: 90 }],
  ['Add wall', 'add_wall', { x: 10, y: 0 }, { x2: 14, y2: 0 }],
  ['Add door', 'add_door', { host: room.id + '/0', preset: 'single' }, { along: 2, hinge: 'left', swing: 'in' }],
  ['Add window', 'add_window', { preset: 'standard' }, { host: room.id + '/0', along: 2 }],
  ['Add stair', 'add_stair', { kind: 'straight' }, { x: 10, y: 1, rotation: 0 }],
  ['Edit floor', 'edit_floor', { height: 3 }, { target: room.floorId }],
  ['Stamp template', 'stamp_template', { template: Object.keys(TEMPLATES)[0], turn: '90' }, { x: 40, y: 40 }],
  ['Select entity', 'select_entity', { target: room.id }, { mode: 'replace' }],
  ['Move selection', 'move_selection', { dx: 1 }, { dy: 0 }],
  ['Change theme', 'theme', {}, { theme: 'dark' }],
  ['Rename project', 'project_name', {}, { name: 'Changed' }],
  ['Edit favorites', 'favorite', { asset: 'sofa-2' }, { mode: 'add' }]
]
try {
  for (const [start, id, first, last] of cases) {
    store.selection = [room.id]
    select()
    const snapshot = () => JSON.stringify([data, store.settings, store.selection])
    const before = snapshot(),
      count = reviews
    await send(start)
    assert.equal(task().operation, id)
    if (Object.keys(first).length) await submit(first)
    const draft = task(),
      thread = activeId.value,
      expired = raw(last)
    select()
    restoreProvider()
    select(thread)
    assert.deepEqual(task(), draft, id)
    config.model = 'alternate'
    assert.deepEqual(task(), draft)
    assert(!ready.value)
    await request('send', expired)
    assert.equal(reviews, count)
    assert.deepEqual(task(), draft)
    await submit(last)
    assert.equal(reviews, count + 1, id + ' ' + messages.value.at(-1)?.body)
    assert.equal(snapshot(), before, id)
    assert(!native.value)
    await send(start)
    await send('Cancel')
    assert(!native.value)
    assert.equal(snapshot(), before, id)
    config.model = ''
    assert(!ready.value)
  }
  console.log('Draft, resume, replace handle, reject and cancel', cases.length)
  // Same approval contract under manual interference, SQL failure and a later successful retry.
  const change = async () => {
    await send('Set floor material')
    await submit({ target: room.id, floorMaterial: 'tile' })
  }
  approve = true
  interrupt = () => execute(updateEntity('rooms', room.id, { name: 'Manual' }))
  await change()
  interrupt = undefined
  assert.equal(data.rooms[0].name, 'Manual')
  assert.equal(data.rooms[0].floorMaterial, 'wood')
  undo()
  db.run("CREATE TRIGGER lifecycle BEFORE UPDATE ON rooms BEGIN SELECT RAISE(ABORT,'fixture'); END")
  try {
    await change()
  } finally {
    db.run('DROP TRIGGER lifecycle')
  }
  assert.equal(messages.value.at(-1)?.kind, 'error')
  assert.deepEqual(loadProject(db, fixture.id), data)
  assert.equal(data.rooms[0].floorMaterial, 'wood')
  await change()
  assert.equal(data.rooms[0].floorMaterial, 'tile')
  undo()
  assert.equal(data.rooms[0].floorMaterial, 'wood')
  redo()
  assert.equal(data.rooms[0].floorMaterial, 'tile')
  await send('Add a bedroom')
  assert(live.value)
  await send('Add a sofa')
  assert(!live.value && native.value)
  await send('Add door')
  assert.equal(task().operation, 'add_door')
  await send('Cancel')
  await send('Add floor')
  const second = store.activeFloorId
  assert.notEqual(second, room.floorId)
  await send('Add a sofa')
  const away = raw({ asset: 'sofa-2', room: 'floor', x: 2, y: 2, rotation: 0 })
  store.activeFloorId = room.floorId
  assert(!native.value)
  await request('send', away)
  assert.equal(data.items.length, 0)
  interrupt = () => {
    navigate(other.id)
    assert(pendingSwitch.value)
    stopAndSwitch()
  }
  await change()
  interrupt = undefined
  await nextTick()
  respond(true)
  assert.equal(store.data?.project.id, other.id)
  assert.equal(loadProject(db, fixture.id)!.rooms[0].floorMaterial, 'tile')
  navigate(fixture.id)
  store.activeFloorId = room.floorId
  assert.equal(requests, 0)
  console.log('Manual edit, SQL rollback and retry, history, switching and isolation passed')
  approve = false
  const checkFacts = async (steps: string[], expected: Values, id: string) => {
    select()
    for (const s of steps) await send(s)
    const actual = native.value?.task
    assert.equal(actual?.operation, id, steps.join(' → '))
    for (const [k, v] of Object.entries(expected)) assert.equal(actual?.values[k], v, steps.join(' → ') + ' ' + k)
  }
  await checkFacts(['Add zone', 'Pool', 'depth 1.5', 'Grass'], { kind: 'grass' }, 'add_zone')
  assert(!('depth' in task().values))
  await checkFacts(['Add wall', 'x 1', 'y 2', 'x2 5'], { x: 1, y: 2, x2: 5 }, 'add_wall')
  await checkFacts(
    ['Add a sofa', '2-seat', 'Put it in Reception', 'List room details'],
    { room: room.id, asset: 'sofa-2' },
    'place_item'
  )
  await checkFacts(
    ['Add a sofa', 'Put that one in Reception', '2-seat'],
    { room: room.id, asset: 'sofa-2' },
    'place_item'
  )
  await submit({ query: '', asset: 'sofa-3' })
  assert.equal(task().values.query, undefined)
  assert.equal(task().values.asset, 'sofa-3')
  assert.equal(task().values.room, room.id)
  await submit({ query: 'bed' })
  assert.equal(task().values.asset, undefined)
  const stale = messages.value.at(-1)!
  append(db, stale, 'assistant', 'Conversation changed')
  await send('2-seat')
  assert.equal(messages.value.at(-1)?.body, 'Conversation changed')
  assert(!native.value)
  await checkFacts(['Add door', 'single', 'wide'], { preset: 'wide' }, 'add_door')
  await checkFacts(['Add stair', 'straight', 'width 1', 'width 1.2'], { kind: 'straight', width: 1.2 }, 'add_stair')
  await checkFacts(['Add zone 3 by 4', 'width 5'], { width: 5, length: 4 }, 'add_zone')
  await checkFacts(
    ['Add window', 'standard', 'never mind', 'Add a sofa', '2-seat', 'at (3,2)', 'I want the 3-seat one.'],
    { asset: 'sofa-3', x: 3, y: 2 },
    'place_item'
  )
  await send('start over')
  assert(!native.value)
  assert.equal(requests, 0)
  // Old callbacks cannot settle a different review, even for an identical command.
  let late: (() => void) | undefined
  interrupt = () => {
    late = approval.value!.approve
    approval.value!.reject()
  }
  await change()
  interrupt = () => {
    const token = approval.value
    late!()
    assert.equal(approval.value, token)
    token!.reject()
  }
  await change()
  interrupt = undefined
  // Provider credentials/config never confer authority on a restored surface.
  await send('Add window')
  await send('standard')
  const expired = raw({ along: 2, host: room.id + '/0' })
  config.provider = 'claude'
  assert.equal(task().values.preset, 'standard')
  assert(!ready.value)
  config.provider = 'lmstudio'
  config.model = ''
  assert(!ready.value)
  await request('send', expired)
  assert.equal(task().values.along, undefined)
  await send('Cancel')
  await send('Add a sofa')
  await submit({ asset: 'sofa-2', room: room.id, variant: 'blue', x: 3, y: 2 })
  await send('I want the 3-seat one.')
  assert.equal(task().values.asset, 'sofa-3')
  assert(!('variant' in task().values))
  assert.equal(task().values.room, room.id)
  assert.equal(task().values.x, 3)
  await send('Cancel')
  await send('Add zone')
  await submit({ kind: 'pool', depth: 1.5, width: 3 })
  await submit({ kind: 'grass', depth: 1.5 })
  assert.equal(task().values.kind, 'pool', 'Hidden fields in a new submission must fail')
  await submit({ kind: 'grass' })
  assert.deepEqual(task().values, { kind: 'grass', width: 3 })
  await send('Cancel')
  approve = true
  await send('Add wall')
  await submit({ x: 8, y: 0, x2: 10, y2: 0 })
  const id = store.data!.walls.at(-1)!.id
  await send('Edit wall')
  await send('the previous one')
  assert.equal(task().values.target, id)
  await send('Cancel')
  // A short reply can name both a current target and a different operation.
  const pool = addRoom(rectOf([16, 0], [20, 5]), { name: 'Pool', kind: 'living' })
  await checkFacts(['Set floor material', 'Pool'], { target: pool.id }, 'room_floorMaterial')
  await send('Reception')
  assert.equal(task().values.target, room.id)
  await send('Cancel')
  addRoom(rectOf([23, 0], [27, 5]), { name: 'pool', kind: 'living' })
  await checkFacts(['Set floor material', 'Pool'], {}, 'room_floorMaterial')
  assert.equal(task().values.target, undefined)
  await send(pool.id)
  assert.equal(task().values.target, pool.id)
  await send('Add pool')
  assert.equal(task().operation, 'add_zone')
  await send('Cancel')
  assert.equal(requests, 0)
} finally {
  stop()
  globalThis.fetch = original
}

import { localPlan, resolveTool } from '../features/native/tasks'
import { mergeFields } from '../features/native/domain'
navigate(fixture.id)
select()
await send('Rename room Reception')
const replacing = send('Forget that, add a window instead.')
await nextTick()
if (proposal.value) respond(false)
await replacing
assert.equal(task().operation, 'add_window')
for (const noun of [
  'tv',
  'ceiling fan',
  'sink',
  'mirror',
  'bbq',
  'oven',
  'vanity',
  'wall art',
  'sconce',
  'ottoman',
  'shrub',
  'fire pit',
  'lounger',
  'tub',
  'refrigerator',
  'range hood',
  'towel rail',
  'bookcase',
  'credenza',
  'stool'
])
  assert.equal(localPlan('Add a ' + noun)?.draft?.operation, 'place_item', noun)
assert.equal(localPlan('Add a bedroom named Lamp'), undefined)
const change = (id: string, previous: Values, patch: Values) => mergeFields(resolveTool(id), previous, patch)
assert.deepEqual(change('place_item', { asset: 'hedge', scale: 2.5, x: 1 }, { asset: 'sofa-2' }), {
  asset: 'sofa-2',
  x: 1
})
assert.equal(change('place_item', { asset: 'pendant', z: 0.5 }, { asset: 'sofa-2' }).z, undefined)
assert.equal(change('place_item', { asset: 'sofa-2', scale: 1.2 }, { asset: 'sofa-3' }).scale, 1.2)
assert.equal(change('add_window', { preset: 'wide', width: 2 }, { preset: 'standard' }).width, undefined)
assert.equal(change('add_window', { host: 'a', along: 2 }, { host: 'b' }).along, undefined)
await send('Set site boundary')
const polygon = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8
  return [Math.cos(a), Math.sin(a)].map((x) => x.toFixed(6)).join(',')
}).join(';')
assert(polygon.length > 160)
const activeSurface = () => native.value!
assert(activeSurface().handle.read(raw({ points: polygon })))
assert(!activeSurface().handle.read(raw({ points: '1'.repeat(2049) })))

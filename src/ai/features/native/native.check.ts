import { addRoom, rectOf } from '@/editor/rooms'
import { FLOOR_MATERIALS } from '@/editor/presets'
import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb, useDb, newDatabase } from '@/db/sqlite'
import { addFloor, captureThumbnail, createProject, maybeCaptureThumbnail, openProject, setThumbnailer, store } from '@/editor/store'
import { reviewLocal } from '@/ai/orchestration/local'
import { loadProject, exportDb } from '@/db/repo'
import { undo, redo } from '@/editor/commands'
import { ZONE_KINDS } from '@/editor/presets'
import { area } from '@/editor/geometry'
import {
  config,
  ready,
  request,
  proposal,
  respond,
  navigate,
  select,
  input,
  messages,
  activeId,
  cancel
} from '@/ai/conversation/session'
import { addItem } from './furniture'
import { localPlan, native } from './tasks'
import { action } from '@/ai/a2ui/protocol'
process.chdir('public')
await openDb()
config.model = ''
assert(!ready.value)
const original = globalThis.fetch
let calls = 0
globalThis.fetch = async () => {
  calls++
  throw Error('Unexpected inference')
}
const fixture = createProject('Synthetic garden')
navigate(fixture.id)
const plan = store.data!
let accept = false,
  reviews = 0,
  interrupt = false
const stop = watch(proposal, (value) => {
  if (!value) return
  if (store.ui.review?.name.startsWith('Add ') && native.value?.task.operation === 'add_zone')
    assert.equal(store.ui.review.color, ZONE_KINDS[String(native.value.task.values.kind)].color)
  reviews++
  if (interrupt) cancel()
  else respond(accept)
})
async function send(text: string) {
  input.value = text
  await request('send')
  const row = messages.value.at(-1)
  assert.equal(row?.kind, 'assistant', text + ' ' + row?.body)
  return row.body
}
const submit = async (values: Record<string, string | number>) => {
  const raw = JSON.stringify(action(native.value!.surface, 'submitDetails', values))
  await request('send', raw)
  return raw
}
try {
  await send('Add zone')
  await send('Make it a grass area, 12 by 4.5 metres, at X = 0, Y = 8.')
  assert.equal(reviews, 1)
  assert.equal(plan.zones.length, 0)
  reviews = 0
  select()
  await send('Add garden')
  await send('20m * 8m')
  assert.match(await send('Grass'), /160 m²/)
  const thread = activeId.value,
    old = native.value!.surface.id
  select()
  select(thread)
  assert.notEqual(native.value!.surface.id, old)
  const before = JSON.stringify(plan)
  await send('at (0,0)')
  assert.equal(reviews, 1)
  assert.equal(JSON.stringify(plan), before)
  accept = true
  for (const kind of Object.keys(ZONE_KINDS)) {
    select()
    await send('Add ' + kind + ' zone')
    await send('20m * 8m')
    const raw = await submit({ x: 1, y: 2, ...(kind === 'pool' ? { depth: 1.6 } : {}) })
    await request('send', raw)
    assert.equal(plan.zones.length, 1, messages.value.at(-1)?.body ?? kind)
    const zone = plan.zones[0]
    assert.equal(zone.kind, kind)
    if (kind === 'grass') {
      const tree = localPlan('Add a tree to the garden.')!.draft!.values
      assert.equal(tree.room, zone.id)
      assert.throws(() => addItem.prepare({ ...tree, asset: 'tree-s', x: 1, y: 2 }), /outside/)
      const chair = localPlan('Add two sun loungers to the garden.')!.draft!.values
      assert.equal(chair.asset, 'sun-lounger')
      assert.equal(chair.room, zone.id)
      assert.equal(localPlan('Add another tree.')!.draft!.values.query, 'tree')
    }
    assert.equal(area(zone.polygon), 160)
    assert.equal(plan.rooms.length + plan.walls.length, 0)
    undo()
    assert.equal(plan.zones.length, 0)
    redo()
    const db = await newDatabase(exportDb(useDb()))
    assert.deepEqual(loadProject(db, fixture.id)!.zones, [zone])
    db.close()
    undo()
  }
  const points = '0,0;5,0;5,4;0,4'
  await send('Set site boundary')
  await submit({ points: '0,0;5,4;5,0;0,4' })
  assert(!plan.project.site)
  await submit({ points })
  assert.equal(area(plan.project.site!), 20)
  await send('Set site boundary')
  await submit({ points: '-1,-1;9,-1;9,6;-1,6' })
  assert.equal(area(plan.project.site!), 70)
  undo()
  assert.equal(area(plan.project.site!), 20)
  redo()
  assert.equal(area(plan.project.site!), 70)
  undo()
  await send('Clear site boundary')
  assert(!plan.project.site)
  undo()
  assert.equal(area(plan.project.site!), 20)
  await send('Add polygon zone')
  await submit({ points, kind: 'grass' })
  const target = plan.zones[0].id
  await send('Edit zone')
  await submit({ target, kind: 'pool', depth: 2 })
  assert.equal(plan.zones[0].props.depth, 2)
  await send('Reshape zone')
  await submit({ target, points: '0,0;3,0;0,2' })
  assert.equal(area(plan.zones[0].polygon), 3)
  await send('Remove zone')
  await submit({ target })
  assert.equal(plan.zones.length, 0)
  addRoom(rectOf([0, 0], [6, 5]), { kind: 'living', name: 'Reception' })
  assert.equal(localPlan('Change the reception floor material.')?.draft?.values.target, plan.rooms[0].id)
  assert.equal(localPlan('Change the reception floor to tiles.')?.draft?.values.floorMaterial, 'tile')
  for (const material of Object.keys(FLOOR_MATERIALS)) {
    await send('Set floor material for Reception to ' + material)
    assert.equal(plan.rooms[0].floorMaterial, material)
  }
  await send('Set wall color for Reception to #abcdef')
  assert.equal(plan.rooms[0].wallColor, '#abcdef')
  await send('Set ceiling for Reception to off')
  assert.equal(plan.rooms[0].ceiling, false)
  await send('Rename room Reception to Lounge')
  assert.equal(plan.rooms[0].name, 'Lounge')
  undo()
  assert.equal(plan.rooms[0].name, 'Reception')
  interrupt = true
  await assert.rejects(send('Add grass 20 by 8 at (0,0)'), assert.AssertionError)
  assert.equal(messages.value.at(-1)?.kind, 'error')
  assert.equal(plan.zones.length, 0)
  // A non-empty viewport writes thumbnail bytes even during review.
  stop()
  addRoom(rectOf([6, 0], [9, 4]), { name: 'Study' })
  let captures = 0
  setThumbnailer(() => new Uint8Array([++captures]))
  const retained: string[] = []
  for (const text of ['Undo', 'Add grass 12 by 4.5 at (0, 8)']) {
    select()
    const revision = plan.project.updatedAt
    const stopReview = watch(proposal, (preview) => {
      if (!preview) return
      if (text === 'Undo') maybeCaptureThumbnail()
      else captureThumbnail()
      assert.equal(plan.project.updatedAt, revision)
      if (proposal.value === preview) retained.push(text)
      respond(true)
      respond(true)
    })
    input.value = text
    await request('send')
    stopReview()
  }
  assert.equal(captures, 2)
  assert.deepEqual(retained, ['Undo', 'Add grass 12 by 4.5 at (0, 8)'])
  assert.equal(plan.rooms.length, 1)
  assert.equal(plan.zones.length, 1)
  assert.equal(plan.zones[0].kind, 'grass')

  // A change and immediate reversal must still invalidate the original preview.
  const other = createProject('Other scope')
  const ground = store.activeFloorId
  addFloor('above')
  const upper = store.activeFloorId
  assert.notEqual(upper, ground)
  for (const change of [
    () => { addRoom(rectOf([0, 0], [3, 4])); undo() },
    () => { store.activeFloorId = ground; store.activeFloorId = upper },
    () => { openProject(other.id); openProject(fixture.id) }
  ]) {
    let expired = false
    await assert.rejects(reviewLocal(
      () => ({ label: 'Scope check', direct: () => assert.fail('Executed a stale proposal') }),
      {
        approve: async () => {
          change()
          assert(expired)
          return true
        },
        expire: () => { expired = true },
        applied: () => assert.fail('Stale receipt')
      },
      new AbortController().signal
    ), /Design changed/)
  }
  assert.equal(calls, 0)
} finally {
  setThumbnailer(null)
  stop()
  globalThis.fetch = original
}

import { parseFields, numberField } from './domain'
assert.equal(parseFields([numberField('rotation', 'Turn (°)')], {}, 'rotation 90 M'), undefined)
assert.deepEqual(parseFields([numberField('x2', 'End (m)')], {}, 'x2 = −2'), { x2: -2 })

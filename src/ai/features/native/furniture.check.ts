import assert from 'node:assert/strict'
import { watch } from 'vue'
import { CATALOG, search } from '@/catalog'
import { openDb, useDb, newDatabase } from '@/db/sqlite'
import { createProject, store } from '@/editor/store'
import { loadProject, exportDb } from '@/db/repo'
import { undo, redo, execute } from '@/editor/commands'
import { addRoom, rectOf } from '@/editor/rooms'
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
  activeId
} from '@/ai/conversation/session'
import { localPlan, native } from './tasks'
import { action, type Values } from '@/ai/a2ui/protocol'
import { addItem, itemTools } from './furniture'
import { validate } from './domain'
import { floorWalls } from '@/editor/model'
import { itemLimits } from '@/editor/furniture'
import { insideOutline } from '@/editor/geometry'
process.chdir('public')
await openDb()
const other = createProject('Other')
const fixture = createProject('Synthetic')
navigate(fixture.id)
const data = store.data!
const room = addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
config.model = ''
assert(!ready.value)
let accept = false,
  reviews = 0,
  calls = 0
const stop = watch(proposal, (v) => {
  if (v) {
    reviews++
    respond(accept)
  }
})
const fetch = globalThis.fetch
globalThis.fetch = async () => {
  calls++
  throw Error('Unexpected inference')
}
async function send(t: string) {
  input.value = t
  await request('send')
  const last = messages.value.at(-1)!
  assert.equal(last.kind, 'assistant', t + ' · ' + last.body)
}
const form = () => native.value!
try {
  for (const asset of CATALOG) {
    assert.equal(localPlan('Add ' + asset.name)?.draft?.values.asset, asset.id, asset.name)
  }
  await send('Show sofas')
  assert.equal(form().task.operation, 'browse_catalog')
  await send('Cancel')
  await send('I need to add a sofa.')
  const cards = form()
    .tool.fields(form().task.values)
    .find((f) => f.kind === 'cards')!
  assert.deepEqual(
    cards.options!.map((o) => o.value),
    search('sofa').map((i) => i.id)
  )
  const selectAsset = (asset: string) => JSON.stringify(action(form().surface, 'submitDetails', { asset }))
  await request('send', selectAsset('bogus'))
  assert(!form().task.values.asset)
  form().page.ids = ['sofa-2']
  assert(!form().handle.read(selectAsset('sofa-3')))
  assert(
    !form().handle.read(JSON.stringify(action(form().surface, 'submitDetails', { query: 'sink', asset: 'sofa-2' })))
  )
  const raw = selectAsset('sofa-2')
  await request('send', raw)
  await request('send', raw)
  await send('Reception')
  const thread = activeId.value
  select()
  select(thread)
  assert.equal(form().task.values.room, room.id)
  await send('center at X = 3 m, Y = 2 m, rotated 90 degrees')
  assert.equal(reviews, 1)
  assert.equal(data.items.length, 0)
  assert.equal(store.settings.recent.length, 0)
  accept = true
  // Exercise text through the same session as the cards. Only review responses may edit the design.
  await send('I need to add a sofa.')
  await send('I want the 4-seat one.')
  assert.equal(form().task.values.asset, undefined)
  const expired = selectAsset('sofa-3')
  await send('I want the 2-seat one.')
  assert.equal(form().task.values.asset, 'sofa-2')
  await request('send', expired)
  assert.equal(form().task.values.asset, 'sofa-2')
  await send('Put it in the library.')
  assert.equal(form().task.values.room, undefined)
  await send('Put it in the Reception.')
  assert.equal(form().task.values.room, room.id)
  await send('Place it at X = 3cm, Y = 2m, rotated 90 degrees.')
  assert.equal(form().task.values.x, undefined)
  assert.equal(form().task.values.room, room.id)
  const beforePlacement = reviews
  await send('Place it at X = 3m, Y = 2m, rotated 90 degrees.')
  assert.equal(reviews, beforePlacement + 1)
  assert.equal(data.items.length, 1)
  const sofa = () => data.items[0]
  const id = sofa().id
  assert.deepEqual([sofa().catalogId, sofa().x, sofa().y, sofa().rotation], ['sofa-2', 3, 2, 90])
  await send('Rotate the sofa another 90 degrees.')
  assert.equal(sofa().rotation, 180)
  await send('Move the sofa 1 metre to the left.')
  assert.deepEqual([sofa().x, sofa().y], [2, 2])
  await send('Increase its size by 20%.')
  assert.deepEqual(sofa().scale, [1.2, 1.2, 1.2])
  assert.match(messages.value.at(-2)!.body, /1\.92 × 1\.08 × 1\.02 m/)
  await send('Change its name to My Sofa.')
  assert.deepEqual([sofa().id, sofa().catalogId, sofa().name], [id, 'sofa-2', 'My Sofa'])
  assert.equal(reviews, beforePlacement + 5)
  const lastApplied = messages.value.at(-1)!
  const resize = (text: string) => localPlan(text, lastApplied)
  assert.equal(resize('Decrease its size by 25%.')?.draft?.values.scale, 0.9)
  assert.match(resize('Increase its size by 200%.')!.answer!, /scale/)
  assert.equal(resize('Move it by 0.5 m right.')?.draft?.values.x, 2.5)
  assert.equal(resize('Rotate it to 45°.')?.draft?.values.rotation, 45)
  assert.equal(localPlan('Increase its size by 20%.')?.draft?.values.target, undefined)
  accept = false
  const snapshot = JSON.stringify(data)
  await send('Remove My Sofa.')
  assert.equal(JSON.stringify(data), snapshot)
  assert.equal(reviews, beforePlacement + 6)
  accept = true
  await send('Remove My Sofa.')
  assert.equal(data.items.length, 0)
  undo()
  assert.equal(sofa().id, id)
  assert.equal(resize('Increase its size by 20%.')?.draft?.values.target, undefined)
  redo()
  assert.equal(data.items.length, 0)
  assert.equal(calls, 0)
  for (const x of [3, 4]) {
    await send('Add a sofa')
    await request(
      'send',
      JSON.stringify(action(form().surface, 'submitDetails', { asset: 'sofa-2', room: room.id, x, y: 2, rotation: 90 }))
    )
  }
  assert.equal(data.items.length, 2)
  const [a, b] = data.items
  const pristine = JSON.stringify(b)
  const beforeAmbiguity = reviews
  await send('Rotate the sofa another 90 degrees.')
  assert.equal(form().task.values.target, undefined)
  assert.equal(reviews, beforeAmbiguity)
  await send('Cancel')
  const duplicate = addRoom(rectOf([6, 0], [10, 5]), { name: 'reception', kind: 'living' })
  assert(duplicate)
  await send('Add a sofa')
  await send('I want the 3-seat one.')
  assert.equal(form().task.values.asset, 'sofa-3')
  await send('Put it in the Reception.')
  assert.equal(form().task.values.room, undefined)
  assert.equal(reviews, beforeAmbiguity)
  await send('Cancel')
  undo()
  for (const [verb, patch] of Object.entries({
    move: { x: 1, y: 2 },
    rotate: { rotation: 180 },
    resize: { scale: 1.1 },
    rename: { name: 'Chair' },
    elevate: { z: 0.1 },
    recolor: { variant: 'blue' },
    remove: {}
  })) {
    await send(verb + ' furniture')
    const old = JSON.stringify(data.items.find((i) => i.id === a.id))
    const n: number = reviews
    await request(
      'send',
      JSON.stringify(
        action(form().surface, 'submitDetails', { target: a.id, ...(patch as Record<string, string | number>) })
      )
    )
    assert.equal(reviews, n + 1, verb)
    assert.equal(JSON.stringify(data.items.find((i) => i.id === b.id)), pristine)
    assert.notEqual(JSON.stringify(data.items.find((i) => i.id === a.id)), old)
    undo()
    assert.equal(JSON.stringify(data.items.find((i) => i.id === a.id)), old)
    redo()
  }
  const db = await newDatabase(exportDb(useDb()))
  assert.deepEqual(loadProject(db, fixture.id)!.items, [b])
  assert.equal(loadProject(db, other.id)!.items.length, 0)
  db.close()
  assert.equal(calls, 0)
  assert(
    !insideOutline(rectOf([1, 1], [5, 4]), [
      [0, 0],
      [6, 0],
      [6, 5],
      [4, 5],
      [4, 2],
      [2, 2],
      [2, 5],
      [0, 5]
    ])
  )
  const wall = floorWalls(data, room.floorId, store.settings)[0]
  let variants = 0
  for (const def of CATALOG) {
    const wallItem = def.placement === 'wall'
    const values = {
      asset: def.id,
      room: 'floor',
      x: (wall.a[0] + wall.b[0]) / 2 + 0.1,
      y: (wall.a[1] + wall.b[1]) / 2 + 0.1,
      ...(wallItem ? { mount: wall.key } : { rotation: 90 })
    }
    const scope = { floor: room.floorId, project: fixture.id, revision: data.project.updatedAt }
    assert.throws(() =>
      validate(addItem, { ...scope, operation: addItem.id, values: { ...values, scale: itemLimits(def).max + 1 } })
    )
    for (const variant of [undefined, ...(def.variants ?? [])]) {
      const patch = variant ? { ...values, variant: variant.id } : values
      assert.deepEqual(
        validate(addItem, { ...scope, revision: data.project.updatedAt, operation: addItem.id, values: patch }),
        []
      )
      const effect = addItem.prepare(patch)
      execute(effect.command!)
      const item = data.items.at(-1)!
      assert.equal(item.catalogId, def.id)
      assert.equal(item.variant, variant?.id ?? null)
      if (variant) variants++
      for (const tool of itemTools.slice(2)) {
        const v = { target: item.id }
        const fields = tool.fields(v)
        if (tool.id === 'recolor_item' && !def.variants?.length) continue
        const edit: Values = {
          ...v,
          ...Object.fromEntries(
            fields
              .slice(1)
              .map((f) => [
                f.key,
                f.options?.[0].value ?? (f.kind === 'text' ? 'Test' : f.key === 'scale' ? itemLimits(def).min : 0)
              ])
          )
        }
        assert.deepEqual(
          validate(tool, { ...scope, revision: data.project.updatedAt, operation: tool.id, values: edit }),
          []
        )
        const same =
          (tool.id === 'rotate_item' && item.rotation === edit.rotation) ||
          (tool.id === 'elevate_item' && item.z === edit.z) ||
          (tool.id === 'recolor_item' && item.variant === edit.variant) ||
          (tool.id === 'resize_item' && item.scale.every((k) => k === edit.scale)) ||
          (tool.id === 'move_item' && item.x === edit.x && item.y === edit.y)
        if (same) {
          assert.throws(() => tool.prepare(edit), /already/)
          continue
        }
        execute(tool.prepare(edit).command!)
        undo()
        assert.deepEqual(
          data.items.find((i) => i.id === item.id),
          item
        )
      }
      undo()
      assert.equal(data.items.length, 1)
    }
  }
  console.log('Catalog definitions', CATALOG.length, 'variants', variants)
} finally {
  stop()
  globalThis.fetch = fetch
}

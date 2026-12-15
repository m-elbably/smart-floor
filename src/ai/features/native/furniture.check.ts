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
import { inspect } from './readers'
import { editorIntent } from './intent'
import { mergeFields, validate } from './domain'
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
  // Check every mounting type and category with a real room clause.
  for (const asset of CATALOG) {
    const v = localPlan('Add ' + asset.name + ' to the Reception.')?.draft?.values
    assert(v && v.asset === asset.id && v.room === room.id, asset.name)
    assert.equal(v.scale, 1)
    assert.equal(v.z, 0)
    assert.equal(v.rotation, asset.placement === 'wall' ? undefined : 0)
    const fields = addItem.fields(v)
    assert.equal(
      fields.some((f) => f.key === 'mount'),
      asset.placement === 'wall'
    )
    assert.equal(
      fields.some((f) => f.label === 'Ceiling gap (m)'),
      asset.placement === 'ceiling'
    )
  }
  const bed = localPlan('Add a bed to Reception.')!.draft!.values
  const beds = addItem.fields(bed).find((f) => f.kind === 'cards')!.options!
  assert(beds.length >= 4 && beds.every((o) => o.value.startsWith('bed-')))
  for (const input of ['عايز أضيف زرعة في الريسبشن', 'ضع نبات في Reception']) {
    const result = editorIntent(input).resolve({ operation: 'place_item' })
    assert('local' in result && result.local.draft)
    const v = result.local.draft.values
    assert.equal(v.room, room.id)
    assert.equal(v.asset, undefined)
    const options = addItem.fields(v).find((f) => f.kind === 'cards')!.options!
    assert(options.length > 1 && options.every((o) => o.value === 'plant' || o.value.startsWith('plant-')))
  }
  const lamp = 'Add a floor lamp to the reception.'
  await send(lamp)
  const values = form().task.values
  assert.equal(values.query, 'floor lamp')
  assert.equal(values.asset, 'floor-lamp')
  assert.equal(values.room, room.id)
  assert.deepEqual(
    addItem
      .fields(values)
      .find((f) => f.kind === 'cards')!
      .options!.map((o) => o.value),
    ['floor-lamp']
  )
  assert.equal(reviews, 0)
  await send('Cancel')
  const targets = ['Bedroom 1', 'Bedroom 2', 'Kitchen', 'Garden'].map((name, i) =>
    addRoom(rectOf([10 * i + 10, 0], [10 * i + 15, 5]), { name, kind: name === 'Garden' ? 'outdoor' : 'generic' })
  )
  const examples = [
    [lamp, 'floor-lamp', room.id],
    ['Add a TV unit to the reception.', 'tv-unit', room.id],
    ['Put a double bed in Bedroom 1.', 'bed-double', targets[0].id],
    ['Add a bedside table to Bedroom 2.', 'nightstand', targets[1].id]
  ] as const
  for (const [input, asset, target] of examples) {
    const semantic = editorIntent(input).resolve({ operation: 'place_item' })
    assert('local' in semantic)
    for (const draft of [semantic.local.draft, localPlan(input)?.draft]) {
      assert.equal(draft?.values.asset, asset)
      assert.equal(draft?.values.room, target)
    }
  }
  for (const [input, query, target] of [
    ['Add a refrigerator to the kitchen.', 'refrigerator', targets[2].id],
    ['Add a bathroom sink.', 'bathroom sink', undefined],
    ['Add a tree to the garden.', 'tree', targets[3].id]
  ] as const) {
    const v = localPlan(input)!.draft!.values
    assert.equal(v.query, query)
    assert.equal(v.room, target)
    assert.equal(v.asset, undefined)
    const opts = addItem.fields(v).find((f) => f.kind === 'cards')!.options!
    assert(opts.length > 1 && opts.length < CATALOG.length)
    if (query === 'bathroom sink') assert.deepEqual(opts.map((o) => o.value).sort(), ['basin', 'double-vanity'])
  }
  const tv = localPlan(examples[1][0])!.draft!.values
  const wallOptions = addItem.fields(tv).find((f) => f.key === 'mount')!.options!
  assert.equal(wallOptions.length, 4)
  assert(wallOptions.every((o) => !o.label.includes(o.value) && o.label.includes('Exterior wall')))
  const mounted = { ...tv, mount: wallOptions[0].value, x: 1, y: 0.1 }
  const changes: Values[] = [
    { room: 'floor' },
    { mount: wallOptions[1].value },
    { asset: 'floor-lamp', query: 'floor lamp' }
  ]
  for (const patch of changes) {
    const changed = mergeFields(addItem, mounted, patch)
    assert.equal(changed.mount, patch.mount)
    assert.equal(changed.x, undefined)
    assert.equal(changed.y, undefined)
  }
  const exact = localPlan('Add a floor lamp in Reception at (3, 2) rotated 45 degrees.')!
  assert.equal(exact.state, 'review')
  assert.equal(exact.draft?.values.rotation, 45)
  assert.equal(data.items.length, 0)
  await send('Add a refrigerator to the kitchen.')
  await send('French Door Refrigerator')
  assert.equal(form().task.values.asset, 'fridge-double')
  assert.equal(form().task.values.room, targets[2].id)
  await send('Cancel')
  const duplicateRoom = { ...targets[0], name: 'Reception' }
  data.rooms.push({ ...duplicateRoom, id: crypto.randomUUID() })
  assert.equal(localPlan(lamp)?.draft?.values.room, undefined)
  data.rooms.pop()
  for (const _ of targets) undo()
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
  assert.equal(localPlan('Change the color of the reception sofa.')?.draft?.values.target, id)
  assert.deepEqual(localPlan('Rename the reception sofa to New Sofa.')?.draft?.values, { target: id, name: 'New Sofa' })
  const lastApplied = messages.value.at(-1)!
  const resize = (text: string) => localPlan(text, lastApplied)
  assert.equal(resize('Move My Sofa by 0.5 metres along the X axis.')?.draft?.values.x, 2.5)
  assert.equal(resize('Increase its size by 10 percent.')?.draft?.values.scale, 1.32)
  assert.throws(() => itemTools.find((t) => t.id === 'move_item')!.prepare({ target: id, x: 5.9, y: 2 }), /outside/)
  const inventory = inspect('What furniture is currently in the reception?')
  assert.match(inventory!, /My Sofa/)
  assert.doesNotMatch(inspect('List furniture in Unknown')!, /My Sofa/)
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
  // At y=0.9 the unscaled sofa would fit at 45°, but this 1.2× instance overhangs.
  const move = itemTools.find((t) => t.id === 'move_item')!
  const rotate = itemTools.find((t) => t.id === 'rotate_item')!
  execute(move.prepare({ target: id, x: 2, y: 0.9 }).command!)
  const nearWall = JSON.stringify(data)
  for (const rotation of [45, 90]) {
    assert.throws(() => rotate.prepare({ target: id, rotation }), /outside/)
  }
  await send('Rotate My Sofa to 0 degrees.')
  assert.equal(reviews, beforePlacement + 7)
  assert.equal(JSON.stringify(data), nearWall, 'Rejected rotation changed the design')
  undo()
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
      const priorRecent = store.settings.recent.slice()
      effect.onSuccess!()
      assert.deepEqual(store.settings.recent, [def.id, ...priorRecent.filter((id) => id !== def.id)].slice(0, 8))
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
  assert.equal(store.settings.recent.length, 8)
  assert.deepEqual(
    store.settings.recent,
    CATALOG.slice(-8)
      .reverse()
      .map((d) => d.id)
  )
  console.log('Catalog definitions', CATALOG.length, 'variants', variants)
} finally {
  stop()
  globalThis.fetch = fetch
}

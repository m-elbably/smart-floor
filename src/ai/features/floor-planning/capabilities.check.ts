import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { addFloor, createProject, store } from '@/editor/store'
import { addRoom, rectOf } from '@/editor/rooms'
import { floorWalls } from '@/editor/model'
import { undo, redo } from '@/editor/commands'
import { ROOM_KINDS, ZONE_KINDS } from '@/editor/presets'
import { CATALOG } from '@/catalog/manifest'
import { action } from '@/ai/a2ui/protocol'
import { activeId, config, input, messages, navigate, proposal, ready, request, respond, select, submitSurface } from '@/ai/conversation/session'
import { live, warning } from './liveRoom'
import { manualGuide, outdoorNames, roomLabels } from './capabilities'
import { restoredTask, updateTask } from './roomTask'

process.chdir('public')
await openDb()
navigate(createProject('Synthetic fixture').id)
addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
const plan = store.data!
const initial = JSON.stringify(plan)
const walls = () => floorWalls(plan, store.activeFloorId, store.settings)
const originalWalls = walls().length
config.model = 'fixture'
ready.value = true
const original = globalThis.fetch
let accept = false
const previews: string[] = []
const calls: string[] = []
const stop = watch(proposal, text => {
  if (!text) return
  previews.push(text)
  respond(accept)
})
globalThis.fetch = async (_, init) => {
  const body = JSON.parse(String(init!.body))
  if (!body.tools) return Response.json({ choices: [{ message: { role: 'assistant', content: 'Done' } }] })
  const brief = body.messages.at(-1).content.split('Confirmed room brief (metres): ')[1]?.split('\n')[0]
  calls.push(JSON.stringify(body))
  const fn = { name: 'add_rectangular_room', arguments: brief ?? '{}' }
  return Response.json({ choices: [{ message: { role: 'assistant', tool_calls: [{ id: 'one', type: 'function', function: fn }] } }] })
}
const last = () => messages.value.at(-1)!
const task = () => restoredTask(last())
const form = () => live.value!.surface
const send = async (text: string) => {
  input.value = text
  await request('send')
  assert.equal(last().kind, 'assistant', text)
  return last().body
}
function reviewed(expected: object) {
  assert.equal(calls.length, 1)
  assert.equal(previews.length, 1)
  const { messages, tools } = JSON.parse(calls.pop()!)
  assert.match(messages[0].content, /separately using local forms/)
  assert.deepEqual(tools.map((t: { function: { name: string } }) => t.function.name), ['get_current_project', 'add_rectangular_room'])
  assert.deepEqual(tools[1].function.parameters.properties.type.enum, ROOM_KINDS)
  assert.deepEqual(JSON.parse(messages.at(-1).content.split('Confirmed room brief (metres): ')[1].split('\n')[0]), expected)
  if (!accept) assert.equal(JSON.stringify(plan), initial)
  return previews.pop()!
}
try {
  for (const kind of ROOM_KINDS) assert.equal(roomLabels.get(kind), kind)
  for (const [alias, type] of roomLabels) {
    const name = alias[0].toUpperCase() + alias.slice(1)
    const brief = { name, type, width: 20, length: 8, x: 6, y: 0 }
    select()
    await send('Add a ' + alias)
    assert.equal(form().component, 'RoomConfiguration')
    assert.deepEqual(form().initial, { name, type })
    const id = live.value!.taskId
    await send('20m * 8m.')
    assert.equal(form().component, 'StartingPoint')
    assert.equal(live.value!.taskId, id)
    assert.equal(calls.length, 0)
    await send('at (6,0)')
    reviewed(brief)
    select()
    await send('Add a ' + alias + ' 20mx8m at (6,0)')
    reviewed(brief)
  }
  for (const alias of outdoorNames) {
    select()
    await send('Add ' + alias + ' 20 by 8 at (6,0)')
    assert.equal(task()?.type, undefined)
    assert.equal(form().component, 'RoomTypePicker')
    assert.deepEqual(live.value!.layout.groups[0].fields[0].options?.map(o => o.value), ['outdoor'])
    assert(!live.value!.layout.catalog.valid({ type: 'grass' }))
  }
  for (const item of CATALOG) assert.match(manualGuide('Add ' + item.name)!, /Furniture/, item.name)
  for (const kind of Object.keys(ZONE_KINDS)) {
    select()
    assert.match(await send('Add a '+kind+' zone'),/Garden zone/)
    assert.match(await send('20m * 8m'),/160 m²/)
    assert(!task() && !live.value)
  }
  select()
  assert.match(await send('Add a garden bench'), /furniture/i)
  // Disconnected users retain the local guide. A connected provider may select the material form.
  select()
  ready.value = false
  assert.match(await send('Add a floor material'), /manual/i)
  assert.match(await send('20m * 8m'), /manual/i)
  assert(!task() && !live.value)
  assert.equal(calls.length, 0)
  ready.value = true
  select()
  assert.match(await send('Add a floor material'), /No confirmed room brief/)
  const offered = JSON.parse(calls.pop()!).tools
  assert(offered.some((t: {function: {name: string}}) => t.function.name === 'choose_editor_action'))
  assert(!task() && !live.value && !previews.length)
  select()
  await send('20 * 8 m')
  await send('Add a garden')
  assert.deepEqual(form().initial, { name: 'Garden', width: 20, length: 8 })
  await send('Cancel')
  await send('20 * 8 m')
  await send('Study')
  assert.deepEqual(form().initial, { name: 'Study', type: 'office', width: 20, length: 8 })
  await send('Actually 21 * 9')
  assert.equal(task()?.width, 21)
  await send('Cancel')
  assert(!task())
  assert.equal(updateTask('Add a room named "Garden"').task?.outdoorOnly, undefined)
  assert(!updateTask('Add a kitchen or bedroom 3 by 4').task)

  select()
  await send('Add garden.')
  const id = live.value!.taskId
  assert.equal(form().component, 'RoomConfiguration')
  assert.deepEqual(form().initial, { name: 'Garden' })
  assert.match(await send('20m * 8m.'), /160 m²/)
  assert.doesNotMatch(await send('It is garden!'), /\?/)
  const thread = activeId.value
  select()
  assert(!live.value)
  select(thread)
  config.model = 'another'
  ready.value = true
  assert.equal(live.value!.taskId, id)
  assert.deepEqual(form().initial, { name: 'Garden', width: 20, length: 8 })
  const known = task()
  for (const invalid of ['20m ** 8m', '20 * 8 * 2', '20m * 8m + 2', '20m * 8cm', '20 * 8 yard',
    'cm: 20 * 8', '20 * - 8', '20 * −8', '20m * 8e2', '20m * 8.5.2', '20m * 8 inches']) {
    await send(invalid)
    assert.deepEqual(task(), known, invalid)
  }
  await send('Add a bedroom instead')
  assert.deepEqual(task(), known)
  await submitSurface(JSON.stringify(action(form(), 'submitRoom', { type: 'generic' })))
  assert(warning.value)
  assert.deepEqual(task(), known)
  await send('Grass')
  assert.match(last().body, /Garden zone.*20 × 8 m/)
  assert(!task())
  assert.equal(calls.length + previews.length, 0)
  assert.equal(JSON.stringify(plan), initial)

  select()
  await send('Add garden.')
  await send('20m * 8m')
  const event = JSON.stringify(action(form(), 'submitRoom', { type: 'outdoor' }))
  await submitSurface(event)
  assert.equal(form().component, 'StartingPoint')
  assert.equal(calls.length, 0)
  assert.equal(JSON.stringify(plan), initial)
  accept = true
  await send('at (6,0)')
  assert.match(reviewed({ name: 'Garden', type: 'outdoor', width: 20, length: 8, x: 6, y: 0 }), /no walls or ceiling/)
  await submitSurface(event)
  assert.equal(plan.rooms.length, 2)
  assert.equal(plan.zones.length, 0)
  const garden = plan.rooms[1]
  assert.equal(garden.kind, 'outdoor')
  assert.equal(garden.floorMaterial, 'wood')
  assert.equal(garden.ceiling, false)
  assert.equal(walls().length, originalWalls)
  undo()
  assert.equal(plan.rooms.length, 1)
  redo()
  assert.equal(plan.rooms[1].id, garden.id)
  assert.equal(walls().length, originalWalls)

  const ground = store.activeFloorId
  addFloor('above')
  const upper = store.activeFloorId
  assert.notEqual(upper, ground)
  assert(plan.rooms.some(r => r.floorId === ground))
  assert(!plan.rooms.some(r => r.floorId === upper))
  select()
  await send('Add a bedroom')
  assert.equal(form().component, 'DimensionInput')
  const bedroom = { name: 'Bedroom', type: 'bedroom', width: 4, length: 3 }
  await submitSurface(JSON.stringify(action(form(), 'submitRoom', bedroom)))
  assert.match(reviewed(bedroom), /Start at \(0, 0\) m — default origin/)
  assert.deepEqual(plan.rooms.filter(r => r.floorId === upper).map(r => r.polygon), [rectOf([0, 0], [4, 3])])
  select()
  await send('Add a kitchen 4 by 3')
  assert.equal(form().component, 'StartingPoint')
  assert.equal(calls.length + previews.length, 0)
} finally {
  stop()
  globalThis.fetch = original
}

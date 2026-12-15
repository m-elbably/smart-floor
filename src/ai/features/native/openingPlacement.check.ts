import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { createProject, store, addFloor } from '@/editor/store'
import { addRoom, rectOf } from '@/editor/rooms'
import { addEntity, execute, undo, redo } from '@/editor/commands'
import { makeWall } from '@/editor/construction'
import { DOOR_PRESETS, WINDOW_PRESETS } from '@/editor/presets'
import { action, type Values } from '@/ai/a2ui/protocol'
import { activeId, input, navigate, proposal, request, respond, select } from '@/ai/conversation/session'
import { native, resolveTool } from './tasks'
import { editorIntent } from './intent'
import { midpoint, openingCandidate, selectedPiece, wallChoices } from './openingPlacement'
import { mergeFields } from './domain'

process.chdir('public')
await openDb()
navigate(createProject('Six rooms').id)
const data = store.data!
const bedroom = addRoom(rectOf([0, 0], [4, 3]), { name: 'Bedroom 1', kind: 'bedroom' })
addRoom(rectOf([4, 0], [7, 3]), { name: 'Bathroom', kind: 'bathroom' })
addRoom(rectOf([7, 0], [12, 3]), { name: 'Bedroom 2', kind: 'bedroom' })
const hall = addRoom(rectOf([0, 3], [12, 4.5]), { name: 'Hallway', kind: 'hallway' })
const kitchen = addRoom(rectOf([0, 4.5], [5, 8]), { name: 'Kitchen', kind: 'kitchen' })
const reception = addRoom(rectOf([5, 4.5], [12, 8]), { name: 'Reception', kind: 'living' })
const free = makeWall([15, 0], [15, 6], false)
execute(addEntity('walls', free))
execute(addEntity('walls', makeWall([16, 0], [16, 4], true)))
assert.deepEqual(
  wallChoices('free').map((p) => p.value),
  [free.id]
)
store.selection = [kitchen.id]
const initial = JSON.stringify(data)
const values = () => native.value!.task.values
async function send(text: string) {
  input.value = text
  await request('send')
}
const raw = (patch: Values) => JSON.stringify(action(native.value!.surface, 'submitDetails', patch))
let accept = false
const reviews: NonNullable<typeof store.ui.review>[] = []
const stop = watch(proposal, (text) => {
  if (!text) return
  reviews.push(store.ui.review!)
  respond(accept)
})
await send('Add a door to Bedroom 1.')
assert.equal(values().room, bedroom.id)
const tool = resolveTool('add_door')
const options = tool.fields(values()).find((f) => f.key === 'host')!.options!
assert.equal(options.length, 4)
assert(options.every((o) => o.value.startsWith(bedroom.id + '/')))
assert(options.some((o) => o.label.includes('Exterior wall · bottom · 4 m')))
const shared = options.find((o) => o.label.includes('Facing Hallway'))!
assert(shared)
const semantic = editorIntent('Could we get a door in Bedroom 1?').resolve({ operation: 'add_door' })
assert('local' in semantic && semantic.local.draft?.values.room === bedroom.id)
await send('Use the wall facing the hallway.')
assert.equal(values().host, shared.value)
const physical = selectedPiece(values())!
assert.deepEqual(physical.line, [
  [4, 3],
  [0, 3]
])
const hallSide = wallChoices(hall.id).find((p) => p.neighbor?.id === bedroom.id)!
assert.equal(hallSide.wall.key, physical.wall.key)
assert.equal(midpoint('door', { room: hall.id, host: hallSide.value }), 2)
assert.throws(
  () => openingCandidate('door', { room: hall.id, host: hallSide.value, along: 6, preset: 'single' }),
  /wall piece/
)
await send('Put it in the middle.')
assert.equal(values().along, 2)
await send('Make it 90 centimetres wide.')
assert.equal(values().width, 0.9)
await send('Open it inside the bedroom.')
assert.equal(values().swing, 'in')
await send('Actually, use the other wall.')
assert.equal(values().host, undefined)
assert.equal(values().along, undefined)
assert.equal(values().width, 0.9)
await send('I want a double door.')
assert.equal(values().preset, 'double')
assert.equal(values().swing, 'in')
const changed = mergeFields(tool, { room: bedroom.id, host: shared.value, along: 2, width: 1 }, { room: kitchen.id })
assert.deepEqual(changed, { room: kitchen.id, width: 1 })
const patch = { host: shared.value, along: 2 }
const stale = raw(patch)
const thread = activeId.value
select()
select(thread)
assert.equal(values().room, bedroom.id)
await request('send', stale)
assert.equal(reviews.length, 0)
await request('send', raw(patch))
assert.equal(reviews.at(-1)?.opening?.arcs?.length, 2)
assert.equal(reviews.at(-1)?.opening?.width, DOOR_PRESETS.double.width)
assert.equal(JSON.stringify(data), initial)
await send('Add a double door to the reception.')
assert.equal(values().room, reception.id)
assert.equal(values().preset, 'double')
await send('Cancel')
assert(!native.value)
await send('Add a door to Bedroom 1.')
accept = true
await request('send', raw({ ...patch, preset: 'single', swing: 'in', hinge: 'left' }))
assert.equal(data.openings.length, 1)
assert.deepEqual(data.openings[0].host, { roomId: bedroom.id, edge: 2 })
assert.equal(data.openings[0].height, DOOR_PRESETS.single.height)
undo()
assert.equal(data.openings.length, 0)
redo()
assert.equal(data.openings.length, 1)
assert.throws(() => midpoint('window', { room: hall.id, host: hallSide.value }), /overlap/i)
await send('Add a window to the kitchen.')
assert.equal(values().room, kitchen.id)
const exterior = wallChoices(kitchen.id).find((p) => p.side === 'top')!
const win = { host: exterior.value, preset: 'standard', along: 2.5 }
accept = false
await request('send', raw(win))
assert.equal(reviews.at(-1)?.opening?.sill, WINDOW_PRESETS.standard.sill)
assert.equal(reviews.at(-1)?.opening?.height, WINDOW_PRESETS.standard.height)
assert.equal(data.openings.length, 1)
store.selection = [free.id]
await send('Add window')
assert.equal(values().room, 'free')
assert.equal(values().host, free.id)
await send('Cancel')
store.selection = [bedroom.id]
await send('Add window')
assert.equal(values().room, bedroom.id)
await send('Cancel')
addRoom(rectOf([20, 0], [24, 3]), { name: 'bedroom 1' })
await send('Add a door to Bedroom 1.')
assert.equal(values().room, undefined)
assert(!tool.fields(values()).some((f) => f.key === 'host'))
const old = raw({ room: bedroom.id, ...patch, preset: 'single', swing: 'out', hinge: 'left' })
addFloor('above')
await request('send', old)
assert.equal(data.openings.length, 1)
assert.equal(wallChoices(bedroom.id).length, 0)
stop()

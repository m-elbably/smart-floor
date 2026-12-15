import { buildRoom, roomLayout } from './surfaces'
import assert from 'node:assert/strict'
import { openDb } from '@/db/sqlite'
import { createProject, openProject } from '@/editor/store'
import { rectOf, addRoom } from '@/editor/rooms'
import { mergeRoom, missingFields, updateTask } from './roomTask'
process.chdir('public')
await openDb()
openProject(createProject('Fixture').id)
addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
const base = updateTask('Add another room measuring 3.5 by 3.5 metres').task!
assert.deepEqual(missingFields(base), ['type', 'name', 'x', 'y'])
const partial = mergeRoom(base, { name: 'Studio', type: 'living' })
assert.match(partial.answer!, /relative/)
const done = mergeRoom(partial.task, { x: 6, y: 0, width: 0.3 })
assert.equal(done.answer, undefined)
assert.equal(done.task.name, 'Studio')
assert.equal(done.task.length, 3.5)
assert.deepEqual(done.task, updateTask('width 0.3 at (6,0)', partial.task).task)
for (const bad of [
  { x: 0, y: 0 },
  { width: 0.29 },
  { length: Infinity },
  { x: NaN },
  { type: 'admin' },
  { floor: 'alien' },
  { name: ' ' }
])
  assert.throws(() => mergeRoom(partial.task, bad))
assert.match(mergeRoom({ ...partial.task, relative: 'left of Reception' }, { x: 6, y: 0 }).answer!, /shared edge/)

const surface = buildRoom(base)!
const layout = roomLayout(surface, 'Ground Floor', true)
assert.equal(surface.component, 'RoomConfiguration')
assert.equal(layout.groups[2].result!(surface.initial), 'Area · 12.25 m²')
assert.equal(layout.groups[2].result!({ ...surface.initial, width: 4 }), 'Area · 14 m²')
assert.equal(layout.suggest!('type', { type: 'living' }).name, 'Living Room')
assert.equal(buildRoom(partial.task)?.component, 'StartingPoint')
assert.equal(buildRoom(done.task), undefined)
assert.equal(updateTask('(6,0)', partial.task).answer, undefined)

const named = updateTask('Add a room named Study measuring 3 by 4 at (6,0)').task!
const picker = buildRoom(named)!
assert.equal(picker.component, 'RoomTypePicker')
assert.deepEqual(roomLayout(picker, 'Ground Floor', false).suggest!('type', { type: 'office' }), {})
assert.equal(updateTask('Office', named).task?.name, 'Study')

import { run } from './turn'
import { overlaps, rectangle, sharesEdge } from './geometry'
import type { Provider } from '@/ai/providers/provider'
openProject(createProject('Precision').id)
const prompts: string[] = []
const capture: Provider = {
  id: 'lmstudio', model: 'fixture', check: async () => ({ tools: true }),
  async chat(messages) {
    prompts.push(messages.at(-1)!.content)
    return { text: 'No action' }
  }
}
const ask = (input: string) => run(capture, 'Add a bedroom ' + input, {
  history: [], approve: async () => assert.fail('Unexpected proposal'), applied: () => assert.fail()
}, new AbortController().signal)
for (const [input, expected] of [
  ['.5 by 4 m', { width: .5 }], ['3.5 by 4 m', { width: 3.5 }], ['0.3 by 4', { width: .3 }],
  ['3 by 4 at (-.5,2)', { width: 3, x: -.5, y: 2 }],
  ['3x4 at X=-.25 and Y=.5', { width: 3, x: -.25, y: .5 }]
] as const) {
  await ask(input)
  assert.equal(prompts.length, 1)
  assert.deepEqual(JSON.parse(prompts.pop()!.split('brief (metres): ')[1].split('\n')[0]),
    { name: 'Bedroom', type: 'bedroom', length: 4, ...expected })
}
for (const input of ['3,5 by 4 m', '1e2 by 4', '3 by 4e2', '3 by 4 at X=1e2 Y=2', '3 by 4 at (1,)',
  '3 by 4 at X=4', '3 by 4 at X=no Y=4', '3 by 4 at (bad)', '3 by 4 at 6,0', '3 by 4 at X=3,5 Y=2',
  '3 by 4 at X=2 Y=3.5.1', '3 by 4 at X=1 X=2 Y=3', '3 by 4 at', '3 by 4 at (1,2,3)', '0.29 by 4', '−.5 by 4',
  'width 3 and 4 wide length 5', 'width 3,5 length 4', '3 by 4 at X=1e2', '3 by 4 at (1e2,0)']) {
  assert(await ask(input), input)
  assert.equal(prompts.length, 0, input)
}
const decimalLeft = rectangle(0.4, 0, 0.8, 4)
const decimalRight = rectangle(1.2, 0, 3, 4)
assert(!overlaps(decimalLeft, decimalRight) && !overlaps(decimalRight, decimalLeft))
assert.equal(decimalLeft[1][0], 0.4 + 0.8)
for (const origin of [0.4, -0.4, -2]) {
  const end = Number((origin + .8).toFixed(1))
  const a = rectangle(origin, -1, .8, 4)
  const b = rectangle(end, -1, 3, 4)
  assert(!overlaps(a, b) && !overlaps(b, a))
  assert(sharesEdge(a, b) && sharesEdge(b, a))
  assert(!overlaps(a, rectangle(end, 3, 1, 1)))
  assert(overlaps(a, rectangle(end - 1e-9, -1, 1, 1)))
  assert(overlaps(a, a) && overlaps(a, rectangle(origin + .1, 0, .4, 1)))
}
const concave: [number, number][] = [[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]]
assert(!overlaps(rectangle(1,1,2,2), concave))
assert(overlaps(rectangle(.999999,1,2,2), concave))
for (const x of [NaN, Infinity, 1e30]) assert.throws(() => rectangle(x,0,1,1))

import { restoredTask } from './roomTask'
import { rooms } from './surfaces'
import type { Entry } from '@/db/conversations'
const fresh = updateTask('Add another room 3 by 4').task!
const restore = (name: string) => restoredTask({
  kind: 'assistant', details: JSON.stringify({ v: 1, roomTask: { ...fresh, name } })
} as Entry)
const checkName = layout.groups.flatMap(group => group.fields).find(field => field.key === 'name')!.validate!
for (const name of ['A\u202eB', 'A\u2066B', 'A\u0001B', 'A\u007fB', 'A\u0085B', 'a'.repeat(161)]) {
  assert(!rooms.valid({ name }))
  assert(checkName(name))
  assert(!restore(name))
  assert.throws(() => mergeRoom(fresh, { name, type: 'living' }), /name/)
  assert(!updateTask('Add a bedroom named ' + name + ' measuring 3 by 4').task)
}
const arabic = 'غرفة النوم'
assert(!checkName(arabic))
assert(rooms.valid({ name: arabic }))
assert.equal(restore(arabic)?.name, arabic)
assert.equal(updateTask('Add a bedroom named ' + arabic + ' measuring 3 by 4').task?.name, arabic)
assert.equal(mergeRoom(fresh, { name: arabic, type: 'bedroom' }).task.name, arabic)

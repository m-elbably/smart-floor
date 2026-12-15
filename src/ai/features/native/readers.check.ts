import assert from 'node:assert/strict'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, store } from '@/editor/store'
import { CATALOG } from '@/catalog'
import { inspect } from './readers'
import { addRoom, rectOf } from '@/editor/rooms'
process.chdir('public')
await openDb()
assert(!inspect('list catalog'))
openProject(createProject('Fixture').id)
const room = addRoom(rectOf([0, 0], [6, 5]), { name: 'Guest', kind: 'bedroom' })
assert(inspect('show room details')?.includes(room.id))
assert(inspect('list walls')?.includes(room.id))
assert(inspect('show summary')?.includes('30 m²'))
for (const k of [
  'zones',
  'stairs',
  'doors',
  'windows',
  'selection',
  'templates',
  'site',
  'fences',
  'openings',
  'materials',
  'quantities',
  'floor details',
  'items'
])
  assert(inspect('list ' + k))
const pages = Array.from({ length: Math.ceil(CATALOG.length / 8) }, (_, i) =>
  inspect('list catalog page ' + (i + 1))
).join('\n')
for (const item of CATALOG) assert(pages.includes(' · ' + item.id + ' · '))
assert(!inspect('list catalog page -1'))
assert(!inspect('list furniture then delete'))
openProject(createProject('Empty').id)
assert(!inspect('list room details')?.includes(room.id))
assert.equal(store.data!.rooms.length, 0)

import { attachTools, onPointer, onToolKey, setTool, refresh } from '@/editor/tools'
import '@/editor/tools/measure'
import type { Shape } from '@/scene/overlay'
import { formatArea } from '@/editor/units'
import { summary } from '@/editor/summary'
assert.match(inspect('list floor summary')!, /gross 0 m² · room polygons 0 m² · rooms 0/)
addRoom(rectOf([-2, -2], [2, 2]))
addRoom(rectOf([2, -2], [6, 2]))
addRoom(rectOf([-2, 2], [2, 4]), { kind: 'outdoor' })
const totals = summary(store.data!, store.settings)
assert.equal(totals.net, 40)
assert(totals.gross > totals.net)
store.settings.units = 'imperial'
for (const area of [totals.net, totals.gross])
  assert(inspect('list floor summary')!.includes(formatArea(area, 'imperial')))
let shapes: Shape[] = []
let ppm = 50
const detach = attachTools(
  { ppm: () => ppm, pick: () => null } as unknown as Parameters<typeof attachTools>[0],
  {
    set(value: Shape[]) {
      shapes = value
    },
    pulse() {}
  } as unknown as Parameters<typeof attachTools>[1]
)
const labels = () => shapes.flatMap((s) => (s.kind === 'label' ? [s.text] : []))
const before = JSON.stringify(store.data)
store.showDims = false
setTool('measure')
for (ppm of [20, 200]) {
  onPointer('up', {} as MouseEvent, [-2 + 3 / ppm, -2])
  assert.equal(store.snapKind, 'vertex')
  onPointer('up', {} as MouseEvent, [0, -2 + 3 / ppm])
  assert.equal(store.snapKind, 'midpoint')
  assert.deepEqual(labels(), [`6' 6¾" · 0.0°`])
  store.settings.units = 'metric'
  refresh()
  assert.deepEqual(labels(), ['2.00 m · 0.0°'])
  assert(onToolKey({ key: 'Escape' } as KeyboardEvent))
  assert.deepEqual(labels(), [])
  onPointer('up', { altKey: true } as MouseEvent, [-1, -1])
  onPointer('move', { shiftKey: true, altKey: true } as MouseEvent, [2, 0])
  assert.deepEqual(labels(), ['3.16 m · 15.0°'])
  onPointer('up', { altKey: true } as MouseEvent, [-1, -3])
  assert.deepEqual(labels(), ['2.00 m · 270.0°'])
  onToolKey({ key: 'Escape' } as KeyboardEvent)
  store.settings.units = 'imperial'
}
store.showDims = true
refresh()
assert(labels().length)
assert.equal(JSON.stringify(store.data), before)
detach()

// Drive the conversation boundary with an isolated floor and no approval handler that can accept edits.
import * as session from '@/ai/conversation/session'
import { addFloor } from '@/editor/store'
import { history } from '@/editor/commands'
import { cases, fixture } from '@/ai/providers/fixtures'
import { watch } from 'vue'

session.navigate(createProject('Area check').id)
store.settings.units = 'metric'
const dimensions = [
  ['Bedroom 1', 4, 3, 12],
  ['Bathroom', 3, 3, 9],
  ['Bedroom 2', 5, 3, 15],
  ['Hallway', 6, 3, 18],
  ['Kitchen', 3.5, 5, 17.5],
  ['Reception', 7, 3.5, 24.5]
] as const
for (const [i, [name, width, length]] of dimensions.entries())
  addRoom(rectOf([i * 10, 0], [i * 10 + width, length]), { name })
const ground = store.activeFloorId
const report = 'Show me the room areas on this floor.'
const original = globalThis.fetch
let calls = 0
let approvals = 0
const stop = watch(session.proposal, (p) => {
  if (p) {
    approvals++
    session.respond(false)
  }
})
const snapshot = () => JSON.stringify([store.data, store.activeFloorId, store.selection, history])
async function ask(text: string, expectedCalls = 0) {
  session.select()
  const initial = snapshot()
  const start = calls
  session.input.value = text
  await session.request('send')
  assert.equal(session.error.value, '', text)
  assert.equal(calls - start, expectedCalls, text)
  assert.equal(approvals, 0)
  assert.equal(snapshot(), initial)
  assert(!session.messages.value.some((m) => m.kind === 'proposal' || m.kind === 'receipt'))
  const last = session.messages.value.at(-1)!
  assert.equal(last.kind, 'assistant')
  return last.body
}
function checkAreas(body: string) {
  assert.match(body, /Total rooms: 6 · Total nominal room area: 96 m²/)
  for (const [name, , , size] of dimensions) assert(body.includes(name + ' · ' + size + ' m²'), body)
  assert(!body.includes('Upstairs'))
}
try {
  globalThis.fetch = async (_, init) => {
    calls++
    const body = String(init?.body)
    assert(body.includes('list_room_details'))
    assert(!body.includes('Upstairs'))
    return Response.json(
      fixture(cases[0], [{ name: 'choose_editor_action', args: { operation: 'list_room_details' } }])
    )
  }
  session.disconnect()
  addFloor('above')
  assert.match(await ask(report), /Total rooms: 0 · Total nominal room area: 0 m²/)
  addRoom(rectOf([0, 0], [8, 9]), { name: 'Upstairs' })
  assert.doesNotMatch(await ask(report), /Bedroom/)
  store.activeFloorId = ground
  store.selection = [store.data!.rooms[0].id]
  for (const text of [
    report,
    'Show me the total room areas.',
    'List all rooms and their sizes.',
    'اعرض لي مساحة كل غرفة في الدور الحالي'
  ])
    checkAreas(await ask(text))
  assert.match(await ask('How many rooms are on this floor?'), /Total rooms: 6/)
  assert.match(await ask('What is the total room area?'), /Total nominal room area: 96 m²/)
  for (const text of ['How big is the reception?', 'مساحة الريسبشن كام؟']) {
    const reply = await ask(text)
    assert.match(reply, /Reception · 24.5 m²/)
    assert.doesNotMatch(reply, /Kitchen|Upstairs/)
  }
  assert.match(await ask('Show me the size of Bedroom 1.'), /Bedroom 1 · 12 m²/)
  assert.match(await ask('How big is Upstairs?'), /Which room/)
  store.settings.units = 'imperial'
  const imperial = await ask(report)
  for (const size of [96, 12, 24.5]) assert(imperial.includes(formatArea(size, 'imperial')))
  store.settings.units = 'metric'
  Object.assign(session.config, cases[0])
  session.ready.value = true
  checkAreas(await ask('Shw me all room areas.', 1))
  addRoom(rectOf([70, 0], [72, 3]), { name: 'reception' })
  assert.match(await ask('How big is the reception?'), /Which room/)
} finally {
  stop()
  globalThis.fetch = original
}

import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { createProject, store } from '@/editor/store'
import { config, ready, navigate, request, select, input, messages, proposal, respond } from '@/ai/conversation/session'
import { restoredTask } from './roomTask'

process.chdir('public')
await openDb()
navigate(createProject('Measurement checks').id)
config.model = 'fixture'
ready.value = true
const before = JSON.stringify(store.data)
const calls: string[] = []
const previews: string[] = []
const stop = watch(proposal, (text) => {
  if (text) {
    assert.equal(JSON.stringify(store.data), before, text)
    previews.push(text)
    respond(false)
  }
})
const original = globalThis.fetch
globalThis.fetch = async (_, init) => {
  calls.push(String(init!.body))
  const last = JSON.parse(calls.at(-1)!).messages.at(-1).content
  const args = last.split('brief (metres): ')[1]?.split('\n')[0] ?? '{}'
  return Response.json({
    choices: [
      {
        message: {
          role: 'assistant',
          tool_calls: [{ id: 'fixture', type: 'function', function: { name: 'add_rectangular_room', arguments: args } }]
        }
      }
    ]
  })
}
async function send(text: string) {
  input.value = text
  await request('send')
  assert.equal(JSON.stringify(store.data), before, text)
  assert.equal(messages.value.at(-1)?.kind, 'assistant', text)
  return restoredTask(messages.value.at(-1))
}
function localOnly() {
  assert.equal(calls.length, 0)
  assert.equal(previews.length, 0)
  assert(!messages.value.some((e) => e.kind === 'proposal' || e.kind === 'receipt'))
}
function brief(width: number, length: number, point: object = {}) {
  assert.equal(calls.length, 1)
  assert.equal(previews.length, 1)
  const user = JSON.parse(calls.pop()!).messages.at(-1).content
  assert.deepEqual(JSON.parse(user.split('brief (metres): ')[1].split('\n')[0]), {
    name: 'Bedroom',
    type: 'bedroom',
    width,
    length,
    ...point
  })
  return previews.pop()!
}
try {
  for (const [text, name, type, width, length, x, y, area] of [
    ['Add a bedroom named Bedroom 1, 4 by 3 metres, at X = 0, Y = 0.', 'Bedroom 1', 'bedroom', 4, 3, 0, 0, 12],
    ['Add a bedroom named Bedroom 2, 5 by 3 metres, at X = 7, Y = 0.', 'Bedroom 2', 'bedroom', 5, 3, 7, 0, 15],
    ['Add a bedroom named Master Bedroom, 4 by 3 metres, at (0, 0).', 'Master Bedroom', 'bedroom', 4, 3, 0, 0, 12],
    ['Add a kitchen named Kitchen 2026, 3.5 by 4 metres, at X = 2, Y = 5.', 'Kitchen 2026', 'kitchen', 3.5, 4, 2, 5, 14],
    ['Add a bedroom called Suite 12; 4 × 3 at (-1.5, 0).', 'Suite 12', 'bedroom', 4, 3, -1.5, 0, 12]
  ] as const) {
    select()
    await send(text)
    const preview = brief(width, length, { name, type, x, y })
    assert(preview.includes(`Add “${name}” (${type})`), preview)
    assert(preview.includes(`${width} × ${length} m · ${area} m²`), preview)
    assert(preview.includes(`Start at (${x}, ${y}) m,`), preview)
  }
  // Vary both the unit vocabulary and the position of the declaration. The
  // invented unit makes the check independent of any list of known units.
  const unsupported = ['cm', 'Feet', 'furlongs', 'δοκιμή', 'mockunit', '平方尺', 'ft²']
  for (const text of [
    'Feet: add a 10 by 12 bedroom',
    'Add a bedroom, dimensions are feet: 10 by 12',
    'Add a bedroom, dimensions cm: 300 by 400',
    'Add a bedroom named Guest - 2 by 4',
    'Add a bedroom named Guest in feet 10 by 12',
    'Add a bedroom named Guest in feet measuring 3 by 4',
    'Add a bedroom named Guest in feet, 3 by 4',
    'Add a bedroom named Guest cm 300 by 400',
    ...unsupported.flatMap((unit) => [
      unit + ': please add a bedroom 3 by 4',
      'Add a bedroom ' + unit + ' width 3 and length 4',
      'Add a bedroom, dimensions are ' + unit + ': 3 by 4',
      'Add a bedroom named Guest, ' + unit + ': 3 by 4',
      'Add a bedroom named Guest ' + unit + ': 3 by 4',
      'Add a bedroom named Guest in ' + unit + ' measuring 3 by 4',
      'Add a bedroom 3 by 4, ' + unit + ': X=1 Y=2',
      'Add a bedroom 3 by 4 at (1,2), ' + unit
    ]),
    'Add a 10 by 12 bedroom, use feet',
    'Add a bedroom 10 by 12 with units feet',
    'Add a bedroom 300 by 400 please use cm',
    'Use inches, add a bedroom 3 by 4',
    'Add a bedroom 3 by 4 at (1,2) and use yards',
    'Add a bedroom 3 by 4 please furlongs',
    'Add a 3 by 4 bedroom, measurements in feet'
  ]) {
    select()
    assert.equal(await send(text), undefined, text)
    localOnly()
    assert.match(messages.value.at(-1)!.body, /metres/)
  }
  select()
  const prior = await send('Add a bedroom width 3')
  assert.equal(prior?.width, 3)
  for (const correction of [
    'cm: length 400',
    ...unsupported.flatMap((unit) => [unit + ': length 400', 'width 6, ' + unit + ': length 400']),
    'length 4 and use feet',
    'use feet',
    'units: cm',
    'length 4 with units in inches'
  ]) {
    assert.deepEqual(await send(correction), prior)
    localOnly()
    assert.match(messages.value.at(-1)!.body, /metres/)
  }
  await send('length 4 in metres')
  brief(3, 4)
  for (const text of [
    'Please add a 3 by 4 bedroom, please.',
    'Add a bedroom 3 by 4, please use metres.',
    'Metres: add a bedroom 3 by 4',
    'Add a bedroom, dimensions are metres: 3 by 4',
    'Add a bedroom named Guest measuring 3 by 4 in metres',
    'Add a 3 by 4 bedroom named Guest'
  ]) {
    select()
    await send(text)
    brief(3, 4, text.includes('Guest') ? { name: 'Guest' } : {})
  }
  for (const [name, expected] of [
    ['Bedroom 2 measuring', 'Bedroom 2'],
    ['“Guest Suite” measuring', 'Guest Suite'],
    ['Guest Suite,', 'Guest Suite'],
    ['Guest in metres', 'Guest'],
    ['Guest Room', 'Guest Room'],
    ['"Room in Blue"', 'Room in Blue']
  ]) {
    select()
    await send('Add a bedroom named ' + name + ' 3 by 4 metres')
    brief(3, 4, { name: expected })
  }
  for (const invalid of [
    'width 3 x 4',
    'length 4 x 3',
    '3 wide x 4',
    '0x10',
    '0Xff',
    'named Guest - 2, 4 by 3',
    'named Bedroom 3,5 by 4',
    'named Bedroom 1 4 by 3',
    'named Bedroom 1, 4 by 3 feet',
    'named Bedroom 1, 4 by 3 at X=0 X=2 Y=0',
    'named Guest cm room 300 by 400',
    'named Guest feet bedroom 10 by 12',
    'x=1 y=2+3 by 4',
    'x=1+2x5',
    'x=1 y=2−.5*4',
    ...['+', '-', '−'].flatMap((sign) => ['width 3' + sign + '4', 'X=2' + sign + '3 by 5', 'y=2m' + sign + '3x4']),
    '- 2 by 5 m',
    '+ 2 by 5',
    '− 2 by 5',
    '2 by - 5',
    '2 by + 5',
    '3 by 4 yards',
    '3 by 4 in',
    '3 by 4 furlongs',
    '3 by 4ft',
    '3 feet by 4 m',
    '3 m by 4 mm',
    '3 by 4″',
    '3 by 4 m²',
    '3,5 by 4 m',
    '3 by 4,5',
    '3e2 by 4',
    '3 by 4e-1',
    '3 by 4 at X=1e2 Y=2',
    '3 by 4 at (- 1,2)',
    '3 by 4 at (1,2) feet',
    '3 by 4 at (+.5,)',
    '3 by 4 at X=− 1 Y=0',
    '3 by 4 at X=1 Y=2 inches',
    '3 by 4 at X=1 Y=',
    '3 by 4 at 1,2',
    '3 by 4 at (1,2,3)',
    '3 by 4 at X=1 X=2 Y=3',
    '3 by 4 at (1,2) X=3',
    '3 by 4 at',
    '3 by 4 position unknown',
    '3 by 4.5.6',
    '3 by 4/5',
    '3 by 4 in yards',
    '3 by 4, in yards',
    '3 by 4, yards',
    'yards 3 by 4',
    '. 5 by 4',
    '3 by 4, X=bad',
    'in yards 3 by 4'
  ]) {
    select()
    assert.equal(await send('Add a bedroom ' + invalid), undefined, invalid)
    localOnly()
    assert.match(messages.value.at(-1)!.body, /metres/)
  }
  for (const size of ['-2 by 5', '−2 by 5', '0.29 by 5']) {
    select()
    assert.equal((await send('Add a bedroom ' + size))?.width, undefined)
    localOnly()
  }
  for (const [text, w, l, point] of [
    ['at (0, 0), 3 by 4', 3, 4, { x: 0, y: 0 }],
    ['.5 by 4 m', 0.5, 4, {}],
    ['3.5 metres × 4 meters', 3.5, 4, {}],
    ['+3x+4', 3, 4, {}],
    ['20m * 8m', 20, 8, {}],
    ['20 * 8 m', 20, 8, {}],
    ['20m x 8m', 20, 8, {}],
    ['20 × 8 metres', 20, 8, {}],
    ['20 by 8 meters', 20, 8, {}],
    ['20mx8m', 20, 8, {}],
    ['20 m by 8 m', 20, 8, {}],
    ['3mx4m', 3, 4, {}],
    ['3 by 4 in metres.', 3, 4, {}],
    ['0.3 metre by 4 meter', 0.3, 4, {}],
    ['3 wide and 4 long', 3, 4, {}],
    ['3 by 4 at (-.5,2)', 3, 4, { x: -0.5, y: 2 }],
    ['width 3 and length 4 at coordinates X=−.5 m and Y=+2 m.', 3, 4, { x: -0.5, y: 2 }]
  ] as const) {
    select()
    await send('Add a bedroom ' + text)
    brief(w, l, point)
  }
  select()
  const known = await send('Add a bedroom width 3 at X=2')
  assert.equal(known?.width, 3)
  assert.equal(known?.x, 2)
  for (const invalid of [
    'width - 2',
    'width -2',
    '3 by 4 yards',
    '4 in',
    'X=2e2',
    'Y=1,5',
    'at (-.5,)',
    'X=+ 1',
    'length 4 feet'
  ]) {
    assert.deepEqual(await send(invalid), known)
    localOnly()
  }
  await send('Width 3.5 metres')
  await send('X=-.5')
  await send('Length 4')
  localOnly()
  await send('2 m')
  brief(3.5, 4, { x: -0.5, y: 2 })
} finally {
  stop()
  globalThis.fetch = original
}

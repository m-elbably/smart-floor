import assert from 'node:assert/strict'
import { nextTick, watch } from 'vue'
import { openDb, useDb } from '@/db/sqlite'
import { createProject, store } from '@/editor/store'
import { addRoom, rectOf } from '@/editor/rooms'
import {
  proposal,
  respond,
  activeId,
  config,
  consent,
  input,
  messages,
  navigate,
  ready,
  request,
  select,
  submitSurface,
  resumable,
  refresh
} from '@/ai/conversation/session'
import { action } from '@/ai/a2ui/protocol'
import { live, warning } from './liveRoom'
process.chdir('public')
await openDb()
const a = createProject('Ground')
navigate(a.id)
addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
let calls = 0
globalThis.fetch = async () => {
  calls++
  throw new Error('unexpected network')
}
config.model = 'local'
ready.value = true
const send = async (s: string) => {
  input.value = s
  await request('send')
}
const form = () => live.value!.surface
const post = (values: Record<string, string | number>) => JSON.stringify(action(form(), 'submitRoom', values))
await send('Add a room measuring 3.5 by 3.5')
const thread = activeId.value
const data = { name: 'Studio', type: 'living' }
const old = post(data)
config.model = 'second'
assert.notEqual(form().id, JSON.parse(old).action.surfaceId)
select()
select(thread)
assert.equal(form().initial.width, 3.5)
navigate(createProject('Other').id)
await submitSurface(old)
assert.equal(messages.value.length, 0)
navigate(a.id, thread)
await submitSurface(old)
assert.equal(form().initial.name, undefined)
await submitSurface(post({ ...data, width: -3 }))
assert(warning.value)
const partial = post(data)
const n = messages.value.length
useDb().run(
  "CREATE TEMP TRIGGER failBrief BEFORE INSERT ON conversationMessages WHEN NEW.kind='assistant' BEGIN SELECT RAISE(ABORT,'simulated failure'); END"
)
await submitSurface(partial)
useDb().run('DROP TRIGGER failBrief')
assert.equal(messages.value.length, n)
await Promise.all([submitSurface(partial), submitSurface(partial)])
assert.equal(messages.value.length, n + 2)
assert.equal(form().component, 'StartingPoint')
assert.equal(form().initial.name, 'Studio')
await submitSurface(post({ x: 6, y: 0, width: 100 }))
assert(warning.value)
const place = post({ x: 6, y: 0 })
config.provider = 'openai'
await nextTick()
config.model = 'mock'
config.key = 'secret-key'
ready.value = true
await submitSurface(place)
assert(!consent.value)
await submitSurface(post({ x: 6, y: 0 }))
assert.match(consent.value!.context, /Studio/)
assert(!JSON.stringify(consent.value).includes('secret-key'))
consent.value = undefined
select()
select(thread)
assert(resumable.value)
await submitSurface(place)
assert.equal(calls, 0)
assert.equal(store.data!.rooms.length, 1)
await send('Add another room 4 by 4')
const stale = post(data)
addRoom(rectOf([-2, 0], [0, 2]))
await submitSurface(stale)
assert(!live.value)
refresh()
assert(!live.value)
assert.equal(calls, 0)
await send('Add a kitchen')
const origin = store.activeFloorId
const before = form().id
store.activeFloorId = 'another-floor'
assert(!live.value)
store.activeFloorId = origin
assert.notEqual(form().id, before)
const cancel = JSON.stringify(action(form(), 'cancelRoom', {}))
await submitSurface(cancel)
assert(!live.value)
assert.match(messages.value.at(-1)!.body, /Cancelled/)
assert.equal(calls, 0)

// Compare user inputs through the same preview, declining every mutation.
config.provider = 'lmstudio'
await nextTick()
config.model = 'fixture'
ready.value = true
let previews = 0
const briefs: unknown[] = []
const stop = watch(proposal, (v) => {
  if (!v) return
  assert.match(v, /3.5 × 3.5 m/)
  assert.match(v, /Start at \(6, 0\)/)
  previews++
  respond(false)
})
globalThis.fetch = async (_, options) => {
  calls++
  const args = JSON.parse(
    JSON.parse(String(options!.body)).messages.at(-1).content.split('Confirmed room brief (metres): ')[1].split('\n')[0]
  )
  briefs.push(args)
  return Response.json({
    choices: [
      {
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [
            { type: 'function', id: 'fixture', function: { name: 'add_rectangular_room', arguments: JSON.stringify(args) } }
          ]
        }
      }
    ]
  })
}
for (const mode of ['text', 'combined', 'form', 'hybrid']) {
  select()
  const before: number = calls
  await send('Add another room measuring 3.5 by 3.5 metres.')
  assert.equal(calls, before)
  if (mode === 'text') {
    await send('Living')
    assert.equal(calls, before)
    await send('(6,0)')
  } else if (mode === 'combined') await send('Living at (6,0)')
  else if (mode === 'hybrid') {
    await submitSurface(post({ name: 'Living', type: 'living' }))
    assert.equal(calls, before)
    await send('(6,0)')
  } else await submitSurface(post({ name: 'Living', type: 'living', x: 6, y: 0 }))
  assert.equal(calls, before + 1)
  assert.equal(messages.value.filter((r) => r.kind === 'user').length, mode === 'text' || mode === 'hybrid' ? 3 : 2)
  assert.equal(store.data!.rooms.length, 2)
}
stop()
assert.equal(previews, 4)
assert.deepEqual(briefs, Array(4).fill({ name: 'Living', type: 'living', width: 3.5, length: 3.5, x: 6, y: 0 }))

// Offline form events must never serialize an unchecked model field.
import { exportDb } from '@/db/repo'
import { newDatabase } from '@/db/sqlite'
const sentinel = 'sk-synthetic-model-sentinel'
let failedChecks = 0
globalThis.fetch = async () => {
  failedChecks++
  return new Response('', { status: 401 })
}
for (const key of ['', 'different-fixture-key', sentinel, 'transport-fixture-key']) {
  for (const cancelForm of [false, true]) {
    select()
    config.provider = 'lmstudio'
    config.model = 'test'
    ready.value = true
    await send('Add another room 4 by 4')
    config.provider = 'openai'
    config.key = key
    config.model = key === 'transport-fixture-key' ? 'not-checked-' + sentinel : sentinel
    if (key) await request('check')
    assert(!ready.value)
    await submitSurface(cancelForm ? JSON.stringify(action(form(), 'cancelRoom', {})) : post({ ...data, x: 12, y: 0 }))
    const rows = messages.value.slice(-2)
    assert.equal(rows[0].kind, 'user')
    assert.equal(rows[1].kind, 'assistant')
    assert.match(rows[1].body, cancelForm ? /Cancelled/ : /Details saved/)
    assert(rows.every(r => r.provider === 'local' && r.model === ''))
  }
}
assert.equal(failedChecks, 2)
const bytes = exportDb(useDb())
const reopened = await newDatabase(bytes)
for (const db of [useDb(), reopened]) {
  for (const table of ['settings', 'conversations', 'conversationMessages'])
    assert(!JSON.stringify(db.exec('SELECT * FROM ' + table)).includes(sentinel))
}
assert(!Buffer.from(bytes).includes(sentinel))
reopened.close()

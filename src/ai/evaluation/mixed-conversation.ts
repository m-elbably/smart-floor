import { entries } from '@/db/conversations'
// A synthetic plan. With an explicit argument only the room turn uses local LM Studio.
import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { loadProject } from '@/db/repo'
import { store, createProject } from '@/editor/store'
import { fixture, cases } from '@/ai/providers/fixtures'
import { discoverModels, localURL } from '@/ai/providers/provider'
import { config, ready, input, request, messages, navigate, proposal, respond } from '@/ai/conversation/session'
import { native } from '@/ai/features/native/tasks'
import { action } from '@/ai/a2ui/protocol'

export async function mixed(model?: string) {
  process.chdir('public')
  const db = await openDb()
  const project = createProject('Mixed layout')
  navigate(project.id)
  const d = store.data!
  if (model) assert((await discoverModels(localURL, new AbortController().signal)).includes(model))
  Object.assign(config, cases[0], { model: model ?? 'fixture' })
  const original = globalThis.fetch
  const replies = [
    fixture(cases[0], [{ name: 'get_current_project', args: {} }]),
    fixture(cases[0], [
      { name: 'add_rectangular_room', args: { name: 'Bedroom', type: 'bedroom', width: 6, length: 5 } }
    ])
  ]
  let calls = 0,
    reviews = 0
  globalThis.fetch = async (url, init) => {
    assert(String(url).startsWith(localURL + '/'))
    calls++
    return model ? original(url, init) : Response.json(replies.shift() ?? {})
  }
  const stop = watch(proposal, (preview) => {
    if (preview) {
      reviews++
      respond(true)
      respond(true)
    }
  })
  async function send(t: string) {
    input.value = t
    await request('send')
    const last = messages.value.at(-1)!
    assert.equal(last.kind, 'assistant', t + ' ' + last.body)
    assert.deepEqual(loadProject(db, project.id), d)
  }
  try {
    await request('check')
    assert(ready.value && calls === 1, 'Check the selected model before inference')
    calls = 0
    await send('Add a bedroom')
    await send('6 by 5')
    assert.equal(d.rooms[0]?.kind, 'bedroom')
    const inference = calls
    assert.equal(inference, 1)
    const draft = () => native.value!.task
    await send("Change that room's floor.")
    assert.equal(draft().values.target, d.rooms[0].id)
    await send('Change its floor finish to tile.')
    assert.equal(d.rooms[0].floorMaterial, 'tile')
    await send('Add a sofa')
    await send('The 2-seat one.')
    await send('The smaller one.')
    await send('Actually, use the other sofa.')
    assert.equal(draft().values.asset, 'sofa-2')
    await send('Put it in the room we just created.')
    assert.equal(draft().values.room, d.rooms[0].id)
    await send('Put it in the Bedroom.')
    await send('Place it at X=3m, Y=2m, rotated 90 degrees.')
    const sofa = d.items[0]
    assert.equal(sofa?.catalogId, 'sofa-2')
    await send('Rotate that one another 90 degrees.')
    assert.equal(d.items[0].rotation, 180)
    await send('Add a door')
    await send('single')
    assert.equal(native.value?.task.values.preset, 'single')
    await request(
      'send',
      JSON.stringify(
        action(native.value!.surface, 'submitDetails', {
          host: d.rooms[0].id + '/0',
          along: 2,
          hinge: 'right',
          swing: 'in'
        })
      )
    )
    assert.equal(d.openings[0]?.kind, 'door')
    await send('Add grass zone')
    await send('5 by 2')
    await send('at (8,0)')
    assert.equal(d.zones[0]?.kind, 'grass')
    await send('Move the previous sofa 1 metre to the left.')
    assert.equal(d.items[0].x, 2)
    assert.equal(d.items[0].id, sofa.id)
    assert.equal(reviews, 7)
    assert.equal(entries(db, messages.value.at(-1)!.conversationId, 200).filter((m) => m.kind === 'receipt').length, 7)
    await send('Make it 20% bigger.')
    assert.deepEqual(d.items[0].scale, [1.2, 1.2, 1.2])
    await send('Move it back.')
    assert.equal(draft().values.target, sofa.id)
    await send('Move furniture')
    await send('No, the previous one.')
    assert.equal(draft().values.target, sofa.id)
    await send('Set floor material for the previous room to marble')
    assert.equal(d.rooms[0].floorMaterial, 'marble')
    await send('Rename room Bedroom')
    await send('Forget that, add a window instead.')
    assert.equal(draft().operation, 'add_window')
    assert.equal(d.rooms[0].name, 'Bedroom')
    await send('Cancel')
    await send('Add garden')
    await send('20m * 8m')
    await send('Make it grass')
    assert.deepEqual(draft().values, { kind: 'grass', width: 20, length: 8 })
    await send('Use the same dimensions.')
    assert.equal(draft().values.width, 20)
    await send('at (20,0)')
    assert.equal(d.zones.length, 2)
    assert.equal(reviews, 10)
    assert.equal(entries(db, messages.value.at(-1)!.conversationId, 200).filter((m) => m.kind === 'receipt').length, 10)
    assert.equal(calls, inference)
    console.log(
      model ?? 'fixture',
      'mixed workflow',
      reviews,
      'approved changes, room requests',
      inference,
      'native requests',
      calls - inference
    )
  } finally {
    stop()
    globalThis.fetch = original
  }
}

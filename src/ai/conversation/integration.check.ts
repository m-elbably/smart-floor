import { entries } from '@/db/conversations'
import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { exportDb, loadProject } from '@/db/repo'
import { store } from '@/editor/store'
import { undo, redo } from '@/editor/commands'
import { DOOR_PRESETS, FLOOR_MATERIALS } from '@/editor/presets'
import { action, type Values } from '../a2ui/protocol'
import { live } from '../features/floor-planning/liveRoom'
import { native } from '../features/native/tasks'
import { cases, fixture } from '../providers/fixtures'
import {
  config,
  ready,
  request,
  proposal,
  respond,
  navigate,
  input,
  messages,
  consent,
  includeHistory,
  select,
  choices,
  switchModel,
  busy,
  operation,
  selected,
  disconnect
} from './session'
process.chdir('public')
const db = await openDb()
const original = globalThis.fetch
let accept = true
const stop = watch(proposal, (v) => {
  if (v) {
    respond(accept)
    respond(true)
  }
})
const read = { name: 'get_current_project', args: {} }
const bedroom = { name: 'add_rectangular_room', args: { name: 'Bedroom', type: 'bedroom', width: 4, length: 5 } }
try {
  for (const [index, s] of cases.entries()) {
    navigate(null)
    select()
    Object.assign(config, s)
    let replies: unknown[] = [fixture(s, [read])]
    const sent: string[] = []
    globalThis.fetch = async (_, init) => {
      sent.push(String(init?.body))
      return Response.json(replies.shift() ?? {})
    }
    await request('check')
    assert(ready.value)
    assert(!sent[0].includes('Case'))
    const send = async (t: string, remote = false) => {
      input.value = t
      const before = sent.length
      await request('send')
      if (remote && s.provider !== 'lmstudio') {
        assert.equal(sent.length, before)
        assert(consent.value, t)
        assert(!includeHistory.value)
        await request('consented')
      }
      if (!remote) assert.equal(sent.length, before)
      assert.equal(messages.value.at(-1)?.kind, 'assistant', t + ' ' + messages.value.at(-1)?.body)
      assert(!consent.value)
    }
    const project = 'Case ' + index
    replies = [fixture(s, [{ name: 'create_project', args: { name: project } }]), fixture(s)]
    await send((index % 2 ? 'Creat project called ' : 'I’d like a new project named ') + project, true)
    assert(sent[1].includes('create_project'))
    assert.equal(sent.length, 2, 'probe and creation only')
    const d = store.data!
    assert.equal(d.project.name, project)
    await send('Add a bedroom')
    assert.equal(d.rooms.length, 0)
    const rev = d.project.updatedAt
    replies = [fixture(s, [bedroom])]
    accept = false
    await send('4 by 5', true)
    assert.equal(d.rooms.length, 0)
    assert.equal(d.project.updatedAt, rev)
    accept = true
    const mismatch = { ...bedroom, args: { ...bedroom.args, width: 3 } }
    const corrected = JSON.parse(JSON.stringify(fixture(s, [bedroom])).replaceAll('"c0"', '"corrected"'))
    replies = [fixture(s, [mismatch]), corrected]
    await send('Add a bedroom 4 by 5', true)
    assert.equal(sent.length, 5, 'one rejected proposal, a correction and one applied command')
    assert(sent[4].includes('ROOM_INPUT_MISMATCH'))
    assert.deepEqual(JSON.parse(sent[4]).tools, JSON.parse(sent[3]).tools)
    assert(!sent[4].includes('tool_choice') && !sent[4].includes('toolConfig'))
    assert.equal(d.rooms.length, 1)
    const room = d.rooms[0]
    assert.equal(room.name, 'Bedroom')
    const check = () => assert.deepEqual(loadProject(db, d.project.id), d)
    check()
    undo()
    assert.equal(d.rooms.length, 0)
    redo()
    check()
    replies = [fixture(s, [read, read]), fixture(s)]
    await send('What rooms are on this floor?', true)
    assert(messages.value.at(-1)!.body.includes('Bedroom'))
    assert(sent.at(-1)!.includes(room.id))
    assert.equal(sent.length, 7)
    const first = JSON.parse(sent.at(-2)!)
    const follow = JSON.parse(sent.at(-1)!)
    assert(follow.tools.length)
    assert.deepEqual(follow.tools, first.tools)
    if (s.provider === 'claude') assert.equal(follow.tool_choice.type, 'none')
    if (s.provider === 'openai' || s.provider === 'lmstudio') assert.equal(follow.tool_choice, 'none')
    if (s.provider === 'gemini') assert.equal(follow.toolConfig.functionCallingConfig.mode, 'NONE')
    if (s.provider === 'claude') {
      assert.deepEqual(
        follow.messages.at(-1).content.map((x: any) => x.tool_use_id),
        ['c0', 'c1']
      )
      assert.equal(follow.messages.at(-2).content[0].signature, 'opaque')
    } else if (s.provider === 'gemini') {
      assert.deepEqual(
        follow.contents.at(-1).parts.map((x: any) => x.functionResponse.name),
        [read.name, read.name]
      )
      assert.equal(follow.contents.at(-2).parts[1].thoughtSignature, 'opaque')
    } else if (s.api === 'responses') {
      assert.deepEqual(
        follow.input.slice(-2).map((x: any) => x.call_id),
        ['c0', 'c1']
      )
      assert(follow.input.some((x: any) => x.encrypted_content === 'opaque'))
    } else
      assert.deepEqual(
        follow.messages.slice(-2).map((x: any) => x.tool_call_id),
        ['c0', 'c1']
      )
    const count = sent.length
    const submit = async (t: string, v: Values) => {
      await send(t)
      assert(native.value, t)
      const raw = JSON.stringify(action(native.value.surface, 'submitDetails', v))
      await request('send', raw)
      assert.equal(messages.value.at(-2)?.kind, 'receipt', t + ' ' + messages.value.at(-1)?.body)
      const revision = d.project.updatedAt
      await request('send', raw)
      assert.equal(d.project.updatedAt, revision)
      check()
    }
    await send('Add garden')
    await send('20m * 8m')
    await send('Grass')
    await send('at (8,0)')
    assert.equal(d.zones[0].kind, 'grass')
    await submit('I need to add a sofa', { asset: 'sofa-2', room: room.id, x: 2, y: 2, rotation: 90 })
    assert.equal(d.items[0].catalogId, 'sofa-2')
    const floorMaterial = Object.keys(FLOOR_MATERIALS).find((m) => m !== room.floorMaterial)!
    await submit('Set floor material', { target: room.id, floorMaterial })
    assert.equal(d.rooms[0].floorMaterial, floorMaterial)
    await submit('Add door', {
      host: room.id + '/0',
      along: 2,
      preset: Object.keys(DOOR_PRESETS)[0],
      hinge: 'left',
      swing: 'in'
    })
    assert.equal(d.openings[0].kind, 'door')
    assert.equal(sent.length, count)
    assert.equal(entries(db, messages.value[0].conversationId, 200).filter((e) => e.kind === 'receipt').length, 6)
    // Free-form routing uses the checked provider once. Draft replies and reviews stay local.
    const choose = (operation: string) =>
      fixture(s, [{ name: 'choose_editor_action', args: { operation } }])
    replies = [choose('add_wall')]
    await send('Drw a wal', true)
    assert.equal(native.value?.task.operation, 'add_wall')
    assert.equal(sent.length, count + 1)
    assert(sent.at(-1)!.includes('choose_editor_action'))
    assert.equal(JSON.parse(sent.at(-1)!).temperature, s.provider === 'lmstudio' ? 0 : undefined)
    assert.equal(JSON.parse(sent[0]).temperature, undefined)
    assert.equal(JSON.parse(sent[2]).temperature, undefined)
    assert.equal(follow.temperature, undefined)
    await send('Cancel')
    replies = [choose('list windows')]
    await send('Could you give me an inventory of the windows?', true)
    assert.equal(sent.length, count + 2)
    assert.match(messages.value.at(-1)!.body, /windows/i)
    const theme = store.settings.theme
    accept = false
    replies = [choose('theme')]
    await send('Could you switch to dark mode?', true)
    assert.match(messages.value.at(-1)!.body, /Rejected/)
    assert.equal(store.settings.theme, theme)
    assert.equal(sent.length, count + 3)
    replies = [choose('rectangular_room')]
    await send('Could we put a bedroom in here?', true)
    assert.equal(live.value?.task.type, 'bedroom')
    assert.equal(live.value?.task.width, undefined)
    await send('Cancel')
    replies = [choose('room_floorMaterial')]
    await send('I want to change the floor finish in my room', true)
    assert.equal(native.value?.task.operation, 'room_floorMaterial')
    assert.equal(sent.length, count + 5)
    await send('Cancel')

    const replacement = 'Forget that, put a new floor upstairs.'
    const unchanged = JSON.stringify(d)
    await send('Add a sofa')
    assert.equal(native.value?.task.operation, 'place_item')
    replies = [choose('above_floor')]
    await send(replacement, true)
    assert.equal(sent.length, count + 6)
    assert(sent.at(-1)!.includes('choose_editor_action'))
    assert.equal(native.value?.task.operation, 'above_floor')
    await send('Cancel')
    assert.equal(native.value?.task.operation, undefined)

    await send('Add a sofa')
    await send('Forget that, add a window instead.')
    assert.equal(native.value?.task.operation, 'add_window')
    await send('Cancel')
    ready.value = false
    await send('Add a sofa')
    assert.equal(native.value?.task.operation, 'place_item')
    await send(replacement)
    assert(!native.value)
    assert.match(messages.value.at(-1)!.body, /floor controls/)
    assert.equal(JSON.stringify(d), unchanged)
    ready.value = true
    accept = true
    for (let prior = 0; prior < index; prior++) assert(!sent.join('').includes('Case ' + prior))
    assert(!sent.join('').includes('fixture-'))
    assert(!JSON.stringify(messages.value).includes('opaque'))
    console.log(s.provider, s.api ?? 'native', 'application flow passed')
  }
  const snapshot = new TextDecoder().decode(exportDb(db))
  for (const s of cases) if (s.key) assert(!snapshot.includes(s.key))
  assert(!snapshot.includes('opaque'))
  const first = choices.value[0]
  switchModel(first.value)
  assert.equal(config.provider, 'lmstudio')
  assert.equal(config.key, '')
  // The picker cannot switch mid-turn. Direct configuration edits abort even a non-cooperative transport.
  select()
  let finish!: (response: Response) => void
  globalThis.fetch = async () => new Promise((resolve) => (finish = resolve))
  input.value = 'What is the current project?'
  const pending = request('send')
  assert.equal(operation.value, 'send')
  switchModel(choices.value.at(-1)!.value)
  assert.equal(selected.value, first.value)
  config.model = 'replacement'
  assert(!ready.value)
  assert.equal(selected.value, '')
  finish(Response.json(fixture(cases[0], [read])))
  await pending
  assert(!busy.value)
  assert.equal(operation.value, '')
  assert.equal(messages.value.at(-1)?.body, 'Request cancelled.')
  assert(!messages.value.some((row) => row.kind === 'proposal' || row.kind === 'receipt'))
  switchModel(choices.value.at(-1)!.value)
  assert.equal(config.key, cases.at(-1)!.key)
  disconnect()
  assert(!ready.value && !config.key)
} finally {
  stop()
  globalThis.fetch = original
}

import { activeApi } from './session'
try {
  const chat = cases.find((s) => s.api === 'chat')!
  globalThis.fetch = async () => Response.json(fixture(chat, [read]))
  Object.assign(config, chat)
  await request('check')
  config.api = 'auto'
  await request('check')
  assert.equal(activeApi.value, 'chat')
  assert.match(choices.value.at(-1)!.label, / · chat$/)
} finally {
  globalThis.fetch = original
}

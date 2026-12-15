import { history } from './history'
import { watch } from 'vue'
import { projectContext } from '@/ai/context/context'
import assert from 'node:assert/strict'
import { openDb, useDb } from '@/db/sqlite'
import { entries, threads } from '@/db/conversations'
import { config, consent, includeHistory, input, ready, request, resume, messages, proposal } from './session'
import { nextTick } from 'vue'

process.chdir('public')
await openDb()
const original = globalThis.fetch
function awaitingReview() {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      stop()
      reject(new Error('Approval did not appear'))
    }, 3000)
    const stop = watch(proposal, (v) => {
      if (v) {
        stop()
        clearTimeout(timeout)
        resolve()
      }
    })
  })
}
let calls = 0
const outbound: string[] = []
function verifyPrivateTurn(body: string) {
  assert(!body.includes('private') && !body.includes('dummy'))
  assert.equal(JSON.parse(body).messages.length, 2)
  const last = messages.value.at(-1)!
  const turn = messages.value.filter((row) => row.turnId === last.turnId && row.kind !== 'activity')
  assert.deepEqual(
    turn.map((row) => [row.kind, row.body]),
    [
      ['user', 'different'],
      ['assistant', 'Which room?']
    ]
  )
  assert(!messages.value.some((row) => row.kind === 'error'))
}
try {
  globalThis.fetch = async (_, init) => {
    calls++
    if (config.provider === 'openai') outbound.push(String(init?.body))
    return Response.json({ choices: [{ message: { role: 'assistant', content: 'Which room?' } }] })
  }
  config.model = 'test'
  ready.value = true
  for (let i = 0; i < 5; i++) {
    input.value = 'private ' + i
    await request('send')
  }
  resume()
  assert.equal(messages.value.filter((e) => e.kind !== 'activity').length, 10)
  assert.equal(history(messages.value).length, 6)
  assert.equal(history(messages.value)[0].content, 'private 2')
  config.provider = 'openai'
  await nextTick()
  config.key = 'dummy'
  config.model = 'cloud'
  ready.value = true
  input.value = 'hello'
  await request('send')
  assert(consent.value)
  assert.equal(calls, 5)
  input.value = 'different'
  await request('consented')
  assert.equal(calls, 5)
  assert.equal(consent.value?.text, 'different')
  assert(!includeHistory.value)
  assert.equal(consent.value?.inspection, JSON.stringify(projectContext()))
  await request('consented')
  assert.equal(calls, 6)
  assert.equal(outbound.length, 1)
  verifyPrivateTurn(outbound[0])
  assert.throws(() => verifyPrivateTurn(outbound[0].replace('different', 'private 2')))
  assert(!consent.value)
  assert.equal(threads(useDb()).length, 1)
  assert.equal(entries(useDb(), threads(useDb())[0].id).filter((e) => e.kind !== 'activity').length, 12)
  input.value = 'With history'
  await request('send')
  assert(!includeHistory.value)
  includeHistory.value = true
  await request('consented')
  assert.equal(outbound.length, 2)
  assert(outbound[1].includes('private 4') && !outbound[1].includes('dummy'))
  assert.equal(messages.value.at(-1)?.body, 'Which room?')
  assert.equal(messages.value.at(-1)?.kind, 'assistant')
  assert(!JSON.stringify(messages.value).includes('dummy'))
  assert.equal(proposal.value, '')
  globalThis.fetch = async () => {
    throw new TypeError('fixture failure')
  }
  input.value = 'different'
  await request('send')
  await request('consented')
  assert.equal(messages.value.at(-1)?.kind, 'error')
  assert.throws(() => verifyPrivateTurn(outbound[0]))
} finally {
  globalThis.fetch = original
}

import { associate, begin } from '@/db/conversations'
import { createProject, store } from '@/editor/store'
import { listProjects } from '@/db/repo'
import { navigate, activeId, select, respond } from './session'
import { addRoom, rectOf } from '@/editor/rooms'
import { undo } from '@/editor/commands'

const db = useDb()
assert.throws(() => createProject('Rollback', '', (p) => associate(db, 'gone', p.id)))
assert.equal(listProjects(db).length, 0)
config.provider = 'lmstudio'
await nextTick()
config.model = 'test'
ready.value = true
const id = activeId.value
input.value = 'Create Garden Gate'
try {
  globalThis.fetch = async (_, init) =>
    Response.json({
      choices: [
        {
          message: JSON.parse(String(init?.body)).tools
            ? {
                role: 'assistant',
                tool_calls: [
                  {
                    type: 'function',
                    id: 'call',
                    function: { name: 'create_project', arguments: '{"name":"Garden Gate"}' }
                  }
                ]
              }
            : { role: 'assistant', content: 'Created' }
        }
      ]
    })
  const pending = request('send')
  await awaitingReview()
  assert(proposal.value)
  respond(true)
  await pending
} finally {
  globalThis.fetch = original
}
const project = store.data!.project.id
assert.equal(threads(db)[0].projectId, project)
assert.equal(entries(db, id).filter((e) => e.kind === 'receipt').length, 1)
assert.throws(() => createProject('Duplicate', '', (p) => associate(db, id, p.id)))
assert.equal(listProjects(db).length, 1)
addRoom(rectOf([0, 0], [6, 5]))
begin(db, { conversationId: 'second', turnId: 't', provider: 'local', model: 'test' }, project, 'Second', true)
navigate(project, 'second')
assert.equal(messages.value.length, 1)
undo()
assert.equal(store.data!.rooms.length, 0)
const other = createProject('Garden Gate')
navigate(other.id)
assert.equal(messages.value.length, 0)
navigate(project, id)
assert.equal(activeId.value, id)
navigate(null)
assert.equal(store.data, null)
select()
assert.equal(proposal.value, '')

navigate(project, id)
try {
  globalThis.fetch = async (_, init) => {
    if (!JSON.parse(String(init?.body)).tools) throw new TypeError('offline')
    return Response.json({
      choices: [
        {
          message: {
            role: 'assistant',
            tool_calls: [
              {
                type: 'function',
                id: 'add',
                function: {
                  name: 'add_rectangular_room',
                  arguments: JSON.stringify({ name: 'Reception', type: 'living', width: 6, length: 5 })
                }
              }
            ]
          }
        }
      ]
    })
  }
  input.value = 'Add a reception 6 by 5'
  const expired = request('send')
  await awaitingReview()
  store.settings.slab += 0.01
  assert(!proposal.value)
  await expired
  assert.match(messages.value.at(-1)!.body, /changed/)
  input.value = 'Add a reception 6 by 5'
  const pending = request('send')
  await awaitingReview()
  respond(true)
  respond(true)
  await pending
  assert.equal(projectContext().rooms.length, 1)
  assert.equal(messages.value.filter((e) => e.kind === 'receipt').length, 2)
  assert.match(messages.value.at(-1)!.body, /^Change applied/)
  undo()
  db.run(`CREATE TRIGGER fail_receipt BEFORE INSERT ON conversationMessages WHEN NEW.kind='receipt'
    BEGIN SELECT RAISE(ABORT,'receipt failed'); END`)
  input.value = 'Add a reception 6 by 5'
  const incomplete = request('send')
  await awaitingReview()
  respond(true)
  await incomplete
  assert.equal(projectContext().rooms.length, 1)
  assert.match(messages.value.at(-1)!.body, /History incomplete/)
  db.run('DROP TRIGGER fail_receipt')
  undo()
} finally {
  globalThis.fetch = original
}

import { pendingSwitch, stopAndSwitch, reopen } from './session'
try {
  // Ignore a provider reply that arrives after the user chooses Stop and switch.
  let finish!: (r: Response) => void
  globalThis.fetch = async () => new Promise((resolve) => (finish = resolve))
  input.value = 'Late reply'
  const late = request('send')
  navigate(other.id)
  assert(pendingSwitch.value)
  stopAndSwitch()
  finish(Response.json({ choices: [{ message: { role: 'assistant', content: 'Late answer?' } }] }))
  await late
  await nextTick()
  assert.equal(projectContext().projectId, other.id)
  assert.equal(messages.value.length, 0)
  assert(!entries(db, id).some((e) => e.body.includes('Late answer')))
  navigate(project, 'deleted')
  assert.equal(projectContext().projectId, other.id)
  navigate(null)
  const total = listProjects(db).length
  globalThis.fetch = async () =>
    Response.json({
      choices: [
        {
          message: {
            role: 'assistant',
            tool_calls: [
              {
                type: 'function',
                id: 'project',
                function: { name: 'create_project', arguments: '{"name":"After commit"}' }
              }
            ]
          }
        }
      ]
    })
  input.value = 'Create After commit'
  const opening = request('send')
  await awaitingReview()
  const originalPrepare = db.prepare
  db.prepare = function (sql, ...args) {
    if (sql.startsWith('SELECT * FROM floors WHERE')) throw new Error('Injected open failure')
    return originalPrepare.call(this, sql, ...args)
  }
  try {
    respond(true)
    await opening
  } finally {
    db.prepare = originalPrepare
  }
  const link = reopen.value!
  assert(link)
  assert.equal(listProjects(db).length, total + 1)
  assert.equal(entries(db, link.thread).filter((e) => e.kind === 'receipt').length, 1)
  navigate(link.project, link.thread)
  assert.equal(projectContext().name, 'After commit')
} finally {
  globalThis.fetch = original
}

// Remember only a successfully checked selection. Startup makes no request and restores no authority.
import { restoreProvider, models, checkedAt, cancel } from './session'
import { getSetting, setSetting } from '@/db/repo'
import { updateProject } from '@/editor/store'
try {
  let probes = 0
  globalThis.fetch = async (_, options) => {
    probes++
    if (!options?.body) return Response.json({ data: [{ id: 'preferred' }] })
    return Response.json({
      choices: [
        {
          message: {
            role: 'assistant',
            tool_calls: [{ type: 'function', id: 'probe', function: { name: 'get_current_project', arguments: '{}' } }]
          }
        }
      ]
    })
  }
  config.url = 'http://127.0.0.1:4567/v1/'
  config.model = 'preferred'
  await request('check')
  assert(ready.value)
  config.model = 'other'
  restoreProvider()
  assert.equal(config.model, 'preferred')
  assert.equal(config.url, 'http://127.0.0.1:4567/v1')
  assert.equal(probes, 1)
  assert(!ready.value && !checkedAt.value)
  await request('discover')
  assert.equal(config.model, 'preferred')
  config.provider = 'openai'
  config.key = 'fixture-secret'
  config.model = 'cloud-model'
  await request('check')
  assert(ready.value)
  assert.deepEqual(getSetting(db, 'aiProvider', null), {
    provider: 'openai',
    model: 'cloud-model',
    url: 'http://127.0.0.1:1234/v1'
  })
  config.provider = 'lmstudio'
  restoreProvider()
  assert.equal(config.provider, 'openai')
  assert.equal(config.key, '')
  assert(!ready.value && !consent.value)
  assert.equal(probes, 3)
  setSetting(db, 'aiProvider', {
    provider: 'lmstudio',
    url: 'https://example.org/v1',
    key: 'unsafe',
    model: 'external'
  })
  restoreProvider()
  assert.notEqual(config.model, 'external')
  assert.equal(config.key, '')
  config.provider = 'lmstudio'
  let finish!: (r: Response) => void
  globalThis.fetch = async () => new Promise((resolve) => (finish = resolve))
  const pending = request('discover')
  cancel()
  finish(Response.json({ data: [{ id: 'late' }] }))
  await pending
  assert(!models.value.includes('late'))
  const p = store.data!.project
  const revision = p.updatedAt
  updateProject(p.id, { name: 'Changed' })
  assert(p.updatedAt > revision)
  assert.equal(listProjects(db).find((item) => item.id === p.id)?.updatedAt, p.updatedAt)
} finally {
  globalThis.fetch = original
}

import { addFloor } from '@/editor/store'
navigate(createProject('Isolated disclosure').id)
addRoom(rectOf([0, 0], [2, 3]), { name: 'Lower' })
addFloor('above')
addRoom(rectOf([0, 0], [3, 4]), { name: 'Upper' })
config.provider = 'openai'
config.key = 'fixture-key'
config.model = 'cloud'
ready.value = true
try {
  for (const question of ['What rooms are on this floor?', 'What units are in use?']) {
    const captured: string[] = []
    globalThis.fetch = async (_, init) => {
      captured.push(String(init?.body))
      const message =
        captured.length === 1
          ? {
              role: 'assistant',
              tool_calls: [{ type: 'function', id: 'read', function: { name: 'get_current_project', arguments: '{}' } }]
            }
          : { role: 'assistant', content: 'Read only.' }
      return Response.json({ choices: [{ message }] })
    }
    input.value = question
    await request('send')
    assert.equal(captured.length, 0)
    const reviewed: { text: string; inspection: string; context: string } = consent.value!
    assert.equal(reviewed.text, question)
    assert.deepEqual(JSON.parse(reviewed.context), { open: true })
    assert(!includeHistory.value)
    assert.equal(reviewed.inspection, JSON.stringify(projectContext()))
    assert.equal(JSON.parse(reviewed.inspection).rooms.length, 2)
    await request('consented')
    assert.equal(captured.length, 2)
    const initial = JSON.parse(captured[0]).messages
    assert.equal(initial.length, 2)
    assert.equal(initial[1].content, question + '\nCurrent state (supersedes chat history): ' + reviewed.context)
    assert.equal(JSON.parse(captured[1]).messages.at(-1).content, reviewed.inspection)
    assert(!captured.join('').includes('Garden Gate'))
    assert.equal(messages.value.at(-1)?.kind, 'assistant')
    assert(!consent.value)
  }
} finally {
  globalThis.fetch = original
}

import { append } from '@/db/conversations'
const turn = messages.value.at(-1)!
const countBefore = messages.value.length
assert.throws(() => append(db, turn, 'assistant', '界'.repeat(11000)), /too large/)
assert.throws(() => append(db, turn, 'assistant', 'x', { data: '界'.repeat(5500) }), /too large/)
assert.equal(entries(db, turn.conversationId).length, countBefore)
navigate(createProject('Oversized summary').id)
config.provider = 'lmstudio'
config.model = 'mock'
ready.value = true
let requests = 0
try {
  globalThis.fetch = async () => {
    requests++
    const message =
      requests === 1
        ? {
            role: 'assistant',
            tool_calls: [
              {
                type: 'function',
                id: 'room',
                function: {
                  name: 'add_rectangular_room',
                  arguments: JSON.stringify({ name: 'Bedroom', type: 'bedroom', width: 3, length: 4 })
                }
              }
            ]
          }
        : { role: 'assistant', content: '界'.repeat(6000) }
    return Response.json({ choices: [{ message }] })
  }
  input.value = 'Add a bedroom 3 by 4'
  const pending = request('send')
  await awaitingReview()
  respond(true)
  await pending
  assert.equal(requests, 1)
  assert.equal(projectContext().rooms.length, 1)
  assert.equal(messages.value.filter((row) => row.kind === 'receipt').length, 1)
  assert.match(messages.value.at(-1)!.body, /^Change applied/)
  assert(!JSON.stringify(messages.value).includes('界'))
} finally {
  globalThis.fetch = original
}

// A design INSERT failure precedes command registration and receipt creation.
import { history as commandHistory, redo } from '@/editor/commands'
import { loadProject } from '@/db/repo'
const failedProject = createProject('Abort design insert')
navigate(failedProject.id)
addRoom(rectOf([0, 0], [3, 4]), { name: 'Manual' })
undo()
const priorHistory = { ...commandHistory }
const revisionBefore = store.data!.project.updatedAt
db.run("CREATE TRIGGER failRoom BEFORE INSERT ON rooms BEGIN SELECT RAISE(ABORT,'room insert fixture'); END")
try {
  globalThis.fetch = async () =>
    Response.json({
      choices: [
        {
          message: {
            role: 'assistant',
            tool_calls: [
              {
                type: 'function',
                id: 'fail',
                function: {
                  name: 'add_rectangular_room',
                  arguments: JSON.stringify({ name: 'Bedroom', type: 'bedroom', width: 3, length: 4 })
                }
              }
            ]
          }
        }
      ]
    })
  input.value = 'Add a bedroom 3 by 4'
  const pending = request('send')
  await awaitingReview()
  respond(true)
  await pending
  assert.match(messages.value.at(-1)!.body, /room insert fixture/)
  assert(!messages.value.some((row) => row.kind === 'receipt'))
  assert.equal(loadProject(db, failedProject.id)!.rooms.length, 0)
  assert.deepEqual(commandHistory, priorHistory)
  assert.deepEqual(store.selection, [])
  assert.equal(loadProject(db, failedProject.id)!.project.updatedAt, revisionBefore)
  assert.equal(store.data!.project.updatedAt, revisionBefore)
  assert.equal(store.data!.rooms.length, 0)
  assert.throws(() => addRoom(rectOf([0, 0], [2, 2])), /room insert fixture/)
  assert.throws(() => redo(), /room insert fixture/)
  assert.deepEqual(commandHistory, priorHistory)
  assert.equal(store.data!.rooms.length, 0)
} finally {
  db.run('DROP TRIGGER failRoom')
  globalThis.fetch = original
}
redo()
assert.equal(projectContext().rooms[0].name, 'Manual')
assert.equal(loadProject(db, failedProject.id)!.rooms.length, 1)

// A new approval after recovery must produce just one entity and receipt.
undo()
select()
let attempts = 0
try {
  globalThis.fetch = async () =>
    Response.json({
      choices: [
        {
          message:
            attempts++ === 0
              ? {
                  role: 'assistant',
                  tool_calls: [
                    {
                      type: 'function',
                      id: 'retry',
                      function: {
                        name: 'add_rectangular_room',
                        arguments: JSON.stringify({ name: 'Bedroom', type: 'bedroom', width: 3, length: 4 })
                      }
                    }
                  ]
                }
              : { role: 'assistant', content: 'Done' }
        }
      ]
    })
  input.value = 'Add a bedroom 3 by 4'
  const pending = request('send')
  await awaitingReview()
  respond(true)
  await pending
  const created = store.data!.rooms[0].id
  assert.deepEqual(store.selection, [created])
  assert.deepEqual(
    loadProject(db, failedProject.id)!.rooms.map((r) => r.id),
    [created]
  )
  undo()
  assert.deepEqual(store.selection, [])
  redo()
  assert.deepEqual(
    store.data!.rooms.map((r) => r.id),
    [created]
  )
  assert.equal(messages.value.filter((row) => row.kind === 'receipt').length, 1)
} finally {
  globalThis.fetch = original
}

import assert from 'node:assert/strict'
import { evaluate } from '@/ai/evaluation/evaluate-conversations'
import { store, createProject } from '@/editor/store'
import { updateTask, restoredTask } from '@/ai/features/floor-planning/roomTask'
import {
  respond,
  config,
  request,
  ready,
  input,
  proposal,
  navigate,
  consent,
  includeHistory,
  messages
} from './session'
import { watch, nextTick } from 'vue'
import { run } from '@/ai/features/floor-planning/turn'
import { addRoom, rectOf } from '@/editor/rooms'
import type { Provider } from '@/ai/providers/provider'

const rows = await evaluate()
for (const r of rows) {
  assert(r.completed && r.retained, r.scenario)
  assert.equal(r.extra + r.accidental + r.repeated, 0)
  assert.equal(r.semantic, r.tools)
  assert.equal(r.recovered, r.scenario === 'recovery')
}

navigate(createProject('Test').id)
const guest = updateTask(
  'First inspect the current project, then propose a bedroom named Guest measuring 3 m by 4 m at X=6 m and Y=0 m.'
)
assert.equal(guest.task?.name, 'Guest')
assert.equal(guest.task?.x, 6)
assert.equal(guest.answer, undefined)
assert.equal(updateTask('I want a living room').task?.type, 'living')
const draft = updateTask('Add a room named Study 3 x 4').task!
assert.equal(draft.x, undefined)
const typed = updateTask('Office', draft)
assert.equal(typed.task?.name, 'Study')
assert.equal(typed.task?.type, 'office')
assert.equal(typed.answer, undefined)
const partial = updateTask('Add a kitchen width 3').task!
assert.equal(updateTask('4', partial).task?.length, 4)
assert.equal(updateTask('Cancel', draft).task, undefined)
assert(!updateTask('How big is my kitchen?', draft).task)
assert(!updateTask('Add a door to the living room').task)
assert.equal(updateTask('Add a room 3 by 5 next to the reception').task?.type, undefined)
assert.equal(updateTask('Right of Reception', typed.task).task?.type, 'office')
assert.equal(updateTask('Add a bedroom 3 by 4 at (6,0)').task?.x, 6)
assert.equal(updateTask('Add an office 3 by 4 at X=0 Y=2').task?.y, 2)
const invalidSide = updateTask('Add a reception measuring -2 meters by 5 meters.')
assert.match(invalidSide.answer!, /width/)
assert.equal(invalidSide.task?.width, undefined)
assert.equal(invalidSide.task?.length, 5)
assert(!updateTask('Add a bedroom 300cm by 400cm').task)
assert(!updateTask('Add a living room 3 by 4 at (6,0)').answer)

let calls = 0
const provider: Provider = {
  id: 'lmstudio',
  model: 'mock',
  check: async () => ({ tools: true }),
  async chat(context) {
    if (calls === 1) {
      const last = context.at(-1)!
      assert.equal(last.role, 'tool')
      assert.equal(JSON.parse(last.content).executed, false)
      assert.equal(JSON.parse(last.content).field, 'x')
    }
    return {
      text: '',
      call: {
        id: String(++calls),
        name: 'add_rectangular_room',
        args: { name: 'Living', type: 'living', width: 3, length: 4, x: 50, y: 50 }
      }
    }
  }
}
const ui = {
  history: [],
  approve: async () => assert.fail('Invented placement'),
  applied: () => assert.fail('Unexpected edit')
}
const signal = new AbortController().signal
await run(provider, 'Add a living room 3 by 4', ui, signal)
assert.equal(calls, 2)
assert.equal(store.data!.rooms.length, 0)
addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
const mixed =
  'Inspect the current project first. Add a new room named Living Room, with room type living, width 3.5 meters and length 3.5 meters, at coordinates X = 6 and Y = 0, adjacent to the existing reception. Preserve the existing room and validate the proposed placement before requesting approval.'
const plan = updateTask(mixed)
assert.equal(plan.answer, undefined)
assert.equal(plan.task?.name, 'Living Room')
assert.equal(plan.task?.relative, 'adjacent to the existing reception')
assert.deepEqual([plan.task?.x, plan.task?.y], [6, 0])
for (const point of ['(7,0)', '(6,5)', '(1,1)']) {
  const conflict = updateTask(mixed.replace('X = 6 and Y = 0', point))
  assert.match(conflict.answer!, /shared edge/)
  assert.equal(updateTask('(6,0)', conflict.task).answer, undefined)
}
const relative = updateTask('Add a living room 3 by 4 right of Reception')
assert.match(relative.answer!, /starting point/)
assert.match(updateTask('(-3,0)', relative.task).answer!, /shared edge/)
assert.equal(updateTask('(6,0)', relative.task).answer, undefined)
assert.equal(updateTask('Add a living room 3 by 4 adjacent to Reception at (6,0)').answer, undefined)
assert.match(updateTask(mixed.replace('existing reception', 'missing room')).answer!, /exact name/)
assert.match(await run(provider, 'Add a living room 3 by 4', ui, signal), /relative/)
assert.equal(calls, 2)

const original = globalThis.fetch
try {
  let network = 0
  globalThis.fetch = async () => {
    network++
    return Response.json({
      choices: [
        {
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                id: 'bad',
                type: 'function',
                function: {
                  name: 'add_rectangular_room',
                  arguments: JSON.stringify({ name: 'Living', type: 'living', width: 3, length: 4, x: 1, y: 1 })
                }
              }
            ]
          }
        }
      ]
    })
  }
  config.model = 'test'
  ready.value = true
  input.value = 'Add a living room 3 by 4 at (1,1)'
  await request('send')
  assert.equal(network, 1)
  assert(!proposal.value)
  const retained = restoredTask(messages.value.at(-1))
  assert.equal(retained?.width, 3)
  assert.equal(retained?.x, undefined)
  config.provider = 'openai'
  await nextTick()
  config.key = 'private-key'
  config.model = 'cloud'
  ready.value = true
  input.value = '(6,0)'
  await request('send')
  assert.equal(network, 1)
  assert(!includeHistory.value)
  assert.match(consent.value!.context, /"width":3/)
  assert(!consent.value!.context.includes('private-key'))
  assert.equal(store.data!.rooms.length, 1)
} finally {
  globalThis.fetch = original
}

// The model cannot fill missing fields, even on a second attempt.
// A new explicit request can reuse facts after that pre-dispatch failure.
navigate(createProject('Retry').id)
config.provider = 'lmstudio'
await nextTick()
config.model = 'test'
ready.value = true
let attempts = 0
try {
  globalThis.fetch = async () => {
    attempts++
    const args = { name: 'Living', type: 'living', width: 3, length: 4, ...(attempts <= 2 ? { x: 99, y: 99 } : {}) }
    return Response.json({
      choices: [
        {
          message: {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                id: 'call' + attempts,
                type: 'function',
                function: { name: 'add_rectangular_room', arguments: JSON.stringify(args) }
              }
            ]
          }
        }
      ]
    })
  }
  input.value = 'Add a living room 3 by 4'
  await request('send')
  assert.equal(attempts, 2)
  assert.equal(restoredTask(messages.value.at(-1))?.width, 3)
  assert.equal(store.data!.rooms.length, 0)
  input.value = 'Try again'
  const stop = watch(proposal, (v) => {
    if (v) respond(false)
  })
  await request('send')
  stop()
  assert.equal(attempts, 3)
  assert.match(messages.value.at(-1)!.body, /Rejected/)
  assert(!restoredTask(messages.value.at(-1)))
  assert.equal(store.data!.rooms.length, 0)
} finally {
  globalThis.fetch = original
}

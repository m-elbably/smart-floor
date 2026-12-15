// Opt-in live routing evaluation. No user database, approvals, or raw provider responses.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openDb } from '../src/db/sqlite'
import { store, createProject, openProject, addFloor } from '../src/editor/store'
import { addRoom, rectOf } from '../src/editor/rooms'
import { nativeInventory, localPlan, instruction } from '../src/ai/features/native/tasks'
import { editorIntent } from '../src/ai/features/native/intent'
import { inspect } from '../src/ai/features/native/readers'
import { handoff } from '../src/ai/features/native/workspace'
import { updateTask } from '../src/ai/features/floor-planning/roomTask'
import { run } from '../src/ai/features/floor-planning/turn'
import { createProvider, discoverModels, localURL } from '../src/ai/providers/provider'

const [model, ...options] = process.argv.slice(2)
const multi = options.includes('--multi-floor')
const filter = options.filter((x) => x !== '--multi-floor')
const signal = new AbortController().signal
assert(model && (await discoverModels(localURL, signal)).includes(model), 'Pass a discovered local chat model')
const rows = readFileSync('src/ai/evaluation/editor-prompts.tsv', 'utf8')
  .trim()
  .split('\n')
  .map((r) => r.split('\t'))
const ids = nativeInventory.map((t) => t.id)
assert(rows.every(([id, ...prompts]) => ids.includes(id) && prompts.length === 3 && prompts.every(Boolean)))
assert.equal(new Set(rows.map((r) => r[0])).size, rows.length)
if (!filter.length) assert.equal(rows.length, ids.length)
const queue = rows
  .flatMap(([expected, ...prompts]) =>
    prompts.map((input, i) => ({ expected, input, variant: ['en', 'typo', 'ar'][i] }))
  )
  .filter((r) => !filter.length || filter.includes(r.expected) || filter.includes(r.expected + '/' + r.variant))
assert(queue.length)
process.chdir('public')
await openDb()
openProject(createProject('Cedar').id)
if (multi) {
  const ground = store.activeFloorId
  addFloor('below')
  addFloor('above')
  store.activeFloorId = ground
  assert.equal(store.data!.floors.length, 3)
}
store.selection = [addRoom(rectOf([0, 0], [6, 5]), { name: 'Living', kind: 'living' }).id]
const snapshot = () => JSON.stringify([store.data, store.selection, store.settings, store.projects])
const before = snapshot()
let failed = 0
async function worker() {
  for (let test = queue.shift(); test; test = queue.shift()) {
    const { input, expected, variant } = test
    const text = instruction(input).text
    const local = localPlan(input)
    const parsed = updateTask(input)
    const shortcut =
      handoff(text) ||
      (inspect(text)
        ? 'reader'
        : (local?.draft?.operation ??
          (local ? 'local' : parsed.task ? 'room' : parsed.answer && !parsed.fallback ? 'guard' : undefined)))
    const provider = createProvider({ provider: 'lmstudio', model, url: localURL, key: '' })
    const router = editorIntent(text)
    let actual = 'text',
      stage = 'none',
      requests = 0,
      selected: string | undefined
    const chat = provider.chat
    provider.chat = async (...args) => {
      requests++
      const reply = await chat(...args)
      if (reply.call && reply.call.name !== 'choose_editor_action') actual = 'other-tool'
      return reply
    }
    const start = Date.now()
    try {
      await run(
        provider,
        input,
        {
          history: [],
          route: {
            definition: router.definition,
            choose(args) {
              if (
                args &&
                typeof args === 'object' &&
                'operation' in args &&
                typeof args.operation === 'string' &&
                ids.includes(args.operation)
              )
                selected = args.operation
              const intent = router.resolve(args)
              if ('local' in intent) {
                actual = intent.local.draft?.operation ?? 'clarification'
                stage = intent.local.state
              } else actual = 'control' in intent ? 'handoff' : 'reading' in intent ? 'reader' : 'room'
            }
          },
          approve: async () => false,
          applied: () => assert.fail('Unexpected execution')
        },
        signal
      )
    } catch (e) {
      stage = 'error'
      actual = e instanceof Error && /available editor action/.test(e.message) ? 'invalid-choice' : 'error'
    }
    assert.equal(snapshot(), before)
    if (actual !== expected || (shortcut && shortcut !== expected)) failed++
    console.log(
      JSON.stringify({ expected, variant, actual, selected, stage, shortcut, requests, multi, ms: Date.now() - start })
    )
  }
}
await Promise.all(Array.from({ length: 4 }, worker))
if (failed) process.exitCode = 1

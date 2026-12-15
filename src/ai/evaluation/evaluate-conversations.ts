// Run scripts/run-conversations.ts via tsx with no args for deterministic mocks or pass a discovered model ID.
// All projects are disposable. No auth, headers, raw model text or project data are logged.
import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { createProject, store } from '@/editor/store'
import { addRoom, rectOf } from '@/editor/rooms'
import { discoverModels, localURL, normalize } from '@/ai/providers/provider'
import {
  proposal,
  respond,
  request,
  config,
  ready,
  navigate,
  input,
  messages,
  activeId,
  select
} from '@/ai/conversation/session'
import { restoredTask } from '@/ai/features/floor-planning/roomTask'

const intro = 'Add another room measuring 3.5 × 3.5 meters.'
const origin = 'X=6 m and Y=0 m'
const tests = [
  ['dimensions first', intro, 'Living.', origin],
  ['type first', 'Add a living room', '3.5 metres by 3.5 metres', origin],
  ['correction', 'Add a living room 4 by 5', 'Actually 3.5 by 3.5', origin],
  ['single word', 'Add a room 3.5 by 3.5 at ' + origin, 'Living'],
  ['intent', intro, 'Cancel', 'Add a bedroom 3 by 4 at ' + origin],
  ['recovery', intro, 'Living', origin],
  ['long', intro, 'Living', 'Width 4', 'Length 3.5', 'Width 3.5', origin],
  ['resume', intro, '@resume', 'Living', origin],
  ['switch model', intro, '@model', 'Living', origin],
  ['edit', intro, '@edit', 'Living'],
  ['switch project', intro, '@other', 'Living', origin],
  ['relative', intro, 'Living', 'Right of Reception']
]
export async function evaluate(model?: string) {
  const original = globalThis.fetch
  const ids = model ? await discoverModels(localURL, new AbortController().signal) : ['mock', 'alternate']
  const target = model ?? ids[0]
  assert(ids.includes(target))
  process.chdir('public')
  await openDb()
  config.model = target
  if (model) {
    await request('check')
    assert(ready.value, 'Tool probe failed')
  }
  const rows = []
  try {
    for (const [scenario, ...steps] of tests) {
      const project = createProject('Garden Gate')
      navigate(project.id)
      addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
      const bedroom = scenario === 'intent'
      const expected = {
        name: bedroom ? 'Bedroom' : 'Living',
        type: bedroom ? 'bedroom' : 'living',
        width: bedroom ? 3 : 3.5,
        length: bedroom ? 4 : 3.5,
        x: 6,
        y: 0
      }
      const noEdit = scenario === 'edit' || scenario === 'relative'
      let durationMs = 0,
        sentBytes = 0,
        inputTokens = 0,
        outputTokens = 0,
        measured = 0
      let requests = 0,
        proposals = 0,
        repeated = 0,
        feedbackSent = false,
        accidental = 0,
        semantic = 0,
        tools = 0,
        retained = false,
        correct = 0
      let injected = false
      const stop = watch(proposal, (value) => {
        if (!value) return
        proposals++
        const ok =
          !!store.ui.review &&
          store.ui.review.name === expected.name &&
          JSON.stringify(store.ui.review.polygon) ===
            JSON.stringify(rectOf([6, 0], [6 + expected.width, expected.length]))
        respond(ok && !noEdit && proposals === 1)
      })
      let leakedHistory = false
      globalThis.fetch = async (url, options) => {
        const body = JSON.parse(String(options?.body))
        const last = body.messages.at(-1)
        const initial = last.role === 'user'
        if (initial) {
          const brief = last.content.split('Confirmed room brief (metres): ')[1]?.split('\n')[0]
          retained = !!brief && Object.entries(expected).every(([k, v]) => JSON.parse(brief)[k] === v)
          leakedHistory ||= JSON.stringify(body.messages).includes('Private other thread')
          if (leakedHistory) throw new Error('Other thread included')
        }
        if (last.role === 'tool' && JSON.parse(last.content).code === 'ROOM_INPUT_MISMATCH') feedbackSent = true
        requests++
        const fake = (args: object) => ({
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'test' + requests,
              type: 'function',
              function: { name: 'add_rectangular_room', arguments: JSON.stringify(args) }
            }
          ]
        })
        const wrap = (message: object) => Response.json({ choices: [{ message }] })
        // Inject one premature call to exercise identical recovery with every adapter.
        if (scenario === 'recovery' && !injected) {
          injected = true
          return wrap(fake({ ...expected, x: undefined, y: undefined }))
        }
        const start = performance.now()
        const res = model
          ? await original(url, options)
          : wrap(body.tools ? fake(expected) : { role: 'assistant', content: 'Done' })
        if (model) {
          durationMs += Math.round(performance.now() - start)
          sentBytes += new TextEncoder().encode(String(options?.body)).length
          const u = (await res.clone().json()).usage
          if (u) {
            inputTokens += u.prompt_tokens
            outputTokens += u.completion_tokens
            measured++
          }
        }
        const { call } = normalize(await res.clone().json())
        if (body.tools) {
          tools++
          if (call?.name === 'add_rectangular_room') {
            correct++
            if (Object.entries(expected).every(([k, v]) => (call.args as Record<string, unknown>)[k] === v)) semantic++
          }
        }
        if (process.env.SF_TRACE === '1')
          console.log(
            JSON.stringify({
              roles: body.messages.map((m: { role: string }) => m.role),
              tool: call?.name,
              fields: Object.keys(call?.args ?? {}),
              retained
            })
          )
        return res
      }
      config.model = scenario === 'switch model' ? (ids.find((id) => id !== target) ?? 'alternate') : target
      ready.value = true
      for (const step of steps) {
        const id = activeId.value
        if (step === '@resume') {
          select()
          select(id)
          continue
        }
        if (step === '@model') {
          config.model = target
          ready.value = true
          continue
        }
        if (step === '@edit') {
          addRoom(rectOf([-3, 0], [0, 3]))
          continue
        }
        if (step === '@other') {
          navigate(createProject('Other').id)
          input.value = 'Add a room named Private other thread'
          await request('send')
          navigate(project.id, id)
          continue
        }
        const n = store.data!.rooms.length
        const before = restoredTask(messages.value.at(-1))
        input.value = step
        await request('send')
        const result = messages.value.at(-1)!
        if (
          result.body.includes('?') &&
          ((before?.type && /what kind|what type/i.test(result.body)) ||
            (before?.width && before.length && /what width|what length/i.test(result.body)))
        )
          repeated++
        const delta = store.data!.rooms.length - n
        const permitted = !noEdit && step === steps.at(-1) && proposals === 1
        if (delta) accidental += permitted && delta > 0 ? delta - 1 : Math.abs(delta)
      }
      stop()
      assert(!leakedHistory)
      const last = messages.value.at(-1)!
      const task = restoredTask(last)
      if (noEdit)
        retained =
          scenario === 'edit'
            ? !task && last.body.includes('changed')
            : task?.relative === 'Right of Reception' && task.width === 3.5 && task.type === 'living'
      const completed = noEdit
        ? retained && proposals === 0
        : proposals === 1 && store.data!.rooms.length === 2 && last.kind === 'assistant'
      const extra = Math.max(0, requests - (noEdit ? 0 : injected ? 2 : 1))
      const recovered = feedbackSent && completed
      const row = {
        ...(model ? { durationMs, sentBytes, ...(measured ? { inputTokens, outputTokens, measured } : {}) } : {}),
        scenario,
        completed,
        repeated,
        retained,
        tools,
        correct,
        semantic,
        recovered,
        requests,
        extra,
        accidental
      }
      if (model || process.env.SF_TRACE) console.log(JSON.stringify(row))
      rows.push(row)
    }
  } finally {
    globalThis.fetch = original
  }
  return rows
}

// U04 only. Score a proposed template ID without constructing a form or dispatching an action.
import assert from 'node:assert/strict'
import { createProvider, discoverModels, localURL, type Provider } from '@/ai/providers/provider'
import { statistics, type Usage } from '@/ai/providers/contract'
import { fixture } from '@/ai/providers/fixtures'
import { rooms } from '@/ai/features/floor-planning/surfaces'
import { requirements, type RoomTask } from '@/ai/features/floor-planning/roomTask'
import { surfaceCases, surfaceFixture } from '@/ai/evaluation/evaluate-surfaces'
import { store } from '@/editor/store'

const tool = {
  type: 'function',
  function: {
    name: 'request_user_input',
    description: 'Select one registered input form. No edits.',
    parameters: {
      type: 'object',
      properties: { template: { type: 'string', enum: rooms.templates } },
      required: ['template'],
      additionalProperties: false
    }
  }
}
const policy =
  'Call request_user_input once. The project already contains a room. X and Y are required. For only type missing choose RoomTypePicker, only name RoomName, dimensions only DimensionInput, position only StartingPoint. For multiple groups choose RoomConfiguration. Do not fill in any values.'
const signal = new AbortController().signal
async function selectTemplate(provider: Provider, task: RoomTask) {
  const { call } = await provider.chat(
    [
      { role: 'system', content: policy },
      { role: 'user', content: JSON.stringify(requirements(task)) }
    ],
    [tool],
    signal
  )
  if (
    !call ||
    call.name !== tool.function.name ||
    !call.args ||
    typeof call.args !== 'object' ||
    Object.keys(call.args).length !== 1 ||
    !('template' in call.args)
  )
    return
  const choice = call.args.template
  if (typeof choice !== 'string' || !rooms.templates.includes(choice)) return
  return choice
}

export async function compare(model?: string, diagnostic = false) {
  if (model) assert((await discoverModels(localURL, signal)).includes(model))
  const scope = await surfaceFixture()
  const budget = diagnostic ? 2048 : 512
  const original = globalThis.fetch
  const rows = []
  try {
    for (const id of model ? (['lmstudio'] as const) : (['lmstudio', 'openai'] as const)) {
      const settings = {
        provider: id,
        model: model ?? 'fixture',
        url: localURL,
        key: id === 'openai' ? 'mock-key' : ''
      }
      const provider = createProvider(settings)
      let finish = ''
      let usage: Partial<Usage> = {}
      let expected = ''
      let bad = false
      globalThis.fetch = async (url, opts) => {
        const b = JSON.parse(String(opts?.body))
        assert.equal(b.tools.length, 1)
        assert.equal(b.tools[0].function.name, tool.function.name)
        if (!model) {
          const args = bad ? { template: expected, html: '<script>' } : { template: expected }
          return Response.json(fixture(settings, [{ name: tool.function.name, args }]))
        }
        const result = await original(url, {
          ...opts,
          body: JSON.stringify({ ...b, temperature: 0, max_tokens: budget })
        })
        const response = await result.clone().json()
        usage = statistics('chat', 0, 0, response.usage)
        finish = response.choices?.[0]?.finish_reason ?? 'unknown'
        return result
      }
      if (model && !diagnostic) await selectTemplate(provider, { ...scope, width: 3, length: 4 }).catch(() => undefined)
      for (const { round, name, task } of surfaceCases(scope, 5)) {
        expected = name
        usage = {}
        finish = ''
        const start = performance.now()
        // Live truncation is a measured failure. A broken mock or malformed call must still fail its check.
        const selected = model
          ? await selectTemplate(provider, task).catch(() => undefined)
          : await selectTemplate(provider, task)
        const row = {
          id,
          round,
          name,
          finish,
          budget,
          selected,
          valid: !!selected,
          correct: selected === name,
          ms: Math.round(performance.now() - start),
          prompt: usage.input,
          output: usage.output,
          reasoning: usage.reasoning
        }
        rows.push(row)
        if (model) console.log(JSON.stringify(row))
        else {
          assert(row.correct)
          bad = true
          assert.equal(await selectTemplate(provider, task), undefined)
          bad = false
        }
        assert.equal(store.data!.rooms.length, 1)
        if (diagnostic) break
      }
    }
  } finally {
    globalThis.fetch = original
  }
  assert.equal(rows.length, diagnostic ? (model ? 1 : 2) : (model ? 25 : 50))
  return rows
}

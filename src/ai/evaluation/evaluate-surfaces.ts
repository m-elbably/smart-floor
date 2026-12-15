// Offline by default. Only an explicitly selected discovered LM Studio ID enables inference.
import assert from 'node:assert/strict'
import { createProvider, discoverModels, localURL, type Provider } from '@/ai/providers/provider'
import { buildRoom, rooms } from '@/ai/features/floor-planning/surfaces'
import { action, channel } from '@/ai/a2ui/protocol'
import { mergeRoom, requirements, type RoomTask } from '@/ai/features/floor-planning/roomTask'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, store } from '@/editor/store'
import { rectOf, addRoom } from '@/editor/rooms'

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
const target = { name: 'Studio', type: 'living', width: 3.5, length: 3.5, x: 6, y: 0 }
const trials: [string, (keyof typeof target)[]][] = [
  ['RoomConfiguration', ['name', 'type', 'x', 'y']],
  ['RoomTypePicker', ['type']],
  ['RoomName', ['name']],
  ['DimensionInput', ['width', 'length']],
  ['StartingPoint', ['x', 'y']]
]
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
  const surface = buildRoom(task)
  // Untrusted selection cannot override the task. Fall back locally and never dispatch a command.
  return { choice, surface: surface?.component === choice ? surface : undefined }
}
export async function compare(model?: string, budget = 512, rounds = 5) {
  if (model) assert((await discoverModels(localURL, signal)).includes(model))
  process.chdir('public')
  await openDb()
  const project = createProject('Template evaluation')
  openProject(project.id)
  addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
  const scope = { project: project.id, floor: store.activeFloorId, revision: store.data!.project.updatedAt }
  const original = globalThis.fetch
  const rows = []
  try {
    for (const id of model ? (['lmstudio'] as const) : (['lmstudio', 'openai'] as const)) {
      const provider = createProvider({
        provider: id,
        model: model ?? 'fixture',
        url: localURL,
        key: id === 'openai' ? 'mock-key' : ''
      })
      let finish = ''
      let expected = '',
        usage: Record<string, number> = {},
        bad = false
      globalThis.fetch = async (url, opts) => {
        const b = JSON.parse(String(opts?.body))
        assert.equal(b.tools.length, 1)
        assert.equal(b.tools[0].function.name, 'request_user_input')
        if (!model)
          return Response.json({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'read',
                      type: 'function',
                      function: {
                        name: 'request_user_input',
                        arguments: JSON.stringify(
                          bad ? { template: expected, html: '<script>' } : { template: expected }
                        )
                      }
                    }
                  ]
                }
              }
            ]
          })
        const result = await original(url, {
          ...opts,
          body: JSON.stringify({ ...b, temperature: 0, max_tokens: budget })
        })
        const response = await result.clone().json()
        usage = response.usage ?? {}
        finish = response.choices?.[0]?.finish_reason ?? 'unknown'
        return result
      }
      if (model && rounds > 1) await selectTemplate(provider, { ...scope, width: 3, length: 4 }).catch(() => undefined)
      for (let round = 1; round <= rounds; round++)
        for (const [name, missing] of rounds === 1 ? trials.slice(0, 1) : trials) {
          expected = name
          const task: RoomTask = { ...scope, ...target }
          for (const k of missing) delete task[k]
          const start = performance.now()
          const local = buildRoom(task)!
          const buildMs = performance.now() - start
          assert.equal(local.component, expected)
          assert.deepEqual(local.initial, JSON.parse(JSON.stringify(requirements(task))))
          const handle = channel(rooms, local)
          const event = handle.read(JSON.stringify(action(local, rooms.submit, target)))!
          assert.deepEqual(requirements(mergeRoom(task, event.context).task), target)
          handle.close()
          usage = {}
          finish = ''
          const t = performance.now()
          const result = await selectTemplate(provider, task).catch(() => undefined)
          const row = {
            id,
            round,
            name,
            finish,
            budget,
            buildMs,
            selected: result?.choice,
            valid: !!result,
            correct: !!result?.surface,
            ms: Math.round(performance.now() - t),
            prompt: usage.prompt_tokens,
            output: usage.completion_tokens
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
        }
    }
  } finally {
    globalThis.fetch = original
  }
  return rows
}

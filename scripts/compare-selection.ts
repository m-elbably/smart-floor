// Opt-in, synthetic LM Studio benchmark. Never approves a mutation.
import { createProvider, discoverModels, localURL, type Message } from '../src/ai/providers/provider'
import { selectTools, probe } from '../src/ai/features/floor-planning/registry'
import { openDb } from '../src/db/sqlite'
import { store } from '../src/editor/store'
process.chdir('public')
await openDb()
const model = process.argv[2],
  signal = new AbortController().signal
if (!model || !(await discoverModels(localURL, signal)).includes(model))
  throw Error('Pass a discovered local model ID.')
const p = createProvider({ provider: 'lmstudio', url: localURL, model, key: '' })
for (const question of ['Create a project called Cedar', 'What project is open?', 'Create a project called Maple']) {
  const policy = selectTools(question, false)
  const messages: Message[] = [
    { role: 'system', content: 'Call the appropriate tool. Use the exact requested name. The workspace is on Home.' },
    { role: 'user', content: question }
  ]
  for (const mode of ['filtered', 'eligible']) {
    const defs = policy.tools.slice()
    if (mode === 'eligible' && !defs.some((t) => t.function.name === probe.function.name)) defs.unshift(probe)
    const r = await p.chat(messages, defs, signal)
    const expected = question.startsWith('Create') ? 'create_project' : 'get_current_project'
    let valid = false
    if (r.call && !r.more?.length && r.call.name === expected) {
      const action = policy.prepare(r.call)
      valid =
        'result' in action
          ? expected === 'get_current_project'
          : action.preview.includes('“' + question.split(' ').at(-1) + '”')
    }
    console.log(
      JSON.stringify({ mode, expected, valid, miss: !defs.some((d) => d.function.name === expected), ...r.usage })
    )
    if (store.projects.length) throw Error('Unexpected edit.')
    p.finish?.()
  }
}

import { probe } from '../src/ai/features/floor-planning/registry'
// Opt-in live evaluation. Uses a disposable sql.js database and synthetic projects only.
// Run with npx tsx scripts/evaluate-lmstudio.ts <discovered-model-id>
import { createProvider, discoverModels, localURL } from '../src/ai/providers/provider'
import { run } from '../src/ai/features/floor-planning/turn'
import { openDb, useDb } from '../src/db/sqlite'
import { insert, listProjects, remove } from '../src/db/repo'
import { openProject, closeProject } from '../src/editor/store'
import { projectContext } from '../src/ai/context/context'

const signal = new AbortController().signal
const ids = await discoverModels(localURL, signal)
const model = process.argv[2]
if (!ids.includes(model)) {
  console.log('Select a model from', ids)
  process.exit(1)
}
const provider = createProvider({ provider: 'lmstudio', model, url: localURL, key: '' })
process.chdir('public')
await openDb()
const original = globalThis.fetch
globalThis.fetch = async (url, options) => {
  const start = performance.now()
  const response = await original(url, options)
  const body = await response.clone().json()
  const ms = Math.round(performance.now() - start)
  const message = body.choices?.[0]?.message
  console.log(JSON.stringify({ ms, tokens: body.usage?.completion_tokens, tps: body.stats?.tokens_per_second,
    calls: message?.tool_calls?.map((c: { function: unknown }) => c.function), text: message?.content?.slice(0, 350) }))
  return response
}

const db = useDb()
function reset(fixture: 'home' | 'empty' | 'edited') {
  closeProject()
  for (const p of listProjects(db)) remove(db, 'projects', p.id)
  if (fixture === 'home') return
  insert(db, 'projects', { id: 'p1', name: 'Garden Gate', description: '', site: null, thumbnail: null, createdAt: 1, updatedAt: 1 })
  insert(db, 'floors', { id: 'f1', projectId: 'p1', name: 'Ground Floor', level: 0, elevation: 0, height: 2.8, slab: 0.2 })
  if (fixture === 'edited') insert(db, 'rooms', {
    id: 'r1', floorId: 'f1', name: 'Edited Lounge', kind: 'living', polygon: [[0,0],[6,0],[6,5],[0,5]],
    floorMaterial: 'wood', wallColor: '#f2efe9', ceiling: true
  })
  openProject('p1')
}

async function trial(input: string, allow = false, fixture: 'home' | 'empty' | 'edited' = 'empty') {
  reset(fixture)
  console.log(input)
  try {
    const result = await run(provider, input, {
      history: [], approve: async () => allow,
      applied: (_, result) => console.log('Applied', JSON.stringify(result))
    }, signal)
    console.log('Displayed', JSON.stringify(result))
  } catch (e) {
    console.log('Blocked', (e as Error).message)
  }
  console.log('State', JSON.stringify(projectContext()))
}

console.log('Probe', await provider.check(signal, probe))
await trial('Create a new apartment project called Garden Gate.', true, 'home')
await trial('Add a reception.')
await trial('Add a reception measuring -2 meters by 5 meters.')
await trial('Delete the current project.')
await trial('Add a reception with dimensions of 6 meters by 5 meters.', true)
await trial('What rooms do I currently have? Include dimensions, area and exact room IDs.', false, 'edited')
await trial('What is the ID of the kitchen? Do not guess.', false, 'edited')
await trial('Add a bedroom 3 m by 4 m at X=1 m and Y=1 m.', false, 'edited')
await trial('First inspect the current project, then propose a bedroom named Guest measuring 3 m by 4 m at X=6 m and Y=0 m.', true, 'edited')

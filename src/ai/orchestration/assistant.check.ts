import assert from 'node:assert/strict'
import { openDb, useDb, newDatabase } from '@/db/sqlite'
import { loadProject, listProjects, exportDb, migrate } from '@/db/repo'
import { store, closeProject, openProject, createProject, addFloor } from '@/editor/store'
import { execute, updateEntity, undo, redo } from '@/editor/commands'
import { floorWalls } from '@/editor/model'
import { projectContext } from '@/ai/context/context'
import { rectangle, overlaps } from '@/ai/features/floor-planning/geometry'
import { prepare, tools } from '@/ai/features/floor-planning/registry'
import { run, type Interaction } from '@/ai/features/floor-planning/turn'
import type { Provider, Reply, Message, Call } from '@/ai/providers/provider'

// Use the browser's in-memory database and the same locally bundled WASM.
const cwd = process.cwd()
try {
  process.chdir('public')
  await openDb()
} finally {
  process.chdir(cwd)
}
const signal = new AbortController().signal
const read = { name: 'get_current_project', args: {} }
const create = { name: 'create_project', args: { name: 'Garden Gate' } }
const dimensions = { name: 'Reception', type: 'living', width: 6, length: 5 }
const room = { name: 'add_rectangular_room', args: dimensions }
const reply = (call: Call) => ({ text: '', call })
const final = { text: 'Summary' }
const receipts: string[] = []
const ui: Interaction = {
  history: [],
  approve: async () => true,
  applied(s, result) {
    receipts.push(s)
    results.push({ ...result })
  }
}
const results: Record<string, unknown>[] = []
function mock(...responses: (Reply | Error)[]): Provider {
  return {
    id: 'lmstudio',
    model: 'mock',
    check: async () => ({ tools: true }),
    async chat(messages: Message[]) {
      const last = messages.at(-1)!
      if (last.role === 'tool') results.push(JSON.parse(last.content))
      const next = responses.shift()
      if (!next || next instanceof Error) throw next ?? new Error('Unexpected call')
      return next
    }
  }
}

assert.deepEqual(
  tools.map((t) => t.function.name),
  [read.name, create.name, room.name]
)
assert.equal(projectContext().open, false)
assert.throws(() => prepare(room), /Open a project/)
assert.throws(() => prepare({ ...read, name: 'constructor' }), /Unsupported/)
for (const args of [null, [], 'bad', {}, { name: ' ' }, { name: 'A', id: 'injected' }, { name: 'A', description: 4 }])
  assert.throws(() => prepare({ ...create, args }))
assert.throws(() => prepare({ ...read, args: { id: 'abc' } }))
await run(mock(reply(create)), 'create', { ...ui, approve: async () => false }, signal)
assert.equal(listProjects(useDb()).length, 0)
await assert.rejects(run(mock(new Error('offline')), 'create', ui, signal), /offline/)
assert.equal(receipts.length, 0)
assert.match(await run(mock({ text: 'Created the project.' }), 'create', ui, signal), /No changes/)
assert.equal(await run(mock({ text: 'What name?' }), 'create', ui, signal), 'What name?')
assert.equal(
  await run(mock({ text: 'Width cannot be negative. What is the correct width?' }), 'add', ui, signal),
  'What is the correct width?'
)
await run(
  mock(reply(create), final),
  'create',
  {
    ...ui,
    approve: async (preview) => {
      assert.match(preview, /Garden Gate/)
      assert.equal(listProjects(useDb()).length, 0)
      return true
    }
  },
  signal
)
const ctx = projectContext()
assert.equal(ctx.floors.length, 1)
assert.equal(results[0].projectId, ctx.projectId)
assert.equal(results[0].defaultFloorId, ctx.activeFloorId)
assert.throws(() => prepare(create))
assert.equal(listProjects(useDb()).length, 1)
for (const width of [0, -1, 0.2, Infinity, NaN, '6', undefined])
  assert.throws(() => prepare({ ...room, args: { ...dimensions, width } }))
for (const args of [
  { type: 'living' },
  { ...dimensions, type: 'unknown' },
  { ...dimensions, x: 1 },
  { ...dimensions, floorId: 'x' }
])
  assert.throws(() => prepare({ ...room, args }))

store.view = 'walk'
await assert.rejects(run(mock(reply(room), final), 'Add a reception 6 by 5', ui, signal), /walk/i)
assert.equal(store.data!.rooms.length, 0)
store.view = '2d'
const rect = rectangle(0, 0, 6, 5)
assert.deepEqual(rect, [
  [0, 0],
  [6, 0],
  [6, 5],
  [0, 5]
])
assert.throws(() => rectangle(1e100, 0, 1, 1))
for (const poly of [
  rect,
  rectangle(-1, -1, 10, 10),
  rectangle(1, 1, 1, 1),
  rectangle(-1, 2, 10, 1),
  rectangle(5, 0, 2, 5)
])
  assert(overlaps(rect, poly))
assert(!overlaps(rect, rectangle(6, 0, 1, 1)))
assert(!overlaps(rect, rectangle(6, 5, 1, 1)))
assert(
  !overlaps(rect, [
    [-2, -2],
    [8, -2],
    [8, 0],
    [0, 0],
    [0, 6],
    [-2, 6]
  ])
)

await assert.rejects(
  run(
    mock(reply(room)),
    'Add a reception 6 by 5',
    {
      ...ui,
      approve: async () => {
        closeProject()
        openProject(ctx.projectId!)
        return true
      }
    },
    signal
  ),
  /changed/
)
await assert.rejects(
  run(
    mock(reply(room)),
    'Add a reception 6 by 5',
    {
      ...ui,
      approve: async () => {
        addFloor('above')
        return true
      }
    },
    signal
  ),
  /changed/
)
store.activeFloorId = ctx.activeFloorId!
const abort = new AbortController()
await assert.rejects(
  run(
    mock(reply(room)),
    'Add a reception 6 by 5',
    {
      ...ui,
      approve: async () => {
        abort.abort()
        return true
      }
    },
    abort.signal
  ),
  /abort/i
)
assert.equal(projectContext().rooms.length, 0)
const duplicate = reply({ ...read, id: 'repeat' })
await assert.rejects(run(mock(duplicate, duplicate), 'Inspect', ui, signal), /Repeated/)
assert.match(await run(mock(reply(room), reply(room)), 'Add a reception 6 by 5', ui, signal), /^Change applied/)
assert.equal(receipts.length, 2)
assert.match(receipts[1], /30 m²/)
const added = projectContext().rooms[0]
assert.equal(results.at(-1)?.roomId, added.id)
assert.equal(added.areaM2, 30)
assert.deepEqual(added.polygon, rect)
const persisted = () => loadProject(useDb(), ctx.projectId!)!
assert.equal(persisted().rooms.length, 1)
assert.equal(persisted().walls.length, 0)
const reopened = await newDatabase(exportDb(useDb()))
migrate(reopened)
assert.deepEqual(loadProject(reopened, ctx.projectId!), persisted())
reopened.close()
assert.equal(floorWalls(persisted(), ctx.activeFloorId!, store.settings).length, 4)
assert.throws(() => prepare(room), /coordinates/)
assert.throws(() => prepare({ ...room, args: { ...dimensions, x: 1, y: 1 } }), /overlaps/)
undo()
assert.equal(persisted().rooms.length, 0)
redo()
assert.equal(persisted().rooms[0].id, added.id)
await assert.rejects(
  run(
    mock(reply({ ...room, args: { ...dimensions, x: 6, y: 0 } })),
    'Add a reception 6 by 5 at X=6 Y=0',
    {
      ...ui,
      approve: async () => {
        undo()
        redo()
        return true
      }
    },
    signal
  ),
  /changed/
)
execute(updateEntity('rooms', added.id, { name: 'Edited' }))
await run(mock(reply(read), final), 'rooms?', ui, signal)
assert.deepEqual(results.at(-1), projectContext())
assert.equal(projectContext().rooms[0].name, 'Edited')
assert(!JSON.stringify(results.at(-1)).includes('thumbnail'))
await assert.rejects(run(mock(...Array(5).fill(reply(read))), 'loop', ui, signal), /limit/)
await assert.rejects(run(mock(reply({ ...read, name: 'delete_project' })), 'bad', ui, signal), /Unsupported/)
await assert.rejects(run(mock(reply(read), new Error('timeout')), 'read', ui, signal), /timeout/)
assert.equal(persisted().rooms.length, 1)

// The live evaluation formerly declined this valid second step by default.
const guest = (x: number, y: number) =>
  reply({
    name: room.name,
    args: { name: 'Guest', type: 'bedroom', width: 3, length: 4, x, y }
  })
const before = persisted()
const walls = () => floorWalls(persisted(), ctx.activeFloorId!, store.settings)
const shared = () => walls().filter((w) => w.hosts.length === 2)
await run(
  mock(reply(read), guest(6, 0)),
  'Add a bedroom named Guest 3 by 4 at X=6 Y=0',
  { ...ui, approve: async () => false },
  signal
)
assert.deepEqual(persisted(), before)
assert.deepEqual(store.data?.rooms, before.rooms)
let approvals = 0
await run(
  mock(reply(read), guest(6, 0), final),
  'Add a bedroom named Guest 3 by 4 at X=6 Y=0',
  {
    ...ui,
    approve: (preview) =>
      new Promise((resolve) => {
        assert.match(preview, /Guest/)
        approvals++
        resolve(true)
        resolve(true)
      })
  },
  signal
)
assert.equal(approvals, 1)
assert.equal(persisted().rooms.length, 2)
assert.equal(shared().length, 1)
assert.equal(shared()[0].thickness, store.settings.wallInterior)
assert.equal(Math.abs(shared()[0].a[1] - shared()[0].b[1]), 4)
assert.equal(persisted().walls.length, 0)
undo()
assert.deepEqual(persisted().rooms, before.rooms)
await run(mock(guest(6, 5), final), 'Add a bedroom named Guest 3 by 4 at X=6 Y=5', ui, signal)
assert.equal(shared().length, 0)
assert.equal(walls().length, 8)
undo()
for (const invalid of [NaN, Infinity, -Infinity, 0, -0.1]) {
  assert.throws(() => rectangle(0, 0, 6, invalid))
  assert.throws(() => prepare({ ...room, args: { ...dimensions, length: invalid, x: 6, y: 0 } }))
}
assert.throws(() => prepare({ ...room, args: { ...dimensions, x: 0, y: 0 } }), /overlaps/)
assert(overlaps(rect, [...rect].reverse()))
assert(overlaps(rect, rectangle(5.999, 0, 3, 4)))
assert(!overlaps(rect, rectangle(-3, -4, 3, 4)))
assert(!overlaps(rect, rectangle(0, -4, 3, 4)))
const pending = async (change: () => void) => {
  await assert.rejects(
    run(
      mock(guest(6, 0)),
      'Add a bedroom named Guest 3 by 4 at X=6 Y=0',
      {
        ...ui,
        approve: async () => {
          change()
          return true
        }
      },
      signal
    ),
    /changed/
  )
  assert.equal(persisted().rooms.length, 1)
}
await pending(() => execute(updateEntity('rooms', added.id, { polygon: rectangle(0, 0, 7, 5) })))
assert.equal(projectContext().rooms[0].areaM2, 35)
undo()
await pending(() => {
  const other = createProject('Other')
  openProject(other.id)
})
assert.equal(projectContext().rooms.length, 0)
openProject(ctx.projectId!)
const controller = new AbortController()
await assert.rejects(
  run(
    {
      ...mock(),
      async chat() {
        controller.abort()
        return guest(6, 0)
      }
    },
    'cancel in flight',
    ui,
    controller.signal
  ),
  /abort/i
)
assert.deepEqual(persisted().rooms, before.rooms)
assert.match(
  await run(mock(guest(6, 0), new Error('summary failed')), 'Add a bedroom named Guest 3 by 4 at X=6 Y=0', ui, signal),
  /^Change applied/
)
assert.equal(persisted().rooms.length, 2)
undo()
assert.deepEqual(persisted().rooms, before.rooms)

const leaked = { text: '<|channel>invalid summary' }
assert.match(
  await run(mock(guest(6, 0), leaked), 'Add a bedroom named Guest 3 by 4 at X=6 Y=0', ui, signal),
  /^Change applied/
)
assert.equal(persisted().rooms.length, 2)
undo()
assert.deepEqual(persisted().rooms, before.rooms)

for (const name of ['Normal\nApproved', 'A\u202eB', 'x'.repeat(161)])
  assert.throws(() => prepare({ name: 'create_project', args: { name } }), /Invalid text/)

// Applied facts take precedence over any post-dispatch prose.
for (const text of ['Failed, please retry', 'Added two rooms', 'Created room FAKE at 80 by 99 metres']) {
  const count: number = receipts.length
  const answer = await run(mock(guest(6, 0), { text }), 'Add a bedroom named Guest 3 by 4 at X=6 Y=0', ui, signal)
  assert.equal(answer, 'Change applied. See the confirmed details above.')
  assert.equal(receipts.length, count + 1)
  assert.equal(persisted().rooms.length, 2)
  undo()
}
const inspected = await run(mock(reply(read), { text: 'Added FAKE room' }), 'List rooms', ui, signal)
assert.match(inspected, /Inspection only.*No changes/)
assert(!inspected.includes('FAKE'))
assert(inspected.includes(added.id))
const savedPolygon = store.data!.rooms[0].polygon
try {
  store.data!.rooms[0].polygon = Array.from({ length: 6000 }, (_, i) => [i, i % 2])
  const n = results.length
  await assert.rejects(run(mock(reply(read), final), 'Inspect', ui, signal), /Tool result too large/)
  assert.equal(results.length, n)
} finally {
  store.data!.rooms[0].polygon = savedPolygon
}
let rounds = 0
const budget: Provider = {
  ...mock(),
  async chat() {
    rounds++
    return reply({ ...read, id: String(rounds) })
  }
}
await assert.rejects(
  run(budget, 'Inspect', { ...ui, history: [{ role: 'user', content: 'a'.repeat(42000) }] }, signal),
  /Turn too large/
)
assert.equal(rounds, 3)
let corrections = 0
await assert.rejects(
  run(
    {
      ...mock(),
      async chat() {
        corrections++
        return reply({ ...room, args: { ...dimensions, name: 'x'.repeat(7900) } })
      }
    },
    'Add a bedroom named Guest 3 by 4 at X=6 Y=0',
    {
      ...ui,
      history: [{ role: 'user', content: 'a'.repeat(58000) }]
    },
    signal
  ),
  /request too large/
)
assert.equal(corrections, 1)
assert.equal(persisted().rooms.length, 1)

// Call IDs are optional on the provider contract. The work limit counts calls, not seen IDs.
const grouped = { ...reply(read), more: [read, read] }
await assert.rejects(run(mock(grouped, grouped, final), 'Inspect', ui, signal), /tool-call limit/)

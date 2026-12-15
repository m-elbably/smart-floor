import assert from 'node:assert/strict'
import { buildRoom, rooms } from '@/ai/features/floor-planning/surfaces'
import { action, channel } from '@/ai/a2ui/protocol'
import { mergeRoom, requirements, type RoomTask } from '@/ai/features/floor-planning/roomTask'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, store } from '@/editor/store'
import { rectOf, addRoom } from '@/editor/rooms'

const target = { name: 'Studio', type: 'living', width: 3.5, length: 3.5, x: 6, y: 0 }
const trials: [string, (keyof typeof target)[]][] = [
  ['RoomConfiguration', ['name', 'type', 'x', 'y']],
  ['RoomTypePicker', ['type']],
  ['RoomName', ['name']],
  ['DimensionInput', ['width', 'length']],
  ['StartingPoint', ['x', 'y']]
]

export async function surfaceFixture() {
  process.chdir('public')
  await openDb()
  const project = createProject('Template evaluation')
  openProject(project.id)
  addRoom(rectOf([0, 0], [6, 5]), { name: 'Reception', kind: 'living' })
  return { project: project.id, floor: store.activeFloorId, revision: store.data!.project.updatedAt }
}

export function* surfaceCases(scope: Awaited<ReturnType<typeof surfaceFixture>>, rounds: number) {
  for (let round = 1; round <= rounds; round++) {
    for (const [name, missing] of trials) {
      const task: RoomTask = { ...scope, ...target }
      for (const k of missing) delete task[k]
      yield { round, name, task }
    }
  }
}

// Preserve the original five cases and ten repetitions without constructing a provider.
export async function checkSurfaces() {
  const scope = await surfaceFixture()
  const original = globalThis.fetch
  let calls = 0
  let count = 0
  globalThis.fetch = async () => {
    calls++
    throw Error('Unexpected network request during local form selection.')
  }
  try {
    for (const { name, task } of surfaceCases(scope, 10)) {
      const local = buildRoom(task)!
      assert.equal(local.component, name)
      assert.deepEqual(local.initial, JSON.parse(JSON.stringify(requirements(task))))
      const handle = channel(rooms, local)
      const raw = JSON.stringify(action(local, rooms.submit, target))
      const event = handle.read(raw)!
      assert.deepEqual(requirements(mergeRoom(task, event.context).task), target)
      handle.close()
      assert(!handle.read(raw))
      assert.equal(store.data!.rooms.length, 1)
      count++
    }
    assert.equal(calls, 0)
    assert.equal(count, 50)
    return { count, correct: count, calls }
  } finally {
    globalThis.fetch = original
  }
}

import assert from 'node:assert/strict'
import { openDb } from '@/db/sqlite'
import { loadProject } from '@/db/repo'
import {
  store,
  createProject,
  openProject,
  addFloor,
  duplicateFloorAbove,
  updateFloor,
  moveFloor,
  removeFloor
} from './store'
import { undo, redo, history } from './commands'
import { addRoom, rectOf } from './rooms'
process.chdir('public')
const db = await openDb()
const project = createProject('Stack')
openProject(project.id)
const data = store.data!,
  base = store.activeFloorId
const room = addRoom(rectOf([0, 0], [5, 3]))
const snapshot = () => {
  const persisted = loadProject(db, project.id)
  assert.deepEqual(persisted, data)
  return JSON.stringify([persisted, history, store.activeFloorId, store.selection])
}
function fault(event: string, run: () => void) {
  const before = snapshot()
  db.run('CREATE TRIGGER stackFault BEFORE ' + event + " BEGIN SELECT RAISE(ABORT,'stack fixture'); END")
  try {
    assert.throws(run, /stack fixture/)
    assert.equal(snapshot(), before)
  } finally {
    db.run('DROP TRIGGER stackFault')
  }
}
for (const event of ['INSERT ON floors', 'UPDATE ON floors', 'INSERT ON rooms', 'UPDATE ON projects'])
  fault(event, () => duplicateFloorAbove(base))
duplicateFloorAbove(base)
const copy = store.activeFloorId
assert.notEqual(copy, base)
assert.notEqual(data.rooms[1].id, room.id)
fault('DELETE ON floors', undo)
undo()
assert.equal(store.activeFloorId, base)
fault('INSERT ON rooms', redo)
redo()
assert.equal(store.activeFloorId, copy)
addFloor('below')
assert.equal(data.floors[0].level, -1)
updateFloor(base, { height: 3.2, slab: 0.3 })
moveFloor(base, 1)
fault('UPDATE ON projects', () => removeFloor(copy))
removeFloor(copy)
assert.equal(data.rooms.length, 1)
fault('INSERT ON rooms', undo)
undo()
assert.equal(data.rooms.length, 2)
snapshot()

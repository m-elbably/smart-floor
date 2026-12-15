import assert from 'node:assert/strict'
import { computed } from 'vue'
import { RollbackError, exportDb, update, loadProject, FLOOR_TABLES, type ProjectData } from '@/db/repo'
import { openDb, newDatabase, useDb, onSaveState, save } from '@/db/sqlite'
import { createProject, openProject, store } from './store'
import { addEntity, batch, execute, undo, redo, history, preview, updateEntity, updateProjectCmd, locate } from './commands'
import { copy, paste, deleteSelection } from './clipboard'
import { addRoom, rectOf } from './rooms'
import { attachTools, setTool, onPointer } from './tools'
import './tools/room'

process.chdir('public')
// Fail the first integrity check before publishing a connection. All waiters
// must see that same failure, and a fresh concurrent attempt must succeed.
const seed = await newDatabase()
const prototype: typeof seed = Object.getPrototypeOf(seed)
seed.close()
const initialExec = prototype.exec
let attempts = 0
try {
  prototype.exec = function (sql, ...args) {
    if (sql === 'PRAGMA integrity_check') {
      attempts++
      this.close()
      throw new Error('Synthetic open failure')
    }
    return initialExec.call(this, sql, ...args)
  }
  const failed = await Promise.allSettled([openDb(), openDb()])
  for (const result of failed) {
    assert(result.status === 'rejected')
    assert.match(result.reason.message, /Synthetic open failure/)
  }
  assert.equal(attempts, 1)
  assert.throws(useDb, /not open/)
} finally {
  prototype.exec = initialExec
}
const [db, concurrent] = await Promise.all([openDb(), openDb()])
assert.strictEqual(concurrent, db)
assert.strictEqual(useDb(), db)
openProject(createProject('Transaction checks').id)
// A remounted root must save the same connection used by the bound editor commands.
const reopened = await openDb()
assert.equal(reopened === db, true, 'Remount replaced the editor database')
assert.deepEqual(loadProject(reopened, store.data!.project.id), store.data)
let dirty = 0
let saveErrors = 0
onSaveState(state => {
  if (state === 'dirty') dirty++
  if (state === 'error') saveErrors++
})
const data = () => store.data!
const read = () => loadProject(db, data().project.id)!
function normalized(p: ProjectData) {
  const copy: ProjectData = JSON.parse(JSON.stringify(p))
  for (const table of FLOOR_TABLES) copy[table].sort((a,b) => a.id.localeCompare(b.id))
  return copy
}
function snapshot() {
  const saved = normalized(read())
  assert.deepEqual(normalized(data()), saved)
  assert(store.selection.every(id => locate(id)))
  return { saved, order: FLOOR_TABLES.map(t => data()[t].map(e => e.id)),
    selection: [...store.selection], history: { ...history }, dirty }
}
function failure(event: string, run: () => void, before = snapshot()) {
  db.run("CREATE TRIGGER fault BEFORE " + event + " BEGIN SELECT RAISE(ABORT,'fixture'); END")
  try {
    assert.throws(run, /fixture/)
    assert.deepEqual(snapshot(), before)
  } finally {
    db.run('DROP TRIGGER fault')
  }
}
function success(run: () => void) {
  const before = snapshot()
  run()
  const after = snapshot()
  assert(after.saved.project.updatedAt > before.saved.project.updatedAt)
  assert.equal(dirty, before.dirty + 1)
  return after
}
const polygon = rectOf([0,0],[3,4])
const floorId = store.activeFloorId
const room = (id: string) => addEntity('rooms', { id, floorId, name: id, kind: 'generic',
  polygon, ceiling: true, floorMaterial: 'wood', wallColor: '#fff' })
const pair = batch('Pair', [room('A'), batch('Nested', [room('B')])])
const add = () => execute(pair)
failure('INSERT ON rooms', add)
failure("INSERT ON rooms WHEN NEW.id='B'", add)
failure('UPDATE ON projects', add)
assert.equal(success(add).history.undo, 'Pair')
store.selection = ['A','B']
failure("DELETE ON rooms WHEN OLD.id='A'", undo)
assert.equal(success(undo).history.redo, 'Pair')
assert.deepEqual(store.selection, [])
failure("INSERT ON rooms WHEN NEW.id='B'", redo)
for (let i = 0; i < 3; i++) {
  assert.deepEqual(success(redo).order[0], ['A','B'])
  assert.equal(success(undo).order[0].length, 0)
}
success(redo)
const manual = () => addRoom(polygon, { name: 'C', id: 'C' })
failure('INSERT ON rooms', manual)
success(manual)
failure('DELETE ON rooms', undo)
assert.deepEqual(success(undo).order[0], ['A','B'])
assert.deepEqual(success(redo).order[0], ['A','B','C'])
store.selection = ['C']
const edit = () => execute(updateEntity('rooms','C',{ name:'Edited' },{ name:'C' }))
const prior = snapshot()
preview('rooms','C',{ name:'Dragging' })
failure('UPDATE ON rooms', edit, prior)
assert.equal(success(edit).saved.rooms[2].name, 'Edited')
failure('UPDATE ON rooms', undo)
success(undo)
failure('UPDATE ON rooms', redo)
success(redo)
const site = () => execute(updateProjectCmd({ site: polygon }))
failure('UPDATE OF updatedAt ON projects', site)
success(site)
success(undo)
store.selection = ['A','B']
assert(copy())
const duplicate = () => paste([10,10])
failure('INSERT ON rooms WHEN (SELECT count(*) FROM rooms)=4', duplicate)
const pasted = success(duplicate)
assert.equal(pasted.selection.length, 2)
success(undo)
assert.deepEqual(success(redo).order, pasted.order)
store.selection = pasted.selection
failure("DELETE ON rooms WHEN OLD.id='" + pasted.selection[1] + "'", deleteSelection)
success(deleteSelection)
assert.deepEqual(success(undo).order, pasted.order)
success(redo)
success(() => execute(addEntity('openings', { id:'door', floorId, host:{roomId:'C',edge:0},
  along:1, kind:'door', preset:'single', width:.9, height:2, sill:0, props:{} })))
store.selection = ['C']
failure('DELETE ON rooms', deleteSelection)
assert.equal(success(deleteSelection).saved.openings.length, 0)
assert.equal(success(undo).saved.openings[0].id, 'door')

// Dispatch the registered stamp tool with only rendering and hit testing stubbed.
const detach = attachTools({ ppm: () => 50, pick: () => null } as unknown as Parameters<typeof attachTools>[0],
  { set() {} } as unknown as Parameters<typeof attachTools>[1])
store.toolOptions.template = 'lshape'
setTool('template')
const event = { altKey:true, offsetX:1, offsetY:1 } as MouseEvent
onPointer('move',event,[22,22])
const stamp = () => onPointer('up',event,[22,22])
failure('INSERT ON items WHEN (SELECT count(*) FROM items)=1', stamp)
const placed = success(stamp)
assert(placed.saved.items.length > 1)
failure('DELETE ON rooms', undo)
assert.equal(success(undo).saved.items.length, 0)
failure('INSERT ON items', redo)
assert.deepEqual(success(redo).order, placed.order)
detach()
// Exercise automatic SQLite rollback and a failed rollback with a transaction
// still open. Reading that same connection would return a phantom first insert.
const inspector = computed(() => store.selection.map(id => locate(id)).filter(row => row !== null))
const projectId = data().project.id
for (const automatic of [true, false]) {
  const selected = addRoom(polygon).id
  const before = snapshot()
  assert.equal(inspector.value[0].e.id, selected)
  const exec = db.exec
  const nested = batch('Partial', [room('first'), batch('Inner', [room('second')])])
  if (automatic) {
    db.run("CREATE TRIGGER uncertain BEFORE DELETE ON rooms BEGIN SELECT RAISE(ROLLBACK,'fixture'); END")
  } else {
    db.run("CREATE TRIGGER uncertain BEFORE INSERT ON rooms WHEN NEW.id='second' BEGIN SELECT RAISE(ABORT,'fixture'); END")
    db.exec = function(sql, ...args) {
      if (sql === 'ROLLBACK') throw new Error('Rollback unavailable')
      return exec.call(this, sql, ...args)
    }
  }
  try {
    assert.throws(automatic ? undo : () => execute(nested), (err) => err instanceof RollbackError && /History cleared/.test(err.message))
    assert.equal(store.data, null)
    assert.equal(store.recovery?.projectId, projectId)
    assert.equal(inspector.value.length, 0)
    assert.equal(locate(selected), null)
    assert.deepEqual(history, { undo: '', redo: '' })
    assert.equal(dirty, before.dirty)
    assert.throws(() => execute(nested), /No project bound/)
    assert.throws(() => useDb(), /unavailable/)
    assert.throws(() => loadProject(db, projectId), /unavailable/)
    assert.throws(() => update(db, 'rooms', selected, {name:'Blocked'}), /unavailable/)
    assert.throws(() => exportDb(db), /unavailable/)
    const errors = saveErrors
    const log = console.error
    try {
      console.error = (label, error) => {
        assert.equal(label, 'Save failed')
        assert.match(String(error), /unavailable/)
      }
      await assert.rejects(save(), /unavailable/)
    } finally {
      console.error = log
    }
    assert.equal(saveErrors, errors + 1)
    if (!automatic) {
      // Raw SQL only for fault verification. The editor must never see this row.
      assert.equal(exec.call(db, "SELECT count(*) FROM rooms WHERE id='first'")[0].values[0][0], 1)
      assert.throws(() => openProject(projectId), /remains paused/)
      assert.equal(store.data, null)
      assert.throws(() => useDb(), /unavailable/)
      assert.equal(dirty, before.dirty)
    }
  } finally {
    db.exec = exec
  }
  openProject(projectId)
  db.run('DROP TRIGGER uncertain')
  assert.equal(store.recovery, null)
  assert.deepEqual(snapshot().saved, before.saved)
  assert.deepEqual(history, { undo: '', redo: '' })
  store.selection = [selected]
  assert.equal(inspector.value[0].e.id, selected)
  const edited = success(() => execute(updateEntity('rooms', selected, {name:'Recovered'})))
  assert.equal(locate(selected)?.t, 'rooms')
  assert.equal(data().rooms.find(row => row.id === selected)?.name, 'Recovered')
  const reopened = await newDatabase(exportDb(db))
  assert.deepEqual(normalized(loadProject(reopened, projectId)!), edited.saved)
  reopened.close()
  success(undo)
  success(redo)
}
await save()

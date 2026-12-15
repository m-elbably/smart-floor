import assert from 'node:assert/strict'
import { openDb, useDb, newDatabase, save, onSaveState } from './sqlite'
import { exportDb, listProjects, loadProject, tx } from './repo'
import { begin, threads } from './conversations'
import { createProject, openProject, closeProject, recoverWorkspace, store } from '@/editor/store'
import { history, locate } from '@/editor/commands'
import { addRoom, rectOf } from '@/editor/rooms'
import * as session from '@/ai/conversation/session'

process.chdir('public')
const db = await openDb()
const states: string[] = []
onSaveState(state => states.push(state))
const original = createProject('Original').id
openProject(original)
const room = addRoom(rectOf([0, 0], [3, 4]))
closeProject()
session.config.model = 'fixture'
session.ready.value = true
let requests = 0
const fetch = globalThis.fetch
globalThis.fetch = async () => {
  requests++
  throw new Error('Unexpected inference')
}
const turn = { conversationId: 'committed', turnId: 'initial', provider: 'local', model: '' }
begin(db, turn, null, 'Existing message', true)

// The failure belongs to the app connection. A separate database must not
// suspend Home even when its own transaction becomes unavailable.
const isolated = await newDatabase()
assert.throws(() => tx(isolated, () => {
  isolated.exec('ROLLBACK')
  throw new Error('fixture')
}), /rollback/)
isolated.close()
assert.equal(store.recovery, null)

try {
  for (const source of ['home', 'home chat', 'project chat']) {
    for (const automatic of [true, false]) {
      const project = source === 'project chat' ? original : null
      if (project) {
        openProject(project)
        addRoom(rectOf([5, 0], [8, 4]))
        assert(history.undo)
      }
      session.resume()
      session.select()
      const before = listProjects(db)
      const rows = threads(db)
      const rooms = loadProject(db, original)!.rooms
      const table = source === 'home' ? 'floors' : 'conversationMessages'
      db.exec(`CREATE TEMP TRIGGER fault BEFORE INSERT ON ${table}
        BEGIN SELECT RAISE(${automatic ? 'ROLLBACK' : 'ABORT'},'fixture'); END`)
      const exec = db.exec
      if (!automatic) db.exec = function(sql, ...args) {
        if (sql === 'ROLLBACK') throw new Error('Rollback unavailable')
        return exec.call(this, sql, ...args)
      }
      try {
        if (source === 'home') assert.throws(() => createProject('Partial'), /rollback/)
        else {
          session.input.value = 'Inspect the project'
          await session.request('send')
        }
        assert.deepEqual(store.recovery, { projectId: project })
        assert.equal(store.data, null)
        assert.deepEqual(store.selection, [])
        assert.equal(locate(room.id), null)
        assert.deepEqual(history, { undo: '', redo: '' })
        assert.equal(session.messages.value.length, 0)
        assert.equal(session.threads.value.length, 0)
        assert.equal(session.proposal.value, '')
        assert.equal(requests, 0)
        assert.throws(useDb, /unavailable/)
        if (!project) assert.throws(() => openProject(original), /unavailable/)
        assert.throws(() => createProject('Blocked'), /unavailable/)
        assert.throws(() => exportDb(db), /unavailable/)
        const log = console.error
        try {
          console.error = (_, error) => assert.match(String(error), /unavailable/)
          await assert.rejects(save(), /unavailable/)
        } finally {
          console.error = log
        }
        assert.equal(states.at(-1), 'error')
        if (!automatic) {
          // Inspect the injected fault directly. App-level reads must stay blocked.
          const parent = source === 'home' ? 'projects' : 'conversations'
          const count = source === 'home' ? before.length : rows.length
          assert.equal(exec.call(db, 'SELECT count(*) FROM ' + parent)[0].values[0][0], count + 1)
          assert.throws(recoverWorkspace, /remains paused/)
          assert.deepEqual(store.recovery, { projectId: project })
          assert.throws(useDb, /unavailable/)
          assert.equal(states.at(-1), 'error')
        }
      } finally {
        db.exec = exec
      }
      recoverWorkspace()
      db.exec('DROP TRIGGER fault')
      assert.equal(store.recovery, null)
      assert.equal(session.owner(), project)
      assert.deepEqual(store.projects, before)
      assert.deepEqual(threads(db), rows)
      assert.deepEqual(session.threads.value, rows)
      assert.equal(session.messages.value.length, project ? 0 : 1)
      assert.deepEqual(loadProject(db, original)!.rooms, rooms)
      assert.deepEqual(history, { undo: '', redo: '' })
      assert.equal(states.at(-1), 'dirty')
      await save()
      assert.equal(states.at(-1), 'saved')
      if (!project) openProject(original)
      assert(locate(room.id))
      closeProject()
      const added = createProject('After recovery')
      await save()
      const snapshot = await newDatabase(exportDb(db))
      assert.equal(loadProject(snapshot, added.id)!.floors.length, 1)
      assert.deepEqual(loadProject(snapshot, original)!.rooms, rooms)
      assert.deepEqual(threads(snapshot), rows)
      snapshot.close()
    }
  }
} finally {
  globalThis.fetch = fetch
}

for (const fail of ['missing', 'reload']) {
  const id = createProject('Recovery destination').id
  openProject(id)
  assert.throws(() => tx(db, () => { db.exec('ROLLBACK'); throw Error('uncertain') }), /confirm/)
  assert(store.recovery)
  if (fail === 'missing') db.run('DELETE FROM projects WHERE id=?', [id])
  else db.run('DELETE FROM floors WHERE projectId=?', [id])
  recoverWorkspace()
  assert.equal(store.recovery, null)
  assert.equal(store.data, null)
  assert.match(store.notice.text, /Home/)
  assert.deepEqual(history, { undo: '', redo: '' })
  await save()
}

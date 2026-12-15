import assert from 'node:assert/strict'
import initSqlJs from 'sql.js'
import { migrations } from './migrations'
import * as repo from './repo'
import * as chat from './conversations'
import { openDb, useDb } from './sqlite'
import { exportProject, importProject } from '@/export/project'

const SQL = await initSqlJs()
const legacy = new SQL.Database()
legacy.exec(migrations[0] + 'PRAGMA user_version=1')
repo.insert(legacy, 'projects', {
  id: 'p',
  name: 'Flat',
  description: '',
  site: null,
  thumbnail: null,
  createdAt: 1,
  updatedAt: 1
})
repo.insert(legacy, 'floors', {
  id: 'ground', projectId:'p',name:'Ground',level:0,elevation:0,height:2.8,slab:0.2
})
const bytes = legacy.export()
legacy.exec('CREATE TABLE conversationMessages (id TEXT)')
assert.throws(() => repo.migrate(legacy))
assert.equal(legacy.exec('PRAGMA user_version')[0].values[0][0], 1)
assert.throws(() => legacy.exec('SELECT * FROM conversations'))
const db = new SQL.Database(bytes)
repo.migrate(db)
repo.migrate(db)
assert.equal(repo.listProjects(db)[0].name, 'Flat')
const turn = { conversationId: 'c', turnId: 't', provider: 'local', model: 'test' }
chat.begin(db, turn, 'p', 'Private title', true)
repo.tx(db, () => chat.append(db, turn, 'assistant', 'secret_100%'))
assert.equal(chat.threads(db, '_100%').length, 1)
assert.equal(chat.threads(db, 'x100%').length, 0)
assert.deepEqual(
  chat.entries(db, 'c').map((e) => e.seq),
  [1, 2]
)
assert.equal(chat.entries(db, 'c', 1)[0].seq, 2)
chat.manage(db, 'c', 'rename', 'Renamed')
chat.manage(db, 'c', 'archive')
assert.equal(chat.threads(db, 'Renamed').length, 0)
assert.equal(chat.threads(db, 'Renamed', 1, true).length, 1)
assert.throws(() => chat.begin(db, turn, 'p', 'new', false))
chat.manage(db, 'c', 'restore')
repo.duplicateProject(db, 'p', 'Copy')
assert.equal(chat.threads(db).length, 1)
const full = repo.exportDb(db)
repo.remove(db, 'projects', 'p')
assert.equal(chat.entries(db, 'c').length, 0)
assert.deepEqual(db.exec('PRAGMA foreign_key_check'), [])
process.chdir('public')
await openDb()
await importProject(bytes)
const [id] = await importProject(full)
assert.equal(chat.threads(useDb()).length, 0)
chat.begin(useDb(), turn, id, 'Sentinel', true)
repo.setSetting(useDb(), 'aiProvider', { provider: 'lmstudio', model: 'fixture' })
const exported = new SQL.Database(await exportProject(id))
assert.equal(chat.threads(exported).length, 0)
assert.equal(repo.getSetting(exported, 'aiProvider', null), null)
assert.equal(chat.entries(exported, 'c').length, 0)
chat.manage(useDb(), 'c', 'delete')
assert(repo.get(useDb(), 'projects', id))

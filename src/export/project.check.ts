import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { openDb, newDatabase } from '@/db/sqlite'
import { migrate, listProjects, loadProject, exportDb } from '@/db/repo'
import { importProject, exportProject } from './project'
process.chdir('public')
const db = await openDb()
const sample = readFileSync('sample.smartfloor')
const source = await newDatabase(Uint8Array.from(sample))
migrate(source)
source.run("INSERT INTO conversations VALUES ('private',null,'never transfer',1,1,null)")
const valid = exportDb(source)
const before = listProjects(db)
for (const sql of [
  'DELETE FROM floors',
  'PRAGMA user_version = 100',
  "UPDATE rooms SET polygon='[[0,0],[1,1],[1,0],[0,1]]'",
  "UPDATE rooms SET polygon='oops'",
  'UPDATE rooms SET ceiling=2',
  "UPDATE items SET scale='[-1,0,99]'",
  "UPDATE openings SET host='{}'",
  'UPDATE floors SET height=1e999',
  "PRAGMA foreign_keys=OFF; UPDATE rooms SET floorId='absent'",
  "INSERT INTO projects(id,name,createdAt,updatedAt) VALUES ('broken','Zero floors',1,1)"
]) {
  const scratch = await newDatabase(valid.slice())
  scratch.exec(sql)
  await assert.rejects(importProject(exportDb(scratch)), sql)
  assert.deepEqual(listProjects(db), before)
  scratch.close()
}
await assert.rejects(importProject(new Uint8Array([1, 2, 3])))
const [id] = await importProject(sample)
const [copy] = await importProject(await exportProject(id))
assert.notEqual(id, copy)
assert.notEqual(loadProject(db, id)!.rooms[0].id, loadProject(db, copy)!.rooms[0].id)
await importProject(valid)
assert.equal(db.exec('SELECT * FROM conversations').length, 0)
source.exec(
  "INSERT INTO projects(id,name,createdAt,updatedAt) VALUES ('second','Second',0,0); " +
    "INSERT INTO floors(id,projectId,name,level,elevation) VALUES ('second-floor','second','Ground',0,0)"
)
db.exec(
  "CREATE TRIGGER second BEFORE INSERT ON projects WHEN (SELECT COUNT(*) FROM projects)>3 BEGIN SELECT RAISE(ABORT,'fault'); END"
)
await assert.rejects(importProject(exportDb(source)), /fault/)
assert.equal(listProjects(db).length, 3)
source.close()

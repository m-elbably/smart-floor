import assert from 'node:assert/strict'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, store } from '@/editor/store'
import { CATALOG } from '@/catalog'
import { inspect } from './readers'
import { addRoom, rectOf } from '@/editor/rooms'
process.chdir('public')
await openDb()
assert(!inspect('list catalog'))
openProject(createProject('Fixture').id)
const room = addRoom(rectOf([0, 0], [6, 5]), { name: 'Guest', kind: 'bedroom' })
assert(inspect('show room details')?.includes(room.id))
assert(inspect('list walls')?.includes(room.id))
assert(inspect('show summary')?.includes('30 m²'))
for (const k of [
  'zones',
  'stairs',
  'doors',
  'windows',
  'selection',
  'templates',
  'site',
  'fences',
  'openings',
  'materials',
  'quantities',
  'floor details',
  'items'
])
  assert(inspect('list ' + k))
const pages = Array.from({ length: Math.ceil(CATALOG.length / 8) }, (_, i) =>
  inspect('list catalog page ' + (i + 1))
).join('\n')
for (const item of CATALOG) assert(pages.includes(' · ' + item.id + ' · '))
assert(!inspect('list catalog page -1'))
assert(!inspect('list furniture then delete'))
openProject(createProject('Empty').id)
assert(!inspect('list room details')?.includes(room.id))
assert.equal(store.data!.rooms.length, 0)

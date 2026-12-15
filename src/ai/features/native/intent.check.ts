import assert from 'node:assert/strict'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, closeProject, store } from '@/editor/store'
import { editorIntent } from './intent'
import { updateTask } from '../floor-planning/roomTask'
import { nativeInventory } from './tasks'
import { homeTools } from './domain'
import { readerCommands } from './readers'
import { handoffs } from './workspace'

process.chdir('public')
await openDb()
const home = editorIntent('A darker appearance would help')
const options = home.definition.function.parameters.properties.operation.enum!
for (const { id } of nativeInventory) assert.equal(options.includes(id), homeTools.has(id))
assert.throws(() => home.resolve({ operation: 'add_zone' }))
openProject(createProject('Fixture').id)
const route = editorIntent('Could we get a sofa here?')
const offered = route.definition.function.parameters.properties.operation.enum!
assert.equal(new Set(offered).size, offered.length)
for (const { id } of nativeInventory) {
  assert(offered.includes(id), id)
  const result = route.resolve({ operation: id })
  assert('local' in result, id)
  if (result.local.draft) assert.equal(result.local.draft.operation, id)
  else assert.equal(id, 'edit_selection')
}
for (const operation of readerCommands()) {
  const result = route.resolve({ operation })
  assert('reading' in result && result.reading !== 'No matching details.', operation)
}
for (const operation of handoffs()) {
  const result = route.resolve({ operation })
  assert('control' in result && result.control === operation, operation)
}
const sofa = route.resolve({ operation: 'place_item' })
assert('local' in sofa && sofa.local.draft?.values.query === 'sofa')
const changeType = 'Change the room type from living to office'
assert.equal(updateTask(changeType).fallback, true)
assert(!updateTask('Add a kitchen or bedroom 3 by 4').fallback)
const retype = editorIntent(changeType).resolve({ operation: 'retype_room' })
assert('local' in retype && retype.local.draft?.operation === 'retype_room')
assert.equal(retype.local.draft.values.kind, undefined)
const arabic = editorIntent('غير مظهر التطبيق للوضع الداكن').resolve({ operation: 'theme' })
assert('local' in arabic && arabic.local.state === 'collect')
assert('room' in route.resolve({ operation: 'rectangular_room' }))
for (const args of [
  null,
  [],
  { operation: 'constructor' },
  { operation: 'approve' },
  { operation: 'open project' },
  { operation: 'remove_room', target: 'x' },
  { operation: 'add_wall', detail: 4 },
  { operation: 'place_item', detail: 'sofa' },
  { operation: 'place_item', detail: 'invented' }
])
  assert.throws(() => route.resolve(args))
assert.equal(store.data!.items.length, 0)
closeProject()
assert.throws(() => route.resolve({ operation: 'add_wall' }))

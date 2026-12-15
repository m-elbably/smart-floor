import assert from 'node:assert/strict'
import { selectTools, tools } from '@/ai/features/floor-planning/registry'
import { discover, type Operation } from './discovery'
import { openDb } from '@/db/sqlite'
import { createProject, openProject } from '@/editor/store'
import { bytes, chatPayload } from '../providers/provider'

process.chdir('public')
await openDb()
let permitted = true
const op: Operation = {
  definition: tools[0],
  feature: 'test',
  effect: 'read',
  scope: 'workspace',
  result: 'context',
  eligible: () => permitted,
  prepare() {
    return { result: {}, inspection: 'ok' }
  }
}
assert.throws(() => discover([[op], [op]], () => true), /Duplicate/)
const read = { name: tools[0].function.name, args: {} }
assert.throws(() => discover([[op]], () => false).prepare(read), /Unsupported/)
const stale = discover([[op]], () => true)
permitted = false
assert.throws(() => stale.prepare(read), /Unsupported/)
const home = selectTools('create a project', false)
assert.deepEqual(
  home.tools.map((t) => t.function.name),
  ['create_project']
)
openProject(createProject('Synthetic').id)
assert.throws(() => home.prepare({ name: 'create_project', args: { name: 'wrong' } }))
const inspection = selectTools('list rooms', false)
assert.throws(() =>
  inspection.prepare({ name: 'add_rectangular_room', args: { name: 'Unknown', type: 'living', width: 3, length: 4 } })
)
assert.deepEqual(inspection.tools, [tools[0]])
assert.deepEqual(selectTools('add bedroom', true).tools, [tools[0], tools[2]])
assert(bytes(chatPayload('fixture', [], inspection.tools)) < bytes(chatPayload('fixture', [], tools)))

import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { loadProject } from '@/db/repo'
import { store, createProject } from '@/editor/store'
import { addRoom, rectOf } from '@/editor/rooms'
import { action, type Values } from '../../a2ui/protocol'
import { native, nativeInventory } from './tasks'
import { config, ready, input, request, proposal, respond, navigate, messages } from '../../conversation/session'
import { inspect } from './readers'
process.chdir('public')
const db = await openDb()
const project = createProject('Desk')
assert(inspect('list projects')?.includes(project.id))
navigate(project.id)
const d = store.data!
const room = addRoom(rectOf([0, 0], [5, 4]))
const base = store.activeFloorId
config.model = ''
assert(!ready.value)
let accept = true
const stop = watch(proposal, (v) => {
  if (v) respond(accept)
})
const original = globalThis.fetch
let sent = 0
globalThis.fetch = async () => {
  sent++
  throw Error('Unexpected inference')
}
async function run(t: string, v?: Values) {
  input.value = t
  await request('send')
  if (v) {
    assert(native.value, t + ' ' + messages.value.at(-1)?.body)
    await request('send', JSON.stringify(action(native.value.surface, 'submitDetails', v)))
  }
  assert.equal(messages.value.at(-2)?.kind, accept ? 'receipt' : 'activity', t + ' ' + messages.value.at(-1)?.body)
  assert.deepEqual(loadProject(db, project.id), d)
}
try {
  await run('Rename project', { name: 'Home' })
  assert.equal(store.projects.find((p) => p.id === project.id)?.name, 'Home')
  await run('Undo')
  assert.equal(store.projects.find((p) => p.id === project.id)?.name, 'Desk')
  await run('Redo')
  assert.equal(store.projects.find((p) => p.id === project.id)?.name, 'Home')
  assert.match(inspect('list history')!, /undo/i)
  await run('Edit project description', { description: 'Project brief' })
  assert.equal(d.project.description, 'Project brief')
  await run('Undo')
  assert.notEqual(d.project.description, 'Project brief')
  await run('Redo')
  assert.equal(d.project.description, 'Project brief')
  await run('Change units', { units: 'imperial' })
  assert.equal(store.settings.units, 'imperial')
  await run('Change theme', { theme: 'dark' })
  await run('Change defaults', { grid: 0.2, slab: 0.25 })
  assert.equal(store.settings.slab, 0.25)
  for (const view of ['fit', 'ghost', 'active', 'all', 'labels', 'dimensions', 'summary', '3d', '2d'])
    await run('Change view', { view })
  for (const mode of ['add', 'remove']) {
    await run('Edit favorites', { mode, asset: 'sofa-2' })
    assert.equal(inspect('list favorites')!.includes('sofa-2'), mode === 'add')
  }
  for (const mode of ['replace', 'exclude', 'extend']) await run('Select entity', { mode, target: room.id })
  await run('Copy')
  await run('Paste', { x: 20, y: 10 })
  assert.equal(d.rooms.length, 2)
  await run('Box select', { x: -1, y: -1, x2: 30, y2: 15, mode: 'replace' })
  assert.equal(store.selection.length, 2)
  const old = JSON.stringify(d.rooms)
  await run('Edit selection', { property: 'wallColor', wallColor: '#fafafa' })
  assert(d.rooms.every((r) => r.wallColor === '#fafafa'))
  await run('Undo')
  assert.equal(JSON.stringify(d.rooms), old)
  store.selection = d.rooms.map((r) => r.id)
  input.value = 'Edit selection'
  await request('send')
  const stale = JSON.stringify(
    action(native.value!.surface, 'submitDetails', { property: 'wallColor', wallColor: '#ffffff' })
  )
  store.selection = [room.id]
  await request('send', stale)
  assert.equal(JSON.stringify(d.rooms), old)
  await run('Select entity', { mode: 'replace', target: d.rooms[1].id })
  await run('Cut')
  assert.equal(d.rooms.length, 1)
  await run('Undo')
  await run('Save template', { target: room.id, label: 'Custom', include: 'yes' })
  const template = store.customTemplates[0].id!
  await run('Stamp template', { template, turn: '90', x: 35, y: 10 })
  assert.equal(d.rooms.length, 3)
  await run('Delete template', { target: template })
  assert(!store.customTemplates.length)
  await run('Add basement')
  await run('Switch floor', { target: base })
  await run('Edit floor', { target: base, name: 'Lower', height: 3 })
  await run('Duplicate floor', { target: base })
  const top = store.activeFloorId
  assert.equal(d.rooms.length, 6)
  await run('Move floor down', { target: top })
  await run('Move floor up', { target: top })
  accept = false
  await run('Remove floor', { target: top })
  assert.equal(d.rooms.length, 6)
  accept = true
  await run('Remove floor', { target: top })
  assert.equal(d.rooms.length, 3)
  await run('Undo')
  assert.equal(d.rooms.length, 6)
  assert.equal(sent, 0)
  console.log('Native descriptors', nativeInventory.length)
} finally {
  stop()
  globalThis.fetch = original
}

import { select } from '../../conversation/session'
import { closeProject } from '@/editor/store'
const homeWatch = watch(proposal, (v) => {
  if (v) respond(true)
})
try {
  await run('Add floor with details', { name: 'Upper', height: 3.2, slab: 0.28 })
  assert.equal(d.floors.find((f) => f.id === store.activeFloorId)?.height, 3.2)
  assert.match(inspect('list floor details')!, /elevation/)
  assert.match(inspect('show summary')!, /ft²/)
  assert.match(inspect('show view')!, /visibility/)
  await run('Edit project description', { description: 'B'.repeat(190) })
  await run('Edit project description', { description: '' })
  assert.equal(d.project.description, '')
  closeProject()
  select()
  assert.match(inspect('show defaults')!, /Application/)
  for (const [text, values] of [
    ['Change theme', { theme: 'light' }],
    ['Rename project', { target: project.id, name: 'Renamed on Home' }]
  ] as const) {
    input.value = text
    await request('send')
    assert(native.value)
    await request('send', JSON.stringify(action(native.value.surface, 'submitDetails', values)))
    assert.equal(messages.value.at(-2)?.kind, 'receipt')
  }
  assert.equal(store.settings.theme, 'light')
  assert.equal(loadProject(db, project.id)!.project.name, 'Renamed on Home')
  assert.equal(store.data, null)
} finally {
  homeWatch()
}

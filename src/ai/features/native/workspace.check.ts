import assert from 'node:assert/strict'
import { watch } from 'vue'
import { newDatabase, openDb } from '@/db/sqlite'
import { exportDb, loadProject } from '@/db/repo'
import { store, createProject } from '@/editor/store'
import { localClip } from '@/editor/clipboard'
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
  assert.deepEqual(store.selection, [d.rooms[1].id])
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
  // Review a multi-host assembly, including a rejected copy and a failed commit.
  await run('Switch floor', { target: base })
  await run('Add wall', { kind: 'wall', x: 0, y: 8, x2: 6, y2: 8 })
  const wall = d.walls[0]
  await run('Add door', { host: room.id + '/0', along: 2, preset: 'double', hinge: 'left', swing: 'in' })
  await run('Add window', { host: wall.id, along: 3, preset: 'standard', sill: 0.5 })
  store.selection = [room.id, wall.id]
  const source = store.selection.slice()
  const destination = { x: 65, y: 0 }
  accept = false
  await run('Duplicate selection', destination)
  assert.deepEqual(store.selection, source)
  accept = true
  const originalData = JSON.stringify(d)
  db.run("CREATE TRIGGER failPaste BEFORE INSERT ON openings BEGIN SELECT RAISE(ABORT,'failPaste'); END")
  try {
    input.value = 'Duplicate selection'
    await request('send')
    await request('send', JSON.stringify(action(native.value!.surface, 'submitDetails', destination)))
    assert.equal(JSON.stringify(d), originalData)
    assert.deepEqual(store.selection, source)
    assert.deepEqual(loadProject(db, project.id), d)
  } finally {
    db.run('DROP TRIGGER failPaste')
  }
  await run('Duplicate selection', destination)
  const clones = store.selection.slice()
  assert.deepEqual(clones, [d.rooms.at(-1)!.id, d.walls.at(-1)!.id])
  assert(clones.every((id) => !source.includes(id)))
  await run('Move selection', { dx: 2, dy: -1 })
  assert.equal(d.walls.at(-1)!.a[0], 64)
  await run('Undo')
  await run('Undo')
  assert.deepEqual(store.selection, [])
  await run('Redo')
  assert.equal(d.rooms.at(-1)!.id, clones[0])
  await run('Switch floor', { target: top })
  await run('Paste', { x: 80, y: 0 })
  const pasted = store.selection.slice()
  assert.equal(pasted.length, 2)
  assert(pasted.every((id) => !clones.includes(id) && !source.includes(id)))
  const hosted = d.openings.filter((o) => o.floorId === top)
  assert.deepEqual(
    hosted.map((o) => o.host),
    [{ roomId: pasted[0], edge: 0 }, { wallId: pasted[1] }]
  )
  store.selection = hosted.map((o) => o.id)
  const originalOpenings = JSON.stringify(d.openings)
  const resize = { property: 'width', width: 1.3 }
  accept = false
  await run('Edit selection', resize)
  accept = true
  assert.equal(JSON.stringify(d.openings), originalOpenings)
  db.run(
    "CREATE TRIGGER failResize BEFORE UPDATE ON openings WHEN OLD.kind='window' BEGIN SELECT RAISE(ABORT,'failResize'); END"
  )
  try {
    input.value = 'Edit selection'
    await request('send')
    await request('send', JSON.stringify(action(native.value!.surface, 'submitDetails', resize)))
    assert.equal(JSON.stringify(d.openings), originalOpenings)
    assert.deepEqual(loadProject(db, project.id), d)
    assert.equal(messages.value.at(-2)?.kind, 'activity')
  } finally {
    db.run('DROP TRIGGER failResize')
  }
  await run('Edit selection', resize)
  assert(d.openings.filter((o) => o.floorId === top).every((o) => o.width === 1.3))
  const assembly = () => JSON.stringify([d.rooms, d.walls, d.openings, d.items, d.stairs, d.zones])
  const intact = assembly()
  store.selection = [...pasted, ...hosted.map((o) => o.id)]
  const turn = { x: 80, y: 0, rotation: 90 }
  accept = false
  await run('Rotate selection', turn)
  assert.equal(assembly(), intact)
  accept = true
  for (const [operation, event] of [
    ['Rotate selection', 'UPDATE'],
    ['Cut', 'DELETE']
  ]) {
    const clip = JSON.stringify(localClip())
    const selection = store.selection.slice()
    db.run(`CREATE TRIGGER failGroup BEFORE ${event} ON walls BEGIN SELECT RAISE(ABORT,'failGroup'); END`)
    try {
      input.value = operation
      await request('send')
      if (operation === 'Rotate selection')
        await request('send', JSON.stringify(action(native.value!.surface, 'submitDetails', turn)))
      assert.equal(messages.value.at(-2)?.kind, 'activity')
      assert.equal(assembly(), intact)
      assert.deepEqual(store.selection, selection)
      assert.equal(JSON.stringify(localClip()), clip)
      assert.deepEqual(loadProject(db, project.id), d)
    } finally {
      db.run('DROP TRIGGER failGroup')
    }
  }
  await run('Rotate selection', turn)
  assert.notEqual(assembly(), intact)
  await run('Undo')
  assert.equal(assembly(), intact)
  await run('Delete selection')
  assert(!d.openings.some((o) => o.floorId === top))
  await run('Undo')
  assert.equal(assembly(), intact)
  await run('Redo')
  await run('Undo')
  assert.equal(assembly(), intact)
  await run('Add stair', { kind: 'U', x: 20, y: 25, rotation: 90, left: 'off', right: 'on' })
  await run('Add grass zone', { width: 5, length: 6, x: 10, y: 20 })
  await run('Add furniture', { asset: 'sofa-2', room: 'floor', x: 5, y: 5, rotation: 0 })
  assert.match(inspect('list floor summary')!, /rooms 4 · doors 1 · windows 1 · items 1 · stairs 1/)
  assert(!inspect('list openings')!.includes(d.openings[0].id))
  const complete = assembly()
  const all = [...pasted, ...hosted.map((o) => o.id), d.stairs[0].id, d.zones[0].id, d.items[0].id]
  store.selection = all
  await run('Copy')
  await run('Paste', { x: 140, y: 40 })
  assert.equal(store.selection.length, 5)
  assert(store.selection.every((id) => !all.includes(id)))
  assert.equal(d.openings.filter((o) => o.floorId === top).length, 4)
  await run('Undo')
  assert.equal(assembly(), complete)
  store.selection = all
  await run('Cut')
  assert(!d.items.length && !d.stairs.length && !d.zones.length)
  await run('Undo')
  assert.equal(assembly(), complete)
  const reopened = await newDatabase(exportDb(db))
  assert.deepEqual(loadProject(reopened, project.id), d)
  reopened.close()
  await run('Duplicate floor', { target: top })
  const copied = store.activeFloorId
  const copies = d.openings.filter((o) => o.floorId === copied)
  assert.equal(copies.length, 2)
  for (const o of copies) {
    const host = o.host
    assert(
      'roomId' in host
        ? d.rooms.some((r) => r.floorId === copied && r.id === host.roomId)
        : d.walls.some((w) => w.floorId === copied && w.id === host.wallId)
    )
  }
  for (const list of [d.items, d.stairs, d.zones]) assert(!list.some((e) => e.floorId === copied))
  await run('Undo')
  assert.equal(assembly(), complete)
  await run('Remove floor', { target: top })
  for (const list of [d.rooms, d.walls, d.openings, d.items, d.stairs, d.zones])
    assert(!list.some((e) => e.floorId === top))
  await run('Undo')
  assert.equal(assembly(), complete)
  await run('Redo')
  await run('Undo')
  assert.equal(assembly(), complete)
  // A failed settings write must not replay an already committed placement.
  const count = d.items.length
  const recent = store.settings.recent.slice()
  for (const table of ['items', 'settings']) {
    db.run(`CREATE TRIGGER failWrite BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT,'failWrite'); END`)
    try {
      input.value = 'Add furniture'
      await request('send')
      const placement = JSON.stringify(
        action(native.value!.surface, 'submitDetails', { asset: 'sofa-3', room: 'floor', x: 1, y: 2, rotation: 0 })
      )
      await request('send', placement)
      assert.equal(d.items.length, count + Number(table === 'settings'))
      assert.deepEqual(store.settings.recent, recent)
      if (table === 'settings') {
        await request('send', placement)
        assert.equal(d.items.length, count + 1)
      }
      assert.deepEqual(loadProject(db, project.id), d)
    } finally {
      db.run('DROP TRIGGER failWrite')
    }
  }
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

import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, store } from '@/editor/store'
import { attachTools } from '@/editor/tools'
import { addRoom, rectOf } from '@/editor/rooms'
import { history } from '@/editor/commands'
import { native } from '../features/native/tasks'
import { live } from '../features/floor-planning/liveRoom'
import { cases, fixture } from '../providers/fixtures'
import { messages, proposal, config, ready, input, request, transfer, transferAction, takeControl, resume } from './session'
process.chdir('public')
await openDb()
config.model = ''
assert(!ready.value)
globalThis.fetch = async () => {
  throw Error('Unexpected inference')
}
const seen: string[] = []
watch(
  transferAction,
  (v) => {
    if (v) seen.push(v.key)
  },
  { flush: 'sync' }
)
async function offer(key: string, text = key) {
  input.value = text
  await request('send')
  assert.equal(transfer.value?.key, key)
  return transfer.value!.row
}
for (const key of ['import project', 'open sample', 'new project']) {
  const id = await offer(key)
  const count = seen.length
  takeControl(id)
  takeControl(id)
  assert.equal(seen.length, count + 1)
}
openProject(createProject('Fixture').id)
resume()
for (const key of [
  'save project',
  'measure',
  'export project',
  'export png',
  'export pdf',
  'export glb',
  'export csv',
  'export svg',
  'export dxf',
  'walk',
  'settings'
]) {
  const previous = seen.length
  const id = await offer(key)
  assert.equal(seen.length, previous)
  takeControl(id)
  assert.equal(seen.at(-1), key)
}
for (const key of ['save project', 'export project']) {
  const row = await offer(key, key.replace(' project', ' the project.'))
  takeControl(row)
  assert.equal(seen.at(-1), key)
}
const id = await offer('export project')
store.data!.project.updatedAt++
const count = seen.length
takeControl(id)
assert.equal(seen.length, count)

const room = addRoom(rectOf([1, 2], [5, 6]), { name: 'Office' })
const camera = {
  activeFloorId: store.activeFloorId,
  view: store.view,
  last: '',
  setView(view: typeof store.view) {
    this.view = view
    this.last = view
  },
  preset(name: string) {
    this.view = '3d'
    this.last = name
  },
  fit(points?: unknown[]) {
    if (points) assert.deepEqual(points, room.polygon)
    this.last = points ? 'selection' : 'fit'
  },
  finishTween() {}
}
async function send(text: string) {
  input.value = text
  await request('send')
  assert(!transfer.value && !proposal.value)
  return messages.value.at(-1)!.body
}
assert.match(await send('Switch to 3D view.'), /unavailable/)
assert.equal(store.view, '2d')
const detach = attachTools(
  camera as unknown as Parameters<typeof attachTools>[0],
  { set() {}, pulse() {} } as unknown as Parameters<typeof attachTools>[1]
)
store.selection = []
assert.match(await send('Fit selection'), /Select something/)
store.selection = [room.id]
const snapshot = () => JSON.stringify([store.data, store.selection, history])
const before = snapshot()
await send('Add a sofa')
const draft = native.value!.task
for (const [text, action, view] of [
  ['Switch to 3D view.', '3d', '3d'],
  ['Show the isometric view.', 'iso', '3d'],
  ['Fit the entire design on screen.', 'fit', '3d'],
  ['Show the top view.', 'top', '3d'],
  ['Front view', 'front', '3d'],
  ['Switch to 2D view.', '2d', '2d'],
  ['Reset the camera.', 'fit', '2d'],
  ['Fit selection', 'selection', '2d']
]) {
  assert.match(await send(text), /^(Showing|Fitted)/)
  assert.equal(camera.last, action)
  assert.equal(store.view, view)
  assert.deepEqual(native.value?.task, draft)
  assert.equal(snapshot(), before)
}
await send('Cancel')
await send('Add a bedroom')
const task = live.value!.task
await send('Top view')
assert.deepEqual(live.value?.task, task)
await send('Cancel')
store.view = 'walk'
assert.match(await send('Switch to 2D view.'), /Exit Walk/)
assert.equal(store.view, 'walk')
store.view = '3d'
camera.activeFloorId = 'stale'
assert.match(await send('Switch to 2D view.'), /unavailable/)
assert.equal(store.view, '3d')
camera.activeFloorId = store.activeFloorId
Object.assign(config, cases[0])
ready.value = true
globalThis.fetch = async () =>
  Response.json(fixture(cases[0], [{ name: 'choose_editor_action', args: { operation: 'view_2d' } }]))
assert.match(await send('Could I see this as a flat drawing?'), /2D plan/)
assert.equal(store.view, '2d')
assert.equal(snapshot(), before)
detach()

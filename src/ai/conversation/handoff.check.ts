import assert from 'node:assert/strict'
import { watch } from 'vue'
import { openDb } from '@/db/sqlite'
import { createProject, openProject, store } from '@/editor/store'
import { config, ready, input, request, transfer, transferAction, takeControl, resume } from './session'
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
async function offer(key: string) {
  input.value = key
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
  'fit selection',
  'top view',
  'front view',
  'isometric view',
  'settings'
]) {
  const id = await offer(key)
  takeControl(id)
  assert.equal(seen.at(-1), key)
}
const id = await offer('export project')
store.data!.project.updatedAt++
const count = seen.length
takeControl(id)
assert.equal(seen.length, count)

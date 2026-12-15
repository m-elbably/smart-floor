import assert from 'node:assert/strict'
import { create, action, readSurface, channel } from './protocol'
import { rooms } from '@/ai/features/floor-planning/surfaces'
const wire = create(rooms, 'RoomConfiguration', { width: 3.5, length: 3.5 }, 'room-example-7')
const parse = (v: unknown) => readSurface(rooms, JSON.stringify(v))
const surface = parse(wire)!
assert.equal(surface.initial.width, 3.5)
const root = wire.createSurface.components[0]
for (const bad of [{ version: '0.9' }, { extra: 1 }]) assert(!parse({ ...wire, ...bad }))
for (const bad of [
  { sendDataModel: true },
  { catalogId: 'https://evil' },
  { components: [root, root] },
  { components: [{ ...root, child: 'root' }] },
  { components: [{ ...root, component: 'script' }] },
  { components: [{ ...root, value: { '@path': '/room/__proto__' } }] },
  { components: [{ ...root, value: { '@call': 'open' } }] },
  { dataModel: { room: { sql: 'delete' } } },
  { dataModel: { room: { width: '3' } } }
])
  assert(!parse({ ...wire, createSurface: { ...wire.createSurface, ...bad } }))
assert(!readSurface(rooms, ' '.repeat(17000) + JSON.stringify(wire)))
assert(!readSurface(rooms, '{'))
const handle = channel(rooms, surface)
const msg = action(surface, rooms.submit, { name: 'Living Room', type: 'living', width: 3.5, length: 3.5, x: 6, y: 0 })
const raw = JSON.stringify(msg)
assert(handle.read(raw))
for (const bad of [
  { name: 'approve' },
  { sourceComponentId: 'other' },
  { surfaceId: 'previous' },
  { context: { type: 'bad' } },
  { context: { width: null } },
  { timestamp: 'tomorrow' }
])
  assert(!handle.read(JSON.stringify({ ...msg, action: { ...msg.action, ...bad } })))
const dated = (timestamp: string) => handle.read(JSON.stringify({ ...msg, action: { ...msg.action, timestamp } }))
for (const stamp of ['2026-02-30T00:00:00Z', '2026-02-29T00:00:00Z', '1900-02-29T00:00:00Z',
  '2026-04-31T01:00:00Z', '2026-01-00T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01T25:00:00Z',
  '2026-01-01T12:01:00.1Z', '2026-01-01T12:00:00+01:00']) assert(!dated(stamp), stamp)
for (const stamp of ['2000-02-29T00:00:00Z', '2024-02-29T23:59:59.999Z', '2026-12-01T01:00:00.000Z'])
  assert(dated(stamp), stamp)
const dispose = handle.close()
assert(!handle.read(raw))
if (process.env.SF_WIRE) {
  const examples = rooms.templates.map((template, i) => create(rooms, template, {}, 'profile-' + i))
  console.log(JSON.stringify([wire, msg, dispose, action(surface, rooms.cancel, {}), ...examples]))
}

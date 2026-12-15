import assert from 'node:assert/strict'
import type { Vec2 } from '@/types'
import { openDb } from '@/db/sqlite'
import { createProject, openProject } from '@/editor/store'
import { addRoom } from '@/editor/rooms'
import { rectangle, overlaps, sharesEdge } from './geometry'
import { updateTask, mergeRoom, requirements } from './roomTask'
import { prepare } from './registry'

// Independent oracle in integer tenths. Divide only after adding the exact ticks.
const reviewer = [[-102, 103], [-202, 203], [-121, 123], [-97, 103]]
const cases = [...reviewer]
for (const origin of [-81920, -1001, -17, -4, 0, 4, 51, 10240, 81920])
  for (const width of [3, 8, 15, 103, 999]) cases.push([origin, width])
for (const [origin, width] of cases) {
  const contact = (origin + width) / 10
  for (const swap of [false, true]) {
    const box = (x: number, y: number, w: number, h: number) =>
      swap ? rectangle(y, x, h, w) : rectangle(x, y, w, h)
    const a = box(origin / 10, -2, width / 10, 4)
    const before = JSON.stringify(a)
    for (const [dx, y, overlap, edge] of [
      [0, -1, false, true], [0, 2, false, false], [-1e-9, -1, true, false], [1e-9, -1, false, false]
    ] as const) {
      const b = box(contact + dx, y, 1, 1)
      for (const [first, second] of [[a,b], [b,a]]) {
        assert.equal(overlaps(first, second), overlap)
        assert.equal(sharesEdge(first, second), edge)
      }
    }
    assert(overlaps(a, a))
    if (width >= 8) {
      const inside = box(origin / 10 + .1, 0, .4, 1)
      assert(overlaps(a, inside) && overlaps(inside, a))
    }
    assert.equal(JSON.stringify(a), before)
  }
}
const notch: Vec2[] = [[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]]
for (const offset of [-1e-9, 0, 1e-9]) {
  const b = rectangle(1 + offset, 1 + offset, 2, 2)
  assert.equal(overlaps(b, notch), offset < 0)
  assert.equal(sharesEdge(b, notch), offset === 0)
}
for (const n of [NaN, Infinity, 2 ** 20]) {
  assert.throws(() => rectangle(n, 0, 1, 1))
  const bad: Vec2[] = [[0,0],[n,0],[1,1]]
  for (const test of [overlaps, sharesEdge]) assert.throws(() => test(rectangle(0,0,1,1), bad))
}
process.chdir('public')
await openDb()
for (const [origin, width] of reviewer) {
  openProject(createProject('Contact').id)
  addRoom(rectangle(origin / 10, 0, width / 10, 4), { name: 'Reception' })
  const base = updateTask('Add a bedroom 3 by 4 right of Reception').task!
  const x = (origin + width) / 10
  const { task, answer } = mergeRoom(base, { x, y: 0 })
  assert.equal(answer, undefined)
  assert.equal(task.x, x)
  const args = requirements(task)
  assert('preview' in prepare({ name: 'add_rectangular_room', args }))
  assert.throws(() => prepare({ name: 'add_rectangular_room', args: { ...args, x: x - 1e-9 } }))
}

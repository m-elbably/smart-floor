import type { Database } from 'sql.js'
import { all, FLOOR_TABLES, loadProject, listProjects, type ProjectData } from '@/db/repo'
import { migrations } from '@/db/migrations'
import { assertOpeningFits } from '@/editor/model'
import { assertItem } from '@/editor/furniture'
import { validName, validDescription } from '@/editor/names'
import { dist, isSimple, interiorsOverlap } from '@/editor/geometry'
import { restack } from '@/editor/floors'
import { minSteps } from '@/editor/stairs'
import { ROOM_KINDS, FLOOR_MATERIALS, ZONE_KINDS, DOOR_PRESETS, WINDOW_PRESETS } from '@/editor/presets'
import { store } from '@/editor/store'
import type { Vec2 } from '@/types'

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid or unsupported Smart Floor project.')
}
const between = (v: unknown, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const point = (p: Vec2) => Array.isArray(p) && p.length === 2 && p.every((v) => between(v, -1e5, 1e5))
function outline(poly: Vec2[]) {
  check(Array.isArray(poly) && poly.length <= 2048 && poly.every(point) && isSimple(poly))
}
function fields(obj: object, keys: string[]) {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype && Object.keys(obj).every((k) => keys.includes(k)))
}

function validate(d: ProjectData) {
  const { project: p, floors } = d
  check(validName(p.id) && validName(p.name) && validDescription(p.description))
  check(Number.isSafeInteger(p.createdAt) && Number.isSafeInteger(p.updatedAt))
  check(p.thumbnail === null || p.thumbnail instanceof Uint8Array)
  if (p.site !== null) outline(p.site)
  const ids = new Set([p.id])
  for (const table of ['floors', ...FLOOR_TABLES] as const)
    for (const row of d[table]) {
      check(validName(row.id) && !ids.has(row.id))
      ids.add(row.id)
    }
  const ground = floors.findIndex((f) => f.level === 0)
  check(ground >= 0)
  const stack = restack(
    floors.map((f) => ({ ...f })),
    ground
  )
  floors.forEach((f, i) => {
    check(f.projectId === p.id && validName(f.name) && between(f.height, 1.8, 10) && between(f.slab, 0, 1))
    check(
      f.level === stack[i].level && Number.isFinite(f.elevation) && Math.abs(f.elevation - stack[i].elevation) < 1e-8
    )
  })
  for (const [i, r] of d.rooms.entries()) {
    check(validName(r.name) && ROOM_KINDS.some((k) => k === r.kind) && Object.hasOwn(FLOOR_MATERIALS, r.floorMaterial))
    check(/^#[\da-f]{6}$/i.test(r.wallColor) && !(r.kind === 'outdoor' && r.ceiling))
    outline(r.polygon)
    check(
      !d.rooms.slice(0, i).some((other) => other.floorId === r.floorId && interiorsOverlap(other.polygon, r.polygon))
    )
  }
  for (const w of d.walls) {
    check(point(w.a) && point(w.b) && dist(w.a, w.b) >= 0.05 && ['wall', 'fence'].includes(w.kind))
    check(between(w.height, 0.2, 10) && between(w.thickness, 0.02, 1))
  }
  for (const o of d.openings) {
    const door = o.kind === 'door'
    check(door || o.kind === 'window')
    check(o.preset === 'custom' || Object.hasOwn(door ? DOOR_PRESETS : WINDOW_PRESETS, o.preset))
    fields(o.host, ['wallId', 'roomId', 'edge'])
    if ('roomId' in o.host) check(!('wallId' in o.host) && Number.isSafeInteger(o.host.edge))
    else check(!('edge' in o.host) && validName(o.host.wallId))
    fields(o.props, door ? ['hinge', 'swing'] : [])
    if (door && o.preset !== 'opening')
      check(['left', 'right'].includes(String(o.props.hinge)) && ['in', 'out'].includes(String(o.props.swing)))
    assertOpeningFits(d, o, store.settings)
  }
  for (const z of d.zones) {
    check(Object.hasOwn(ZONE_KINDS, z.kind))
    fields(z.props, z.kind === 'pool' ? ['depth'] : [])
    if (z.kind === 'pool') check(between(z.props.depth, 0.3, 4))
    outline(z.polygon)
  }
  for (const s of d.stairs) {
    check(point([s.x, s.y]) && Number.isFinite(s.rotation) && ['straight', 'L', 'U', 'spiral'].includes(s.kind))
    const v = s.params
    fields(v, ['steps', 'width', 'going', 'railLeft', 'railRight'])
    check(
      between(v.width, 0.6, 3) &&
        between(v.going, 0.15, 0.45) &&
        Number.isInteger(v.steps) &&
        between(v.steps, minSteps(s.kind), 40) &&
        typeof v.railLeft === 'boolean' &&
        typeof v.railRight === 'boolean'
    )
  }
  for (const i of d.items) {
    check(point([i.x, i.y]) && (i.name === null || validName(i.name)))
    assertItem(i)
  }
}

// Verify the actual table definitions, not just the file's self-reported version.
// Read only design rows. No migrations, triggers or writes on an untrusted connection.
export function readProjects(src: Database) {
  src.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
  const version = src.exec('PRAGMA user_version')[0]?.values[0][0]
  check(typeof version === 'number' && version >= 1 && version <= migrations.length)
  const normalize = (sql: string) => sql.trim().replace(/\s+/g, ' ')
  const tables = migrations
    .slice(0, version)
    .join('\n')
    .match(/CREATE TABLE [^;]+/g)!
    .map(normalize)
  const actual = all(src, "SELECT sql FROM sqlite_schema WHERE type IN ('table','view','trigger')")
  check(
    tables.length === actual.length &&
      actual.every((row) => typeof row.sql === 'string' && tables.includes(normalize(row.sql)))
  )
  const integrity = src.exec('PRAGMA integrity_check')[0]?.values
  check(integrity?.length === 1 && integrity[0][0] === 'ok' && !src.exec('PRAGMA foreign_key_check').length)
  check(!src.exec('SELECT 1 FROM rooms WHERE ceiling NOT IN (0,1) LIMIT 1').length)
  const projects = listProjects(src)
  check(projects.length > 0)
  return projects.map((p) => {
    const d = loadProject(src, p.id)
    check(d)
    validate(d)
    return d
  })
}

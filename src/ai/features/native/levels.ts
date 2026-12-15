import {
  enumField,
  start,
  type Route,
  choice,
  here,
  point,
  requireTarget,
  numberField,
  textField,
  type DesignTool
} from './domain'
import { normalizeRotation } from '@/editor/furniture'
import type { Floor, Stair } from '@/types'
import { store, prepareStack, activeFloor, type StackEdit } from '@/editor/store'
import { solve, minSteps, defaultSteps, DEFAULT_PARAMS, toPlan } from '@/editor/stairs'
import { stairRise } from '@/editor/model'
import { addEntity, removeEntity, updateEntity } from '@/editor/commands'
import { FLOOR_TABLES } from '@/db/repo'
import { assertFits } from './construction'

const floor = () =>
  choice(
    'target',
    'Floor',
    store.data!.floors.map((f) => ({ value: f.id, label: f.name + ' · ' + f.level + ' · ' + f.id }))
  )
const optional = (field: ReturnType<typeof numberField>) => ({ ...field, optional: true })
function describe(floors: Floor[]) {
  return floors.map(({ name, height, level, slab, elevation }) => ({ name, height, level, slab, elevation }))
}
const stack = (['above', 'below', 'duplicate', 'edit', 'up', 'down', 'remove', 'switch'] as const).map(
  (op): DesignTool => ({
    id: op + '_floor',
    title: op + ' floor',
    feature: 'levels',
    fields: () => [
      ...(['above', 'below'].includes(op) ? [] : [floor()]),
      ...(['above', 'below', 'edit'].includes(op)
        ? [
            optional(textField('name', 'Name')),
            optional(numberField('height', 'Height (m)', 1.8, 10)),
            optional(numberField('slab', 'Slab (m)', 0, 1))
          ]
        : [])
    ],
    prepare(v) {
      const data = store.data!,
        id = String(v.target)
      const target = data.floors.find((f) => f.id === id)
      if (op === 'switch')
        return {
          label: 'Switch to ' + target!.name,
          direct() {
            store.selection = []
            store.activeFloorId = id
          }
        }
      if (op === 'edit' && !v.name && v.height === undefined && v.slab === undefined)
        throw Error('Choose at least one floor property.')
      const edit: StackEdit =
        op === 'edit'
          ? {
              op,
              id,
              patch: {
                name: String(v.name ?? target!.name).trim(),
                height: Number(v.height ?? target!.height),
                slab: Number(v.slab ?? target!.slab)
              }
            }
          : op === 'above' || op === 'below'
            ? {
                op,
                patch: {
                  ...(v.name ? { name: String(v.name).trim() } : {}),
                  ...(v.height !== undefined ? { height: +v.height } : {}),
                  ...(v.slab !== undefined ? { slab: +v.slab } : {})
                }
              }
            : { op, id }
      const { command, floors } = prepareStack(edit)
      if (JSON.stringify(floors) === JSON.stringify(data.floors)) throw Error('No change to the floor stack.')
      const affected =
        op === 'remove' || op === 'duplicate'
          ? Object.fromEntries(FLOOR_TABLES.map((t) => [t, data[t].filter((e) => e.floorId === id).length]))
          : undefined
      const next = { ...data, floors }
      if (op === 'edit' && v.height !== undefined) {
        for (const opening of data.openings.filter((o) => o.floorId === id)) assertFits(next, opening)
      }
      const rises = data.stairs
        .filter((s) => floors.some((f) => f.id === s.floorId))
        .map((s) => {
          const rise = stairRise(next, s.floorId, store.settings.slab)
          return { id: s.id, rise, warnings: solve(s.kind, s.params, rise).warnings }
        })
      return {
        label:
          op === 'duplicate'
            ? 'Duplicate rooms, free walls and openings only'
            : op === 'remove'
              ? 'Remove floor and all its contents'
              : 'Floor · ' + op,
        before: { target: target?.name, stack: describe(data.floors), affected },
        after: { stack: describe(floors), rises },
        command
      }
    }
  })
)
const stairs = ['add', 'edit', 'remove'].map(
  (verb): DesignTool => ({
    id: verb + '_stair',
    prefill:
      verb === 'edit'
        ? (id) => {
            const { kind, x, y, rotation, params: p } = requireTarget(store.data!.stairs, id)
            return {
              kind,
              x,
              y,
              rotation,
              width: p.width,
              going: p.going,
              steps: p.steps,
              ...(kind === 'spiral' ? {} : { left: p.railLeft ? 'on' : 'off' }),
              right: p.railRight ? 'on' : 'off'
            }
          }
        : undefined,
    feature: 'stairs',
    family: 'stairs',
    title: verb + ' stair',
    fields: (v) => [
      ...(verb === 'add'
        ? []
        : [
            choice(
              'target',
              'Stair',
              store.data!.stairs.filter(here).map((s) => ({ value: s.id, label: s.kind + ' · ' + s.id }))
            )
          ]),
      ...(verb === 'remove'
        ? []
        : [
            { ...enumField('kind', 'Stair shape', ['straight', 'L', 'U', 'spiral']), resets: ['steps', 'left'] },
            ...point,
            numberField('rotation', 'Rotation (°)', -360, 360),
            optional(numberField('width', 'Width (m)', 0.6, 3)),
            optional(numberField('steps', 'Risers', 3, 40)),
            optional(numberField('going', 'Going (m)', 0.15, 0.45)),
            ...(v.kind === 'spiral' ? [] : [optional(enumField('left', 'Left rail', ['on', 'off']))]),
            optional(enumField('right', 'Right rail', ['on', 'off']))
          ])
    ],
    prepare(v) {
      const d = store.data!,
        f = activeFloor.value!,
        old = verb === 'add' ? undefined : requireTarget(d.stairs, v.target)
      if (verb === 'remove') return { label: 'Remove stair', before: old, command: removeEntity('stairs', old!.id) }
      const kind = v.kind as Stair['kind'],
        rise = stairRise(d, f.id, store.settings.slab)
      const base = (old?.kind === kind ? old.params : undefined) ?? {
        ...DEFAULT_PARAMS,
        steps: defaultSteps(rise, kind)
      }
      const params = {
        width: Number(v.width ?? base.width),
        going: Number(v.going ?? base.going),
        steps: Number(v.steps ?? base.steps),
        railLeft: v.left ? v.left === 'on' : base.railLeft,
        railRight: v.right ? v.right === 'on' : base.railRight
      }
      if (!Number.isInteger(params.steps) || params.steps < minSteps(kind))
        throw Error('Check the riser count for this shape.')
      const patch = { kind, x: +v.x, y: +v.y, rotation: normalizeRotation(+v.rotation), params }
      const sol = solve(kind, params, rise)
      const id = old?.id ?? crypto.randomUUID()
      const target = d.floors.find((floor) => floor.level === f.level + 1)
      return {
        label: verb + ' stair · ' + (target ? 'to ' + target.name : 'No upper floor. Place stair only.'),
        before: old,
        after: { ...patch, rise: sol.rise, warnings: sol.warnings },
        polygon: toPlan(patch, sol.footprint),
        createdId: old ? undefined : id,
        command: old ? updateEntity('stairs', old.id, patch) : addEntity('stairs', { ...patch, id, floorId: f.id })
      }
    }
  })
)
export const levels = [...stack, ...stairs]

export const routeLevels: Route = (text) => {
  if (/^reorder floor[.!]?$/i.test(text)) return { kind: 'message', answer: 'Move floor up or move floor down?' }
  text = text.replace(/^rename floor/i, 'edit floor').replace(/^move (?:the )?stair/i, 'edit stair')
  const details = / with details[.!]?$/i.test(text)
  if (details) text = text.replace(/ with details[.!]?$/i, '')
  const level =
    /^(add|create|edit|change|remove|delete|duplicate|switch|move) (?:a |an |the |to )?(floor|basement|stair|stairs|staircase)(?: (up|down|above|below))?[.!]?$/i.exec(
      text
    )
  if (level) {
    const [, verb, entity, dir] = level.map((t) => t?.toLowerCase())
    const stair = entity.startsWith('stair')
    const op =
      verb === 'move'
        ? dir
        : verb === 'change'
          ? 'edit'
          : verb === 'delete'
            ? 'remove'
            : ['add', 'create'].includes(verb)
              ? stair
                ? 'add'
                : entity === 'basement' || dir === 'below'
                  ? 'below'
                  : 'above'
              : verb
    const tool = levels.find((t) => t.id === op + (stair ? '_stair' : '_floor'))
    if (tool) return start(tool, {}, details ? 'Enter floor details or keep the defaults.' : undefined)
  }
}

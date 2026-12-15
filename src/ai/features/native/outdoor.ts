import {
  start,
  type Route,
  choice,
  numberField,
  options,
  point,
  size,
  type DesignTool,
  here,
  requireTarget,
  textField
} from './domain'
import type { Values } from '@/ai/a2ui/protocol'
import { measurements } from '../floor-planning/measurements'
import { restoredTask } from '../floor-planning/roomTask'
import { ZONE_KINDS } from '@/editor/presets'
import { makeZone, zoneKind } from '@/editor/outdoor'
import type { Zone, Vec2 } from '@/types'
import { rectangle } from '../floor-planning/geometry'
import { store } from '@/editor/store'
import { updateProjectCmd, updateEntity, removeEntity } from '@/editor/commands'
import { area, dist, edges, ensureCCW, EPS, outlineError } from '@/editor/geometry'

export const surface = { ...choice('kind', 'Surface', options(ZONE_KINDS)), resets: ['depth'] }
const depth = numberField('depth', 'Pool depth (m)', 0.3, 4)
const addZone: DesignTool = {
  id: 'add_zone',
  feature: 'outdoor',
  family: 'zones',
  title: 'Garden zone',
  fields: (v) => [surface, ...size, ...point, ...(v.kind === 'pool' ? [depth] : [])],
  prepare(v) {
    const polygon = rectangle(+v.x, +v.y, +v.width, +v.length)
    const { zone, command } = makeZone(v.kind as Zone['kind'], polygon, Number(v.depth))
    return {
      label: 'Add ' + ZONE_KINDS[zone.kind].label + ' · ' + Number((+v.width * +v.length).toFixed(6)) + ' m²',
      after: v,
      color: ZONE_KINDS[zone.kind].color,
      polygon,
      command,
      createdId: zone.id
    }
  }
}

export const points = { ...textField('points', 'Corners (m) · x,y then ; then x,y'), maxLength: 2048 }
export function outline(input: unknown) {
  const poly = String(input)
    .replaceAll('−', '-')
    .split(';')
    .map((pair) => {
      if (!/^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*,\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/.test(pair))
        throw Error('Enter metre pairs like 0,0 ; 6,0 ; 6,5 ; 0,5.')
      return pair.split(',').map(Number) as Vec2
    })
  const error = outlineError(poly)
  if (
    error ||
    poly.flat().some((v) => !Number.isFinite(v) || Math.abs(v) > 1e5 || Math.abs(Math.fround(v) - v) > EPS) ||
    edges(poly).some(([a, b]) => dist(a, b) < EPS) ||
    area(poly) < EPS
  )
    throw Error(error ?? 'Check corner spacing and precision.')
  return ensureCCW(poly)
}
const polygonZone: DesignTool = {
  ...addZone,
  id: 'polygon_zone',
  title: 'Polygon garden zone',
  fields: (v) => [surface, points, ...(v.kind === 'pool' ? [depth] : [])],
  prepare(v) {
    const polygon = outline(v.points)
    const { zone, command } = makeZone(v.kind as Zone['kind'], polygon, Number(v.depth))
    return {
      label: 'Add ' + zone.kind + ' · ' + area(polygon) + ' m²',
      after: v,
      color: ZONE_KINDS[zone.kind].color,
      polygon,
      command,
      createdId: zone.id
    }
  }
}
export const outdoorTools: DesignTool[] = [
  addZone,
  polygonZone,
  ...['set', 'clear'].map(
    (verb): DesignTool => ({
      id: verb + '_site',
      feature: 'site',
      title: verb === 'clear' ? 'Clear site boundary' : 'Draw site boundary',
      fields: () => (verb === 'clear' ? [] : [points]),
      prepare(v) {
        const old = store.data!.project.site
        if (!old && verb === 'clear') throw Error('There is no boundary to clear.')
        const site = verb === 'clear' ? null : outline(v.points)
        return {
          label: verb === 'clear' ? 'Clear site boundary' : old ? 'Replace site boundary' : 'Add site boundary',
          before: { site: old, areaM2: old ? area(old) : 0 },
          after: { site, areaM2: site ? area(site) : 0 },
          polygon: site ?? old ?? undefined,
          command: updateProjectCmd({ site }, 'Site boundary')
        }
      }
    })
  ),
  ...['change', 'reshape', 'remove'].map(
    (verb): DesignTool => ({
      id: verb + '_zone',
      feature: 'outdoor',
      family: 'zones',
      title: verb + ' garden zone',
      fields: (v) => [
        choice(
          'target',
          'Garden zone',
          store
            .data!.zones.filter(here)
            .map((z) => ({ value: z.id, label: z.kind + ' · ' + area(z.polygon) + ' m² · ' + z.id }))
        ),
        ...(verb === 'change' ? [surface, ...(v.kind === 'pool' ? [depth] : [])] : verb === 'reshape' ? [points] : [])
      ],
      prepare(v) {
        const z = requireTarget(store.data!.zones, v.target)
        const patch =
          verb === 'change'
            ? zoneKind(z, v.kind as Zone['kind'])
            : { polygon: verb === 'reshape' ? outline(v.points) : z.polygon }
        if ('props' in patch && v.kind === 'pool') patch.props = { ...patch.props, depth: v.depth }
        return {
          label: verb + ' ' + z.kind,
          before: z,
          color: ZONE_KINDS[String(v.kind ?? z.kind)].color,
          polygon: 'polygon' in patch ? patch.polygon : z.polygon,
          after: verb === 'remove' ? undefined : patch,
          command: verb === 'remove' ? removeEntity('zones', z.id) : updateEntity('zones', z.id, patch)
        }
      }
    })
  )
]

export const routeOutdoor: Route = (text, { task, row }) => {
  const room = restoredTask(row)
  if (room?.outdoorOnly || task?.operation.endsWith('_zone')) text = text.replace(/^make it (?:an? )?/i, '')
  const byKind = /^(remove|delete|edit|change|reshape) (?:the )?(\w+)(?: zone)?[.!]?$/i.exec(text)
  if (byKind && Object.hasOwn(ZONE_KINDS, byKind[2].toLowerCase())) {
    const matches = store.data!.zones.filter(here).filter((z) => z.kind === byKind[2].toLowerCase())
    const op = /^reshape$/i.test(byKind[1]) ? 'reshape' : /^(change|edit)$/i.test(byKind[1]) ? 'change' : 'remove'
    return start(
      outdoorTools.find((t) => t.id === op + '_zone')!,
      matches.length === 1 ? { target: matches[0].id } : {}
    )
  }
  const scope = { project: store.data!.project.id, floor: store.activeFloorId, revision: store.data!.project.updatedAt }
  const outdoor =
    /^(add|set|create|draw|replace|clear|change|edit|reshape|remove|delete) (?:a |the )?(site boundary|polygon zone|garden zone|zone)(?: (.+))?$/i.exec(
      text
    )
  if (outdoor) {
    const verb = outdoor[1].toLowerCase(),
      noun = outdoor[2].toLowerCase()
    const remove = ['clear', 'remove', 'delete'].includes(verb)
    const id =
      noun === 'site boundary'
        ? remove
          ? 'clear_site'
          : 'set_site'
        : noun === 'polygon zone' && !remove
          ? 'polygon_zone'
          : remove
            ? 'remove_zone'
            : verb === 'reshape'
              ? 'reshape_zone'
              : ['edit', 'change'].includes(verb)
                ? 'change_zone'
                : 'add_zone'
    const spec = outdoorTools.find((t) => t.id === id)!
    const detail = outdoor[3]
    if (id === 'add_zone' && detail) {
      if (Object.hasOwn(ZONE_KINDS, detail.toLowerCase())) return start(spec, { kind: detail.toLowerCase() })
      const dims = measurements(detail)
      if (dims && dims.single === undefined) return start(spec, { ...dims })
    }
    return start(spec, detail ? { [id === 'set_site' || id === 'polygon_zone' ? 'points' : 'target']: detail } : {})
  }
  const explicit =
    /^(?:please )?(?:(?:i (?:want|need) to )?(?:add|create|draw|place) (?:a |an )?)?(grass|lawn|patio|driveway|pool|path|garden zone)(?: (?:zone|area))?,?(?=\s|[.!]|$)(.*)$/i.exec(
      text
    )
  if (
    explicit &&
    (explicit[1].toLowerCase() !== 'patio' ||
      /\bzone\b/i.test(text) ||
      room?.outdoorOnly ||
      task?.operation === addZone.id)
  ) {
    if (task && !task.operation.endsWith('_zone') && !/\b(?:add|create|draw|place)\b/i.test(text)) return
    const rest = explicit[2].trim()
    const patch = measurements(rest)
    if (!patch || patch.single !== undefined)
      return {
        kind: 'message',
        answer: 'Use a width and length in metres, then a starting point such as (0, 0).',
        keep: true
      }
    const kind = explicit[1].toLowerCase()
    const values: Values = { ...patch, ...(kind === 'garden zone' ? {} : { kind: kind === 'lawn' ? 'grass' : kind }) }
    if (room?.outdoorOnly && !room.type) {
      if (
        room.project !== scope.project ||
        room.floor !== scope.floor ||
        room.revision !== scope.revision ||
        room.relative
      )
        return { kind: 'message', answer: 'The target changed or needs an explicit location. Start a new zone.' }
      for (const k of ['width', 'length', 'x', 'y'] as const)
        if (room[k] !== undefined && values[k] === undefined) values[k] = room[k]!
    }
    if (task && ['change_zone', 'polygon_zone'].includes(task.operation) && !/\b(add|create|draw|place)\b/i.test(text))
      return { kind: 'reply', patch: values }
    if (task?.operation === addZone.id && !/\b(add|create|draw|place)\b/i.test(text))
      return { kind: 'reply', patch: values }
    return start(addZone, values)
  }
}

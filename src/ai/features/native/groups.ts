import {
  enumField,
  start,
  type Route,
  choice,
  here,
  numberField,
  point,
  requireTarget,
  textField,
  type DesignTool
} from './domain'
import { store, saveCustomTemplate, deleteCustomTemplate } from '@/editor/store'
import { ROOM_KINDS, TEMPLATES } from '@/editor/presets'
import { stampCommand } from '@/editor/rooms'
import { extractRoomAsTemplate } from '@/editor/templates'
import { catalogItem, itemFootprint } from '@/catalog'
import { floorWalls, openingOnWall, openingReview, openingSegment, stairRise } from '@/editor/model'
import { solve, toPlan } from '@/editor/stairs'
import type { Vec2 } from '@/types'
import { deletion, localClip, pasteCommand, saveClip, selectionClip } from '@/editor/clipboard'
import { getSelectionOrigin, rotateSelectionCmd, translateSelection } from '@/editor/rotate'
import { locate } from '@/editor/commands'
import { add, interiorsOverlap, isSimple } from '@/editor/geometry'
import { roomOptions } from './properties'
import { checkRoom, previewEdits } from './construction'

const custom = () => store.customTemplates.map((t) => ({ value: t.id!, label: t.label }))
export const templates: DesignTool[] = [
  {
    id: 'stamp_template',
    family: 'rooms',
    feature: 'templates',
    title: 'Place room template',
    fields: () => [
      choice('template', 'Template', [
        ...Object.entries(TEMPLATES).map(([value, t]) => ({ value, label: t.label })),
        ...custom()
      ]),
      ...point,
      enumField('turn', 'Rotation (°)', ['0', '90', '180', '270'])
    ],
    prepare(v) {
      const id = String(v.template)
      const t = Object.hasOwn(TEMPLATES, id) ? TEMPLATES[id] : store.customTemplates.find((t) => t.id === id)
      if (
        !t ||
        !isSimple(t.polygon) ||
        t.items?.some((i) => {
          const def = catalogItem(i.catalogId)
          return (
            !def ||
            (i.variant && !def.variants?.some((a) => a.id === i.variant)) ||
            ![...i.at, i.rotation, i.z ?? 0, ...(i.scale ?? [])].every(Number.isFinite)
          )
        })
      )
        throw Error('The template has unavailable or invalid contents.')
      const { room, command, children } = stampCommand(t, [+v.x, +v.y], +v.turn / 90)
      checkRoom(room.polygon)
      return {
        label: 'Stamp ' + room.name + ' · ' + children.length + ' items',
        after: { ...v, outline: room.polygon, children },
        polygon: room.polygon,
        command,
        createdId: room.id
      }
    }
  },
  {
    id: 'save_template',
    feature: 'templates',
    title: 'Save a local template',
    fields: () => [
      choice('target', 'Room', roomOptions()),
      textField('label', 'Template name'),
      { ...textField('name', 'Room name'), optional: true },
      { ...enumField('kind', 'Room type', ROOM_KINDS), optional: true },
      enumField('include', 'Include furniture', ['yes', 'no'])
    ],
    prepare(v) {
      const room = requireTarget(store.data!.rooms, v.target)
      const template = extractRoomAsTemplate(room, store.data!.items, {
        label: String(v.label),
        name: v.name ? String(v.name) : undefined,
        kind: v.kind ? String(v.kind) : undefined,
        includeItems: v.include === 'yes'
      })
      return {
        label: 'Save to the shared local library',
        after: { ...v, items: template.items },
        direct: () => saveCustomTemplate(template)
      }
    }
  },
  {
    id: 'delete_template',
    feature: 'templates',
    title: 'Delete local template',
    fields: () => [choice('target', 'Custom template', custom())],
    prepare(v) {
      const template = store.customTemplates.find((t) => t.id === v.target)
      if (!template || Object.hasOwn(TEMPLATES, String(v.target))) throw Error('Choose a custom template.')
      return {
        label: 'Delete from the shared local library',
        before: template,
        direct: () => deleteCustomTemplate(String(v.target))
      }
    }
  }
]
// Trace the validated result, including carried openings. Never apply a
// temporary transform to the live scene while approval is pending.
function transformPlan(next: ReturnType<typeof previewEdits>) {
  const selected = (e: { id: string }) => store.selection.includes(e.id)
  const outlines: Vec2[][] = [
    ...next.rooms.filter(selected).map((r) => r.polygon),
    ...next.zones.filter(selected).map((z) => z.polygon),
    ...next.items.filter(selected).map(itemFootprint),
    ...next.stairs
      .filter(selected)
      .map((s) => toPlan(s, solve(s.kind, s.params, stairRise(next, s.floorId, store.settings.slab)).footprint)),
    ...next.walls.filter(selected).map((w) => [w.a, w.b])
  ]
  const [polygon, ...others] = outlines
  const lines = others.map((p) => (p.length > 2 ? [...p, p[0]] : p))
  const walls = floorWalls(next, store.activeFloorId, store.settings)
  for (const o of next.openings) {
    if (!store.selection.includes('roomId' in o.host ? o.host.roomId : o.host.wallId)) continue
    const on = openingOnWall(next, o, walls)!
    lines.push(openingSegment(on, o.width), ...openingReview(next, o, on).arcs)
  }
  return { polygon, lines }
}

export const groupTools = ['copy', 'cut', 'paste', 'duplicate', 'move', 'rotate', 'delete'].map(
  (verb): DesignTool => ({
    id: verb + '_selection',
    feature: 'selection',
    title: verb + ' selection',
    fields: () =>
      verb === 'rotate'
        ? [
            numberField('rotation', 'Turn (°)', -360, 360),
            ...point.map((f) => ({ ...f, label: 'Pivot ' + f.label, optional: true }))
          ]
        : verb === 'move'
          ? [numberField('dx', 'Shift X (m)'), numberField('dy', 'Shift Y (m)')]
          : ['paste', 'duplicate'].includes(verb)
            ? point
            : [],
    prepare(v) {
      const label = verb + ' selection'
      const entities = store.selection.map((id) => locate(id)?.e)
      if (
        verb !== 'paste' &&
        (!entities.length || entities.some((e) => !e || !here(e)) || new Set(store.selection).size !== entities.length)
      )
        throw Error('Select items on the active floor first.')
      const clip = verb === 'paste' ? localClip() : selectionClip()
      const before = {
        selected: entities,
        openings: store.data!.openings.filter(
          (o) =>
            !store.selection.includes(o.id) &&
            store.selection.includes('roomId' in o.host ? o.host.roomId : o.host.wallId)
        )
      }
      if (verb === 'delete' || verb === 'cut') {
        if (verb === 'cut' && !clip) throw Error('Select the host to cut an opening.')
        const command = deletion(label)!
        return {
          label,
          before,
          command,
          onSuccess: () => {
            if (verb === 'cut' && clip) saveClip(clip)
          }
        }
      }
      if (verb === 'copy' || verb === 'paste' || verb === 'duplicate') {
        if (!clip) throw Error('Choose a copyable selection in this project.')
        if (verb === 'copy') return { label, before, direct: () => saveClip(clip) }
        const pasted = pasteCommand(clip, [+v.x, +v.y])
        const polygons = clip.rooms.map((r) => r.polygon.map((p) => add(p, pasted.offset)))
        for (const p of polygons) checkRoom(p)
        return {
          label,
          after: { source: clip, center: [v.x, v.y] },
          polygon: polygons[0],
          command: pasted.command,
          onSuccess() {
            if (verb === 'duplicate') saveClip(clip)
            store.selection = pasted.ids
          }
        }
      }
      if (
        !clip &&
        store.selection.some((id) => locate(id)?.t === 'openings') &&
        store.selection.some((id) => locate(id)?.t !== 'openings')
      )
        throw Error('Include the host of each opening before transforming a mixed selection.')
      if (verb === 'rotate' && entities.every((e) => e && 'host' in e))
        throw Error('Rotate the host, or edit the door hinge and swing directly.')
      if (verb === 'rotate' && +v.rotation % 360 === 0) throw Error('Choose a nonzero turn.')
      if ((v.x === undefined) !== (v.y === undefined)) throw Error('Provide both pivot coordinates.')
      const pivot = v.x === undefined ? getSelectionOrigin() : ([+v.x, +v.y] as [number, number])
      const command =
        verb === 'rotate'
          ? rotateSelectionCmd(+v.rotation, pivot ?? undefined)
          : translateSelection([+v.dx, +v.dy], label)
      if (!command?.patches) throw Error('Choose a movable selection.')
      const patches = command.patches
      const next = previewEdits(command)
      const moved = next.rooms.filter((r) => store.selection.includes(r.id))
      for (const r of moved)
        if (
          !isSimple(r.polygon) ||
          next.rooms.some((other) => here(other) && other.id !== r.id && interiorsOverlap(r.polygon, other.polygon))
        )
          throw Error('This transform would overlap or collapse a room.')
      return {
        label,
        before,
        after: { ...v, pivot: verb === 'rotate' ? pivot : undefined, patches },
        ...transformPlan(next),
        command
      }
    }
  })
)

export const routeGroups: Route = (text) => {
  const group =
    /^(copy|cut|paste|duplicate|move|rotate|delete|remove)(?: (?:the )?(?:selection|selected items))?[.!]?$/i.exec(text)
  if (group)
    return start(groupTools.find((t) => t.id === group[1].toLowerCase().replace('remove', 'delete') + '_selection')!)
  const template = /^(add|stamp|place|save|delete|remove) (?:a )?(?:room |custom )?template[.!]?$/i.exec(text)
  if (template)
    return start(templates[/^save$/i.test(template[1]) ? 1 : /^(delete|remove)$/i.test(template[1]) ? 2 : 0])
}

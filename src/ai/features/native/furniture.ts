import {
  start,
  type Route,
  newRequest,
  choice,
  here,
  numberField,
  point,
  requireTarget,
  textField,
  type DesignTool,
  type Field
} from './domain'
import { CATALOG, catalogItem, search, itemFootprint, type CatalogItem } from '@/catalog'
import { addEntity, removeEntity, updateEntity } from '@/editor/commands'
import { store } from '@/editor/store'
import { insideOutline } from '@/editor/geometry'
import { floorWalls } from '@/editor/model'
import { assertItem, itemLimits, newItem, normalizeRotation, placeItem, remember } from '@/editor/furniture'
import type { Item } from '@/types'
import type { Values } from '@/ai/a2ui/protocol'
import { roomOptions } from './properties'
import { immediate, pronoun, type Focus } from './references'
import { cardChoice, editPhrase, editTargets } from './furnitureLanguage'
import { spaceLabels } from '../floor-planning/capabilities'
import { ZONE_KINDS } from '@/editor/presets'
import { measurements } from '../floor-planning/measurements'

export class UnchangedItem extends Error {}
const rotation = numberField('rotation', 'Rotation (°)', -3600, 3600)
const height = (def: CatalogItem) =>
  numberField('z', def.placement === 'ceiling' ? 'Ceiling gap (m)' : 'Elevation (m)', -1, 5)
const scale = (def: CatalogItem) => numberField('scale', 'Uniform scale (×)', itemLimits(def).min, itemLimits(def).max)
const variants = (def: CatalogItem) =>
  choice(
    'variant',
    'Finish',
    (def.variants ?? []).map((v) => ({ label: v.name, value: v.id }))
  )
const optional = (field: Field) => ({ ...field, optional: true })
const walls = () => floorWalls(store.data!, store.activeFloorId, store.settings)
export function matches(q: string) {
  return catalogItem(q) ? [catalogItem(q)!] : search(q)
}
function description(item: Item) {
  const def = catalogItem(item.catalogId)!
  return {
    asset: def.name,
    definition: def.id,
    center: [item.x, item.y],
    rotation: item.rotation,
    scale: item.scale,
    sizeM: def.size.map((n) => Number((n * item.scale[0]).toFixed(4))),
    variant: item.variant ?? def.variants?.[0]?.name ?? 'default',
    name: item.name,
    [def.placement === 'ceiling' ? 'ceilingGap' : 'height']: item.z
  }
}
const query = { ...optional(textField('query', 'Search catalog')), resets: ['asset', 'variant', 'mount'] }
function cards(v: Values): Field {
  return {
    ...choice(
      'asset',
      'Choose an asset',
      matches(String(v.query ?? '')).map((i) => ({ value: i.id, label: i.name }))
    ),
    resets: ['variant', 'mount'],
    kind: 'cards'
  }
}
export const browse: DesignTool = {
  id: 'browse_catalog',
  feature: 'catalog',
  title: 'Furniture catalog',
  fields: (v) => [query, cards(v)],
  submitLabel: 'View details',
  inspect(v) {
    const asset = catalogItem(String(v.asset))!
    return [
      asset.name,
      asset.category,
      asset.id,
      asset.size.join(' × ') + ' m',
      asset.placement,
      'Scale ' + itemLimits(asset).min + '–' + itemLimits(asset).max + '×',
      ...(asset.variants ?? []).map((x) => x.name)
    ].join(' · ')
  },
  prepare() {
    throw Error('Browsing cannot add an item.')
  }
}
export const addItem: DesignTool = {
  id: 'place_item',
  feature: 'furniture',
  family: 'items',
  title: 'Place furniture',
  reconcile(next, previous, patch) {
    if (next.asset === previous.asset) return
    const old = catalogItem(String(previous.asset)),
      def = catalogItem(String(next.asset))
    const { min, max } = itemLimits(def)
    if (!Object.hasOwn(patch, 'scale') && (!def || +next.scale < min || +next.scale > max)) delete next.scale
    if (!Object.hasOwn(patch, 'z') && old?.placement !== def?.placement) delete next.z
  },
  fields(v) {
    const def = catalogItem(String(v.asset))
    const fields = [query, cards(v)]
    const target = choice('room', 'Target', [
      { label: 'Active floor · no room constraint', value: 'floor' },
      ...roomOptions()
    ])
    if (!def) return [...fields, optional(target), ...point.map(optional), optional(rotation)]
    fields.push(target, ...point)
    if (def.placement === 'wall')
      fields.push(
        choice(
          'mount',
          'Wall · pick X/Y on the facing side',
          walls().map((w) => ({ value: w.key, label: w.kind + ' ' + w.key + ' · ' + w.a + ' → ' + w.b }))
        )
      )
    else fields.push(rotation)
    if (def.variants?.length) fields.push(optional(variants(def)))
    fields.push(optional(scale(def)), optional(height(def)))
    return fields
  },
  prepare(v) {
    const def = catalogItem(String(v.asset))!
    const factor = Number(v.scale ?? 1)
    const at = placeItem(
      def.id,
      [+v.x, +v.y],
      Infinity,
      true,
      normalizeRotation(Number(v.rotation ?? 0)),
      v.mount as string | undefined,
      factor
    )
    if (!at || (def.placement === 'wall' && !at.wall))
      throw Error('Choose a point within 0.8 m of the selected wall, on the intended side.')
    const item = newItem(def.id, at, at.rotation, factor)
    item.z = Number(v.z ?? 0)
    item.variant = typeof v.variant === 'string' ? v.variant : null
    assertItem(item)
    const polygon = itemFootprint(item)
    const room = v.room === 'floor' ? undefined : requireTarget(store.data!.rooms, v.room)
    if (room && !insideOutline(polygon, room.polygon))
      throw Error('The footprint extends outside this room. Check the center and rotation.')
    return {
      label: 'Add ' + def.name + (room ? ' · ' + room.name : '') + ' · ' + def.placement,
      polygon,
      after: { ...description(item), room: room?.name, mount: v.mount ?? def.placement },
      createdId: item.id,
      command: addEntity('items', item, 'Add ' + def.name),
      onSuccess: () => remember(def.id)
    }
  }
}
const list = () => store.data!.items.filter(here)
const edits = ['move', 'rotate', 'resize', 'rename', 'elevate', 'recolor', 'remove']
export const itemTools: DesignTool[] = [
  addItem,
  browse,
  ...edits.map(
    (verb): DesignTool => ({
      id: verb + '_item',
      feature: 'furniture',
      family: 'items',
      title: verb[0].toUpperCase() + verb.slice(1) + ' furniture',
      fields(v) {
        const fields = [
          choice(
            'target',
            'Placed item',
            list().map((i) => ({
              value: i.id,
              label: (i.name || catalogItem(i.catalogId)?.name || i.catalogId) + ' · (' + [i.x, i.y] + ') · ' + i.id
            }))
          )
        ]
        const def = catalogItem(list().find((i) => i.id === v.target)?.catalogId ?? '')
        if (def) {
          if (verb === 'move') fields.push(...point)
          if (verb === 'rotate') fields.push(rotation)
          if (verb === 'resize') fields.push(scale(def))
          if (verb === 'rename')
            fields.push({ ...textField('name', 'New name (leave blank to clear)'), clearable: true })
          if (verb === 'elevate') fields.push(height(def))
          if (verb === 'recolor') fields.push(variants(def))
        }
        return fields
      },
      prepare(v) {
        const item = requireTarget(list(), v.target)
        const def = catalogItem(item.catalogId)
        if (!def) throw Error('Asset definition unavailable.')
        const patch: Partial<Item> =
          verb === 'move'
            ? { x: +v.x, y: +v.y }
            : verb === 'rotate'
              ? { rotation: normalizeRotation(+v.rotation) }
              : verb === 'resize'
                ? { scale: [+v.scale, +v.scale, +v.scale] }
                : verb === 'rename'
                  ? { name: String(v.name).trim() || null }
                  : verb === 'elevate'
                    ? { z: +v.z }
                    : verb === 'recolor'
                      ? { variant: String(v.variant) }
                      : {}
        const next = { ...item, ...patch }
        if (verb !== 'remove') {
          assertItem(next)
          if (JSON.stringify(item) === JSON.stringify(next))
            throw new UnchangedItem('This item already has those values.')
        }
        return {
          label: verb[0].toUpperCase() + verb.slice(1) + ' ' + (item.name || def.name) + ' · ' + item.id,
          before: description(item),
          after: verb === 'remove' ? undefined : description(next),
          polygon: itemFootprint(next),
          command: verb === 'remove' ? removeEntity('items', item.id) : updateEntity('items', item.id, patch)
        }
      }
    })
  )
]
function placementReply(text: string, values: Values, focus?: Focus) {
  const spoken = text.trim().replace(/[.!?]$/, '')
  const target = /^(?:(?:put|place) (?:it|this|that one|the previous one) )?in (?:the )?(.+)$/i.exec(spoken)
  if (target) {
    const name = target[1].trim().toLowerCase()
    if (/^(?:room we just created|previous room|last room)$/.test(name)) {
      const room = focus?.ids.rooms
      return room ? { patch: { room } } : { answer: 'Choose an existing room on this floor.' }
    }
    const rooms = store.data!.rooms.filter(here).filter((r) => r.name.toLowerCase() === name || r.id === name)
    if (rooms.length === 1) return { patch: { room: rooms[0].id } }
    return {
      answer: rooms.length
        ? 'More than one room matches. Choose the target by ID.'
        : 'Choose an existing room on this floor.'
    }
  }
  if (/^(?:put|place) (?:it|this|that one|the previous one)\b/i.test(spoken)) {
    const patch = position(spoken.replace(/^(?:put|place) (?:it|this|that one|the previous one) /i, ''))
    return patch ? { patch } : { answer: 'Enter a position in metres and a rotation in degrees.' }
  }
  if (/^(?:use |choose )?(?:the )?(?:other|smaller|larger|previous) .+$/i.test(spoken))
    return { answer: 'Choose a specific catalog card by name or ID.' }
  const asset = cardChoice(spoken, matches(String(values.query ?? '')))
  if (asset) return { patch: { asset } }
}

function itemRequest(text: string, focus?: Focus) {
  function candidatesFor(subject: string, assets: CatalogItem[]) {
    const prior = /^previous (.+)$/i.exec(subject)
    if (prior && !pronoun.test(subject)) {
      const id = focus?.ids.items
      return editTargets(
        list().filter((i) => i.id === id),
        prior[1],
        matches(prior[1])
      )
    }
    return editTargets(list(), pronoun.test(subject) ? 'it' : subject, assets, immediate(focus, 'items'))
  }
  const edit = editPhrase(
    text
      .trim()
      .replace(/^please /i, '')
      .replace(/[.!?]$/, '')
  )
  if (edit) {
    const subject = edit.subject.replace(/^the /i, '')
    const assets = matches(subject)
    const candidates = candidatesFor(subject, assets)
    if (!candidates.length && !pronoun.test(subject) && !/^previous /i.test(subject) && !assets.length) return
    const patch: Values = {}
    if (candidates.length === 1) {
      const target = candidates[0]
      patch.target = target.id
      Object.assign(patch, edit.values(target))
    }
    return { tool: itemTools.find((t) => t.id === edit.verb + '_item')!, patch }
  }
  const match =
    /^(?:please |i (?:need|want) to |can you )?(add|place|show|find|search|browse|move|rotate|resize|rename|elevate|recolor|remove|delete) (?:me )?(?:a |an |the )?(.+?)[.!?]?$/i.exec(
      text
    )
  if (!match) return
  const verb = match[1].toLowerCase().replace('delete', 'remove')
  const [subject, location] = match[2].trim().split(/\s+(?=at\s+(?:\(|x\s*=))/i, 2)
  const generic = /^(?:furniture|catalog|items?)$/i.test(subject)
  let query = generic ? '' : subject.replace(/^catalog (?:for )?/i, '')
  if (query && !matches(query).length) {
    const singular = query.replace(/(ch|sh|x)es$/i, '$1').replace(/s$/i, '')
    if (singular && matches(singular).length) query = singular
  }
  const exact = CATALOG.find((i) => i.name.toLowerCase() === query.toLowerCase() || i.id === query)
  const browsing = ['show', 'find', 'search', 'browse'].includes(verb)
  const known = generic || matches(query).length > 0
  if (
    !browsing &&
    !exact &&
    (spaceLabels(query).label?.toLowerCase() === query.toLowerCase() ||
      Object.hasOwn(ZONE_KINDS, query.toLowerCase()) ||
      /^(?:room|zone|lawn|garden zone)$/i.test(query))
  )
    return
  if (edits.includes(verb)) {
    const selected = candidatesFor(subject, matches(query))
    if (!known && !selected.length) return
    const patch: Values = {}
    if (!generic && selected.length === 1) patch.target = selected[0].id
    return { tool: itemTools.find((t) => t.id === verb + '_item')!, patch }
  }
  if (!known) return
  const patch: Values = {}
  if (location && !browsing) {
    const at = position(location)
    if (at) Object.assign(patch, at)
  }
  if (query) patch.query = query
  if (exact && !browsing) patch.asset = exact.id
  return { tool: browsing ? browse : addItem, patch }
}

export function position(text: string): Values | undefined {
  const match =
    /^(.*?)(?:,?\s*(?:and )?(?:rotated?|rotation)\s*(?:by |to )?([+-]?\d+(?:\.\d+)?)\s*(?:°|degrees?))?\.?$/i.exec(text)
  if (!match) return
  const parsed = measurements(match[1].replace(/^cent(?:er|re) /i, ''))
  if (!parsed || parsed.single !== undefined || parsed.width !== undefined || parsed.length !== undefined) return
  const patch: Values = { ...parsed }
  if (match[2]) patch.rotation = Number(match[2])
  if (Object.keys(patch).length) return patch
}

export const routeFurniture: Route = (text, { task, focus }) => {
  if (task?.operation === addItem.id || task?.operation === browse.id) {
    const reply = task.operation === addItem.id ? placementReply(text, task.values, focus) : undefined
    if (reply?.patch) return { kind: 'reply', patch: reply.patch }
    if (reply?.answer) return { kind: 'message', answer: reply.answer, keep: true }
    if (task.operation === browse.id) {
      const asset = cardChoice(text, matches(String(task.values.query ?? '')))
      if (asset) return { kind: 'reply', patch: { asset } }
    }
  }
  if (/\b(?:called|named)\b/i.test(text)) return
  if (/^move it back[.!]?$/i.test(text))
    return start(
      itemTools.find((t) => t.id === 'move_item')!,
      immediate(focus, 'items') ? { target: focus!.ids.items! } : {}
    )
  const item = itemRequest(text, focus)
  if (item) return start(item.tool, item.patch)
  if (task && !newRequest.test(text) && itemTools.some((t) => t.id === task.operation && t.feature === 'furniture')) {
    const patch = position(text)
    if (patch) return { kind: 'reply', patch }
  }
}

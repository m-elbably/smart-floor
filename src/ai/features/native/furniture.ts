import {
  start,
  type Route,
  newRequest,
  choice,
  here,
  numberField,
  point,
  requireTarget,
  roomNameMatches,
  textField,
  type DesignTool,
  type Field
} from './domain'
import { CATALOG, catalogItem, search, itemFootprint, type CatalogItem } from '@/catalog'
import { addEntity, removeEntity, updateEntity } from '@/editor/commands'
import { store } from '@/editor/store'
import { bbox, dist, insideOutline, pointInPolygon } from '@/editor/geometry'
import { floorWalls } from '@/editor/model'
import { assertItem, itemLimits, newItem, normalizeRotation, placeItem, remember } from '@/editor/furniture'
import type { Item } from '@/types'
import type { Values } from '@/ai/a2ui/protocol'
import { wallChoices } from './openingPlacement'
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
const rooms = () => store.data!.rooms.filter(here)
function placementTargets(def?: CatalogItem) {
  const active = rooms()
  if (def && def.placement !== 'floor') return active
  return [
    ...active,
    ...store.data!.zones.filter(here).map((z) => ({
      ...z,
      name: ZONE_KINDS[z.kind].label + ' zone'
    }))
  ]
}
export function mounts(room: Values[string]) {
  if (!room) return []
  const pieces = room === 'floor' ? [] : wallChoices(room)
  return floorWalls(store.data!, store.activeFloorId, store.settings)
    .filter((w) => room === 'floor' || w.hosts.some((h) => h.roomId === room))
    .map((w, i) => {
      const piece = pieces.find((p) => p.wall.key === w.key)
      const owners = rooms()
        .filter((r) => w.hosts.some((h) => h.roomId === r.id))
        .map((r) => r.name)
      return {
        value: w.key,
        label:
          piece?.label ??
          [
            owners.join(' / ') || 'Free-standing',
            w.kind + ' ' + (i + 1),
            Number(dist(w.a, w.b).toFixed(3)) + ' m'
          ].join(' · '),
        line: [w.a, w.b]
      }
    })
}
const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const terms = CATALOG.map((i) => new Set(tokens([i.name, i.id, i.category, ...i.tags].join(' '))))
// Keep translated nouns as search terms. A catalog family can include an exact ID.
const catalogAliases = new Map([
  ['زرعة', 'plant'],
  ['نبتة', 'plant'],
  ['نبات', 'plant'],
  ['نباتات', 'plant'],
  ['شجرة', 'tree'],
  ['كرسي', 'chair'],
  ['سرير', 'bed'],
  ['كنبة', 'sofa']
])
export function matches(q: string) {
  const key = catalogAliases.get(q.trim())
  if (key) return CATALOG.filter((_, i) => terms[i].has(key))
  const direct = catalogItem(q) ? [catalogItem(q)!] : search(q)
  // Prefer an exact family of catalog IDs over incidental category substrings.
  const family = direct.filter((i) => i.id.startsWith(q.trim().toLowerCase() + '-'))
  if (family.length > 1 && !direct.some((i) => i.name.toLowerCase() === q.trim().toLowerCase())) return family
  const words = tokens(q)
  if (direct.length || words.length < 2) return direct
  return CATALOG.filter((_, i) => words.every((word) => terms[i].has(word)))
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
    if (next.room !== previous.room && !Object.hasOwn(patch, 'mount')) delete next.mount
    if (
      (previous.mount && previous.mount !== next.mount) ||
      (previous.room && previous.room !== next.room && next.room !== 'floor')
    ) {
      for (const key of ['x', 'y']) if (!Object.hasOwn(patch, key)) delete next[key]
    }
    if (next.asset === previous.asset) return
    if (
      next.asset &&
      !Object.hasOwn(patch, 'room') &&
      next.room !== 'floor' &&
      !placementTargets(catalogItem(String(next.asset))).some((t) => t.id === next.room)
    )
      delete next.room
    const old = catalogItem(String(previous.asset)),
      def = catalogItem(String(next.asset))
    const { min, max } = itemLimits(def)
    if (!Object.hasOwn(patch, 'scale') && (!def || +next.scale < min || +next.scale > max)) delete next.scale
    if (!Object.hasOwn(patch, 'z') && old?.placement !== def?.placement) delete next.z
    // A single card reply starts placement. Partial form submissions can still omit values.
    if (!old && patch.asset && Object.keys(patch).length === 1) placementDefaults(next)
  },
  fields(v) {
    const def = catalogItem(String(v.asset))
    const fields = [query, cards(v)]
    const target = choice('room', 'Target', [
      { label: 'Active floor · no room constraint', value: 'floor' },
      ...placementTargets(def).map((r, i, all) => {
        const duplicate = all.some((other) => other !== r && other.name.toLowerCase() === r.name.toLowerCase())
        const label = duplicate ? r.name + ' · ' + (i + 1) + ' · at (' + bbox(r.polygon).min.join(', ') + ') m' : r.name
        return { value: r.id, label }
      })
    ])
    if (!def) return [...fields, optional(target), ...point.map(optional), optional(rotation)]
    fields.push(target)
    if (def.placement === 'wall' && v.room)
      fields.push(
        choice(
          'mount',
          'Wall',
          mounts(v.room).map(({ value, label }) => ({ value, label }))
        )
      )
    fields.push(...point)
    if (def.placement !== 'wall') fields.push(rotation)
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
    const room = v.room === 'floor' ? undefined : requireTarget(placementTargets(def), v.room)
    if (room && !insideOutline(polygon, room.polygon))
      throw Error('The footprint extends outside this target. Check the center and rotation.')
    return {
      label: 'Add ' + def.name + (room ? ' · ' + room.name : '') + ' · ' + def.placement,
      polygon,
      after: {
        ...description(item),
        room: room?.name,
        mount: v.mount ? mounts(v.room).find((w) => w.value === v.mount)?.label : def.placement
      },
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
          if (def.placement === 'floor' && (verb === 'move' || verb === 'resize' || verb === 'rotate')) {
            const origin = rooms().find((r) => insideOutline(itemFootprint(item), r.polygon))
            if (
              origin &&
              pointInPolygon([next.x, next.y], origin.polygon) &&
              !insideOutline(itemFootprint(next), origin.polygon)
            )
              throw Error('The footprint extends outside ' + origin.name + '. Check the center, size and rotation.')
          }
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
    const targets = namedRooms(name, catalogItem(String(values.asset)))
    if (targets.length === 1) return { patch: { room: targets[0].id } }
    return {
      answer: targets.length
        ? 'More than one room matches. Choose the target in the form.'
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

export function placementDefaults(v: Values) {
  const def = catalogItem(String(v.asset))
  if (def) {
    const { min, max } = itemLimits(def)
    v.scale ??= Math.max(min, Math.min(1, max))
    v.z ??= 0
    if (def.placement !== 'wall') v.rotation ??= 0
  }
  return v
}

function namedRooms(name: string, def?: CatalogItem) {
  const label = name.toLowerCase()
  return placementTargets(def).filter(
    (r) =>
      roomNameMatches(r.name, label) ||
      r.id === name ||
      ('props' in r && (r.kind === label || (r.kind === 'grass' && /^(garden|lawn)$/.test(label))))
  )
}

// The model chooses an operation only. Resolve the original words against the live floor
// and the same catalog that supplies the form, keeping room words out of asset search.
export function placementContext(text: string, semantic = false): Values {
  text = text.replace(/\s+/g, ' ')
  const subject = semantic ? text.replace(/^.*?\b(?:add|place|put|get|install)\s+/i, '') : text
  const [phrase, location] = subject
    .trim()
    .replace(/[.!?؟]$/, '')
    .split(/\s+(?=at\s+(?:\(|x\s*=))/i, 2)
  const [, description, name] = /^(.*?)(?:\s+(?:to|in|into|inside|for|في|فى)\s+(?:the\s+)?(.+))?$/i.exec(phrase)!
  const patch: Values = location ? (position(location) ?? {}) : {}
  if (name) {
    const targets = namedRooms(name.trim())
    if (targets.length === 1) patch.room = targets[0].id
  }
  let query = description.trim().replace(/^(?:another|two|three|[2-9])\s+/i, '')
  if (semantic) {
    const words = tokens(query).map((w) => (catalogAliases.has(w.slice(2)) && w.startsWith('ال') ? w.slice(2) : w))
    const known = words.filter((word) => catalogAliases.has(word) || terms.some((set) => set.has(word)))
    query = known.join(' ')
  }
  if (!query || /^(?:furniture|catalog|items?)$/i.test(query)) return patch
  query = catalogSearch(query)
  const items = matches(query)
  if (items.length && query) {
    patch.query = query
    const exact = items.find((i) => i.name.toLowerCase() === query.toLowerCase() || i.id === query)
    if (exact || items.length === 1) {
      patch.asset = (exact ?? items[0]).id
      placementDefaults(patch)
    }
  }
  return patch
}

function catalogSearch(query: string) {
  if (matches(query).length) return query
  const singular = query.replace(/(ch|sh|x)es$/i, '$1').replace(/s$/i, '')
  return singular && matches(singular).length ? singular : query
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
    const scoped = rooms().filter((r) => subject.toLowerCase().startsWith(r.name.toLowerCase() + ' '))
    if (scoped.length === 1 && !list().some((i) => i.name?.toLowerCase() === subject.toLowerCase())) {
      const name = subject.slice(scoped[0].name.length + 1)
      return editTargets(
        list().filter((i) => insideOutline(itemFootprint(i), scoped[0].polygon)),
        name,
        matches(name)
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
    /^(?:please |i (?:need|want) to |can you )?(add|place|put|show|find|search|browse|move|rotate|resize|rename|elevate|recolor|remove|delete) (?:me )?(?:a |an |the )?(.+?)[.!?]?$/i.exec(
      text
    )
  if (!match) return
  const verb = match[1].toLowerCase().replace('delete', 'remove')
  const placing = ['add', 'place', 'put'].includes(verb)
  const context = placing ? placementContext(match[2]) : undefined
  if (context && !context.query) {
    if (/^(?:furniture|catalog|items?)(?:$| (?:in|to|at|inside|into|for) )/i.test(match[2]))
      return { tool: addItem, patch: context }
    return
  }
  const [subject] = match[2].trim().split(/\s+(?=at\s+(?:\(|x\s*=))/i, 2)
  const generic = /^(?:furniture|catalog|items?)$/i.test(subject)
  const query = context
    ? String(context.query)
    : generic
      ? ''
      : catalogSearch(subject.replace(/^catalog (?:for )?/i, ''))
  const exact = CATALOG.find((i) => i.name.toLowerCase() === query.toLowerCase() || i.id === query)
  const browsing = ['show', 'find', 'search', 'browse'].includes(verb)
  if (
    !browsing &&
    !exact &&
    (spaceLabels(query).label?.toLowerCase() === query.toLowerCase() ||
      Object.hasOwn(ZONE_KINDS, query.toLowerCase()) ||
      /^(?:room|zone|lawn|garden zone)$/i.test(query))
  )
    return
  if (context) return { tool: addItem, patch: context }
  const known = generic || matches(query).length > 0
  if (edits.includes(verb)) {
    const selected = candidatesFor(subject, matches(query))
    if (!known && !selected.length) return
    const patch: Values = {}
    if (!generic && selected.length === 1) patch.target = selected[0].id
    return { tool: itemTools.find((t) => t.id === verb + '_item')!, patch }
  }
  if (!known) return
  const patch: Values = {}
  if (query) patch.query = query
  return { tool: browse, patch }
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

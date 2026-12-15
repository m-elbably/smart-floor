import { capabilities, manualGuide, spaceLabels, zoneGuide } from './capabilities'
import { measurements } from './measurements'
import { validName, nameError } from './names'
// Only explicit user facts survive clarification. A draft has no approval or executable call.
import { store } from '@/editor/store'
import { ROOM_KINDS } from '@/editor/presets'
import { MIN_ROOM_SIDE } from '@/editor/rooms'
import type { Entry } from '@/db/conversations'
import { rectangle, sharesEdge, overlaps } from './geometry'
import type { Call } from '@/ai/providers/provider'

export interface RoomTask {
  project: string
  floor: string
  revision: number
  name?: string
  type?: string
  width?: number
  length?: number
  x?: number
  y?: number
  relative?: string
  outdoorOnly?: true
}

export function restoredTask(row?: Entry): RoomTask | undefined {
  if (!row || !['assistant', 'error'].includes(row.kind) || !row.details) return
  try {
    const data = JSON.parse(row.details)
    const task = data?.roomTask
    if (
      data.v !== 1 ||
      !task ||
      typeof task.project !== 'string' ||
      typeof task.floor !== 'string' ||
      !Number.isFinite(task.revision)
    )
      return
    if (
      Object.keys(task).some(
        (k) =>
          ![
            'project',
            'floor',
            'revision',
            'type',
            'name',
            'width',
            'length',
            'x',
            'y',
            'relative',
            'outdoorOnly'
          ].includes(k)
      )
    )
      return
    if ([task.width, task.length, task.x, task.y].some((n) => n !== undefined && !Number.isFinite(n))) return
    if ([task.name, task.relative, task.type].some((s) => s !== undefined && (typeof s !== 'string' || s.length > 160)))
      return
    if (task.name !== undefined && !validName(task.name)) return
    if (task.type && !ROOM_KINDS.includes(task.type)) return
    if (task.outdoorOnly !== undefined && (task.outdoorOnly !== true || (task.type && task.type !== 'outdoor'))) return
    // Older saved briefs included the rest of the prompt after the reference room.
    if (task.relative) task.relative = placementClause(task.relative)
    return task
  } catch {
    return
  }
}

const side = /\b(?:next to|beside|left|right|above|below|north|south|east|west|adjacent|behind|in front of)\b/i
const start = /\b(?:add|create|draw|place|build|propose|want|need|would like|another|new)\b/i
export const cancelTask = /^(?:cancel|stop|never mind|nevermind|forget (?:it|that)|start over)[.! ]*$/i

function placementClause(text: string) {
  return text
    .split(/[.,;!?\n]|\s+(?:at\s+)?(?:coordinates?\b|[xy]\s*[=:]|\()/i)[0]
    .trim()
    .slice(0, 160)
}

// A manual-only answer can suppress a follow-up size being mistaken for a new
// room. It carries no design facts, task or authority to execute anything.
export function manualOnly(row?: Entry) {
  if (row?.kind !== 'assistant' || !row.details) return false
  try {
    const details = JSON.parse(row.details)
    return details?.v === 1 && details.code === 'manualOnly'
  } catch {
    return false
  }
}

export function updateTask(
  text: string,
  previous?: RoomTask,
  afterManual = false
): {
  task?: RoomTask
  answer?: string
  reset?: boolean
  manual?: boolean
  fallback?: boolean
} {
  const project = store.data?.project
  if (/^what (?:can you (?:do|add|create)|(?:room )?types? (?:can you add|do you support))\s*[?.!]*$/i.test(text))
    return { answer: capabilities }
  if (!project) {
    if (/^(?:please )?(?:add|draw|place|build)\b/i.test(text) && !/\bproject\b/i.test(text)) {
      const guide = manualGuide(text)
      if (guide || spaceLabels(text).label || /\broom\b/i.test(text))
        return { answer: 'Open a project first. ' + (guide ?? capabilities) }
    }
    return {}
  }
  if (cancelTask.test(text)) return { answer: 'Cancelled. No changes made.', reset: true }
  const scope = { project: project.id, floor: store.activeFloorId, revision: project.updatedAt }
  const changed =
    previous &&
    (previous.project !== scope.project || previous.floor !== scope.floor || previous.revision !== scope.revision)
  // Keep design questions and unsupported edits out of the mutation path.
  if (/\b(?:delete|remove|resize|rename|undo|redo)\b/i.test(text))
    return { fallback: true, answer: 'Use the manual editor for this change. No changes made.', reset: !!previous }
  if (previous && !changed && /^(?:try again|retry|propose it)[.! ]*$/i.test(text))
    return { task: previous, answer: clarify(previous) }
  if (/^(?:what|which|where|how|is there|do i|list|inspect|tell me|show)\b/i.test(text) && !start.test(text)) {
    const manual = manualGuide(text.replace(/\bfloors?\b/gi, ''))
    return {
      reset: !!previous,
      fallback: !!manual,
      answer: manual
        ? 'Try “List furniture”, “List quantities” or “List walls” for a local inspection. ' + manual
        : undefined
    }
  }
  const position = text.match(side)
  const subject = text.split(side)[0]
  // Quoted names are literal. Bare labels end before the next clause, so a
  // unit declaration cannot become part of the name and bypass validation.
  // Keep a delimited number in the label, but leave 3.5 and 3,5 to measurement validation.
  const nameMatch = subject.match(
    /\b(?:named|called)\s+(?:["“]([^"”]+)["”]|([\p{L}](?:[\p{L}\p{M} ]|-(?!\s+\d)){0,159}?(?: \d+(?=[.,](?!\d)|;|$|\s+(?:measuring|measures|dimensions)\b))?)(?=[.,;]|\s+(?:(?:measuring|measures|measured|measurements?|dimensions?|size|units?|using|use|in|width|length|with|at|of|and)\b|[+−-]?\.?\d)|$))/iu
  )
  const named = (nameMatch?.[1] ?? nameMatch?.[2])?.trim()
  // Names and placement references are data, never requests for another operation.
  const intent = nameMatch ? subject.replace(nameMatch[0], '') : subject
  const { label, type, outdoor, conflict } = spaceLabels(intent)
  const manual = manualGuide(intent)
  if (
    previous?.outdoorOnly &&
    !changed &&
    !start.test(intent) &&
    (manual === zoneGuide || /^patio[.! ]*$/i.test(intent))
  ) {
    const { width, length } = previous
    const size = width && length ? ' Your requested size was ' + width + ' × ' + length + ' m.' : ''
    return { answer: zoneGuide + size + ' No changes made.', reset: true, manual: true }
  }
  if (manual) return { fallback: true, answer: manual, reset: !!previous, manual: true }
  const newRoom = start.test(intent) && (/\broom\b/i.test(subject) || !!label)
  if (/\b(?:move|inspect|list|show|how many|what rooms|instead of)\b/i.test(text) && !newRoom)
    return { reset: !!previous }
  if (changed && !newRoom)
    return {
      answer: 'The project or floor changed. Please describe the room again against the current plan.',
      reset: true
    }
  // A reply like “add a garden” can supply the subject of a pending size.
  const awaitingSubject =
    previous && !previous.name && !previous.type && label && !/\b(?:another|new)\b/i.test(intent) && !/\d/.test(intent)
  const fresh = !!changed || !!(previous && newRoom && !awaitingSubject && !/\binstead\b/i.test(text))
  if (
    conflict ||
    (!fresh &&
      ((previous?.outdoorOnly && type && type !== 'outdoor') ||
        (previous?.type && previous.type !== 'outdoor' && outdoor)))
  )
    return {
      // Two labels may describe a change of type. Preserve ambiguity for new rooms and active briefs.
      fallback: !previous && !newRoom && !/\d/.test(text),
      task: fresh ? undefined : previous,
      answer: 'Please specify one room type or start a new request. No changes made.'
    }
  const anchors = position
    ? store
        .data!.rooms.filter((r) => r.floorId === scope.floor)
        .map((r) => r.name)
        .sort((a, b) => b.length - a.length)
    : []
  const measured = measurements(text, named, anchors)
  if (afterManual && !previous && !newRoom && !label && /\d/.test(text))
    return {
      manual: true,
      answer: 'Use the manual tool for this change. To start a separate room, say “Add a room” with its dimensions.'
    }
  const dimensionsFirst = measured?.width !== undefined && measured.length !== undefined
  const sizeAttempt = !measured && /^[+−.\d-]/.test(intent) && /[*×]|\bby\b|\d\s*m?x/i.test(intent)
  const shortLabel =
    label &&
    intent
      .trim()
      .replace(/[.!]+$/, '')
      .toLowerCase() === label
  const labelledSize = label && (measured === null || measured.width !== undefined || measured.length !== undefined)
  if (!previous && !newRoom && !dimensionsFirst && !shortLabel && !labelledSize && !sizeAttempt) {
    if (start.test(intent)) return { fallback: true, answer: capabilities }
    return {}
  }
  if (!measured)
    return {
      fallback: !previous && !/\d/.test(text),
      task: fresh ? undefined : previous,
      answer:
        'Please repeat the measurements in metres using decimal points and attached signs, for example 3.5 by 4 at (0, 2).'
    }
  const { single, ...patch } = measured
  if (previous && !newRoom && !label && !named && !position && !Object.keys(measured).length)
    return { task: previous, answer: clarify(previous) ?? 'The details are ready. Say “try again” to request review.' }
  const task: RoomTask = { ...(fresh ? undefined : previous), ...scope }
  if (label) {
    if (!task.name || (task.type && type && task.type !== type && task.name.toLowerCase() === task.type))
      task.name = label[0].toUpperCase() + label.slice(1)
    if (outdoor) task.outdoorOnly = true
    if (type) task.type = type
  }
  if (/\b(?:named|called)\b/i.test(subject) && !validName(named)) return { answer: nameError, reset: true }
  if (named) task.name = named
  Object.assign(task, patch)
  if (single !== undefined) {
    const missing = (['width', 'length'] as const).filter((k) => task[k] === undefined || task[k]! < MIN_ROOM_SIDE)
    if (missing.length === 1) task[missing[0]] = single
    else if (missing.length === 0 && (task.x === undefined) !== (task.y === undefined)) {
      if (task.x === undefined) task.x = single
      else task.y = single
    } else return { task, answer: 'Which measurement does that number describe?' }
  }
  if (position) {
    // Keep the constraint separate from the origin and any subsequent instructions.
    task.relative = placementClause(text.slice(position.index))
  }
  // Keep the valid side for correction without recording a rejected dimension as confirmed.
  for (const key of ['width', 'length'] as const)
    if (task[key] !== undefined && task[key]! < MIN_ROOM_SIDE) {
      if (!fresh && previous?.[key] !== undefined)
        return {
          task: previous,
          answer: 'Each side must be at least ' + MIN_ROOM_SIDE + ' metres. Please repeat the correction.'
        }
      delete task[key]
    }
  if (!fresh && previous?.outdoorOnly && outdoor && !task.type && !Object.keys(patch).length && !named)
    return {
      task,
      answer:
        'I kept ' +
        task.name +
        '. Choose a garden surface or supply a starting point. Only choose Outdoor room if you want a wood floor.'
    }
  return { task, answer: clarify(task), reset: fresh }
}

export const roomFields = ['name', 'type', 'width', 'length', 'x', 'y'] as const
export type RoomField = (typeof roomFields)[number]

export function missingFields(t: RoomTask): RoomField[] {
  const missing: RoomField[] = []
  if (!t.type) missing.push('type')
  if (!t.name?.trim()) missing.push('name')
  for (const key of ['width', 'length'] as const)
    if (!Number.isFinite(t[key]) || t[key]! < MIN_ROOM_SIDE) missing.push(key)
  if (store.data?.rooms.some((r) => r.floorId === t.floor) || t.relative || t.x !== undefined || t.y !== undefined)
    for (const key of ['x', 'y'] as const) if (t[key] === undefined) missing.push(key)
  return missing
}

export function mergeRoom(base: RoomTask, patch: Record<string, unknown>) {
  if (
    base.project !== store.data?.project.id ||
    base.floor !== store.activeFloorId ||
    base.revision !== store.data.project.updatedAt
  )
    throw new Error('The design changed. Please start again.')
  const task = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'name') {
      if (!validName(value)) throw new Error(nameError)
      task.name = value.trim()
    } else if (key === 'type') {
      if (!ROOM_KINDS.some((kind) => kind === value)) throw new Error('Choose a supported room type.')
      if (base.outdoorOnly && value !== 'outdoor') throw new Error('Choose Outdoor room or start a new request.')
      task.type = String(value)
    } else if (key === 'width' || key === 'length' || key === 'x' || key === 'y') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Enter a finite number in metres.')
      task[key] = value
    } else throw new Error('Unsupported room field.')
  }
  const required = missingFields(task).filter((k) => k !== 'x' && k !== 'y')
  if (required.length) throw new Error(clarify(task))
  const answer = clarify(task)
  if (!answer) {
    const polygon = rectangle(task.x ?? 0, task.y ?? 0, task.width!, task.length!)
    if (store.data.rooms.some((r) => r.floorId === task.floor && overlaps(polygon, r.polygon)))
      throw new Error('This room overlaps another room. Choose a different starting point.')
  }
  return { task, answer }
}

export function clarify(t: RoomTask) {
  if (t.outdoorOnly && !t.type) {
    const area = Number(t.width) * Number(t.length)
    const size = Number.isFinite(area)
      ? ' · ' + t.width + ' × ' + t.length + ' m · ' + Number(area.toFixed(2)) + ' m²'
      : ''
    return (
      (t.name ?? 'Outdoor space') +
      size +
      '. Choose “Outdoor room” for a wood floor without walls or ceiling, or choose a garden surface.'
    )
  }
  if (!t.type) return t.name ? 'What type of room is ' + t.name + '?' : 'What kind of room would you like to add?'
  if (!t.name?.trim()) return 'What should the room be called?'
  const missing = missingFields(t).filter((k) => k === 'width' || k === 'length')
  if (missing.length)
    return (
      'What ' +
      missing.join(' and ') +
      ' should ' +
      t.name +
      ' have in metres? Each side must be at least ' +
      MIN_ROOM_SIDE +
      ' m.'
    )
  const rooms = store.data?.rooms ?? []
  const anchor = rooms.find((r) => r.floorId === t.floor)
  const description = t.name + ' (' + t.width + ' × ' + t.length + ' m)'
  if (t.relative && t.x !== undefined && t.y !== undefined) {
    const relation = t.relative.match(
      /^(adjacent to|next to|beside|right of|left of|above|below)\s+(?:the\s+)?(?:existing\s+)?(.+)$/i
    )
    if (!relation)
      return 'Please describe the placement as “adjacent to” followed by the room name, or specify a side such as “right of Reception”.'
    const name = relation[2].replace(/^["“]|["”]$/g, '').toLowerCase()
    const matches = rooms.filter((r) => r.floorId === t.floor && r.name.toLowerCase() === name)
    if (matches.length !== 1)
      return (
        'Which room on this floor should ' + t.name + ' touch? Please say “adjacent to” followed by its exact name.'
      )
    const anchor = matches[0]
    const direction = relation[1].toLowerCase().match(/^(right|left|above|below)/)?.[1]
    let polygon
    try {
      polygon = rectangle(t.x, t.y, t.width!, t.length!)
    } catch {
      return 'Please check the dimensions and starting point. These values cannot be drawn accurately.'
    }
    if (overlaps(polygon, anchor.polygon) || !sharesEdge(polygon, anchor.polygon, direction))
      return (
        'At (' +
        t.x +
        ', ' +
        t.y +
        ') m, ' +
        t.name +
        ' would not fit ' +
        t.relative +
        ' with a shared edge and no overlap. What starting point should I use instead?'
      )
  }
  if (t.relative && t.x === undefined && t.y === undefined)
    return (
      'I’ve kept ' +
      description +
      ' ' +
      t.relative +
      '. Automatic relative placement isn’t available yet. You can draw it on the plan or give a starting point in metres.'
    )
  if ((anchor || t.x !== undefined || t.y !== undefined) && (t.x === undefined || t.y === undefined)) {
    if (t.x !== undefined || t.y !== undefined)
      return 'What is the missing ' + (t.x === undefined ? 'horizontal' : 'vertical') + ' starting distance in metres?'
    return anchor
      ? 'Where should ' + description + ' start relative to ' + anchor.name + '? Give X and Y in metres.'
      : 'Where should ' + description + ' start on this floor?'
  }
}

export function requirements(t: RoomTask) {
  const { name, type, width, length, x, y } = t
  return { name, type, width, length, x, y }
}

// Never let a model supply an unrequested origin, even on a first room.
export function mismatch(call: Call, t?: RoomTask) {
  if (call.name !== 'add_rectangular_room') return
  const args = call.args as Record<string, unknown>
  if (!args || typeof args !== 'object' || Array.isArray(args)) return
  if (!t) return 'intent'
  for (const key of ['name', 'type', 'width', 'length', 'x', 'y'] as const) if (args[key] !== t[key]) return key
}

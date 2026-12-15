import { roomLabels, outdoorNames } from './capabilities'
import { ROOM_KINDS } from '@/editor/presets'

// Room intent and names come from roomTask. Consume the full turn before exposing any numeric patch.
type Field = 'width' | 'length' | 'x' | 'y'
type Measurements = Partial<Record<Field, number>> & { single?: number }
const fields = new Set(['width', 'length', 'x', 'y'])
const metres = new Set(['m', 'meter', 'meters', 'metre', 'metres'])
const separators = new Set(['by', 'x', '×', '*'])
const placement = new Set(['at', 'coordinate', 'coordinates', 'position', 'origin'])
// Every word surrounding a measurement must have a role. In particular a colon,
// connector or field label is never permission to discard the preceding text.
const phrasing = new Set([
  ...roomLabels.keys(),
  ...outdoorNames,
  'room',
  'space',
  'type',
  'a',
  'an',
  'the',
  'i',
  'you',
  'can',
  'could',
  'would',
  'like',
  'add',
  'create',
  'draw',
  'place',
  'build',
  'propose',
  'want',
  'need',
  'another',
  'new',
  'rectangular',
  'please',
  'thanks',
  'actually',
  'instead',
  'make',
  'it',
  'change',
  'set',
  'to',
  'and',
  'with',
  'of',
  'is',
  'are',
  'measuring',
  'measures',
  'measured',
  'dimensions',
  'dimension',
  'measurements',
  'size',
  'first',
  'then',
  'inspect',
  'current',
  'project',
  'preserve',
  'existing',
  'validate',
  'proposed',
  'placement',
  'before',
  'requesting',
  'approval',
  'missing'
])
const relations = new Set([
  'next',
  'beside',
  'adjacent',
  'right',
  'left',
  'above',
  'below',
  'north',
  'south',
  'east',
  'west',
  'behind'
])
const decimal = /^[+−-]?(?:\d+(?:\.\d+)?|\.\d+)$/

// Signs belong to the numeric token. Keep unknown words and punctuation so the entire
// expression, including the unit after the last number, must be consumed.
function tokenize(text: string) {
  return text.toLowerCase().match(/[+−-]?(?:\d+(?:\.\d+)?|\.\d+)|mx(?=[+−.\d-])|[\p{L}\p{M}]+|[^\s]/gu) ?? []
}

export function measurements(text: string, name?: string, anchors: string[] = []): Measurements | null {
  // Do not split arithmetic or base-prefixed literals into unrelated fields.
  const numeric = text.replace(/["“][^"”]*["”]/g, '')
  if (/\b0[xbo][\da-f]|(?:\d|\d\s*m(?:et(?:er|re)s?)?)\s*[+−-]\s*[\d.]/i.test(numeric)) return null
  const tokens = tokenize(text)
  const values: Measurements = {}
  let i = 0
  const peek = () => tokens[i] ?? ''
  function take(...choices: string[]) {
    if (!choices.includes(peek())) return false
    i++
    return true
  }
  function scalar() {
    if (!decimal.test(peek())) return
    const value = Number(tokens[i++].replace('−', '-'))
    if (metres.has(peek())) i++
    if (Number.isFinite(value)) return value
  }
  function set(field: Field, value: number | undefined) {
    if (value === undefined || values[field] !== undefined) return false
    values[field] = value
    return true
  }
  function literal(label: string) {
    const parts = tokenize(label)
    if (!parts.length || !parts.every((part, offset) => tokens[i + offset] === part)) return false
    i += parts.length
    return true
  }
  function unit() {
    if (!metres.has(peek())) return false
    i++
    return true
  }

  while (i < tokens.length) {
    const word = peek()
    if (take('named', 'called')) {
      if (!name) return null
      const quote = peek()
      const quoted = take('"', '“')
      if (!literal(name) || (quoted && !take(quote === '"' ? '"' : '”'))) return null
      // An unbounded multiword label directly before a number could swallow
      // a unit or a detached sign. Quoting or “measuring” disambiguates it.
      const endsInRoomType = name.toLowerCase().split(/\s+/).at(-1)
      const roomLabel =
        name.split(/\s+/).length === 2 &&
        (endsInRoomType === 'room' || ROOM_KINDS.some((kind) => kind === endsInRoomType))
      if (!quoted && /\b(?:cm|mm|km|feet|ft|inches|yards|centimet(?:er|re)s?)\b/i.test(name)) return null
      if (!quoted && decimal.test(peek()) && !roomLabel && (/\s/.test(name) || name.endsWith('-'))) return null
      continue
    }
    if (relations.has(word) || (word === 'in' && tokens[i + 1] === 'front' && tokens[i + 2] === 'of')) {
      i += word === 'in' ? 3 : 1
      take('to', 'of')
      take('the')
      take('existing')
      // Only a known room reference may introduce arbitrary words here.
      const quoted = take('"', '“')
      anchors.some(literal)
      if (quoted && !take('"', '”')) return null
      continue
    }
    if (take('use', 'using')) {
      if (decimal.test(peek()) || fields.has(peek()) || peek() === '(') continue
      take('unit', 'units')
      take('=', ':', 'in')
      if (!unit()) return null
      continue
    }
    if (take('in')) {
      if (!unit()) return null
      continue
    }
    if (take('unit', 'units')) {
      take('is', 'are', '=', ':', 'in')
      if (!unit()) return null
      continue
    }
    if (metres.has(word)) {
      // A standalone unit heading must be delimited, e.g. "metres: width 3".
      i++
      if (!take(':')) return null
      continue
    }
    if (phrasing.has(word)) {
      i++
      continue
    }
    if (take(',', ';', ':', '.', '!', '?')) {
      if (
        decimal.test(peek()) &&
        (word === '.' || (word === ',' && tokens[i - 2] !== ')' && Object.keys(values).length))
      )
        return null
      continue
    }
    const placed = placement.has(word) || (word === 'starting' && tokens[i + 1] === 'point')
    if (placed) {
      i += word === 'starting' ? 2 : 1
      take('the')
      take('coordinates', 'coordinate')
      take(':', '=', 'is')
      if (!['(', 'x', 'y'].includes(peek())) return null
    }
    if (take('(')) {
      if (!set('x', scalar()) || !take(',') || !set('y', scalar()) || !take(')')) return null
      if (metres.has(peek())) i++
    } else if (fields.has(peek())) {
      const field = tokens[i++] as Field
      const explicit = take('=', ':', 'is', 'of')
      if (field === 'x' && !placed && !explicit && (values.width !== undefined || values.length !== undefined))
        return null
      if (!set(field, scalar())) return null
    } else if (decimal.test(peek())) {
      const value = scalar()
      if (value === undefined) return null
      if (separators.has(peek()) || peek() === 'mx') {
        i++
        if (!set('width', value) || !set('length', scalar())) return null
      } else if (take('wide')) {
        if (!set('width', value)) return null
      } else if (take('long')) {
        if (!set('length', value)) return null
      } else if (!peek() || (i === tokens.length - 1 && ['.', '!'].includes(peek()))) {
        if (Object.keys(values).length) return null
        return { single: value }
      } else return null
    } else return null
  }
  return values
}

import { CATALOG } from '@/catalog/manifest'
import { ROOM_KINDS, ZONE_KINDS } from '@/editor/presets'

type Kind = typeof ROOM_KINDS[number]

// A label describes a room kind, never a material, template or zone.
export const roomLabels = new Map<string, Kind>(ROOM_KINDS.map(kind => [kind, kind]))
for (const [alias, kind] of Object.entries({
  reception: 'living', lounge: 'living', study: 'office', corridor: 'hallway',
  hall: 'hallway', washroom: 'bathroom', storeroom: 'storage'
} as const)) roomLabels.set(alias, kind)

// These names need a choice. Even a patio may mean a paved zone or an outdoor room.
export const outdoorNames = ['garden', 'patio', 'terrace', 'balcony']
const labels = new RegExp('\\b(' + [...roomLabels.keys(), ...outdoorNames].join('|') + ')\\b', 'gi')
export function spaceLabels(subject: string) {
  const words = subject.toLowerCase().match(labels) ?? []
  const types = new Set(words.map(word => roomLabels.get(word)).filter(kind => kind !== undefined))
  const outdoor = words.find(word => outdoorNames.includes(word))
  const candidate = [...types][0]
  // “Outdoor patio” may still be a zone. Require the explicit room choice.
  const type = outdoor && candidate === 'outdoor' && !/\b(?:outdoor room|type outdoor)\b/i.test(subject)
    ? undefined : candidate
  return { label: outdoor ?? words[0], type, outdoor, conflict: types.size > 1 || (outdoor && type && type !== 'outdoor') }
}

const zoneNames = Object.keys(ZONE_KINDS).filter(kind => kind !== 'patio')
const zone = new RegExp('\\b(' + [...zoneNames, 'zone', 'lawn', 'walkway'].join('|') + ')s?\\b', 'i')
const zoneList = Object.values(ZONE_KINDS).map(z => z.label).join(', ')
export const zoneGuide = 'Say “Add zone” or use Outdoor & Site → Garden zone (G). Choose from ' + zoneList + '.'
export const capabilities = 'I can inspect project, floor and room details, create a project from Home or propose one rectangular room for approval. Room types include ' +
  ROOM_KINDS.join(', ') + '. For local forms try “Add a sofa”, “Set floor material”, “Add wall”, “Add door”, “Add floor” or “Stamp template”. ' + zoneGuide

// Match actual catalog names as well as common groups. Tags such as “garden”
// and “living” also describe spaces, so they cannot identify furniture.
const items = new RegExp('\\b(?:' + CATALOG.map(item => item.name.split(' (')[0]
  .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i')
const manual: [RegExp, string][] = [
  [/\b(?:templates?|furnished)\b/i, 'Room template (T)'],
  [/\b(?:polygon|l-shaped|nonrectangular)\b/i, 'Polygon room (P)'],
  [/\b(?:site|plot|boundary)\b/i, 'Outdoor & Site → Site boundary (B)'],
  [/\b(?:stairs?|staircases?)\b/i, 'Stair (S)'],
  [/\b(?:walls?|fences?)\b/i, 'Free wall (W)'],
  [/\bdoors?\b/i, 'Door (D)'],
  [/\bwindows?\b/i, 'Window (N)'],
  [/\b(?:materials?|paint|tiles?|marble|wood|carpet|concrete|laminate|ceilings?)\b/i, 'the Inspector'],
  [/\b(?:floors?|storeys?|stories|levels?)\b/i, 'the floor controls above the canvas'],
  [/\b(?:furniture|catalog|items?|chairs?|tables?|sofas?|beds?|lamps?|trees?|plants?|lights?|cabinets?|benches)\b/i, 'Furniture (F)']
]

export function manualGuide(subject: string) {
  const tool = items.test(subject) ? 'Furniture (F)' : manual.find(([pattern]) => pattern.test(subject))?.[1]
  if (tool) return 'I couldn’t match the exact action. Try a single command such as “Add furniture” or “Set floor material”, or use the manual control ' + tool + ' in the editor.'
  // “Patio” alone is ambiguous. An explicit zone or surface is never a room.
  if (zone.test(subject) || /\b(?:paving|paved|surface)\b/i.test(subject))
    return zoneGuide
}

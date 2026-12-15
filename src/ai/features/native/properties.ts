import { start, type Route, choice, here, options, requireTarget, textField, type DesignTool } from './domain'
import { immediate, pronoun, type Focus } from './references'
import { updateEntity } from '@/editor/commands'
import { store } from '@/editor/store'
import { FLOOR_MATERIALS } from '@/editor/presets'

export const roomOptions = () =>
  store.data!.rooms.filter(here).map((r) => ({ value: r.id, label: r.name + ' · ' + r.id }))
const properties = [
  textField('name', 'New name'),
  choice('floorMaterial', 'Floor material', options(FLOOR_MATERIALS)),
  { ...textField('wallColor', 'Wall color (#RRGGBB)'), kind: 'color' as const },
  choice('ceiling', 'Ceiling', [
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' }
  ])
]
export const roomTools = properties.map(
  (field): DesignTool => ({
    id: 'room_' + field.key,
    title: field.label,
    feature: 'rooms',
    family: 'rooms',
    fields: () => [choice('target', 'Room', roomOptions()), field],
    prepare(v) {
      const r = requireTarget(store.data!.rooms, v.target)
      if (r.kind === 'outdoor' && ['wallColor', 'ceiling'].includes(field.key))
        throw Error('Outdoor rooms have no walls or ceiling.')
      if (field.key === 'wallColor' && !/^#[0-9a-f]{6}$/i.test(String(v.wallColor)))
        throw Error('Choose a six-digit hex color.')
      const patch =
        field.key === 'name'
          ? { name: String(v.name).trim() }
          : field.key === 'floorMaterial'
            ? { floorMaterial: String(v.floorMaterial) }
            : field.key === 'wallColor'
              ? { wallColor: String(v.wallColor) }
              : { ceiling: v.ceiling === 'on' }
      return {
        label: field.label + ' · ' + r.name + ' · ' + r.id,
        polygon: r.polygon,
        before: { [field.key]: r[field.key as keyof typeof r] },
        after: patch,
        command: updateEntity('rooms', r.id, patch)
      }
    }
  })
)

function propertyRequest(text: string, focus?: Focus) {
  text = text.replace(
    /^(?:set|change) (?:that|the previous|this) room['’]s floor(?: (?:material|finish))?/i,
    'set floor material for previous room'
  )
  text = text
    .trim()
    .replace(/[.!?]$/, '')
    .replace(
      /^(?:please )?(?:set|change) (?!its |floor )(?:the )?(.+?)(?:['’]s)? floor(?: (?:material|finish))?(?: to (.+))?$/i,
      (_, name, material) => 'set floor material for ' + name + (material ? ' to ' + material : '')
    )
  const match =
    /^(?:please )?(rename room|(?:set|change) (?:its |the )?(?:floor (?:material|finish)|wall colou?r|ceiling))(?: (.*))?$/i.exec(
      text.trim().replace(/[.!?]$/, '')
    )
  if (!match) return
  const op = match[1].toLowerCase()
  const key = op.startsWith('rename')
    ? 'name'
    : op.includes('floor')
      ? 'floorMaterial'
      : op.includes('wall')
        ? 'wallColor'
        : 'ceiling'
  const tool = roomTools.find((t) => t.id === 'room_' + key)!
  const parts = /^(?:(.*?) )?to (.+)$/i.exec(match[2] ?? '')
  const target = (parts ? parts[1] : match[2])?.replace(/^(?:of |for )?(?:the )?(?:room )?/i, '')
  const id =
    target && /^previous room$/i.test(target)
      ? focus?.ids.rooms
      : (target ? pronoun.test(target) : op.includes(' its '))
        ? immediate(focus, 'rooms')
        : undefined
  const matches = store
    .data!.rooms.filter(here)
    .filter((r) =>
      id
        ? r.id === id
        : target && !pronoun.test(target) && (r.id === target || r.name.toLowerCase() === target.toLowerCase())
    )
  const patch: Record<string, string> = {}
  if (matches.length === 1) patch.target = matches[0].id
  if (parts) patch[key] = key === 'name' ? parts[2] : parts[2].toLowerCase()
  if (key === 'floorMaterial' && parts) {
    const singular = patch[key].replace(/s$/, '')
    if (Object.hasOwn(FLOOR_MATERIALS, singular)) patch[key] = singular
    if (matches.length === 1 && matches[0].floorMaterial === patch[key])
      return {
        kind: 'message' as const,
        answer: matches[0].name + ' already has ' + FLOOR_MATERIALS[patch[key]].label + ' flooring. No changes made.'
      }
  }
  return start(tool, patch)
}
export const routeProperties: Route = (text, { focus }) => propertyRequest(text, focus)

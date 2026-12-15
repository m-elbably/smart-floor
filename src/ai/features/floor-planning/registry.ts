import { validName, validDescription } from '@/editor/names'
import type { Proposal } from '@/ai/orchestration/orchestrator'
import type { Call, ToolField, ToolDefinition } from '@/ai/providers/provider'
import { activeFloor, createProject, openProject, store } from '@/editor/store'
import { addRoom, uniqueName } from '@/editor/rooms'
import { ROOM_KINDS } from '@/editor/presets'
import { area } from '@/editor/geometry'
import { projectContext } from '@/ai/context/context'
import { overlaps, rectangle } from './geometry'

const string = { type: 'string' }
const number = { type: 'number' }
function tool(
  name: string,
  description: string,
  properties: Record<string, ToolField>,
  required: string[]
): ToolDefinition {
  return {
    type: 'function',
    function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } }
  }
}

export const probe = tool(
  'get_current_project',
  'Read the current project, floor and rooms with measured polygons.',
  {},
  []
)
export const tools = [
  probe,
  tool(
    'create_project',
    'Propose a new project from Home with a ground floor.',
    { name: string, description: string },
    ['name']
  ),
  tool(
    'add_rectangular_room',
    'Propose one confirmed room in metres for approval. Outdoor rooms have wood flooring and no walls or ceiling. No zones. Use living for reception. Supply both x and y only if specified.',
    { name: string, type: { ...string, enum: ROOM_KINDS }, width: number, length: number, x: number, y: number },
    ['name', 'type', 'width', 'length']
  )
]

export class RoomOverlap extends Error {
  constructor() {
    super('This room overlaps an existing room. Choose a different position.')
  }
}

function validate({ name, args }: Call) {
  const schema = tools.find((t) => t.function.name === name)?.function.parameters
  if (!schema) throw new Error('Unsupported tool.')
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Expected an object of tool arguments.')
  const values = args as Record<string, unknown>
  for (const field of schema.required) if (!Object.hasOwn(values, field)) throw new Error(`Please provide ${field}.`)
  for (const [key, value] of Object.entries(values)) {
    if (!Object.hasOwn(schema.properties, key)) throw new Error('Unexpected tool argument.')
    if (
      key === 'name'
        ? !validName(value)
        : key === 'description'
          ? !validDescription(value)
          : typeof value === 'string' && (value.length > 160 || /[\u202a-\u202e\u2066-\u2069]/u.test(value))
    )
      throw new Error('Invalid text in the proposed change.')
    const field = schema.properties[key]
    if (
      field.type === 'number'
        ? !Number.isFinite(value)
        : typeof value !== 'string' || (!value.trim() && key !== 'description')
    )
      throw new Error(`Invalid ${key}.`)
  }
  return values
}

export function prepare(call: Call): Proposal | { result: object; inspection: string } {
  const args = validate(call)
  if (call.name === 'get_current_project') {
    const result = projectContext()
    const inspection = result.open
      ? [
          result.name + ' · ' + result.rooms.length + ' room(s) · ' + result.units,
          ...result.rooms.map((r) => {
            const floor = result.floors.find((f) => f.id === r.floorId)
            return [floor?.name, r.name, r.areaM2 + ' m²', 'Sides (m) ' + r.sidesM.join(', '), r.id].join(' · ')
          })
        ].join('\n')
      : 'No project is open.'
    return { result, inspection }
  }
  const name = (args.name as string).trim()
  if (call.name === 'create_project') {
    if (store.data) throw new Error('Return to Home before creating a project.')
    const description = (args.description as string | undefined)?.trim() ?? ''
    return {
      preview: `Create “${name}” with one ground floor (${store.settings.floorHeight} m high). Project creation cannot be undone.${description ? '\n' + description : ''}`,
      apply(hook) {
        const project = createProject(name, description, hook)
        try {
          openProject(project.id)
        } catch {
          throw new Error('Project created but opening failed. Reopen it from Home instead of creating another copy.')
        }
        return { projectId: project.id, name, defaultFloorId: store.activeFloorId }
      }
    }
  }

  const floor = activeFloor.value
  if (!store.data || !floor) throw new Error('Open a project and select a floor first.')
  const {
    type,
    width,
    length,
    x = 0,
    y = 0
  } = args as { type: string; width: number; length: number; x?: number; y?: number }
  if (!ROOM_KINDS.some((kind) => kind === type)) throw new Error('Unsupported room type.')
  if (
    (args.x === undefined) !== (args.y === undefined) ||
    (store.data.rooms.some((r) => r.floorId === store.activeFloorId) && args.x === undefined)
  )
    throw new Error('Please specify both X and Y coordinates in metres.')
  const polygon = rectangle(x, y, width, length)
  if (store.data.rooms.some((r) => r.floorId === floor.id && overlaps(polygon, r.polygon))) throw new RoomOverlap()
  const areaM2 = area(polygon)
  return {
    room: { name: uniqueName(name), floorId: floor.id, polygon },
    preview: `Add “${uniqueName(name)}” (${type}${type === 'outdoor' ? ' · wood floor, no walls or ceiling' : ''}) to ${store.data.project.name} / ${floor.name}\n${width} × ${length} m · ${areaM2} m²\nStart at (${x}, ${y}) m${args.x === undefined ? ' — default origin' : ''}, extending toward +X and +Y. Room creation can be undone.`,
    apply() {
      const room = addRoom(polygon, { name, kind: type })
      return { roomId: room.id, name: room.name, floorId: floor.id, polygon: room.polygon, width, length, areaM2 }
    }
  }
}

import { discover, type Operation } from '@/ai/orchestration/discovery'

export function selectTools(input: string, room: boolean) {
  const home =
    /^(?:please\s+)?(?:create|new|start|make|add|build)\b|\b(?:create|start|make|add) (?:a |the )?(?:new )?project\b/i.test(
      input.trim()
    )
  const [inspect, create, add] = tools
  const workspace: Operation[] = [
    {
      feature: 'inspection',
      definition: inspect,
      scope: 'workspace',
      effect: 'read',
      result: 'project context',
      eligible: () => true,
      prepare
    },
    {
      feature: 'projects',
      definition: create,
      scope: 'home',
      effect: 'mutation',
      result: 'project and ground floor',
      eligible: () => home && !store.data,
      prepare
    }
  ]
  const rooms: Operation[] = [
    {
      feature: 'rooms',
      definition: add,
      scope: 'project',
      effect: 'mutation',
      result: 'room and measured polygon',
      eligible: () => room && !!activeFloor.value,
      prepare
    }
  ]
  return discover([workspace, rooms], (op) => op.effect !== 'read' || !!store.data || !home)
}

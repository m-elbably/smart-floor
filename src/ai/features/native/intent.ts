import { activeFloor, store } from '@/editor/store'
import { object } from '@/ai/a2ui/protocol'
import type { ToolDefinition } from '@/ai/providers/provider'
import { homeTools } from './domain'
import { CATALOG } from '@/catalog'
import { readerCommands, inspect } from './readers'
import { cameraCommands, handoffs } from './workspace'
import { nativeInventory, resolveTool, startNative, answer, type LocalPlan } from './tasks'
import { clarify, type RoomTask } from '../floor-planning/roomTask'
import { spaceLabels } from '../floor-planning/capabilities'
import { placementContext } from './furniture'
import { openingStart } from './openingPlacement'
import { ZONE_KINDS } from '@/editor/presets'

export type EditorIntent =
  | { camera: ReturnType<typeof cameraCommands>[number] }
  | { local: LocalPlan }
  | { reading: string; control?: string }
  | { room: { task: RoomTask; answer: string } }

// Model IDs follow the same convention as native operations. Reader commands remain human-readable.
const readerId = (command: string) => command.replaceAll(' ', '_')

function available() {
  if (store.recovery || store.view === 'walk' || (store.data && !activeFloor.value)) return []
  return [
    ...nativeInventory.filter((t) => store.data || homeTools.has(t.id)).map((t) => t.id),
    ...(store.data ? ['rectangular_room'] : []),
    ...readerCommands().map(readerId),
    ...cameraCommands().map(([id]) => id),
    ...handoffs()
  ]
}

// The provider selects a workflow. It never supplies a draft, an entity ID or a command.
export function editorIntent(input: string) {
  const offered = available()
  const project = store.data?.project.id
  const floor = store.activeFloorId
  const selection = [...store.selection]
  const definition: ToolDefinition = {
    type: 'function',
    function: {
      name: 'choose_editor_action',
      description: `Select one action or read-only report. Only operation is required. The app collects missing fields, resolves targets and handles approval.
History: undo reverses the most recent change (تراجع). redo reapplies a previously undone change (إعادة التنفيذ). Preserve the direction even when the verb is misspelled.
Workspace: defaults changes design defaults (الإعدادات الافتراضية للتصميم), including grid, slab and wall dimensions. settings only opens the general settings screen. project_name renames the project, project_description edits its description. view changes workspace view settings. For explicit camera navigation use view_2d, view_3d, top_view, front_view, isometric_view, fit_view (reset camera) or fit_selection. Walk requires user control. The favorite action manages catalog favorites, theme changes appearance, units changes measurement units.
Selection: edit_selection changes a shared property of selected objects, select_entity picks an individual object, box_select uses a rectangle. copy_selection and cut_selection send to clipboard. paste_selection inserts clipboard contents (لصق من الحافظة). duplicate_selection creates a second set. Use move_selection, rotate_selection or delete_selection only when the request refers to the selection (العناصر المحددة) as a group.
Floors: Moving an existing level higher in the stack (ترتيب الطوابق) uses up_floor, lower uses down_floor. Only creation uses above_floor for a new story or below_floor for a basement. switch_floor opens the floor picker for navigation (انتقال لطابق آخر), even without a destination. edit_floor changes height, slab or name. Open the requested form regardless of floor count.
Rooms: room_name renames a room (اسم الغرفة), retype_room changes its use or category (نوع الغرفة), reshape_room changes its outline. For new rooms use rectangular_room or polygon_room. Use room_floorMaterial for finishes, room_wallColor for paint, room_ceiling to toggle the ceiling.
Construction: For walls or fences use add_wall to build, edit_wall to modify, remove_wall to demolish or delete. For a single named object, use its specific remove action even with misspellings. Reserve delete_selection for an explicit selection. edit_door changes door size, hinges or swing direction (اتجاه فتح الباب). edit_window changes an existing window. list_doors and list_windows are reports only.
Named furnishings use *_item operations. move_item moves an individual furnishing, rotate_item turns it, and remove_item deletes it. Resolve misspelled furniture names by meaning. A desire for an item in the space uses place_item, including indirect requests. Use browse_catalog only to explore options or search the library. Use exactly rename_item for giving a piece of furniture a new name (اسم قطعة الأثاث), elevate_item changes height above the floor, resize_item changes scale. stamp_template places a saved or preset layout.
Outdoor: add_zone creates garden surfaces including ${Object.keys(ZONE_KINDS).join(', ')}. polygon_zone creates an irregular garden area. change_zone edits surface properties, reshape_zone changes the outline. set_site and clear_site manage the property boundary.
Use list_room_details for active-floor room names, areas, sizes and totals. list_floor_summary is for overall floor statistics. list_quantities covers the project.`,
      parameters: {
        type: 'object',
        properties: { operation: { type: 'string', enum: [...offered] } },
        required: ['operation'],
        additionalProperties: false
      }
    }
  }
  function resolve(args: unknown): EditorIntent {
    if (!object(args) || typeof args.operation !== 'string' || Object.keys(args).some((k) => k !== 'operation'))
      throw Error('Choose one available editor action. No changes made.')
    const requested = args.operation
    const command = readerCommands().find((c) => c === requested || readerId(c) === requested)
    const op = command ? readerId(command) : requested
    if (!offered.includes(op) || !available().includes(op))
      throw Error('Choose one available editor action. No changes made.')
    if (command) return { reading: inspect(command) ?? 'No matching details.' }
    const camera = cameraCommands().find(([id]) => id === op)
    if (camera) {
      if (
        project !== store.data?.project.id ||
        floor !== store.activeFloorId ||
        (op === 'fit_selection' && JSON.stringify(selection) !== JSON.stringify(store.selection))
      )
        throw Error('The workspace changed. Please ask again.')
      return { camera }
    }
    if (handoffs().includes(op))
      return { control: op, reading: 'Continue in Smart Floor to ' + op + '. No changes have been made.' }
    if (op === 'rectangular_room') {
      // Never turn a model-selected substring into confirmed dimensions.
      const project = store.data!.project
      const task: RoomTask = { project: project.id, floor: store.activeFloorId, revision: project.updatedAt }
      const { label, type, conflict, outdoor } = spaceLabels(input)
      if (label && !conflict) {
        task.name = label[0].toUpperCase() + label.slice(1)
        if (type) task.type = type
        if (outdoor) task.outdoorOnly = true
      }
      return { room: { task, answer: clarify(task)! } }
    }
    const tool = resolveTool(op)
    const fields = tool.fields({})
    if (op === 'edit_selection' && !fields[0].options?.length)
      return { local: answer('Select entities of one compatible kind on this floor.') }
    // Resolve literal choices locally, without accepting provider-supplied target identifiers.
    const choices = fields.filter(
      (f) => f.kind === 'choice' && ['theme', 'units', 'kind', 'mode', 'floorMaterial'].includes(f.key)
    )
    const words = new Set(input.toLowerCase().split(/[^\p{L}\p{N}]+/u))
    const literal = choices.flatMap((f) =>
      f.options!.filter((o) => words.has(o.value.toLowerCase())).map((o) => ({ [f.key]: o.value }))
    )
    const query = ['browse_catalog', 'favorite'].includes(op) ? catalogQuery(words) : undefined
    const patch =
      op === 'place_item'
        ? placementContext(input, true)
        : op === 'add_door' || op === 'add_window'
          ? openingStart(op === 'add_door' ? 'door' : 'window', input)
          : query
            ? { query }
            : literal.length === 1
              ? literal[0]
              : undefined
    const prompt =
      !patch && fields.length && fields.every((f) => f.optional) ? 'Check the details before review.' : undefined
    const local = startNative(tool, patch, prompt)
    if (!local) throw Error('The workspace changed. Please ask again.')
    return { local }
  }
  return { definition, resolve }
}

// Use only literal catalog terms. A search narrows the cards, never selects an asset.
function catalogQuery(words: Set<string>) {
  const terms = new Set<string>()
  for (const item of CATALOG) {
    for (const term of [...item.name.toLowerCase().split(' '), item.category, ...item.tags]) {
      if (term.length >= 3 && words.has(term)) terms.add(term)
    }
  }
  return terms.size === 1 ? [...terms][0] : undefined
}

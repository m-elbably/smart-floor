import { box, editSelection, routeSelection } from './selection'
import { workspace, routeWorkspace } from './workspace'
import { levels, routeLevels } from './levels'
import { templates, groupTools, routeGroups } from './groups'
import { openingReply } from './openingPlacement'
import { construction, routeConstruction } from './construction'
import { itemTools, routeFurniture } from './furniture'
import { routeProperties, roomTools } from './properties'
import { immediate, pronoun, readFocus } from './references'
import { shallowRef } from 'vue'
import type { Entry } from '@/db/conversations'
import { activeFloor, store } from '@/editor/store'
import { channel, create, readSurface, object, type Catalog, type Values } from '@/ai/a2ui/protocol'
import { spaceLabels } from '../floor-planning/capabilities'
import { cancelTask } from '../floor-planning/roomTask'
import {
  validate,
  current,
  mergeFields,
  matchingChoices,
  homeTools,
  newRequest,
  parseFields,
  type Draft,
  type DesignTool,
  type Route
} from './domain'
import { routeOutdoor, outdoorTools } from './outdoor'

// Order resolves overlapping verbs. Each feature registers its grammar alongside its tools.
const families: { tools: DesignTool[]; route: Route }[] = [
  { tools: [box, editSelection], route: routeSelection },
  { tools: workspace, route: routeWorkspace },
  { tools: levels, route: routeLevels },
  { tools: [...templates, ...groupTools], route: routeGroups },
  { tools: roomTools, route: routeProperties },
  { tools: construction, route: routeConstruction },
  { tools: itemTools, route: routeFurniture },
  { tools: outdoorTools, route: routeOutdoor }
]
const operations = families.flatMap((f) => f.tools)
export const nativeInventory = operations.map((t) => ({
  id: t.id,
  feature: t.feature,
  title: t.title,
  scope: 'active project and floor',
  effect: t.inspect ? 'read' : 'review',
  inputs: t.fields
}))
const registry = new Map(operations.map((tool) => [tool.id, tool]))
if (registry.size !== operations.length) throw Error('Duplicate native task.')
export function resolveTool(operation: string) {
  const tool = registry.get(operation)
  if (!tool) throw Error('Unknown native operation.')
  return tool
}
export function resolve(d: Draft) {
  const tool = resolveTool(d.operation)
  return { tool, missing: validate(tool, d) }
}
const profile = (draft: Draft, page?: { ids?: string[] }): Catalog => ({
  catalogId: 'urn:smart-floor:editor:1',
  path: 'editor',
  templates: operations.map((t) => t.id),
  submit: 'submitDetails',
  cancel: 'cancelDetails',
  limits: { points: 2048, description: 2000 },
  valid(values) {
    try {
      if (page?.ids && values.asset && !page.ids.includes(String(values.asset))) return false
      resolve(mergeDraft(draft, values))
      return true
    } catch {
      return false
    }
  }
})
function savedDraft(row?: Entry) {
  if (row?.kind !== 'assistant' || row.provider !== 'local' || !row.details) return
  try {
    const meta = JSON.parse(row.details)
    const task: Draft = meta.native
    if (meta.v !== 1 || meta.code !== 'nativeDraft' || !task || !object(task.values) || !current(task)) return
    const { tool } = resolve(task)
    if (tool.feature === 'selection' && !Array.isArray(task.selection)) return
    return { task, tool, row }
  } catch {
    return
  }
}
function restore(entry?: Entry) {
  const saved = savedDraft(entry)
  if (!saved) return
  const { task, tool, row } = saved
  try {
    const page: { ids?: string[] } = {}
    const c = profile(task, page)
    const surface = readSurface(c, JSON.stringify(create(c, task.operation, task.values)))
    if (surface)
      return {
        row,
        task,
        tool,
        surface,
        page,
        pending: undefined as Values | undefined,
        confirm: c.submit,
        cancel: c.cancel,
        handle: channel(c, surface)
      }
  } catch {
    return
  }
}
export const native = shallowRef<ReturnType<typeof restore>>()
export function activateNative(row?: Entry) {
  native.value?.handle.close()
  native.value = restore(row)
}
export type LocalPlan =
  | { state: 'collect'; draft: Draft; answer: string }
  | { state: 'review'; draft: Draft; answer?: never }
  | { state: 'answer'; draft?: never; answer: string }
export const answer = (answer: string): LocalPlan => ({ state: 'answer', answer })
const collect = (draft: Draft, answer: string): LocalPlan => ({ state: 'collect', draft, answer })
function mergeDraft(d: Draft, patch: Values) {
  const tool = registry.get(d.operation)
  if (!tool || !current(d)) throw Error('The target changed. Start a fresh request.')
  return { ...d, values: mergeFields(tool, d.values, patch) }
}
export function progress(d: Draft, patch: Values): LocalPlan {
  try {
    const draft = mergeDraft(d, patch)
    const { tool, missing } = resolve(draft)
    if (tool.prefill && patch.target && Object.keys(patch).length === 1)
      return collect(draft, 'Check the current details and change the values you want to edit.')
    if (missing.length && tool.feature === 'openings' && !tool.id.startsWith('remove_')) {
      const first = missing[0].key
      const question =
        first === 'target'
          ? 'Which opening would you like to change?'
          : first === 'room'
            ? 'Choose the target room or a free-standing wall.'
            : first === 'host'
              ? 'Choose a wall in the form or pick it on the plan.'
              : 'Check the opening details before review.'
      return collect(draft, question)
    }
    const { width, length } = draft.values
    if (!missing.length) return tool.inspect ? answer(tool.inspect(draft.values)) : { state: 'review', draft }
    const area =
      width && length ? ' · ' + width + ' × ' + length + ' m · ' + Number((+width * +length).toFixed(6)) + ' m²' : ''
    return collect(
      draft,
      missing[0].kind === 'cards'
        ? tool.inspect
          ? 'Choose a catalog item to see its details.'
          : 'Choose a catalog item.'
        : tool.title + area + ' · ' + missing.map((f) => f.label).join(', ')
    )
  } catch (e) {
    return collect(d, e instanceof Error ? e.message : 'Check the supplied details.')
  }
}

// Keep the original utterance for history and consent. Route the replacement
// independently of any pending form, even when it goes to a reader or handoff.
export function instruction(input: string) {
  const clean = input.trim().replace(/^(?:please |actually,?\s+|no,\s+|instead,?\s+)/i, '')
  if (/^(?:cancel(?: that| it)?|stop|forget (?:it|that)|never ?mind|start over)[.! ]*$/i.test(clean))
    return { replace: false, text: 'Cancel' }
  const replace =
    /^(?:forget (?:it|that)|cancel(?: that)?|never ?mind|stop|start over)(?:[,.:!]\s*|\s+(?:and |then )?)(.+)$/i.exec(
      clean
    )
  return { replace: !!replace, text: (replace?.[1] ?? clean).replace(/\s+instead[.!]?$/i, '').trim() }
}

export function startNative(tool: DesignTool, patch: Values = {}, prompt?: string) {
  const data = store.data
  if (!data && !homeTools.has(tool.id)) return
  const draft: Draft = {
    project: data?.project.id ?? '',
    floor: data ? store.activeFloorId : '',
    revision: data?.project.updatedAt ?? 0,
    ...(tool.feature === 'selection' ? { selection: [...store.selection] } : {}),
    operation: tool.id,
    values: {}
  }
  return prompt ? collect(draft, prompt) : progress(draft, patch)
}

// Only a compatible follow-up can carry unsent placement controls into the current turn.
// Validate the live surface values again and never persist a handle or approval.
export function pendingPlacementReply(input: string, row?: Entry) {
  const state = native.value
  if (!state?.pending || state.row.id !== row?.id || !current(state.task)) return
  const request = instruction(input)
  if (request.replace) return
  const draft = { ...state.task, values: state.pending }
  try {
    resolve(draft)
    if (draft.operation === 'place_item') {
      const fields = resolveTool(draft.operation).fields(draft.values)
      const choices = matchingChoices(fields, request.text)
      if (choices.length === 1) return progress(draft, choices[0])
      const reply = routeFurniture(request.text, { task: draft, row, focus: readFocus(row) })
      if (reply?.kind === 'reply') return progress(draft, reply.patch)
      if (reply?.kind === 'message' && reply.keep) return collect(draft, reply.answer)
      const patch = parseFields(fields, draft.values, request.text)
      return patch ? progress(draft, patch) : undefined
    }
    const reply = openingReply(draft.operation.endsWith('door') ? 'door' : 'window', draft.values, request.text)
    if (reply?.kind === 'reply') return progress(draft, reply.patch)
    if (reply?.kind === 'message') return collect(draft, reply.answer)
  } catch {
    return
  }
}

export function localPlan(text: string, row?: Entry): LocalPlan | undefined {
  const request = instruction(text)
  text = request.text
  if (request.replace) row = undefined
  const data = store.data
  if ((data && !activeFloor.value) || store.recovery) return
  const saved = savedDraft(row)
  const task = saved?.task
  if ((task || row) && cancelTask.test(text)) return answer('Cancelled. No changes made.')
  if (!task && /^use the same dimensions[.!]?$/i.test(text))
    return answer('Specify the source and the measurements to reuse.')
  if (
    task &&
    /^(?:move it back|use the same dimensions|(?:copy|paste|duplicate|move|rotate|delete|remove|cut))[.!]?$/i.test(text)
  )
    return collect(task, 'Specify the target, position or dimensions, or name the selection explicitly.')
  if (/\b(?:and then|then|and)\s+(?:add|place|delete|remove|create|move|change|rename|rotate|edit)\b/i.test(text))
    return task ? collect(task, 'Give one instruction at a time.') : answer('Give one instruction at a time.')
  const followup = pendingPlacementReply(text, row)
  if (followup) return followup
  const context = { task, row, focus: readFocus(row) }
  // Prefer an offered choice over a bare noun that could open another task.
  const fields = saved ? saved.tool.fields(saved.task.values) : []
  if (saved && !newRequest.test(text)) {
    const { tool, task: d } = saved
    if (tool.family && pronoun.test(text.replace(/[.!?]$/, ''))) {
      const ref = immediate(context.focus, tool.family)
      const options = fields.find((f) => f.key === 'target')?.options
      if (ref && options?.some((o) => o.value === ref)) return progress(d, { target: ref })
      return collect(d, 'Choose a current target on this floor.')
    }
    const choices = matchingChoices(fields, text)
    if (choices.length === 1) return progress(d, choices[0])
    if (choices.length > 1) return collect(d, 'More than one choice matches. Use the ID or choose in the form.')
  }
  for (const { route } of families) {
    if (!data && route !== routeWorkspace) continue
    const intent = route(text, context)
    if (!intent) continue
    switch (intent.kind) {
      case 'message':
        return task && intent.keep ? collect(task, intent.answer) : answer(intent.answer)
      case 'reply':
        return task ? progress(task, intent.patch) : undefined
      case 'start': {
        const { tool, patch, prompt } = intent
        return startNative(tool, patch, prompt)
      }
    }
  }
  if (!saved) return
  if (newRequest.test(text) && (/\b(?:named|called|room|project)\b/i.test(text) || spaceLabels(text).label)) return
  if (newRequest.test(text)) return collect(saved.task, 'Please specify the action and target, or cancel this form.')
  const d = saved.task
  const patch = parseFields(fields, d.values, text)
  return patch
    ? progress(d, patch)
    : collect(d, 'I kept your details. Use the fields below or specify the field to change.')
}

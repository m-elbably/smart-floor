import { resetFeedback, warning, dirty } from '@/ai/a2ui/feedback'
import { askApproval, respond } from './approval'
export { approval, proposal, respond } from './approval'
import { readFocus, appliedFocus, type Focus } from '@/ai/features/native/references'
import { clouds } from '@/ai/providers/contract'
import { handoff } from '@/ai/features/native/workspace'
import {
  activateNative,
  answer,
  instruction,
  localPlan,
  native,
  progress,
  resolve,
  resolveTool
} from '@/ai/features/native/tasks'
import { reviewLocal } from '@/ai/orchestration/local'
import type { Interaction } from '@/ai/features/floor-planning/turn'
import { inspect } from '@/ai/features/native/readers'
import { history } from './history'
import { readPreference, rememberProvider } from './preferences'
import { computed, reactive, ref, watch } from 'vue'
import { closeProject, openProject, store } from '@/editor/store'
import { useDb, scheduleSave } from '@/db/sqlite'
import { get, tx } from '@/db/repo'
import * as db from '@/db/conversations'
import { bytes, createProvider, discover, type Message } from '@/ai/providers/provider'
import { projectContext, summary } from '@/ai/context/context'
import { activate, detailsFor, live, roomSubmission } from '@/ai/features/floor-planning/liveRoom'
import { updateTask, restoredTask, requirements, manualOnly } from '@/ai/features/floor-planning/roomTask'
import { RoomOverlap, probe } from '@/ai/features/floor-planning/registry'
import { run } from '@/ai/features/floor-planning/turn'

import {
  config,
  connection,
  connected,
  clearConnections,
  disconnectProvider,
  checkedAt,
  selected,
  activeApi,
  selectedConnection,
  redact,
  redactor
} from './connections'
export { config, activeApi, choices, checkedAt, providerLabel, selected } from './connections'

export function switchModel(id: string) {
  const c = selectedConnection(id)
  if (!c || busy.value) return
  Object.assign(config, c.settings)
  checkedAt.value = c.time
  ready.value = true
  selected.value = id
  configuring.value = false
}
export function disconnect() {
  cancel()
  disconnectProvider()
  ready.value = false
  checkedAt.value = 0
  config.key = ''
  models.value = []
  selected.value = ''
}
export const models = ref<string[]>([])
export const configuring = ref(false)
export const operation = ref('')
export const unavailable = ref(false)
export const status = computed(() =>
  operation.value === 'check'
    ? 'Checking…'
    : unavailable.value
      ? 'Unavailable'
      : ready.value
        ? 'Checked at ' + new Date(checkedAt.value).toLocaleTimeString()
        : 'Not checked'
)
export const ready = ref(false)
export const toolSupport = ref<'unknown' | 'verified' | 'unsupported'>('unknown')
watch(
  ready,
  (ok) => {
    toolSupport.value = ok ? 'verified' : 'unknown'
  },
  { flush: 'sync' }
)
export const busy = ref(false)
export const reopen = ref<{ project: string; thread: string }>()
export const error = ref('')
export const transfer = ref<{ row: string; key: string; scope: string; revision?: number }>()
export const transferAction = ref<{ key: string; project?: string }>()
export function takeControl(id: string, project?: string) {
  const token = transfer.value
  transfer.value = undefined
  if (
    !token ||
    busy.value ||
    current.value?.archivedAt ||
    token.row !== id ||
    id !== messages.value.at(-1)?.id ||
    token.scope !== draftKey.value ||
    token.revision !== store.data?.project.updatedAt ||
    store.recovery
  )
    return
  if (project && !store.projects.some((p) => p.id === project)) return
  if (token.key === 'close project') navigate(null)
  else if (token.key === 'open project' && project) navigate(project)
  else {
    transferAction.value = { key: token.key, project }
    transferAction.value = undefined
  }
}

export const threads = ref<db.Thread[]>([])
export const activeId = ref('')
export const current = computed(() => threads.value.find((t) => t.id === activeId.value))
export const messages = ref<db.Entry[]>([])
export const owner = () => store.data?.project.id ?? null
export const draftKey = computed(() => activeId.value || 'new-' + owner())
const drafts = reactive(new Map<string, string>())
export const input = computed({
  get: () => drafts.get(draftKey.value) ?? '',
  set: (v) => drafts.set(draftKey.value, v)
})
export const consent = ref<{
  destination: string
  source?: string
  text: string
  context: string
  inspection: string
  thread: string
  model: string
  history: Message[]
}>()
export const includeHistory = ref(false)
let controller: AbortController | undefined

let count = 60

export function refresh() {
  threads.value = db.threads(useDb())
  messages.value = activeId.value ? db.entries(useDb(), activeId.value, count) : []
}

export function older() {
  count += 60
  refresh()
}

export function select(id = '') {
  transfer.value = undefined
  count = 60
  reopen.value = undefined
  activeId.value = id
  consent.value = undefined
  error.value = ''
  refresh()
}

export function resume() {
  select(db.threads(useDb()).find((t) => t.projectId === owner() && !t.archivedAt)?.id)
}

export function cancel() {
  controller?.abort()
  respond(false)
  consent.value = undefined
}

watch(
  () => config.provider,
  () => {
    config.key = ''
    config.api = undefined
    config.effort = undefined
  },
  { flush: 'sync' }
)
watch(
  () => [input.value, store.activeFloorId, store.data?.project.updatedAt],
  () => {
    consent.value = undefined
  },
  { flush: 'sync' }
)
watch(
  () => [config.provider, config.url],
  () => {
    config.model = ''
    models.value = []
  },
  { flush: 'sync' }
)

export function restoreProvider() {
  if (busy.value) return
  clearConnections()
  ready.value = false
  consent.value = undefined
  config.key = ''
  checkedAt.value = 0
  models.value = []
  try {
    const valid = readPreference()
    if (valid) {
      Object.assign(config, valid)
      if (valid.provider === 'openai') config.api = 'auto'
      if (valid.provider === 'lmstudio') models.value = [valid.model]
    }
  } catch {
    // An invalid preference must never prevent the editor from starting.
  }
}
watch(
  config,
  () => {
    if (busy.value) cancel()
    selected.value = ''
    toolSupport.value = 'unknown'
    ready.value = false
    unavailable.value = false
    checkedAt.value = 0
    consent.value = undefined
    error.value = ''
  },
  { flush: 'sync' }
)

function record(turn: db.Turn, kind: db.Entry['kind'], body: string, details?: object) {
  tx(useDb(), () => db.append(useDb(), turn, kind, body, details))
  scheduleSave()
  refresh()
}

// The current tail is the sole source of resumable facts. No persisted action is executable.
watch(
  [
    activeId,
    () => messages.value.at(-1)?.id,
    () => current.value?.archivedAt,
    owner,
    () => store.activeFloorId,
    () => store.data?.project.updatedAt,
    () => config.provider,
    () => config.model,
    () => config.url,
    () => (native.value?.task.selection ? JSON.stringify(store.selection) : undefined)
  ],
  () => {
    const row = messages.value.at(-1)
    const visible =
      row?.conversationId === activeId.value && current.value?.projectId === owner() && !current.value?.archivedAt
        ? row
        : undefined
    resetFeedback()
    activate(visible)
    activateNative(visible)
  },
  { flush: 'sync' }
)

function savedRoom() {
  const row = messages.value.at(-1)
  const task = restoredTask(row)
  if (
    !row ||
    !task ||
    row.conversationId !== activeId.value ||
    current.value?.archivedAt ||
    current.value?.projectId !== owner() ||
    task.project !== owner() ||
    task.floor !== store.activeFloorId ||
    task.revision !== store.data?.project.updatedAt ||
    JSON.parse(row.details!).code !== 'roomReady'
  )
    return
  return { row, task }
}
export const resumable = computed(() => !!savedRoom())

export async function submitSurface(raw: string) {
  const state = live.value
  const event = state?.handle.read(raw)
  if (!state || busy.value || consent.value) return
  if (!event) {
    warning.value = 'These details could not be accepted. Check the current form or reply in chat.'
    return
  }
  const { task, row, taskId, surface } = state
  try {
    const { merged, next, body } = roomSubmission(state, event)
    if (redact(body) !== body || redact(raw) !== raw) throw new Error('Remove the API key from the room details.')
    const turn = {
      conversationId: row.conversationId,
      turnId: crypto.randomUUID(),
      provider: 'local',
      model: ''
    }
    const dbi = useDb()
    tx(dbi, () => {
      const thread = db.lookup(dbi, row.conversationId)
      if (
        live.value !== state ||
        activeId.value !== row.conversationId ||
        !thread ||
        thread.archivedAt ||
        thread.projectId !== owner() ||
        task.project !== owner() ||
        task.floor !== store.activeFloorId ||
        task.revision !== store.data?.project.updatedAt ||
        db.entries(dbi, row.conversationId, 1)[0]?.id !== row.id
      )
        throw new Error('This form has expired.')
      db.append(dbi, turn, 'user', body, {
        code: 'roomSubmission',
        taskId,
        source: row.id,
        generation: surface.id,
        status: event.cancel ? 'cancelled' : 'completed',
        values: event.context
      })
      db.append(
        dbi,
        turn,
        'assistant',
        merged?.answer ?? (next ? 'Details saved. Ready for review.' : 'Cancelled. No changes made.'),
        next ? { ...detailsFor(next, taskId), code: merged?.answer ? 'clarify' : 'roomReady' } : undefined
      )
    })
    activate()
    scheduleSave()
    refresh()
    if (next && !merged?.answer && ready.value) await request('continue')
  } catch (e) {
    warning.value = e instanceof Error ? e.message : 'Unable to save these details.'
  }
}

export async function request(action: 'discover' | 'check' | 'send' | 'consented' | 'continue', raw?: string) {
  const saved = action === 'continue' || (action === 'consented' && consent.value?.source) ? savedRoom() : undefined
  if ((action === 'continue' || (action === 'consented' && consent.value?.source)) && !saved) return
  const state = native.value
  if (
    raw !== undefined &&
    (!state ||
      action !== 'send' ||
      state.row.id !== messages.value.at(-1)?.id ||
      state.row.conversationId !== activeId.value)
  )
    return
  const submission = raw === undefined ? undefined : state!.handle.read(raw)
  if (raw !== undefined && !submission) {
    warning.value = 'Check the selected values or reopen this task.'
    return
  }
  const text = submission
    ? submission.cancel
      ? 'Cancel'
      : state!.tool.title + ' · Details submitted'
    : saved
      ? 'Propose the confirmed room.'
      : input.value.trim()
  const sending = action === 'send' || action === 'consented' || action === 'continue'
  if (busy.value || (sending && (!text || store.recovery || current.value?.archivedAt))) return
  error.value = ''
  if (sending && (text.length > 16000 || bytes(text) > 32768)) {
    consent.value = undefined
    error.value = 'Message too large. Please shorten it.'
    return
  }
  const tail = messages.value.at(-1)
  const route = instruction(text)
  const previous = route.replace ? undefined : restoredTask(tail)
  const focus = readFocus(tail)
  const control = sending && !saved && !submission ? handoff(route.text) : undefined
  const reading = control
    ? 'Continue in Smart Floor to ' + control + '. No changes have been made.'
    : sending && !saved && !submission
      ? inspect(route.text)
      : undefined
  const local = submission
    ? submission.cancel
      ? answer('Cancelled. No changes made.')
      : progress(state!.task, submission.context)
    : sending && !reading && !saved
      ? localPlan(text, tail)
      : undefined
  const plan: ReturnType<typeof updateTask> = saved
    ? { task: saved.task }
    : sending
      ? local
        ? {}
        : reading
          ? { answer: reading }
          : updateTask(route.replace ? route.text : text, previous, !route.replace && manualOnly(tail))
      : {}
  const inference = sending && !local && !plan.answer
  if (inference && !ready.value) {
    error.value = 'Connect and check a model to send this request. Local editor actions are available offline.'
    return
  }
  const context = inference ? JSON.stringify(summary()) : ''
  // Disclose carried facts separately. Full prior chat stays opt-in for cloud requests.
  const disclosure = context + (plan.task ? '\nRoom brief: ' + JSON.stringify(requirements(plan.task)) : '')
  let recent = !inference || route.replace || plan.reset ? [] : history(messages.value)
  while (recent.length && text.length + disclosure.length + recent.reduce((n, m) => n + m.content.length, 0) > 16000)
    recent.splice(0, 2)
  if ((inference && redact(config.model) !== config.model) || redact(text) !== text || (raw && redact(raw) !== raw)) {
    error.value = 'Remove credentials from the model name and conversation.'
    return
  }
  if (inference && config.provider !== 'lmstudio') {
    const inspection = JSON.stringify(projectContext())
    if (bytes(inspection) > 49152) {
      consent.value = undefined
      error.value = 'Project inspection too large for cloud review. Use a smaller project or work locally.'
      return
    }
    const c = consent.value
    if (
      action !== 'consented' ||
      !c ||
      c.thread !== draftKey.value ||
      c.source !== saved?.row.id ||
      c.text !== text ||
      c.context !== disclosure ||
      c.inspection !== inspection ||
      c.model !== config.model ||
      JSON.stringify(c.history) !== JSON.stringify(recent)
    ) {
      includeHistory.value = false
      consent.value = {
        destination: clouds[config.provider].base + ' · ' + activeApi.value,
        source: saved?.row.id,
        text,
        context: disclosure,
        inspection,
        model: config.model,
        thread: draftKey.value,
        history: recent
      }
      return
    }
    if (!includeHistory.value) recent = []
  }
  consent.value = undefined
  operation.value = action
  busy.value = true
  controller = new AbortController()
  const { signal } = controller
  let turn: db.Turn | undefined
  let committed = false
  let dispatched = false
  let expectedOwner = owner()
  const safe = redactor()
  try {
    if (action === 'discover') {
      const selectedProvider = config.provider
      const url = config.url
      models.value = []
      ready.value = false
      unavailable.value = false
      const ids = await discover(config, signal)
      signal.throwIfAborted()
      if (config.provider !== selectedProvider || url !== config.url) return
      if (ids.some((id) => redact(id) !== id)) throw Error('Invalid model list.')
      models.value = ids
      if (selectedProvider === 'lmstudio' && !ids.includes(config.model)) config.model = ''
      return
    }
    if (
      sending &&
      !plan.answer &&
      !local &&
      safe(JSON.stringify([disclosure, recent, projectContext()])) !==
        JSON.stringify([disclosure, recent, projectContext()])
    )
      throw Error('Remove credentials from the request context.')
    const settings = connection()
    if (action === 'check') {
      const provider = createProvider(settings)
      unavailable.value = false
      ready.value = false
      toolSupport.value = 'unknown'
      if (!(await provider.check(signal, probe)).tools) {
        toolSupport.value = 'unsupported'
        throw new Error('Tool calling unavailable. Choose a compatible model.')
      }
      signal.throwIfAborted()
      try {
        rememberProvider(provider, config.url)
      } catch {
        error.value = 'Connected, but the model preference could not be saved.'
      }
      checkedAt.value = Date.now()
      connected(settings)
      ready.value = true
      configuring.value = false
      return
    }
    if (
      (local?.draft && safe(JSON.stringify(local.draft)) !== JSON.stringify(local.draft)) ||
      safe(text) !== text ||
      (inference && safe(settings.model) !== settings.model)
    )
      throw new Error('Remove the API key from your request or model name.')
    if (inference && text.length + disclosure.length > 16000)
      throw new Error('Request too large. Please narrow the request.')
    const scope: db.Turn = {
      conversationId: activeId.value || crypto.randomUUID(),
      turnId: crypto.randomUUID(),
      model: inference ? settings.model.trim() : '',
      provider: inference ? settings.provider : 'local'
    }
    if (activeId.value && db.entries(useDb(), scope.conversationId, 1)[0]?.id !== tail?.id) {
      refresh()
      throw Error('The conversation changed. Review the latest message before continuing.')
    }
    if (saved) {
      scope.turnId = saved.row.turnId
    } else db.begin(useDb(), scope, owner(), text, !activeId.value)
    turn = scope
    scheduleSave()
    if (!saved && !submission) input.value = ''
    activeId.value = scope.conversationId
    refresh()
    // restoredTask validated the original tail. A continuation does not append a new user message.
    const previousId = previous && !plan.reset && JSON.parse(tail!.details!).taskId
    const taskId = typeof previousId === 'string' ? previousId : scope.turnId
    if (local && local.state !== 'review') {
      record(scope, 'activity', 'Checked editor requirements locally', { code: 'clarify' })
      record(
        scope,
        'assistant',
        safe(local.answer),
        local.draft ? { code: 'nativeDraft', native: local.draft, focus } : undefined
      )
      return
    }
    if (plan.answer) {
      // A local read is a detour, not a replacement for a confirmed task.
      let details: object | undefined
      if (reading && !control) {
        if (state && !route.replace) details = { code: 'nativeDraft', native: state.task, focus }
        else if (
          previous &&
          previous.revision === store.data?.project.updatedAt &&
          previous.floor === store.activeFloorId &&
          previous.project === owner()
        )
          details = detailsFor(previous, taskId)
        else if (focus) details = { focus }
      } else if (plan.task) details = detailsFor(plan.task, taskId)
      else if (plan.manual) details = { code: 'manualOnly' }
      record(
        scope,
        'activity',
        reading
          ? 'Inspected the editor locally'
          : plan.task
            ? 'Checked room requirements locally'
            : 'Checked request locally',
        { code: 'clarify' }
      )
      record(scope, 'assistant', safe(plan.answer), details)
      if (control)
        transfer.value = {
          row: messages.value.at(-1)!.id,
          key: control,
          scope: draftKey.value,
          revision: store.data?.project.updatedAt
        }
      return
    }
    let retain = false
    let resultFocus: Focus | undefined
    const ui: Interaction = {
      history: recent,
      room: plan.task,
      retain() {
        retain = true
      },
      verify() {
        const t = db.lookup(useDb(), scope.conversationId)
        if (
          !t ||
          t.archivedAt ||
          activeId.value !== t.id ||
          t.projectId !== expectedOwner ||
          owner() !== expectedOwner ||
          (inference && (settings.provider !== config.provider || settings.model !== config.model))
        )
          throw new Error('Conversation or configuration changed.')
      },
      expire() {
        respond(false)
      },
      event(label, code) {
        record(scope, 'activity', label, { code })
        if (code === 'dispatch') dispatched = true
      },
      onCreate(project) {
        if (signal.aborted || scope.conversationId !== activeId.value) throw new Error('Conversation changed.')
        db.associate(useDb(), scope.conversationId, project.id, scope)
        db.append(useDb(), scope, 'receipt', 'Created ' + project.name + ' · Ground Floor', { projectId: project.id })
      },
      approve(preview, room) {
        if (safe(preview) !== preview) throw new Error('Sensitive proposal blocked.')
        record(scope, 'proposal', preview)
        return askApproval(preview, room)
      },
      applied(receipt, result) {
        committed = true
        if ('entityId' in result) {
          if (local?.state === 'review') {
            const family = resolveTool(local.draft.operation).family
            resultFocus = appliedFocus(focus, family, result.entityId ?? local.draft.values.target)
          }
          record(scope, 'receipt', receipt, { entityId: result.entityId })
        } else if ('roomId' in result) {
          resultFocus = appliedFocus(focus, 'rooms', result.roomId)
          try {
            record(scope, 'receipt', receipt, { roomId: result.roomId })
          } catch {
            throw new Error('History incomplete. Check the applied room in the editor.')
          }
        } else {
          expectedOwner = owner()
          refresh()
        }
      }
    }
    if (local?.state === 'review') {
      const draft = local.draft
      const prepare = () => {
        const { tool, missing } = resolve(draft)
        if (missing.length) throw Error('Incomplete details.')
        return tool.prepare(draft.values)
      }
      let first
      try {
        first = prepare()
      } catch (e) {
        record(scope, 'assistant', safe(e instanceof Error ? e.message : 'Invalid details.'), {
          code: 'nativeDraft',
          focus,
          native: draft
        })
        return
      }
      record(scope, 'activity', 'Validated ' + draft.operation, { code: 'validated' })
      const outcome = await reviewLocal(prepare, ui, signal, first)
      record(scope, 'assistant', outcome, resultFocus ? { focus: resultFocus } : undefined)
      return
    }
    const reply = await run(createProvider(settings), text, ui, signal)
    signal.throwIfAborted()
    record(
      scope,
      'assistant',
      safe(reply),
      retain && plan.task ? detailsFor(plan.task, taskId) : resultFocus ? { focus: resultFocus } : undefined
    )
  } catch (e) {
    const reason = signal.aborted ? 'Request cancelled.' : e instanceof Error ? e.message : 'Assistant unavailable.'
    const description = safe(
      committed
        ? 'Applied · Summary unavailable. Inspect the design. ' + reason
        : dispatched
          ? 'Check the project before continuing. ' + reason
          : reason
    )
    if (!turn) {
      error.value = description
      unavailable.value = !signal.aborted && !sending
    } else {
      try {
        const field = /overlap|coordinates/i.test(reason)
          ? 'Position'
          : /width|length|sides/.test(reason)
            ? 'Dimensions'
            : ''
        const code = committed
          ? 'Summary unavailable'
          : dispatched
            ? 'Inspect design'
            : signal.aborted
              ? 'Stopped'
              : /changed/.test(reason)
                ? 'Expired'
                : field
                  ? 'Validation failed'
                  : 'Request failed'
        // An overlap invalidates just the requested placement. A new user turn is required.
        const roomTask =
          !dispatched && e instanceof RoomOverlap && plan.task
            ? { ...plan.task, x: undefined, y: undefined }
            : undefined
        record(turn, 'error', description, { code, field, roomTask })
        if (current.value?.projectId !== owner()) {
          const linked = current.value?.projectId
          select()
          if (linked) reopen.value = { project: linked, thread: turn.conversationId }
          error.value = description
        }
      } catch {
        error.value = 'History incomplete. Inspect your design before continuing.'
      }
    }
  } finally {
    operation.value = ''
    controller = undefined
    busy.value = false
  }
}

export const pendingSwitch = ref<(() => void) | null>(null)
// Recovery can start in a transaction outside the assistant. Never carry a
// queued switch, proposal or partial transcript across a connection failure.
watch(
  () => store.recovery,
  (paused) => {
    if (paused) {
      pendingSwitch.value = null
      cancel()
      activeId.value = ''
      messages.value = []
      threads.value = []
      reopen.value = undefined
    } else {
      resume()
    }
  },
  { flush: 'sync' }
)

export function guarded(action: () => void) {
  if (
    store.recovery ||
    (dirty.value && typeof window !== 'undefined' && !window.confirm('Continue and discard unsubmitted form edits?'))
  )
    return
  if (busy.value) pendingSwitch.value = action
  else action()
}
export function stopAndSwitch() {
  const next = pendingSwitch.value
  pendingSwitch.value = null
  if (!next) return
  cancel()
  if (!busy.value) next()
  else {
    const stop = watch(
      busy,
      (value) => {
        if (!value) {
          stop()
          if (!store.recovery) next()
        }
      },
      { flush: 'post' }
    )
  }
}

let settle: (() => void) | undefined
export function beforeClose(handler: () => void) {
  settle = handler
}
export function navigate(projectId: string | null, threadId?: string) {
  guarded(() => {
    const thread = threadId ? db.lookup(useDb(), threadId) : undefined
    if (
      (threadId && !thread) ||
      (thread && thread.projectId !== projectId) ||
      (projectId && !get(useDb(), 'projects', projectId))
    ) {
      refresh()
      error.value = 'Project or conversation unavailable.'
      return
    }
    if (owner() !== projectId) {
      if (store.data) {
        settle?.()
        store.view = '2d'
        store.tool = 'select'
        store.hover = null
        closeProject()
      }
      if (projectId) openProject(projectId)
    }
    if (thread) select(thread.id)
    else resume()
  })
}

export function manage(id: string, action: Parameters<typeof db.manage>[2], title = '') {
  guarded(() => {
    db.manage(useDb(), id, action, title)
    if (action === 'delete') drafts.delete(id)
    if (id === activeId.value && (action === 'archive' || action === 'delete')) select()
    else refresh()
    scheduleSave()
  })
}

export function projectDeleted(id: string) {
  for (const t of threads.value) if (t.projectId === id) drafts.delete(t.id)
  drafts.delete('new-' + id)
  refresh()
}

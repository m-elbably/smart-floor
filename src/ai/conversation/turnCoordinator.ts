import { store } from '@/editor/store'
import { createProvider, type Settings } from '@/ai/providers/provider'
import { RoomOverlap } from '@/ai/features/floor-planning/registry'
import { detailsFor } from '@/ai/features/floor-planning/liveRoom'
import { appliedFocus, type Focus } from '@/ai/features/native/references'
import { applyCamera } from '@/ai/features/native/workspace'
import { resolve, resolveTool } from '@/ai/features/native/tasks'
import { verifyContext } from './consent'
import { config, connection, unavailable } from './connections'
import {
  activeId,
  owner,
  current,
  select,
  record,
  draftKey,
  messages,
  transfer,
  refresh,
  reopen,
  error,
  input
} from './conversationState'
import { offerEditorRoute, type PreparedTurn } from './turnRouting'
import { askApproval, respond } from './approval'
import { reviewLocal } from '@/ai/orchestration/local'
import type { Interaction } from '@/ai/features/floor-planning/turn'
import { useDb, scheduleSave } from '@/db/sqlite'
import * as db from '@/db/conversations'
import { run } from '@/ai/features/floor-planning/turn'

type Execution = {
  signal: AbortSignal
  safe: (text: string) => string
  expectedOwner: ReturnType<typeof owner>
  turn?: db.Turn
  dispatched: boolean
  committed: boolean
  retain: boolean
  resultFocus?: Focus
}

function begin(prepared: PreparedTurn, execution: Execution, settings: Settings) {
  const { safe } = execution
  const { local, text, inference, disclosure, saved, submission, tail } = prepared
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
  execution.turn = scope
  scheduleSave()
  if (!saved && !submission) input.value = ''
  activeId.value = scope.conversationId
  refresh()
  return scope
}

function interaction(prepared: PreparedTurn, scope: db.Turn, execution: Execution, settings: Settings): Interaction {
  const { recent, plan, inference, focus } = prepared
  const { safe, signal } = execution
  let { expectedOwner } = execution
  return {
    history: recent,
    room: plan.task,
    retain() {
      execution.retain = true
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
      if (code === 'dispatch') execution.dispatched = true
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
      execution.committed = true
      if ('entityId' in result) {
        const { local } = prepared
        if (local?.state === 'review') {
          const family = resolveTool(local.draft.operation).family
          execution.resultFocus = appliedFocus(focus, family, result.entityId ?? local.draft.values.target)
        }
        record(scope, 'receipt', receipt, { entityId: result.entityId })
      } else if ('roomId' in result) {
        execution.resultFocus = appliedFocus(focus, 'rooms', result.roomId)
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
}

function finish(
  prepared: PreparedTurn,
  scope: db.Turn,
  execution: Execution,
  ui: Interaction,
  taskId: string,
  reply: string
) {
  const { local, plan, reading, camera, control, state, route, previous, focus } = prepared
  const { safe, signal, retain } = execution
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
  if (camera) {
    signal.throwIfAborted()
    ui.verify?.()
    plan.answer = applyCamera(camera)
  }
  if (plan.answer) {
    // Local reads and camera navigation preserve the confirmed task.
    let details: object | undefined
    if (camera || (reading && !control)) {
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
      camera
        ? 'Checked camera navigation locally'
        : reading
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
    return reviewLocal(prepare, ui, signal, first).then((outcome) => {
      const { resultFocus } = execution
      record(scope, 'assistant', outcome, resultFocus ? { focus: resultFocus } : undefined)
    })
  }
  const { resultFocus } = execution
  record(
    scope,
    'assistant',
    safe(reply),
    retain && plan.task ? detailsFor(plan.task, taskId) : resultFocus ? { focus: resultFocus } : undefined
  )
}

function fail(e: unknown, prepared: PreparedTurn, execution: Execution) {
  const { signal, safe, committed, dispatched, turn } = execution
  const { plan } = prepared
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
    unavailable.value = false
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
        !dispatched && e instanceof RoomOverlap && plan.task ? { ...plan.task, x: undefined, y: undefined } : undefined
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
}

// Local answers settle in the initiating call. Only inference and approval suspend the session.
export function executeTurn(prepared: PreparedTurn, signal: AbortSignal, safe: Execution['safe']) {
  const execution: Execution = {
    signal,
    safe,
    expectedOwner: owner(),
    committed: false,
    dispatched: false,
    retain: false
  }
  const { inference, disclosure, recent, previous, plan, tail, text } = prepared
  try {
    if (inference) verifyContext(disclosure, recent, safe)
    const settings = connection()
    const scope = begin(prepared, execution, settings)
    // restoredTask validated the original tail. A continuation does not append a new user message.
    const previousId = previous && !plan.reset && JSON.parse(tail!.details!).taskId
    const taskId = typeof previousId === 'string' ? previousId : scope.turnId
    const ui = interaction(prepared, scope, execution, settings)
    const complete = (reply: string) => finish(prepared, scope, execution, ui, taskId, reply)
    const failed = (e: unknown) => fail(e, prepared, execution)
    if (!inference) return complete('')?.catch(failed)
    const adopt = offerEditorRoute(prepared, ui)
    return run(createProvider(settings), text, ui, signal)
      .then((reply) => {
        signal.throwIfAborted()
        if (adopt()) {
          // Local forms and inspection results never return to the model.
          scope.provider = 'local'
          scope.model = ''
        }
        return complete(reply)
      })
      .catch(failed)
  } catch (e) {
    fail(e, prepared, execution)
  }
}

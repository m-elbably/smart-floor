import { prepareDisclosure } from './consent'
import { editorIntent, type EditorIntent } from '@/ai/features/native/intent'
import type { Interaction } from '@/ai/features/floor-planning/turn'
import { warning } from '@/ai/a2ui/feedback'
import { readFocus } from '@/ai/features/native/references'
import { answer, instruction, localPlan, native, progress } from '@/ai/features/native/tasks'
import { updateTask, restoredTask, manualOnly } from '@/ai/features/floor-planning/roomTask'
import { store } from '@/editor/store'
import { bytes } from '@/ai/providers/provider'
import { ready } from './connections'
import { activeId, messages, current, input, error, consent } from './conversationState'
import { savedRoom } from './surfaceLifecycle'
import { cameraRequest, handoff } from '@/ai/features/native/workspace'
import { inspect } from '@/ai/features/native/readers'

function routeTurn(action: 'send' | 'consented' | 'continue', raw: string | undefined, busy: boolean) {
  const continuing = action === 'continue' || (action === 'consented' && !!consent.value?.source)
  const saved = continuing ? savedRoom() : undefined
  if (continuing && !saved) return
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
  if (busy || !text || store.recovery || current.value?.archivedAt) return
  error.value = ''
  if (text.length > 16000 || bytes(text) > 32768) {
    consent.value = undefined
    error.value = 'Message too large. Please shorten it.'
    return
  }
  const tail = messages.value.at(-1)
  const route = instruction(text)
  const previous = route.replace ? undefined : restoredTask(tail)
  const focus = readFocus(tail)
  const direct = !saved && !submission
  const camera = direct ? cameraRequest(route.text) : undefined
  const control = direct ? handoff(route.text) : undefined
  const reading = control
    ? 'Continue in Smart Floor to ' + control + '. No changes have been made.'
    : direct
      ? inspect(route.text)
      : undefined
  const local = submission
    ? submission.cancel
      ? answer('Cancelled. No changes made.')
      : progress(state!.task, submission.context)
    : !camera && !reading && !saved
      ? localPlan(text, tail)
      : undefined
  let plan: ReturnType<typeof updateTask> = {}
  if (saved) plan = { task: saved.task }
  else if (reading) plan = { answer: reading }
  else if (!camera && !local) plan = updateTask(route.replace ? route.text : text, previous, !route.replace && manualOnly(tail))
  if (ready.value && !previous && (!state || route.replace) && plan.fallback) plan = {}
  const inference = !camera && !local && !plan.answer
  if (inference && !ready.value) {
    error.value = 'Connect and check a model to send this request. Local editor actions are available offline.'
    return
  }
  return { text, tail, state, saved, submission, route, previous, focus, camera, control, reading, local, plan, inference }
}

export function prepareTurn(action: 'send' | 'consented' | 'continue', raw: string | undefined, busy: boolean) {
  const turn = routeTurn(action, raw, busy)
  if (!turn) return
  const disclosure = prepareDisclosure({
    text: turn.text,
    raw,
    source: turn.saved?.row.id,
    confirmed: action === 'consented',
    inference: turn.inference,
    reset: turn.route.replace || !!turn.plan.reset,
    task: turn.plan.task
  })
  if (disclosure) return { ...turn, ...disclosure }
}

export type PreparedTurn = NonNullable<ReturnType<typeof prepareTurn>>

// Resolve against the original offer. Adopt a chosen workflow only after the caller verifies freshness.
export function offerEditorRoute(turn: PreparedTurn, ui: Interaction) {
  const router = turn.plan.task ? undefined : editorIntent(turn.route.text)
  let choice: EditorIntent | undefined
  if (router)
    ui.route = {
      definition: router.definition,
      choose(args) {
        choice = router.resolve(args)
      }
    }
  return () => {
    if (!choice) return false
    ui.verify?.()
    if ('camera' in choice) turn.camera = choice.camera
    else if ('local' in choice) turn.local = choice.local
    else if ('room' in choice) turn.plan = choice.room
    else {
      turn.control = choice.control
      turn.reading = choice.reading
      turn.plan = { answer: choice.reading }
    }
    return true
  }
}

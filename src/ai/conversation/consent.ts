import { clouds } from '@/ai/providers/contract'
import { history } from './history'
import { projectContext, summary } from '@/ai/context/context'
import { bytes } from '@/ai/providers/provider'
import { requirements, type RoomTask } from '@/ai/features/floor-planning/roomTask'
import { activeApi, config, redact } from './connections'
import { consent, draftKey, error, includeHistory, messages } from './conversationState'

export function prepareDisclosure(request: {
  text: string
  raw?: string
  source?: string
  confirmed: boolean
  inference: boolean
  reset: boolean
  task?: RoomTask
}) {
  const { text, raw, source, confirmed, inference, reset, task } = request
  const context = inference ? JSON.stringify(summary(!task)) : ''
  // Disclose carried facts separately. Full prior chat stays opt-in for cloud requests.
  const disclosure = context + (task ? '\nRoom brief: ' + JSON.stringify(requirements(task)) : '')
  let recent = !inference || reset ? [] : history(messages.value)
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
      !confirmed ||
      !c ||
      c.thread !== draftKey.value ||
      c.source !== source ||
      c.text !== text ||
      c.context !== disclosure ||
      c.inspection !== inspection ||
      c.model !== config.model ||
      JSON.stringify(c.history) !== JSON.stringify(recent)
    ) {
      includeHistory.value = false
      consent.value = {
        destination: clouds[config.provider].base + ' · ' + activeApi.value,
        source,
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
  return { recent, disclosure }
}

export function verifyContext(disclosure: string, recent: ReturnType<typeof history>, safe: (text: string) => string) {
  const context = JSON.stringify([disclosure, recent, projectContext()])
  if (safe(context) !== context) throw Error('Remove credentials from the request context.')
}

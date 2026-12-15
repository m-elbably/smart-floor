import { watch } from 'vue'
import { type CreationHook, store } from '@/editor/store'
import {
  bounded,
  bytes,
  chatPayload,
  checkReply,
  type Call,
  type Message,
  type Provider,
  type ToolDefinition
} from '@/ai/providers/provider'

type Review = NonNullable<typeof store.ui.review>
export interface Proposal {
  room?: Review
  preview: string
  apply: (hook?: CreationHook) => object
}

export interface TurnUI {
  approve(preview: string, room?: Review): Promise<boolean>
  applied(receipt: string, result: object): void
  onCreate?: CreationHook
  event?(label: string, code: 'request' | 'tool' | 'validated' | 'read' | 'dispatch' | 'reject' | 'validation'): void
  expire?(): void
  verify?(): void
}

// The feature supplies the permitted operations and semantic checks. Only this loop dispatches a proposal.
export async function runTurn(
  provider: Provider,
  messages: Message[],
  ui: TurnUI,
  signal: AbortSignal,
  policy: {
    route?: { definition: ToolDefinition; choose(args: unknown): void }
    readOnly?: boolean
    tools: ToolDefinition[]
    prepare(call: Call): Proposal | { result: object; inspection: string }
    fallback: string
    unavailable(call?: Call): string | undefined
    correction(call: Call, canRetry: boolean): string | object | undefined
  }
) {
  const { route, prepare } = policy
  const tools = route ? [...policy.tools, route.definition] : policy.tools
  let stale = false
  // Catch change-and-back, including project switches and undo, while a request is pending.
  const stop = watch(
    () => {
      const data = store.data
      const { units, floorHeight, slab, wallInterior, wallExterior } = store.settings
      return [
        store.view === 'walk',
        ...(route ? [store.selection, store.projects, store.customTemplates] : []),
        data?.project.id,
        data?.project.name,
        data?.project.updatedAt,
        data?.floors,
        data?.rooms,
        store.activeFloorId,
        units,
        floorHeight,
        slab,
        wallInterior,
        wallExterior
      ]
    },
    () => {
      stale = true
      ui.expire?.()
    },
    { deep: true, flush: 'sync' }
  )
  function fresh() {
    signal.throwIfAborted()
    ui.verify?.()
    if (store.view === 'walk' || store.recovery) throw Error('Exit walk or recover the workspace first.')
    if (stale) throw new Error('The project, floor or settings changed. Please ask again.')
  }
  try {
    let remaining = 160 * 1024
    let inspection: string | undefined
    let corrected = false
    const seen = new Set<string>()
    let calls = 0
    for (let i = 0; i < 5; i++) {
      fresh()
      ui.event?.('Requesting model response', 'request')
      remaining -= bytes(chatPayload(provider.model, messages, tools))
      if (remaining < 0) throw new Error('Turn too large. Ask a narrower question.')
      const reply = await provider.chat(
        messages,
        tools,
        signal,
        inspection !== undefined && policy.readOnly ? 'text' : route && i === 0 ? 'route' : 'auto'
      )
      checkReply(reply)
      const { text, call, more, usage } = reply
      if (usage) {
        const { api, ms, sent, ...counts } = usage
        const tokens = Object.entries(counts)
          .map(([key, n]) => key + ' ' + n)
          .join(' · ')
        ui.event?.(
          [provider.id, api, 'Request ' + (i + 1), ms + ' ms', sent + ' bytes', tokens].filter(Boolean).join(' · '),
          'request'
        )
      }
      fresh()
      if (route && call && call.name === route.definition.function.name) {
        if (i || more?.length) throw Error('Choose one editor action at a time.')
        route.choose(call.args)
        ui.event?.('Selected editor workflow', 'tool')
        return ''
      }
      const unavailable = policy.unavailable(call)
      if (unavailable) return unavailable
      if (!call) {
        // Only application results can describe a completed operation.
        if (inspection) return 'Inspection only · No changes made.\n' + inspection
        if (/<\|(?:channel|analysis|thinking)[|>]/i.test(text))
          return 'Unable to display the model response. No changes made.'
        // Without a tool result, accept clarification questions only.
        const question = text
          .trim()
          .match(/[^.!?。！？؟]+[?？؟]$/u)?.[0]
          .trim()
        if (question) return question
        return policy.fallback
      }
      if (i === 4) throw new Error('Assistant reached the tool-call limit. Try a simpler request.')
      calls += 1 + (more?.length ?? 0)
      if (calls > 4) throw Error('Assistant reached the tool-call limit.')
      if (call.id && seen.has(call.id)) throw new Error('Repeated operation blocked.')
      if (call.id) seen.add(call.id)
      if (more?.length) {
        const results: Message[] = [{ role: 'assistant', content: text, call, more }]
        for (const c of [call, ...more]) {
          if (c !== call && c.id && seen.has(c.id)) throw Error('Repeated operation blocked.')
          if (c.id) seen.add(c.id)
          const action = prepare(c)
          if (!('result' in action)) throw Error('Request one change at a time.')
          inspection = action.inspection
          results.push({ role: 'tool', call: c, content: bounded(JSON.stringify(action.result), 49152, 'Tool result') })
          ui.event?.('Inspected current project', 'read')
        }
        messages.push(...results)
        continue
      }
      const label = tools.some((t) => t.function.name === call.name) ? call.name : 'Unsupported tool'
      ui.event?.(label, 'tool')
      const feedback = policy.correction(call, !corrected && i < 3)
      if (typeof feedback === 'string') return feedback
      if (feedback) {
        corrected = true
        messages.push(
          { role: 'assistant', content: '', call },
          { role: 'tool', call, content: bounded(JSON.stringify(feedback), 49152, 'Correction') }
        )
        continue
      }
      const action = prepare(call)
      ui.event?.('Arguments validated', 'validated')
      let result: object
      if ('result' in action) {
        result = action.result
        inspection = action.inspection
        ui.event?.('Inspected current project', 'read')
      } else {
        const accepted = await ui.approve(action.preview, action.room)
        fresh()
        if (!accepted) {
          ui.event?.('Rejected', 'reject')
          return 'Rejected. No changes made.'
        }
        const checked = prepare(call)
        if (!('apply' in checked) || checked.preview !== action.preview)
          throw new Error('Proposal changed. Please ask again.')
        ui.event?.('Execution started', 'dispatch')
        result = checked.apply(ui.onCreate)
        ui.applied('Applied · ' + checked.preview, result)
        return 'Change applied. See the confirmed details above.'
      }
      messages.push(
        { role: 'assistant', content: text, call },
        { role: 'tool', call, content: bounded(JSON.stringify(result), 49152, 'Tool result') }
      )
    }
    throw new Error('Assistant reached the tool-call limit. Try a simpler request.')
  } finally {
    provider.finish?.()
    stop()
  }
}

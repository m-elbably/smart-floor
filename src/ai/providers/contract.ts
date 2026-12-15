import type { Call, Message, Settings, ToolDefinition } from './provider'

export const clouds = {
  openai: { label: 'OpenAI', base: 'https://api.openai.com/v1' },
  claude: { label: 'Claude', base: 'https://api.anthropic.com/v1' },
  gemini: { label: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta' }
}
export type ProviderId = 'lmstudio' | keyof typeof clouds
export type Effort = 'low' | 'medium' | 'high'
export type Api = 'chat' | 'responses' | 'messages' | 'generateContent'
export function endpoint(s: Settings): Api {
  if (s.provider === 'lmstudio') return 'chat'
  if (s.provider === 'claude') return 'messages'
  if (s.provider === 'gemini') return 'generateContent'
  if (s.provider !== 'openai') throw Error('Unsupported provider.')
  return s.api === 'chat' || !s.api ? 'chat' : 'responses'
}
export interface Usage {
  api: Api
  ms: number
  sent: number
  input?: number
  output?: number
  total?: number
  cached?: number
  created?: number
  reasoning?: number
}
export function statistics(api: Api, ms: number, sent: number, raw: unknown): Usage {
  const usage: Usage = { api, ms, sent }
  if (!raw || typeof raw !== 'object') return usage
  const u = raw as Record<string, unknown>
  const input = (u.input_tokens_details ?? u.prompt_tokens_details) as Record<string, unknown> | undefined
  const output = (u.output_tokens_details ?? u.completion_tokens_details) as Record<string, unknown> | undefined
  for (const [key, value] of Object.entries({
    input: u.input_tokens ?? u.prompt_tokens ?? u.promptTokenCount,
    output: u.output_tokens ?? u.completion_tokens ?? u.candidatesTokenCount,
    total: u.total_tokens ?? u.totalTokenCount,
    cached: input?.cached_tokens ?? u.cache_read_input_tokens ?? u.cachedContentTokenCount,
    created: u.cache_creation_input_tokens,
    reasoning: output?.reasoning_tokens ?? u.thoughtsTokenCount
  }))
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) Object.assign(usage, { [key]: value })
  return usage
}
export interface Exchange {
  choice?: 'text' | 'auto'
  messages: Message[]
  tools: ToolDefinition[]
  model: string
  effort?: Effort
  previous: (call: Call) => unknown[]
}
export type WireReply = { text: string; calls: Call[]; native: unknown[] }
export const invalid = 'Invalid response from AI provider.'
export const refused = 'Provider refused this request. Review the request before trying again.'
export const incomplete = 'Incomplete or truncated model output. Reduce the request.'
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(invalid)
  return value as Record<string, unknown>
}
export function list(value: unknown) {
  if (!Array.isArray(value)) throw Error(invalid)
  return value.map(record)
}
export function textBlock(value: unknown) {
  if (typeof value !== 'string') throw Error(invalid)
  return value
}
export function string(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw Error(invalid)
  return value
}
export function fn(id: unknown, name: unknown, args: unknown): Call {
  return { id: string(id), name: string(name), args: record(args) }
}
export function parsed(value: unknown) {
  const raw = string(value)
  if (new TextEncoder().encode(raw).length > 8192) throw Error('Tool arguments too large.')
  try {
    return record(JSON.parse(raw))
  } catch {
    throw Error(invalid)
  }
}
// Results must immediately follow the exact assistant calls in order.
export function contents(x: Exchange, format: 'responses' | 'messages' | 'generateContent') {
  const items: unknown[] = []
  const system: string[] = []
  for (let i = 0; i < x.messages.length; i++) {
    const m = x.messages[i]
    if (m.role === 'system') {
      system.push(m.content)
      continue
    }
    if (m.role === 'tool') throw Error('Invalid tool continuation.')
    if (m.role === 'assistant' && m.call) {
      const native = x.previous(m.call)
      const calls = [m.call, ...(m.more ?? [])]
      const results = calls.map((call) => {
        const result = x.messages[++i]
        if (result?.role !== 'tool' || result.call !== call) throw Error('Invalid tool continuation.')
        if (format === 'responses') return { type: 'function_call_output', call_id: call.id, output: result.content }
        if (format === 'messages') return { type: 'tool_result', tool_use_id: call.id, content: result.content }
        return { functionResponse: { name: call.name, id: call.remoteId, response: parsedResult(result.content) } }
      })
      if (format === 'responses') items.push(...native, ...results)
      else if (format === 'messages')
        items.push({ role: 'assistant', content: native }, { role: 'user', content: results })
      else items.push({ role: 'model', parts: native }, { role: 'user', parts: results })
    } else
      items.push(
        format === 'generateContent'
          ? { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }
          : { role: m.role, content: m.content }
      )
  }
  return { system: system.join('\n'), items }
}
function parsedResult(s: string) {
  try {
    return record(JSON.parse(s))
  } catch {
    throw Error('Invalid tool result.')
  }
}

import { generateContent, readContent } from './gemini'
import { messages as claudeMessages, readMessages } from './claude'
import { type Exchange, type WireReply, endpoint, statistics, invalid } from './contract'
import { responses, readResponses } from './responses'
import { type ProviderId, type Usage, type Effort, clouds, list, fn, parsed, refused } from './contract'
import { net, type NetRequestOptions } from '@neutralinojs/lib'
import { isNeutralino } from '@/neu'

export interface Call {
  name: string
  args: unknown
  id?: string
  remoteId?: string
}
export interface ToolField {
  type: string
  enum?: readonly string[]
}
export interface ToolDefinition {
  type: string
  function: {
    name: string
    description: string
    parameters: {
      type: string
      properties: Record<string, ToolField>
      required: string[]
      additionalProperties: boolean
    }
  }
}

export const localURL = 'http://127.0.0.1:1234/v1'

export interface Settings {
  provider: ProviderId
  api?: 'auto' | 'responses' | 'chat'
  effort?: Effort
  model: string
  url: string
  key: string
}
export interface Reply {
  text: string
  call?: Call
  more?: Call[]
  usage?: Usage
}
export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; call?: Call; more?: Call[]; usage?: Usage }
  | { role: 'tool'; content: string; call: Call }

export interface Provider {
  id: Settings['provider']
  model: string
  finish?(): void
  check(signal: AbortSignal, probe: ToolDefinition): Promise<{ tools: boolean }>
  chat(
    messages: Message[],
    definitions: ToolDefinition[],
    signal: AbortSignal,
    choice?: 'auto' | 'text' | 'route'
  ): Promise<Reply>
}

const encoder = new TextEncoder()
export const bytes = (text: string) => encoder.encode(text).byteLength
export function bounded(text: string, max: number, label: string) {
  if (text.length > max || bytes(text) > max)
    throw new Error(label + ' too large. Reduce the request or select a smaller result.')
  return text
}

function checkText(text: string) {
  bounded(text, 16384, 'Model reply')
  if (text.split('\n').length > 512) throw new Error('Too many lines in the model reply. Request a shorter answer.')
}

export function checkReply({ text, call, more = [] }: Reply) {
  checkText(text)
  if (more.length > 3 || (!call && more.length)) throw Error('Request one operation at a time.')
  const ids = new Set<string>()
  for (const c of call ? [call, ...more] : []) {
    if (c.id && ids.has(c.id)) throw Error('Repeated operation blocked.')
    if (c.id) ids.add(c.id)
    checkCall(c)
  }
}
function checkCall(call: Call) {
  bounded(call.id ?? '', 256, 'Tool call ID')
  bounded(call.name, 128, 'Tool name')
  bounded(JSON.stringify(call.args) ?? '', 8192, 'Tool arguments')
}

// Fetch exposes decoded chunks. Neutralino has already buffered the native response at this point.
async function readBody(response: Response, max: number) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error(malformed)
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    if (Number(response.headers.get('content-length')) > max)
      throw new Error('Provider response too large. Narrow the request.')
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) throw new Error('Provider response too large. Narrow the request.')
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(bounded(text + decoder.decode(), max, 'Decoded response'))
  } finally {
    void reader.cancel().catch(() => {})
  }
}

const discoveryLimit = 128 * 1024
const completionLimit = 256 * 1024
const malformed = 'Invalid response from AI provider.'
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(malformed)
  return value as Record<string, unknown>
}

export function normalize(body: unknown): Reply {
  const { choices } = object(body)
  const choice = object(Array.isArray(choices) && choices[0])
  if (choice.finish_reason === 'length') throw new Error('Model output was truncated.')
  const message = object(choice.message)
  if (message.refusal || choice.finish_reason === 'content_filter') throw Error(refused)
  if (choice.finish_reason != null && !['stop', 'tool_calls'].includes(String(choice.finish_reason)))
    throw Error(malformed)
  const text = message.content ?? ''
  if (typeof text !== 'string' || message.role !== 'assistant') throw new Error(malformed)
  checkText(text)
  if (/<\/?(?:think|thinking|analysis)>/i.test(text)) throw Error('Private model output blocked.')
  const calls = message.tool_calls ?? []
  if (!Array.isArray(calls)) throw new Error(malformed)
  if (!calls.length && text.trim() && choice.finish_reason !== 'tool_calls') return { text }
  if (!calls.length) throw Error(malformed)
  const [first, ...more] = list(calls).map((c) => {
    const f = object(c.function)
    if (c.type !== 'function') throw Error(malformed)
    return fn(c.id, f.name, parsed(f.arguments))
  })
  const reply = { text, call: first, ...(more.length ? { more } : {}) }
  checkReply(reply)
  return reply
}

function serialize(message: Message) {
  const { role, content } = message
  if (message.role === 'tool') return { role, content, tool_call_id: message.call.id }
  if (message.role !== 'assistant' || !message.call) return { role, content }
  return {
    role,
    content,
    tool_calls: [message.call, ...(message.more ?? [])].map(({ id, name, args }) => ({
      id,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) }
    }))
  }
}

export function chatPayload(model: string, messages: Message[], definitions: ToolDefinition[]) {
  return bounded(
    JSON.stringify({
      model,
      stream: false,
      messages: messages.map(serialize),
      ...(definitions.length ? { tools: definitions } : {})
    }),
    65536,
    'Provider request'
  )
}

export function localBase(url: string) {
  let endpoint: URL
  try {
    endpoint = new URL(url)
  } catch {
    throw new Error('Enter a valid LM Studio base URL.')
  }
  if (
    !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/v1\/?$/i.test(url) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) ||
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw new Error('Use a loopback LM Studio URL without credentials or query parameters.')
  if (endpoint.pathname.replace(/\/+$/, '') !== '/v1') throw new Error('The LM Studio base URL must end in /v1.')
  return endpoint.origin + '/v1'
}

// Native requests avoid enabling cross-origin access to the model for every website.
// Neutralino 6.9 cannot interrupt an in-flight request. Stop waiting and discard late replies.
async function nativeLocal(url: string, body: string | undefined, timeout: number, signal: AbortSignal) {
  const options = {
    body,
    contentType: 'application/json',
    timeout,
    allowRedirects: false,
    keepAlive: false,
    encodePath: true
  }
  signal.throwIfAborted()
  // 6.9's declaration omits body and incorrectly types the millisecond timeout as boolean.
  const request = net.request(url, body ? 'POST' : 'GET', options as unknown as NetRequestOptions)
  return nativeResponse(request, signal, body ? completionLimit : discoveryLimit)
}

// Promise.race observes late rejections even when cancellation wins.
export async function nativeResponse(request: Promise<unknown>, signal: AbortSignal, limit: number) {
  let abort!: () => void
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
  })
  let response
  try {
    response = await Promise.race([request, cancelled])
  } catch {
    signal.throwIfAborted()
    throw new Error('LM Studio request failed. Check the local server and its response time.')
  } finally {
    signal.removeEventListener('abort', abort)
  }
  signal.throwIfAborted()
  const { status, body } = object(response)
  if (
    typeof status !== 'number' ||
    !Number.isInteger(status) ||
    status < 200 ||
    status > 599 ||
    (status < 300 && status !== 200)
  )
    throw Error(malformed)
  if (status !== 200) return new Response(null, { status })
  if (typeof body !== 'string') throw Error(malformed)
  return new Response(bounded(body, limit, 'Provider response'), { status })
}

function transport(settings: Pick<Settings, 'provider' | 'url' | 'key'>) {
  const cloud = settings.provider !== 'lmstudio'
  if (cloud && !Object.hasOwn(clouds, settings.provider)) throw Error('Unsupported provider.')
  const info = settings.provider === 'lmstudio' ? undefined : clouds[settings.provider]
  const label = info?.label ?? 'LM Studio'
  if (cloud && (!settings.key.trim() || !/^[!-~]{1,1024}$/.test(settings.key.trim()) || /["\\]/.test(settings.key)))
    throw Error('Check the API key.')
  const base = info?.base ?? localBase(settings.url)
  return async (path: string, signal: AbortSignal, body?: string) => {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel)
    const timeout = body ? 90_000 : 10_000
    const timer = setTimeout(cancel, timeout)
    try {
      const headers: Record<string, string> = {}
      if (body) headers['Content-Type'] = 'application/json'
      if (settings.provider === 'gemini') headers['x-goog-api-key'] = settings.key.trim()
      else if (settings.provider === 'claude') {
        headers['x-api-key'] = settings.key.trim()
        headers['anthropic-version'] = '2023-06-01'
        headers['anthropic-dangerous-direct-browser-access'] = 'true'
      } else if (cloud) headers.Authorization = 'Bearer ' + settings.key.trim()
      const payload = body
      const response =
        !cloud && isNeutralino
          ? await nativeLocal(base + path, payload, timeout, controller.signal)
          : await fetch(base + path, {
              method: body ? 'POST' : 'GET',
              headers,
              body: payload,
              signal: controller.signal,
              redirect: 'error',
              credentials: 'omit'
            })
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        const reason = (
          {
            400: 'Check model, tool support, reasoning settings and parameters.',
            402: 'Check billing and quota.',
            503: 'Provider overloaded.',
            529: 'Provider overloaded.',
            401: cloud ? 'Check your API key.' : 'This local server requires authentication.',
            403: 'Check access or allowed origins.',
            404: 'Check model access and API endpoint.',
            429: 'Rate limit or quota reached.'
          } as Record<number, string>
        )[response.status]
        throw new Error(`${label} HTTP ${response.status}. ${reason ?? 'Try again later.'}`)
      }
      const result = await readBody(response, body ? completionLimit : discoveryLimit)
      controller.signal.throwIfAborted()
      return object(result)
    } catch (e) {
      signal.throwIfAborted()
      if (controller.signal.aborted) throw new Error('AI request timed out.')
      if (e instanceof TypeError)
        throw new Error(
          cloud ? 'Cannot reach ' + label + '.' : 'Cannot reach LM Studio. Check the server, /v1 URL and CORS settings.'
        )
      if (e instanceof SyntaxError) throw new Error(malformed)
      if (
        e instanceof Error &&
        (e.message === malformed ||
          e.message.startsWith(label + ' HTTP ') ||
          /^(Provider response too large|Decoded response too large|LM Studio request failed)/.test(e.message))
      )
        throw e
      throw Error('Cannot reach ' + label + '.')
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }
}

export async function discoverModels(url: string, signal: AbortSignal) {
  const request = transport({ provider: 'lmstudio', url, key: '' })
  const { data } = await request('/models', signal)
  if (!Array.isArray(data)) throw new Error(malformed)
  if (data.length > 256) throw new Error('Too many models. Limit discovery to 256 entries.')
  const ids = data.map((row) => row?.id)
  for (const id of ids) if (typeof id === 'string') bounded(id, 256, 'Model identifier')
  const models = ids.filter(
    (id): id is string => typeof id === 'string' && validModel(id, 'lmstudio') && !/embed/i.test(id)
  )
  if (!models.length) throw new Error('No chat models found. Load a local model in LM Studio and refresh.')
  return [...new Set(models)]
}

export async function discover(settings: Settings, signal: AbortSignal) {
  if (settings.provider === 'lmstudio') return discoverModels(settings.url, signal)
  const { provider, key } = settings
  const request = transport({ ...settings })
  const ids = new Set<string>()
  let cursor = '',
    count = 0
  for (let i = 0; i < 4; i++) {
    const page =
      provider === 'claude'
        ? '?limit=64' + (cursor ? '&after_id=' + encodeURIComponent(cursor) : '')
        : provider === 'gemini'
          ? '?pageSize=64' + (cursor ? '&pageToken=' + encodeURIComponent(cursor) : '')
          : ''
    const body = await request('/models' + page, signal)
    const rows = provider === 'gemini' ? body.models : body.data
    if (
      !Array.isArray(rows) ||
      (provider === 'claude' && body.has_more !== undefined && typeof body.has_more !== 'boolean')
    )
      throw Error(malformed)
    for (const row of rows) {
      if (++count > 256) throw Error('Too many models. Use an exact ID.')
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue
      if (
        provider === 'gemini' &&
        (!Array.isArray(row.supportedGenerationMethods) || !row.supportedGenerationMethods.includes('generateContent'))
      )
        continue
      const model =
        provider === 'gemini'
          ? typeof row.name === 'string' && row.name.startsWith('models/') && row.name.slice(7)
          : row.id
      if (typeof model !== 'string' || !validModel(model, provider) || model.includes(key.trim())) continue
      ids.add(model)
    }
    const next =
      provider === 'claude' && body.has_more ? body.last_id : provider === 'gemini' ? body.nextPageToken : undefined
    if ((next == null || next === '') && !(provider === 'claude' && body.has_more)) {
      if (!ids.size) throw Error('No models found. Check account access.')
      return [...ids]
    }
    if (
      typeof next !== 'string' ||
      !next ||
      next === cursor ||
      !next.trim() ||
      next.length > 512 ||
      next.includes(key.trim())
    )
      throw Error('Invalid discovery cursor.')
    cursor = next
  }
  throw Error('Too many model pages. Enter an exact model ID.')
}
export function validModel(model: string, provider: ProviderId) {
  return (
    (provider === 'gemini' ? /^[a-z0-9][a-z0-9._-]{0,159}$/i : /^[a-z0-9][a-z0-9._:@+/-]{0,159}$/i).test(model) &&
    !/^(?:sk-|AIza|Bearer)/i.test(model)
  )
}
export function createProvider(settings: Settings): Provider {
  const { provider: id } = settings
  const model = settings.model.trim()
  if (!model) throw new Error('Choose a model.')
  bounded(model, 256, 'Model identifier')
  if (
    !validModel(model, id) ||
    /[\x00-\x1f]|^sk-/i.test(model) ||
    (settings.key.trim() && model.includes(settings.key.trim()))
  )
    throw new Error('Check the model identifier. Enter credentials only in the API key field.')
  const request = transport({ ...settings })

  const api = endpoint(settings)
  const effort = settings.effort
  if (settings.api && !['chat', 'responses', 'auto'].includes(settings.api)) throw Error('Unsupported endpoint.')
  if (effort && (id === 'lmstudio' || !['low', 'medium', 'high'].includes(effort)))
    throw Error('Unsupported reasoning setting.')
  // Each instance is created for one authorized turn. Opaque provider state never enters messages.
  let state = new WeakMap<Call, { native: unknown[]; signal: AbortSignal; signature: string }>()
  let remaining = 160 * 1024
  function finish() {
    state = new WeakMap()
    remaining = 160 * 1024
  }
  async function chat(
    messages: Message[],
    definitions: ToolDefinition[],
    signal: AbortSignal,
    choice?: 'auto' | 'text' | 'route'
  ): Promise<Reply> {
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i]
      if (m.role === 'tool') throw Error('Invalid tool continuation.')
      if (m.role === 'assistant' && m.call) {
        for (const call of [m.call, ...(m.more ?? [])]) {
          const result = messages[++i]
          if (
            !definitions.some((t) => t.function.name === call.name) ||
            result?.role !== 'tool' ||
            result.call !== call
          )
            throw Error('Invalid tool continuation.')
        }
      }
    }
    const x: Exchange = {
      choice: choice === 'route' ? 'auto' : choice,
      messages,
      tools: definitions,
      effort,
      model,
      previous(call) {
        const saved = state.get(call)
        const m = messages.find((m) => m.role === 'assistant' && m.call === call)
        if (
          !saved ||
          saved.signal !== signal ||
          m?.role !== 'assistant' ||
          saved.signature !== JSON.stringify([call, ...(m.more ?? [])])
        )
          throw Error('Invalid tool continuation.')
        return saved.native
      }
    }
    let path = '/chat/completions',
      body: string
    let decode: ((raw: Record<string, unknown>) => WireReply) | undefined
    if (api === 'responses') {
      path = '/responses'
      body = JSON.stringify(responses(x))
      decode = readResponses
    } else if (api === 'messages') {
      path = '/messages'
      body = JSON.stringify(claudeMessages(x))
      decode = readMessages
    } else if (api === 'generateContent') {
      path = '/models/' + encodeURIComponent(model) + ':generateContent'
      body = JSON.stringify(generateContent(x))
      decode = readContent
    } else if (api === 'chat') {
      const local = chatPayload(model, messages, definitions)
      body = JSON.stringify({
        ...JSON.parse(local),
        ...(id === 'lmstudio'
          ? { temperature: choice === 'route' ? 0 : undefined }
          : { store: false, reasoning_effort: effort }),
        tool_choice: choice === 'text' && definitions.length ? 'none' : undefined
      })
    } else throw Error('Unsupported endpoint.')
    bounded(body, 65536, 'Provider request')
    const sent = bytes(body)
    remaining -= sent
    if (remaining < 0) throw Error('Turn too large. Ask a narrower question.')
    const start = performance.now()
    const raw = await request(path, signal, body)
    signal.throwIfAborted()
    const usage = statistics(api, Math.round(performance.now() - start), sent, raw.usage ?? raw.usageMetadata)
    if (!decode) {
      const reply = normalize(raw)
      if (choice === 'text' && reply.call) throw Error('Unexpected tool call after inspection.')
      return { ...reply, usage }
    }
    const { calls, native, text } = decode(raw)
    const [call, ...more] = calls
    if (choice === 'text' && call) throw Error('Unexpected tool call after inspection.')
    const reply = { text, call, more, usage }
    checkReply(reply)
    if (!call && !text.trim()) throw Error(invalid)
    if (call) {
      bounded(JSON.stringify(native), 32768, 'Provider continuation')
      state.set(call, { native, signal, signature: JSON.stringify(calls) })
    }
    return reply
  }
  return {
    id,
    model,
    chat,
    finish,
    async check(signal, probe) {
      try {
        const { call, more } = await chat(
          [{ role: 'user', content: 'Call ' + probe.function.name + ' with empty arguments now.' }],
          [probe],
          signal
        )
        return {
          tools:
            !more?.length &&
            call?.name === probe.function.name &&
            !!call.args &&
            typeof call.args === 'object' &&
            !Array.isArray(call.args) &&
            !Object.keys(call.args).length
        }
      } finally {
        finish()
      }
    }
  }
}

import assert from 'node:assert/strict'
import { cases, fixture } from './fixtures'
import { createProvider, discover, type Message } from './provider'
import { endpoint } from './contract'
import { probe } from '../features/floor-planning/registry'
const original = globalThis.fetch
const read = { name: probe.function.name, args: {} }
const signal = new AbortController().signal
try {
  for (const s of cases) {
    const api = endpoint(s)
    const p = createProvider(s)
    const sent: { url: string; headers: Headers; body: string; options?: RequestInit }[] = []
    let response: unknown =
      s.provider === 'gemini'
        ? {
            models: [
              { name: 'models/fixture', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/vector', supportedGenerationMethods: ['embedContent'] }
            ]
          }
        : { data: [{ id: s.model }] }
    let status = 200
    globalThis.fetch = async (url, options) => {
      sent.push({
        url: String(url),
        headers: new Headers(options?.headers),
        body: String(options?.body ?? ''),
        options
      })
      return Response.json(response, { status })
    }
    assert.deepEqual(await discover(s, signal), [s.model])
    const host = {
      openai: 'https://api.openai.com/v1',
      lmstudio: s.url,
      claude: 'https://api.anthropic.com/v1',
      gemini: 'https://generativelanguage.googleapis.com/v1beta'
    }[s.provider]
    assert.equal(sent[0].url.split('?')[0], host + '/models')
    response = fixture(s, [read])
    assert.deepEqual(await p.check(signal, probe), { tools: true })
    if (s.provider === 'claude' || s.provider === 'gemini') {
      const google = s.provider === 'gemini'
      const page = google
        ? { models: [{ name: 'models/fixture', supportedGenerationMethods: ['generateContent'] }] }
        : { data: [{ id: 'fixture' }] }
      const first = { ...page, ...(google ? { nextPageToken: 'page+/=' } : { has_more: true, last_id: 'fixture' }) }
      const transport = globalThis.fetch
      let i = 0
      globalThis.fetch = async (url, options) => {
        response = i++ === 0 ? first : page
        return transport(url, options)
      }
      assert.deepEqual(await discover(s, signal), ['fixture'])
      assert.equal(i, 2)
      assert(sent.at(-1)!.url.endsWith(google ? 'pageToken=page%2B%2F%3D' : 'after_id=fixture'))
      globalThis.fetch = transport
      response = first
      await assert.rejects(discover(s, signal), /cursor/)
    }
    const request = JSON.parse(sent[1].body)
    assert(!JSON.stringify(request).includes('private'))
    if (s.provider === 'openai') {
      assert.equal(request.store, false)
      assert.equal(request.reasoning?.effort ?? request.reasoning_effort, 'low')
    }
    const defaults = createProvider({ ...s, effort: undefined })
    response = fixture(s)
    await defaults.chat([{ role: 'user', content: 'Hello' }], [], signal)
    const plain = JSON.parse(sent.at(-1)!.body)
    for (const key of ['tools', 'include', 'thinking', 'generationConfig', 'reasoning', 'reasoning_effort'])
      assert(!Object.hasOwn(plain, key), api + ' ' + key)
    if (api === 'generateContent') {
      for (const nextPageToken of ['', null]) {
        response = {
          models: [
            null,
            { name: 'models/bad/id', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/fixture', supportedGenerationMethods: ['generateContent'] }
          ],
          nextPageToken
        }
        assert.deepEqual(await discover(s, signal), ['fixture'])
      }
    }
    const chat = (m: Message[] = []) => p.chat(m, [probe], signal)
    const messages: Message[] = [
      { role: 'system', content: 'rules' },
      { role: 'user', content: 'hello' }
    ]
    response = fixture(s, [read, read])
    const r = await chat(messages)
    assert.equal(r.call?.name, read.name)
    assert.equal(r.more?.length, 1)
    assert.equal(r.usage?.input, 15)
    assert(!JSON.stringify(r).includes('opaque'))
    messages.push({ role: 'assistant', content: '', call: r.call, more: r.more })
    for (const call of [r.call!, ...r.more!]) messages.push({ role: 'tool', call, content: '{"open":false}' })
    response = fixture(s)
    assert.equal((await chat(messages)).text, 'Which room?')
    const payload = JSON.parse(sent.at(-1)!.body)
    assert.deepEqual(payload.tools, request.tools)
    await assert.rejects(p.chat(messages, [], signal), /continuation/)
    response = fixture(s, [read])
    await assert.rejects(p.chat(messages, [probe], signal, 'text'), /Unexpected tool/)
    response = fixture(s)
    if (api === 'responses') {
      assert.equal(payload.input.at(-5).encrypted_content, 'opaque')
      assert.equal(payload.input.at(-2).call_id, 'c0')
      assert.equal(payload.input.at(-1).call_id, 'c1')
      assert.equal(payload.tools[0].name, read.name)
    }
    if (api === 'messages') {
      assert.equal(sent[0].headers.get('anthropic-version'), '2023-06-01')
      assert.equal(payload.system, 'rules')
      assert.equal(payload.output_config.effort, 'medium')
      assert.equal(payload.messages.at(-2).content[0].signature, 'opaque')
      assert.equal(payload.messages.at(-1).content[1].tool_use_id, 'c1')
      assert.deepEqual(payload.tools[0].input_schema, probe.function.parameters)
      assert.equal(r.usage?.created, 3)
    }
    if (api === 'generateContent') {
      assert.equal(payload.generationConfig.thinkingConfig.thinkingLevel, 'HIGH')
      assert.equal(payload.contents.at(-2).parts[1].thoughtSignature, 'opaque')
      assert(!('id' in payload.contents.at(-1).parts[0].functionResponse))
      assert.equal(payload.contents.at(-2).parts[0].thoughtSignature, 'private')
      assert.equal(payload.contents.at(-1).parts[1].functionResponse.id, 'c1')
      assert.deepEqual(payload.tools[0].functionDeclarations[0].parametersJsonSchema, probe.function.parameters)
      assert.equal(r.usage?.reasoning, 3)
      assert.equal(r.usage?.total, 26)
      for (const model of ['../proxy', 'foo/bar', 'a%2fb', 'x:stream', '?key=x'])
        assert.throws(() => createProvider({ ...s, model }))
    }
    if (api === 'chat') assert.equal(payload.messages.at(-1).tool_call_id, 'c1')
    if (api !== 'chat') {
      await assert.rejects(chat(messages.slice(0, -1)), /continuation/)
      await assert.rejects(p.chat(messages, [probe], new AbortController().signal), /continuation/)
      p.finish!()
      await assert.rejects(chat(messages), /continuation/)
    }
    for (const stop of ['short', 'refuse']) {
      response = fixture(s, [], stop)
      await assert.rejects(chat(), /truncated|refused/)
    }
    for (const bad of [
      {},
      null,
      fixture(s, [{ ...read, args: [] }]),
      fixture(s, Array(5).fill(read)),
      { bytes: 'a'.repeat(262145) }
    ]) {
      response = bad
      await assert.rejects(chat(), /Invalid|too large|operation|Incomplete/)
    }
    response = { error: { message: 'private' } }
    for (status of [400, 401, 402, 403, 404, 429, 503, 529])
      await assert.rejects(chat(), (e) => String(e).includes('HTTP ' + status) && !String(e).includes('private'))
    for (const { url, headers, options, body } of sent) {
      assert.equal(options?.redirect, 'error')
      assert.equal(options?.credentials, 'omit')
      if (body)
        assert.equal(
          url,
          host +
            {
              chat: '/chat/completions',
              responses: '/responses',
              messages: '/messages',
              generateContent: '/models/fixture:generateContent'
            }[api]
        )
      if (s.key) assert(!(url + body).includes(s.key))
      assert.equal(headers.get('authorization'), s.provider === 'openai' ? 'Bearer ' + s.key : null)
      assert.equal(headers.get('x-api-key'), s.provider === 'claude' ? s.key : null)
      assert.equal(headers.get('x-goog-api-key'), s.provider === 'gemini' ? s.key : null)
    }
    globalThis.fetch = async () => {
      throw Error('private')
    }
    await assert.rejects(chat(), /Cannot reach/)
    globalThis.fetch = (_, init) =>
      new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(Error('private'))))
    const c = new AbortController()
    const pending = p.check(c.signal, probe)
    c.abort()
    await assert.rejects(pending, /abort/i)
    const clock = globalThis.setTimeout
    try {
      globalThis.setTimeout = ((fn: () => void) => clock(fn, 0)) as typeof setTimeout
      await assert.rejects(chat(), /timed out/)
    } finally {
      globalThis.setTimeout = clock
    }
    console.log(s.provider, api, 'HTTP contracts passed')
  }
} finally {
  globalThis.fetch = original
}

import { readResponses } from './responses'
import { readContent } from './gemini'
import { readMessages } from './claude'
for (const encrypted_content of [{}, true, ' ', 8, null]) {
  assert.throws(() =>
    readResponses({
      status: 'completed',
      output: [
        { type: 'reasoning', summary: [], encrypted_content },
        { type: 'function_call', name: read.name, arguments: '{}', call_id: 'c' }
      ]
    })
  )
}
assert.throws(() => readResponses({ status: 'failed', error: { message: 'private' } }), /failed/)
assert.throws(
  () => readResponses({ status: 'incomplete', incomplete_details: { reason: 'content_filter' } }),
  /refused/
)
assert.throws(() => readContent({ candidates: [{ finishReason: 'OTHER' }] }), /Invalid/)
assert.throws(() =>
  readMessages({
    type: 'message',
    role: 'assistant',
    stop_reason: 'end_turn',
    content: [{ type: 'thinking', signature: 's', thinking: {} }]
  })
)

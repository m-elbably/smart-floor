import assert from 'node:assert/strict'
import { createProvider, discoverModels, localURL, normalize, type Settings } from './provider'
import { run } from '@/ai/features/floor-planning/turn'
import { tools, probe } from '@/ai/features/floor-planning/registry'

const local: Settings = { provider: 'lmstudio', model: 'local', url: localURL, key: '' }
const cloud: Settings = { ...local, provider: 'openai', key: 'dummy' }
const signal = new AbortController().signal
const name = 'get_current_project'
const call = { id: 'a', type: 'function', function: { name, arguments: '{}' } }
const message = { role: 'assistant', content: null, tool_calls: [call] }
const completion = { choices: [{ message }] }
const text = { choices: [{ message: { role: 'assistant', content: 'Hi' } }] }
assert.deepEqual(normalize(completion).call, { name, args: {}, id: 'a' })
assert.equal(normalize(text).text, 'Hi')
for (const body of [
  null,
  {},
  { choices: [] },
  { choices: [{ message: { ...message, tool_calls: [call, call] } }] },
  { choices: [{ message: { ...message, tool_calls: [{ ...call, function: { name, arguments: '{' } }] } }] }
])
  assert.throws(() => normalize(body))
assert.throws(() => createProvider({ ...cloud, key: '' }), /key/)
assert.throws(() => createProvider({ ...local, model: '' }), /model/)
assert.throws(() => createProvider({ ...local, url: 'https://elsewhere.example' }), /loopback/)

const original = globalThis.fetch
try {
  globalThis.fetch = async (input, init) => {
    assert.equal(input, localURL + '/models')
    assert.equal(init?.method, 'GET')
    assert.equal(new Headers(init?.headers).has('Authorization'), false)
    return Response.json({ data: [{ id: 'one' }, { id: 'one' }, { id: 'text-embedding-test' }, { id: 'two' }] })
  }
  assert.deepEqual(await discoverModels(localURL + '/', signal), ['one', 'two'])
  await assert.rejects(discoverModels('https://example.org/v1', signal), /loopback/)
  globalThis.fetch = async () => Response.json({ data: [] })
  await assert.rejects(discoverModels(localURL, signal), /No chat models/)
  globalThis.fetch = async () => Response.json({})
  await assert.rejects(discoverModels(localURL, signal), /Invalid response/)

  for (const url of [
    'http://example.com/v1',
    'http://127.0.0.1:1234/api',
    'http://localhost@other.example/v1',
    'http://127.0.0.1/v1?next=remote',
    'http://127.0.0.1/v1#fragment',
    'file:///v1'
  ]) {
    await assert.rejects(discoverModels(url, signal), /loopback|base URL/)
  }

  // Exercise the actual OpenAI adapter through the orchestrator with a mocked HTTP boundary.
  let step = 0
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions')
    const body = JSON.parse(String(init?.body))
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer dummy')
    assert(!String(init?.body).includes('dummy'))
    if (++step === 1) {
      assert.deepEqual(body.tools, [probe, tools[1]])
      return Response.json(completion)
    }
    const result = body.messages.at(-1)
    assert.equal(result.tool_call_id, call.id)
    assert.equal(JSON.parse(result.content).open, false)
    return Response.json({ choices: [{ message: { role: 'assistant', content: 'No project is open.' } }] })
  }
  const reply = await run(
    createProvider(cloud),
    'What project is open?',
    {
      history: [],
      approve: async () => assert.fail('Unexpected approval'),
      applied: () => assert.fail('Unexpected mutation')
    },
    signal
  )
  assert.match(reply, /No project is open/)
  assert.equal(step, 2)

  // A Home inspection must not prevent a subsequent creation proposal.
  step = 0
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body))
    assert.deepEqual(body.tools, [probe, tools[1]])
    assert.equal(body.tool_choice, undefined)
    if (++step === 1) return Response.json(completion)
    const create = { ...call, id: 'b', function: { name: 'create_project', arguments: '{"name":"Cedar Grove"}' } }
    return Response.json({ choices: [{ message: { ...message, tool_calls: [create] } }] })
  }
  const rejected = await run(
    createProvider(local),
    'Creat project called Cedar Grove',
    {
      history: [],
      approve: async (preview) => {
        assert.match(preview, /“Cedar Grove”/)
        return false
      },
      applied: () => assert.fail('Unexpected mutation')
    },
    signal
  )
  assert.match(rejected, /Rejected/)
  assert.equal(step, 2)

  for (const settings of [local, cloud]) {
    const provider = createProvider(settings)
    const remote = settings === cloud
    const requests: Record<string, unknown>[] = []
    globalThis.fetch = async (input, init) => {
      assert.equal(input, (remote ? 'https://api.openai.com/v1' : localURL) + '/chat/completions')
      assert.equal(new Headers(init?.headers).has('Authorization'), remote)
      assert.equal(init?.method, 'POST')
      assert.equal(init?.redirect, 'error')
      requests.push(JSON.parse(String(init?.body)))
      return Response.json(completion)
    }
    assert.equal((await provider.check(signal, probe)).tools, true)
    assert.equal(requests[0].model, settings.model)
    const { call: action } = await provider.chat([], tools, signal)
    await provider.chat(
      [
        { role: 'assistant', content: '', call: action! },
        { role: 'tool', call: action!, content: '{}' }
      ],
      tools,
      signal
    )
    const messages = requests.at(-1)?.messages as Record<string, unknown>[]
    assert.deepEqual(messages[0].tool_calls, [call])
    assert.equal(messages[1].tool_call_id, 'a')
    globalThis.fetch = async () => Response.json(text)
    assert.equal((await provider.check(signal, probe)).tools, false)
    globalThis.fetch = async () => new Response('private provider details', { status: 401 })
    await assert.rejects(provider.check(signal, probe), remote ? /401.*key/ : /401.*authentication/)
    globalThis.fetch = async () => {
      throw new TypeError('offline')
    }
    await assert.rejects(provider.check(signal, probe), /Cannot reach/)
    await assert.rejects(provider.check(AbortSignal.abort(), probe), /abort/i)
    globalThis.fetch = (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      })
    const controller = new AbortController()
    const pending = provider.check(controller.signal, probe)
    controller.abort()
    await assert.rejects(pending, /abort/i)
  }
} finally {
  globalThis.fetch = original
}

assert.throws(() => createProvider({ ...cloud, model: cloud.key }), /identifier/)
assert.throws(() => createProvider({ ...local, model: 'example\nother' }), /identifier/)

// UTF-8 byte limits apply before parsing tool JSON, even for a small character count.
for (const bad of [
  { ...message, content: '界'.repeat(5500) },
  { ...message, tool_calls: [{ ...call, id: '界'.repeat(86) }] },
  { ...message, tool_calls: [{ ...call, function: { name, arguments: '界'.repeat(3000) } }] }
])
  assert.throws(() => normalize({ choices: [{ message: bad }] }), /too large/)
try {
  for (const data of [Array(257).fill({ id: 'one' }), [{ id: '界'.repeat(86) }]]) {
    globalThis.fetch = async () => Response.json({ data })
    await assert.rejects(discoverModels(localURL, signal), /too large|Too many/)
  }
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(70000))
          controller.enqueue(new Uint8Array(70000))
          controller.close()
        }
      })
    )
  await assert.rejects(discoverModels(localURL, signal), /response too large/)
  globalThis.fetch = async () => Response.json({ ...text, extra: '界'.repeat(90000) })
  await assert.rejects(createProvider(local).chat([], [], signal), /response too large/)
  let sent = false
  globalThis.fetch = async () => {
    sent = true
    return Response.json(text)
  }
  await assert.rejects(
    createProvider(local).chat([{ role: 'user', content: '界'.repeat(22000) }], [], signal),
    /too large/
  )
  assert(!sent)
} finally {
  globalThis.fetch = original
}

assert.throws(
  () => normalize({ choices: [{ message: { role: 'assistant', content: 'line\n'.repeat(513) } }] }),
  /Too many lines/
)

import { localBase } from './provider'
for (const suffix of ['?', '#', '/?', '/#']) assert.throws(() => localBase(localURL + suffix))
for (const host of ['@localhost', 'localhost.', '[::ffff:127.0.0.1]', '127.1', '2130706433', '0x7f000001'])
  assert.throws(() => localBase('http://' + host + '/v1'))
assert.equal(localBase('http://[::1]:1234/v1/'), 'http://[::1]:1234/v1')

import { nativeResponse } from './provider'
for (const status of [0, -1, 100, 201, 204, 205, 600, '200', 200.5])
  await assert.rejects(nativeResponse(Promise.resolve({ status, body: 'ok' }), signal, 10), /Invalid response/)
for (const status of [304, 400, 503])
  assert.equal((await nativeResponse(Promise.resolve({ status, body: 'private' }), signal, 10)).body, null)
await assert.rejects(nativeResponse(Promise.resolve({ status: 200, body: null }), signal, 10), /Invalid response/)
await assert.rejects(nativeResponse(Promise.reject(Error('private')), signal, 10), /LM Studio request failed/)
assert.equal(await (await nativeResponse(Promise.resolve({ status: 200, body: 'ok' }), signal, 10)).text(), 'ok')
let rejectLate!: (reason: Error) => void
const late = new Promise((_, reject) => {
  rejectLate = reject
})
const abort = new AbortController()
const waiting = nativeResponse(late, abort.signal, 10)
abort.abort()
await assert.rejects(waiting, /abort/i)
rejectLate(Error('late'))
await new Promise((resolve) => setImmediate(resolve))

// Explicit, opt-in, billable synthetic test. Never open an editor or database.
import { createProvider, discover, localURL, type Settings } from '../src/ai/providers/provider'
import { probe } from '../src/ai/features/floor-planning/registry'
const [provider, api] = process.argv.slice(2)
if (
  process.env.SMART_FLOOR_ALLOW_PAID !== 'yes' ||
  !['openai', 'gemini', 'claude'].includes(provider) ||
  (provider === 'openai' && !['chat', 'responses'].includes(api)) ||
  (provider !== 'openai' && api)
)
  throw Error('Read the live provider instructions and explicitly opt in.')
const settings: Settings = {
  provider: provider as Settings['provider'],
  api: api as Settings['api'],
  url: localURL,
  model: process.env.SMART_FLOOR_MODEL ?? '',
  key: process.env.SMART_FLOOR_KEY ?? ''
}
const signal = AbortSignal.timeout(120000)
try {
  const p = createProvider(settings)
  const models = await discover(settings, signal)
  if (!models.includes(p.model)) throw Error('Model unavailable.')
  const messages = [
    {
      role: 'user' as const,
      content: 'Call get_current_project with empty arguments, then report whether a project is open.'
    }
  ]
  const { call, more } = await p.chat(messages, [probe], signal)
  if (!call || call.name !== probe.function.name || more?.length || JSON.stringify(call.args) !== '{}')
    throw Error('Invalid probe.')
  const result = await p.chat(
    [...messages, { role: 'assistant', content: '', call }, { role: 'tool', call, content: '{"open":false}' }],
    [probe],
    signal,
    'text'
  )
  if (result.call || !result.text.trim()) throw Error('Expected a final text reply.')
  p.finish?.()
  console.log('Discovery, synthetic tool call and text continuation passed.')
} catch {
  console.error('Cloud smoke failed. Check model access, credentials and tool compatibility. No automatic retry.')
  process.exitCode = 1
}

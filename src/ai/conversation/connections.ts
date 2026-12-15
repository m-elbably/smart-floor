import { computed, reactive, ref, watch } from 'vue'
import { clouds, endpoint } from '@/ai/providers/contract'
import { readPreference, rememberProvider } from './preferences'
import { discover, createProvider, localURL, type Settings, type ToolDefinition } from '@/ai/providers/provider'

export const config = reactive<Settings>({ provider: 'lmstudio', url: localURL, model: '', key: '' })
// Session-only connections. UI receives opaque choices, never the credential map.
export const checkedAt = ref(0)
const checked = new Map<string, { settings: Settings; time: number }>()
export const choices = ref<{ label: string; value: string }[]>([])
export const selected = ref('')
// Auto reuses an explicitly probed Chat model if it is the only verified API.
// For an unknown combination the only probe is Responses, never an implicit retry.
export function connection(): Settings {
  const current = { ...config }
  if (current.provider === 'openai' && current.api === 'auto') {
    const known = Array.from(checked.values()).filter(
      ({ settings: s }) =>
        s.provider === current.provider &&
        s.model === current.model &&
        s.key === current.key &&
        s.effort === current.effort
    )
    current.api = known.length && known.every(({ settings: s }) => s.api === 'chat') ? 'chat' : 'responses'
  }
  return current
}
export const activeApi = computed(() => {
  void choices.value
  return endpoint(connection())
})
export const providerLabel = computed(() =>
  config.provider === 'lmstudio' ? 'LM Studio' : clouds[config.provider].label
)
export function redactor() {
  const keys = [config.key, ...Array.from(checked.values(), (c) => c.settings.key)].map((k) => k.trim()).filter(Boolean)
  return (s: string) => keys.reduce((v, k) => v.replaceAll(k, '[redacted]'), s)
}
export const redact = (text: string) => redactor()(text)
export const selectedConnection = (id: string) => checked.get(id)
export function clearConnections() {
  checked.clear()
  choices.value = []
}
export function disconnectProvider() {
  for (const [id, c] of checked) if (c.settings.provider === config.provider) checked.delete(id)
  choices.value = choices.value.filter((c) => checked.has(c.value))
}
export function connected(settings: Settings) {
  for (const [id, { settings: s }] of checked) {
    if (
      s.provider === config.provider &&
      (s.key !== config.key || (s.model === config.model && endpoint(s) === endpoint(settings)))
    )
      checked.delete(id)
  }
  const id = crypto.randomUUID()
  checked.set(id, { settings, time: checkedAt.value })
  choices.value = choices.value.filter((c) => checked.has(c.value))
  choices.value.push({ label: providerLabel.value + ' · ' + config.model + ' · ' + endpoint(settings), value: id })
  selected.value = id
}

export const models = ref<string[]>([])
export const configuring = ref(false)
export const unavailable = ref(false)
export const ready = ref(false)
export const toolSupport = ref<'unknown' | 'verified' | 'unsupported'>('unknown')
watch(
  ready,
  (ok) => {
    toolSupport.value = ok ? 'verified' : 'unknown'
  },
  { flush: 'sync' }
)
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
  () => [config.provider, config.url],
  () => {
    config.model = ''
    models.value = []
  },
  { flush: 'sync' }
)

export function invalidateConnection() {
  selected.value = ''
  toolSupport.value = 'unknown'
  ready.value = false
  unavailable.value = false
  checkedAt.value = 0
}

export function useCheckedModel(id: string) {
  const c = selectedConnection(id)
  if (!c) return
  Object.assign(config, c.settings)
  checkedAt.value = c.time
  ready.value = true
  selected.value = id
  configuring.value = false
}
export function forgetProvider() {
  disconnectProvider()
  ready.value = false
  checkedAt.value = 0
  config.key = ''
  models.value = []
  selected.value = ''
}
export function restoreSelection() {
  clearConnections()
  ready.value = false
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

export async function discoverModels(signal: AbortSignal) {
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
}

export async function checkConnection(signal: AbortSignal, probe: ToolDefinition) {
  const settings = connection()
  let warning = ''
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
    warning = 'Connected, but the model preference could not be saved.'
  }
  checkedAt.value = Date.now()
  connected(settings)
  ready.value = true
  configuring.value = false
  return warning
}

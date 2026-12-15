import { computed, reactive, ref } from 'vue'
import { clouds, endpoint } from '@/ai/providers/contract'
import { localURL, type Settings } from '@/ai/providers/provider'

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

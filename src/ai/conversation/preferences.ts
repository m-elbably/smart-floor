import { useDb, scheduleSave } from '@/db/sqlite'
import { getSetting, setSetting } from '@/db/repo'
import { validModel, localBase, localURL, type Settings, type Provider } from '@/ai/providers/provider'

// Persist only a previously checked selection. Never deserialize Settings or restore connection authority.
function preference(provider: unknown, url: unknown, model: unknown) {
  if (provider !== 'openai' && provider !== 'lmstudio' && provider !== 'claude' && provider !== 'gemini') return
  if (
    typeof model !== 'string' ||
    !validModel(model, provider) ||
    !/^[a-z0-9][a-z0-9._:/@+-]{0,159}$/i.test(model) ||
    /^sk-/i.test(model)
  )
    return
  if (typeof url !== 'string') return
  try {
    return { provider, url: localBase(url), model } as const
  } catch {
    return
  }
}

export function readPreference() {
  const saved = getSetting<Partial<Settings> | null>(useDb(), 'aiProvider', null)
  return saved && preference(saved.provider, saved.url, saved.model)
}

export function rememberProvider(provider: Provider, url: string) {
  const saved = preference(provider.id, provider.id !== 'lmstudio' ? localURL : url, provider.model)
  if (!saved) return
  setSetting(useDb(), 'aiProvider', saved)
  scheduleSave()
}

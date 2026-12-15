import { computed, shallowRef } from 'vue'
import { store } from '@/editor/store'
import type { TurnUI } from '../orchestration/orchestrator'

// Bind rendered actions to a single pending review, even when successive previews look identical.
const pending = shallowRef<{ id: string; preview: string; approve: () => void; reject: () => void }>()
export const approval = computed(() => pending.value)
export const proposal = computed(() => pending.value?.preview ?? '')
export const askApproval: TurnUI['approve'] = (preview, shape) => {
  if (pending.value) throw Error('A change is already awaiting approval.')
  return new Promise<boolean>((resolve) => {
    const id = crypto.randomUUID()
    function settle(ok: boolean) {
      if (pending.value?.id !== id) return
      pending.value = undefined
      store.ui.review = null
      resolve(ok)
    }
    store.ui.review = shape ?? null
    pending.value = { id, preview, approve: () => settle(true), reject: () => settle(false) }
  })
}
export function respond(ok: boolean) {
  if (ok) pending.value?.approve()
  else pending.value?.reject()
}

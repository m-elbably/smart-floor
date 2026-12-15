import { ref } from 'vue'

// Only the latest turn can own an editable surface.
export const dirty = ref(false)
export const warning = ref('')
export function resetFeedback() {
  dirty.value = false
  warning.value = ''
}

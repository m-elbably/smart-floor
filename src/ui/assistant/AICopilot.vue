<script setup lang="ts">
import { pendingPlacementReply } from '@/ai/features/native/tasks'
import { dirty } from '@/ai/a2ui/feedback'
import Transcript from './Transcript.vue'
import { ref, watch, nextTick } from 'vue'
import { useEventListener } from '@vueuse/core'
import { clipboard } from '@neutralinojs/lib'
import { isNeutralino } from '@/neu'
import { store, activeFloor } from '@/editor/store'
import { cancelTool } from '@/editor/tools'
import {
  config,choices,selected,switchModel,providerLabel,
  configuring,
  ready,
  busy,
  error,
  input,
  messages,
  proposal,
  approval,
  cancel,
  request,
  consent,
  includeHistory,
  status,
  current,
  draftKey,
  older,
  guarded,
  reopen,
  navigate
} from '@/ai/conversation/session'
import { panels, tab } from '@/ui/workspace/workspace'
import ProviderPicker from './ProviderPicker.vue'

const transcript = ref<HTMLElement>()
const composer = ref<HTMLTextAreaElement>()

useEventListener(document, 'keydown', async (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey ||
    !(event.metaKey || event.ctrlKey)) return

  const key = event.key.toLowerCase()
  if (key !== 'c' && key !== 'v') return
  const field = composer.value
  const inComposer = field && event.target === field
  const selection = window.getSelection()
  const log = transcript.value
  const inTranscript = key === 'c' && selection && !selection.isCollapsed &&
    log?.getClientRects().length && log.contains(selection.getRangeAt(0).commonAncestorContainer) &&
    event.target instanceof HTMLElement && !event.target.closest('input, textarea, select, [contenteditable]') &&
    (event.target === document.body || log.contains(event.target))
  if (!inComposer && !inTranscript) return

  // Transcript selection can leave focus on the body, where canvas shortcuts run.
  event.stopPropagation()
  if (!isNeutralino || window.NL_OS !== 'Darwin') return

  // The macOS desktop webview lacks clipboard key equivalents without a native Edit menu.
  event.preventDefault()
  try {
    if (key === 'c') {
      const text = inComposer ? field.value.slice(field.selectionStart, field.selectionEnd) : selection?.toString()
      if (text) await clipboard.writeText(text)
    } else if (inComposer && !field.readOnly && !field.disabled) {
      const { value, selectionStart, selectionEnd } = field
      const draft = draftKey.value
      const text = await clipboard.readText()
      if (text && document.activeElement === field && draftKey.value === draft &&
        field.value === value && field.selectionStart === selectionStart && field.selectionEnd === selectionEnd) {
        // Preserve the textarea's native undo history and emit its normal input event.
        document.execCommand('insertText', false, text)
      }
    }
  } catch {
    window.alert('Could not access the system clipboard.')
  }
})
const unread = ref(false)
const offsets = new Map<string, number>()
function bottom() {
  const el = transcript.value
  if (el) el.scrollTop = el.scrollHeight
  unread.value = false
}
watch(draftKey, (key, previous) => {
  if (transcript.value?.clientHeight) offsets.set(previous, transcript.value.scrollTop)
  configuring.value = false
  unread.value = false
  nextTick(() => {
    const el = transcript.value
    if (!el) return
    pinned = !offsets.has(key)
    el.scrollTop = offsets.get(key) ?? el.scrollHeight
    scrolled()
  })
})
let switching = false
watch(
  draftKey,
  () => {
    switching = true
    nextTick(() => (switching = false))
  },
  { flush: 'sync' }
)
watch(messages, (rows, previous) => {
  if (switching || rows.at(-1)?.id === previous.at(-1)?.id) return
  const el = transcript.value
  if (!el) return
  if (rows.at(-1)?.turnId !== previous.at(-1)?.turnId || pinned) {
    pinned = true
    nextTick(bottom)
  } else unread.value = true
})
let pinned = true
function scrolled() {
  const el = transcript.value
  if (!el || !el.clientHeight) return
  pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 50
  if (pinned) unread.value = false
}
watch(
  [tab, () => panels.closed, configuring, consent, proposal],
  () => {
    if (!pinned || consent.value) return
    if (!unread.value && !panels.closed && tab.value === 'Assistant' && !configuring.value) bottom()
  },
  { flush: 'post' }
)
function loadOlder() {
  const el = transcript.value!
  const h = el.scrollHeight
  older()
  nextTick(() => (el.scrollTop += el.scrollHeight - h))
}
function release() {
  if (document.pointerLockElement) document.exitPointerLock()
}
function send() {
  if (dirty.value && !pendingPlacementReply(input.value, messages.value.at(-1)) && !window.confirm('Send this message and discard unsubmitted form edits?')) return
  cancelTool()
  request('send')
}
function enter(e: KeyboardEvent) {
  if (e.isComposing || e.shiftKey) return
  e.preventDefault()
  send()
}
</script>
<template>
  <div class="flex flex-col flex-1 min-h-0 text-sm" @focusin="release">
    <button
      aria-label="Model settings" aria-describedby="provider-status"
      :aria-expanded="configuring"
      class="flex items-center gap-2.5 px-4 py-3 border-b border-default text-left hover:bg-muted"
      @click="guarded(() => (configuring = !configuring))"
    >
      <UIcon class="size-4 shrink-0 text-muted" :name="config.provider === 'lmstudio' ? 'i-lucide-monitor' : 'i-lucide-cloud'" />
      <span class="flex-1 min-w-0">
        <span class="block truncate font-medium text-[13px]">{{
          config.model || providerLabel
        }}</span>
        <span id="provider-status" class="block text-xs text-muted">{{ config.provider === 'lmstudio' ? 'Local' : providerLabel+' · Cloud' }} · {{ status }}</span>
      </span>
      <UIcon class="size-4" :name="configuring ? 'i-lucide-x' : 'i-lucide-settings-2'" />
    </button>
    <ProviderPicker v-if="configuring" />
    <div
      v-else-if="current && !consent"
      class="flex gap-2 items-center mx-4 mt-3 text-xs font-medium text-muted max-[1100px]:hidden"
    >
      <UIcon name="i-lucide-message-square" class="shrink-0" />
      <span class="truncate" :title="current.title">{{ current.title }}</span>
    </div>
    <div
      v-show="!configuring && !consent"
      ref="transcript"
      @scroll="scrolled"
      class="flex-1 overflow-auto p-4 space-y-4"
      role="log"
    >
      <div v-if="!messages.length" class="mt-12 space-y-3">
        <UIcon name="i-lucide-sparkles" class="size-6 text-primary" />
        <h2 class="text-lg font-semibold tracking-tight">{{ store.data ? 'Work on your plan' : 'Start a design' }}</h2>
        <p class="text-muted leading-relaxed">
          {{
            store.data
              ? 'Ask about your rooms or describe a new one. Review each change before it’s applied.'
              : 'Create a project here or open one from Projects. You’ll review each change first.'
          }}
        </p>
        <button
          v-if="store.data?.rooms.length"
          class="text-left p-3 rounded-xl border border-default hover:border-primary w-full"
          @click="input = 'What rooms are on this floor?'"
        >
          What rooms are on this floor? ↗
        </button>
        <button
          v-else
          class="text-left p-3 rounded-xl border border-default hover:border-primary w-full"
          @click="input = store.data ? 'Add a reception 6 m by 5 m' : 'Create a project called Garden Gate'"
        >
          {{ store.data ? 'Add a reception 6 m by 5 m' : 'Create a project called Garden Gate' }} ↗
        </button>
      </div>
      <UButton v-if="messages.length && messages[0].seq > 1" label="Earlier messages" variant="ghost" @click="loadOlder" />
      <Transcript />
    </div>
    <UButton v-if="unread && !configuring" label="New messages" class="self-center" variant="soft" @click="bottom" />
    <div v-if="consent" class="space-y-2 p-3 min-w-0 wrap-anywhere overflow-auto m-3 border border-default rounded-lg">
      <strong>Send this request to {{ providerLabel }}?</strong>
      <p class="text-xs text-muted wrap-anywhere">
        {{ store.data?.project.name ?? 'Home' }} · {{ current?.title ?? 'New conversation' }} · {{ consent.model }} · {{ consent.destination }}
      </p>
      <p>
        This turn sends your request, carried room details and project summaries. {{ providerLabel }} can request the IDs, names,
        polygons, side lengths and areas of every room on every floor of this project, even for a single-floor question.
        Follow-ups can include those details and approved operation results, including new IDs and geometry. Charges and provider retention policies may apply.
      </p>
      <UCheckbox v-model="includeHistory" label="Include up to six recent messages" />
      <details>
        <summary>Review included data</summary>
        <pre class="overflow-auto max-h-36 whitespace-pre-wrap wrap-anywhere"
          >{{ consent.text }} {{ consent.context }} {{ includeHistory ? consent.history : '' }}</pre
        >
      </details>
      <details>
        <summary>Review possible full project inspection</summary>
        <pre class="overflow-auto max-h-36 whitespace-pre-wrap wrap-anywhere">{{ consent.inspection }}</pre>
      </details>
      <div class="flex flex-wrap gap-2">
      <UButton label="Stay local" color="neutral" @click="consent = undefined" />
      <UButton label="Send once" @click="request('consented')" />
      </div>
    </div>
    <div
      v-if="approval" :key="approval.id"
      class="m-3 shrink-0 max-h-[55%] border border-primary bg-primary/5 rounded-xl p-3 overflow-auto space-y-3"
    >
      <div class="flex gap-2 items-center font-semibold">
        <UIcon class="text-primary size-4" :name="store.ui.review ? 'i-lucide-square-dashed' : 'i-lucide-folder-plus'" />Review
        change
      </div>
      <figure v-if="store.ui.review?.opening?.kind === 'window'" class="rounded border border-default p-2">
        <svg class="w-full h-24 text-primary" role="img" aria-label="Window elevation from floor to wall top"
          :viewBox="`0 0 ${store.ui.review.opening.width + 0.6} ${store.ui.review.opening.wallHeight}`">
          <rect width="100%" height="100%" fill="currentColor" opacity=".12" />
          <rect x=".3" :y="store.ui.review.opening.wallHeight - store.ui.review.opening.sill - store.ui.review.opening.height"
            :width="store.ui.review.opening.width" :height="store.ui.review.opening.height"
            fill="var(--ui-bg)" stroke="currentColor" stroke-width=".025" />
        </svg>
        <figcaption>Elevation · {{ store.ui.review.opening.width }} × {{ store.ui.review.opening.height }} m
          · Sill {{ store.ui.review.opening.sill }} m</figcaption>
      </figure>
      <p class="whitespace-pre-wrap wrap-anywhere">{{ proposal }}</p>
      <div class="flex gap-1 justify-end flex-wrap">
        <UButton
          v-if="store.ui.review"
          class="mr-auto"
          variant="ghost"
          label="Locate"
          icon="i-lucide-scan"
          :disabled="store.view === 'walk'"
          @click="store.ui.focus = [...store.ui.review.polygon, ...(store.ui.review.lines?.flat() ?? []), ...(store.ui.review.opening?.arcs.flat() ?? [])]"
        />
        <UButton label="Reject" variant="outline" color="neutral" :on-click="approval.reject" />
        <UButton label="Approve" :disabled="store.view === 'walk'" :on-click="approval.approve" />
      </div>
      <p v-if="store.view === 'walk'">Exit walk to approve.</p>
    </div>
    <p v-if="store.saveState === 'error'" class="mx-4 text-error">Save failed. Changes may be in memory only.</p>
    <p v-if="error" class="mx-4 mb-2 text-error" role="alert">{{ error }}</p>
    <UButton v-if="reopen" label="Open project" variant="link" @click="navigate(reopen.project, reopen.thread)" />
    <p v-if="current?.archivedAt" class="p-4 text-muted">Archived · Restore to continue</p>
    <form
      v-else-if="!configuring && !consent && !proposal"
      class="m-3 shrink-0 rounded-xl shadow-sm border border-accented focus-within:border-primary p-2.5"
      @submit.prevent="send"
    >
      <textarea
        ref="composer"
        v-model="input"
        aria-label="Message"
        class="resize-none w-full outline-none px-1"
        rows="2"
        placeholder="Ask Smart Floor…"
        @keydown.enter="enter"
      />
      <div class="flex gap-2 items-center">
        <span class="truncate flex-1 text-xs text-muted">{{ activeFloor?.name || 'No project yet' }}</span>
        <USelect v-if="choices.length" aria-label="Checked models" size="xs" variant="ghost" class="max-w-[55%]" :disabled="busy" :model-value="selected" :items="choices" placeholder="Switch model" @update:model-value="id=>guarded(()=>switchModel(id))" />
        <UButton v-if="!ready" label="Connect model" variant="soft" @click="guarded(()=>configuring = true)" />
        <UButton v-if="!busy" type="submit" aria-label="Send" icon="i-lucide-arrow-up" :disabled="!input.trim()" />
      </div>
    </form>
    <UButton v-if="busy && !proposal" label="Cancel" class="m-3 self-end" color="neutral" variant="outline" @click="cancel" />
  </div>
</template>

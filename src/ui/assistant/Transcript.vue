<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount } from 'vue'
import {hostLine} from '@/editor/model'
import type {Vec2} from '@/types'
import { store } from '@/editor/store'
import {editorLayout} from './editorLayout'
import NativeSurface from '@/ui/a2ui/NativeSurface.vue'
import { native } from '@/ai/features/native/tasks'
import { ZONE_KINDS } from '@/editor/presets'
import InteractiveSurface from '@/ui/a2ui/InteractiveSurface.vue'
import {dirty,warning} from '@/ai/a2ui/feedback'
import { live } from '@/ai/features/floor-planning/liveRoom'
import { guarded, transfer,takeControl,navigate, submitSurface, resumable, request, ready } from '@/ai/conversation/session'
import { messages, busy, proposal, input, current, operation } from '@/ai/conversation/session'
import type { Entry } from '@/db/conversations'
import MessageText from './MessageText.vue'
function info(row: Entry) {
  try {
    const d = JSON.parse(row.details ?? 'null')
    if (d?.v === 1)
      return {
        code: typeof d.code === 'string' ? d.code : '',
        field: typeof d.field === 'string' ? d.field : '',
        roomId: typeof d.roomId === 'string' ? d.roomId : '',
        entityId: typeof d.entityId === 'string' ? d.entityId : ''
      }
  } catch {
    /* Historical text is still safe to display. */
  }
}
function room(row: Entry) {
  const id = info(row)?.roomId || info(row)?.entityId
  const data=store.data
  if(!id || !data) return
  const entity=[...data.rooms,...data.zones,...data.walls,...data.items,...data.stairs,...data.openings].find(r=>r.id===id)
  if (!entity) return
  const polygon = 'polygon' in entity ? entity.polygon : 'a' in entity ? [entity.a,entity.b] :
    'host' in entity ? hostLine(data,entity.host) : [[entity.x-.5,entity.y-.5],[entity.x+.5,entity.y+.5]] as Vec2[]
  if(polygon) return {id,floorId:entity.floorId,polygon}
}
let timer: ReturnType<typeof setTimeout>
onBeforeUnmount(() => clearTimeout(timer))
async function locate(row: Entry) {
  const target = room(row)
  if (!target || store.view === 'walk') return
  store.selection=[]
  store.activeFloorId = target.floorId
  await nextTick()
  store.ui.focus = target.polygon
  store.ui.highlight = target.id
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (store.ui.highlight === target.id) store.ui.highlight = ''
  }, 3000)
}
const turns = computed(() => {
  const groups = new Map<string, Entry[]>()
  for (const row of messages.value) {
    if (!groups.has(row.turnId)) groups.set(row.turnId, [])
    groups.get(row.turnId)!.push(row)
  }
  return Array.from(groups, ([id, rows]) => {
    const user = rows.find((r) => r.kind === 'user')
    const activity = rows.filter((r) => r.kind === 'activity' || r.kind === 'proposal')
    const results = rows.filter((r) => r.kind === 'receipt' || r.kind === 'assistant' || r.kind === 'error')
    const running =
      busy.value && ['send', 'consented', 'continue'].includes(operation.value) && messages.value.at(-1)?.turnId === id
    const applied = results.some((r) => r.kind === 'receipt')
    const dispatch = applied || activity.some((r) => info(r)?.code === 'dispatch')
    // A saved brief can precede an interrupted provider turn. It isn't an execution receipt.
    const ended = results.some((r) => r.kind !== 'receipt' && (info(r)?.code !== 'roomReady' || !activity.length))
    const interrupted = !ended && !running
    const label = running
      ? proposal.value
        ? 'Awaiting approval'
        : (activity.at(-1)?.body ?? 'Sending')
      : live.value?.row.turnId === id || native.value?.row.turnId === id
        ? 'Waiting for input'
        : applied
          ? 'Applied'
          : interrupted
            ? 'Interrupted'
            : activity.some((r) => info(r)?.code === 'reject')
              ? 'Rejected'
              : results.some((r) => r.kind === 'error')
                ? 'Stopped'
                : 'Completed'
    return { id, user, activity, results, live: running, label, dispatch, interrupted, applied }
  })
})
</script>
<template>
  <article v-for="t in turns" :key="t.id" class="space-y-3 wrap-anywhere leading-relaxed">
    <div
      v-if="t.user && info(t.user)?.code === 'roomSubmission'"
      class="rounded-lg border border-default p-3 bg-muted/40 text-[13px]"
    >
      <div class="text-xs text-muted flex items-center gap-1.5">
        <UIcon name="i-lucide-check-check" />Room details · {{ t.user.body === 'Cancel room' ? 'Cancelled' : 'Submitted' }}
      </div>
      <p class="mt-1 font-medium">{{ t.user.body }}</p>
    </div>
    <p
      v-else-if="t.user"
      class="ml-auto max-w-[92%] w-fit rounded-2xl rounded-tr-md bg-elevated/70 px-3.5 py-2.5 whitespace-pre-wrap"
    >
      {{ t.user.body }}
    </p>
    <details class="text-xs text-muted">
      <summary class="cursor-pointer py-1">
        <UIcon v-if="t.live && !proposal" name="i-lucide-loader-circle" class="animate-spin mr-1" />Activity · {{ t.label }}
      </summary>
      <ol class="ml-1 border-l border-default pl-3 space-y-1 mt-2">
        <li v-if="t.user">{{ t.user.model ? t.user.provider + ' · ' + t.user.model : 'Local input' }}</li>
        <li v-for="e in t.activity" :key="e.id" class="whitespace-pre-wrap">
          {{ new Date(e.createdAt).toLocaleTimeString() }} · {{ e.body }}
        </li>
      </ol>
    </details>
    <p v-if="t.interrupted" class="text-xs text-muted">
      {{
        t.applied
          ? 'Summary interrupted.'
          : t.dispatch
            ? 'Outcome uncertain. Inspect your design.'
            : 'Request expired. No pending approval.'
      }}
    </p>
    <template v-for="r in t.results" :key="r.id">
      <div v-if="r.kind === 'receipt'" class="rounded-xl border border-primary/30 p-3 space-y-1 bg-primary/5 text-[13px]">
        <div class="flex gap-1.5 items-center font-medium text-primary"><UIcon name="i-lucide-circle-check" />Applied</div>
        <p class="whitespace-pre-wrap">{{ r.body.replace(/^Applied · /, '') }}</p>
        <UButton
          v-if="info(r)?.roomId || info(r)?.entityId"
          variant="link"
          size="xs"
          :disabled="!room(r) || store.view === 'walk'"
          :label="
            !room(r)
              ? 'Historical · Target removed'
              : room(r)?.floorId === store.activeFloorId
                ? (info(r)?.roomId ? 'Show room' : 'Show item')
                : 'Switch floor and show target'
          "
          @click="guarded(()=>locate(r))"
        />
        <UButton
          v-else-if="current?.projectId && !store.data"
          variant="link"
          label="Open project"
          @click="navigate(current.projectId, current.id)"
        />
      </div>
      <div v-else-if="r.kind === 'error'" class="bg-warning/5 p-3 rounded-xl space-y-1">
        <strong class="text-warning text-xs">{{ info(r)?.code }} {{ info(r)?.field }}</strong>
        <p>{{ r.body }}</p>
        <UButton
          v-if="!t.dispatch && t.user && !current?.archivedAt"
          :disabled="busy || !!input"
          variant="link"
          size="xs"
          label="Edit request"
          @click="input = t.user.body"
        />
      </div>
      <MessageText v-else-if="info(r)?.code !== 'roomReady' || (r.id === messages.at(-1)?.id && !busy)" :body="r.body" />
      <div v-if="transfer?.row===r.id && !busy && !current?.archivedAt" class="flex flex-wrap gap-2">
        <template v-if="['open project','delete project','duplicate project'].includes(transfer.key)">
          <UButton v-for="p in store.projects" :key="p.id" color="neutral" variant="outline" :label="transfer.key+' · '+p.name" @click="takeControl(r.id,p.id)" />
          <span v-if="!store.projects.length">No saved projects yet.</span>
        </template>
        <UButton v-else variant="soft" :label="transfer.key" @click="takeControl(r.id)" />
      </div>
      <NativeSurface v-if="native?.row.id===r.id" :key="native.surface.id" :layout="editorLayout(native)" @page="native.page.ids = $event" :disabled="busy" :warning="warning" @dirty="dirty = $event" @submit="request('send',$event)" />
      <div v-if="live?.row.id===r.id && live.task.outdoorOnly && !live.task.type" class="space-y-2">
        <p class="text-xs font-medium">Choose a garden surface</p>
        <div class="flex gap-1.5 flex-wrap">
          <button v-for="(z,k) in ZONE_KINDS" :key="k" type="button" class="text-xs border border-default rounded-lg p-2 hover:border-primary" :disabled="busy" @click="guarded(()=>{input=z.label; request('send')})">
            <span class="block h-4 rounded mb-1" :style="{backgroundColor:z.color}" />{{ z.label }}
          </button>
        </div>
      </div>
      <InteractiveSurface
        v-if="live?.row.id === r.id"
        :key="live.surface.id"
        :surface="live.surface"
        :layout="live.layout"
        :disabled="busy"
        :warning="warning"
        @dirty="dirty = $event"
        @submit="submitSurface"
      />
      <UButton
        v-if="resumable && r.id === messages.at(-1)?.id && !busy"
        :disabled="!ready"
        variant="soft"
        :label="ready ? 'Request preview' : 'Connect a model to continue'"
        @click="request('continue')"
      />
    </template>
  </article>
</template>

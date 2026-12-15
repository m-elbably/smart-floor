<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { store } from '@/editor/store'
import { activeId, threads, owner, navigate, manage, status, config } from '@/ai/conversation/session'
import { threads as find, type Thread } from '@/db/conversations'
import { useDb } from '@/db/sqlite'
import { drawer, chat, newChat, toggleNav } from './workspace'
defineEmits<{ create: [] }>()
const archived = ref(false),
  query = ref(''),
  limit = ref(25)
const open = ref(new Set<string | null>([null, owner()]))
watch([owner, activeId], () => open.value.add(owner()))
watch([query, archived], () => (limit.value = 25))
const groups = computed(() => {
  const all = threads.value
  const searching = query.value.trim()
  const rows = searching
    ? find(useDb(), searching, limit.value, archived.value)
    : all.filter((t) => !!t.archivedAt === archived.value)
  const projects = [{ id: null, name: 'Unassigned' }, ...store.projects]
  return projects
    .map((p) => ({ ...p, rows: rows.filter((t) => t.projectId === p.id) }))
    .filter((p) => p.rows.length || (!searching && !archived.value))
    .sort((a, b) => (b.rows[0]?.updatedAt ?? 0) - (a.rows[0]?.updatedAt ?? 0))
})
function go(id: string | null, t?: Thread) {
  drawer.value = false
  navigate(id, t?.id)
  if (t) chat()
  else open.value.add(id)
}
const edit = ref<Thread>(),
  title = ref(''),
  deleting = ref(false)
function actions(t: Thread) {
  function show(del: boolean) {
    edit.value = t
    title.value = t.title
    deleting.value = del
  }
  return [
    { label: 'Rename', icon: 'i-lucide-pencil', onSelect: () => show(false) },
    {
      label: t.archivedAt ? 'Restore' : 'Archive',
      icon: 'i-lucide-archive',
      onSelect: () => manage(t.id, t.archivedAt ? 'restore' : 'archive')
    },
    { label: 'Delete', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => show(true) }
  ]
}
function submit() {
  if (!edit.value || (!deleting.value && !title.value.trim())) return
  manage(edit.value.id, deleting.value ? 'delete' : 'rename', title.value)
  edit.value = undefined
}
</script>
<template>
  <nav aria-label="Workspace" class="flex flex-col h-full text-sm">
    <div class="flex items-center gap-2 px-3 h-12 shrink-0">
      <img src="/icon.png" alt="" class="size-6" />
      <button title="Projects home" class="font-semibold tracking-tight flex-1 text-left" @click="go(null)">Smart Floor</button>
      <UButton aria-label="Hide projects" icon="i-lucide-panel-left-close" variant="ghost" color="neutral" @click="toggleNav" />
    </div>
    <div class="p-3 grid grid-cols-2 gap-2">
      <UButton
        icon="i-lucide-folder-plus"
        label="Project"
        color="neutral"
        variant="outline"
        size="sm"
        class="justify-center"
        @click="$emit('create')"
      />
      <UButton icon="i-lucide-square-pen" label="Chat" variant="soft" size="sm" class="justify-center" @click="newChat" />
      <UInput
        v-model="query"
        class="col-span-2"
        icon="i-lucide-search"
        placeholder="Find conversations"
        aria-label="Find conversations"
      />
    </div>
    <div class="px-4 mt-2 mb-1 text-xs text-muted font-medium">
      {{ archived ? 'Archived' : query ? 'Search results' : 'Projects' }}
    </div>
    <div class="overflow-y-auto flex-1 px-2">
      <p v-if="!groups.length" class="p-2 text-muted text-xs">No conversations found</p>
      <div v-for="g in groups" :key="g.id ?? 'home'" class="my-1">
        <div class="flex items-center rounded-lg pr-2" :class="owner() === g.id ? 'text-primary' : 'text-toned'">
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            :aria-label="'Toggle ' + g.name"
            :aria-expanded="open.has(g.id) || !!query || archived" :disabled="!!query || archived"
            :icon="open.has(g.id) || query || archived ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
            @click="open.has(g.id) ? open.delete(g.id) : open.add(g.id)"
          />
          <button class="flex items-center flex-1 gap-2 min-w-0 py-1.5 font-medium hover:text-primary" @click="go(g.id)">
            <UIcon :name="g.id ? 'i-lucide-folder' : 'i-lucide-inbox'" class="shrink-0 size-4" /><span class="truncate">{{
              g.name
            }}</span>
          </button>
          <span class="text-muted text-xs">{{ g.rows.length }}</span>
        </div>
        <div v-if="open.has(g.id) || query || archived" class="ml-3 border-l border-default pl-1.5">
          <div
            v-for="t in g.rows"
            :key="t.id"
            class="flex items-center rounded-md hover:bg-elevated"
            :class="activeId === t.id && 'bg-primary/10 text-primary'"
          >
            <button class="flex-1 text-left min-w-0 p-2" :aria-current="activeId === t.id" :title="t.title" @click="go(g.id, t)">
              <span class="block truncate text-[13px]">{{ t.title }}</span>
              <span v-if="t.excerpt" class="block truncate text-xs text-muted">{{ t.excerpt }}</span>
              <span class="block text-[11px] text-muted">{{
                new Date(t.updatedAt).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                })
              }}</span>
            </button>
            <UDropdownMenu :items="actions(t)"
              ><UButton icon="i-lucide-ellipsis" :aria-label="'Actions for ' + t.title" color="neutral" size="xs" variant="ghost"
            /></UDropdownMenu>
          </div>
          <p v-if="!g.rows.length" class="p-2 text-muted text-xs">No conversations yet</p>
        </div>
      </div>
      <UButton
        v-if="query && groups.reduce((n, g) => n + g.rows.length, 0) >= limit"
        label="More results"
        variant="ghost"
        @click="limit += 25"
      />
    </div>
    <div class="border-t border-default p-3 space-y-2">
      <span v-if="store.saveState === 'error'" role="alert" class="text-error text-xs">Save failed</span>
      <UButton
        :label="archived ? 'Back to recent' : 'Archived'"
        icon="i-lucide-archive"
        color="neutral"
        variant="ghost"
        @click="archived = !archived"
      />
      <button class="flex items-center gap-2 text-xs text-muted pl-2 hover:text-primary" @click="chat">
        <UIcon :name="config.provider === 'lmstudio' ? 'i-lucide-monitor' : 'i-lucide-cloud'" />{{
          config.provider === 'lmstudio' ? 'Local' : 'Cloud'
        }}
        · {{ status }}
      </button>
    </div>
    <UModal
      :open="!!edit"
      :title="deleting ? 'Delete conversation?' : 'Rename conversation'"
      :description="store.projects.find((p) => p.id === edit?.projectId)?.name ?? 'Unassigned'"
      @update:open="(v) => !v && (edit = undefined)"
    >
      <template #body
        ><form class="space-y-4" @submit.prevent="submit">
          <p v-if="deleting" class="wrap-anywhere">
            Delete “{{ title }}” and its messages? Local backups may retain copies. Your design stays unchanged.
          </p>
          <UInput v-else v-model="title" autofocus class="w-full" aria-label="Title" />
          <UButton
            type="submit"
            :disabled="!deleting && !title.trim()"
            :color="deleting ? 'error' : 'primary'"
            :label="deleting ? 'Delete conversation' : 'Save title'"
          /></form
      ></template>
    </UModal>
  </nav>
</template>

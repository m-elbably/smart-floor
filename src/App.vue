<script setup lang="ts">
import { ref, onErrorCaptured, onMounted, watch, watchEffect, nextTick } from 'vue'
import type { Database } from 'sql.js'
import { useColorMode } from '@vueuse/core'
import { openDb, recover, DbOpenError, onSaveState } from './db/sqlite'
import { WorkspaceRestoreError } from './editor/commands'
import * as repo from './db/repo'
import { store, loadSettings, refreshProjects, recoverWorkspace } from './editor/store'
import { isNeutralino } from './neu'
import { pendingSwitch, stopAndSwitch, resume, restoreProvider } from './ai/conversation/session'

import WorkspaceShell from './ui/workspace/WorkspaceShell.vue'
import SettingsModal from './ui/SettingsModal.vue'

const status = ref<'loading' | 'ready' | 'corrupt' | 'failed'>('loading')
const failure = ref<DbOpenError | null>(null)
const settingsOpen = ref(false)
onSaveState(s => (store.saveState = s))

// Theme setting drives Nuxt UI's color mode [FR-101]
const mode = useColorMode({ emitAuto: true })
watch(() => store.settings.theme, t => (mode.store.value = t === 'system' ? 'auto' : t), { immediate: true })
watchEffect(() => (store.dark = mode.state.value === 'dark'))

function ready(db: Database) {
  loadSettings()
  refreshProjects()
  restoreProvider()
  resume()
  status.value = 'ready'
  if (import.meta.hot && isNeutralino) {
    nextTick(() => {
      if (document.querySelector('[aria-label="Design dock"]')) import.meta.hot?.send('smart-floor:ready')
    })
  }
  // Dev console access for manual verification: sf.store, sf.repo.listProjects(sf.db)
  if (import.meta.env.DEV) Object.assign(window, { sf: { db, repo, store } })
}

async function boot(fn: () => Promise<Database>) {
  status.value = 'loading'
  try {
    ready(await fn())
  } catch (e) {
    console.error(e)
    if (e instanceof DbOpenError) {
      failure.value = e
      status.value = 'corrupt'
    } else status.value = 'failed'
  }
}

const retryFailed = ref(false)
onErrorCaptured(error => {
  // A failed manual operation may bubble out of its Vue event handler.
  if (store.recovery && (error instanceof repo.RollbackError || error instanceof WorkspaceRestoreError)) return false
})
function retryDatabase() {
  try {
    recoverWorkspace()
    retryFailed.value = false
  } catch {
    retryFailed.value = true
  }
}

onMounted(() => boot(openDb))
</script>

<template>
  <UApp>
    <main v-if="store.recovery" class="h-full grid place-items-center">
      <section class="max-w-md space-y-3 p-6" role="alert">
        <h1 class="font-semibold">Editing paused</h1>
        <p>Smart Floor could not verify the last change. Editing and saving are paused until the database recovers.</p>
        <p v-if="retryFailed" class="text-error">Recovery failed. Keep the app open and try again.</p>
        <UButton :label="store.recovery.projectId ? 'Recover project' : 'Recover database'" @click="retryDatabase" />
      </section>
    </main>
    <template v-else-if="status === 'ready'">
      <WorkspaceShell @settings="settingsOpen = true" />

      <UModal :open="!!pendingSwitch" title="Stop this request?" description="Switching cancels the active request and any pending approval. Applied changes stay in the project." @update:open="v=>!v && (pendingSwitch=null)">
        <template #footer>
          <UButton label="Stay" variant="outline" @click="pendingSwitch=null" />
          <UButton label="Stop and switch" @click="stopAndSwitch" />
        </template>
      </UModal>
      <SettingsModal v-model:open="settingsOpen" />
    </template>
    <main v-else class="h-full grid place-items-center">
      <p v-if="status === 'loading'" class="text-muted">Loading…</p>
      <p v-else-if="status === 'failed'" class="text-error">Could not start the database. See the log for details.</p>
    </main>

    <!-- Corrupt database recovery [FR-122] -->
    <UModal :open="status === 'corrupt'" title="Your data file could not be opened" :dismissible="false" :close="false">
      <template #body>
        <p class="mb-4 text-sm text-muted">
          The file may be damaged. It will be kept aside (renamed to <code>.corrupt-…</code>), not deleted.
          Restore a daily backup or start with an empty database.
        </p>
        <div class="flex flex-col gap-2">
          <UButton
            v-for="(b, i) in failure?.backups"
            :key="b"
            icon="i-lucide-history"
            variant="soft"
            :label="`Restore backup ${i + 1}${i === 0 ? ' (newest)' : ''}`"
            @click="boot(() => recover(b))"
          />
          <UButton icon="i-lucide-file-plus" color="neutral" variant="outline" label="Start fresh" @click="boot(() => recover(null))" />
        </div>
      </template>
    </UModal>
  </UApp>
</template>

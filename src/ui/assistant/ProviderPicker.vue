<script setup lang="ts">
import { computed } from 'vue'
import {
  activeApi,
  config,
  models,
  busy,
  request,
  status,
  operation,
  providerLabel,
  disconnect,
  toolSupport
} from '@/ai/conversation/session'
import { clouds, type ProviderId } from '@/ai/providers/contract'
const providers = [
  { label: 'LM Studio · Local', value: 'lmstudio' },
  ...Object.entries(clouds).map(([value, p]) => ({ label: p.label + ' · Cloud', value }))
]
const local = computed(() => config.provider === 'lmstudio')
function choose(value: string) {
  config.provider = value as ProviderId
  if (value === 'openai') config.api = 'auto'
}
</script>
<template>
  <form class="space-y-3 p-4 text-sm overflow-y-auto" @submit.prevent="request('check')">
    <UFormField label="Provider">
      <USelect
        :model-value="config.provider"
        aria-label="Provider"
        class="w-full"
        :disabled="busy"
        :items="providers"
        @update:model-value="choose"
      />
    </UFormField>
    <UFormField v-if="local" label="LM Studio base URL">
      <UInput v-model="config.url" class="w-full" :disabled="busy" aria-label="LM Studio base URL" />
    </UFormField>
    <UFormField v-else :label="providerLabel + ' API key'">
      <UInput
        v-model="config.key"
        class="w-full"
        type="password"
        autocomplete="off"
        :aria-label="providerLabel + ' API key'"
        :disabled="busy"
      />
    </UFormField>
    <UFormField label="Model">
      <div class="flex gap-2">
        <USelectMenu
          v-model="config.model"
          :items="models"
          class="flex-1 min-w-0"
          :disabled="busy || !models.length"
          aria-label="Discovered models"
          placeholder="Refresh to find models"
        />
        <UButton
          aria-label="Refresh models"
          title="Refresh models"
          :loading="operation === 'discover'"
          icon="i-lucide-refresh-cw"
          variant="outline"
          :disabled="busy || (!local && !config.key)"
          @click="request('discover')"
        />
      </div>
    </UFormField>
    <details v-if="!local" class="space-y-2">
      <summary class="cursor-pointer text-muted">
        Advanced · {{ activeApi }} · {{ config.effort || 'default effort' }}
      </summary>
      <UFormField label="Exact model ID">
        <UInput v-model="config.model" class="w-full" aria-label="Exact model ID" :disabled="busy" />
      </UFormField>
      <UFormField v-if="config.provider === 'openai'" label="API">
        <USelect
          v-model="config.api"
          class="w-full"
          aria-label="API"
          :disabled="busy"
          :items="[
            { label: 'Auto · prefer Responses', value: 'auto' },
            { label: 'Responses', value: 'responses' },
            { label: 'Chat Completions', value: 'chat' }
          ]"
        />
      </UFormField>
      <UFormField label="Reasoning or thinking">
        <select
          v-model="config.effort"
          class="w-full border border-default bg-default p-2 rounded-md"
          :disabled="busy"
          aria-label="Reasoning"
        >
          <option :value="undefined">Provider default</option>
          <option v-for="v in ['low', 'medium', 'high']" :key="v">{{ v }}</option>
        </select>
      </UFormField>
      <p class="text-xs text-muted">Check each combination. Unsupported settings require a new choice.</p>
    </details>
    <p class="text-xs text-muted">
      Only a checked provider, model ID and local endpoint are remembered. Keys stay in this session. Reconnect after
      restarting.
    </p>
    <p v-if="!local" class="text-xs text-muted">
      Refresh uses your {{ providerLabel }} key. Checking sends a small, potentially billable test without project data.
      Each cloud turn requires consent.
    </p>
    <div class="flex gap-2 flex-wrap">
      <UButton
        type="submit"
        label="Check connection"
        :disabled="!config.model || busy || (!local && !config.key)"
        :loading="operation === 'check'"
      />
      <UButton color="neutral" variant="ghost" label="Disconnect" :disabled="busy" @click="disconnect" />
    </div>
    <p class="text-xs text-muted">{{ status }}{{ toolSupport === 'verified' ? ' · Tool probe passed' : toolSupport === 'unsupported' ? ' · Tool probe failed' : '' }}</p>
  </form>
</template>

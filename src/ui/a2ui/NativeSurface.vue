<script setup lang="ts">
import { computed, ref } from 'vue'
import CatalogChoices from './CatalogChoices.vue'
import { action, type Values } from '@/ai/a2ui/protocol'
import type { EditorLayout } from '@/ai/a2ui/editorLayout'
const props = defineProps<{ layout: EditorLayout; disabled: boolean; warning: string }>()
const emit = defineEmits<{ submit: [string]; dirty: [boolean]; page: [string[]] }>()
const values = ref<Values>({ ...props.layout.surface.initial })
const presentation = computed(() => props.layout.present(values.value))
const fields = computed(() => presentation.value.fields)
const cards = computed(() => presentation.value.cards)
const shown = ref<string[]>([])
function showPage(ids: string[]) {
  shown.value = ids
  emit('page', ids)
}
function set(key: string, value: string) {
  const next = props.layout.update(values.value, { [key]: value })
  if (cards.value?.key === key && !value) delete next[key]
  values.value = next
  emit('dirty', true)
}
const unavailable = computed(() => fields.value.filter((f) => !f.optional && f.kind === 'choice' && !f.options?.length))
function submit(cancel = false) {
  if (props.disabled) return
  const context: Values = {}
  if (!cancel) {
    if (cards.value) {
      const { key, selected, searchKey, query } = cards.value
      if (!selected) return
      context[key] = selected
      if (searchKey) context[searchKey] = query
    }
    for (const f of fields.value) {
      const v = values.value[f.key]
      if (
        (f.clearable && !v) ||
        (f.optional && (v === undefined || v === '') && props.layout.surface.initial[f.key] !== undefined)
      )
        context[f.key] = ''
      else if (v !== undefined && v !== '') context[f.key] = f.kind === 'number' ? Number(v) : v
    }
  }
  emit(
    'submit',
    JSON.stringify(action(props.layout.surface, cancel ? props.layout.cancel : props.layout.confirm, context))
  )
}
</script>
<template>
  <form class="border border-default rounded-xl p-3 space-y-3 bg-default text-sm" @submit.prevent="submit()">
    <h4 class="font-medium text-highlighted">{{ layout.title }}</h4>
    <fieldset :disabled="disabled" class="grid grid-cols-2 gap-2">
      <CatalogChoices
        v-if="cards"
        class="col-span-2"
        :cards="cards"
        @search="(q) => cards?.searchKey && set(cards.searchKey, q)"
        @choose="(id) => cards && set(cards.key, id)"
        @page="showPage"
      />
      <label
        v-for="f in fields"
        :key="f.key"
        class="min-w-0 text-xs text-muted space-y-1"
        :class="{ 'col-span-2': f.kind !== 'number' }"
      >
        <span>{{ f.label }}</span>
        <select
          v-if="f.options"
          :value="values[f.key] ?? ''"
          @input="set(f.key, ($event.target as HTMLInputElement).value)"
          :disabled="!f.options.length"
          :required="layout.surface.initial[f.key] !== undefined && !f.optional && !f.clearable"
          class="w-full p-2 rounded-md border border-default bg-default text-default"
        >
          <option :disabled="!f.optional" value="">{{ f.optional ? 'Default' : 'Choose…' }}</option>
          <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <input
          v-else
          :value="values[f.key] ?? ''"
          @input="set(f.key, ($event.target as HTMLInputElement).value)"
          :type="f.kind === 'number' ? 'number' : 'text'"
          :required="layout.surface.initial[f.key] !== undefined && !f.optional && !f.clearable"
          step="any"
          :min="f.min"
          :max="f.max"
          :maxlength="f.maxLength ?? 160"
          :placeholder="f.kind === 'color' ? '#RRGGBB' : undefined"
          class="w-full p-2 rounded-md border border-default bg-default text-default"
        />
      </label>
    </fieldset>
    <p v-if="presentation.summary" class="text-xs font-medium text-primary">{{ presentation.summary }}</p>
    <p v-for="field in unavailable" :key="field.key" role="status" class="text-xs text-muted">
      No available options for {{ field.label }}.
    </p>
    <p v-if="warning" role="alert" class="text-warning text-xs">{{ warning }}</p>
    <div class="flex gap-2 justify-end">
      <UButton :disabled="disabled" color="neutral" variant="ghost" label="Cancel" @click="submit(true)" />
      <UButton
        :disabled="disabled || !!unavailable.length || (!!cards && !shown.includes(cards.selected))"
        :label="layout.label"
        type="submit"
      />
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CatalogChoices from './CatalogChoices.vue'
import { action, type Values } from '@/ai/a2ui/protocol'
import type { EditorLayout } from '@/ai/a2ui/editorLayout'
const props = defineProps<{ layout: EditorLayout; disabled: boolean; warning: string }>()
const emit = defineEmits<{ submit: [string]; dirty: [boolean]; page: [string[]] }>()
const values = ref<Values>({ ...(props.layout.initial ?? props.layout.surface.initial) })
const advanced = ref(false)
const picking = ref(false)
watch(
  [values, picking, () => props.disabled],
  ([v, pick, disabled], _, cleanup) => {
    if (props.layout.guide && !disabled) cleanup(props.layout.guide(v, pick, set))
  },
  { immediate: true }
)
const presentation = computed(() => props.layout.present(values.value))
const fields = computed(() => presentation.value.fields)
const cards = computed(() => presentation.value.cards)
const shown = ref<string[]>([])
function showPage(ids: string[]) {
  shown.value = ids
  emit('page', ids)
}
function set(key: string, value: string) {
  picking.value = false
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
      <template v-for="f in fields" :key="f.key">
        <label
          v-show="!f.advanced || advanced"
          class="min-w-0 text-xs text-muted space-y-1"
          :class="{ 'col-span-2': f.kind !== 'number' || f.range }"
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
        <button
          v-if="f.pick"
          type="button"
          class="col-span-2 text-xs text-primary text-left"
          :aria-pressed="picking"
          @click="picking = !picking"
        >
          {{ picking ? 'Click on the plan · Cancel pick' : f.pick }}
        </button>
        <input
          v-if="f.range && values[f.key] !== undefined && values[f.key] !== ''"
          class="col-span-2 w-full accent-primary"
          type="range"
          :aria-label="f.label + ' slider'"
          :min="f.range.min"
          :max="f.range.max"
          step="any"
          :value="values[f.key]"
          @input="set(f.key, String(Number(($event.target as HTMLInputElement).value).toFixed(3)))"
        />
      </template>
      <button
        v-if="fields.some((f) => f.advanced)"
        type="button"
        class="text-xs text-primary text-left col-span-2"
        :aria-expanded="advanced"
        @click="advanced = !advanced"
      >
        {{ advanced ? 'Hide dimensions' : 'Customize dimensions' }}
      </button>
    </fieldset>
    <p v-if="presentation.summary" class="text-xs font-medium text-primary">{{ presentation.summary }}</p>
    <p v-for="field in unavailable" :key="field.key" role="status" class="text-xs text-muted">
      No available options for {{ field.label }}.
    </p>
    <p v-if="presentation.problem" role="status" class="text-warning text-xs">{{ presentation.problem }}</p>
    <p v-if="warning" role="alert" class="text-warning text-xs">{{ warning }}</p>
    <div class="flex gap-2 justify-end">
      <UButton :disabled="disabled" color="neutral" variant="ghost" label="Cancel" @click="submit(true)" />
      <UButton
        :disabled="
          disabled || !!presentation.problem || !!unavailable.length || (!!cards && !shown.includes(cards.selected))
        "
        :label="layout.label"
        type="submit"
      />
    </div>
  </form>
</template>

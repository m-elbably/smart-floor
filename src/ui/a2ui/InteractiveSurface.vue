<script setup lang="ts">
import { computed, reactive, ref, nextTick } from 'vue'
import { action, type Surface, type Values } from '@/ai/a2ui/protocol'
import type { Layout, Field } from '@/ai/a2ui/layout'
const props = defineProps<{ surface: Surface; layout: Layout; disabled?: boolean; warning?: string }>()
const emit = defineEmits<{ submit: [raw: string]; dirty: [value: boolean] }>()
const form = ref<HTMLFormElement>()
const draft = reactive<Values>({ ...props.surface.initial })
const touched = reactive(new Set<string>())
const attempted = ref(false)
const shapes = computed(() => props.layout.groups.map(group => group.rectangle?.(draft)))
const errors = computed(() => {
  const result: Record<string, string> = {}
  for (const group of props.layout.groups)
    for (const f of group.fields) {
      const v = draft[f.key]
      if (v === undefined || String(v).trim() === '') {
        if (!f.optional || props.surface.initial[f.key] !== undefined) result[f.key] = 'Required'
      } else if (f.kind === 'number' && !Number.isFinite(v)) result[f.key] = 'Enter a number'
      else if (f.min !== undefined && Number(v) < f.min) result[f.key] = 'Minimum ' + f.min + ' ' + f.unit
      else {
        const issue = f.validate?.(v)
        if (issue) result[f.key] = issue
      }
    }
  return result
})
function change(f: Field, v: unknown) {
  touched.add(f.key)
  emit('dirty', true)
  if (v === '' || v == null) delete draft[f.key]
  else draft[f.key] = f.kind === 'number' ? Number(v) : (v as string | boolean)
  for (const [k, x] of Object.entries(props.layout.suggest?.(f.key, draft) ?? {}))
    if (!touched.has(k) && props.surface.initial[k] === undefined) draft[k] = x
}
async function submit(cancel = false) {
  if (props.disabled) return
  attempted.value = true
  if (!cancel && Object.keys(errors.value).length) {
    await nextTick()
    form.value?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus()
    return
  }
  const c = props.layout.catalog
  emit('submit', JSON.stringify(action(props.surface, cancel ? c.cancel : c.submit, cancel ? {} : draft)))
}
</script>
<template>
  <form
    ref="form"
    class="interactive rounded-xl border border-default bg-default shadow-xs overflow-hidden text-[13px]"
    novalidate
    @submit.prevent="submit()"
    @keydown.stop
  >
    <header class="flex gap-2 items-center px-3 py-2.5 border-b border-default bg-muted/50">
      <UIcon :name="layout.icon" class="text-primary size-4 shrink-0" />
      <strong class="font-semibold truncate">{{ layout.title }}</strong>
      <span class="ml-auto text-xs text-muted truncate">{{ layout.caption }}</span>
    </header>
    <fieldset :disabled="disabled" class="p-3 space-y-2.5 min-w-0">
      <div v-for="(group, index) in layout.groups" :key="group.fields[0].key">
        <p v-if="group.label" class="text-xs font-medium mb-1 text-muted">{{ group.label }}</p>
        <div class="fields grid gap-2" :class="{ 'grid-cols-2': group.fields.length === 2 }">
          <div v-for="f in group.fields" :key="f.key" class="min-w-0">
            <label class="block mb-1 text-xs font-medium" :for="surface.id + f.key">{{ f.label }}</label>
            <USelect
              v-if="f.kind === 'select'"
              :id="surface.id + f.key"
              :aria-label="f.label"
              size="sm"
              class="w-full"
              :items="f.options"
              :model-value="draft[f.key] as string"
              :placeholder="f.placeholder"
              :aria-invalid="attempted && !!errors[f.key]"
              @update:model-value="change(f, $event)"
            />
            <URadioGroup
              :id="surface.id + f.key"
              :aria-invalid="attempted && !!errors[f.key]"
              v-else-if="f.kind === 'radio'"
              :aria-label="f.label"
              :items="f.options"
              :model-value="draft[f.key] as string"
              @update:model-value="change(f, $event)"
            />
            <UCheckbox
              v-else-if="f.kind === 'checkbox'"
              :id="surface.id + f.key"
              :aria-label="f.label"
              :model-value="!!draft[f.key]"
              @update:model-value="change(f, $event)"
            />
            <UInput
              v-else
              :id="surface.id + f.key"
              class="w-full"
              size="sm"
              :aria-label="f.label"
              :type="f.kind"
              :step="f.kind === 'number' ? 'any' : undefined"
              :maxlength="160"
              :placeholder="f.placeholder"
              :model-value="String(draft[f.key] ?? '')"
              :aria-invalid="(attempted || touched.has(f.key)) && !!errors[f.key]"
              @update:model-value="change(f, $event)"
            >
              <template v-if="f.unit" #trailing
                ><span class="text-muted text-xs">{{ f.unit }}</span></template
              >
            </UInput>
            <p v-if="(attempted || touched.has(f.key)) && errors[f.key]" role="alert" class="text-xs text-error mt-1">
              {{ errors[f.key] }}
            </p>
          </div>
        </div>
        <div v-if="group.result" aria-live="polite" class="mt-2 flex items-center gap-1.5 text-xs font-medium text-primary">
          <svg
            v-if="shapes[index]"
            class="shape w-24 h-12 p-1.5 border border-default rounded-md mr-1"
            :viewBox="'0 0 ' + shapes[index]!.width + ' ' + shapes[index]!.length"
            aria-hidden="true"
          >
            <rect :width="shapes[index]!.width" :height="shapes[index]!.length"
              fill="currentColor" fill-opacity=".18" stroke="currentColor" vector-effect="non-scaling-stroke" />
          </svg>
          <UIcon name="i-lucide-ruler" class="size-3.5" />{{ group.result(draft) }}
        </div>
      </div>
      <p v-if="warning" role="alert" class="text-xs text-error">{{ warning }}</p>
      <div class="flex justify-between items-center pt-1">
        <UButton type="button" color="neutral" variant="ghost" label="Cancel" size="sm" @click="submit(true)" />
        <UButton type="submit" :label="layout.submit(draft)" trailing-icon="i-lucide-arrow-right" size="sm" />
      </div>
    </fieldset>
  </form>
</template>
<style scoped>
.shape {
  background-image: linear-gradient(to right, var(--ui-border) 1px, transparent 1px),
    linear-gradient(to bottom, var(--ui-border) 1px, transparent 1px);
  background-size: 8px 8px;
}
.interactive {
  container-type: inline-size;
}
@container (max-width: 245px) {
  .fields {
    grid-template-columns: 1fr;
  }
}
@media (max-height: 700px) {
  .interactive fieldset {
    padding-block: 8px;
  }
  .interactive fieldset > div:not(:last-child) {
    margin-bottom: 6px;
  }
  .interactive header {
    padding-block: 6px;
  }
}
</style>

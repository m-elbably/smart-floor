<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import type { Cards } from '@/ai/a2ui/editorLayout'
const props = defineProps<{ cards: Cards }>()
const emit = defineEmits<{ search: [string]; choose: [string]; page: [string[]] }>()
const category = ref('')
const page = ref(Math.max(0, Math.floor(props.cards.items.findIndex((i) => i.id === props.cards.selected) / 6)))
const list = computed(() => props.cards.items.filter((x) => !category.value || x.category === category.value))
const shown = computed(() => list.value.slice(page.value * 6, page.value * 6 + 6))
const images = reactive<Record<string, string>>({})
watch(
  [category, () => props.cards.query],
  () => {
    page.value = 0
  },
  { flush: 'sync' }
)
const retry = ref(0)
const ids = computed(() => shown.value.map((item) => item.id))
watch(ids, (values) => emit('page', values), { immediate: true, flush: 'sync' })
function showChoice() {
  category.value = ''
  page.value = Math.max(0, Math.floor(props.cards.items.findIndex((i) => i.id === props.cards.selected) / 6))
}

watch(
  [() => ids.value.join(','), () => props.cards.version, retry],
  (_, __, onCleanup) => {
    const pending = [...shown.value]
    let frame = 0
    function next() {
      const def = pending.shift()
      if (!def) return
      try {
        images[def.id] = def.image()
      } catch {
        images[def.id] = ''
      }
      frame = requestAnimationFrame(next)
    }
    frame = requestAnimationFrame(next)
    onCleanup(() => cancelAnimationFrame(frame))
  },
  { immediate: true }
)
</script>
<template>
  <section class="space-y-2">
    <div class="flex gap-1">
      <UInput
        class="min-w-0 flex-1"
        aria-label="Search catalog"
        placeholder="Search furniture"
        icon="i-lucide-search"
        v-if="cards.searchKey"
        :model-value="cards.query"
        :maxlength="160"
        @update:model-value="(q) => emit('search', String(q))"
      />
      <select
        v-model="category"
        aria-label="Category"
        class="text-xs max-w-28 rounded-md border border-default bg-default px-1"
      >
        <option value="">All categories</option>
        <option v-for="c in cards.categories" :key="c.id" :value="c.id">{{ c.label }}</option>
      </select>
    </div>
    <div class="grid grid-cols-2 gap-1.5" aria-label="Matching furniture">
      <button
        v-for="item in shown"
        :key="item.id"
        type="button"
        :aria-pressed="cards.selected === item.id"
        class="relative rounded-lg p-2 text-left border min-w-0 hover:border-primary focus-visible:outline-primary"
        :class="cards.selected === item.id ? 'border-primary bg-primary/5' : 'border-default'"
        @click="emit('choose', item.id)"
      >
        <UIcon
          v-if="cards.selected === item.id"
          name="i-lucide-circle-check"
          class="absolute right-1 top-1 text-primary"
        />
        <img
          v-if="images[item.id]"
          @error="images[item.id] = ''"
          :src="images[item.id]"
          alt=""
          class="mx-auto size-16 object-contain"
        />
        <span v-else class="block text-xs text-muted">Preview unavailable</span>
        <span class="block font-medium text-xs">{{ item.name }}</span>
        <span class="block text-[11px] text-muted">{{ item.category }} · {{ item.id }}</span>
        <span class="block text-[11px] tabular-nums">{{ item.details }}</span>
      </button>
    </div>
    <div class="flex flex-wrap gap-1">
      <UButton
        v-if="cards.selected && !ids.includes(cards.selected)"
        label="Show selection"
        size="xs"
        variant="ghost"
        @click="showChoice"
      />
      <UButton v-if="cards.selected" label="Clear selection" size="xs" variant="ghost" @click="emit('choose', '')" />
      <UButton
        v-if="shown.some((i) => images[i.id] === '')"
        label="Retry previews"
        size="xs"
        variant="ghost"
        @click="retry++"
      />
    </div>
    <p v-if="!shown.length" role="status" class="text-xs text-muted">No matches. Try a different name or category.</p>
    <div v-if="list.length > 6" class="flex justify-between items-center text-xs">
      <UButton label="Previous" size="xs" variant="ghost" :disabled="!page" @click="page--" />
      {{ page + 1 }} / {{ Math.ceil(list.length / 6) }}
      <UButton label="Next" size="xs" variant="ghost" :disabled="(page + 1) * 6 >= list.length" @click="page++" />
    </div>
  </section>
</template>

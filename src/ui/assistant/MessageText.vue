<script setup lang="ts">
defineProps<{ body: string }>()
</script>
<template>
  <div class="space-y-1">
    <template v-for="(block, i) in body.split('```')" :key="i">
      <pre v-if="i % 2" class="rounded-md bg-muted p-2 overflow-x-auto text-xs">{{ block }}</pre>
      <p v-for="(line, n) in i % 2 ? [] : block.split('\n')" :key="n" :class="/^[-*] /.test(line) && 'ml-5 list-disc list-item'">
        <template v-for="(piece, j) in line.replace(/^[-*] /, '').split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/)" :key="j">
          <strong v-if="j % 2 && piece.startsWith('**')">{{ piece.slice(2, -2) }}</strong>
          <code v-else-if="j % 2 && piece.startsWith('`')" class="bg-muted px-1 rounded">{{ piece.slice(1, -1) }}</code>
          <em v-else-if="j % 2">{{ piece.slice(1, -1) }}</em>
          <template v-else>{{ piece }}</template>
        </template>
      </p>
    </template>
  </div>
</template>

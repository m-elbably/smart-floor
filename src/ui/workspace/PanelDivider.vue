<script setup lang="ts">
import { resize } from './workspace'
const props = defineProps<{ side: 'left' | 'right'; size: number }>()
let start = 0
const delta = (x: number) => props.size + x * (props.side === 'left' ? 1 : -1)
function begin(e: PointerEvent) {
  start = e.clientX
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return
  resize(props.side, delta(e.clientX - start))
  start = e.clientX
}
</script>
<template>
  <div
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="'Resize ' + side + ' panel'"
    :aria-valuemin="side === 'left' ? 200 : 300"
    :aria-valuemax="side === 'left' ? 360 : 480"
    :aria-valuenow="size"
    class="absolute top-0 h-full w-1.5 cursor-col-resize z-20 touch-none hover:bg-primary/40 focus-visible:bg-primary active:bg-primary"
    :class="side === 'left' ? '-right-1' : '-left-1'"
    @pointerdown.prevent="begin"
    @pointermove="move"
    @keydown.left.prevent="resize(side, delta(-12))"
    @keydown.right.prevent="resize(side, delta(12))"
    @dblclick="resize(side, side === 'left' ? 240 : 352)"
  />
</template>

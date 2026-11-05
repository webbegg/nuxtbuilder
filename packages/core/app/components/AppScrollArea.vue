<script setup lang="ts">
// A scroll container without the system scrollbar: a Reka UI ScrollArea whose thin scrollbar
// shows only while the content scrolls. Put the size (height or max height) on the component;
// the viewport inherits the max height. `viewport` is the scrolling element, for `scrollTo` or a
// ResizeObserver.
import { ScrollAreaRoot, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport } from 'reka-ui'

defineProps<{
  /** Classes for the scrolling element, such as its padding. */
  viewportClass?: string
}>()

const root = ref<{ viewport?: HTMLElement }>()
defineExpose({ viewport: computed(() => root.value?.viewport) })
</script>

<template>
  <ScrollAreaRoot
    ref="root"
    type="scroll"
    class="relative overflow-hidden"
  >
    <ScrollAreaViewport
      class="size-full max-h-[inherit]"
      :class="viewportClass"
    >
      <slot />
    </ScrollAreaViewport>
    <ScrollAreaScrollbar
      orientation="vertical"
      class="flex w-1.5 touch-none p-px select-none"
    >
      <ScrollAreaThumb class="relative flex-1 rounded-full bg-accented" />
    </ScrollAreaScrollbar>
  </ScrollAreaRoot>
</template>

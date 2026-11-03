<script setup lang="ts">
// The @ menu of a linked chat's prompt: the files and folders of its folder that match what
// follows the @, best first, with the highlighted one marked. The page moves the highlight with
// the arrow keys; a click picks an entry (from cclient's `MentionMenu.vue`).
import type { MentionEntry } from '../../mentions'

const props = defineProps<{
  entries: MentionEntry[]
  active: number
}>()

const emit = defineEmits<{ choose: [entry: MentionEntry], hover: [index: number] }>()

const list = ref<HTMLElement>()

const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const parent = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0))

// Keeps the highlighted entry in view as the arrow keys move it.
watch(
  () => props.active,
  index => nextTick(() => list.value?.children[index]?.scrollIntoView({ block: 'nearest' }))
)
</script>

<template>
  <ul
    ref="list"
    role="listbox"
    aria-label="Files in the linked folder"
    class="max-h-64 overflow-y-auto rounded-md p-1 ring ring-default bg-default"
    data-test="ai-chat-mentions"
  >
    <li
      v-for="(entry, index) in entries"
      :key="entry.path"
      role="option"
      :aria-selected="index === active"
      class="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-sm"
      :class="index === active ? 'bg-elevated text-highlighted' : 'text-default'"
      data-test="ai-chat-mention"
      @mousedown.prevent="emit('choose', entry)"
      @mousemove="emit('hover', index)"
    >
      <UIcon
        :name="entry.kind === 'directory' ? 'i-lucide-folder' : 'i-lucide-file'"
        class="size-4 shrink-0 text-muted"
      />
      <span class="whitespace-nowrap">{{ name(entry.path) }}</span>
      <span class="truncate text-xs text-dimmed">{{ parent(entry.path) }}</span>
    </li>
  </ul>
</template>

<script setup lang="ts">
// The @ menu of a linked chat's prompt: a popover over the prompt with the files and folders of
// its folder that match what follows the @, best first, with the highlighted one marked. The
// prompt keeps the focus: the page moves the highlight with the arrow keys and picks with
// Enter or Tab (`mention-menu.ts`); a click picks an entry (from cclient's `MentionMenu.vue`).
import type { MentionEntry } from '../../mentions'

const props = defineProps<{
  entries: MentionEntry[]
  active: number
  /** The element the menu opens over: the prompt. */
  anchor?: HTMLElement
}>()

const emit = defineEmits<{ choose: [entry: MentionEntry], hover: [index: number] }>()

const list = ref<HTMLElement>()

const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const parent = (path: string) => path.slice(0, Math.max(path.lastIndexOf('/'), 0))

// The prompt keeps the focus while the menu opens and closes.
const keepFocus = (event: Event) => event.preventDefault()

// Keeps the highlighted entry in view as the arrow keys move it.
watch(
  () => props.active,
  index => nextTick(() => list.value?.children[index]?.scrollIntoView({ block: 'nearest' }))
)
</script>

<template>
  <UPopover
    :open="entries.length > 0"
    :dismissible="false"
    :reference="anchor"
    :content="{ side: 'top', align: 'start', sideOffset: 8, onOpenAutoFocus: keepFocus, onCloseAutoFocus: keepFocus }"
    :ui="{ content: 'w-(--reka-popper-anchor-width) max-w-xl p-1' }"
  >
    <template #content>
      <div
        ref="list"
        role="listbox"
        aria-label="Files in the linked folder"
        class="flex max-h-64 flex-col overflow-y-auto"
        data-test="ai-chat-mentions"
      >
        <UButton
          v-for="(entry, index) in entries"
          :key="entry.path"
          role="option"
          :aria-selected="index === active"
          tabindex="-1"
          color="neutral"
          :variant="index === active ? 'soft' : 'ghost'"
          size="sm"
          :icon="entry.kind === 'directory' ? 'i-lucide-folder' : 'i-lucide-file'"
          :label="name(entry.path)"
          class="shrink-0"
          :ui="{ label: 'shrink-0' }"
          data-test="ai-chat-mention"
          @mousedown.prevent="emit('choose', entry)"
          @mousemove="emit('hover', index)"
        >
          <template #trailing>
            <span class="truncate text-xs text-dimmed">{{ parent(entry.path) }}</span>
          </template>
        </UButton>
      </div>
    </template>
  </UPopover>
</template>

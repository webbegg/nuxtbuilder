<script setup lang="ts">
// The chat header's folder control: the linked folder's name (its full path on hover), or a
// button to link one. A new chat has no folder.
import { folderName, type ChatLink } from '../../linking'

defineProps<{ link?: ChatLink, disabled?: boolean }>()
const emit = defineEmits<{ link: [] }>()
</script>

<template>
  <UTooltip
    :text="link ? `${link.folder} (click to link another folder)` : 'Let Claude work in a folder of yours'"
  >
    <UButton
      :label="link ? folderName(link.folder) : 'Link a folder'"
      :icon="link ? 'i-lucide-folder-open' : 'i-lucide-folder-plus'"
      color="neutral"
      variant="ghost"
      :disabled="disabled"
      :aria-label="link ? `Linked folder: ${link.folder}` : 'Link a folder'"
      data-test="ai-chat-folder"
      @click="emit('link')"
    />
  </UTooltip>
</template>

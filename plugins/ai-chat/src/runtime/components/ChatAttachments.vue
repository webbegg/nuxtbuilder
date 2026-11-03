<script setup lang="ts">
// The images attached to the message being written, as removable thumbnails, and why the
// last files that couldn't be attached weren't.
import type { AttachedImage } from '../../attachments'

defineProps<{
  images: AttachedImage[]
  errors: string[]
}>()

const emit = defineEmits<{ remove: [id: number] }>()
</script>

<template>
  <div
    class="flex flex-col gap-2"
    data-test="ai-chat-attachments"
  >
    <div
      v-if="images.length > 0"
      class="flex flex-wrap gap-2"
    >
      <div
        v-for="image in images"
        :key="image.id"
        class="relative"
        :title="image.name"
      >
        <img
          :src="image.url"
          :alt="image.name"
          class="size-16 rounded-md object-cover ring ring-default"
        >
        <UButton
          icon="i-lucide-x"
          size="xs"
          color="neutral"
          variant="solid"
          :aria-label="`Remove ${image.name}`"
          class="absolute -end-1.5 -top-1.5 rounded-full"
          @click="emit('remove', image.id)"
        />
      </div>
    </div>

    <UAlert
      v-if="errors.length > 0"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="errors.length === 1 ? 'A file was not attached' : 'Some files were not attached'"
      data-test="ai-chat-attachment-errors"
    >
      <template #description>
        <ul>
          <li
            v-for="(text, index) in errors"
            :key="index"
          >
            {{ text }}
          </li>
        </ul>
      </template>
    </UAlert>
  </div>
</template>

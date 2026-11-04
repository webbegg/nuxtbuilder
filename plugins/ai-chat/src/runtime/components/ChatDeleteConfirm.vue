<script setup lang="ts">
// Asks before a chat is deleted when deleting it loses work (`deleteConfirmation`): a chat in
// its own worktree takes the worktree's uncommitted changes with it. Presentational: the page
// deletes the chat on `confirm`.
import type { DeleteConfirmation } from '../../history'

defineProps<{
  /** What to ask; the dialog is open while it is set. */
  confirmation?: DeleteConfirmation
}>()

const emit = defineEmits<{
  /** The user confirms the deletion. */
  confirm: []
  /** The user keeps the chat. */
  cancel: []
}>()
</script>

<template>
  <UModal
    :open="confirmation !== undefined"
    :title="confirmation?.title"
    :description="confirmation?.description"
    data-test="ai-chat-delete-confirm"
    @update:open="open => open || emit('cancel')"
  >
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          label="Keep the chat"
          color="neutral"
          variant="ghost"
          @click="emit('cancel')"
        />
        <UButton
          label="Delete the chat"
          color="error"
          icon="i-lucide-trash-2"
          data-test="ai-chat-delete-confirm-button"
          @click="emit('confirm')"
        />
      </div>
    </template>
  </UModal>
</template>

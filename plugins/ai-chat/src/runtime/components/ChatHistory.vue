<script setup lang="ts">
// The chat page's history controls: start a new chat, and a slideover listing the saved
// chats, most recently active first, to reopen or delete one. Presentational: the page
// loads the chats and acts on the events.
import type { ChatSummary } from '../../history'

defineProps<{
  /** The saved chats, most recently active first. */
  chats: ChatSummary[]
  /** The id of the chat the page shows. */
  current: string
}>()

const emit = defineEmits<{
  /** The user wants a new, empty chat. */
  new: []
  /** The user picked a saved chat to reopen. */
  open: [chatId: string]
  /** The user deletes a saved chat. */
  delete: [chatId: string]
}>()

const listOpen = ref(false)

function choose(chatId: string): void {
  listOpen.value = false
  emit('open', chatId)
}

const when = (at: number): string =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <div class="flex items-center gap-1">
    <UButton
      icon="i-lucide-square-pen"
      label="New chat"
      color="neutral"
      variant="ghost"
      data-test="ai-chat-new"
      @click="emit('new')"
    />

    <USlideover
      v-model:open="listOpen"
      title="Chats"
      description="Saved on this device, most recent first."
    >
      <UButton
        icon="i-lucide-history"
        label="Chats"
        color="neutral"
        variant="ghost"
        data-test="ai-chat-history"
      />

      <template #body>
        <UEmpty
          v-if="chats.length === 0"
          icon="i-lucide-message-circle"
          title="No saved chats yet"
          description="A chat is saved once you send its first message."
        />

        <ul
          v-else
          class="flex flex-col gap-1"
          data-test="ai-chat-history-list"
        >
          <li
            v-for="chat in chats"
            :key="chat.id"
            class="flex items-center gap-1"
          >
            <UButton
              color="neutral"
              :variant="chat.id === current ? 'soft' : 'ghost'"
              class="min-w-0 flex-1 flex-col items-start gap-0"
              @click="choose(chat.id)"
            >
              <span class="w-full truncate text-start">{{ chat.title }}</span>
              <span class="text-xs text-muted">{{ when(chat.updatedAt) }}</span>
            </UButton>
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              :aria-label="`Delete the chat ${chat.title}`"
              @click="emit('delete', chat.id)"
            />
          </li>
        </ul>
      </template>
    </USlideover>
  </div>
</template>

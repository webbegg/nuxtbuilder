<script setup lang="ts">
// Added at /ai-chat by `ctx.addPage` in module.ts. The chat signs in with the user's own
// Anthropic API key: without one, the page asks for it and links to Settings → General.
// With one, it shows a new, unlinked chat: each message runs a turn in the main module,
// whose events stream back on the push channel.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { loadApiKeyState, type ApiKeyState } from '../../api-key'
import { CHAT_CHANNELS, newChatId, type ChatPush, type SendRequest } from '../../chat'
import { createConversation, type Turn } from '../../conversation'
import { finalReplyText } from '../../reply'
import ChatCopyButton from '../components/ChatCopyButton.vue'
import ChatMarkdown from '../components/ChatMarkdown.vue'
import ChatWorking from '../components/ChatWorking.vue'

const desktop = useDesktop()
const state = ref<ApiKeyState>()
const error = ref<string>()

const chatId = newChatId()
const conversation = createConversation(reactive<Turn[]>([]))
const messages = computed(() => conversation.messages())
const status = computed(() => conversation.status())
const input = ref('')
// When the running turn was sent, for the working indicator's elapsed time.
const turnStartedAt = ref(Date.now())

/** Whether `id` is the reply of the running turn. */
const isRunningReply = (id: string) => status.value !== 'ready' && messages.value.at(-1)?.id === id

let unsubscribe: (() => void) | undefined

onMounted(async () => {
  // Every chat's events arrive on one channel: keep this chat's only.
  unsubscribe = desktop?.onPush(CHAT_CHANNELS.event, (data) => {
    const push = data as ChatPush
    if (push.chatId === chatId) conversation.apply(push.event)
  })
  try {
    state.value = await loadApiKeyState(desktop && (channel => desktop.invoke(channel)))
  } catch (cause) {
    error.value = errorMessage(cause)
  }
})

onBeforeUnmount(() => unsubscribe?.())

async function send(): Promise<void> {
  const prompt = input.value.trim()
  if (!desktop || prompt === '' || status.value !== 'ready') return
  input.value = ''
  turnStartedAt.value = Date.now()
  conversation.send(prompt)
  try {
    // Resolves once the turn has ended; its events arrive meanwhile.
    await desktop.invoke(CHAT_CHANNELS.send, { chatId, prompt } satisfies SendRequest)
  } catch (cause) {
    // The message was refused before the turn started: end it here.
    conversation.apply({ type: 'error', text: errorMessage(cause) })
    conversation.apply({ type: 'turn-end', at: Date.now(), status: 'error' })
  }
}

async function stop(): Promise<void> {
  await desktop?.invoke(CHAT_CHANNELS.stop, chatId)
}
</script>

<template>
  <UDashboardPanel id="ai-chat">
    <template #header>
      <AppNavbar title="Chat" />
    </template>

    <template #body>
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="Cannot read the API key settings"
        :description="error"
      />

      <UEmpty
        v-else-if="state === 'missing'"
        icon="i-lucide-key-round"
        title="Add your Anthropic API key"
        description="The chat talks to Claude with your own Anthropic API key. Add it in Settings to start chatting."
        :actions="[{ label: 'Open Settings', icon: 'i-lucide-settings', to: '/settings/general' }]"
        data-test="ai-chat-needs-key"
      />

      <UEmpty
        v-else-if="state === 'unavailable'"
        icon="i-lucide-monitor"
        title="Open the desktop app to chat"
        description="The chat runs in the desktop app only."
      />

      <UContainer
        v-else-if="state === 'set'"
        class="flex flex-1 flex-col"
        data-test="ai-chat-ready"
      >
        <UChatMessages
          v-if="messages.length > 0"
          :messages="messages"
          :status="status"
          should-auto-scroll
          :assistant="{ side: 'left', variant: 'naked' }"
          :user="{ side: 'right', variant: 'soft' }"
        >
          <!-- The user's text as is; the reply as markdown, thinking and errors. -->
          <template #content="{ message }">
            <template
              v-for="(part, index) in message.parts"
              :key="`${message.id}-${index}`"
            >
              <p
                v-if="part.type === 'text' && message.role === 'user'"
                class="whitespace-pre-wrap"
              >
                {{ part.text }}
              </p>
              <ChatMarkdown
                v-else-if="part.type === 'text'"
                :text="part.text"
                :streaming="part.state === 'streaming'"
              />
              <UChatReasoning
                v-else-if="part.type === 'reasoning'"
                :text="part.text"
                :streaming="part.state === 'streaming'"
                data-test="ai-chat-thinking"
              >
                <ChatMarkdown
                  :text="part.text"
                  :streaming="part.state === 'streaming'"
                />
              </UChatReasoning>
              <UAlert
                v-else-if="part.type === 'data-error'"
                color="error"
                variant="subtle"
                icon="i-lucide-circle-alert"
                title="The reply failed"
                :description="String(part.data)"
              />
            </template>
            <ChatWorking
              v-if="isRunningReply(message.id)"
              :started-at="turnStartedAt"
              class="mt-2"
            />
          </template>

          <!-- Before the reply's first part. -->
          <template #indicator>
            <ChatWorking :started-at="turnStartedAt" />
          </template>

          <!-- Copy the final reply once its turn has ended. -->
          <template #actions="{ message }">
            <ChatCopyButton
              v-if="message.role === 'assistant' && !isRunningReply(message.id) && finalReplyText(message)"
              :text="finalReplyText(message)!"
              label="Copy reply"
            />
          </template>
        </UChatMessages>

        <UEmpty
          v-else
          icon="i-lucide-message-circle"
          title="Chat with Claude"
          description="This chat has no tools and no folder: Claude only reads what you write."
          class="flex-1"
        />
      </UContainer>
    </template>

    <template
      v-if="state === 'set'"
      #footer
    >
      <UContainer class="pb-4">
        <UChatPrompt
          v-model="input"
          placeholder="Message Claude"
          autofocus
          data-test="ai-chat-prompt"
          @submit="send"
        >
          <template #footer>
            <span class="text-xs text-dimmed">Enter to send, Shift+Enter for a new line</span>
            <UChatPromptSubmit
              :status="status"
              :disabled="input.trim() === ''"
              class="ms-auto"
              @stop="stop"
            />
          </template>
        </UChatPrompt>
      </UContainer>
    </template>
  </UDashboardPanel>
</template>

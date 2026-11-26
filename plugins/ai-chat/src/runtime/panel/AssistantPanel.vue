<script setup lang="ts">
// Claude in the shell's assistant panel (`ctx.addAssistantPanel` in module.ts), beside every
// page: a compact chat with no folder, whose only tools are the app's actions. Its chats are the chat page's (they share
// `shared-chats.ts`), and they are saved like any other: Expand opens the shown one on the chat
// page, even mid-reply, and the panel starts a new one. The model and effort are the ones last
// picked on the chat page, read at each message. Each message carries what the user is looking
// at (core's `useViewContext`): the chip above the prompt names it, shows the exact text sent,
// and turns it off.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { loadApiKeyState, type ApiKeyState } from '../../api-key'
import { APPROVAL_CHANNELS, type ApprovalDecision, type QuestionAnswer } from '../../approval'
import { CHANGES_CHANNELS, type DiffRequest } from '../../changes'
import { CHAT_CHANNELS, newChatId, type SendRequest } from '../../chat'
import type { Turn } from '../../conversation'
import { MODEL_CHANNELS, type ModelSettings } from '../../models'
import type { CardReply } from '../../question-card'
import ChatMessages from '../components/ChatMessages.vue'
import { sharedChats } from '../shared-chats'
import { sharedPageName } from '../../view-context'

const desktop = useDesktop()
const panel = useAssistantPanel()
const viewContext = useViewContext()
const route = useRoute()

// Whether messages carry the page's context: on unless the user turned it off, which is kept.
const SHARE_KEY = 'nuxtbuilder-ai-chat-share-page'
const sharing = useState('ai-chat-panel-share-context', () =>
  import.meta.client ? localStorage.getItem(SHARE_KEY) !== 'off' : true
)
watch(sharing, (on) => {
  if (import.meta.client) localStorage.setItem(SHARE_KEY, on ? 'on' : 'off')
})
const sharedName = computed(() => sharedPageName(viewContext.title.value, route.path))
// The text a message would send now, read when the user opens the chip and as the page changes.
const preview = ref('')
const previewOpen = ref(false)
function showPreview(open: boolean): void {
  previewOpen.value = open
  if (open) preview.value = viewContext.text()
}
watch(() => route.fullPath, () => {
  if (previewOpen.value) void nextTick(() => (preview.value = viewContext.text()))
})

const state = ref<ApiKeyState>()
// The chat runs with the API key or, when none is set, with the user's Claude Code login.
const ready = computed(() => state.value === 'set' || state.value === 'missing')
const error = ref<string>()
const loading = useDelayedLoading(() => state.value === undefined && error.value === undefined)

// Shared with the chat page: the counter moves when a chat closes, the history's when a chat starts here.
const chatsRevision = useState('ai-chat-open-chats', () => 0)
const historyRevision = useState('ai-chat-history', () => 0)
const chats = sharedChats({
  wrap: turns => reactive(turns) as Turn[],
  changed: () => chatsRevision.value++
})
const chatId = ref(newChatId())
const conversation = computed(() => {
  void chatsRevision.value
  return chats.open(chatId.value)
})
const messages = computed(() => conversation.value.messages())
const status = computed(() => conversation.value.status())
const turnStartedAt = computed(() => conversation.value.runningSince() ?? Date.now())
const input = ref('')

let release: (() => void) | undefined

async function start(): Promise<void> {
  error.value = undefined
  try {
    release ??= chats.retain()
    state.value = await loadApiKeyState(desktop && (channel => desktop.invoke(channel)))
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

onMounted(start)
onBeforeUnmount(() => release?.())

// The page deleted the chat shown here: start a new one.
watch(chatsRevision, () => {
  if (!chats.isOpen(chatId.value)) newChat()
})

/** The model and effort last picked on the chat page; none (the defaults) when they cannot be read. */
async function savedSettings(): Promise<ModelSettings | undefined> {
  try {
    return (await desktop?.invoke(MODEL_CHANNELS.settings)) as ModelSettings | undefined
  } catch {
    return undefined
  }
}

async function send(): Promise<void> {
  const prompt = input.value.trim()
  if (!desktop || prompt === '' || status.value !== 'ready') return
  input.value = ''
  await sendPrompt(prompt)
}

/** A card's button: sends its label as the user's message, leaving the draft alone. */
async function reply(text: string): Promise<void> {
  if (!desktop || status.value !== 'ready') return
  await sendPrompt(text)
}

async function sendPrompt(prompt: string): Promise<void> {
  if (!desktop) return
  const id = chatId.value
  const chat = chats.open(id)
  // The page as it is now; the message names it, and the chat keeps the name.
  const page = sharing.value ? { text: viewContext.text(), name: sharedName.value } : undefined
  chat.send(prompt, [], Date.now(), page?.name)
  try {
    // Resolves once the turn has ended; its events arrive meanwhile.
    const request: SendRequest = { chatId: id, prompt, images: [] }
    const settings = await savedSettings()
    if (settings) request.settings = settings
    if (page) Object.assign(request, { context: page.text, contextName: page.name })
    await desktop.invoke(CHAT_CHANNELS.send, request)
  } catch (cause) {
    // The message was refused before the turn started: end it here.
    chat.apply({ type: 'error', text: errorMessage(cause) })
    chat.apply({ type: 'turn-end', at: Date.now(), status: 'error' })
  }
  // Saved once its turn started: the page's history lists it.
  historyRevision.value++
}

async function stop(): Promise<void> {
  await desktop?.invoke(CHAT_CHANNELS.stop, chatId.value)
}

function newChat(): void {
  chatId.value = newChatId()
}

/**
 * Shows the chat on the chat page, where it can be linked to a folder, then hides the panel and
 * starts a new chat here. A navigation that does not happen leaves the panel as it was.
 */
async function expand(): Promise<void> {
  const started = messages.value.length > 0
  const failure = await navigateTo({ path: '/ai-chat', query: started ? { chat: chatId.value } : {} })
  if (failure) return
  panel.close()
  if (started) newChat()
}

// The approval cards of the app's actions that change something (and of a chat expanded and linked).
async function decide(requestId: string, allow: boolean): Promise<void> {
  const decision: ApprovalDecision = { chatId: chatId.value, requestId, allow }
  await desktop?.invoke(APPROVAL_CHANNELS.approve, decision)
}

async function answer(requestId: string, replies: CardReply[]): Promise<void> {
  const reply: QuestionAnswer = { chatId: chatId.value, requestId, replies }
  await desktop?.invoke(APPROVAL_CHANNELS.answer, reply)
}

async function loadDiff(from: string, to: string, path?: string): Promise<string> {
  if (!desktop) return ''
  const request: DiffRequest = { chatId: chatId.value, from, to }
  if (path !== undefined) request.path = path
  return (await desktop.invoke(CHANGES_CHANNELS.diff, request)) as string
}

// Typing goes to the prompt as soon as the panel shows.
const prompt = ref<{ textareaRef?: HTMLTextAreaElement | null }>()
watch(panel.isOpen, (open) => {
  if (open) void nextTick(() => prompt.value?.textareaRef?.focus())
})
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col"
    data-test="ai-chat-panel"
  >
    <UAlert
      v-if="error"
      class="m-3"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Cannot start the chat"
      :description="error"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: start }]"
    />

    <UEmpty
      v-else-if="state === 'unavailable'"
      class="flex-1"
      icon="i-lucide-monitor"
      title="Open the desktop app to chat"
      description="The chat runs in the desktop app only."
    />

    <div
      v-else-if="!ready && loading"
      class="flex flex-1 flex-col gap-2 p-4"
      aria-busy="true"
    >
      <span class="sr-only">Loading the chat…</span>
      <USkeleton class="h-4 w-40" />
      <USkeleton class="h-3 w-56" />
    </div>

    <template v-else-if="ready">
      <div class="flex shrink-0 items-center gap-1 px-2 py-1.5">
        <UButton
          icon="i-lucide-square-pen"
          label="New chat"
          color="neutral"
          variant="ghost"
          size="xs"
          :disabled="messages.length === 0"
          data-test="ai-chat-panel-new"
          @click="newChat"
        />
        <UButton
          icon="i-lucide-maximize-2"
          label="Expand"
          color="neutral"
          variant="ghost"
          size="xs"
          class="ms-auto"
          data-test="ai-chat-panel-expand"
          @click="expand"
        />
      </div>

      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-3">
        <ChatMessages
          v-if="messages.length > 0"
          :messages="messages"
          :status="status"
          :turn-started-at="turnStartedAt"
          :decide="decide"
          :answer="answer"
          :load-diff="loadDiff"
          :reply="reply"
        />
        <UEmpty
          v-else
          class="flex-1"
          variant="naked"
          icon="i-lucide-sparkles"
          title="Ask Claude"
          description="A chat beside every page, using the app's actions, asking before any change. Expand opens it on the chat page."
        />
      </div>

      <div class="shrink-0 p-3 pt-1">
        <UPopover @update:open="showPreview">
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            :icon="sharing ? 'i-lucide-eye' : 'i-lucide-eye-off'"
            :label="sharing ? `Sees: ${sharedName}` : 'Not sharing this page'"
            class="mb-1 max-w-full"
            :ui="{ label: 'truncate' }"
            data-test="ai-chat-panel-context"
          />
          <template #content>
            <div class="flex w-80 max-w-[90vw] flex-col gap-2 p-3">
              <p class="text-xs text-muted">
                Sent with each message, so Claude knows what you see:
              </p>
              <pre
                class="max-h-64 overflow-auto rounded-md bg-elevated p-2 text-xs whitespace-pre-wrap"
                data-test="ai-chat-panel-context-text"
              >{{ preview }}</pre>
              <USwitch
                v-model="sharing"
                size="sm"
                label="Share this page with Claude"
                data-test="ai-chat-panel-context-switch"
              />
            </div>
          </template>
        </UPopover>
        <UChatPrompt
          ref="prompt"
          v-model="input"
          placeholder="Ask Claude"
          variant="subtle"
          :rows="1"
          data-test="ai-chat-panel-prompt"
          @submit="send"
        >
          <UChatPromptSubmit
            :status="status"
            :disabled="input.trim() === ''"
            @stop="stop"
          />
        </UChatPrompt>
      </div>
    </template>
  </div>
</template>

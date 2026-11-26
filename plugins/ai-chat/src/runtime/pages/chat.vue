<script setup lang="ts">
// Added at /ai-chat by `ctx.addPage` in module.ts. The chat signs in with the user's own
// Anthropic API key, set in Settings → General, or without one with their Claude Code login.
// It shows a new, unlinked chat: each message runs a turn in the main module,
// whose events stream back on the push channel. Every chat is saved: the history controls
// reopen or delete a saved chat, or start a new one. A chat can be linked to a folder of the
// user's: it then works there with Claude Code's tools, asking before each action its access
// mode doesn't allow, on approval and question cards. In a linked chat, typing @ offers the
// folder's files, and files dropped from the folder become @ references. A linked git
// repository shows its branch, which the user can switch or create, and the chat can work in
// a worktree of its own.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { loadApiKeyState, type ApiKeyState } from '../../api-key'
import { CHAT_CHANNELS, newChatId, type ChatPush, type SendRequest } from '../../chat'
import type { ApprovalData, ChangesData, FoldData, QuestionData, ToolsData, Turn } from '../../conversation'
import { HISTORY_CHANNELS, createChatDeleter, type ChatSummary, type SavedChat } from '../../history'
import { createOpenChats } from '../../open-chats'
import ChatHistory from '../components/ChatHistory.vue'
import { finalReplyText, sentText } from '../../reply'
import ChatCopyButton from '../components/ChatCopyButton.vue'
import ChatMarkdown from '../components/ChatMarkdown.vue'
import ChatWorking from '../components/ChatWorking.vue'
import { createAttachments, IMAGE_TYPES, type AttachmentsState } from '../../attachments'
import { browserImageReader } from '../image-reader'
import ChatAttachments from '../components/ChatAttachments.vue'
import { MODEL_CHANNELS, type ModelEntry, type ModelSettings } from '../../models'
import ModelPicker from '../components/ModelPicker.vue'
import type { AccessMode } from '../../access'
import { LINK_CHANNELS, type AccessRequest, type ChatLink } from '../../linking'
import { APPROVAL_CHANNELS, type ApprovalDecision, type QuestionAnswer } from '../../approval'
import type { CardReply } from '../../question-card'
import ChatFolder from '../components/ChatFolder.vue'
import AccessPicker from '../components/AccessPicker.vue'
import ApprovalCard from '../components/ApprovalCard.vue'
import QuestionCard from '../components/QuestionCard.vue'
import {
  WORKSPACE_CHANNELS,
  branchModeOf,
  workingFolderOf,
  type BranchList,
  type BranchMode,
  type BranchRequest,
  type ModeRequest
} from '../../workspace'
import BranchMenu from '../components/BranchMenu.vue'
import BranchModePicker from '../components/BranchModePicker.vue'
import { folderName } from '../../linking'
import { createMentionMenu, type MentionMenuState } from '../../mention-menu'
import {
  insertReferences,
  MENTION_CHANNELS,
  type DescribeDroppedRequest,
  type DroppedEntries,
  type MentionEntry,
  type PromptEdit,
  type SearchEntriesRequest
} from '../../mentions'
import ChatMentionMenu from '../components/ChatMentionMenu.vue'
import ChatToolGroup from '../components/ChatToolGroup.vue'
import ChatWorkFold from '../components/ChatWorkFold.vue'
import { CHANGES_CHANNELS, type DiffRequest } from '../../changes'
import ChangedFiles from '../components/ChangedFiles.vue'

const desktop = useDesktop()
const state = ref<ApiKeyState>()
// The chat runs with the API key or, when none is set, with the user's Claude Code login.
const ready = computed(() => state.value === 'set' || state.value === 'missing')
const error = ref<string>()
// Until the API key settings are read: a placeholder once that takes a moment, not a blank page.
const loading = useDelayedLoading(() => state.value === undefined && error.value === undefined)

const toast = useToast()
const notify = useNotify()
const confirm = useConfirm()

// Each open chat keeps its own conversation: a chat that is still replying keeps streaming
// while another one is shown.
const openChats = createOpenChats(turns => reactive(turns) as Turn[])
const chatId = ref(newChatId())
const conversation = computed(() => openChats.open(chatId.value))
const messages = computed(() => conversation.value.messages())
const status = computed(() => conversation.value.status())
const input = ref('')
// The images attached to the next message: picked, pasted or dropped.
const attachments = createAttachments(
  browserImageReader,
  reactive<AttachmentsState>({ images: [], errors: [] })
)
const fileInput = ref<HTMLInputElement>()
const canSend = computed(() => input.value.trim() !== '' || attachments.images.length > 0)
// When the open chat's running turn started, for the working indicator's elapsed time.
const turnStartedAt = computed(() => conversation.value.runningSince() ?? Date.now())

/** Whether `id` is the reply of the running turn. */
const isRunningReply = (id: string) => status.value !== 'ready' && messages.value.at(-1)?.id === id

const chats = ref<ChatSummary[]>([])

// The folder and access mode of each linked chat, by chat id; a chat not listed is unlinked.
const links = ref<Record<string, ChatLink>>({})
const link = computed(() => links.value[chatId.value])

// The branches of each linked chat's folder, by chat id; `null` when it is no git repository.
const branchLists = ref<Record<string, BranchList | null>>({})
const branchList = computed(() => branchLists.value[chatId.value])
// A branch change or a new worktree is on its way.
const branchBusy = ref(false)

// The model and effort the user picked, saved by the main module across restarts.
const models = ref<ModelEntry[]>([])
const settings = ref<ModelSettings>()
const modelsError = ref<string>()

async function loadModels(): Promise<void> {
  if (!desktop) return
  try {
    models.value = (await desktop.invoke(MODEL_CHANNELS.list)) as ModelEntry[]
    settings.value = (await desktop.invoke(MODEL_CHANNELS.settings)) as ModelSettings
  } catch (cause) {
    modelsError.value = errorMessage(cause)
  }
}

async function pick(next: ModelSettings): Promise<void> {
  settings.value = next
  modelsError.value = undefined
  try {
    await desktop?.invoke(MODEL_CHANNELS.setSettings, { ...next })
  } catch (cause) {
    modelsError.value = errorMessage(cause)
  }
}

let unsubscribe: (() => void) | undefined

onMounted(async () => {
  // Every chat's events arrive on one channel: each goes to its own chat.
  unsubscribe = desktop?.onPush(CHAT_CHANNELS.event, data => openChats.apply(data as ChatPush))
  try {
    state.value = await loadApiKeyState(desktop && (channel => desktop.invoke(channel)))
    if (ready.value) await loadModels()
  } catch (cause) {
    error.value = errorMessage(cause)
  }
  if (ready.value) await refreshChats()
})

onBeforeUnmount(() => unsubscribe?.())

/**
 * Invokes `channel`: resolves with its answer as `{ value }`, or with `undefined` once a toast
 * titled `failure` has said why it failed.
 */
async function invokeOrToast<T>(
  failure: string,
  channel: Parameters<NonNullable<typeof desktop>['invoke']>[0],
  ...args: unknown[]
): Promise<{ value: T } | undefined> {
  if (!desktop) return undefined
  try {
    return { value: (await desktop.invoke(channel, ...args)) as T }
  } catch (cause) {
    failed(failure, cause)
    return undefined
  }
}

async function refreshChats(): Promise<void> {
  const answer = await invokeOrToast<ChatSummary[]>('Cannot list the chats', HISTORY_CHANNELS.list)
  if (answer) chats.value = answer.value
}

function newChat(): void {
  chatId.value = newChatId()
}

// ⌘N (Ctrl+N), and in ⌘K, while the chat shows; also from the prompt, where the key does nothing else.
useCommands().register({
  id: 'ai-chat.new',
  label: 'New chat',
  icon: 'i-lucide-square-pen',
  shortcut: 'meta_n',
  whileTyping: true,
  run: newChat
})

/** Shows saved chat `id`, loading its turns unless it is open already. */
async function openChat(id: string): Promise<void> {
  if (!openChats.isOpen(id)) {
    const answer = await invokeOrToast<SavedChat | null>('Cannot open the chat', HISTORY_CHANNELS.open, id)
    if (!answer) return
    openChats.open(id, answer.value?.turns ?? [])
    const saved = answer.value?.link
    if (saved) {
      links.value[id] = saved
      void loadBranches(id)
    }
  }
  chatId.value = id
}

/** Deletes chat `id`, once the user confirms it when deleting it loses work. */
const deleteChat = createChatDeleter({
  find: id => chats.value.find(entry => entry.id === id),
  confirm,
  remove: removeChat
})

async function removeChat(id: string): Promise<void> {
  if (!(await invokeOrToast('Cannot delete the chat', HISTORY_CHANNELS.delete, id))) return
  openChats.close(id)
  delete links.value[id]
  delete branchLists.value[id]
  if (id === chatId.value) newChat()
  await refreshChats()
}

async function send(): Promise<void> {
  const prompt = input.value.trim()
  if (!desktop || !canSend.value || status.value !== 'ready') return
  input.value = ''
  mentions.close()
  const id = chatId.value
  const chat = openChats.open(id)
  const images = attachments.take()
  chat.send(prompt, images)
  try {
    // Resolves once the turn has ended; its events arrive meanwhile.
    const request: SendRequest = { chatId: id, prompt, images }
    // A plain copy: a reactive object cannot cross IPC.
    if (settings.value) request.settings = { ...settings.value }
    await desktop.invoke(CHAT_CHANNELS.send, request)
  } catch (cause) {
    // The message was refused before the turn started: end it here.
    chat.apply({ type: 'error', text: errorMessage(cause) })
    chat.apply({ type: 'turn-end', at: Date.now(), status: 'error' })
  }
  // The chat is saved once its turn has started.
  await refreshChats()
  // Claude may have changed the branch.
  if (links.value[id]) await loadBranches(id)
}

/** The prompt sends text itself; a message of images only is sent from here. */
function sendImagesOnly(): void {
  if (input.value.trim() === '') void send()
}

function onPaste(event: ClipboardEvent): void {
  const files = [...(event.clipboardData?.files ?? [])]
  if (files.length === 0) return
  event.preventDefault()
  void attachments.add(files)
}

function onDrop(event: DragEvent): void {
  const files = [...(event.dataTransfer?.files ?? [])]
  // In a linked chat, dropped files other than images become @ references.
  const references = link.value
    ? files.filter(file => !(IMAGE_TYPES as readonly string[]).includes(file.type))
    : []
  const images = files.filter(file => !references.includes(file))
  if (images.length > 0) void attachments.add(images)
  if (references.length > 0) void addDroppedReferences(references)
}

function onFilesPicked(event: Event): void {
  const element = event.target as HTMLInputElement
  void attachments.add([...(element.files ?? [])])
  element.value = ''
}

/** Toasts why `failure` happened. */
function failed(failure: string, cause: unknown): void {
  notify.error(failure, cause)
}

/** Asks the main module to pick a folder for the shown chat (it opens the folder picker). */
async function linkFolder(): Promise<void> {
  if (!desktop) return
  const id = chatId.value
  try {
    const linked = (await desktop.invoke(LINK_CHANNELS.link, id)) as ChatLink | null
    if (linked) {
      links.value[id] = linked
      await loadBranches(id)
    }
  } catch (cause) {
    failed('Cannot link the folder', cause)
  }
}

/** Lists the branches of chat `id`'s folder; a failure shows no branch control. */
async function loadBranches(id: string): Promise<void> {
  if (!desktop) return
  try {
    branchLists.value[id] = (await desktop.invoke(WORKSPACE_CHANNELS.branches, id)) as BranchList | null
  } catch {
    branchLists.value[id] = null
  }
}

/** Runs a branch change of the shown chat; `failure` titles the toast when it is refused. */
async function changeBranch(failure: string, change: (id: string) => Promise<unknown>): Promise<void> {
  if (!desktop || branchBusy.value) return
  const id = chatId.value
  branchBusy.value = true
  try {
    await change(id)
  } catch (cause) {
    failed(failure, cause)
  } finally {
    branchBusy.value = false
  }
  await loadBranches(id)
}

const switchBranch = (name: string) =>
  changeBranch('Cannot switch the branch', async (id) => {
    const request: BranchRequest = { chatId: id, name }
    await desktop?.invoke(WORKSPACE_CHANNELS.switchBranch, request)
  })

const createBranch = (name: string) =>
  changeBranch('Cannot create the branch', async (id) => {
    const request: BranchRequest = { chatId: id, name }
    await desktop?.invoke(WORKSPACE_CHANNELS.createBranch, request)
  })

const setBranchMode = (mode: BranchMode) =>
  changeBranch('Cannot change the branch mode', async (id) => {
    const request: ModeRequest = { chatId: id, mode }
    links.value[id] = (await desktop?.invoke(WORKSPACE_CHANNELS.setMode, request)) as ChatLink
  })

async function setAccess(access: AccessMode): Promise<void> {
  if (!desktop) return
  const id = chatId.value
  try {
    const request: AccessRequest = { chatId: id, access }
    links.value[id] = (await desktop.invoke(LINK_CHANNELS.setAccess, request)) as ChatLink
  } catch (cause) {
    failed('Cannot change the access mode', cause)
  }
}

/**
 * Allows or denies a pending action of the shown chat; its card goes once it settles. This and
 * `answer` reject on failure, unlike the other channels: the card shows why and lets the user
 * try again.
 */
async function decide(requestId: string, allow: boolean): Promise<void> {
  const decision: ApprovalDecision = { chatId: chatId.value, requestId, allow }
  await desktop?.invoke(APPROVAL_CHANNELS.approve, decision)
}

async function answer(requestId: string, replies: CardReply[]): Promise<void> {
  const reply: QuestionAnswer = { chatId: chatId.value, requestId, replies }
  await desktop?.invoke(APPROVAL_CHANNELS.answer, reply)
}

/** The diff of the files a turn of chat `id` changed: of the file at `path`, or of all of them. */
async function loadDiff(id: string, from: string, to: string, path?: string): Promise<string> {
  if (!desktop) return ''
  const request: DiffRequest = { chatId: id, from, to }
  if (path !== undefined) request.path = path
  return (await desktop.invoke(CHANGES_CHANNELS.diff, request)) as string
}

async function stop(): Promise<void> {
  await desktop?.invoke(CHAT_CHANNELS.stop, chatId.value)
}

// The @ menu of a linked chat (`mention-menu.ts`): the main module searches the chat's folder.
const prompt = ref<{ textareaRef?: HTMLTextAreaElement | null }>()
const textarea = () => prompt.value?.textareaRef ?? undefined
const mentionMenu = reactive<MentionMenuState>({ mention: null, entries: [], active: 0 })
const mentions = createMentionMenu(
  async (query) => {
    const request: SearchEntriesRequest = { chatId: chatId.value, query }
    return (await desktop!.invoke(MENTION_CHANNELS.search, request)) as MentionEntry[]
  },
  mentionMenu,
  { enabled: () => desktop !== undefined && link.value !== undefined }
)
watch(chatId, () => mentions.close())

/** The keys that move the caret without typing. */
const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

/** Follows the @ word at the caret: after each input, click and caret move. */
function followCaret(event: Event): void {
  if (event instanceof KeyboardEvent && !CARET_KEYS.has(event.key)) return
  const element = textarea()
  if (element) mentions.update(element.value, element.selectionStart)
}

/** Puts `edit` in the prompt, with the caret where it says. */
function editPrompt(edit: PromptEdit | undefined): void {
  if (!edit) return
  input.value = edit.text
  const element = textarea()
  void nextTick(() => {
    element?.focus()
    element?.setSelectionRange(edit.caret, edit.caret)
  })
}

/** Gives the open menu its keys before the prompt sees them: Enter would send, Esc would blur. */
function onPromptKeydown(event: KeyboardEvent): void {
  const element = textarea()
  if (!element || event.target !== element || event.isComposing) return
  const { handled, edit } = mentions.keydown(event.key, element.value, element.selectionStart)
  if (!handled) return
  event.preventDefault()
  event.stopPropagation()
  editPrompt(edit)
}

function chooseMention(entry: MentionEntry): void {
  const element = textarea()
  if (element) editPrompt(mentions.choose(entry, element.value, element.selectionStart))
}

/** Adds dropped files of the linked folder as @ references at the caret; refuses the others. */
async function addDroppedReferences(files: File[]): Promise<void> {
  if (!desktop) return
  const id = chatId.value
  const paths = files.map(file => desktop.pathForFile(file)).filter(path => path !== '')
  let dropped: DroppedEntries
  try {
    const request: DescribeDroppedRequest = { chatId: id, paths }
    dropped = (await desktop.invoke(MENTION_CHANNELS.describeDropped, request)) as DroppedEntries
  } catch (cause) {
    failed('Cannot add the dropped files', cause)
    return
  }
  if (dropped.refused.length > 0) {
    toast.add({
      title: 'Only files in the linked folder can be mentioned',
      description: `Not added: ${dropped.refused.map(folderName).join(', ')}`,
      color: 'warning',
      icon: 'i-lucide-circle-alert'
    })
  }
  if (id !== chatId.value || dropped.entries.length === 0) return
  const element = textarea()
  const caret = element && element === document.activeElement ? element.selectionEnd : input.value.length
  editPrompt(insertReferences(input.value, caret, dropped.entries))
}
</script>

<template>
  <UDashboardPanel id="ai-chat">
    <template #header>
      <AppNavbar title="Chat">
        <template
          v-if="ready"
          #right
        >
          <ChatFolder
            :link="link"
            :disabled="status !== 'ready'"
            @link="linkFolder"
          />
          <ChatHistory
            :chats="chats"
            :current="chatId"
            @new="newChat"
            @open="openChat"
            @delete="deleteChat"
          />
        </template>
      </AppNavbar>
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
        v-else-if="state === 'unavailable'"
        icon="i-lucide-monitor"
        title="Open the desktop app to chat"
        description="The chat runs in the desktop app only."
      />

      <UContainer
        v-else-if="!ready && loading"
        class="flex flex-1 flex-col items-center justify-center gap-3"
        aria-busy="true"
        data-test="ai-chat-loading"
      >
        <span class="sr-only">Loading the chat…</span>
        <USkeleton class="size-10 rounded-full" />
        <USkeleton class="h-4 w-40" />
        <USkeleton class="h-3 w-72 max-w-full" />
      </UContainer>

      <UContainer
        v-else-if="ready"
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
          <!-- The images sent with a message. -->
          <template #files="{ parts }">
            <img
              v-for="(part, index) in parts"
              :key="index"
              :src="part.url"
              alt="Attached image"
              class="max-h-48 max-w-64 rounded-md object-contain"
              data-test="ai-chat-sent-image"
            >
          </template>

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
              <ChatWorkFold
                v-else-if="part.type === 'data-fold'"
                :fold="part.data as FoldData"
                class="my-2"
              />
              <ChatToolGroup
                v-else-if="part.type === 'data-tools'"
                :group="part.data as ToolsData"
                class="my-1"
              />
              <UAlert
                v-else-if="part.type === 'data-error'"
                color="error"
                variant="subtle"
                icon="i-lucide-circle-alert"
                title="The reply failed"
                :description="String(part.data)"
              />
              <ApprovalCard
                v-else-if="part.type === 'data-approval'"
                :key="(part.data as ApprovalData).requestId"
                :approval="part.data as ApprovalData"
                :decide="allow => decide((part.data as ApprovalData).requestId, allow)"
                class="my-2"
              />
              <QuestionCard
                v-else-if="part.type === 'data-question'"
                :key="(part.data as QuestionData).requestId"
                :question="part.data as QuestionData"
                :answer="replies => answer((part.data as QuestionData).requestId, replies)"
                :dismiss="() => decide((part.data as QuestionData).requestId, false)"
                class="my-2"
              />
              <ChangedFiles
                v-else-if="part.type === 'data-changes'"
                :changes="part.data as ChangesData"
                :load-diff="(from, to, path) => loadDiff(chatId, from, to, path)"
                class="my-2"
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

          <!-- On hover: copy what the user wrote, or the final reply once its turn has ended. -->
          <template #actions="{ message }">
            <ChatCopyButton
              v-if="message.role === 'user' && sentText(message)"
              :text="sentText(message)!"
              label="Copy message"
            />
            <ChatCopyButton
              v-else-if="message.role === 'assistant' && !isRunningReply(message.id) && finalReplyText(message)"
              :text="finalReplyText(message)!"
              label="Copy reply"
            />
          </template>
        </UChatMessages>

        <UEmpty
          v-else
          icon="i-lucide-message-circle"
          title="Chat with Claude"
          :description="link
            ? `Claude works in ${workingFolderOf(link)} and asks before each action its access mode doesn't allow.`
            : 'This chat has no tools and no folder: Claude only reads what you write. Link a folder to let it work there.'"
          class="flex-1"
        />
      </UContainer>
    </template>

    <template
      v-if="ready"
      #footer
    >
      <UContainer
        class="pb-4"
        @submit="sendImagesOnly"
        @dragover.prevent
        @drop.prevent="onDrop"
        @keydown.capture="onPromptKeydown"
      >
        <ChatMentionMenu
          :entries="mentionMenu.entries"
          :active="mentionMenu.active"
          :anchor="prompt?.textareaRef ?? undefined"
          @choose="chooseMention"
          @hover="index => (mentionMenu.active = index)"
        />
        <UChatPrompt
          ref="prompt"
          v-model="input"
          placeholder="Message Claude"
          autofocus
          data-test="ai-chat-prompt"
          @submit="send"
          @keydown.enter.exact="sendImagesOnly"
          @paste="onPaste"
          @input="followCaret"
          @click="followCaret"
          @keyup="followCaret"
        >
          <template
            v-if="attachments.images.length > 0 || attachments.errors.length > 0"
            #header
          >
            <ChatAttachments
              :images="attachments.images"
              :errors="attachments.errors"
              @remove="attachments.remove"
            />
          </template>

          <template #footer>
            <input
              ref="fileInput"
              type="file"
              multiple
              :accept="IMAGE_TYPES.join(',')"
              class="hidden"
              data-test="ai-chat-file-input"
              @change="onFilesPicked"
            >
            <UButton
              icon="i-lucide-paperclip"
              color="neutral"
              variant="ghost"
              aria-label="Attach images"
              data-test="ai-chat-attach"
              @click="fileInput?.click()"
            />
            <AccessPicker
              v-if="link"
              :model-value="link.access"
              @update:model-value="setAccess"
            />
            <template v-if="link && branchList">
              <BranchModePicker
                :model-value="branchModeOf(link)"
                :locked="status !== 'ready' || branchBusy || messages.length > 0"
                :path="link.worktree?.path"
                @update:model-value="setBranchMode"
              />
              <BranchMenu
                :list="branchList"
                :disabled="status !== 'ready' || branchBusy"
                @select="switchBranch"
                @create="createBranch"
              />
            </template>
            <ModelPicker
              v-if="settings && models.length > 0"
              :model-value="settings"
              :models="models"
              @update:model-value="pick"
            />
            <span
              v-if="modelsError"
              class="text-xs text-error"
              data-test="ai-chat-models-error"
            >{{ modelsError }}</span>
            <span
              v-else
              class="text-xs text-dimmed"
            >Enter to send, Shift+Enter for a new line</span>
            <UChatPromptSubmit
              :status="status"
              :disabled="!canSend"
              class="ms-auto"
              @stop="stop"
            />
          </template>
        </UChatPrompt>
      </UContainer>
    </template>
  </UDashboardPanel>
</template>

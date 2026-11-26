<script setup lang="ts">
// A chat's messages: the user's text and images, the reply as markdown with its thinking,
// tools, errors, approval and question cards, Claude's cards (ADR 0011) and changed files, and
// copy actions. Shown by the chat page and the assistant panel.
import type { CardReply } from '../../question-card'
import type {
  ActionData,
  ApprovalData,
  CardData,
  ChangesData,
  Conversation,
  FoldData,
  QuestionData,
  SurfaceData,
  ToolsData
} from '../../conversation'
import { actionSummary } from '../../a2ui'
import { cardRepliesOpen } from '../../card'
import { finalReplyText, sentText } from '../../reply'
import A2uiSurface from './A2uiSurface.vue'
import ApprovalCard from './ApprovalCard.vue'
import ChangedFiles from './ChangedFiles.vue'
import ChatCard from './ChatCard.vue'
import ChatCopyButton from './ChatCopyButton.vue'
import ChatMarkdown from './ChatMarkdown.vue'
import ChatToolGroup from './ChatToolGroup.vue'
import ChatWorkFold from './ChatWorkFold.vue'
import ChatWorking from './ChatWorking.vue'
import QuestionCard from './QuestionCard.vue'

const props = defineProps<{
  messages: ReturnType<Conversation['messages']>
  status: ReturnType<Conversation['status']>
  /** When the running turn started, for the working indicator's elapsed time. */
  turnStartedAt: number
  /** Allows or denies a pending action; rejects on failure, which its card shows. */
  decide: (requestId: string, allow: boolean) => Promise<void>
  /** Answers a question; rejects on failure, which its card shows. */
  answer: (requestId: string, replies: CardReply[]) => Promise<void>
  /** The diff of the files a turn changed: of the file at `path`, or of all of them. */
  loadDiff: (from: string, to: string, path?: string) => Promise<string>
  /** Sends a card button's label as the user's next message. */
  reply?: (text: string) => Promise<void>
}>()

/** Whether `id` is the reply of the running turn. */
const isRunningReply = (id: string) => props.status !== 'ready' && props.messages.at(-1)?.id === id
</script>

<template>
  <UChatMessages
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
        :key="part.type === 'data-surface' ? `surface-${(part.data as SurfaceData).id}` : `${message.id}-${index}`"
      >
        <p
          v-if="part.type === 'text' && message.role === 'user'"
          class="whitespace-pre-wrap"
        >
          {{ part.text }}
        </p>
        <!-- The page the message shared with Claude (the assistant panel's); only its name is kept. -->
        <p
          v-else-if="part.type === 'data-shared'"
          class="mt-1 flex items-center gap-1 text-xs text-muted"
          data-test="ai-chat-shared-page"
        >
          <UIcon
            name="i-lucide-eye"
            class="size-3.5 shrink-0"
          />
          <span class="truncate">Shared: {{ part.data }}</span>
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
        <!-- What a surface's button sent: its values, after its text. -->
        <p
          v-else-if="part.type === 'data-action'"
          class="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted"
          data-test="ai-chat-sent-action"
        >
          <UIcon
            name="i-lucide-send"
            class="size-3.5 shrink-0"
          />
          <span
            v-for="[name, sent] in actionSummary((part.data as ActionData).action)"
            :key="name"
            class="max-w-48 truncate"
          >{{ name }}: {{ sent }}</span>
        </p>
        <A2uiSurface
          v-else-if="part.type === 'data-surface'"
          :surface="(part.data as SurfaceData).surface"
          :reply="cardRepliesOpen(messages, message.id, status) ? reply : undefined"
          class="my-2"
        />
        <ChatCard
          v-else-if="part.type === 'data-card'"
          :card="(part.data as CardData).card"
          :reply="cardRepliesOpen(messages, message.id, status) ? reply : undefined"
          class="my-2"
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
          :load-diff="loadDiff"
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
</template>

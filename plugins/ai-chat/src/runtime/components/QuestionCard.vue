<script setup lang="ts">
// Questions Claude asks in a linked chat (its AskUserQuestion tool): one choice or several
// per question, or typed text as "Other". Submit answers them all; Dismiss lets Claude go on
// without answers.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import type { QuestionData } from '../../conversation'
import { choose, isAnswered, newReplies, typeOther, type CardReply } from '../../question-card'

const props = defineProps<{
  question: QuestionData
  /** Sends the replies; rejects when they could not be sent or were refused. */
  answer: (replies: CardReply[]) => Promise<void>
  /** Dismisses the questions; rejects when that could not be sent. */
  dismiss: () => Promise<void>
}>()

const replies = ref<CardReply[]>(newReplies(props.question.questions))
// Set while the answer is sent, so a second click sends nothing.
const sent = ref(false)
const error = ref<string>()
const complete = computed(() => isAnswered(replies.value))

const items = (index: number) =>
  props.question.questions[index]!.options.map(option => ({
    value: option.label,
    label: option.label,
    description: option.description || undefined
  }))

function setChoice(index: number, labels: string[]): void {
  replies.value[index] = choose(props.question.questions[index]!, replies.value[index]!, labels)
}

function setOther(index: number, text: string): void {
  replies.value[index] = typeOther(props.question.questions[index]!, replies.value[index]!, text)
}

/** Runs `send` once at a time, showing why it failed and letting the user try again. */
async function run(send: () => Promise<void>): Promise<void> {
  if (sent.value) return
  sent.value = true
  error.value = undefined
  try {
    await send()
  } catch (cause) {
    error.value = errorMessage(cause)
    sent.value = false
  }
}

function onSubmit(): Promise<void> | undefined {
  if (!complete.value) return undefined
  // Plain copies: a reactive array cannot cross IPC.
  return run(() => props.answer(replies.value.map(reply => ({ selected: [...reply.selected], other: reply.other }))))
}

const onDismiss = () => run(() => props.dismiss())
</script>

<template>
  <UCard
    variant="subtle"
    data-test="ai-chat-question"
  >
    <div class="flex flex-col gap-4">
      <div
        v-for="(entry, index) in question.questions"
        :key="index"
        class="flex flex-col gap-2"
      >
        <div class="flex items-center gap-2">
          <UBadge
            v-if="entry.header"
            :label="entry.header"
            color="primary"
            variant="subtle"
            size="sm"
          />
          <p class="text-sm font-medium text-highlighted">
            {{ entry.question }}
          </p>
        </div>
        <UCheckboxGroup
          v-if="entry.multiSelect"
          :model-value="replies[index]!.selected"
          :items="items(index)"
          :disabled="sent"
          @update:model-value="labels => setChoice(index, labels as string[])"
        />
        <URadioGroup
          v-else
          :model-value="replies[index]!.selected[0]"
          :items="items(index)"
          :disabled="sent"
          @update:model-value="label => setChoice(index, label ? [String(label)] : [])"
        />
        <UInput
          :model-value="replies[index]!.other"
          placeholder="Other"
          size="sm"
          :disabled="sent"
          aria-label="Other answer"
          @update:model-value="text => setOther(index, String(text ?? ''))"
        />
      </div>
    </div>

    <template #footer>
      <div class="flex gap-2">
        <UButton
          label="Submit"
          icon="i-lucide-send"
          size="sm"
          :disabled="sent || !complete"
          data-test="ai-chat-question-submit"
          @click="onSubmit"
        />
        <UButton
          label="Dismiss"
          size="sm"
          color="neutral"
          variant="outline"
          :disabled="sent"
          data-test="ai-chat-question-dismiss"
          @click="onDismiss"
        />
        <span
          v-if="error"
          class="text-xs text-error"
        >{{ error }}</span>
      </div>
    </template>
  </UCard>
</template>

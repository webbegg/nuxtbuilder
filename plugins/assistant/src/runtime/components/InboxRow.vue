<script setup lang="ts">
// <AssistantInboxRow>: one inbox item of <AssistantBriefing>. GitHub and Jira wrote its title and
// text, so everything is shown as plain text, never as HTML. The title opens the item through the
// github or jira plugin when one of their channels takes it, and is plain text when none does. The
// buttons only ask the briefing to snooze, discard or restore it; nothing is written to GitHub or Jira.
import { openTarget } from '../../day'
import type { InboxItem } from '../../inbox'
import type { SnoozePreset } from '../../triage'

const props = defineProps<{
  item: InboxItem
  /** The item is set aside: offer Restore instead of Snooze and Discard. */
  hidden?: boolean
  /** Why Claude highlighted it. */
  note?: string
}>()

const emit = defineEmits<{
  snooze: [preset: SnoozePreset]
  discard: []
  restore: []
  open: []
}>()

const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

const linked = computed(() => openTarget(props.item) !== undefined)
const updated = computed(() => {
  const at = Date.parse(props.item.updatedAt)
  return at > 0 ? when.format(at) : ''
})
</script>

<template>
  <li
    class="flex flex-col gap-1 px-4 py-2 text-sm sm:px-6"
    data-test="assistant-inbox-item"
    :data-key="item.key"
  >
    <div class="flex items-start gap-2">
      <UIcon
        :name="item.source === 'github' ? 'i-lucide-git-pull-request' : 'i-lucide-ticket'"
        class="mt-0.5 size-4 shrink-0 text-muted"
      />
      <div class="min-w-0 flex-1">
        <button
          v-if="linked"
          type="button"
          class="block max-w-full truncate text-start font-medium hover:underline"
          data-test="assistant-open"
          @click="emit('open')"
        >
          {{ item.title }}
        </button>
        <span
          v-else
          class="block truncate font-medium"
        >{{ item.title }}</span>
        <p class="truncate text-xs text-muted">
          <span v-if="item.detail">{{ item.detail }} · </span>{{ updated }}
        </p>
        <p
          v-if="item.body"
          class="mt-0.5 line-clamp-2 text-xs whitespace-pre-line"
        >
          <span
            v-if="item.author"
            class="font-medium"
          >{{ item.author }}: </span>{{ item.body }}
        </p>
        <p
          v-if="note"
          class="mt-0.5 text-xs text-primary"
          data-test="assistant-highlight-why"
        >
          {{ note }}
        </p>
      </div>
    </div>

    <div class="flex flex-wrap gap-1 ps-6">
      <UButton
        v-if="hidden"
        label="Restore"
        size="xs"
        variant="subtle"
        color="neutral"
        data-test="assistant-restore"
        @click="emit('restore')"
      />
      <template v-else>
        <UButton
          label="Snooze 1h"
          size="xs"
          variant="ghost"
          color="neutral"
          data-test="assistant-snooze-1h"
          @click="emit('snooze', '1h')"
        />
        <UButton
          label="Snooze until tomorrow"
          size="xs"
          variant="ghost"
          color="neutral"
          data-test="assistant-snooze-tomorrow"
          @click="emit('snooze', 'tomorrow')"
        />
        <UButton
          label="Discard"
          size="xs"
          variant="ghost"
          color="neutral"
          data-test="assistant-discard"
          @click="emit('discard')"
        />
      </template>
    </div>
  </li>
</template>

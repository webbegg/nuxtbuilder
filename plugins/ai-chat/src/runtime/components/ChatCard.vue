<script setup lang="ts">
// A card Claude showed (`show-card`, ADR 0011), drawn from the catalog in `card.ts`: a title,
// then text, fields, a list and buttons. A link goes to an app page or opens an https page in the
// system browser; a button without one sends its label as the user's next message.
import { cardLinkOf, type Card } from '../../card'
import ChatMarkdown from './ChatMarkdown.vue'

defineProps<{
  card: Card
  /** Sends a button's label as the user's message; unset while a turn runs. */
  reply?: (text: string) => Promise<void>
}>()

/** Whether the button at `index` is the first that replies: it stands out as the likely next step. */
const isFirstReply = (buttons: readonly { open?: string }[], index: number): boolean =>
  buttons.findIndex(button => button.open === undefined) === index

/** The `to` of a link to `target`: an app path, or an https URL opened outside; none when it is not one. */
function linkTo(target: string | undefined): { to: string, target?: '_blank', external?: true } | undefined {
  const link = target === undefined ? undefined : cardLinkOf(target)
  if (!link) return undefined
  return link.kind === 'page' ? { to: link.path } : { to: link.url, target: '_blank', external: true }
}
</script>

<template>
  <div
    class="rounded-lg border border-default bg-elevated/40 p-3 text-sm"
    data-test="ai-chat-card"
  >
    <p class="font-semibold text-highlighted">
      {{ card.title }}
    </p>
    <p
      v-if="card.subtitle"
      class="text-muted"
    >
      {{ card.subtitle }}
    </p>
    <div class="mt-3 flex flex-col gap-3">
      <template
        v-for="(block, index) in card.blocks"
        :key="index"
      >
        <ChatMarkdown
          v-if="block.type === 'text'"
          :text="block.text"
        />
        <dl
          v-else-if="block.type === 'fields'"
          class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1"
        >
          <template
            v-for="(field, fieldIndex) in block.fields"
            :key="fieldIndex"
          >
            <dt class="text-muted">
              {{ field.label }}
            </dt>
            <dd class="min-w-0 break-words text-default">
              {{ field.value }}
            </dd>
          </template>
        </dl>
        <ul
          v-else-if="block.type === 'list'"
          class="divide-y divide-default overflow-hidden rounded-md border border-default"
        >
          <li
            v-for="(item, itemIndex) in block.items"
            :key="itemIndex"
          >
            <ULink
              v-if="linkTo(item.link)"
              v-bind="linkTo(item.link)"
              class="flex items-center gap-2 px-2.5 py-2 hover:bg-elevated"
              data-test="ai-chat-card-item"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-default">{{ item.title }}</span>
                <span
                  v-if="item.subtitle"
                  class="block truncate text-xs text-muted"
                >{{ item.subtitle }}</span>
              </span>
              <UBadge
                v-if="item.badge"
                :label="item.badge"
                color="neutral"
                variant="subtle"
                size="sm"
              />
              <UIcon
                :name="item.link!.startsWith('/') ? 'i-lucide-chevron-right' : 'i-lucide-external-link'"
                class="size-3.5 shrink-0 text-dimmed"
              />
            </ULink>
            <div
              v-else
              class="flex items-center gap-2 px-2.5 py-2"
              data-test="ai-chat-card-item"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-default">{{ item.title }}</span>
                <span
                  v-if="item.subtitle"
                  class="block truncate text-xs text-muted"
                >{{ item.subtitle }}</span>
              </span>
              <UBadge
                v-if="item.badge"
                :label="item.badge"
                color="neutral"
                variant="subtle"
                size="sm"
              />
            </div>
          </li>
        </ul>
        <div
          v-else-if="block.type === 'buttons'"
          class="flex flex-wrap gap-2"
        >
          <template
            v-for="(button, buttonIndex) in block.buttons"
            :key="buttonIndex"
          >
            <UButton
              v-if="button.open !== undefined"
              :label="button.label"
              v-bind="linkTo(button.open)"
              size="sm"
              color="neutral"
              variant="outline"
              :trailing-icon="button.open.startsWith('/') ? undefined : 'i-lucide-external-link'"
              data-test="ai-chat-card-button"
            />
            <UButton
              v-else
              :label="button.label"
              size="sm"
              :color="isFirstReply(block.buttons, buttonIndex) ? 'primary' : 'neutral'"
              :variant="isFirstReply(block.buttons, buttonIndex) ? 'solid' : 'outline'"
              :disabled="!reply"
              data-test="ai-chat-card-button"
              @click="reply?.(button.label)"
            />
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

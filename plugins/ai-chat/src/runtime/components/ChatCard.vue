<script setup lang="ts">
// A card Claude showed (`show-card`, ADR 0011), drawn from the catalog in `card.ts`: a title,
// then text, fields, a list and buttons. A link goes to an app page or opens an https page in the
// system browser; a button without one sends its label as the user's next message.
import { cardLinkView, firstReplyIndex, type Card } from '../../card'
import ChatMarkdown from './ChatMarkdown.vue'

defineProps<{
  card: Card
  /** Sends a button's label as the user's message; unset while a turn runs. */
  reply?: (text: string) => Promise<void>
}>()

/** The link props for `target` (where it goes, without its icon); none when it is no link. */
function linkTo(target: string | undefined): { to: string, target?: '_blank', external?: true } | undefined {
  const view = cardLinkView(target)
  if (!view) return undefined
  return 'host' in view ? { to: view.to, target: view.target, external: view.external } : { to: view.to }
}

/** The host a link to `target` opens in the browser; none for an app page. */
const linkHost = (target: string | undefined): string | undefined => {
  const view = cardLinkView(target)
  return view && 'host' in view ? view.host : undefined
}

/** The icon of a link to `target`. */
const linkIcon = (target: string | undefined): string | undefined => cardLinkView(target)?.icon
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
                <span
                  v-if="linkHost(item.link)"
                  class="block truncate text-xs text-dimmed"
                  data-test="ai-chat-card-host"
                >{{ linkHost(item.link) }}</span>
              </span>
              <UBadge
                v-if="item.badge"
                :label="item.badge"
                color="neutral"
                variant="subtle"
                size="sm"
              />
              <UIcon
                :name="linkIcon(item.link)"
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
              :label="linkHost(button.open) ? `${button.label} · ${linkHost(button.open)}` : button.label"
              v-bind="linkTo(button.open)"
              size="sm"
              color="neutral"
              variant="outline"
              :trailing-icon="linkIcon(button.open) === 'i-lucide-external-link' ? 'i-lucide-external-link' : undefined"
              data-test="ai-chat-card-button"
            />
            <UButton
              v-else
              :label="button.label"
              size="sm"
              :color="firstReplyIndex(block.buttons) === buttonIndex ? 'primary' : 'neutral'"
              :variant="firstReplyIndex(block.buttons) === buttonIndex ? 'solid' : 'outline'"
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

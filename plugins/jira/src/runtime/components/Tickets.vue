<script setup lang="ts">
// <JiraTickets> (registered with `ctx.addComponentsDir` in module.ts): the open Jira tickets
// assigned to the user, as a card in the style of the Home dashboard. It reads by invoke on
// mount, on window focus and every two minutes; clicking a ticket opens it in the browser. The
// `header` slot replaces the title; the list scrolls inside the card when the card is given a height.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { JIRA_CHANNELS, type JiraChannel, type JiraTicketList, type StatusCategory } from '../../jira'

const REFRESH_MS = 120_000

const desktop = useDesktop()
const list = ref<JiraTicketList>()
const loadError = ref<string>()
const { run, error: openError } = useAsyncAction()

const invoke = async <T>(channel: JiraChannel, ...args: unknown[]) =>
  (await desktop?.invoke(channel, ...args)) as T | undefined

async function load(): Promise<void> {
  try {
    list.value = await invoke<JiraTicketList>(JIRA_CHANNELS.tickets)
    loadError.value = undefined
  } catch (cause) {
    loadError.value = errorMessage(cause)
  }
}

const open = (key: string) => run(async () => invoke(JIRA_CHANNELS.open, key))

const tickets = computed(() => (list.value && list.value.source !== 'none' ? list.value.tickets : undefined))
const subtitle = computed(() => {
  if (!tickets.value) return 'Assigned to you'
  const count = `${tickets.value.length} open · assigned to you`
  return list.value?.source === 'cli' ? `${count} · from the Atlassian CLI` : count
})

const TYPE_ICONS: Record<string, string> = {
  bug: 'i-lucide-bug',
  story: 'i-lucide-bookmark',
  task: 'i-lucide-square-check',
  epic: 'i-lucide-zap',
  subtask: 'i-lucide-list-tree',
  'sub-task': 'i-lucide-list-tree'
}
const typeIcon = (type?: string) => TYPE_ICONS[type?.toLowerCase() ?? ''] ?? 'i-lucide-circle-dot'
const STATUS_COLORS = { new: 'neutral', indeterminate: 'primary', done: 'success', unknown: 'neutral' } as const
const statusColor = (category: StatusCategory) => STATUS_COLORS[category]

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  window.addEventListener('focus', load)
  timer = setInterval(load, REFRESH_MS)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', load)
  clearInterval(timer)
})
</script>

<template>
  <UCard
    class="flex flex-col"
    :ui="{ body: ['min-h-0 flex-1 overflow-y-auto', tickets?.length ? 'p-0 sm:p-0' : ''].join(' ') }"
    data-test="jira-tickets"
  >
    <template #header>
      <slot name="header">
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-ticket"
            class="size-5 shrink-0 text-primary"
          />
          <span class="font-medium">Your Jira tickets</span>
        </div>
        <p class="mt-1 text-xs text-muted">
          {{ subtitle }}
        </p>
      </slot>
    </template>

    <p
      v-if="!desktop"
      class="text-sm text-muted"
    >
      Jira tickets show only in the desktop app.
    </p>
    <p
      v-else-if="loadError"
      class="text-sm text-error"
      data-test="jira-tickets-error"
    >
      {{ loadError }}
    </p>
    <p
      v-else-if="list?.source === 'none'"
      class="text-sm text-muted"
      data-test="jira-tickets-connect"
    >
      Connect Jira in Settings → General with an API token, or sign in to the Atlassian CLI (<code>acli jira auth login</code>).
    </p>
    <p
      v-else-if="tickets?.length === 0"
      class="text-sm text-muted"
      data-test="jira-tickets-empty"
    >
      No open tickets are assigned to you.
    </p>
    <p
      v-else-if="!tickets"
      class="text-sm text-muted"
    >
      Loading tickets…
    </p>

    <ul
      v-if="!loadError && tickets?.length"
      class="divide-y divide-default"
    >
      <li
        v-for="ticket in tickets"
        :key="ticket.key"
      >
        <button
          type="button"
          class="flex w-full items-center gap-3 px-4 py-2.5 text-start text-sm hover:bg-elevated/60 sm:px-6"
          :title="[ticket.type, ticket.priority && `${ticket.priority} priority`, ticket.status].filter(Boolean).join(' · ')"
          data-test="jira-ticket"
          :data-task-id="`jira:${ticket.key}`"
          data-task-source="jira"
          :data-task-label="ticket.key"
          :data-task-title="ticket.summary"
          @click="open(ticket.key)"
        >
          <UIcon
            :name="typeIcon(ticket.type)"
            class="size-4 shrink-0 text-muted"
          />
          <span class="shrink-0 font-mono text-xs text-muted">{{ ticket.key }}</span>
          <span class="min-w-0 flex-1 truncate">{{ ticket.summary }}</span>
          <UBadge
            v-if="ticket.status"
            :label="ticket.status"
            :color="statusColor(ticket.statusCategory)"
            variant="subtle"
            size="sm"
            class="shrink-0"
          />
        </button>
      </li>
    </ul>

    <p
      v-if="openError"
      class="px-4 py-2 text-sm text-error sm:px-6"
    >
      {{ openError }}
    </p>
  </UCard>
</template>

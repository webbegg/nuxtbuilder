<script setup lang="ts">
// Registered with `ctx.addSettingsSection('notifications', …)` in module.ts: whether new Jira
// tickets show an OS notification, and which tickets count. The check itself runs in the main
// module (see src/main.ts) every 2 minutes while the app runs.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import {
  JIRA_CHANNELS,
  type JiraNotificationSettings,
  type JiraNotificationState,
  type NewTicketScope
} from '../../jira'

const SCOPES: Array<{ label: string; value: NewTicketScope }> = [
  { label: 'Assigned to me', value: 'assigned' },
  { label: 'In my projects', value: 'projects' },
  { label: 'Watched by me', value: 'watched' }
]

const desktop = useDesktop()
const state = ref<JiraNotificationState>()
const { run, busy, error } = useAsyncAction()

async function load(): Promise<void> {
  if (!desktop) return
  try {
    state.value = (await desktop.invoke(JIRA_CHANNELS.notificationSettings)) as JiraNotificationState
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

const save = (change: Partial<JiraNotificationSettings>) =>
  run(async () => {
    if (!desktop || !state.value) return
    // A plain object: IPC cannot clone a reactive proxy.
    const request: JiraNotificationSettings = {
      newTickets: change.newTickets ?? state.value.newTickets,
      scope: change.scope ?? state.value.scope
    }
    state.value = (await desktop.invoke(JIRA_CHANNELS.setNotificationSettings, request)) as JiraNotificationState
  })

onMounted(load)
</script>

<template>
  <UCard v-if="desktop">
    <template #header>
      <span class="font-medium">Jira</span>
    </template>

    <div
      v-if="state"
      class="flex flex-col gap-3"
    >
      <div class="flex items-center justify-between gap-4">
        <USwitch
          :model-value="state.newTickets"
          :disabled="busy || !state.available"
          label="New Jira tickets"
          description="Notify me the first time a ticket shows up."
          data-test="jira-new-tickets"
          @update:model-value="(newTickets: boolean) => save({ newTickets })"
        />
        <USelect
          :model-value="state.scope"
          :items="SCOPES"
          :disabled="busy || !state.available || !state.newTickets"
          aria-label="Which tickets"
          class="w-44"
          data-test="jira-scope"
          @update:model-value="(scope: NewTicketScope) => save({ scope })"
        />
      </div>

      <p
        v-if="!state.available"
        class="text-sm text-muted"
        data-test="jira-unavailable"
      >
        Connect Jira in Integrations first.
      </p>
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ error }}
    </p>
  </UCard>
</template>

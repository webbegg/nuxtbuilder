<script setup lang="ts">
// Registered with `ctx.addSettingsSection('notifications', …)` in module.ts: whether an OS
// notification shows some minutes before each meeting, and how long before a meeting the
// fullscreen alert opens. The main module (see src/main.ts) stores both and plans them.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import {
  ALERT_LEAD_MINUTES,
  REMINDER_CHANNELS,
  REMINDER_MINUTES,
  type ReminderSettings
} from '../../reminders'

const minutes = (count: number) => `${count} ${count === 1 ? 'minute' : 'minutes'} before`

const NOTIFY_ITEMS = REMINDER_MINUTES.map((value) => ({ label: minutes(value), value }))
const ALERT_ITEMS = ALERT_LEAD_MINUTES.map((value) => ({
  label: value === 0 ? 'At the start' : minutes(value),
  value
}))

const desktop = useDesktop()
const settings = ref<ReminderSettings>()
const { run, busy, error } = useAsyncAction()

async function load(): Promise<void> {
  if (!desktop) return
  try {
    settings.value = (await desktop.invoke(REMINDER_CHANNELS.settings)) as ReminderSettings
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

const save = (change: Partial<ReminderSettings>) =>
  run(async () => {
    if (!desktop || !settings.value) return
    // A plain object: IPC cannot clone a reactive proxy.
    const request: ReminderSettings = {
      notify: change.notify ?? settings.value.notify,
      notifyMinutes: change.notifyMinutes ?? settings.value.notifyMinutes,
      alertMinutes: change.alertMinutes ?? settings.value.alertMinutes
    }
    settings.value = (await desktop.invoke(REMINDER_CHANNELS.setSettings, request)) as ReminderSettings
  })

onMounted(load)
</script>

<template>
  <UCard v-if="desktop">
    <template #header>
      <span class="font-medium">Meetings</span>
    </template>

    <div
      v-if="settings"
      class="flex flex-col gap-4"
    >
      <div class="flex items-center justify-between gap-4">
        <USwitch
          :model-value="settings.notify"
          :disabled="busy"
          label="Meeting notification"
          description="An OS notification before each meeting; click it to join."
          data-test="meeting-notify"
          @update:model-value="(notify) => save({ notify })"
        />
        <USelect
          :model-value="settings.notifyMinutes"
          :items="NOTIFY_ITEMS"
          class="w-44"
          :disabled="busy || !settings.notify"
          data-test="meeting-notify-minutes"
          @update:model-value="(notifyMinutes) => save({ notifyMinutes })"
        />
      </div>

      <div class="flex items-center justify-between gap-4">
        <div>
          <p class="text-sm font-medium text-highlighted">
            Fullscreen alert
          </p>
          <p class="text-xs text-muted">
            When the meeting alert opens over your screen.
          </p>
        </div>
        <USelect
          :model-value="settings.alertMinutes"
          :items="ALERT_ITEMS"
          class="w-44"
          :disabled="busy"
          data-test="meeting-alert-minutes"
          @update:model-value="(alertMinutes) => save({ alertMinutes })"
        />
      </div>
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ error }}
    </p>
  </UCard>
</template>

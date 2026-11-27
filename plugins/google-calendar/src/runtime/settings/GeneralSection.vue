<script setup lang="ts">
// Registered with `ctx.addGeneralSettingsSection` in module.ts: the signed-in Google account
// with Sign out, its calendars to select and how Google's special events show, or a Sign in button. It talks only to the plugin's
// account and calendar channels, and to the alert's test channel (Test alert); the main module
// owns the session (src/session.ts) and the selection (src/sync.ts). When the build has no OAuth
// client, it takes one (client id and secret) through the client channels; the main module stores
// it and never sends the secret back.
import {
  ACCOUNT_CHANNELS,
  CLIENT_CHANNELS,
  requestAccount,
  type AccountChannel,
  type GoogleAccount,
  type GoogleClientSetting
} from '../../account'
import { CHANNELS } from '../../alert'
import {
  CALENDAR_CHANNELS,
  DEFAULT_SPECIAL_EVENTS,
  isSpecialEvents,
  type CalendarChannel,
  type CalendarChoice,
  type SpecialEvents
} from '../../calendars'
import { errorMessage } from '@nuxtbuilder/kit/shared'

const account = ref<GoogleAccount>()
/**
 * `busy` is a sign-out under way, and `error` why the last sign-in or sign-out failed. A sign-in
 * under way shows as the account's `signing-in` status instead: it does not go through `run`,
 * which would ignore a second press.
 */
const { run, busy, error } = useAsyncAction()

const invoke = async (channel: AccountChannel) =>
  (await useDesktop()?.invoke(channel)) as GoogleAccount | undefined

const request = (channel: AccountChannel): Promise<void> =>
  requestAccount(invoke, channel, (next) => {
    account.value = next
  })

/** The account's calendars, with the ones whose events alert and show in the agenda. */
const calendars = ref<CalendarChoice[]>([])
/** A selection being saved, apart from sign-out, and why the last one failed. */
const { run: runSelection, busy: selecting, error: selectionError } = useAsyncAction()

const invokeCalendars = async <T>(channel: CalendarChannel, ...args: unknown[]) =>
  (await useDesktop()?.invoke(channel, ...args)) as T | undefined

/** How Google's special events (out of office, working location, focus time) show. */
const specialEvents = ref<SpecialEvents>(DEFAULT_SPECIAL_EVENTS)
const SPECIAL_EVENT_ITEMS: Array<{ label: string; value: SpecialEvents }> = [
  { label: 'Hide', value: 'hide' },
  { label: 'Show in agenda only', value: 'agenda' },
  { label: 'Show and alert', value: 'alert' }
]

async function loadCalendars(): Promise<void> {
  if (account.value?.status !== 'signed-in') {
    calendars.value = []
    return
  }
  calendars.value = (await invokeCalendars<CalendarChoice[]>(CALENDAR_CHANNELS.calendars)) ?? []
  specialEvents.value = (await invokeCalendars<SpecialEvents>(CALENDAR_CHANNELS.specialEvents)) ?? DEFAULT_SPECIAL_EVENTS
}

/** Where the OAuth client comes from; the form shows unless the build has one. */
const client = ref<GoogleClientSetting>()
const clientForm = reactive({ clientId: '', clientSecret: '' })
/** A client being saved or removed, and why the last change failed. */
const { run: runClient, busy: savingClient, error: clientError } = useAsyncAction()

const loadClient = async (): Promise<void> => {
  client.value = (await useDesktop()?.invoke(CLIENT_CHANNELS.client)) as GoogleClientSetting | undefined
}

/** Saves the entered client (or removes it, `null`): the account follows right away. */
const changeClient = (input: { clientId: string; clientSecret: string } | null) =>
  runClient(async () => {
    account.value = (await useDesktop()?.invoke(CLIENT_CHANNELS.setClient, input)) as GoogleAccount | undefined
    clientForm.clientId = ''
    clientForm.clientSecret = ''
    calendars.value = []
    await loadClient()
  })

async function load(): Promise<void> {
  try {
    await loadClient()
    account.value = await invoke(ACCOUNT_CHANNELS.account)
    await loadCalendars()
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

/** Ticks or unticks a calendar: the main module syncs the new selection right away. */
const toggle = (id: string, selected: boolean | 'indeterminate') =>
  runSelection(async () => {
    const ids = calendars.value
      .filter((calendar) => (calendar.id === id ? selected === true : calendar.selected))
      .map((calendar) => calendar.id)
    await invokeCalendars(CALENDAR_CHANNELS.select, ids)
    calendars.value = calendars.value.map((calendar) => ({ ...calendar, selected: ids.includes(calendar.id) }))
  })

/** Sets how special events show: the main module applies it right away. */
const setSpecialEvents = (value: unknown) =>
  runSelection(async () => {
    if (!isSpecialEvents(value)) return
    await invokeCalendars(CALENDAR_CHANNELS.setSpecialEvents, value)
    specialEvents.value = value
  })

/** Opens the alert with a sample meeting, signed in or not. */
const { run: runTest, busy: testing, error: testError } = useAsyncAction()
const testAlert = () => runTest(async () => {
  await useDesktop()?.invoke(CHANNELS.test)
})

/** Why the last sign-in failed (also one from the tray), or why Google refuses the session. */
const accountError = computed(() =>
  account.value && 'error' in account.value ? account.value.error : undefined
)

// Pressed again while signing in, it cancels that sign-in and opens a fresh one.
const signIn = async () => {
  account.value = { status: 'signing-in' }
  error.value = undefined
  try {
    await request(ACCOUNT_CHANNELS.signIn)
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}
const signOut = () =>
  run(async () => {
    await request(ACCOUNT_CHANNELS.signOut)
    calendars.value = []
  })

// The tray can sign in too, and Google can end the session: read it again on focus.
const reload = () => {
  if (!busy.value) void load()
}
onMounted(() => {
  void load()
  window.addEventListener('focus', reload)
})
onBeforeUnmount(() => window.removeEventListener('focus', reload))
</script>

<template>
  <UCard>
    <template #header>
      <span class="font-medium">Google account</span>
    </template>

    <div class="flex items-center justify-between gap-4">
      <p
        v-if="account?.status === 'signed-in'"
        class="text-sm"
      >
        Signed in as <span class="font-medium">{{ account.email }}</span>
      </p>
      <p
        v-else-if="account?.status === 'signing-in'"
        class="text-sm text-muted"
      >
        Finish signing in in your browser.
      </p>
      <p
        v-else-if="account?.status === 'unconfigured'"
        class="text-sm text-muted"
      >
        Google sign-in is not configured. Add an OAuth client below to sign in.
      </p>
      <p
        v-else
        class="text-sm text-muted"
      >
        Sign in to see your calendar's meetings.
      </p>

      <UButton
        v-if="account?.status === 'signed-in'"
        label="Sign out"
        color="neutral"
        variant="outline"
        :loading="busy"
        @click="signOut"
      />
      <UButton
        v-else-if="account?.status !== 'unconfigured'"
        :label="account?.status === 'signing-in' ? 'Restart sign-in' : 'Sign in'"
        :disabled="account === undefined"
        @click="signIn"
      />
    </div>

    <div
      v-if="account?.status === 'signed-in' && calendars.length > 0"
      class="mt-4 space-y-2"
    >
      <p class="text-sm font-medium">
        Calendars
      </p>
      <p class="text-sm text-muted">
        Meetings from the ticked calendars alert and show in today's agenda.
      </p>
      <UCheckbox
        v-for="calendar in calendars"
        :key="calendar.id"
        :model-value="calendar.selected"
        :label="calendar.name"
        :description="calendar.primary ? 'Primary calendar' : undefined"
        :disabled="selecting"
        @update:model-value="toggle(calendar.id, $event)"
      />
    </div>

    <div
      v-if="account?.status === 'signed-in'"
      class="mt-4 space-y-2"
    >
      <URadioGroup
        :model-value="specialEvents"
        :items="SPECIAL_EVENT_ITEMS"
        legend="Out of office, working location and focus time"
        :disabled="selecting"
        @update:model-value="setSpecialEvents"
      />
    </div>

    <p
      v-if="error ?? selectionError ?? accountError"
      class="mt-2 text-sm text-error"
    >
      {{ error ?? selectionError ?? accountError }}
    </p>

    <div
      v-if="client?.source === 'settings'"
      class="mt-4 flex items-center justify-between gap-4 border-t border-default pt-4"
    >
      <p class="text-sm text-muted">
        OAuth client <span class="font-mono text-default">{{ client.clientId }}</span>
      </p>
      <UButton
        label="Remove client"
        color="neutral"
        variant="outline"
        :loading="savingClient"
        @click="changeClient(null)"
      />
    </div>

    <form
      v-else-if="client?.source === 'none'"
      class="mt-4 space-y-3 border-t border-default pt-4"
      @submit.prevent="changeClient({ ...clientForm })"
    >
      <p class="text-sm text-muted">
        This build has no Google OAuth client. Create a "Desktop app" OAuth client in Google Cloud
        Console, with the Google Calendar API enabled, and enter it here. The secret is stored
        encrypted on this computer.
      </p>
      <UFormField
        label="Client id"
        required
      >
        <UInput
          v-model="clientForm.clientId"
          placeholder="…apps.googleusercontent.com"
          autocomplete="off"
          class="w-full"
        />
      </UFormField>
      <UFormField label="Client secret">
        <UInput
          v-model="clientForm.clientSecret"
          type="password"
          autocomplete="off"
          class="w-full"
        />
      </UFormField>
      <UButton
        type="submit"
        label="Save client"
        :loading="savingClient"
        :disabled="clientForm.clientId.trim() === ''"
      />
    </form>

    <p
      v-if="clientError"
      class="mt-2 text-sm text-error"
    >
      {{ clientError }}
    </p>

    <div class="mt-4 flex items-center justify-between gap-4 border-t border-default pt-4">
      <div>
        <p class="text-sm font-medium">
          Meeting alerts
        </p>
        <p class="text-sm text-muted">
          See how an alert looks, with a sample meeting starting in one minute.
        </p>
      </div>
      <UButton
        label="Test alert"
        color="neutral"
        variant="outline"
        :loading="testing"
        data-test="test-alert"
        @click="testAlert"
      />
    </div>
    <p
      v-if="testError"
      class="mt-2 text-sm text-error"
    >
      {{ testError }}
    </p>
  </UCard>
</template>

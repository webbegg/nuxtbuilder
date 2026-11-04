<script setup lang="ts">
// <GoogleCalendarAgenda> (registered with `ctx.addComponentsDir` in module.ts): today's events
// of the signed-in Google account, for an app page such as Indaface's Home. The main module
// pushes only to the plugin's own pages, so this reads by invoke: on mount, on window focus
// and every 30 seconds, which also moves the finished, now and next marks along.
import { ACCOUNT_CHANNELS, requestAccount, type AccountChannel, type GoogleAccount } from '../../account'
import { AGENDA_CHANNELS, type AgendaChannel, type AgendaTimedEvent, type TodayAgenda } from '../../agenda'
import { errorMessage } from '@nuxtbuilder/kit/shared'

const REFRESH_MS = 30_000

const account = ref<GoogleAccount>()
const agenda = ref<TodayAgenda>()
const loadError = ref<string>()
const signInError = ref<string>()
const { run, busy, error: joinError } = useAsyncAction()

const invoke = async <T>(channel: AccountChannel | AgendaChannel, ...args: unknown[]) =>
  (await useDesktop()?.invoke(channel, ...args)) as T | undefined

async function load(): Promise<void> {
  try {
    const [nextAccount, nextAgenda] = await Promise.all([
      invoke<GoogleAccount>(ACCOUNT_CHANNELS.account),
      invoke<TodayAgenda>(AGENDA_CHANNELS.today)
    ])
    account.value = nextAccount
    agenda.value = nextAgenda
    loadError.value = undefined
  } catch (cause) {
    loadError.value = errorMessage(cause)
  }
}

// Pressed again while signing in, it cancels that sign-in and opens a fresh one.
const signIn = async () => {
  account.value = { status: 'signing-in' }
  signInError.value = undefined
  try {
    await requestAccount((channel) => invoke<GoogleAccount>(channel), ACCOUNT_CHANNELS.signIn, (next) => {
      account.value = next
    })
  } catch (cause) {
    signInError.value = errorMessage(cause)
  }
  await load()
}

const join = (id: string) => run(async () => invoke(AGENDA_CHANNELS.join, id))

const signedIn = computed(() => account.value?.status === 'signed-in')
const empty = computed(() => !agenda.value || (agenda.value.allDay.length === 0 && agenda.value.timed.length === 0))
const accountError = computed(() =>
  account.value && 'error' in account.value ? account.value.error : undefined
)

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const today = ref(day.format(Date.now()))

const rowClass = (event: AgendaTimedEvent) => ({
  'opacity-50': event.status === 'finished',
  'border-l-2 border-primary pl-3': event.status === 'now' || event.status === 'next',
  'pl-3.5': event.status === 'finished' || event.status === 'later'
})

const reload = () => {
  today.value = day.format(Date.now())
  void load()
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  window.addEventListener('focus', reload)
  timer = setInterval(reload, REFRESH_MS)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', reload)
  clearInterval(timer)
})
</script>

<template>
  <UCard data-test="agenda">
    <template #header>
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-calendar-days"
          class="size-5 shrink-0 text-primary"
        />
        <span class="font-medium">Today</span>
        <span class="text-sm text-muted">{{ today }}</span>
      </div>
    </template>

    <p
      v-if="loadError"
      class="text-sm text-error"
      data-test="agenda-load-error"
    >
      Could not load today's events: {{ loadError }}
    </p>

    <div
      v-else-if="account && !signedIn"
      class="flex items-center justify-between gap-4"
      data-test="agenda-sign-in"
    >
      <p
        v-if="account.status === 'signing-in'"
        class="text-sm text-muted"
      >
        Finish signing in in your browser.
      </p>
      <p
        v-else-if="account.status === 'unconfigured'"
        class="text-sm text-muted"
      >
        Google sign-in is not configured in this build.
      </p>
      <p
        v-else
        class="text-sm text-muted"
      >
        Sign in to Google to see today's events.
      </p>
      <UButton
        v-if="account.status !== 'unconfigured'"
        :label="account.status === 'signing-in' ? 'Restart sign-in' : 'Sign in'"
        data-test="agenda-sign-in-button"
        @click="signIn"
      />
    </div>

    <p
      v-else-if="signedIn && empty"
      class="text-sm text-muted"
      data-test="agenda-empty"
    >
      Nothing on your calendar today.
    </p>

    <div
      v-else-if="agenda"
      class="space-y-4"
    >
      <ul
        v-if="agenda.allDay.length > 0"
        class="space-y-1"
      >
        <li
          v-for="event in agenda.allDay"
          :key="event.id"
          class="flex items-center gap-2 rounded-md bg-elevated px-3 py-1.5 text-sm"
          data-test="agenda-all-day"
        >
          <span class="shrink-0 text-xs text-muted">All day</span>
          <span class="truncate font-medium">{{ event.title }}</span>
        </li>
      </ul>

      <ul
        v-if="agenda.timed.length > 0"
        class="divide-y divide-default"
      >
        <li
          v-for="event in agenda.timed"
          :key="event.id"
          class="flex items-center gap-3 py-3"
          :class="rowClass(event)"
          :data-status="event.status"
          data-test="agenda-event"
        >
          <div class="w-28 shrink-0 text-sm tabular-nums">
            <p :class="event.status === 'now' || event.status === 'next' ? 'font-medium text-primary' : ''">
              {{ time.format(event.start) }}
            </p>
            <p class="text-xs text-muted">
              {{ time.format(event.end) }}
            </p>
          </div>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">
              {{ event.title }}
            </p>
            <p
              v-if="event.organizer"
              class="truncate text-xs text-muted"
            >
              {{ event.organizer }}
            </p>
          </div>
          <UBadge
            v-if="event.status === 'now' || event.status === 'next'"
            :label="event.status === 'now' ? 'Now' : 'Next'"
            variant="subtle"
          />
          <UButton
            v-if="event.joinable"
            label="Join"
            icon="i-lucide-video"
            size="sm"
            :color="event.status === 'finished' ? 'neutral' : 'primary'"
            :variant="event.status === 'finished' ? 'outline' : 'solid'"
            :disabled="busy"
            data-test="agenda-join"
            @click="join(event.id)"
          />
        </li>
      </ul>
    </div>

    <p
      v-if="joinError ?? signInError ?? accountError"
      class="mt-2 text-sm text-error"
      data-test="agenda-error"
    >
      {{ joinError ?? signInError ?? accountError }}
    </p>
  </UCard>
</template>

<script setup lang="ts">
// <GoogleCalendarAgenda> (registered with `ctx.addComponentsDir` in module.ts): the day dashboard
// of the signed-in Google account, for an app page such as Indaface's Home: the Now / Next card
// above the day at a glance, beside an hour grid of today or tomorrow. The main
// module pushes only to the plugin's own pages, so this reads by invoke: on mount, on window focus
// and every 30 seconds, which also moves the finished, now and next marks along. The `glance`
// slot replaces the day at a glance card, such as with Indaface's Jira tickets; it still shows,
// in the left column's width, while the account is signed out or the agenda failed to load. The
// `grid-overlay` slot draws over the hour grid, with the day shown and its free spots (`FreeSpot`
// from `day-view`: free blocks from now on today, in pixels), such as the planner's drop targets.
import { ACCOUNT_CHANNELS, requestAccount, type AccountChannel, type GoogleAccount } from '../../account'
import { AGENDA_CHANNELS, startOfLocalDay, startOfNextLocalDay, type AgendaChannel, type TodayAgenda } from '../../agenda'
import { isDayDone } from '../../day-view'
import { errorMessage } from '@nuxtbuilder/kit/shared'
import DayGlance from '../agenda/DayGlance.vue'
import HourGrid from '../agenda/HourGrid.vue'
import NowCard from '../agenda/NowCard.vue'

const REFRESH_MS = 30_000

const account = ref<GoogleAccount>()
const today = ref<TodayAgenda>()
const tomorrow = ref<TodayAgenda>()
const now = ref(Date.now())
const loadError = ref<string>()
const signInError = ref<string>()
const { run, busy, error: joinError } = useAsyncAction()

const invoke = async <T>(channel: AccountChannel | AgendaChannel, ...args: unknown[]) =>
  (await useDesktop()?.invoke(channel, ...args)) as T | undefined

async function load(): Promise<void> {
  try {
    const [nextAccount, nextToday, nextTomorrow] = await Promise.all([
      invoke<GoogleAccount>(ACCOUNT_CHANNELS.account),
      invoke<TodayAgenda>(AGENDA_CHANNELS.today),
      // Tomorrow is extra: if it fails, today still shows, without the Tomorrow tab.
      invoke<TodayAgenda>(AGENDA_CHANNELS.tomorrow).catch(() => undefined)
    ])
    account.value = nextAccount
    today.value = nextToday
    tomorrow.value = nextTomorrow
    now.value = Date.now()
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
const accountError = computed(() =>
  account.value && 'error' in account.value ? account.value.error : undefined
)
const todayStart = computed(() => startOfLocalDay(now.value))
// The day at a glance looks ahead: tomorrow once today's regular events are over.
const glanceTomorrow = computed(() => !!today.value && !!tomorrow.value && isDayDone(today.value.timed, now.value))

const reload = () => {
  now.value = Date.now()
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
  <!-- On wide windows it fills the page's height (at least the left column's), and the hour grid
       scrolls within it. -->
  <div
    class="flex flex-col gap-6 lg:flex-1"
    data-test="agenda"
  >
    <template v-if="loadError || (account && !signedIn)">
      <UCard>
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
            Google sign-in is not configured: add an OAuth client in Settings.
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
      </UCard>

      <!-- Without today's events, the page's glance card (if any) still shows, as wide as the
           dashboard's left column and, on wide windows, as tall as the rest of the page. -->
      <div
        v-if="$slots.glance"
        class="grid gap-6 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
        data-test="agenda-glance-signed-out"
      >
        <slot name="glance" />
      </div>
    </template>

    <div
      v-else-if="signedIn && today"
      class="grid gap-6 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      <!-- The columns never grow to fit their content, so the glance card cannot widen the left
           one; a glance card with `flex-1` fills the column below Now / Next. -->
      <div class="flex min-w-0 flex-col gap-6">
        <NowCard
          :today="today"
          :tomorrow="tomorrow"
          :now="now"
          :busy="busy"
          @join="join"
        />
        <!-- The `glance` slot lets the page put its own card below Now / Next instead. -->
        <slot name="glance">
          <DayGlance
            v-if="glanceTomorrow && tomorrow"
            :agenda="tomorrow"
            :day="startOfNextLocalDay(todayStart)"
          />
          <DayGlance
            v-else
            :agenda="today"
            :day="todayStart"
            :now="now"
          />
        </slot>
      </div>
      <div class="relative lg:min-h-96">
        <HourGrid
          class="lg:absolute lg:inset-0"
          :today="today"
          :tomorrow="tomorrow"
          :today-start="todayStart"
          :now="now"
          :busy="busy"
          @join="join"
        >
          <template
            v-if="$slots['grid-overlay']"
            #overlay="overlay"
          >
            <slot
              name="grid-overlay"
              v-bind="overlay"
            />
          </template>
        </HourGrid>
      </div>
    </div>

    <p
      v-if="joinError ?? signInError ?? accountError"
      class="text-sm text-error"
      data-test="agenda-error"
    >
      {{ joinError ?? signInError ?? accountError }}
    </p>
  </div>
</template>

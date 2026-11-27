<script setup lang="ts">
// The page of the plugin's fullscreen alert window (`alerts.open` in main.ts), rendered
// without the app shell, over the host's blurred view of the desktop. It reads the listed
// meetings through the plugin's own channel and gets every later change pushed by the
// host, so it only talks to its declared channels. It shows one meeting at a time.
// The window never takes keyboard focus, so the page has no keyboard shortcuts.
// Nuxt UI's types through the app's alias: the plugin has no Nuxt UI of its own.
import type { DropdownMenuItem } from '#ui/types'
import { CHANNELS, SNOOZE_MINUTES, type AlertChannel, type AlertData, type SnoozeFor } from '../../alert'
import { countdown } from '../../countdown'

// The window is transparent: the page paints its own translucent theme background.
useHead({ htmlAttrs: { class: 'bg-transparent' }, bodyAttrs: { class: 'bg-transparent' } })

const { data, error: loadError } = useAlertData<AlertData>(CHANNELS.alert)
const meetings = computed(() => data.value?.meetings ?? [])

// The shown meeting, by id, so a list change keeps it; a handled one gives way to the
// meeting that took its place.
const shownId = ref<string>()
const index = computed(() => {
  const at = meetings.value.findIndex(({ id }) => id === shownId.value)
  return at === -1 ? 0 : at
})
const meeting = computed(() => meetings.value[index.value])
let lastIndex = 0
watch(meetings, (list) => {
  if (list.some(({ id }) => id === shownId.value)) return
  shownId.value = list[Math.min(lastIndex, list.length - 1)]?.id
}, { immediate: true })
watch(index, (at) => {
  lastIndex = at
})
const show = (at: number) => {
  shownId.value = meetings.value[at]?.id
}

const showNotes = ref(false)
watch(shownId, () => {
  showNotes.value = false
})

// One clock for the time at the top and the countdown.
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  ticker = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})
onBeforeUnmount(() => clearInterval(ticker))

const { run, busy, error: actionError } = useAsyncAction()
const invoke = (channel: AlertChannel, ...args: unknown[]) =>
  run(async () => useDesktop()?.invoke(channel, ...args))

const join = (link?: number) =>
  invoke(CHANNELS.join, meeting.value!.id, ...(link === undefined ? [] : [link]))
const openCalendar = () => invoke(CHANNELS.openCalendar, meeting.value!.id)
const ok = () => invoke(CHANNELS.dismiss, meeting.value!.id)
const snooze = (snoozeFor: SnoozeFor) => invoke(CHANNELS.snooze, meeting.value!.id, snoozeFor)

const minutes = (count: number) => `${count} minute${count === 1 ? '' : 's'}`
const [first, second, ...more] = SNOOZE_MINUTES
const quickSnoozes = [first, second]
const moreSnoozes = computed<DropdownMenuItem[]>(() =>
  more.map((count) => ({ label: minutes(count), onSelect: () => snooze(count) }))
)
const otherLinks = computed<DropdownMenuItem[]>(() =>
  (meeting.value?.links ?? []).map((label, link) => ({
    label,
    icon: 'i-lucide-external-link',
    onSelect: () => join(link)
  }))
)

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
</script>

<template>
  <div class="relative flex h-screen select-none flex-col items-center justify-center bg-default/70 px-8 text-default">
    <p
      class="absolute right-10 top-8 text-2xl font-medium tabular-nums text-muted"
      data-test="alert-clock"
    >
      {{ time.format(now) }}
    </p>

    <p
      v-if="loadError"
      class="text-sm text-error"
      data-test="alert-load-error"
    >
      Could not load the meetings.
    </p>

    <main
      v-else-if="meeting"
      class="flex w-full max-w-xl flex-col items-center gap-8"
      data-test="alert-meeting"
    >
      <UIcon
        name="i-lucide-alarm-clock"
        class="size-28 text-primary"
      />

      <div class="flex w-full flex-col items-center gap-2 text-center">
        <div class="flex max-w-full items-center gap-3">
          <span
            class="h-8 w-1.5 shrink-0 rounded-full bg-primary"
            :style="meeting.color ? { backgroundColor: meeting.color } : undefined"
            data-test="alert-color"
          />
          <h1
            class="truncate text-3xl font-semibold"
            data-test="alert-title"
          >
            {{ meeting.title }}
          </h1>
        </div>
        <p class="text-lg text-muted">
          {{ time.format(meeting.start) }} – {{ time.format(meeting.end) }}
        </p>
        <p
          class="text-lg text-toned"
          data-test="alert-countdown"
        >
          {{ countdown(meeting.start, meeting.end, now) }}
        </p>
      </div>

      <div
        v-if="meeting.description || meeting.calendarLink"
        class="flex gap-3"
      >
        <UButton
          v-if="meeting.description"
          icon="i-lucide-notebook-text"
          color="neutral"
          :variant="showNotes ? 'solid' : 'soft'"
          size="xl"
          square
          :aria-label="showNotes ? 'Hide notes' : 'Show notes'"
          aria-controls="alert-notes"
          :aria-expanded="showNotes"
          data-test="alert-notes-toggle"
          @click="showNotes = !showNotes"
        />
        <UButton
          v-if="meeting.calendarLink"
          icon="i-lucide-calendar"
          color="neutral"
          variant="soft"
          size="xl"
          square
          aria-label="Open in Google Calendar"
          :disabled="busy"
          data-test="alert-open-calendar"
          @click="openCalendar"
        />
      </div>

      <!-- Plain text from the main process, never HTML. -->
      <p
        v-if="showNotes && meeting.description"
        id="alert-notes"
        class="max-h-60 w-full select-text overflow-y-auto whitespace-pre-line rounded-lg bg-elevated/70 p-4 text-sm"
        data-test="alert-notes"
      >
        {{ meeting.description }}
      </p>

      <div class="flex w-full max-w-sm flex-col gap-3">
        <UFieldGroup
          v-if="meeting.joinable || otherLinks.length"
          size="xl"
          class="w-full"
        >
          <UButton
            v-if="meeting.joinable"
            label="Join"
            icon="i-lucide-video"
            block
            :disabled="busy"
            data-test="alert-join"
            @click="join()"
          />
          <UDropdownMenu
            v-if="otherLinks.length"
            :items="otherLinks"
            :content="{ align: 'end' }"
          >
            <UButton
              :label="meeting.joinable ? undefined : 'Join'"
              trailing-icon="i-lucide-chevron-down"
              :block="!meeting.joinable"
              :square="meeting.joinable"
              :aria-label="meeting.joinable ? 'Other ways to join' : undefined"
              :disabled="busy"
              data-test="alert-join-links"
            />
          </UDropdownMenu>
        </UFieldGroup>
        <UButton
          label="OK"
          color="neutral"
          variant="soft"
          size="xl"
          block
          :disabled="busy"
          data-test="alert-ok"
          @click="ok"
        />
      </div>

      <div class="flex flex-col items-center gap-3">
        <p class="text-sm font-medium text-muted">
          Snooze
        </p>
        <div class="flex flex-wrap justify-center gap-2">
          <UButton
            v-for="count in quickSnoozes"
            :key="count"
            :label="minutes(count)"
            color="neutral"
            variant="soft"
            :disabled="busy"
            data-test="alert-snooze"
            @click="snooze(count)"
          />
          <UButton
            v-if="now < meeting.start"
            label="Until Event"
            color="neutral"
            variant="soft"
            :disabled="busy"
            data-test="alert-snooze-start"
            @click="snooze('start')"
          />
          <UDropdownMenu :items="moreSnoozes">
            <UButton
              icon="i-lucide-ellipsis"
              color="neutral"
              variant="soft"
              square
              aria-label="Snooze for longer"
              :disabled="busy"
              data-test="alert-snooze-more"
            />
          </UDropdownMenu>
        </div>
      </div>

      <p
        v-if="actionError"
        class="text-sm text-error"
        data-test="alert-action-error"
      >
        {{ actionError }}
      </p>
    </main>

    <nav
      v-if="meetings.length > 1"
      class="absolute bottom-10 flex items-center gap-3 text-sm text-muted"
      data-test="alert-pager"
    >
      <UButton
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="ghost"
        square
        aria-label="Previous meeting"
        :disabled="index === 0"
        @click="show(index - 1)"
      />
      <span class="tabular-nums">{{ index + 1 }} of {{ meetings.length }}</span>
      <UButton
        icon="i-lucide-chevron-right"
        color="neutral"
        variant="ghost"
        square
        aria-label="Next meeting"
        :disabled="index === meetings.length - 1"
        @click="show(index + 1)"
      />
    </nav>
  </div>
</template>

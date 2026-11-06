<script setup lang="ts">
// The hour grid of the Home dashboard: an event's height follows its length, overlapping events
// sit side by side and a red line marks now. All-day events, and special events that start before
// the day or end after it, are bands above the grid; special events within the day are muted.
// A Today / Tomorrow toggle switches to tomorrow on its own once today's regular events are over.
// Join is for today's events only. The `overlay` slot draws over the grid, such as the planner's
// free spots: it gets the day shown and its free blocks (from now on, today) placed on the grid.
import { startOfNextLocalDay, type AgendaTimedEvent, type TodayAgenda } from '../../agenda'
import {
  HOUR,
  clockHour,
  daySummary,
  eventBox,
  freeSpots,
  isDayDone,
  lanes,
  splitDay,
  type Band,
  type FreeSpot
} from '../../day-view'
import { dayLabel, time } from './format'

const props = defineProps<{
  today: TodayAgenda
  tomorrow?: TodayAgenda
  /** The start of today. */
  todayStart: number
  now: number
  busy: boolean
}>()
const emit = defineEmits<{ join: [id: string] }>()
defineSlots<{ overlay?: (props: { day: number, spots: FreeSpot[] }) => unknown }>()

/** The least height of an hour; it grows to fill the space the grid has. */
const MIN_HOUR_PX = 56
/** The scroller's vertical padding, so the first and last hour labels are not clipped. */
const PAD_PX = 24
const TABS = ['today', 'tomorrow'] as const

const picked = ref<(typeof TABS)[number]>()
const todayDone = computed(() => isDayDone(props.today.timed, props.now))
// Without tomorrow's agenda (it failed to load) only Today shows.
const tab = computed(() =>
  props.tomorrow ? (picked.value ?? (todayDone.value ? 'tomorrow' : 'today')) : 'today'
)
// A tab picked yesterday does not carry over to the new day.
watch(() => props.todayStart, () => {
  picked.value = undefined
})
const isToday = computed(() => tab.value === 'today')
const day = computed(() => (isToday.value ? props.todayStart : startOfNextLocalDay(props.todayStart)))
const agenda = computed(() => (isToday.value ? props.today : props.tomorrow) ?? { allDay: [], timed: [] })
const view = computed(() => splitDay(agenda.value, day.value))

// Where a time sits within the day, in clock hours (clipped to the day).
const hourOf = (at: number) => clockHour(at, day.value)
const range = computed(() => {
  const hours = view.value.grid.flatMap((event) => [hourOf(event.start), hourOf(event.end)])
  // Today's grid reaches now, so the now line shows in the evening too.
  if (isToday.value) hours.push(hourOf(props.now) + 0.5)
  return {
    from: Math.max(0, Math.floor(Math.min(8, ...hours))),
    to: Math.min(24, Math.ceil(Math.max(19, ...hours)))
  }
})
const hours = computed(() => Array.from({ length: range.value.to - range.value.from }, (_, i) => range.value.from + i))
// The hours stretch to fill the scroller (measured below); once they no longer fit at their least
// height, it scrolls. `floor` keeps a content-sized scroller (narrow windows) from growing them.
const scrollerHeight = ref(0)
const hourPx = computed(() =>
  Math.max(MIN_HOUR_PX, Math.floor((scrollerHeight.value - PAD_PX) / hours.value.length))
)
const top = (at: number) => (hourOf(at) - range.value.from) * hourPx.value
const box = (event: AgendaTimedEvent) => eventBox(event, top)

const blocks = computed(() => lanes(view.value.grid))
const nowTop = computed(() => (isToday.value ? top(props.now) : undefined))
const spots = computed(() =>
  freeSpots(daySummary(agenda.value.timed, day.value, isToday.value ? props.now : day.value).free, view.value.grid, top)
)

const blockClass = (event: AgendaTimedEvent) => {
  if (event.special) return 'border-dashed border-muted bg-elevated/40 text-muted'
  if (event.status === 'finished') return 'border-muted bg-elevated/60 opacity-50'
  return ['border-primary bg-primary/10', event.status === 'now' ? 'ring-2 ring-primary' : '']
}
const canJoin = (event: AgendaTimedEvent) =>
  isToday.value && event.joinable && !event.special && event.status !== 'finished'

const bandLabel = (band: Band) =>
  band.from !== undefined
    ? `from ${time.format(band.from)}`
    : band.until !== undefined
      ? `until ${time.format(band.until)}`
      : 'All day'

// Scroll to an hour before now (or before the first event) when the day shown changes.
// The scrolling element is the viewport of <AppScrollArea>.
const scroller = ref<{ viewport?: HTMLElement }>()
const scroll = async () => {
  await nextTick()
  const target = nowTop.value ?? top(view.value.grid[0]?.start ?? day.value + 9 * HOUR)
  scroller.value?.viewport?.scrollTo({ top: Math.max(0, target - hourPx.value) })
}
watch(tab, scroll)
let observer: ResizeObserver | undefined
onMounted(() => {
  const viewport = scroller.value?.viewport
  if (viewport) {
    observer = new ResizeObserver(([entry]) => {
      scrollerHeight.value = entry?.contentRect.height ?? 0
    })
    observer.observe(viewport)
  }
  void scroll()
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <UCard
    class="flex flex-col lg:min-h-0"
    :ui="{ body: 'p-0 sm:p-0 lg:min-h-0 lg:flex-1' }"
    data-test="agenda-grid"
  >
    <template #header>
      <div class="flex flex-wrap items-center gap-3">
        <UIcon
          name="i-lucide-calendar-days"
          class="size-5 shrink-0 text-primary"
        />
        <div class="flex rounded-md bg-elevated p-0.5 text-sm">
          <button
            v-for="option in TABS"
            :key="option"
            type="button"
            class="rounded px-3 py-1 capitalize"
            :class="tab === option ? 'bg-default font-medium shadow-sm' : 'text-muted'"
            :disabled="option === 'tomorrow' && !tomorrow"
            :data-test="`agenda-tab-${option}`"
            @click="picked = option"
          >
            {{ option }}
          </button>
        </div>
        <span class="text-sm text-muted">{{ dayLabel.format(day) }}</span>
      </div>
      <p
        v-if="tab === 'tomorrow' && todayDone && !picked"
        class="mt-3 text-sm text-muted"
      >
        No more meetings today. Here's tomorrow.
      </p>
      <p
        v-if="view.grid.length === 0"
        class="mt-3 text-sm text-muted"
      >
        No timed events {{ isToday ? 'today' : 'tomorrow' }}.
      </p>
      <div
        v-if="view.bands.length > 0"
        class="mt-3 flex flex-wrap gap-1.5"
      >
        <span
          v-for="band in view.bands"
          :key="`${band.title}-${band.from}-${band.until}`"
          class="rounded bg-elevated px-2 py-0.5 text-xs"
          data-test="agenda-band"
        >
          {{ band.title }}<template v-if="band.count > 1"> ×{{ band.count }}</template>
          <span class="text-muted"> · {{ bandLabel(band) }}</span>
        </span>
      </div>
    </template>

    <!-- AppScrollArea comes from the core layer: its scrollbar shows only while scrolling. -->
    <AppScrollArea
      ref="scroller"
      class="max-h-[60vh] lg:h-full lg:max-h-none"
      viewport-class="py-3"
    >
      <div
        class="relative mr-3 ml-14"
        :style="{ height: `${hours.length * hourPx}px` }"
      >
        <div
          v-for="hour in hours"
          :key="hour"
          class="absolute inset-x-0 border-t border-default"
          :style="{ top: `${(hour - range.from) * hourPx}px` }"
        >
          <span class="absolute -top-2 -left-12 text-xs text-muted tabular-nums">{{ String(hour).padStart(2, '0') }}:00</span>
        </div>

        <div
          v-for="{ event, lane, lanes: count } in blocks"
          :key="event.id"
          class="absolute overflow-hidden rounded-md border-l-4 px-2 py-1 text-xs"
          :class="blockClass(event)"
          :style="{
            top: `${box(event).top}px`,
            height: `${box(event).height}px`,
            left: `calc(${(lane / count) * 100}% + 2px)`,
            width: `calc(${100 / count}% - 4px)`
          }"
          :data-status="event.status"
          data-test="agenda-event"
        >
          <div class="flex items-start gap-1">
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">
                {{ event.title }}
                <span
                  v-if="event.end - event.start <= HOUR / 2"
                  class="font-normal text-muted"
                >{{ time.format(event.start) }}</span>
              </p>
              <p
                v-if="event.end - event.start > HOUR / 2"
                class="truncate text-muted tabular-nums"
              >
                {{ time.format(event.start) }} – {{ time.format(event.end) }}
                <template v-if="isToday && event.status === 'next'">
                  · Next
                </template>
              </p>
            </div>
            <UButton
              v-if="canJoin(event)"
              icon="i-lucide-video"
              size="xs"
              :variant="event.status === 'now' ? 'solid' : 'ghost'"
              :disabled="busy"
              aria-label="Join"
              data-test="agenda-join"
              @click="emit('join', event.id)"
            />
          </div>
        </div>

        <slot
          name="overlay"
          :day="day"
          :spots="spots"
        />

        <div
          v-if="nowTop !== undefined && nowTop >= 0 && nowTop <= hours.length * hourPx"
          class="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-error"
          :style="{ top: `${nowTop}px` }"
        >
          <span class="absolute -top-1 -left-1.5 size-2.5 rounded-full bg-error" />
        </div>
      </div>
    </AppScrollArea>
  </UCard>
</template>

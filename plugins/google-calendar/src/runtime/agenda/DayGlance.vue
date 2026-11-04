<script setup lang="ts">
// "Your day at a glance" of the Home dashboard: how many meetings, the time in them, the free
// time left (blocks of 30 minutes or more between 9:00 and 18:00), a day bar from 8 to 20 and
// the free blocks. Special events are not meetings, but they are not free time either.
import type { TodayAgenda } from '../../agenda'
import { clockHour, daySummary, duration } from '../../day-view'
import { dayLabel, time } from './format'

const props = defineProps<{
  agenda: TodayAgenda
  /** The start of the local day shown. */
  day: number
  /** Today's time, to count free time from and mark on the bar; unset for tomorrow. */
  now?: number
}>()

const BAR_FROM = 8
const BAR_TO = 20
const TICKS = [8, 10, 12, 14, 16, 18, 20]

const summary = computed(() => daySummary(props.agenda.timed, props.day, props.now ?? props.day))
const pct = (at: number) =>
  Math.min(100, Math.max(0, ((clockHour(at, props.day) - BAR_FROM) / (BAR_TO - BAR_FROM)) * 100))
</script>

<template>
  <UCard data-test="agenda-glance">
    <template #header>
      <div class="flex items-center gap-2">
        <UIcon
          name="i-lucide-gauge"
          class="size-5 shrink-0 text-primary"
        />
        <span class="font-medium">{{ now === undefined ? 'Tomorrow at a glance' : 'Your day at a glance' }}</span>
      </div>
      <p class="mt-1 text-xs text-muted">
        {{ dayLabel.format(day) }}
      </p>
    </template>

    <div class="grid grid-cols-3 gap-3">
      <div class="rounded-lg bg-elevated p-3">
        <p class="text-xl font-semibold tabular-nums">
          {{ summary.meetings }}
        </p>
        <p class="text-xs text-muted">
          {{ summary.meetings === 1 ? 'meeting' : 'meetings' }}
        </p>
      </div>
      <div class="rounded-lg bg-elevated p-3">
        <p class="text-xl font-semibold tabular-nums">
          {{ duration(summary.inMeetings) }}
        </p>
        <p class="text-xs text-muted">
          in meetings
        </p>
      </div>
      <div class="rounded-lg bg-elevated p-3">
        <p class="text-xl font-semibold tabular-nums">
          {{ duration(summary.freeTotal) }}
        </p>
        <p class="text-xs text-muted">
          {{ now === undefined ? 'free 9–18' : 'free left' }}
        </p>
      </div>
    </div>

    <div class="mt-5">
      <div class="relative h-6 rounded bg-elevated">
        <div
          v-for="[start, end] in summary.busy"
          :key="start"
          class="absolute inset-y-0 rounded bg-primary/70"
          :style="{ left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` }"
        />
        <div
          v-if="now !== undefined"
          class="absolute -inset-y-1 w-0.5 bg-error"
          :style="{ left: `${pct(now)}%` }"
        />
      </div>
      <div class="mt-1 flex justify-between text-[10px] text-muted tabular-nums">
        <span
          v-for="hour in TICKS"
          :key="hour"
        >{{ hour }}</span>
      </div>
    </div>

    <div class="mt-5">
      <p class="mb-2 text-sm font-medium">
        Free blocks
      </p>
      <p
        v-if="summary.free.length === 0"
        class="text-sm text-muted"
      >
        No free block of 30 min or more{{ now === undefined ? '' : ' left' }}.
      </p>
      <ul class="space-y-1">
        <li
          v-for="[start, end] in summary.free"
          :key="start"
          class="flex justify-between rounded-md px-2 py-1 text-sm hover:bg-elevated"
          data-test="agenda-free-block"
        >
          <span class="tabular-nums">{{ time.format(start) }} – {{ time.format(end) }}</span>
          <span class="text-muted">{{ duration(end - start) }}</span>
        </li>
      </ul>
    </div>
  </UCard>
</template>

<script setup lang="ts">
// The Now / Next card of the Home dashboard: the regular event under way (or the next one) with
// a countdown and a big Join; once today's regular events are over, "Take a breath" and how
// tomorrow starts. Special events (out of office, focus time…) never take the card.
import type { TodayAgenda } from '../../agenda'
import { duration, isDayDone, nowCard } from '../../day-view'
import { time } from './format'

const props = defineProps<{ today: TodayAgenda, tomorrow?: TodayAgenda, now: number, busy: boolean }>()
const emit = defineEmits<{ join: [id: string] }>()

const card = computed(() => nowCard(props.today.timed))
const hasMeetings = computed(() => props.today.timed.some((event) => !event.special))
const done = computed(() => isDayDone(props.today.timed, props.now))
const tomorrowStart = computed(() => props.tomorrow?.timed.find((event) => !event.special))
const progress = computed(() => {
  const hero = card.value.hero
  return hero?.status === 'now' ? ((props.now - hero.start) / (hero.end - hero.start)) * 100 : 0
})
</script>

<template>
  <div
    v-if="card.hero && !done"
    class="rounded-xl border border-primary/40 bg-primary/10 p-6"
    :data-status="card.hero.status"
    data-test="agenda-now-card"
  >
    <p class="text-xs font-semibold tracking-wide text-primary uppercase">
      {{
        card.hero.status === 'now'
          ? `Now · ends in ${duration(card.hero.end - now)}`
          : `Up next · in ${duration(card.hero.start - now)}`
      }}
    </p>
    <p class="mt-2 text-2xl font-semibold">
      {{ card.hero.title }}
    </p>
    <p class="mt-1 text-sm text-muted tabular-nums">
      {{ time.format(card.hero.start) }} – {{ time.format(card.hero.end) }}
      <template v-if="card.hero.organizer">
        · {{ card.hero.organizer }}
      </template>
    </p>
    <div
      v-if="card.hero.status === 'now'"
      class="mt-4 h-1 overflow-hidden rounded-full bg-primary/20"
    >
      <div
        class="h-full bg-primary"
        :style="{ width: `${progress}%` }"
      />
    </div>
    <div class="mt-5 flex flex-wrap items-center gap-3">
      <UButton
        v-if="card.hero.joinable"
        label="Join"
        icon="i-lucide-video"
        size="xl"
        :disabled="busy"
        data-test="agenda-join"
        @click="emit('join', card.hero.id)"
      />
      <p
        v-if="card.alongside.length > 0"
        class="text-sm text-muted"
      >
        {{ card.hero.status === 'now' ? 'Also now' : 'Also then' }}: {{ card.alongside.map((event) => event.title).join(', ') }}
      </p>
      <p
        v-else-if="card.then"
        class="text-sm text-muted"
      >
        Then {{ card.then.title }} at {{ time.format(card.then.start) }}
      </p>
    </div>
  </div>

  <div
    v-else
    class="rounded-xl border border-default bg-elevated/50 p-6"
    :data-test="hasMeetings ? 'agenda-done' : 'agenda-empty'"
  >
    <p class="text-xs font-semibold tracking-wide text-muted uppercase">
      {{ hasMeetings ? 'Done for today' : 'Nothing scheduled today' }}
    </p>
    <p class="mt-2 text-2xl font-semibold">
      Take a breath
    </p>
    <p class="mt-1 text-sm text-muted">
      <template v-if="tomorrowStart">
        Tomorrow starts at {{ time.format(tomorrowStart.start) }} with {{ tomorrowStart.title }}.
      </template>
      <template v-else-if="tomorrow">
        Nothing on your calendar tomorrow either.
      </template>
    </p>
  </div>
</template>

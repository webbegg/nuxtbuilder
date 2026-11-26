<script setup lang="ts">
// <AssistantBriefing> (registered with `ctx.addComponentsDir` in module.ts): Home's day assistant,
// a card that briefs the day when asked. "Brief my day" reads today's agenda, the unread GitHub and
// Jira items, the open tickets, pull requests and the planner's placements, asks Claude through
// ai-chat's `ask` and shows its summary, the inbox items that deserve attention, and a day plan
// checked against the real free spots. Nothing is asked of Claude until the button is pressed: each
// briefing uses the user's Claude usage. The inbox lists the items with Snooze and Discard (local
// only) and the ones set aside under "Hidden"; "Apply to planner" adds the plan to the planner's
// placements; follow-up questions resume the briefing's session. Claude's text and GitHub and Jira's
// are untrusted: all of it is shown as plain text, never as HTML.
import { daySummary } from '@nuxtbuilder/plugin-google-calendar/day-view'
import { spotKey, type Placements } from '@nuxtbuilder/plugin-planner/planner'
import {
  applyOutcome,
  applyToPlanner,
  askFollowup,
  brief,
  buildDay,
  createGeneration,
  droppedSummary,
  emptyPlanMessage,
  failureMessage,
  fetchSources,
  openTarget,
  plainText,
  problemLines,
  splitInbox,
  triageItem,
  unavailableLabels,
  type BriefResult,
  type Day,
  type Invoke,
  type TriageAction
} from '../../day'
import type { InboxItem } from '../../inbox'
import type { Triage } from '../../triage'

const emit = defineEmits<{
  /** The plan was saved; `placements` are all the planner now holds. */
  applied: [placements: Placements]
}>()

type Channel = Parameters<DesktopApi['invoke']>[0]

const desktop = useDesktop()
const toast = useToast()
const settings = useSettings()
// Claude's errors (ai-chat's `ask`) point to its Settings page, named after the plugin; without
// ai-chat, Settings opens at General.
const CLAUDE_SETTINGS = 'ai-chat'
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

const invoke: Invoke = (channel, ...args) =>
  desktop ? desktop.invoke(channel as Channel, ...args) : Promise.reject(new Error('The assistant works only in the desktop app.'))

const loading = ref(false)
const day = shallowRef<Day>()
const triage = shallowRef<Triage>({})
const result = shallowRef<BriefResult>()
const error = ref<string>()
const session = ref<string>()

const inbox = computed(() => (day.value ? splitInbox(day.value.inbox.items, triage.value, day.value.now) : { shown: [], hidden: [] }))
const showHidden = ref(false)
const itemByKey = computed(() => new Map((day.value?.inbox.items ?? []).map((item) => [item.key, item])))
const highlights = computed(() =>
  (result.value?.briefing.highlights ?? []).flatMap(({ key, why }) => {
    const item = itemByKey.value.get(key)
    return item && inbox.value.shown.includes(item) ? [{ item, why }] : []
  })
)
const unavailable = computed(() => (day.value ? unavailableLabels(day.value) : []))
const problems = computed(() => (day.value ? problemLines(day.value.problems) : []))
const summary = computed(() => (result.value ? plainText(result.value.briefing.summary) : ''))
const skipped = computed(() => droppedSummary(result.value?.dropped ?? []))

const applying = ref(false)
const applied = ref(false)
const appliedNote = ref<string>()
const applyError = ref<string>()

const question = ref('')
const asking = ref(false)
const askError = ref<string>()
const turns = ref<{ question: string, answer: string }[]>([])

// A follow-up or an Apply started for an earlier briefing must not write into the new one.
const briefings = createGeneration()

async function briefDay(): Promise<void> {
  if (loading.value) return
  loading.value = true
  briefings.next()
  error.value = undefined
  result.value = undefined
  session.value = undefined
  applied.value = false
  appliedNote.value = undefined
  applyError.value = undefined
  applying.value = false
  asking.value = false
  askError.value = undefined
  turns.value = []
  try {
    const now = Date.now()
    const sources = await fetchSources(invoke)
    day.value = buildDay(sources, now, (timed, start, from) => daySummary(timed, start, from).free)
    triage.value = sources.triage
    const briefed = await brief(invoke, day.value)
    result.value = briefed
    session.value = briefed.session
  } catch (cause) {
    error.value = failureMessage(cause)
  } finally {
    loading.value = false
  }
}

async function triaged(item: InboxItem, action: TriageAction): Promise<void> {
  try {
    // The answered triage is the whole state: the lists update from it at once.
    triage.value = await triageItem(invoke, item, action)
  } catch (cause) {
    toast.add({ title: 'Could not update the inbox', description: failureMessage(cause), color: 'error' })
  }
}

async function open(item: InboxItem): Promise<void> {
  const target = openTarget(item)
  if (!target) return
  try {
    await invoke(target.channel, target.arg)
  } catch (cause) {
    toast.add({ title: 'Could not open it', description: failureMessage(cause), color: 'error' })
  }
}

async function apply(): Promise<void> {
  if (!result.value || applying.value || applied.value) return
  applying.value = true
  applyError.value = undefined
  const generation = briefings.current()
  try {
    const { accepted } = result.value
    const saved = await applyToPlanner(invoke, accepted)
    // The planner changed whatever briefing the user is on now: tell the page either way.
    emit('applied', saved)
    if (!briefings.isCurrent(generation)) return
    // The planner answers what it stored: it can keep less than was sent (the day may have changed).
    const outcome = applyOutcome(accepted, saved)
    if (outcome.kept === 0) {
      applyError.value = outcome.message
    } else {
      applied.value = true
      appliedNote.value = outcome.message
    }
  } catch (cause) {
    if (briefings.isCurrent(generation)) applyError.value = failureMessage(cause)
  } finally {
    if (briefings.isCurrent(generation)) applying.value = false
  }
}

async function ask(): Promise<void> {
  const text = question.value.trim()
  if (!text || asking.value) return
  asking.value = true
  askError.value = undefined
  const generation = briefings.current()
  try {
    const reply = await askFollowup(invoke, session.value, text)
    if (!briefings.isCurrent(generation)) return
    session.value = reply.session
    turns.value.push({ question: text, answer: plainText(reply.answer) })
    question.value = ''
  } catch (cause) {
    if (briefings.isCurrent(generation)) askError.value = failureMessage(cause)
  } finally {
    if (briefings.isCurrent(generation)) asking.value = false
  }
}
</script>

<template>
  <UCard
    class="shrink-0"
    data-test="assistant-briefing"
    :ui="{ body: day || loading || error ? undefined : 'hidden' }"
  >
    <template #header>
      <div class="flex items-center gap-3">
        <UIcon
          name="i-lucide-sparkles"
          class="size-5 shrink-0 text-primary"
        />
        <div class="min-w-0 flex-1">
          <span class="font-medium">Day assistant</span>
          <p class="text-xs text-muted">
            Briefs your day from your calendar, GitHub and Jira with Claude. Each briefing uses your Claude usage.
          </p>
        </div>
        <UButton
          :label="result ? 'Brief again' : 'Brief my day'"
          icon="i-lucide-sparkles"
          :loading="loading"
          :disabled="!desktop || asking || applying"
          data-test="assistant-brief"
          @click="briefDay"
        />
      </div>
    </template>

    <div class="flex flex-col gap-4">
      <p
        v-if="loading"
        class="flex items-center gap-2 text-sm text-muted"
        data-test="assistant-loading"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="size-4 animate-spin"
        />
        Reading your day and asking Claude…
      </p>

      <div
        v-if="error"
        class="flex flex-wrap items-center gap-3 text-sm"
        data-test="assistant-error"
      >
        <p class="min-w-0 flex-1 text-error">
          {{ error }}
        </p>
        <UButton
          label="Open Settings"
          icon="i-lucide-settings"
          size="xs"
          variant="subtle"
          color="neutral"
          data-test="assistant-settings"
          @click="settings.open(CLAUDE_SETTINGS)"
        />
      </div>

      <p
        v-if="unavailable.length > 0"
        class="text-xs text-muted"
        data-test="assistant-unavailable"
      >
        Left out (not connected): {{ unavailable.join(', ') }}.
      </p>

      <ul
        v-if="problems.length > 0"
        class="flex flex-col gap-0.5 text-xs text-warning"
        data-test="assistant-problems"
      >
        <li
          v-for="line in problems"
          :key="line"
        >
          {{ line }}
        </li>
      </ul>

      <template v-if="result">
        <p
          class="text-sm whitespace-pre-line"
          data-test="assistant-summary"
        >
          {{ summary }}
        </p>

        <section
          v-if="highlights.length > 0"
          data-test="assistant-highlights"
        >
          <h3 class="mb-1 text-xs font-medium text-muted">
            Needs your attention
          </h3>
          <ul class="flex flex-col gap-1 text-sm">
            <li
              v-for="{ item, why } in highlights"
              :key="item.key"
              class="flex items-start gap-2"
              data-test="assistant-highlight"
            >
              <UIcon
                name="i-lucide-star"
                class="mt-0.5 size-4 shrink-0 text-primary"
              />
              <span class="min-w-0 flex-1">
                <button
                  v-if="openTarget(item)"
                  type="button"
                  class="font-medium hover:underline"
                  @click="open(item)"
                >{{ item.title }}</button>
                <span
                  v-else
                  class="font-medium"
                >{{ item.title }}</span>
                <span class="text-muted"> · {{ why }}</span>
              </span>
            </li>
          </ul>
        </section>

        <section data-test="assistant-plan">
          <div class="mb-1 flex items-center gap-2">
            <h3 class="flex-1 text-xs font-medium text-muted">
              Proposed plan
            </h3>
            <UButton
              v-if="result.accepted.length > 0"
              :label="applied ? 'Applied' : 'Apply to planner'"
              :icon="applied ? 'i-lucide-check' : 'i-lucide-calendar-check'"
              size="xs"
              :loading="applying"
              :disabled="applied"
              data-test="assistant-apply"
              @click="apply"
            />
          </div>
          <ul
            v-if="result.accepted.length > 0"
            class="flex flex-col gap-1.5 text-sm"
          >
            <li
              v-for="entry in result.accepted"
              :key="`${entry.task.id}-${spotKey(entry.spot)}`"
              class="rounded-md border-l-4 bg-elevated/40 px-3 py-1.5"
              :class="entry.task.source === 'jira' ? 'border-sky-500' : 'border-violet-500'"
              data-test="assistant-plan-entry"
            >
              <p class="truncate">
                <span class="font-mono text-xs text-muted">{{ entry.task.label }}</span> {{ entry.task.title }}
              </p>
              <p class="text-xs text-muted tabular-nums">
                {{ time.format(entry.spot.start) }} – {{ time.format(entry.spot.end) }}<template v-if="entry.why"> · {{ entry.why }}</template>
              </p>
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-muted"
            data-test="assistant-plan-empty"
          >
            {{ emptyPlanMessage(Boolean(day?.calendar), result?.dropped ?? []) }}
          </p>
          <p
            v-if="skipped"
            class="mt-1 text-xs text-muted"
            data-test="assistant-plan-skipped"
          >
            {{ skipped }}
          </p>
          <p
            v-if="applied"
            class="mt-1 text-xs text-success"
            data-test="assistant-applied"
          >
            {{ appliedNote }}
          </p>
          <p
            v-if="applyError"
            class="mt-1 text-xs text-error"
            data-test="assistant-apply-error"
          >
            {{ applyError }}
          </p>
        </section>
      </template>

      <section
        v-if="day"
        data-test="assistant-inbox"
      >
        <div class="mb-1 flex items-center gap-2">
          <h3 class="flex-1 text-xs font-medium text-muted">
            Inbox ({{ inbox.shown.length }})
          </h3>
          <UButton
            v-if="inbox.hidden.length > 0"
            :label="`Hidden (${inbox.hidden.length})`"
            :icon="showHidden ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
            size="xs"
            variant="ghost"
            color="neutral"
            data-test="assistant-hidden-toggle"
            @click="showHidden = !showHidden"
          />
        </div>
        <p
          v-if="inbox.shown.length === 0"
          class="text-sm text-muted"
          data-test="assistant-inbox-empty"
        >
          Nothing waiting for you.
        </p>
        <ul
          v-else
          class="-mx-4 divide-y divide-default sm:-mx-6"
        >
          <AssistantInboxRow
            v-for="item in inbox.shown"
            :key="item.key"
            :item="item"
            @snooze="triaged(item, { type: 'snooze', preset: $event })"
            @discard="triaged(item, { type: 'discard' })"
            @open="open(item)"
          />
        </ul>
        <ul
          v-if="showHidden && inbox.hidden.length > 0"
          class="-mx-4 mt-2 divide-y divide-default bg-elevated/30 sm:-mx-6"
          data-test="assistant-hidden"
        >
          <AssistantInboxRow
            v-for="item in inbox.hidden"
            :key="item.key"
            :item="item"
            hidden
            @restore="triaged(item, { type: 'restore' })"
            @open="open(item)"
          />
        </ul>
      </section>

      <section
        v-if="result && session"
        class="flex flex-col gap-2"
        data-test="assistant-followup"
      >
        <div
          v-for="(turn, index) in turns"
          :key="index"
          class="flex flex-col gap-1 text-sm"
          data-test="assistant-turn"
        >
          <p class="font-medium whitespace-pre-line">
            {{ turn.question }}
          </p>
          <p class="whitespace-pre-line">
            {{ turn.answer }}
          </p>
        </div>
        <form
          class="flex gap-2"
          @submit.prevent="ask"
        >
          <UInput
            v-model="question"
            class="flex-1"
            placeholder="Ask about your day…"
            :disabled="asking"
            data-test="assistant-question"
          />
          <UButton
            type="submit"
            label="Ask"
            icon="i-lucide-send"
            :loading="asking"
            :disabled="question.trim() === ''"
            data-test="assistant-ask"
          />
        </form>
        <div
          v-if="askError"
          class="flex flex-wrap items-center gap-3 text-sm"
          data-test="assistant-ask-error"
        >
          <p class="min-w-0 flex-1 text-error">
            {{ askError }}
          </p>
          <UButton
            label="Open Settings"
            icon="i-lucide-settings"
            size="xs"
            variant="subtle"
            color="neutral"
            @click="settings.open(CLAUDE_SETTINGS)"
          />
        </div>
      </section>
    </div>
  </UCard>
</template>

<script setup lang="ts">
// <GithubPullRequests> (registered with `ctx.addComponentsDir` in module.ts): the user's open pull
// requests from the GitHub CLI, as a card in the style of the Home dashboard, grouped by who has
// to act: "Your move" (reviews requested from the user, the user's pull requests with changes
// requested) and "Waiting on others". It reads by invoke on mount, on window focus and every two
// minutes, and emits `attention` with the "Your move" count after each read. The `header` slot
// replaces the title; the list scrolls inside the card when the card is given a height.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { GITHUB_CHANNELS, lanes, type ChecksState, type GithubChannel, type PullRequestList } from '../../github'

const REFRESH_MS = 120_000

const emit = defineEmits<{ attention: [count: number] }>()

const desktop = useDesktop()
const list = ref<PullRequestList>()
const loadError = ref<string>()
const { run, error: openError } = useAsyncAction()

const invoke = async <T>(channel: GithubChannel, ...args: unknown[]) =>
  (await desktop?.invoke(channel, ...args)) as T | undefined

const grouped = computed(() => (list.value?.source === 'gh' ? lanes(list.value) : undefined))
const groups = computed(() =>
  grouped.value
    ? [
        { title: 'Your move', rows: grouped.value.yourMove },
        { title: 'Waiting on others', rows: grouped.value.waiting }
      ].filter((group) => group.rows.length > 0)
    : []
)

// A column shows when any row has something in it, so every row keeps the same columns.
const rows = computed(() => groups.value.flatMap((group) => group.rows))
const showApprovals = computed(() => rows.value.some((row) => row.pr.approvals > 0))
const showComments = computed(() => rows.value.some((row) => row.pr.comments > 0))

async function load(): Promise<void> {
  try {
    list.value = await invoke<PullRequestList>(GITHUB_CHANNELS.pullRequests)
    loadError.value = undefined
  } catch (cause) {
    loadError.value = errorMessage(cause)
  }
  emit('attention', grouped.value?.yourMove.length ?? 0)
}

const open = (url: string) => run(async () => invoke(GITHUB_CHANNELS.open, url))

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

const CHECK_ICONS: Record<ChecksState, string> = {
  pass: 'i-lucide-circle-check',
  fail: 'i-lucide-circle-x',
  pending: 'i-lucide-loader-circle',
  none: ''
}
const CHECK_COLORS: Record<ChecksState, string> = {
  pass: 'text-success',
  fail: 'text-error',
  pending: 'text-warning',
  none: ''
}
const CHECK_LABELS: Record<ChecksState, string> = {
  pass: 'checks pass',
  fail: 'checks fail',
  pending: 'checks running',
  none: ''
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  void load()
  window.addEventListener('focus', load)
  timer = setInterval(load, REFRESH_MS)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', load)
  clearInterval(timer)
})
</script>

<template>
  <UCard
    class="flex flex-col"
    :ui="{ body: ['min-h-0 flex-1 overflow-y-auto', groups.length ? 'p-0 sm:p-0' : ''].join(' ') }"
    data-test="github-pull-requests"
  >
    <template #header>
      <slot name="header">
        <div class="flex items-center gap-2">
          <UIcon
            name="i-lucide-git-pull-request"
            class="size-5 shrink-0 text-primary"
          />
          <span class="font-medium">Your pull requests</span>
        </div>
      </slot>
    </template>

    <p
      v-if="!desktop"
      class="text-sm text-muted"
    >
      Pull requests show only in the desktop app.
    </p>
    <p
      v-else-if="loadError"
      class="text-sm text-error"
      data-test="github-pull-requests-error"
    >
      {{ loadError }}
    </p>
    <p
      v-else-if="list?.source === 'none'"
      class="text-sm text-muted"
      data-test="github-pull-requests-connect"
    >
      Install the GitHub CLI and sign in (<code>gh auth login</code>) to see your pull requests.
    </p>
    <p
      v-else-if="grouped && groups.length === 0"
      class="text-sm text-muted"
      data-test="github-pull-requests-empty"
    >
      No reviews are requested from you, and you have no open pull requests.
    </p>
    <p
      v-else-if="!grouped"
      class="text-sm text-muted"
    >
      Loading pull requests…
    </p>

    <template v-if="!loadError">
      <section
        v-for="group in groups"
        :key="group.title"
        class="not-first:border-t not-first:border-default"
        data-test="github-lane"
      >
        <div class="flex items-center gap-2 bg-elevated/40 px-4 py-1.5 text-xs font-medium text-muted sm:px-6">
          {{ group.title }}
          <span class="text-dimmed">{{ group.rows.length }}</span>
        </div>
        <ul class="divide-y divide-default">
          <li
            v-for="row in group.rows"
            :key="row.pr.url"
          >
            <button
              type="button"
              class="flex w-full items-start gap-3 px-4 py-2 text-start text-sm hover:bg-elevated/60 sm:px-6"
              :title="[
                `${row.pr.repo}#${row.pr.number}`,
                `by ${row.pr.author}`,
                row.pr.approvals && plural(row.pr.approvals, 'approval'),
                row.pr.comments && plural(row.pr.comments, 'comment'),
                CHECK_LABELS[row.pr.checks]
              ].filter(Boolean).join(' · ')"
              data-test="github-pull-request"
              :data-task-id="`github:${row.pr.repo}#${row.pr.number}`"
              data-task-source="github"
              :data-task-label="`${row.pr.repo.split('/').pop()}#${row.pr.number}`"
              :data-task-title="row.pr.title"
              @click="open(row.pr.url)"
            >
              <UIcon
                :name="row.mine ? 'i-lucide-git-pull-request-arrow' : 'i-lucide-eye'"
                class="mt-0.5 size-4 shrink-0 text-muted"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ row.pr.title }}</span>
                <span class="flex items-center gap-2 text-xs text-muted">
                  <span class="min-w-0 flex-1 truncate">
                    <span class="font-mono">{{ row.pr.repo.split('/').pop() }}#{{ row.pr.number }}</span>
                    · {{ row.reason }}
                  </span>
                  <span
                    v-if="showApprovals"
                    class="flex w-8 shrink-0 items-center gap-0.5 text-success tabular-nums"
                    :class="{ invisible: !row.pr.approvals }"
                    :aria-label="plural(row.pr.approvals, 'approval')"
                    data-test="github-approvals"
                  >
                    <UIcon
                      name="i-lucide-thumbs-up"
                      class="size-3.5"
                    />{{ row.pr.approvals }}
                  </span>
                  <span
                    v-if="showComments"
                    class="flex w-8 shrink-0 items-center gap-0.5 tabular-nums"
                    :class="{ invisible: !row.pr.comments }"
                    :aria-label="plural(row.pr.comments, 'comment')"
                    data-test="github-comments"
                  >
                    <UIcon
                      name="i-lucide-message-square"
                      class="size-3.5"
                    />{{ row.pr.comments }}
                  </span>
                  <UIcon
                    v-if="row.pr.checks !== 'none'"
                    :name="CHECK_ICONS[row.pr.checks]"
                    class="size-3.5 shrink-0"
                    :class="CHECK_COLORS[row.pr.checks]"
                    :aria-label="CHECK_LABELS[row.pr.checks]"
                  />
                  <span
                    v-else
                    class="size-3.5 shrink-0"
                  />
                </span>
              </span>
            </button>
          </li>
        </ul>
      </section>
    </template>

    <p
      v-if="openError"
      class="px-4 py-2 text-sm text-error sm:px-6"
    >
      {{ openError }}
    </p>
  </UCard>
</template>

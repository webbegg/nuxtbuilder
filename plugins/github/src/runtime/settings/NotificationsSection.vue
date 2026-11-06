<script setup lang="ts">
// Registered with `ctx.addSettingsSection('notifications', …)` in module.ts: the "New GitHub pull
// requests" switch and the watched repositories, each with "New PRs" and "Review requests".
// Repositories are added from the ones the GitHub CLI account can see. The check itself runs in
// the main module (see src/main.ts) every 2 minutes while the app runs.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import {
  GITHUB_CHANNELS,
  MAX_WATCHED_REPOSITORIES,
  type GithubNotificationSettings,
  type GithubNotificationState,
  type Repository,
  type RepositoryList,
  type WatchedRepository
} from '../../github'

const desktop = useDesktop()
const state = ref<GithubNotificationState>()
const repositories = ref<Repository[]>([])
const { run, busy, error } = useAsyncAction()

/** The repository picked in "Add repository"; cleared once it is added. */
const picked = ref<string>()

const watched = computed(() => new Set(state.value?.repositories.map(({ repo }) => repo)))
const addable = computed(() =>
  repositories.value
    .filter(({ name }) => !watched.value.has(name))
    .map(({ name, description }) => ({ label: name, value: name, description }))
)
const disabled = computed(() => busy.value || !state.value?.available)
const full = computed(() => (state.value?.repositories.length ?? 0) >= MAX_WATCHED_REPOSITORIES)

async function load(): Promise<void> {
  if (!desktop) return
  try {
    state.value = (await desktop.invoke(GITHUB_CHANNELS.notificationSettings)) as GithubNotificationState
    if (!state.value.available) return
    const list = (await desktop.invoke(GITHUB_CHANNELS.repositories)) as RepositoryList
    repositories.value = list.source === 'gh' ? list.repositories : []
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

/** Saves the settings with `change` applied, as plain objects: IPC cannot clone a reactive proxy. */
const save = (change: (settings: GithubNotificationSettings) => GithubNotificationSettings) =>
  run(async () => {
    if (!desktop || !state.value) return
    const current: GithubNotificationSettings = {
      newPullRequests: state.value.newPullRequests,
      repositories: state.value.repositories.map(({ repo, newPullRequests, reviewRequests }) => ({
        repo,
        newPullRequests,
        reviewRequests
      }))
    }
    state.value = (await desktop.invoke(GITHUB_CHANNELS.setNotificationSettings, change(current))) as GithubNotificationState
  })

const toggle = (newPullRequests: boolean) => save((settings) => ({ ...settings, newPullRequests }))

async function add(repo: string | undefined): Promise<void> {
  if (repo === undefined) return
  await save((settings) => ({
    ...settings,
    repositories: [...settings.repositories, { repo, newPullRequests: true, reviewRequests: true }]
  }))
  picked.value = undefined
}

const remove = (repo: string) =>
  save((settings) => ({ ...settings, repositories: settings.repositories.filter((watched) => watched.repo !== repo) }))

const check = (repo: string, box: 'newPullRequests' | 'reviewRequests', value: boolean) =>
  save((settings) => ({
    ...settings,
    repositories: settings.repositories.map((watched): WatchedRepository =>
      watched.repo === repo ? { ...watched, [box]: value } : watched
    )
  }))

onMounted(load)
</script>

<template>
  <UCard v-if="desktop">
    <template #header>
      <span class="font-medium">GitHub</span>
    </template>

    <div
      v-if="state"
      class="flex flex-col gap-4"
    >
      <USwitch
        :model-value="state.newPullRequests"
        :disabled="disabled"
        label="New GitHub pull requests"
        description="Only in the repositories listed below."
        data-test="github-new-pull-requests"
        @update:model-value="toggle"
      />

      <p
        v-if="!state.available"
        class="text-sm text-muted"
        data-test="github-unavailable"
      >
        Sign in to GitHub in Integrations first.
      </p>

      <div
        class="flex flex-col gap-2"
        :class="{ 'opacity-50': !state.newPullRequests }"
      >
        <div class="flex items-center justify-between gap-4">
          <div>
            <p class="text-sm font-medium text-highlighted">
              Repositories
            </p>
            <p class="text-xs text-muted">
              The GitHub repositories that notify you.
            </p>
          </div>
          <USelectMenu
            :model-value="picked"
            :items="addable"
            value-key="value"
            placeholder="Add repository"
            icon="i-lucide-plus"
            class="w-56"
            :disabled="disabled || full"
            data-test="github-add-repository"
            @update:model-value="add"
          />
        </div>

        <ul
          v-if="state.repositories.length > 0"
          class="divide-y divide-default rounded-md border border-default"
        >
          <li
            v-for="repository in state.repositories"
            :key="repository.repo"
            class="flex items-center gap-4 px-3 py-2"
            data-test="github-repository"
          >
            <span class="flex-1 truncate text-sm text-highlighted">{{ repository.repo }}</span>
            <UCheckbox
              :model-value="repository.newPullRequests"
              label="New PRs"
              :disabled="disabled"
              @update:model-value="(value) => check(repository.repo, 'newPullRequests', value === true)"
            />
            <UCheckbox
              :model-value="repository.reviewRequests"
              label="Review requests"
              :disabled="disabled"
              @update:model-value="(value) => check(repository.repo, 'reviewRequests', value === true)"
            />
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              :aria-label="`Remove ${repository.repo}`"
              :disabled="busy"
              @click="remove(repository.repo)"
            />
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-muted"
        >
          No repositories yet. Add one to be notified about its pull requests.
        </p>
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

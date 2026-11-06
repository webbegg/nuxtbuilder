<script setup lang="ts">
// Registered with `ctx.addSettingsSection('integrations', …)` in module.ts: the Jira site, account email
// and API token, with Connect, Replace and Disconnect. It only ever learns the site and email:
// the token typed here goes to the main module once and is never read back (see src/main.ts).
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { JIRA_CHANNELS, connectProblem, type JiraConnection } from '../../jira'

const TOKENS_PAGE = 'https://id.atlassian.com/manage-profile/security/api-tokens'

const desktop = useDesktop()
const connection = ref<JiraConnection>()
const site = ref('')
const email = ref('')
/** The token being typed; cleared once it is saved. */
const token = ref('')
const { run, busy, error } = useAsyncAction()

const connected = computed(() => connection.value?.status === 'api-token' ? connection.value : undefined)

function show(next: JiraConnection | undefined): void {
  connection.value = next ?? { status: 'none' }
  if (connection.value.status === 'api-token') {
    site.value = connection.value.site
    email.value = connection.value.email
  }
}

async function load(): Promise<void> {
  if (!desktop) return
  try {
    show((await desktop.invoke(JIRA_CHANNELS.connection)) as JiraConnection)
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

const connect = () =>
  run(async () => {
    const request = { site: site.value, email: email.value, token: token.value }
    const problem = connectProblem(request)
    if (problem !== undefined) throw new Error(problem)
    if (!desktop) return
    show((await desktop.invoke(JIRA_CHANNELS.connect, request)) as JiraConnection)
    token.value = ''
  })

const disconnect = () =>
  run(async () => {
    if (!desktop) return
    show((await desktop.invoke(JIRA_CHANNELS.disconnect)) as JiraConnection)
  })

onMounted(load)
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium">Jira</span>
        <UBadge
          v-if="connection"
          :label="connected ? 'Connected' : 'Not connected'"
          :color="connected ? 'success' : 'neutral'"
          variant="subtle"
          data-test="jira-status"
        />
      </div>
    </template>

    <p
      v-if="!desktop"
      class="text-sm text-muted"
    >
      Jira can only be connected in the desktop app.
    </p>

    <div
      v-else
      class="flex flex-col gap-3"
    >
      <div class="flex items-center justify-between gap-4">
        <p
          v-if="connected"
          class="text-sm"
          data-test="jira-connected"
        >
          Connected to {{ connected.site }} as {{ connected.email }}.
        </p>
        <p
          v-else
          class="text-sm text-muted"
          data-test="jira-not-connected"
        >
          No API token is set. Your tickets come from the Atlassian CLI (<code>acli</code>) when it is installed and signed in.
        </p>

        <UButton
          v-if="connected"
          label="Disconnect"
          color="neutral"
          variant="outline"
          :disabled="busy"
          @click="disconnect"
        />
      </div>

      <form
        class="flex flex-col gap-2"
        @submit.prevent="connect"
      >
        <UInput
          v-model="site"
          type="url"
          autocomplete="off"
          :spellcheck="false"
          placeholder="https://your-team.atlassian.net"
          aria-label="Jira site"
          :disabled="connection === undefined"
        />
        <UInput
          v-model="email"
          type="email"
          autocomplete="email"
          :spellcheck="false"
          placeholder="you@company.com"
          aria-label="Atlassian account email"
          :disabled="connection === undefined"
        />
        <div class="flex items-center gap-2">
          <UInput
            v-model="token"
            type="password"
            autocomplete="off"
            :spellcheck="false"
            :placeholder="connected ? 'Paste a new API token to replace it' : 'API token'"
            aria-label="Jira API token"
            class="flex-1"
            :disabled="connection === undefined"
          />
          <UButton
            type="submit"
            :label="connected ? 'Replace' : 'Connect'"
            :loading="busy"
            :disabled="connection === undefined || token.trim() === ''"
          />
        </div>
      </form>

      <p class="text-xs text-muted">
        Create a classic API token at
        <a
          :href="TOKENS_PAGE"
          target="_blank"
          rel="noopener"
          class="underline"
        >id.atlassian.com</a>. It is checked with Jira, stored encrypted on this device and only sent to your Jira site.
      </p>
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ error }}
    </p>
  </UCard>
</template>

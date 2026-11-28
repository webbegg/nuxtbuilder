<script setup lang="ts">
// Registered with `ctx.addSettingsSection('integrations', …)` in module.ts: the user's own
// Composio key, the apps connected through it, and the tools the assistant may run without asking
// (kit ADR 0014). The key typed here goes to the main module once and is never read back.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import {
  COMPOSIO_CHANNELS,
  KEYS_PAGE,
  keyProblem,
  readOnlyToolsFromText,
  readOnlyToolsProblem,
  toolkitProblem,
  type ComposioAccount,
  type ComposioConnection
} from '../../composio'

const desktop = useDesktop()
const connection = ref<ComposioConnection>()
const accounts = ref<ComposioAccount[]>([])
/** The key being typed; cleared once it is saved. */
const key = ref('')
const toolkit = ref('')
const readOnly = ref('')
const notice = ref('')
const { run, busy, error } = useAsyncAction()

const connected = computed(() => connection.value?.status === 'connected')

async function loadAccounts(): Promise<void> {
  if (!desktop || !connected.value) {
    accounts.value = []
    return
  }
  try {
    accounts.value = (await desktop.invoke(COMPOSIO_CHANNELS.accounts)) as ComposioAccount[]
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

async function load(): Promise<void> {
  if (!desktop) return
  try {
    connection.value = (await desktop.invoke(COMPOSIO_CHANNELS.connection)) as ComposioConnection
    readOnly.value = ((await desktop.invoke(COMPOSIO_CHANNELS.readOnlyTools)) as string[]).join('\n')
    await loadAccounts()
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

const saveKey = () =>
  run(async () => {
    const problem = keyProblem(key.value)
    if (problem !== undefined) throw new Error(problem)
    if (!desktop) return
    connection.value = (await desktop.invoke(COMPOSIO_CHANNELS.setKey, key.value)) as ComposioConnection
    key.value = ''
    await loadAccounts()
  })

const removeKey = () =>
  run(async () => {
    if (!desktop) return
    connection.value = (await desktop.invoke(COMPOSIO_CHANNELS.removeKey)) as ComposioConnection
    accounts.value = []
  })

const connectApp = () =>
  run(async () => {
    const slug = toolkit.value.trim().toLowerCase()
    const problem = toolkitProblem(slug)
    if (problem !== undefined) throw new Error(problem)
    if (!desktop) return
    await desktop.invoke(COMPOSIO_CHANNELS.connect, slug)
    toolkit.value = ''
    notice.value = `Finish connecting ${slug} in your browser; it shows here when you come back.`
    await loadAccounts()
  })

const disconnect = (account: ComposioAccount) =>
  run(async () => {
    if (!desktop) return
    accounts.value = (await desktop.invoke(COMPOSIO_CHANNELS.disconnect, account.id)) as ComposioAccount[]
  })

const saveReadOnly = () =>
  run(async () => {
    const tools = readOnlyToolsFromText(readOnly.value)
    const problem = readOnlyToolsProblem(tools)
    if (problem !== undefined) throw new Error(problem)
    if (!desktop) return
    readOnly.value = ((await desktop.invoke(COMPOSIO_CHANNELS.setReadOnlyTools, tools)) as string[]).join('\n')
  })

// Back from the browser's Connect Link: show the new account.
function onFocus(): void {
  notice.value = ''
  void loadAccounts()
}

onMounted(() => {
  void load()
  window.addEventListener('focus', onFocus)
})
onBeforeUnmount(() => window.removeEventListener('focus', onFocus))
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium">Composio</span>
        <UBadge
          v-if="connection"
          :label="connected ? 'Key set' : 'Not set up'"
          :color="connected ? 'success' : 'neutral'"
          variant="subtle"
          data-test="composio-status"
        />
      </div>
    </template>

    <p
      v-if="!desktop"
      class="text-sm text-muted"
    >
      Composio can only be set up in the desktop app.
    </p>

    <div
      v-else
      class="flex flex-col gap-4"
    >
      <p class="text-sm text-muted">
        Connect apps such as Linear, Notion or Slack with your own Composio account. What their
        tools send and answer goes through Composio's cloud, and each call counts against your
        Composio plan. The assistant asks before any tool that is not on the read-only list.
      </p>

      <form
        class="flex flex-col gap-2"
        @submit.prevent="saveKey"
      >
        <div class="flex items-center gap-2">
          <UInput
            v-model="key"
            type="password"
            autocomplete="off"
            :spellcheck="false"
            :placeholder="connected ? 'Paste a new key to replace it' : 'Project API key'"
            aria-label="Composio API key"
            class="flex-1"
            :disabled="connection === undefined"
          />
          <UButton
            type="submit"
            :label="connected ? 'Replace' : 'Save'"
            :loading="busy"
            :disabled="connection === undefined || key.trim() === ''"
          />
          <UButton
            v-if="connected"
            label="Remove"
            color="neutral"
            variant="outline"
            :disabled="busy"
            @click="removeKey"
          />
        </div>
        <p class="text-xs text-muted">
          Use your own Composio project API key, from
          <a
            :href="KEYS_PAGE"
            target="_blank"
            rel="noopener"
            class="underline"
          >dashboard.composio.dev</a>
          → your project → Settings → API Keys. It is checked with Composio, stored encrypted on
          this device and only sent to Composio.
        </p>
      </form>

      <template v-if="connected">
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-sm font-medium">Connected apps</span>
            <UButton
              label="Refresh"
              color="neutral"
              variant="ghost"
              size="xs"
              :disabled="busy"
              @click="loadAccounts"
            />
          </div>
          <p
            v-if="accounts.length === 0"
            class="text-sm text-muted"
          >
            No apps connected yet.
          </p>
          <ul
            v-else
            class="flex flex-col gap-1"
          >
            <li
              v-for="account in accounts"
              :key="account.id"
              class="flex items-center justify-between gap-2 text-sm"
              data-test="composio-account"
            >
              <span>
                {{ account.toolkit }}
                <span class="text-muted">· {{ account.label }}</span>
                <UBadge
                  v-if="account.status !== 'ACTIVE'"
                  :label="account.status.toLowerCase()"
                  color="warning"
                  variant="subtle"
                  size="sm"
                  class="ml-1"
                />
              </span>
              <UButton
                label="Disconnect"
                color="neutral"
                variant="ghost"
                size="xs"
                :disabled="busy"
                @click="disconnect(account)"
              />
            </li>
          </ul>
          <form
            class="flex items-center gap-2"
            @submit.prevent="connectApp"
          >
            <UInput
              v-model="toolkit"
              :spellcheck="false"
              placeholder="App, such as linear or notion"
              aria-label="App to connect"
              class="flex-1"
            />
            <UButton
              type="submit"
              label="Connect"
              :loading="busy"
              :disabled="toolkit.trim() === ''"
            />
          </form>
          <p
            v-if="notice"
            class="text-xs text-muted"
          >
            {{ notice }}
          </p>
        </div>

        <UFormField
          label="Read-only tools"
          help="Composio tool slugs, such as LINEAR_LIST_LINEAR_ISSUES, one per line. The assistant runs these without asking, and the app's pages may run only these."
        >
          <div class="flex items-start gap-2">
            <UTextarea
              v-model="readOnly"
              :rows="3"
              :spellcheck="false"
              class="flex-1 font-mono"
              aria-label="Read-only tools"
            />
            <UButton
              label="Save"
              :disabled="busy"
              @click="saveReadOnly"
            />
          </div>
        </UFormField>
      </template>
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ readableError(error) }}
    </p>
  </UCard>
</template>

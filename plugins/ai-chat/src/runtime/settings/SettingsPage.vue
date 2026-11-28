<script setup lang="ts">
// Registered with `ctx.addSettingsPage` in module.ts (Settings → Claude): the Anthropic API key, with
// Save, Replace and Remove, and the remote MCP servers (`RemoteServersCard`). It only ever learns
// whether a key is set: the key typed here goes to the main module once and is never read back
// (see src/main.ts).
import { errorMessage } from '@nuxtbuilder/kit/shared'
import {
  API_KEY_CHANNELS,
  apiKeyProblem,
  apiKeyStateFrom,
  loadApiKeyState,
  type ApiKeyState
} from '../../api-key'
import RemoteServersCard from './RemoteServersCard.vue'

const desktop = useDesktop()
const state = ref<ApiKeyState>()
/** The key being typed; cleared once it is saved. */
const draft = ref('')
const { run, busy, error } = useAsyncAction()

async function load(): Promise<void> {
  try {
    state.value = await loadApiKeyState(desktop && (channel => desktop.invoke(channel)))
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

// The section only shows its form in the desktop app, where `desktop` is defined.
const save = () =>
  run(async () => {
    const problem = apiKeyProblem(draft.value)
    if (problem !== undefined) throw new Error(problem)
    if (!desktop) return
    state.value = apiKeyStateFrom(await desktop.invoke(API_KEY_CHANNELS.set, draft.value))
    draft.value = ''
  })

const remove = () =>
  run(async () => {
    if (!desktop) return
    state.value = apiKeyStateFrom(await desktop.invoke(API_KEY_CHANNELS.remove))
  })

onMounted(load)
</script>

<template>
  <div class="flex flex-col gap-4">
    <UCard>
      <template #header>
        <span class="font-medium">Anthropic API key</span>
      </template>

      <p
        v-if="state === 'unavailable'"
        class="text-sm text-muted"
      >
        The API key can only be set in the desktop app.
      </p>

      <div
        v-else
        class="flex flex-col gap-3"
      >
        <div class="flex items-center justify-between gap-4">
          <p
            v-if="state === 'set'"
            class="text-sm"
            data-test="ai-chat-key-set"
          >
            An API key is set.
          </p>
          <p
            v-else
            class="text-sm text-muted"
            data-test="ai-chat-key-missing"
          >
            No API key is set. The chat uses your Claude Code login.
          </p>

          <UButton
            v-if="state === 'set'"
            label="Remove"
            color="neutral"
            variant="outline"
            :disabled="busy"
            @click="remove"
          />
        </div>

        <form
          class="flex items-center gap-2"
          @submit.prevent="save"
        >
          <UInput
            v-model="draft"
            type="password"
            autocomplete="off"
            :spellcheck="false"
            :placeholder="state === 'set' ? 'Paste a new key to replace it' : 'sk-ant-...'"
            aria-label="Anthropic API key"
            class="flex-1"
            :disabled="state === undefined"
          />
          <UButton
            type="submit"
            :label="state === 'set' ? 'Replace' : 'Save'"
            :loading="busy"
            :disabled="state === undefined || draft.trim() === ''"
          />
        </form>

        <p class="text-xs text-muted">
          The key is stored encrypted on this device and is only sent to Anthropic.
        </p>
        <p
          class="text-xs text-muted"
          data-test="ai-chat-history-unencrypted"
        >
          Your chat history is saved on this device unencrypted, in the app's data folder.
        </p>
      </div>

      <p
        v-if="error"
        class="mt-2 text-sm text-error"
      >
        {{ error }}
      </p>
    </UCard>

    <RemoteServersCard />
  </div>
</template>

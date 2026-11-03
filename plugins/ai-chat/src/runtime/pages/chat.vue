<script setup lang="ts">
// Added at /ai-chat by `ctx.addPage` in module.ts. The chat signs in with the user's own
// Anthropic API key: without one, the page asks for it and links to Settings → General.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { loadApiKeyState, type ApiKeyState } from '../../api-key'

const desktop = useDesktop()
const state = ref<ApiKeyState>()
const error = ref<string>()

onMounted(async () => {
  try {
    state.value = await loadApiKeyState(desktop && (channel => desktop.invoke(channel)))
  } catch (cause) {
    error.value = errorMessage(cause)
  }
})
</script>

<template>
  <UDashboardPanel id="ai-chat">
    <template #header>
      <AppNavbar title="Chat" />
    </template>

    <template #body>
      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="Cannot read the API key settings"
        :description="error"
      />

      <UEmpty
        v-else-if="state === 'missing'"
        icon="i-lucide-key-round"
        title="Add your Anthropic API key"
        description="The chat talks to Claude with your own Anthropic API key. Add it in Settings to start chatting."
        :actions="[{ label: 'Open Settings', icon: 'i-lucide-settings', to: '/settings/general' }]"
        data-test="ai-chat-needs-key"
      />

      <UEmpty
        v-else-if="state === 'unavailable'"
        icon="i-lucide-monitor"
        title="Open the desktop app to chat"
        description="The chat runs in the desktop app only."
      />

      <UEmpty
        v-else-if="state === 'set'"
        icon="i-lucide-message-circle"
        title="Chat"
        description="Your Anthropic API key is set."
        data-test="ai-chat-ready"
      />
    </template>
  </UDashboardPanel>
</template>

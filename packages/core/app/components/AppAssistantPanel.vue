<script setup lang="ts">
import assistantPanel from '#build/desktop/assistant-panel'

// The app's assistant panel (`ctx.addAssistantPanel`), on the right of every page: resizable,
// shown or hidden with the navbar's toggle or ⌘J, its width and state persisted with the shell.
// Hidden, it stays mounted (zero width), so the plugin's panel keeps its state. Below `lg` it is
// a slideover. The plugin's component renders in an error boundary.
const panel = useAssistantPanel()
const label = assistantPanel?.label ?? 'Assistant'

// Made once; a load that hangs fails after 15 s, into the error boundary.
const content = assistantPanel
  ? markRaw(defineAsyncComponent({ loader: assistantPanel.load, timeout: 15_000 }))
  : undefined

const collapsed = computed({
  get: () => !panel.isOpen.value,
  set: (value) => {
    panel.isOpen.value = !value
  }
})

if (assistantPanel) {
  useCommands().register({
    id: 'assistant.toggle',
    label: `Show or hide ${label}`,
    icon: 'i-lucide-panel-right',
    shortcut: 'meta_j',
    whileTyping: true,
    run: panel.toggle
  })
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function contentFailed(error: unknown) {
  console.error(`[assistant] the panel of plugin "${assistantPanel?.id}" failed`, error)
}
</script>

<template>
  <UDashboardSidebar
    v-if="content"
    id="assistant"
    v-model:collapsed="collapsed"
    v-model:open="panel.narrowOpen.value"
    side="right"
    collapsible
    resizable
    :collapsed-size="0"
    :min-size="18"
    :default-size="24"
    :max-size="40"
    :menu="{ side: 'right' }"
    :toggle="false"
    :class="{ 'lg:hidden': collapsed }"
    :ui="{ header: 'drag-region', body: 'p-0 sm:p-0 gap-0' }"
    data-test="app-assistant-panel"
  >
    <template #header>
      <span class="truncate font-medium text-highlighted">{{ label }}</span>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="sm"
        class="ms-auto"
        :aria-label="`Hide ${label}`"
        @click="panel.close()"
      />
    </template>

    <NuxtErrorBoundary @error="contentFailed">
      <component :is="content" />
      <template #error="{ error, clearError }">
        <UAlert
          class="m-4"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          :title="`${label} could not be shown.`"
          :description="errorMessage(error)"
          :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => clearError() }]"
        />
      </template>
    </NuxtErrorBoundary>
  </UDashboardSidebar>
</template>

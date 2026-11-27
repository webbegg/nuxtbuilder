<script setup lang="ts">
import { NOTE_CHANNELS } from '../../desktop/channels'

// The app's home: what the assistant can do here, with prompts to try, and the note the app's own
// main code keeps (desktop/main.ts): read through its channel, and updated by its push.
const assistant = useAssistantPanel()
const desktop = useDesktop()
const note = ref('')

let stop: (() => void) | undefined
onMounted(async () => {
  if (!desktop) return
  stop = desktop.onPush(NOTE_CHANNELS.changed, (text) => {
    if (typeof text === 'string') note.value = text
  })
  const text = await desktop.invoke(NOTE_CHANNELS.read)
  if (typeof text === 'string') note.value = text
})
onUnmounted(() => stop?.())

const prompts = [
  'What\'s on my task list?',
  'Add three tasks to prepare Friday\'s demo.',
  'Mark the first one done, then show me the done tasks.',
  'Open Settings at the Claude section.',
  'Write my note: call Ana on Monday.'
]

useViewContext().define({
  title: 'Home',
  describe: () =>
    'The home page of the agentic app. It shows the user\'s note (' + (note.value || 'empty') + ') and suggests prompts: '
    + prompts.join(' / ')
})

async function copy(prompt: string): Promise<void> {
  await navigator.clipboard.writeText(prompt)
  assistant.open()
}
</script>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <AppNavbar title="Home" />
    </template>

    <template #body>
      <div class="flex max-w-2xl flex-col gap-6">
        <div class="flex flex-col gap-2">
          <h1 class="text-xl font-semibold">
            An app the assistant can work in
          </h1>
          <p class="text-muted">
            Every plugin here adds actions next to its channels. Claude, in the panel on the right
            (⌘J), uses them as tools: it reads without asking and shows an approval card before
            any change. It also sees the page you are on and can open other pages.
          </p>
        </div>

        <div class="flex flex-wrap gap-2">
          <UButton
            to="/tasks"
            label="Open the tasks"
            icon="i-lucide-list-todo"
          />
          <UButton
            v-if="assistant.available"
            label="Open the assistant"
            icon="i-lucide-sparkles"
            color="neutral"
            variant="outline"
            @click="assistant.open()"
          />
        </div>

        <div class="flex flex-col gap-2">
          <h2 class="font-medium">
            Your note
          </h2>
          <p
            data-test="app-note"
            class="rounded-md bg-elevated px-3 py-2 text-sm"
            :class="{ 'text-muted': !note }"
          >
            {{ note || 'No note yet. Ask Claude to write one.' }}
          </p>
        </div>

        <div class="flex flex-col gap-2">
          <h2 class="font-medium">
            Try asking
          </h2>
          <UButton
            v-for="prompt in prompts"
            :key="prompt"
            :label="prompt"
            icon="i-lucide-clipboard-copy"
            color="neutral"
            variant="soft"
            class="justify-start"
            @click="copy(prompt)"
          />
          <p class="text-sm text-muted">
            A click copies the prompt and opens the panel.
          </p>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

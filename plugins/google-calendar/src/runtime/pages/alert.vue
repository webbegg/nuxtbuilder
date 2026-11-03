<script setup lang="ts">
// The page of the plugin's alert window (`alerts.open` in main.ts), rendered without the
// app shell. It reads the listed meetings through the plugin's own channel and gets
// every later change pushed by the host, so it only talks to its declared channels.
import { CHANNELS, type AlertData } from '../../alert'
import { errorMessage } from '@nuxtbuilder/kit/shared'

const { data, error: loadError } = useAlertData<AlertData>(CHANNELS.alert)
const meetings = computed(() => data.value?.meetings ?? [])

const busy = ref(false)
const actionError = ref<string>()

async function run(action: () => Promise<unknown>): Promise<void> {
  busy.value = true
  actionError.value = undefined
  try {
    await action()
  } catch (error) {
    actionError.value = errorMessage(error)
  } finally {
    busy.value = false
  }
}

const join = (id: string) => run(async () => useDesktop()?.invoke(CHANNELS.join, id))
const dismiss = () => run(async () => useDesktop()?.invoke(CHANNELS.dismiss))

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
</script>

<template>
  <div class="flex h-screen flex-col bg-default text-default">
    <!-- The window is frameless: the header is where it can be dragged from. -->
    <header class="drag-region flex items-center gap-2 border-b border-default px-4 py-3">
      <UIcon
        name="i-lucide-calendar-clock"
        class="size-5 shrink-0 text-primary"
      />
      <h1 class="text-sm font-semibold">
        {{ meetings.length > 1 ? 'Meetings starting' : 'Meeting starting' }}
      </h1>
    </header>

    <main class="flex-1 overflow-y-auto px-4 py-2">
      <p
        v-if="loadError"
        class="py-2 text-sm text-error"
        data-test="alert-load-error"
      >
        Could not load the meetings.
      </p>
      <ul
        v-else
        class="divide-y divide-default"
      >
        <li
          v-for="meeting in meetings"
          :key="meeting.id"
          class="flex items-center gap-3 py-3"
          data-test="alert-meeting"
        >
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">
              {{ meeting.title }}
            </p>
            <p class="truncate text-xs text-muted">
              {{ time.format(meeting.start) }} · {{ meeting.organizer }}
            </p>
          </div>
          <UButton
            v-if="meeting.joinable"
            label="Join"
            icon="i-lucide-video"
            size="sm"
            :disabled="busy"
            data-test="alert-join"
            @click="join(meeting.id)"
          />
        </li>
      </ul>
    </main>

    <footer class="flex items-center justify-end gap-3 border-t border-default px-4 py-3">
      <p
        v-if="actionError"
        class="min-w-0 flex-1 truncate text-xs text-error"
        data-test="alert-action-error"
      >
        {{ actionError }}
      </p>
      <UButton
        label="Dismiss"
        color="neutral"
        variant="outline"
        size="sm"
        :disabled="busy"
        data-test="alert-dismiss"
        @click="dismiss"
      />
    </footer>
  </div>
</template>

<script setup lang="ts">
// Added at /hello by `ctx.addPage` in module.ts. The app is a SPA, so this only runs in
// the renderer: the Nitro route and the IPC handler are both reachable from here, and the
// main process can push to this page.
const { fetchGreeting, greetOverIpc, onGreeted } = useHello()

const api = ref('Loading...')
const ipc = ref('Loading...')
const pushed = ref('Waiting for a push...')

// What the app's assistant panel sees on this page (core's `useViewContext`), read each time it asks.
useViewContext().define({
  title: 'Hello plugin',
  describe: () => [`Nitro route: ${api.value}`, `IPC: ${ipc.value}`, `Push: ${pushed.value}`].join('\n')
})

let stopListening: (() => void) | undefined
onUnmounted(() => stopListening?.())

onMounted(async () => {
  // Subscribe before greeting: the greeting handler pushes, and a push is not kept for later.
  stopListening = onGreeted((count) => {
    pushed.value = `Greeted ${count} ${count === 1 ? 'time' : 'times'} since the app started.`
  })
  if (!stopListening) pushed.value = 'Not available outside Electron (no window.desktop).'

  api.value = await fetchGreeting().then(
    result => result.message,
    (error: Error) => `Request failed: ${error.message}`
  )
  ipc.value = await greetOverIpc('NuxtBuilder').then(
    result => result ?? 'Not available outside Electron (no window.desktop).',
    (error: Error) => `IPC failed: ${error.message}`
  )
})
</script>

<template>
  <UDashboardPanel id="hello">
    <template #header>
      <AppNavbar title="Hello plugin" />
    </template>

    <template #body>
      <div class="flex max-w-xl flex-col gap-4">
        <HelloGreeting
          title="Nitro API"
          source="GET /api/_hello/greeting"
          :text="api"
          data-test="hello-api"
        />
        <HelloGreeting
          title="Electron IPC"
          source="plugin:hello:greet"
          :text="ipc"
          data-test="hello-ipc"
        />
        <HelloGreeting
          title="Electron push"
          source="plugin:hello:greeted"
          :text="pushed"
          data-test="hello-push"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>

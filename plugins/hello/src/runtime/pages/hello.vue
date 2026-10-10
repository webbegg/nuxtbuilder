<script setup lang="ts">
// Added at /hello by `extendPages` in module.ts. The app is a SPA, so this only runs in
// the renderer: the Nitro route and the IPC handler are both reachable from here.
const { fetchGreeting, greetOverIpc } = useHello()

const api = ref('Loading...')
const ipc = ref('Loading...')

onMounted(async () => {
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
      </div>
    </template>
  </UDashboardPanel>
</template>

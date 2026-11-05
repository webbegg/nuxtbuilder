<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{
  error: NuxtError
}>()

const view = computed(() => resolveErrorView(props.error))

// The navbar's Home button navigates without clearing the error, so clear it
// on any route change; otherwise the error page would stay on screen.
const stopWatching = useRouter().afterEach(() => clearError())
onScopeDispose(stopWatching)
</script>

<template>
  <AppShell>
    <UDashboardPanel id="error">
      <template #header>
        <AppNavbar :title="view.title" />
      </template>

      <template #body>
        <div class="flex max-w-xl flex-col items-start gap-4">
          <p class="text-muted">
            {{ view.description }}
          </p>
          <UButton
            label="Back to home"
            icon="i-lucide-house"
            @click="clearError({ redirect: '/' })"
          />
        </div>
      </template>
    </UDashboardPanel>
  </AppShell>
</template>

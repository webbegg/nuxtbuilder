<script setup lang="ts">
// Registered with `ctx.addGeneralSettingsSection` in module.ts. The Settings → General page
// loads it lazily, after the built-in settings, inside an error boundary of its own.
const { fetchGreeting } = useHello()
const message = ref<string>()

onMounted(async () => {
  try {
    message.value = (await fetchGreeting()).message
  } catch {
    message.value = undefined
  }
})
</script>

<template>
  <UCard>
    <template #header>
      <span class="font-medium">Hello plugin</span>
    </template>
    <p class="text-sm text-muted">
      {{ message ?? 'A section contributed by the hello plugin.' }}
    </p>
  </UCard>
</template>

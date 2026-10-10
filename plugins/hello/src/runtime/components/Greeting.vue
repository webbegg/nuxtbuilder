<script setup lang="ts">
// components/Greeting.vue is registered as <HelloGreeting>: the `Hello` prefix comes
// from `ctx.addComponentsDir` and keeps names from clashing with other plugins.
// Tailwind only scans the app and its layers, not a plugin's folder: stick to utility
// classes the app already uses, or a class unique to this file will not be generated.
defineProps<{
  title: string
  source: string
  text: string
}>()
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex items-center gap-2">
        <span class="font-medium">{{ title }}</span>
        <code class="text-xs text-muted">{{ source }}</code>
      </div>
    </template>
    <p>{{ text }}</p>
  </UCard>
</template>

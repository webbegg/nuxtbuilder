<script setup lang="ts">
// components/Greeting.vue is registered as <HelloGreeting>: the `Hello` prefix comes
// from `ctx.addComponentsDir` and keeps names from clashing with other plugins.
// Tailwind scans this plugin's folder automatically (the kit registers the directory of
// `meta.url`), so a class used only here, such as `ml-2` below, still reaches the built CSS.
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
        <code class="ml-2 text-xs text-muted">{{ source }}</code>
      </div>
    </template>
    <p>{{ text }}</p>
  </UCard>
</template>

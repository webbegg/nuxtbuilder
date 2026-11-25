<script setup>
useHead({
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1' }
  ],
  htmlAttrs: {
    lang: 'en'
  }
})

// Pages such as a plugin's alert set `definePageMeta({ shell: false })`.
const route = useRoute()
</script>

<template>
  <UApp v-if="route.meta.shell === false">
    <NuxtPage />
    <AppConfirmDialog />
  </UApp>
  <AppShell v-else>
    <NuxtPage />
  </AppShell>
</template>

<script setup lang="ts">
defineProps<{
  title: string
}>()

const route = useRoute()
const settings = useSettings()
</script>

<template>
  <!-- Height comes from --ui-header-height (4rem = 64px), matching the native title bar overlay.
       No sidebar toggle: the shell has no sidebar. -->
  <UDashboardNavbar
    :title="title"
    :toggle="false"
    class="drag-region app-navbar"
  >
    <template #leading>
      <UButton
        v-if="route.path !== '/'"
        to="/"
        icon="i-lucide-house"
        color="neutral"
        variant="ghost"
        aria-label="Home"
      />
    </template>

    <template #right>
      <slot name="right" />
      <UButton
        icon="i-lucide-settings"
        color="neutral"
        variant="ghost"
        aria-label="Settings"
        @click="settings.open()"
      />
    </template>
  </UDashboardNavbar>
</template>

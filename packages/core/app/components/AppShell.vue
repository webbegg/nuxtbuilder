<script setup lang="ts">
// The sidebar is opt-in per app (`appConfig.shell.sidebar`); without it each page's navbar
// holds Home and the Settings cog. Either way Settings opens as a modal over the page and
// the ⌘K palette is available. A plugin's assistant panel (`ctx.addAssistantPanel`) sits on the
// right of every page.
const appConfig = useAppConfig()
const sidebar = computed(() => appConfig.shell?.sidebar === true)
</script>

<template>
  <UApp>
    <!-- `local`: the sidebar's width and collapsed state persist in the renderer's storage. -->
    <UDashboardGroup
      unit="rem"
      storage="local"
      storage-key="nuxtbuilder-shell"
      :data-shell="sidebar ? 'sidebar' : 'navbar'"
    >
      <AppSidebar v-if="sidebar" />
      <slot />
      <AppAssistantPanel />
      <AppCommandPalette />
    </UDashboardGroup>
    <SettingsModal />
    <AppConfirmDialog />
  </UApp>
</template>

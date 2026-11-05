<template>
  <UApp>
    <!-- No sidebar: each page's navbar holds Home and the Settings cog, and Settings opens as
         a modal over the page. -->
    <UDashboardGroup unit="rem">
      <slot />
    </UDashboardGroup>
    <SettingsModal />
  </UApp>
</template>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <AppNavbar title="Home" />
    </template>

    <template #body>
      <p class="text-muted">
        Welcome to Nuxt Desktop.
      </p>
      <!-- Provided by the hello plugin (see modules in nuxt.config.ts). -->
      <UButton
        class="mt-4"
        to="/hello"
        label="Try the hello plugin"
        icon="i-lucide-hand"
      />
    </template>
  </UDashboardPanel>
</template>

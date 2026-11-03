<template>
  <UDashboardPanel id="home">
    <template #header>
      <AppNavbar title="Home" />
    </template>

    <template #body>
      <p class="text-muted">
        Welcome to Nuxt Desktop.
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <!-- Provided by the hello plugin (see modules in nuxt.config.ts). -->
        <UButton
          to="/hello"
          label="Try the hello plugin"
          icon="i-lucide-hand"
        />
        <!-- Provided by the ai-chat plugin. -->
        <UButton
          to="/ai-chat"
          label="Chat with Claude"
          icon="i-lucide-message-circle"
          color="neutral"
          variant="outline"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>

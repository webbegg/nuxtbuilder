<template>
  <UApp>
    <!-- A fixed width, not a share of the window: on macOS the header loses 5rem to the traffic
         lights, and a narrow window would push the logo into the navbar. -->
    <UDashboardGroup unit="rem">
      <UDashboardSidebar
        :default-size="16"
        :min-size="16"
        :max-size="20"
      >
        <template #header>
          <div class="drag-region app-sidebar-header flex w-full items-center">
            <NuxtLink
              to="/"
              class="focus-visible:outline-3 outline-primary/25 rounded-md p-1 -ms-1"
            >
              <AppLogo class="w-auto h-6 shrink-0" />
            </NuxtLink>
          </div>
        </template>

        <UNavigationMenu
          :items="[...NAVIGATION_ITEMS]"
          orientation="vertical"
        />
      </UDashboardSidebar>

      <slot />
    </UDashboardGroup>
  </UApp>
</template>

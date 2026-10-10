<script setup>
useHead({
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1' }
  ],
  link: [
    { rel: 'icon', href: '/favicon.ico' }
  ],
  htmlAttrs: {
    lang: 'en'
  }
})

useSeoMeta({
  title: 'Nuxt Desktop'
})
</script>

<template>
  <UApp>
    <UDashboardGroup>
      <UDashboardSidebar>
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

      <NuxtPage />
    </UDashboardGroup>
  </UApp>
</template>

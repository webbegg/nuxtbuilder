<script setup lang="ts">
import pluginNavItems from '#build/desktop/nav-items'
import { shellNavLinks, sidebarCollapsedSize } from '../utils/shell'

// The sidebar shell (`appConfig.shell.sidebar`): Home and the plugins' nav items, the ⌘K
// search and Settings. Resizable (double-click the handle to reset), collapsible to an icon
// rail; both persist (the dashboard group's `local` storage). Below `lg` it is a slideover,
// opened by the navbar's toggle.
const settings = useSettings()
const platform = useDesktop()?.platform
const darwin = platform === 'darwin'
const links = shellNavLinks(pluginNavItems)
</script>

<template>
  <UDashboardSidebar
    id="main"
    collapsible
    resizable
    :min-size="12"
    :default-size="15"
    :max-size="22"
    :collapsed-size="sidebarCollapsedSize(platform)"
    :ui="{
      header: 'drag-region',
      footer: 'border-t border-default'
    }"
  >
    <!-- The header row lines up with the pages' navbar and is a window drag region. On macOS
         the window buttons sit at its start, so the search moves aside, or into the body when
         the rail is collapsed. -->
    <template #header="{ collapsed }">
      <UDashboardSearchButton
        v-if="!(darwin && collapsed)"
        :collapsed="darwin || collapsed"
        :class="darwin ? 'ms-auto' : 'w-full'"
      />
    </template>

    <template #default="{ collapsed }">
      <UDashboardSearchButton
        v-if="darwin && collapsed"
        collapsed
        class="self-center"
      />
      <UNavigationMenu
        :items="links"
        :collapsed="collapsed"
        orientation="vertical"
        tooltip
        :class="{ 'self-center': collapsed }"
      />
    </template>

    <template #footer="{ collapsed }">
      <div
        class="flex w-full items-center gap-1"
        :class="{ 'flex-col': collapsed }"
      >
        <UButton
          icon="i-lucide-settings"
          :label="collapsed ? undefined : 'Settings'"
          color="neutral"
          variant="ghost"
          :square="collapsed"
          :class="{ 'flex-1': !collapsed }"
          aria-label="Settings"
          @click="settings.open()"
        />
        <UDashboardSidebarCollapse />
      </div>
    </template>
  </UDashboardSidebar>
</template>

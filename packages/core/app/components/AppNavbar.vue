<script setup lang="ts">
defineProps<{
  title: string
}>()

const route = useRoute()
const settings = useSettings()
const appConfig = useAppConfig()
// With the sidebar shell the sidebar holds Home and Settings; the navbar shows the sidebar
// toggle instead, below `lg` only (where the sidebar becomes a slideover).
const sidebar = computed(() => appConfig.shell?.sidebar === true)
const assistant = useAssistantPanel()
</script>

<template>
  <!-- Height comes from --ui-header-height (4rem = 64px), matching the native title bar overlay. -->
  <UDashboardNavbar
    :title="title"
    :toggle="sidebar"
    class="drag-region app-navbar"
    :class="{ 'app-navbar-beside-sidebar': sidebar }"
  >
    <template #leading>
      <UButton
        v-if="!sidebar && route.path !== '/'"
        to="/"
        icon="i-lucide-house"
        color="neutral"
        variant="ghost"
        aria-label="Home"
      />
    </template>

    <template #right>
      <AppUpdatePill />
      <slot name="right" />
      <UTooltip
        v-if="assistant.available"
        :text="assistant.label"
        :kbds="['meta', 'j']"
      >
        <UButton
          :icon="assistant.icon ?? 'i-lucide-sparkles'"
          color="neutral"
          :variant="assistant.isOpen.value ? 'soft' : 'ghost'"
          :aria-label="`Show or hide ${assistant.label}`"
          :aria-pressed="assistant.isOpen.value"
          data-test="app-assistant-toggle"
          @click="assistant.toggle()"
        />
      </UTooltip>
      <UButton
        v-if="!sidebar"
        icon="i-lucide-settings"
        color="neutral"
        variant="ghost"
        aria-label="Settings"
        @click="settings.open()"
      />
    </template>
  </UDashboardNavbar>
</template>

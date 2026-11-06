<script setup lang="ts">
import { SETTINGS_SECTIONS } from '../../utils/settings-sections'

// Settings, as a modal over the current page: the sections on the left, the chosen section's
// settings on the right. `useSettings()` opens and closes it; the shell renders it once.
const settings = useSettings()

const open = computed({
  get: () => settings.isOpen.value,
  set: value => (value ? settings.open(settings.section.value) : settings.close())
})
const current = computed(() => SETTINGS_SECTIONS.find(item => item.id === settings.section.value))
</script>

<template>
  <UModal
    v-model:open="open"
    title="Settings"
    description="General, appearance, integration and notification settings for the app."
    :ui="{ content: 'max-w-4xl h-[min(40rem,85vh)] overflow-hidden' }"
  >
    <template #content>
      <div class="flex h-full min-h-0">
        <nav
          class="flex w-52 shrink-0 flex-col gap-1 border-e border-default bg-elevated/40 p-3"
          aria-label="Settings sections"
        >
          <h2 class="px-2.5 pt-1 pb-3 text-lg font-semibold text-highlighted">
            Settings
          </h2>
          <UButton
            v-for="item in SETTINGS_SECTIONS"
            :key="item.id"
            :label="item.label"
            :icon="item.icon"
            color="neutral"
            :variant="settings.section.value === item.id ? 'soft' : 'ghost'"
            :aria-current="settings.section.value === item.id ? 'page' : undefined"
            block
            class="justify-start"
            @click="settings.open(item.id)"
          />
        </nav>

        <div class="flex min-w-0 flex-1 flex-col">
          <div class="flex h-14 shrink-0 items-center justify-between ps-6 pe-3">
            <h3 class="text-xs font-medium tracking-wider text-muted uppercase">
              {{ current?.label }}
            </h3>
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="ghost"
              aria-label="Close settings"
              @click="settings.close()"
            />
          </div>
          <AppScrollArea
            class="min-h-0 flex-1"
            viewport-class="px-6 pb-6"
          >
            <SettingsGeneral v-if="settings.section.value === 'general'" />
            <SettingsAppearance v-else-if="settings.section.value === 'appearance'" />
            <SettingsIntegrations v-else-if="settings.section.value === 'integrations'" />
            <SettingsNotifications v-else-if="settings.section.value === 'notifications'" />
          </AppScrollArea>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import pluginSettingsPages from '#build/desktop/settings-pages'
import { settingsSectionOf, settingsSections } from '../../utils/settings-sections'

// Settings, as a modal over the current page: the sections on the left (the built-in ones, then
// the plugins' own pages), the chosen section's settings on the right. `useSettings()` opens and
// closes it; the shell renders it once.
const settings = useSettings()

const sections = settingsSections(pluginSettingsPages)
const builtIn = sections.filter(section => !section.plugin)
const plugins = sections.filter(section => section.plugin)
// One async component per plugin page, made once. A load that hangs fails after 15 s, into the
// page's error boundary.
const pageComponents = new Map(
  pluginSettingsPages.map(page => [
    page.id,
    markRaw(defineAsyncComponent({ loader: page.load, timeout: 15_000 }))
  ])
)

const open = computed({
  get: () => settings.isOpen.value,
  set: value => (value ? settings.open(settings.section.value) : settings.close())
})
// A section the app does not have (a plugin that went away) shows the first one.
const current = computed(() => settingsSectionOf(sections, settings.section.value))
const pageComponent = computed(() => pageComponents.get(current.value.id))

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function pageFailed(id: string, error: unknown) {
  console.error(`[settings] the Settings page of plugin "${id}" failed`, error)
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Settings"
    description="The app's settings, and those of its plugins."
    :ui="{ content: 'max-w-4xl h-[min(40rem,85vh)] overflow-hidden' }"
  >
    <template #content>
      <div class="flex h-full min-h-0">
        <nav
          class="flex w-52 shrink-0 flex-col gap-1 overflow-y-auto border-e border-default bg-elevated/40 p-3"
          aria-label="Settings sections"
        >
          <h2 class="px-2.5 pt-1 pb-3 text-lg font-semibold text-highlighted">
            Settings
          </h2>
          <template
            v-for="(group, index) in [builtIn, plugins]"
            :key="index"
          >
            <USeparator
              v-if="index > 0 && group.length > 0"
              class="my-2"
            />
            <UButton
              v-for="item in group"
              :key="item.id"
              :label="item.label"
              :icon="item.icon"
              color="neutral"
              :variant="current.id === item.id ? 'soft' : 'ghost'"
              :aria-current="current.id === item.id ? 'page' : undefined"
              block
              class="justify-start"
              @click="settings.open(item.id)"
            />
          </template>
        </nav>

        <div class="flex min-w-0 flex-1 flex-col">
          <div class="flex h-14 shrink-0 items-center justify-between ps-6 pe-3">
            <h3 class="text-xs font-medium tracking-wider text-muted uppercase">
              {{ current.label }}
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
            <SettingsGeneral v-if="current.id === 'general'" />
            <SettingsAppearance v-else-if="current.id === 'appearance'" />
            <SettingsIntegrations v-else-if="current.id === 'integrations'" />
            <SettingsNotifications v-else-if="current.id === 'notifications'" />
            <NuxtErrorBoundary
              v-else-if="pageComponent"
              :key="current.id"
              @error="pageFailed(current.id, $event)"
            >
              <component :is="pageComponent" />
              <template #error="{ error, clearError }">
                <UAlert
                  color="error"
                  variant="subtle"
                  icon="i-lucide-circle-alert"
                  title="This page could not be shown."
                  :description="errorMessage(error)"
                  :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => clearError() }]"
                />
              </template>
            </NuxtErrorBoundary>
          </AppScrollArea>
        </div>
      </div>
    </template>
  </UModal>
</template>

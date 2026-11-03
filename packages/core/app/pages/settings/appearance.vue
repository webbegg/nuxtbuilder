<script setup lang="ts">
import type { Appearance, ColorModePreference } from '../../utils/appearance'
import { COLOR_MODE_OPTIONS, saveErrorToast, themeCards } from '../../utils/appearance-options'

const { appearance, update } = useAppearance()
const colorMode = useColorMode()
const toast = useToast()

// The cards preview each theme in the mode the app shows now (System resolved).
const cards = computed(() => themeCards(colorMode.value === 'dark' ? 'dark' : 'light'))

// `update` re-applies the previous value and rethrows when saving fails.
async function change(patch: Partial<Appearance>) {
  try {
    await update(patch)
  } catch (error) {
    console.error('[appearance] save failed', error)
    toast.add(saveErrorToast())
  }
}
</script>

<template>
  <UDashboardPanel id="settings-appearance">
    <template #header>
      <AppNavbar title="Appearance" />
    </template>

    <template #body>
      <div class="flex max-w-3xl flex-col gap-6">
        <section class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2
              id="appearance-color-mode"
              class="font-medium text-highlighted"
            >
              Color mode
            </h2>
            <p class="text-sm text-muted">
              Light or dark, or as your system is now.
            </p>
          </div>
          <UTabs
            :model-value="appearance.colorMode"
            :items="COLOR_MODE_OPTIONS"
            :content="false"
            size="sm"
            aria-labelledby="appearance-color-mode"
            @update:model-value="change({ colorMode: $event as ColorModePreference })"
          />
        </section>

        <USeparator />

        <section class="flex flex-col gap-3">
          <div>
            <h2
              id="appearance-theme"
              class="font-medium text-highlighted"
            >
              Theme
            </h2>
            <p class="text-sm text-muted">
              Colors, fonts, icons and shapes used across the app.
            </p>
          </div>
          <div
            role="radiogroup"
            aria-labelledby="appearance-theme"
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          >
            <SettingsThemeCard
              v-for="card in cards"
              :key="card.value"
              :name="card.label"
              :description="card.description"
              :swatch="card.swatch"
              :selected="card.value === appearance.theme"
              @click="change({ theme: card.value })"
            />
          </div>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

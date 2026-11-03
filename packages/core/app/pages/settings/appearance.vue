<script setup lang="ts">
import type { Appearance } from '../../utils/appearance'
import { COLOR_MODE_OPTIONS, THEME_OPTIONS, saveErrorToast } from '../../utils/appearance-options'

const { appearance, update } = useAppearance()
const toast = useToast()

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
      <div class="flex max-w-xl flex-col gap-6">
        <UFormField
          label="Theme"
          description="Colors, fonts, icons and shapes used across the app."
        >
          <USelect
            :model-value="appearance.theme"
            :items="THEME_OPTIONS"
            class="w-full"
            @update:model-value="change({ theme: $event })"
          />
        </UFormField>

        <UFormField
          label="Color mode"
          description="Choose light, dark, or follow your system."
        >
          <URadioGroup
            :model-value="appearance.colorMode"
            :items="COLOR_MODE_OPTIONS"
            orientation="horizontal"
            @update:model-value="change({ colorMode: $event })"
          />
        </UFormField>
      </div>
    </template>
  </UDashboardPanel>
</template>

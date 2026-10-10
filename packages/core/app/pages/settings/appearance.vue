<script setup lang="ts">
import type { Appearance } from '../../utils/appearance'
import { COLOR_MODE_OPTIONS, NEUTRAL_OPTIONS, PRIMARY_OPTIONS, saveErrorToast } from '../../utils/appearance-options'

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
          description="Choose light, dark, or follow your system."
        >
          <URadioGroup
            :model-value="appearance.colorMode"
            :items="COLOR_MODE_OPTIONS"
            orientation="horizontal"
            @update:model-value="change({ colorMode: $event })"
          />
        </UFormField>

        <UFormField
          label="Primary color"
          description="Accent color used for buttons and highlights."
        >
          <USelect
            :model-value="appearance.primary"
            :items="PRIMARY_OPTIONS"
            class="w-full"
            @update:model-value="change({ primary: $event })"
          />
        </UFormField>

        <UFormField
          label="Neutral color"
          description="Gray scale used for text, borders and backgrounds."
        >
          <USelect
            :model-value="appearance.neutral"
            :items="NEUTRAL_OPTIONS"
            class="w-full"
            @update:model-value="change({ neutral: $event })"
          />
        </UFormField>
      </div>
    </template>
  </UDashboardPanel>
</template>

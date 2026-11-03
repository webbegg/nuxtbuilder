<script setup lang="ts">
import type { ThemeSwatch } from '../../utils/theme'

// One theme in the Settings → Appearance grid: a colour preview and its name.
// A radio inside the page's radiogroup; the page owns the selection.
defineProps<{
  name: string
  description: string
  swatch: ThemeSwatch
  selected: boolean
}>()

const appConfig = useAppConfig()
</script>

<template>
  <button
    type="button"
    role="radio"
    :aria-checked="selected"
    :title="description"
    class="flex flex-col gap-2 rounded-lg p-1.5 text-left ring-2 transition-shadow outline-none focus-visible:ring-primary"
    :class="selected ? 'ring-primary' : 'ring-transparent hover:ring-accented'"
  >
    <span
      class="flex h-16 w-full flex-col justify-center gap-2.5 rounded-md border border-default px-3"
      :style="{ backgroundColor: swatch.background }"
    >
      <span
        class="h-1 w-1/2 rounded-full"
        :style="{ backgroundColor: swatch.text }"
      />
      <span class="flex gap-1.5">
        <span
          v-for="(dot, index) in swatch.dots"
          :key="index"
          class="size-2.5 rounded-full"
          :style="{ backgroundColor: dot }"
        />
      </span>
    </span>
    <span
      class="flex items-center gap-1 px-0.5 text-sm"
      :class="selected ? 'font-semibold text-highlighted' : 'text-muted'"
    >
      {{ name }}
      <UIcon
        v-if="selected"
        :name="appConfig.ui.icons.check"
        class="size-4 shrink-0 text-primary"
      />
    </span>
  </button>
</template>

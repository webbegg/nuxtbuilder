<script setup lang="ts">
// The model and effort selects of the chat prompt. The effort select shows only for a model
// that takes effort levels.
import { DEFAULT_EFFORT, effortItems, modelItems, pickEffort, pickModel } from '../../model-picker'
import type { EffortLevel, ModelEntry, ModelSettings } from '../../models'

const props = defineProps<{ models: ModelEntry[] }>()
const settings = defineModel<ModelSettings>({ required: true })

const models = computed(() => modelItems(props.models))
const efforts = computed(() => effortItems(props.models, settings.value.model))

const model = computed({
  get: () => settings.value.model ?? undefined,
  set: (value) => {
    if (value) settings.value = pickModel(props.models, settings.value, value)
  }
})

// The menu is as wide as its descriptions need (up to 24rem), not as the select, and wraps them.
const MODEL_MENU_UI = {
  content: 'w-auto min-w-(--reka-select-trigger-width) max-w-[min(24rem,var(--reka-select-content-available-width))]',
  itemDescription: 'text-clip whitespace-normal'
}

const effort = computed({
  get: () => settings.value.effort ?? DEFAULT_EFFORT,
  set: (value: EffortLevel | typeof DEFAULT_EFFORT) => {
    settings.value = pickEffort(settings.value, value)
  }
})
</script>

<template>
  <div class="flex items-center gap-1">
    <USelect
      v-model="model"
      :items="models"
      variant="ghost"
      size="sm"
      :ui="MODEL_MENU_UI"
      aria-label="Model"
      data-test="ai-chat-model"
    />
    <USelect
      v-if="efforts.length > 0"
      v-model="effort"
      :items="efforts"
      variant="ghost"
      size="sm"
      aria-label="Effort"
      data-test="ai-chat-effort"
    />
  </div>
</template>

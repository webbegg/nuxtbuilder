<script setup lang="ts">
import pluginSettingsSections from '#build/desktop/settings-sections'
import { pluginSectionsOf, type BuiltInSettingsSectionId } from '../../utils/settings-sections'

// The sections plugins add to one Settings section (`ctx.addSettingsSection`), in plugin
// order, each in an error boundary so a failing plugin cannot break the modal.
const props = defineProps<{ section: BuiltInSettingsSectionId }>()

const sections = computed(() =>
  pluginSectionsOf(pluginSettingsSections, props.section).map(section => ({
    id: section.id,
    key: section.key,
    component: markRaw(defineAsyncComponent(section.load))
  }))
)

function sectionFailed(id: string, error: unknown) {
  console.error(`[settings] the section of plugin "${id}" failed`, error)
}
</script>

<template>
  <NuxtErrorBoundary
    v-for="item in sections"
    :key="item.key"
    @error="sectionFailed(item.id, $event)"
  >
    <component :is="item.component" />
    <template #error>
      <UAlert
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="This section could not be shown."
      />
    </template>
  </NuxtErrorBoundary>
</template>

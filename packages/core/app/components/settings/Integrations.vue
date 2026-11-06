<script setup lang="ts">
import pluginSettingsSections from '#build/desktop/settings-sections'
import { pluginSectionsOf } from '../../utils/settings-sections'

// The services the app connects to: every card comes from a plugin
// (`ctx.addSettingsSection('integrations', …)`).
const empty = pluginSectionsOf(pluginSettingsSections, 'integrations').length === 0
</script>

<template>
  <div class="flex flex-col gap-4">
    <SettingsPluginSections section="integrations" />
    <p
      v-if="empty"
      class="text-sm text-muted"
    >
      No integrations are installed.
    </p>
  </div>
</template>

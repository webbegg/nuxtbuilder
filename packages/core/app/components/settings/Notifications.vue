<script setup lang="ts">
import pluginSettingsSections from '#build/desktop/settings-sections'
import { pluginSectionsOf } from '../../utils/settings-sections'

// What notifies the user: every section comes from a plugin
// (`ctx.addSettingsSection('notifications', …)`).
const empty = pluginSectionsOf(pluginSettingsSections, 'notifications').length === 0
</script>

<template>
  <div class="flex flex-col gap-6">
    <SettingsPluginSections section="notifications" />
    <p
      v-if="empty"
      class="text-sm text-muted"
    >
      Nothing in the app sends notifications yet.
    </p>
  </div>
</template>

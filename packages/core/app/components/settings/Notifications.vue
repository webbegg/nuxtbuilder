<script setup lang="ts">
import pluginSettingsSections from '#build/desktop/settings-sections'
import { pluginSectionsOf } from '../../utils/settings-sections'
import {
  changeNotificationsEnabled,
  loadNotificationsEnabled,
  notificationsErrorToast
} from '../../utils/desktop-notifications'

const desktop = useDesktop()
const toast = useToast()

// The host-owned switch over every OS notification; hidden (undefined) where the host
// cannot tell, such as outside Electron or in an older host.
const enabled = ref<boolean>()
const saving = ref(false)

async function refresh() {
  enabled.value = await loadNotificationsEnabled(desktop)
}

async function toggle(value: boolean) {
  saving.value = true
  try {
    enabled.value = await changeNotificationsEnabled(desktop, value)
  } catch (error) {
    console.error('[notifications] switch failed', error)
    toast.add(notificationsErrorToast())
    await refresh()
  } finally {
    saving.value = false
  }
}

onMounted(refresh)

// What notifies the user: every section below the switch comes from a plugin
// (`ctx.addSettingsSection('notifications', …)`).
const empty = pluginSectionsOf(pluginSettingsSections, 'notifications').length === 0
</script>

<template>
  <div class="flex flex-col gap-6">
    <USwitch
      v-if="enabled !== undefined"
      :model-value="enabled"
      :loading="saving"
      :disabled="saving"
      label="Desktop notifications"
      description="Turn every notification of the app on or off."
      @update:model-value="toggle"
    />

    <SettingsPluginSections section="notifications" />

    <p
      v-if="empty"
      class="text-sm text-muted"
    >
      Nothing in the app sends notifications yet.
    </p>
  </div>
</template>

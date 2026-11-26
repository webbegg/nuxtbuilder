<script setup lang="ts">
import pluginNavItems from '#build/desktop/nav-items'
import pluginSettingsPages from '#build/desktop/settings-pages'
import { paletteGroups, shellNavLinks } from '../utils/shell'
import { saveErrorToast } from '../utils/appearance-options'
import { settingsSections } from '../utils/settings-sections'

// ⌘K (Ctrl+K): go to a page, open a Settings section, switch the color mode. The color mode
// is saved like Settings › Appearance does, so Nuxt UI's own toggle (which would not save) is off.
const settings = useSettings()
const { update } = useAppearance()
const toast = useToast()

const groups = paletteGroups({
  nav: shellNavLinks(pluginNavItems),
  settings: settingsSections(pluginSettingsPages),
  openSettings: section => settings.open(section),
  setColorMode: (colorMode) => {
    update({ colorMode }).catch(() => toast.add(saveErrorToast()))
  }
})
</script>

<template>
  <UDashboardSearch
    :groups="groups"
    :color-mode="false"
    placeholder="Go to a page, open a setting…"
  />
</template>

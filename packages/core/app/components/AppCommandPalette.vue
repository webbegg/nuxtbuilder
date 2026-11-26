<script setup lang="ts">
import pluginNavItems from '#build/desktop/nav-items'
import pluginSettingsPages from '#build/desktop/settings-pages'
import { paletteGroups, shellNavLinks } from '../utils/shell'
import { commandItems, shortcutsConfig } from '../utils/commands'
import { saveErrorToast } from '../utils/appearance-options'
import { settingsSections } from '../utils/settings-sections'

// ⌘K (Ctrl+K): run a command (`useCommands`), go to a page, open a Settings section, switch the
// color mode. The color mode is saved like Settings › Appearance does, so Nuxt UI's own toggle
// (which would not save) is off. Rendered once by the shell, it also runs the commands' shortcuts.
const settings = useSettings()
const { update } = useAppearance()
const toast = useToast()
const { commands } = useCommands()

const fixedGroups = paletteGroups({
  nav: shellNavLinks(pluginNavItems),
  settings: settingsSections(pluginSettingsPages),
  openSettings: section => settings.open(section),
  setColorMode: (colorMode) => {
    update({ colorMode }).catch(() => toast.add(saveErrorToast()))
  }
})

const groups = computed(() => {
  const items = commandItems(commands.value)
  return items.length === 0 ? fixedGroups : [{ id: 'commands', label: 'Commands', items }, ...fixedGroups]
})

defineShortcuts(computed(() => shortcutsConfig(commands.value)))
</script>

<template>
  <UDashboardSearch
    :groups="groups"
    :color-mode="false"
    placeholder="Run a command, go to a page, open a setting…"
  />
</template>

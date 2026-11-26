import type { SettingsSectionId } from '../utils/settings-sections'

/**
 * The Settings modal: which section it shows, or `undefined` while it is closed. The shell
 * renders the modal once; the navbar's cog (or any page) opens it with `open()`. A section is a
 * built-in one (`general`, `appearance`, `integrations`, `notifications`) or a plugin's own
 * page, named after the plugin (`ctx.addSettingsPage`).
 */
export function useSettings() {
  const section = useState<SettingsSectionId | undefined>('settings-section', () => undefined)

  return {
    section: readonly(section),
    isOpen: computed(() => section.value !== undefined),
    open: (id: SettingsSectionId = 'general') => {
      section.value = id
    },
    close: () => {
      section.value = undefined
    }
  }
}

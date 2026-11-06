/** The sections of the Settings modal, in the order its list shows them. */
export const SETTINGS_SECTIONS = [
  { id: 'general', label: 'General', icon: 'i-lucide-sliders-horizontal' },
  { id: 'appearance', label: 'Appearance', icon: 'i-lucide-palette' },
  { id: 'integrations', label: 'Integrations', icon: 'i-lucide-plug' },
  { id: 'notifications', label: 'Notifications', icon: 'i-lucide-bell' }
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

/** The sections plugins add to the one Settings section, in plugin order. */
export function pluginSectionsOf<T extends { section: string }>(
  list: readonly T[],
  section: SettingsSectionId
): T[] {
  return list.filter(item => item.section === section)
}

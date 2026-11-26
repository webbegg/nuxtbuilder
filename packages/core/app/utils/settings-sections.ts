/** The built-in sections of the Settings modal, in the order its list shows them. */
export const SETTINGS_SECTIONS = [
  { id: 'general', label: 'General', icon: 'i-lucide-sliders-horizontal' },
  { id: 'appearance', label: 'Appearance', icon: 'i-lucide-palette' },
  { id: 'integrations', label: 'Integrations', icon: 'i-lucide-plug' },
  { id: 'notifications', label: 'Notifications', icon: 'i-lucide-bell' }
] as const

/** A built-in section of the Settings modal. */
export type BuiltInSettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

/**
 * A section of the Settings modal: a built-in one, or a plugin's own page (its plugin id). The
 * built-in ids stay suggested; an id the app does not have opens the first section.
 */

export type SettingsSectionId = BuiltInSettingsSectionId | (string & {})

/** A plugin's own Settings page (`ctx.addSettingsPage`, `#build/desktop/settings-pages`). */
export interface SettingsPageData {
  id: string
  label: string
  icon?: string
}

/** An entry of the Settings list. */
export interface SettingsSectionEntry {
  id: SettingsSectionId
  label: string
  icon: string
  /** A plugin's own page, rather than a built-in section. */
  plugin: boolean
}

/** The icon of a plugin's page that names none. */
const PLUGIN_PAGE_ICON = 'i-lucide-puzzle'

/** Every section of the Settings modal: the built-in ones, then the plugins' own pages in plugin order. */
export function settingsSections(pages: readonly SettingsPageData[]): SettingsSectionEntry[] {
  return [
    ...SETTINGS_SECTIONS.map(({ id, label, icon }) => ({ id, label, icon, plugin: false })),
    ...pages.map(({ id, label, icon }) => ({ id, label, icon: icon ?? PLUGIN_PAGE_ICON, plugin: true }))
  ]
}

/** The section of `list` that `id` names, or the first one for an id the app does not have. */
export function settingsSectionOf(
  list: readonly SettingsSectionEntry[],
  id: SettingsSectionId | undefined
): SettingsSectionEntry {
  return list.find(section => section.id === id) ?? list[0]!
}

/** The sections plugins add to the one built-in Settings section, in plugin order. */
export function pluginSectionsOf<T extends { section: string }>(
  list: readonly T[],
  section: BuiltInSettingsSectionId
): T[] {
  return list.filter(item => item.section === section)
}

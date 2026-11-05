/** The sections of the Settings modal, in the order its list shows them. */
export const SETTINGS_SECTIONS = [
  { id: 'general', label: 'General', icon: 'i-lucide-sliders-horizontal' },
  { id: 'appearance', label: 'Appearance', icon: 'i-lucide-palette' }
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

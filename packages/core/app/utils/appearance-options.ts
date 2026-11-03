import type { ColorModePreference } from './appearance'
import { THEME_PRESETS, themeSwatch, type SwatchMode, type ThemeId, type ThemeSwatch } from './theme'

export interface AppearanceOption<T extends string> {
  label: string
  value: T
}

export const COLOR_MODE_OPTIONS: AppearanceOption<ColorModePreference>[] = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' }
]

export interface ThemeCard extends AppearanceOption<ThemeId> {
  description: string
  swatch: ThemeSwatch
}

/** One card per theme, in catalog order, previewed in the colour mode the app shows. */
export function themeCards(mode: SwatchMode): ThemeCard[] {
  return THEME_PRESETS.map(preset => ({
    label: preset.name,
    value: preset.id,
    description: preset.description,
    swatch: themeSwatch(preset.doc, mode)
  }))
}

/**
 * Toast payload shown when saving appearance fails (the previous value was restored).
 * It never includes the raw error: IPC errors carry Electron's prefix and file paths.
 */
export function saveErrorToast() {
  return {
    title: 'Could not save appearance',
    description: 'Your previous settings were restored.',
    color: 'error' as const
  }
}

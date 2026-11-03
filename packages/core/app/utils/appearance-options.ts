import type { ColorModePreference } from './appearance'
import { THEME_PRESETS, type ThemeId } from './theme'

export interface AppearanceOption<T extends string> {
  label: string
  value: T
}

export const COLOR_MODE_OPTIONS: AppearanceOption<ColorModePreference>[] = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' }
]

export const THEME_OPTIONS: (AppearanceOption<ThemeId> & { description: string })[] = THEME_PRESETS.map(
  preset => ({ label: preset.name, value: preset.id, description: preset.description })
)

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

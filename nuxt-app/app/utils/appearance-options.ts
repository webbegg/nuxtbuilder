import { NEUTRAL_COLORS, PRIMARY_COLORS, type ColorModePreference } from './appearance'

export interface AppearanceOption<T extends string> {
  label: string
  value: T
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function toOptions<T extends string>(values: readonly T[]): AppearanceOption<T>[] {
  return values.map(value => ({ label: capitalize(value), value }))
}

export const COLOR_MODE_OPTIONS: AppearanceOption<ColorModePreference>[] = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' }
]

export const PRIMARY_OPTIONS = toOptions(PRIMARY_COLORS)
export const NEUTRAL_OPTIONS = toOptions(NEUTRAL_COLORS)

const RESTORED_MESSAGE = 'Your previous settings were restored.'

/** Toast payload shown when saving appearance fails (the previous value was restored). */
export function saveErrorToast(error: unknown) {
  const message = error instanceof Error && error.message ? error.message : RESTORED_MESSAGE
  return { title: 'Could not save appearance', description: message, color: 'error' as const }
}

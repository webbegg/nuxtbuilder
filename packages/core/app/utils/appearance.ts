// Pure module (no `#imports`): runs under plain node vitest.
// The allow-lists are mirrored in packages/electron/src/main/appearance-store.ts;
// both test files pin the same lists.

export const COLOR_MODES = ['light', 'dark', 'system'] as const

export const PRIMARY_COLORS = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose'
] as const

export const NEUTRAL_COLORS = [
  'slate',
  'gray',
  'zinc',
  'neutral',
  'stone',
  'taupe',
  'mauve',
  'mist',
  'olive'
] as const

export type ColorModePreference = (typeof COLOR_MODES)[number]
export type PrimaryColor = (typeof PRIMARY_COLORS)[number]
export type NeutralColor = (typeof NEUTRAL_COLORS)[number]

export interface Appearance {
  colorMode: ColorModePreference
  primary: PrimaryColor
  neutral: NeutralColor
}

/** Must equal the defaults in app.config.ts (pinned by a test). */
export const DEFAULT_APPEARANCE: Appearance = {
  colorMode: 'system',
  primary: 'green',
  neutral: 'slate'
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
}

/** Lenient: keeps valid fields, defaults the rest, drops unknown keys. Never throws. */
export function parseAppearance(raw: unknown): Appearance {
  if (!isPlainObject(raw)) return { ...DEFAULT_APPEARANCE }
  return {
    colorMode: isOneOf(COLOR_MODES, raw.colorMode) ? raw.colorMode : DEFAULT_APPEARANCE.colorMode,
    primary: isOneOf(PRIMARY_COLORS, raw.primary) ? raw.primary : DEFAULT_APPEARANCE.primary,
    neutral: isOneOf(NEUTRAL_COLORS, raw.neutral) ? raw.neutral : DEFAULT_APPEARANCE.neutral
  }
}

/** Strict: every field must be valid. */
export function isAppearance(raw: unknown): raw is Appearance {
  return (
    isPlainObject(raw)
    && isOneOf(COLOR_MODES, raw.colorMode)
    && isOneOf(PRIMARY_COLORS, raw.primary)
    && isOneOf(NEUTRAL_COLORS, raw.neutral)
  )
}

export interface AppearanceTargets {
  colorMode: { preference: string, unknown?: boolean }
  appConfig: { ui: { colors: { primary: string, neutral: string } } }
}

/** Applies preferences to the color-mode and app-config objects (structural targets). */
export function applyAppearance(prefs: Appearance, { colorMode, appConfig }: AppearanceTargets): void {
  colorMode.preference = prefs.colorMode
  // On prerendered pages @nuxtjs/color-mode flags the mode as unknown and, on app:mounted,
  // restores its own stored preference. Clearing the flag keeps ours.
  colorMode.unknown = false
  appConfig.ui.colors.primary = prefs.primary
  appConfig.ui.colors.neutral = prefs.neutral
}

export interface UpdateAppearanceInput {
  current: Appearance
  patch: Partial<Appearance>
  apply: (prefs: Appearance) => void
  save: (prefs: Appearance) => Promise<Appearance>
}

/**
 * Merges a patch, applies it optimistically and saves it. An invalid merged value is
 * rejected before anything is applied. If the save fails, the previous value is
 * re-applied and the error is rethrown so the caller can surface it (ruling C1).
 */
export async function updateAppearance({ current, patch, apply, save }: UpdateAppearanceInput): Promise<Appearance> {
  const next = { ...current, ...patch }
  if (!isAppearance(next)) throw new Error('Invalid appearance')
  apply(next)
  try {
    return await save(next)
  } catch (error) {
    apply(current)
    throw error
  }
}

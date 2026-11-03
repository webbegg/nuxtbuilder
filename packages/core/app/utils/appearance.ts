// Pure module (no `#imports`): runs under plain node vitest.
// The theme ids are mirrored in packages/electron/src/main/appearance-store.ts;
// both test files pin the same list.
import { DEFAULT_THEME_ID, THEME_IDS, themePreset, themeUiConfig, type ThemeId } from './theme'

export const COLOR_MODES = ['light', 'dark', 'system'] as const

export type ColorModePreference = (typeof COLOR_MODES)[number]

export interface Appearance {
  colorMode: ColorModePreference
  theme: ThemeId
}

/** The Default theme's colors must equal the defaults in app.config.ts (pinned by a test). */
export const DEFAULT_APPEARANCE: Appearance = {
  colorMode: 'system',
  theme: DEFAULT_THEME_ID
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
}

/**
 * Lenient: keeps valid fields, defaults the rest, drops unknown keys. Never throws.
 * A value saved before themes (`primary`/`neutral`, no `theme`) reads as the Default theme.
 */
export function parseAppearance(raw: unknown): Appearance {
  if (!isPlainObject(raw)) return { ...DEFAULT_APPEARANCE }
  return {
    colorMode: isOneOf(COLOR_MODES, raw.colorMode) ? raw.colorMode : DEFAULT_APPEARANCE.colorMode,
    theme: isOneOf(THEME_IDS, raw.theme) ? raw.theme : DEFAULT_APPEARANCE.theme
  }
}

/** Strict: every field must be valid. */
export function isAppearance(raw: unknown): raw is Appearance {
  return (
    isPlainObject(raw)
    && isOneOf(COLOR_MODES, raw.colorMode)
    && isOneOf(THEME_IDS, raw.theme)
  )
}

export interface AppearanceTargets {
  colorMode: { preference: string, unknown?: boolean }
  appConfig: { ui: { colors: Record<string, string> } }
}

/** Applies preferences to the color-mode and app-config objects (structural targets). */
export function applyAppearance(prefs: Appearance, { colorMode, appConfig }: AppearanceTargets): void {
  colorMode.preference = prefs.colorMode
  // On prerendered pages @nuxtjs/color-mode flags the mode as unknown and, on app:mounted,
  // restores its own stored preference. Clearing the flag keeps ours.
  colorMode.unknown = false
  // Every alias is written, so nothing from the previous theme's colors survives.
  Object.assign(appConfig.ui.colors, themeUiConfig(themePreset(prefs.theme).doc).colors)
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

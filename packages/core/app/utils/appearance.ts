// Pure module (no `#imports`): runs under plain node vitest.
// The theme ids are mirrored in packages/electron/src/main/appearance-store.ts;
// both test files pin the same list.
import { DEFAULT_THEME_ID, THEME_IDS, themeCSS, themePreset, themeUiConfig, type ThemeId } from './theme'
import { mergeUi } from './theme/types'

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

/** The `<style>` element that carries the theme's runtime CSS. */
export const THEME_STYLE_ID = 'nuxtbuilder-theme'

/** Returns the theme `<style>` element, appending it to the end of `<head>` the first time. */
export function themeStyleElement(
  document: Pick<Document, 'getElementById' | 'createElement' | 'head'>
): { textContent: string | null } {
  const existing = document.getElementById(THEME_STYLE_ID)
  if (existing) return existing
  const style = document.createElement('style')
  style.id = THEME_STYLE_ID
  return document.head.appendChild(style)
}

type UiRecord = Record<string, unknown>

export interface AppearanceTargets {
  colorMode: { preference: string, unknown?: boolean }
  appConfig: { ui: UiRecord }
  stylesheet: { textContent: string | null }
}

// The app's own `ui` as it was before any theme: each theme is applied on top of it, so a
// theme's component overrides never outlive the switch to another theme.
const startingUi = new WeakMap<object, UiRecord>()

function startingUiOf(ui: UiRecord): UiRecord {
  let starting = startingUi.get(ui)
  if (!starting) {
    // JSON, not structuredClone: app config is a reactive proxy, which cannot be cloned.
    starting = JSON.parse(JSON.stringify(ui)) as UiRecord
    startingUi.set(ui, starting)
  }
  return starting
}

/**
 * Applies preferences to the color-mode, app-config and stylesheet targets (structural, so
 * tests use plain objects). The theme's colors and icons replace the current ones, its
 * component overrides are merged after the app's own, and its CSS fills the stylesheet.
 */
export function applyAppearance(prefs: Appearance, { colorMode, appConfig, stylesheet }: AppearanceTargets): void {
  colorMode.preference = prefs.colorMode
  // On prerendered pages @nuxtjs/color-mode flags the mode as unknown and, on app:mounted,
  // restores its own stored preference. Clearing the flag keeps ours.
  colorMode.unknown = false

  const doc = themePreset(prefs.theme).doc
  const ui = appConfig.ui
  const { colors: _colors, icons: startingIcons, ...appComponents } = startingUiOf(ui)
  const { colors, icons, ...themeComponents } = themeUiConfig(doc)
  const components = mergeUi(appComponents as Record<string, Record<string, unknown>>, themeComponents)

  for (const key of Object.keys(ui)) {
    if (key !== 'colors' && key !== 'icons' && !(key in components)) Reflect.deleteProperty(ui, key)
  }
  // A copy: the merge can hand back the starting snapshot's own objects.
  Object.assign(ui, structuredClone(components))
  ui.colors = Object.assign((ui.colors ?? {}) as Record<string, string>, colors)
  ui.icons = Object.assign((ui.icons ?? {}) as Record<string, string>, startingIcons, icons)
  stylesheet.textContent = themeCSS(doc)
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

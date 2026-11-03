// The theme catalog: Nuxt UI's theme presets, vendored from nuxt/ui
// docs/app/utils/theme (MIT License, Copyright (c) 2023 Nuxt), and the pure
// builders that turn a preset doc into runtime CSS and an `app.config` `ui`.
// Pure module (no `#imports`): runs under plain node vitest.
export { DEFAULT_THEME_ID, THEME_IDS, THEME_PRESETS, isThemeId, themePreset } from './presets'
export type { ThemeId, ThemePreset } from './presets'
export { themeCSS, themeTokens, themeUiConfig } from './serialize'
export { themeSwatch } from './swatch'
export type { SwatchMode, ThemeSwatch } from './swatch'
export type { ThemeUiConfig } from './serialize'
export { THEME_ICON_SETS } from './icons'
export type { ThemeIconMap, ThemeIconSet } from './icons'
export type { ColorAlias, ThemeDoc, ThemePalette } from './types'

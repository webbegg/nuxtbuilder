// Vendored from nuxt/ui docs/app/utils/theme/engine/serialize.ts (MIT License,
// Copyright (c) 2023 Nuxt), https://github.com/nuxt/ui.
// Adapted for runtime application instead of export: `themeCSS` is upstream
// `generateCSS` as a stylesheet injected at runtime (no Tailwind compile, so
// no `@import`/`@theme`: the theme variables land on `:root`, fonts are local
// and the heading serif rule is shipped at build time), and `themeUiConfig`
// is the `ui` object upstream `generateConfig` prints, with every colour
// alias and the complete icon map so applying it replaces a previous theme.
// Pure module (no `#imports`): runs under plain node vitest.
import { THEME_ICON_SETS } from './icons'
import type { ThemeIconMap } from './icons'
import { DEFAULT_COLORS, LIBRARY_TOKEN_DEFAULTS, THEME_DEFAULTS, mergeUi, styleComponents, styleTokens } from './types'
import type { ColorAlias, ThemeDoc } from './types'

/** The `app.config` `ui` record a theme sets: colours, icons, component overrides. */
export interface ThemeUiConfig {
  colors: Record<ColorAlias, string>
  icons: ThemeIconMap
  [component: string]: Record<string, unknown>
}

/**
 * The `--ui-*` tokens a doc overrides per mode: style expansion and explicit
 * token overrides merged, explicit last. Black-as-primary sets the light
 * primary on `:root` and the dark one here.
 */
export function themeTokens(doc: ThemeDoc): { light: Record<string, string>, dark: Record<string, string> } {
  const style = styleTokens(doc.style || {})
  return {
    light: { ...style.light, ...doc.tokens?.light },
    dark: {
      ...style.dark,
      ...(doc.blackAsPrimary ? { '--ui-primary': 'white' } : {}),
      ...doc.tokens?.dark
    }
  }
}

/** The runtime stylesheet for a doc, empty for the stock theme. */
export function themeCSS(doc: ThemeDoc): string {
  const lines: string[] = []

  // Upstream's `@theme` / `@theme static` variables. Tailwind compiles those to
  // `:root` variables in its theme layer; an unlayered `:root` overrides them.
  const rootVariables: string[] = []
  if (doc.font?.sans && doc.font.sans !== THEME_DEFAULTS.font) {
    rootVariables.push(`  --font-sans: '${doc.font.sans}', sans-serif;`)
  }
  if (doc.font?.serif) rootVariables.push(`  --font-serif: '${doc.font.serif}', serif;`)
  if (doc.font?.mono) rootVariables.push(`  --font-mono: '${doc.font.mono}', monospace;`)
  // Weight steps are live variables in tailwind v4, so remapping them
  // reaches every component, not just inherited text.
  for (const step of ['normal', 'medium', 'semibold', 'bold'] as const) {
    const weight = doc.font?.weights?.[step]
    if (weight !== undefined) {
      rootVariables.push(`  --font-weight-${step}: ${weight};`)
    }
  }
  for (const [name, palette] of Object.entries(doc.palettes || {})) {
    for (const [shade, color] of Object.entries(palette.shades)) {
      rootVariables.push(`  --color-${name}-${shade}: ${color};`)
    }
  }
  if (rootVariables.length) {
    lines.push('', ':root {', ...rootVariables, '}')
  }

  if (doc.fontSize !== undefined && doc.fontSize !== THEME_DEFAULTS.fontSize) {
    lines.push('', '@layer base {', '  html {', `    font-size: ${doc.fontSize}px;`, '  }', '}')
  }

  // Classless text has no utility to dereference the weight variable, and
  // case/tracking/leading are inherited properties. These element rules ride
  // `@layer base`: unlayered CSS outranks every layer, so a bare rule here
  // would beat the utilities too. In base they still beat preflight (same
  // layer, later source order) while utilities keep winning.
  const bodyLines: string[] = []
  if (doc.font?.weights?.normal !== undefined) bodyLines.push(`  font-weight: ${doc.font.weights.normal};`)
  if (doc.font?.uppercase) bodyLines.push('  text-transform: uppercase;')
  if (doc.font?.italic) bodyLines.push('  font-style: italic;')
  if (doc.font?.letterSpacing !== undefined) bodyLines.push(`  letter-spacing: ${doc.font.letterSpacing}em;`)
  if (doc.font?.lineHeight !== undefined) bodyLines.push(`  line-height: ${doc.font.lineHeight};`)
  if (bodyLines.length) {
    lines.push('', '@layer base {', '  body {', ...bodyLines.map(line => `  ${line}`), '  }', '}')
  }

  const rootLines: string[] = []
  if (doc.radius !== undefined && doc.radius !== THEME_DEFAULTS.radius) {
    rootLines.push(`  --ui-radius: ${doc.radius}rem;`)
  }
  if (doc.blackAsPrimary) {
    rootLines.push('  --ui-primary: black;')
  }
  if (rootLines.length) {
    lines.push('', ':root {', ...rootLines, '}')
  }

  const { light, dark } = themeTokens(doc)
  // `:root, .light` matches `<html class="dark">` too and lands after the
  // library's `.dark` block, so a light-only override would win in dark mode.
  // Restate the library's dark value so the `.dark` block wins it back.
  for (const [key, value] of Object.entries(light)) {
    if (key in dark) continue
    const fallback = (LIBRARY_TOKEN_DEFAULTS.dark as Record<string, string>)[key]
    if (fallback && fallback !== value) {
      dark[key] = fallback
    }
  }

  if (Object.keys(light).length) {
    lines.push('', ':root, .light {', ...Object.entries(light).map(([key, val]) => `  ${key}: ${val};`), '}')
  }
  if (Object.keys(dark).length) {
    lines.push('', '.dark {', ...Object.entries(dark).map(([key, val]) => `  ${key}: ${val};`), '}')
  }

  // drop the leading blank line, keep the stock theme an empty sheet
  return lines.slice(1).join('\n')
}

/** The `app.config` `ui` record for a doc, complete enough to replace another theme's. */
export function themeUiConfig(doc: ThemeDoc): ThemeUiConfig {
  const iconSet = doc.icons ?? THEME_DEFAULTS.icons
  const icons = Object.hasOwn(THEME_ICON_SETS, iconSet)
    ? THEME_ICON_SETS[iconSet as keyof typeof THEME_ICON_SETS]
    : THEME_ICON_SETS.lucide

  // Explicit components merge INTO the style expansion (classes concatenate,
  // explicit last), a spread would drop one side wholesale.
  const components = mergeUi(doc.style ? styleComponents(doc.style) : undefined, doc.components)

  // A fresh copy: callers merge it into reactive app config, which must
  // never write through to the shared preset and icon tables.
  return structuredClone({
    ...components,
    colors: { ...DEFAULT_COLORS, ...doc.colors },
    icons
  })
}

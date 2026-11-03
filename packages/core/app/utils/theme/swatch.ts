// A small colour preview of a theme, for the Settings → Appearance cards.
// Pure module (no `#imports`): runs under plain node vitest.
import tailwindColors from 'tailwindcss/colors'
import { themeTokens } from './serialize'
import { DEFAULT_COLORS, LIBRARY_TOKEN_DEFAULTS } from './types'
import type { ColorAlias, ThemeDoc } from './types'

export type SwatchMode = 'light' | 'dark'

/** CSS colours: the page background, a heading line and the five accent dots. */
export interface ThemeSwatch {
  background: string
  text: string
  dots: string[]
}

const DOT_TOKENS = ['--ui-primary', '--ui-secondary', '--ui-success', '--ui-warning', '--ui-error'] as const

const TAILWIND = tailwindColors as unknown as Record<string, Record<string, string> | undefined>

/**
 * The colours a doc paints in one mode, resolved without applying it: the
 * cards preview every theme while only one theme's stylesheet is live. Custom
 * palette shades are literals; Tailwind palettes read the live variable first
 * (core's `@theme static` redefines green), with the Tailwind value as fallback.
 */
export function themeSwatch(doc: ThemeDoc, mode: SwatchMode): ThemeSwatch {
  const tokens: Record<string, string> = {
    ...LIBRARY_TOKEN_DEFAULTS[mode],
    // themeCSS sets the light black primary on `:root`, under the light tokens.
    ...(doc.blackAsPrimary && mode === 'light' ? { '--ui-primary': 'black' } : {}),
    ...themeTokens(doc)[mode]
  }
  const color = (token: string) => resolveColor(doc, tokens[token]!)
  return {
    background: color('--ui-bg'),
    text: color('--ui-text-highlighted'),
    dots: DOT_TOKENS.map(color)
  }
}

function resolveColor(doc: ThemeDoc, value: string): string {
  const match = value.match(/^var\(--ui-color-(\w+)-(\d+)\)$/)
  if (!match) return value
  const [, alias, shade] = match as unknown as [string, ColorAlias, string]
  const palette = doc.colors?.[alias] ?? DEFAULT_COLORS[alias]
  const custom = doc.palettes?.[palette]?.shades[Number(shade) as keyof NonNullable<ThemeDoc['palettes']>[string]['shades']]
  if (custom) return custom
  const fallback = TAILWIND[palette]?.[shade]
  return fallback ? `var(--color-${palette}-${shade}, ${fallback})` : `var(--color-${palette}-${shade})`
}

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THEME_ID,
  THEME_IDS,
  THEME_PRESETS,
  isThemeId,
  themeCSS,
  themePreset,
  themeUiConfig
} from '.'
import { THEME_ICON_SETS } from './icons'

const require = createRequire(import.meta.url)

const parchment = themePreset('parchment').doc
const defaultDoc = themePreset('default').doc

/** The declarations of every top-level block whose selector is exactly `selector`. */
function block(css: string, selector: string): string {
  return [...`\n${css}`.matchAll(/\n([^\n{]+) \{\n([\s\S]*?)\n\}/g)]
    .filter(([, found]) => found === selector)
    .map(([, , body]) => body)
    .join('\n')
}

describe('theme catalog', () => {
  it('lists the 12 Nuxt UI presets in order', () => {
    expect(THEME_IDS).toEqual([
      'default', 'mono', 'cobalt', 'sky', 'mint', 'iris',
      'crimson', 'coral', 'sunset', 'carbon', 'bubblegum', 'parchment'
    ])
    expect(THEME_PRESETS.map(preset => preset.id)).toEqual([...THEME_IDS])
    expect(DEFAULT_THEME_ID).toBe('default')
  })

  it('resolves every preset by id', () => {
    for (const id of THEME_IDS) {
      const preset = themePreset(id)
      expect(preset.id).toBe(id)
      expect(preset.name).not.toBe('')
      expect(preset.doc.version).toBe(1)
    }
  })

  it('recognises only catalog ids', () => {
    expect(isThemeId('parchment')).toBe(true)
    expect(isThemeId('default')).toBe(true)
    expect(isThemeId('Parchment')).toBe(false)
    expect(isThemeId('nope')).toBe(false)
    expect(isThemeId(undefined)).toBe(false)
    expect(isThemeId(3)).toBe(false)
  })
})

describe('themeCSS', () => {
  const css = themeCSS(parchment)

  it('declares the custom palettes and fonts on :root', () => {
    const root = block(css, ':root')
    expect(root).toContain('--color-clay-500: oklch(67.2% 0.131 38.798);')
    expect(root).toContain('--color-parchment-100: oklch(96.5% 0.011 99);')
    expect(root).toContain('--font-sans: \'DM Sans\', sans-serif;')
    expect(root).toContain('--font-serif: \'Source Serif 4\', serif;')
    expect(css).toContain('--ui-radius: 0.375rem;')
  })

  it('puts light tokens under `:root, .light` and dark tokens under `.dark`', () => {
    expect(block(css, ':root, .light')).toContain('--ui-bg: var(--ui-color-neutral-100);')
    expect(block(css, '.dark')).toContain('--ui-primary: var(--ui-color-primary-500);')
  })

  it('restates the library dark value for a light-only override', () => {
    // parchment overrides --ui-bg-muted in light only: `:root, .light` also
    // matches <html class="dark">, so `.dark` must win the library value back
    expect(block(css, '.dark')).toContain('--ui-bg-muted: var(--ui-color-neutral-800);')
    // and leaves its own dark override alone
    expect(block(css, '.dark')).toContain('--ui-bg-accented: var(--ui-color-neutral-800);')
  })

  it('emits runtime-valid CSS only, for every preset', () => {
    for (const id of THEME_IDS) {
      const output = themeCSS(themePreset(id).doc)
      expect(output).not.toContain('@theme')
      expect(output).not.toContain('@import')
      expect(output).not.toContain('http')
      expect(output).not.toContain('h1')
    }
  })

  it('keeps the root font size and body text treatment', () => {
    expect(themeCSS(themePreset('cobalt').doc)).toContain('font-size: 15px;')
    const mint = themeCSS(themePreset('mint').doc)
    expect(mint).toContain('--font-weight-medium: 600;')
    expect(mint).toMatch(/body \{\n\s+font-weight: 500;/)
    expect(themeCSS(themePreset('iris').doc)).toContain('letter-spacing: -0.01em;')
  })

  it('pins a black primary for mono', () => {
    const mono = themeCSS(themePreset('mono').doc)
    expect(block(mono, ':root')).toContain('--ui-primary: black;')
    expect(block(mono, '.dark')).toContain('--ui-primary: white;')
  })

  it('emits nothing for the stock theme', () => {
    expect(themeCSS(defaultDoc)).toBe('')
  })
})

describe('themeUiConfig', () => {
  it('maps the parchment colors over the stock ones', () => {
    expect(themeUiConfig(parchment).colors).toEqual({
      primary: 'clay',
      secondary: 'blue',
      success: 'green',
      info: 'blue',
      warning: 'yellow',
      error: 'red',
      neutral: 'parchment'
    })
    expect(themeUiConfig(parchment).icons).toEqual(THEME_ICON_SETS.heroicons)
  })

  it('returns the stock colors, lucide icons and no component overrides by default', () => {
    expect(themeUiConfig(defaultDoc)).toEqual({
      colors: {
        primary: 'green',
        secondary: 'blue',
        success: 'green',
        info: 'blue',
        warning: 'yellow',
        error: 'red',
        neutral: 'slate'
      },
      icons: THEME_ICON_SETS.lucide
    })
  })

  it('merges the style expansion with explicit component overrides', () => {
    const mint = themeUiConfig(themePreset('mint').doc)
    expect(mint.button).toEqual({ defaultVariants: { size: 'lg' }, slots: { base: 'rounded-full' } })
    expect(mint.input).toEqual({ defaultVariants: { variant: 'soft', size: 'lg' }, slots: { base: 'rounded-full' } })
    expect(themeUiConfig(themePreset('coral').doc).card).toEqual({
      compoundVariants: [{ variant: 'outline', class: { root: 'ring-0 dark:ring shadow-xl shadow-black/5' } }]
    })
  })

  it('hands out copies, never the shared preset or icon tables', () => {
    const config = themeUiConfig(themePreset('mint').doc)
    config.icons.close = 'i-lucide-bug'
    ;(config.button!.slots as Record<string, string>).base = 'rounded-none'
    expect(THEME_ICON_SETS.iconoir.close).toBe('i-iconoir-xmark')
    expect(themeUiConfig(themePreset('mint').doc).button).toEqual({ defaultVariants: { size: 'lg' }, slots: { base: 'rounded-full' } })
  })

  it('falls back to lucide for an unknown icon set', () => {
    expect(themeUiConfig({ version: 1, icons: 'nope' }).icons).toEqual(THEME_ICON_SETS.lucide)
  })

  it('resolves every preset icon set', () => {
    for (const id of THEME_IDS) {
      const icons = themePreset(id).doc.icons ?? 'lucide'
      expect(Object.keys(THEME_ICON_SETS)).toContain(icons)
    }
  })
})

describe('icon sets', () => {
  const lucideKeys = Object.keys(THEME_ICON_SETS.lucide).sort()

  it('ships lucide plus the 7 preset sets', () => {
    expect(Object.keys(THEME_ICON_SETS).sort()).toEqual(
      ['bootstrap', 'heroicons', 'iconoir', 'lucide', 'material', 'phosphor', 'remix', 'tabler']
    )
  })

  it.each(Object.entries(THEME_ICON_SETS))('%s maps exactly the lucide keys', (_, icons) => {
    expect(Object.keys(icons).sort()).toEqual(lucideKeys)
  })

  it.each(Object.entries(THEME_ICON_SETS))('%s names icons that exist in their Iconify collection', (_, icons) => {
    const collections = new Map<string, Set<string>>()
    const missing: string[] = []
    for (const icon of Object.values(icons)) {
      // `i-<collection>:<name>` or `i-<collection>-<name>`, longest known collection first
      const match = icon.match(/^i-(bi|heroicons|iconoir|lucide|material-symbols|ph|ri|tabler)[:-](.+)$/)
      if (!match) {
        missing.push(icon)
        continue
      }
      const [, prefix, name] = match as unknown as [string, string, string]
      if (!collections.has(prefix)) {
        const json = JSON.parse(readFileSync(require.resolve(`@iconify-json/${prefix}/icons.json`), 'utf8'))
        collections.set(prefix, new Set([...Object.keys(json.icons), ...Object.keys(json.aliases ?? {})]))
      }
      if (!collections.get(prefix)!.has(name)) missing.push(icon)
    }
    expect(missing).toEqual([])
  })
})

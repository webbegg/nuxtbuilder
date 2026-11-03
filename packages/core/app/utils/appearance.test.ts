import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_APPEARANCE,
  applyAppearance,
  isAppearance,
  parseAppearance,
  THEME_STYLE_ID,
  themeStyleElement,
  updateAppearance
} from './appearance'
import type { Appearance } from './appearance'
import { THEME_IDS, themeCSS, themePreset, themeUiConfig } from './theme'

const valid = { colorMode: 'dark', theme: 'parchment' } as const

describe('appearance model', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to system / the Default theme', () => {
    expect(DEFAULT_APPEARANCE).toEqual({ colorMode: 'system', theme: 'default' })
  })

  it('matches the Default theme\'s colors to the defaults declared in app.config.ts', async () => {
    vi.stubGlobal('defineAppConfig', (config: unknown) => config)
    const module = await import('../app.config')
    const colors = (module.default as unknown as { ui: { colors: Record<string, string> } }).ui.colors
    const defaults = themeUiConfig(themePreset(DEFAULT_APPEARANCE.theme).doc).colors
    expect(colors.primary).toBe(defaults.primary)
    expect(colors.neutral).toBe(defaults.neutral)
  })

  it('pins the same 12 theme ids as packages/electron', () => {
    expect([...THEME_IDS]).toEqual([
      'default',
      'mono',
      'cobalt',
      'sky',
      'mint',
      'iris',
      'crimson',
      'coral',
      'sunset',
      'carbon',
      'bubblegum',
      'parchment'
    ])
  })
})

describe('parseAppearance (lenient)', () => {
  it('keeps a valid object unchanged', () => {
    expect(parseAppearance(valid)).toEqual(valid)
  })

  it('drops unknown extra keys', () => {
    const parsed = parseAppearance({ ...valid, x: 1 })
    expect(parsed).toEqual(valid)
    expect(Object.keys(parsed).sort()).toEqual(['colorMode', 'theme'])
  })

  it.each([[[]], ['text'], [null], [42], [undefined]])(
    'returns defaults for non-object root %j',
    (raw) => {
      expect(parseAppearance(raw)).toEqual(DEFAULT_APPEARANCE)
    }
  )

  it('keeps valid fields and defaults invalid ones', () => {
    expect(parseAppearance({ colorMode: 'dark', theme: 'bogus' })).toEqual({ colorMode: 'dark', theme: 'default' })
  })

  it('reads an earlier primary/neutral value as the Default theme, keeping its color mode', () => {
    expect(parseAppearance({ colorMode: 'dark', primary: 'rose', neutral: 'zinc' })).toEqual({
      colorMode: 'dark',
      theme: 'default'
    })
  })

  it('treats an unknown version as the current shape', () => {
    expect(parseAppearance({ version: 99, ...valid })).toEqual(valid)
  })

  it('returns a fresh object, not the shared defaults', () => {
    expect(parseAppearance(null)).not.toBe(DEFAULT_APPEARANCE)
  })
})

describe('isAppearance (strict)', () => {
  it('accepts a valid object', () => {
    expect(isAppearance(valid)).toBe(true)
  })

  it.each([
    ['bad colorMode', { ...valid, colorMode: 'purple' }],
    ['bad theme', { ...valid, theme: 'not-a-theme' }],
    ['the earlier primary/neutral shape', { colorMode: 'dark', primary: 'rose', neutral: 'zinc' }],
    ['null', null],
    ['string', 'dark'],
    ['array', [valid]],
    ['missing colorMode', { theme: 'mint' }],
    ['missing theme', { colorMode: 'dark' }]
  ])('rejects %s', (_label, raw) => {
    expect(isAppearance(raw)).toBe(false)
  })
})

describe('applyAppearance', () => {
  function targets(ui: Record<string, unknown> = {}) {
    return {
      colorMode: { preference: 'system' } as { preference: string, unknown?: boolean },
      appConfig: {
        ui: {
          colors: { primary: 'green', neutral: 'slate' },
          icons: { close: 'i-lucide-x', custom: 'i-lucide-star' },
          ...ui
        } as Record<string, unknown>
      },
      stylesheet: { textContent: null as string | null }
    }
  }

  const uiOf = (theme: Appearance['theme']) => themeUiConfig(themePreset(theme).doc)
  const colorsIn = (t: ReturnType<typeof targets>) => t.appConfig.ui.colors as Record<string, string>
  const iconsIn = (t: ReturnType<typeof targets>) => t.appConfig.ui.icons as Record<string, string>

  it('sets the color mode preference and the theme\'s ui colors', () => {
    const t = targets()
    applyAppearance(valid, t)
    expect(t.colorMode.preference).toBe('dark')
    expect(t.appConfig.ui.colors).toEqual(uiOf('parchment').colors)
    expect(colorsIn(t).primary).toBe('clay')
  })

  it('writes the theme\'s runtime stylesheet, and empties it for the Default theme', () => {
    const t = targets()
    applyAppearance(valid, t)
    expect(t.stylesheet.textContent).toBe(themeCSS(themePreset('parchment').doc))
    expect(t.stylesheet.textContent).toContain('--font-serif')
    applyAppearance({ colorMode: 'dark', theme: 'default' }, t)
    expect(t.stylesheet.textContent).toBe('')
  })

  it('sets the theme\'s complete icon map', () => {
    const t = targets()
    applyAppearance({ colorMode: 'light', theme: 'cobalt' }, t)
    expect(t.appConfig.ui.icons).toMatchObject(uiOf('cobalt').icons)
    expect(iconsIn(t).close).toBe(uiOf('cobalt').icons.close)
    expect(iconsIn(t).close).not.toBe('i-lucide-x')
  })

  it('adds the theme\'s component overrides and removes them when the next theme has none', () => {
    const t = targets()
    applyAppearance({ colorMode: 'light', theme: 'mint' }, t)
    const mint = uiOf('mint')
    const mintComponents = Object.keys(mint).filter(key => key !== 'colors' && key !== 'icons')
    expect(mintComponents.length).toBeGreaterThan(0)
    for (const key of mintComponents) expect(t.appConfig.ui[key]).toEqual(mint[key])

    applyAppearance({ colorMode: 'light', theme: 'default' }, t)
    for (const key of mintComponents) expect(t.appConfig.ui).not.toHaveProperty(key)
  })

  it('keeps the app\'s own component overrides under every theme, merged before the theme\'s', () => {
    const t = targets({ button: { slots: { base: 'app-button' } } })
    applyAppearance({ colorMode: 'light', theme: 'mint' }, t)
    expect((t.appConfig.ui.button as { slots: { base: string } }).slots.base).toMatch(/^app-button /)
    applyAppearance({ colorMode: 'light', theme: 'default' }, t)
    expect(t.appConfig.ui.button).toEqual({ slots: { base: 'app-button' } })
  })

  it('restores the starting icons when going back to the Default theme', () => {
    const t = targets()
    applyAppearance({ colorMode: 'light', theme: 'cobalt' }, t)
    applyAppearance({ colorMode: 'light', theme: 'default' }, t)
    expect(t.appConfig.ui.icons).toMatchObject({ ...uiOf('default').icons, custom: 'i-lucide-star' })
  })

  it('clears colorMode.unknown so the module mount hook cannot restore its own preference', () => {
    const t = targets()
    t.colorMode.unknown = true
    applyAppearance(valid, t)
    expect(t.colorMode.unknown).toBe(false)
  })

  it('is idempotent', () => {
    const t = targets()
    applyAppearance({ colorMode: 'dark', theme: 'mint' }, t)
    const once = structuredClone(t.appConfig.ui)
    applyAppearance({ colorMode: 'dark', theme: 'mint' }, t)
    expect(t.appConfig.ui).toEqual(once)
  })

  it('overwrites a previous theme with every color alias of the next one', () => {
    const t = targets()
    applyAppearance(valid, t)
    applyAppearance({ colorMode: 'light', theme: 'default' }, t)
    expect(t.colorMode.preference).toBe('light')
    expect(t.appConfig.ui.colors).toEqual(uiOf('default').colors)
    expect(t.appConfig.ui.colors).toMatchObject({ primary: 'green', neutral: 'slate' })
  })
})

describe('themeStyleElement', () => {
  function fakeDocument() {
    const elements = new Map<string, { id: string, textContent: string | null }>()
    const appended: unknown[] = []
    return {
      appended,
      doc: {
        getElementById: (id: string) => elements.get(id) ?? null,
        createElement: () => ({ id: '', textContent: null as string | null }),
        head: {
          appendChild: (el: { id: string, textContent: string | null }) => {
            elements.set(el.id, el)
            appended.push(el)
            return el
          }
        }
      }
    }
  }

  it('appends one style element to the head and reuses it afterwards', () => {
    const { doc, appended } = fakeDocument()
    const first = themeStyleElement(doc as never)
    const second = themeStyleElement(doc as never)
    expect(first).toBe(second)
    expect(appended).toEqual([first])
    expect((first as unknown as { id: string }).id).toBe(THEME_STYLE_ID)
  })
})

describe('updateAppearance', () => {
  const current: Appearance = { colorMode: 'light', theme: 'default' }

  it('merges the patch, applies it optimistically, saves and returns the saved value', async () => {
    const order: string[] = []
    const apply = vi.fn((_prefs: Appearance) => {
      order.push('apply')
    })
    const save = vi.fn(async (prefs: Appearance) => {
      order.push('save')
      return prefs
    })
    const result = await updateAppearance({ current, patch: { theme: 'coral' }, apply, save })
    const expected = { colorMode: 'light', theme: 'coral' }
    expect(result).toEqual(expected)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledWith(expected)
    expect(save).toHaveBeenCalledWith(expected)
    expect(order).toEqual(['apply', 'save'])
  })

  it('re-applies the previous value and rethrows when the save fails (ruling C1)', async () => {
    const apply = vi.fn()
    const failure = new Error('disk full')
    const save = vi.fn(async () => {
      throw failure
    })
    await expect(updateAppearance({ current, patch: { colorMode: 'dark' }, apply, save })).rejects.toBe(failure)
    expect(apply).toHaveBeenCalledTimes(2)
    expect(apply).toHaveBeenNthCalledWith(1, { colorMode: 'dark', theme: 'default' })
    expect(apply).toHaveBeenNthCalledWith(2, current)
  })

  it.each([
    ['colorMode', { colorMode: 'purple' }],
    ['theme', { theme: 'not-a-theme' }],
    ['undefined value', { theme: undefined }]
  ])('rejects an invalid merged %s before applying or saving', async (_label, patch) => {
    const apply = vi.fn()
    const save = vi.fn(async (prefs: Appearance) => prefs)
    await expect(updateAppearance({ current, patch: patch as Partial<Appearance>, apply, save })).rejects.toThrow(
      'Invalid appearance'
    )
    expect(apply).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})

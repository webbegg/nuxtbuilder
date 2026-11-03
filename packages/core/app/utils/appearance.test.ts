import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_APPEARANCE,
  applyAppearance,
  isAppearance,
  parseAppearance,
  updateAppearance
} from './appearance'
import type { Appearance } from './appearance'
import { THEME_IDS, themePreset, themeUiConfig } from './theme'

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
  function targets() {
    return {
      colorMode: { preference: 'system' },
      appConfig: { ui: { colors: { primary: 'green', neutral: 'slate' } as Record<string, string> } }
    }
  }

  const colorsOf = (theme: Appearance['theme']) => themeUiConfig(themePreset(theme).doc).colors

  it('sets the color mode preference and the theme\'s ui colors', () => {
    const t = targets()
    applyAppearance(valid, t)
    expect(t.colorMode.preference).toBe('dark')
    expect(t.appConfig.ui.colors).toEqual(colorsOf('parchment'))
    expect(t.appConfig.ui.colors.primary).toBe('clay')
  })

  it('clears colorMode.unknown so the module mount hook cannot restore its own preference', () => {
    const t = { ...targets(), colorMode: { preference: 'system', unknown: true } }
    applyAppearance(valid, t)
    expect(t.colorMode.unknown).toBe(false)
  })

  it('is idempotent', () => {
    const t = targets()
    applyAppearance(valid, t)
    applyAppearance(valid, t)
    expect(t.colorMode.preference).toBe('dark')
    expect(t.appConfig.ui.colors).toEqual(colorsOf('parchment'))
  })

  it('overwrites a previous theme with every color alias of the next one', () => {
    const t = targets()
    applyAppearance(valid, t)
    applyAppearance({ colorMode: 'light', theme: 'default' }, t)
    expect(t.colorMode.preference).toBe('light')
    expect(t.appConfig.ui.colors).toEqual(colorsOf('default'))
    expect(t.appConfig.ui.colors).toMatchObject({ primary: 'green', neutral: 'slate' })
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

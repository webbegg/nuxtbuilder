import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_APPEARANCE,
  NEUTRAL_COLORS,
  PRIMARY_COLORS,
  applyAppearance,
  isAppearance,
  parseAppearance,
  updateAppearance
} from './appearance'
import type { Appearance } from './appearance'

const valid = { colorMode: 'dark', primary: 'emerald', neutral: 'zinc' } as const

describe('appearance model', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to system / green / slate', () => {
    expect(DEFAULT_APPEARANCE).toEqual({ colorMode: 'system', primary: 'green', neutral: 'slate' })
  })

  it('matches the primary/neutral defaults declared in app.config.ts', async () => {
    vi.stubGlobal('defineAppConfig', (config: unknown) => config)
    const module = await import('../app.config')
    const colors = (module.default as unknown as { ui: { colors: Record<string, string> } }).ui.colors
    expect(colors.primary).toBe(DEFAULT_APPEARANCE.primary)
    expect(colors.neutral).toBe(DEFAULT_APPEARANCE.neutral)
  })

  it('pins the same 17 primary names as packages/electron', () => {
    expect([...PRIMARY_COLORS]).toEqual([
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
    ])
  })

  it('pins the same 9 neutral names as packages/electron', () => {
    expect([...NEUTRAL_COLORS]).toEqual([
      'slate',
      'gray',
      'zinc',
      'neutral',
      'stone',
      'taupe',
      'mauve',
      'mist',
      'olive'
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
    expect(Object.keys(parsed).sort()).toEqual(['colorMode', 'neutral', 'primary'])
  })

  it.each([[[]], ['text'], [null], [42], [undefined]])(
    'returns defaults for non-object root %j',
    (raw) => {
      expect(parseAppearance(raw)).toEqual(DEFAULT_APPEARANCE)
    }
  )

  it('keeps valid fields and defaults invalid ones', () => {
    expect(parseAppearance({ colorMode: 'dark', primary: 'bogus', neutral: 'zinc' })).toEqual({
      colorMode: 'dark',
      primary: 'green',
      neutral: 'zinc'
    })
  })

  it('treats an unknown version as the v1 shape', () => {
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
    ['bad primary', { ...valid, primary: 'not-a-color' }],
    ['neutral used as primary', { ...valid, primary: 'zinc' }],
    ['bad neutral', { ...valid, neutral: 'nope' }],
    ['null', null],
    ['string', 'dark'],
    ['array', [valid]],
    ['missing colorMode', { primary: 'rose', neutral: 'zinc' }],
    ['missing primary', { colorMode: 'dark', neutral: 'zinc' }],
    ['missing neutral', { colorMode: 'dark', primary: 'rose' }]
  ])('rejects %s', (_label, raw) => {
    expect(isAppearance(raw)).toBe(false)
  })
})

describe('applyAppearance', () => {
  function targets() {
    return {
      colorMode: { preference: 'system' },
      appConfig: { ui: { colors: { primary: 'green', neutral: 'slate' } } }
    }
  }

  it('sets the color mode preference and the ui colors', () => {
    const t = targets()
    applyAppearance(valid, t)
    expect(t.colorMode.preference).toBe('dark')
    expect(t.appConfig.ui.colors).toEqual({ primary: 'emerald', neutral: 'zinc' })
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
    expect(t.appConfig.ui.colors).toEqual({ primary: 'emerald', neutral: 'zinc' })
  })

  it('overwrites a previous application', () => {
    const t = targets()
    applyAppearance(valid, t)
    applyAppearance({ colorMode: 'light', primary: 'rose', neutral: 'stone' }, t)
    expect(t.colorMode.preference).toBe('light')
    expect(t.appConfig.ui.colors).toEqual({ primary: 'rose', neutral: 'stone' })
  })
})

describe('updateAppearance', () => {
  const current: Appearance = { colorMode: 'light', primary: 'green', neutral: 'slate' }

  it('merges the patch, applies it optimistically, saves and returns the saved value', async () => {
    const order: string[] = []
    const apply = vi.fn((_prefs: Appearance) => {
      order.push('apply')
    })
    const save = vi.fn(async (prefs: Appearance) => {
      order.push('save')
      return prefs
    })
    const result = await updateAppearance({ current, patch: { primary: 'rose' }, apply, save })
    const expected = { colorMode: 'light', primary: 'rose', neutral: 'slate' }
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
    expect(apply).toHaveBeenNthCalledWith(1, { colorMode: 'dark', primary: 'green', neutral: 'slate' })
    expect(apply).toHaveBeenNthCalledWith(2, current)
  })

  it.each([
    ['colorMode', { colorMode: 'purple' }],
    ['primary', { primary: 'not-a-color' }],
    ['neutral', { neutral: 'nope' }],
    ['undefined value', { primary: undefined }]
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

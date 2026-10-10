import { describe, expect, it } from 'vitest'
import { NEUTRAL_COLORS } from './appearance-store'
import {
  NEUTRAL_900_HEX,
  TITLEBAR_HEIGHT,
  buildChromeOptions,
  overlayFor,
  resolveWindowColors
} from './window-chrome'

describe('TITLEBAR_HEIGHT', () => {
  it('matches the Nuxt UI header height (4rem = 64px)', () => {
    expect(TITLEBAR_HEIGHT).toBe(64)
  })
})

describe('NEUTRAL_900_HEX', () => {
  it('pins the Tailwind v4 neutral-900 hex for every neutral', () => {
    expect(NEUTRAL_900_HEX).toEqual({
      slate: '#0f172b',
      gray: '#101828',
      zinc: '#18181b',
      neutral: '#171717',
      stone: '#1c1917',
      taupe: '#1d1816',
      mauve: '#1d161e',
      mist: '#161b1d',
      olive: '#1d1d16'
    })
  })

  it('covers every neutral in the allow-list with a valid #rrggbb value', () => {
    expect(Object.keys(NEUTRAL_900_HEX).sort()).toEqual([...NEUTRAL_COLORS].sort())
    for (const neutral of NEUTRAL_COLORS) {
      expect(NEUTRAL_900_HEX[neutral]).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})

describe('resolveWindowColors', () => {
  it('uses a white background and dark symbols in light mode', () => {
    expect(resolveWindowColors({ dark: false, neutral: 'slate' })).toEqual({
      background: '#ffffff',
      symbol: '#1f2937'
    })
  })

  it('ignores the neutral in light mode', () => {
    expect(resolveWindowColors({ dark: false, neutral: 'olive' }).background).toBe('#ffffff')
  })

  it('uses the neutral-900 background and light symbols in dark mode', () => {
    expect(resolveWindowColors({ dark: true, neutral: 'slate' })).toEqual({
      background: '#0f172b',
      symbol: '#f8fafc'
    })
    expect(resolveWindowColors({ dark: true, neutral: 'olive' })).toEqual({
      background: '#1d1d16',
      symbol: '#f8fafc'
    })
  })

  it.each([...NEUTRAL_COLORS])('dark background equals the pinned table for %s', (neutral) => {
    expect(resolveWindowColors({ dark: true, neutral }).background).toBe(NEUTRAL_900_HEX[neutral])
  })
})

describe('buildChromeOptions', () => {
  it('builds hiddenInset with traffic lights and no overlay on darwin', () => {
    const options = buildChromeOptions({ platform: 'darwin', dark: true, neutral: 'zinc' })
    expect(options).toEqual({
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 25 },
      backgroundColor: '#18181b'
    })
    expect(options).not.toHaveProperty('titleBarOverlay')
  })

  it.each(['win32', 'linux'] as const)(
    'builds a hidden title bar with overlay on %s',
    (platform) => {
      const dark = buildChromeOptions({ platform, dark: true, neutral: 'slate' })
      const light = buildChromeOptions({ platform, dark: false, neutral: 'slate' })
      expect(dark).toEqual({
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: '#01000000', symbolColor: '#f8fafc', height: 64 },
        backgroundColor: '#0f172b'
      })
      expect(light).toEqual({
        titleBarStyle: 'hidden',
        titleBarOverlay: { color: '#01000000', symbolColor: '#1f2937', height: 64 },
        backgroundColor: '#ffffff'
      })
      expect(dark).not.toHaveProperty('trafficLightPosition')
    }
  )

  it('treats other platforms like linux', () => {
    expect(buildChromeOptions({ platform: 'freebsd', dark: false, neutral: 'gray' })).toMatchObject(
      {
        titleBarStyle: 'hidden',
        titleBarOverlay: { height: 64 }
      }
    )
  })
})

describe('overlayFor', () => {
  it('is null on darwin', () => {
    expect(overlayFor({ platform: 'darwin', dark: true, neutral: 'slate' })).toBeNull()
    expect(overlayFor({ platform: 'darwin', dark: false, neutral: 'slate' })).toBeNull()
  })

  it.each(['win32', 'linux'] as const)(
    'returns the overlay for dark and light on %s',
    (platform) => {
      expect(overlayFor({ platform, dark: true, neutral: 'slate' })).toEqual({
        color: '#01000000',
        symbolColor: '#f8fafc',
        height: 64
      })
      expect(overlayFor({ platform, dark: false, neutral: 'slate' })).toEqual({
        color: '#01000000',
        symbolColor: '#1f2937',
        height: 64
      })
    }
  )
})

import { describe, expect, it } from 'vitest'
import { THEME_IDS } from './appearance-store'
import {
  THEME_BACKGROUND_HEX,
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

describe('THEME_BACKGROUND_HEX', () => {
  it("pins each theme's light and dark --ui-bg as sRGB hex", () => {
    expect(THEME_BACKGROUND_HEX).toEqual({
      default: { light: '#ffffff', dark: '#0f172b' },
      mono: { light: '#ffffff', dark: '#0a0a0a' },
      cobalt: { light: '#f8f9fa', dark: '#212529' },
      sky: { light: '#f9fbfb', dark: '#161b1d' },
      mint: { light: '#fbfbf9', dark: '#1d1d16' },
      iris: { light: '#fafafa', dark: '#1d161e' },
      crimson: { light: '#fafafa', dark: '#0a0a0a' },
      coral: { light: '#fafaf9', dark: '#1c1917' },
      sunset: { light: '#fbfaf9', dark: '#1d1816' },
      carbon: { light: '#fffaee', dark: '#292929' },
      bubblegum: { light: '#faeefa', dark: '#1c151d' },
      parchment: { light: '#f5f4eb', dark: '#1a1a19' }
    })
  })

  it('covers every theme id with valid #rrggbb values', () => {
    expect(Object.keys(THEME_BACKGROUND_HEX)).toEqual([...THEME_IDS])
    for (const theme of THEME_IDS) {
      expect(THEME_BACKGROUND_HEX[theme].light).toMatch(/^#[0-9a-f]{6}$/)
      expect(THEME_BACKGROUND_HEX[theme].dark).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})

describe('resolveWindowColors', () => {
  it('keeps the stock white background and dark symbols for the Default theme in light mode', () => {
    expect(resolveWindowColors({ dark: false, theme: 'default' })).toEqual({
      background: '#ffffff',
      symbol: '#1f2937'
    })
  })

  it('keeps the stock slate-900 background and light symbols for the Default theme in dark mode', () => {
    expect(resolveWindowColors({ dark: true, theme: 'default' })).toEqual({
      background: '#0f172b',
      symbol: '#f8fafc'
    })
  })

  it("uses the theme's own page background in each mode", () => {
    expect(resolveWindowColors({ dark: false, theme: 'parchment' })).toEqual({
      background: '#f5f4eb',
      symbol: '#1f2937'
    })
    expect(resolveWindowColors({ dark: true, theme: 'mint' })).toEqual({
      background: '#1d1d16',
      symbol: '#f8fafc'
    })
  })
})

describe('buildChromeOptions', () => {
  it('builds hiddenInset with traffic lights and no overlay on darwin', () => {
    const options = buildChromeOptions({ platform: 'darwin', dark: true, theme: 'mono' })
    expect(options).toEqual({
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 25 },
      backgroundColor: '#0a0a0a'
    })
    expect(options).not.toHaveProperty('titleBarOverlay')
  })

  it.each(['win32', 'linux'] as const)(
    'builds a hidden title bar with overlay on %s',
    (platform) => {
      const dark = buildChromeOptions({ platform, dark: true, theme: 'default' })
      const light = buildChromeOptions({ platform, dark: false, theme: 'default' })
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
    expect(buildChromeOptions({ platform: 'freebsd', dark: false, theme: 'sky' })).toMatchObject({
      titleBarStyle: 'hidden',
      titleBarOverlay: { height: 64 }
    })
  })
})

describe('overlayFor', () => {
  it('is null on darwin', () => {
    expect(overlayFor({ platform: 'darwin', dark: true, theme: 'default' })).toBeNull()
    expect(overlayFor({ platform: 'darwin', dark: false, theme: 'default' })).toBeNull()
  })

  it.each(['win32', 'linux'] as const)(
    'returns the overlay for dark and light on %s',
    (platform) => {
      expect(overlayFor({ platform, dark: true, theme: 'default' })).toEqual({
        color: '#01000000',
        symbolColor: '#f8fafc',
        height: 64
      })
      expect(overlayFor({ platform, dark: false, theme: 'default' })).toEqual({
        color: '#01000000',
        symbolColor: '#1f2937',
        height: 64
      })
    }
  )
})

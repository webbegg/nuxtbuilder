import type { BrowserWindowConstructorOptions, TitleBarOverlay } from 'electron'
import type { ThemeId } from './appearance-store'

/** Equals Nuxt UI `--ui-header-height` (4rem). */
export const TITLEBAR_HEIGHT = 64

/** Not fully transparent: a fully transparent overlay misbehaves on Linux. */
const OVERLAY_COLOR = '#01000000'
const LIGHT_SYMBOL = '#1f2937'
const DARK_SYMBOL = '#f8fafc'
/** Vertical center of the title bar minus half the traffic light height. */
const TRAFFIC_LIGHT_POSITION = { x: 16, y: TITLEBAR_HEIGHT / 2 - 7 }

/**
 * Each theme's page background (`--ui-bg`) in light and dark mode, resolved through its
 * neutral palette and converted from oklch to sRGB hex: Electron colour APIs do not take
 * oklch or CSS variables. Painted before the page loads, so no other colour flashes.
 * Regenerate when a preset's neutral, palettes or `--ui-bg` tokens change.
 */
export const THEME_BACKGROUND_HEX: Record<ThemeId, { light: string; dark: string }> = {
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
}

export interface ChromeInput {
  platform: NodeJS.Platform
  dark: boolean
  theme: ThemeId
}

export interface WindowColors {
  background: string
  symbol: string
}

export function resolveWindowColors({
  dark,
  theme
}: Pick<ChromeInput, 'dark' | 'theme'>): WindowColors {
  const background = THEME_BACKGROUND_HEX[theme]
  return dark
    ? { background: background.dark, symbol: DARK_SYMBOL }
    : { background: background.light, symbol: LIGHT_SYMBOL }
}

/** Title bar overlay for Windows/Linux; null on macOS (native traffic lights). */
export function overlayFor({ platform, dark, theme }: ChromeInput): TitleBarOverlay | null {
  if (platform === 'darwin') return null
  const { symbol } = resolveWindowColors({ dark, theme })
  return { color: OVERLAY_COLOR, symbolColor: symbol, height: TITLEBAR_HEIGHT }
}

export function buildChromeOptions(input: ChromeInput): Partial<BrowserWindowConstructorOptions> {
  const { background } = resolveWindowColors(input)
  const overlay = overlayFor(input)
  if (!overlay) {
    return {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: TRAFFIC_LIGHT_POSITION,
      backgroundColor: background
    }
  }
  return { titleBarStyle: 'hidden', titleBarOverlay: overlay, backgroundColor: background }
}

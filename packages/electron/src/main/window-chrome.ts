import type { BrowserWindowConstructorOptions, TitleBarOverlay } from 'electron'
import type { NeutralColor } from './appearance-store'

/** Equals Nuxt UI `--ui-header-height` (4rem). */
export const TITLEBAR_HEIGHT = 64

/** Not fully transparent: a fully transparent overlay misbehaves on Linux. */
const OVERLAY_COLOR = '#01000000'
const LIGHT_BACKGROUND = '#ffffff'
const LIGHT_SYMBOL = '#1f2937'
const DARK_SYMBOL = '#f8fafc'
/** Vertical center of the title bar minus half the traffic light height. */
const TRAFFIC_LIGHT_POSITION = { x: 16, y: TITLEBAR_HEIGHT / 2 - 7 }

/**
 * Tailwind v4 `<neutral>-900` converted from oklch to sRGB hex and pinned:
 * Electron color APIs do not accept oklch. Nuxt UI dark `--ui-bg` is neutral-900.
 */
export const NEUTRAL_900_HEX: Record<NeutralColor, string> = {
  slate: '#0f172b',
  gray: '#101828',
  zinc: '#18181b',
  neutral: '#171717',
  stone: '#1c1917',
  taupe: '#1d1816',
  mauve: '#1d161e',
  mist: '#161b1d',
  olive: '#1d1d16'
}

export interface ChromeInput {
  platform: NodeJS.Platform
  dark: boolean
  neutral: NeutralColor
}

export interface WindowColors {
  background: string
  symbol: string
}

export function resolveWindowColors({
  dark,
  neutral
}: Pick<ChromeInput, 'dark' | 'neutral'>): WindowColors {
  return dark
    ? { background: NEUTRAL_900_HEX[neutral], symbol: DARK_SYMBOL }
    : { background: LIGHT_BACKGROUND, symbol: LIGHT_SYMBOL }
}

/** Title bar overlay for Windows/Linux; null on macOS (native traffic lights). */
export function overlayFor({ platform, dark, neutral }: ChromeInput): TitleBarOverlay | null {
  if (platform === 'darwin') return null
  const { symbol } = resolveWindowColors({ dark, neutral })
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

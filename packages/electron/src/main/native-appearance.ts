import type { TitleBarOverlay } from 'electron'
import type { Appearance } from './appearance-store'
import { overlayFor, resolveWindowColors } from './window-chrome'

/** The slice of `BrowserWindow` that keeps in step with the appearance. */
export interface WindowLike {
  isDestroyed(): boolean
  setBackgroundColor(color: string): void
  setTitleBarOverlay(overlay: TitleBarOverlay): void
}

/** The slice of Electron's `nativeTheme` this module drives. */
export interface NativeThemePort {
  themeSource: 'system' | 'light' | 'dark'
  readonly shouldUseDarkColors: boolean
}

export interface NativeAppearanceOptions {
  initial: Appearance
  nativeTheme: NativeThemePort
  getWindows: () => WindowLike[]
  platform: NodeJS.Platform
}

export interface NativeAppearance {
  /** The latest preferences: the initial ones, then the last applied. */
  current(): Appearance
  /** Sets `nativeTheme.themeSource` from the current preferences only. */
  applyThemeSource(): void
  /** Stores the preferences, sets `themeSource` and re-syncs every window. */
  apply(appearance: Appearance): void
  /** Re-applies background (and title bar overlay, where there is one) to live windows. */
  sync(): void
}

/** Keeps the native theme and window chrome in step with the latest preferences. */
export function createNativeAppearance({
  initial,
  nativeTheme,
  getWindows,
  platform
}: NativeAppearanceOptions): NativeAppearance {
  let current = initial

  const applyThemeSource = (): void => {
    nativeTheme.themeSource = current.colorMode
  }

  const sync = (): void => {
    const chrome = { platform, dark: nativeTheme.shouldUseDarkColors, neutral: current.neutral }
    const overlay = overlayFor(chrome)
    const { background } = resolveWindowColors(chrome)
    for (const window of getWindows()) {
      if (window.isDestroyed()) continue
      window.setBackgroundColor(background)
      if (overlay) window.setTitleBarOverlay(overlay)
    }
  }

  return {
    current: () => current,
    applyThemeSource,
    apply(appearance) {
      current = appearance
      applyThemeSource()
      sync()
    },
    sync
  }
}

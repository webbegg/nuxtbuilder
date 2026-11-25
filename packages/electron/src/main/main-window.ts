import type { BrowserWindowConstructorOptions } from 'electron'
import type { ThemeId } from './appearance-store'
import { buildChromeOptions } from './window-chrome'
import type { Rect, Size } from './window-state'

/** The main window's size the first time, and when its saved place is off screen. */
export const MAIN_WINDOW_SIZE: Size = { width: 1200, height: 800 }
export const MAIN_WINDOW_MIN_SIZE: Size = { width: 800, height: 600 }

export interface MainWindowOptionsInput {
  platform: NodeJS.Platform
  dark: boolean
  theme: ThemeId
  icon: string
  preloadPath: string
  /** Where the window opens (see `initialWindowBounds`); the default size, centered, without. */
  bounds?: Rect | Size
}

/** BrowserWindow options for the main window. */
export function buildMainWindowOptions({
  platform,
  dark,
  theme,
  icon,
  preloadPath,
  bounds = MAIN_WINDOW_SIZE
}: MainWindowOptionsInput): BrowserWindowConstructorOptions {
  return {
    ...bounds,
    minWidth: MAIN_WINDOW_MIN_SIZE.width,
    minHeight: MAIN_WINDOW_MIN_SIZE.height,
    show: false,
    autoHideMenuBar: true,
    ...(platform === 'linux' ? { icon } : {}),
    ...buildChromeOptions({ platform, dark, theme }),
    webPreferences: {
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  }
}

/** The slice of `WebContents` the guards use. */
export interface GuardedWebContents {
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void
  on(
    event: 'will-navigate',
    listener: (event: { preventDefault(): void }, url: string) => void
  ): void
}

export interface WindowGuardsOptions {
  nuxtUrl: string
  openExternal: (url: string) => void
}

export function attachWindowGuards(
  webContents: GuardedWebContents,
  { nuxtUrl, openExternal }: WindowGuardsOptions
): void {
  const nuxtOrigin = new URL(nuxtUrl).origin

  // Only http(s) links leave the app, and they open in the system browser.
  webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) openExternal(details.url)
    return { action: 'deny' }
  })

  // Keep the window on the Nuxt origin.
  webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== nuxtOrigin) event.preventDefault()
  })
}

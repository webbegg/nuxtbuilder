import type { BrowserWindowConstructorOptions } from 'electron'
import type { NeutralColor } from './appearance-store'
import { buildChromeOptions } from './window-chrome'

export interface MainWindowOptionsInput {
  platform: NodeJS.Platform
  dark: boolean
  neutral: NeutralColor
  icon: string
  preloadPath: string
}

/** BrowserWindow options for the main window. */
export function buildMainWindowOptions({
  platform,
  dark,
  neutral,
  icon,
  preloadPath
}: MainWindowOptionsInput): BrowserWindowConstructorOptions {
  return {
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    ...(platform === 'linux' ? { icon } : {}),
    ...buildChromeOptions({ platform, dark, neutral }),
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

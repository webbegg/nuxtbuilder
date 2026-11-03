import type { BrowserWindowConstructorOptions, Rectangle } from 'electron'
import { isPluginPagePath, pluginPagePrefix, type DesktopAlertSize } from '@nuxtbuilder/kit/main'
import type { ThemeId } from './appearance-store'
import { resolveWindowColors } from './window-chrome'

/** An alert window's size in pixels, with both dimensions resolved. */
export type AlertWindowSize = Required<DesktopAlertSize>

/** The alert's default size; the page scrolls when its content does not fit. */
export const ALERT_WINDOW_SIZE = { width: 420, height: 360 } as const

/** The bounds the host keeps a plugin's alert size within. */
export const ALERT_WINDOW_BOUNDS = {
  min: { width: 280, height: 160 },
  max: { width: 960, height: 800 }
} as const

/**
 * The size an alert opens at: each dimension `size` gives, rounded and kept within
 * `ALERT_WINDOW_BOUNDS`, and the default for the others. Throws, naming the plugin, for a
 * dimension that is not a finite number.
 */
export function resolveAlertSize(
  pluginId: string,
  size: DesktopAlertSize = {}
): AlertWindowSize {
  const dimension = (name: 'width' | 'height'): number => {
    const value: unknown = size[name]
    if (value === undefined) return ALERT_WINDOW_SIZE[name]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(
        `Plugin "${pluginId}": the alert ${name} must be a finite number of pixels, got ${JSON.stringify(value) ?? String(value)}.`
      )
    }
    const { min, max } = ALERT_WINDOW_BOUNDS
    return Math.min(max[name], Math.max(min[name], Math.round(value)))
  }
  return { width: dimension('width'), height: dimension('height') }
}

export interface AlertWindowOptionsInput {
  platform: NodeJS.Platform
  dark: boolean
  theme: ThemeId
  /** Work area of the display the alert appears on (the one under the cursor). */
  workArea: Rectangle
  preloadPath: string
  /** The window's size; `ALERT_WINDOW_SIZE` when omitted. */
  size?: AlertWindowSize
}

/** Centers `size` on `area`, never starting left of or above it. */
function centerOn(
  area: Rectangle,
  size: AlertWindowSize
): { x: number; y: number } {
  return {
    x: area.x + Math.max(0, Math.round((area.width - size.width) / 2)),
    y: area.y + Math.max(0, Math.round((area.height - size.height) / 2))
  }
}

/**
 * BrowserWindow options for an alert: frameless, fixed-size, above everything and on every
 * workspace. It is created hidden and shown with `showInactive()`, so it never takes
 * keyboard focus from what the user is typing. On macOS it is a non-activating panel,
 * which also lets it float over full-screen apps.
 */
export function buildAlertWindowOptions({
  platform,
  dark,
  theme,
  workArea,
  preloadPath,
  size = ALERT_WINDOW_SIZE
}: AlertWindowOptionsInput): BrowserWindowConstructorOptions {
  return {
    width: size.width,
    height: size.height,
    ...centerOn(workArea, size),
    ...(platform === 'darwin' ? { type: 'panel' } : {}),
    frame: false,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: resolveWindowColors({ dark, theme }).background,
    webPreferences: {
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  }
}

/** The IPC channel an open alert page receives new data on (see the preload's `onAlertData`). */
export const ALERT_DATA_CHANNEL = 'desktop:alert-data'

/** The slice of `BrowserWindow` an alert window needs. */
export interface AlertWindowLike {
  isDestroyed(): boolean
  loadURL(url: string): Promise<void>
  showInactive(): void
  close(): void
  setAlwaysOnTop(flag: boolean, level: 'screen-saver'): void
  setVisibleOnAllWorkspaces(
    visible: boolean,
    options: { visibleOnFullScreen: boolean; skipTransformProcessType: boolean }
  ): void
  once(event: 'ready-to-show', listener: () => void): void
  on(event: 'closed', listener: () => void): void
  webContents: {
    send(channel: string, data: unknown): void
    /** `did-finish-load`: the page (and the preload before it) finished loading. */
    on(event: 'did-finish-load', listener: () => void): void
  }
}

export interface AlertWindowsOptions {
  /** The Nuxt origin; alert routes load there only. */
  origin: string
  platform: NodeJS.Platform
  preloadPath: string
  /** The current appearance, for the background painted before the page loads. */
  appearance: () => { dark: boolean; theme: ThemeId }
  /** Work area of the display under the cursor (Electron's `screen`). */
  cursorWorkArea: () => Rectangle
  /** Creates the `BrowserWindow` (and attaches the window guards). */
  createWindow: (options: BrowserWindowConstructorOptions) => AlertWindowLike
  log: Pick<Console, 'error'>
}

/** One plugin's alert window, as the main-module context exposes it. */
export interface PluginAlerts {
  open(route: string, data: unknown, size?: DesktopAlertSize): void
  update(data: unknown): void
  close(): void
}

export interface AlertWindows {
  /** The alert window of plugin `id`: one per plugin, reused while it is open. */
  forPlugin(id: string): PluginAlerts
  /** Whether `window` is one of the alert windows (they have no title bar overlay). */
  owns(window: unknown): boolean
}

/**
 * Resolves `route` on `origin`, refusing anything that is not a path of the app or that
 * leaves the plugin's own page namespace (`/<id>` and below), so one plugin cannot open
 * another plugin's page. The check runs on the resolved path, after `..` segments.
 */
function appUrl(origin: string, route: unknown, pluginId: string): string {
  const url =
    typeof route === 'string' && route.startsWith('/') ? new URL(route, origin) : undefined
  if (!url || url.origin !== origin) {
    throw new Error(
      `Plugin "${pluginId}": the alert route must be an app path such as "/${pluginId}/alert", got ${JSON.stringify(route)}.`
    )
  }
  if (!isPluginPagePath(pluginId, url.pathname)) {
    throw new Error(
      `Plugin "${pluginId}": the alert route must live under "${pluginPagePrefix(pluginId)}", got ${JSON.stringify(route)}.`
    )
  }
  return url.href
}

/** An open alert: its window, the URL it shows and the latest data the plugin gave it. */
interface OpenAlert {
  window: AlertWindowLike
  url: string
  data: unknown
}

/**
 * The host's alert windows, keyed by plugin id: opening an open alert again reuses its
 * window (navigating when the route changed, sending it the new data) instead of
 * creating another one. Data sent before a page can receive it is not lost: every time
 * the window's page finishes loading, it is sent the latest data (the preload keeps it
 * until the page subscribes with `onAlertData`).
 */
export function createAlertWindows(options: AlertWindowsOptions): AlertWindows {
  const { origin, log } = options
  const open = new Map<string, OpenAlert>()
  const windows = new WeakSet<object>()

  const current = (id: string): OpenAlert | undefined => {
    const entry = open.get(id)
    return entry && !entry.window.isDestroyed() ? entry : undefined
  }

  const load = (id: string, window: AlertWindowLike, url: string): void => {
    window.loadURL(url).catch((error: unknown) => {
      log.error(`[alerts] "${id}" alert failed to load`, error)
    })
  }

  const create = (
    id: string,
    url: string,
    data: unknown,
    size: AlertWindowSize
  ): void => {
    const window = options.createWindow(
      buildAlertWindowOptions({
        ...options.appearance(),
        platform: options.platform,
        workArea: options.cursorWorkArea(),
        preloadPath: options.preloadPath,
        size
      })
    )
    windows.add(window)
    const entry: OpenAlert = { window, url, data }
    open.set(id, entry)
    window.on('closed', () => {
      if (open.get(id) === entry) open.delete(id)
    })
    window.webContents.on('did-finish-load', () => {
      if (!window.isDestroyed()) window.webContents.send(ALERT_DATA_CHANNEL, entry.data)
    })
    // The constructor options cannot set the level or full-screen spaces.
    window.setAlwaysOnTop(true, 'screen-saver')
    // Skipping the process type change keeps a background app's Dock icon hidden.
    window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
    window.once('ready-to-show', () => window.showInactive())
    load(id, window, url)
  }

  return {
    forPlugin: (id) => ({
      open(route, data, size) {
        const url = appUrl(origin, route, id)
        const windowSize = resolveAlertSize(id, size)
        const entry = current(id)
        // The size applies when the window is created: an open alert keeps its own.
        if (!entry) return create(id, url, data, windowSize)
        entry.data = data
        if (entry.url !== url) {
          // The new page gets the data once it has loaded.
          entry.url = url
          load(id, entry.window, url)
        } else {
          entry.window.webContents.send(ALERT_DATA_CHANNEL, data)
        }
      },
      update(data) {
        const entry = current(id)
        if (!entry) return
        entry.data = data
        entry.window.webContents.send(ALERT_DATA_CHANNEL, data)
      },
      close() {
        current(id)?.window.close()
      }
    }),
    owns: (window) => typeof window === 'object' && window !== null && windows.has(window)
  }
}

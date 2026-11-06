import type { BrowserWindowConstructorOptions, Rectangle } from 'electron'
import {
  isPluginPagePath,
  pluginPagePrefix,
  type DesktopAlertOptions,
  type DesktopAlertSize
} from '@nuxtbuilder/kit/main'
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

/**
 * How an alert window is laid out: centered at a size, or covering the whole display
 * (see `DesktopAlertOptions.fullscreen`).
 */
export type AlertWindowLayout =
  | { fullscreen: false; size: AlertWindowSize }
  | { fullscreen: true }

/**
 * The layout an alert opens with: fullscreen when `options.fullscreen` is true, otherwise
 * the size `resolveAlertSize` resolves. Throws, naming the plugin, for a `fullscreen` that
 * is not a boolean, for a width or height given with `fullscreen: true` and for the
 * dimensions `resolveAlertSize` refuses.
 */
export function resolveAlertLayout(
  pluginId: string,
  options: DesktopAlertOptions = {}
): AlertWindowLayout {
  const { fullscreen, ...size } = options
  const mode: unknown = fullscreen
  if (mode !== undefined && typeof mode !== 'boolean') {
    throw new Error(
      `Plugin "${pluginId}": the alert fullscreen option must be true or false, got ${JSON.stringify(mode) ?? String(mode)}.`
    )
  }
  if (mode !== true) return { fullscreen: false, size: resolveAlertSize(pluginId, size) }
  if (size.width !== undefined || size.height !== undefined) {
    throw new Error(
      `Plugin "${pluginId}": a fullscreen alert covers the whole display, so it takes no width or height, got ${JSON.stringify(size)}.`
    )
  }
  return { fullscreen: true }
}

/** The display an alert appears on (the one under the cursor). */
export interface AlertDisplay {
  /** The whole display, menu bar and taskbar included: a fullscreen alert covers it. */
  bounds: Rectangle
  /** The display without the menu bar, Dock or taskbar: a sized alert is centered on it. */
  workArea: Rectangle
}

export interface AlertWindowOptionsInput {
  platform: NodeJS.Platform
  dark: boolean
  theme: ThemeId
  display: AlertDisplay
  preloadPath: string
  /** The window's layout; `ALERT_WINDOW_SIZE`, centered, when omitted. */
  layout?: AlertWindowLayout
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

/** A fully transparent background, so the native blur (or the desktop) shows through. */
const TRANSPARENT = '#00000000'

/**
 * The see-through background of a fullscreen alert, so the page can paint a translucent
 * overlay over the desktop. macOS blurs it with the full-screen UI material, which follows
 * the light or dark appearance; `active` keeps the blur while the app is inactive (alerts
 * never take focus), where the default would turn it flat gray. Windows draws an acrylic
 * backdrop, which shows through the transparent background color (not `transparent`,
 * whose composited window gets no system backdrop). Linux has no native blur.
 */
function fullscreenBackdrop(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === 'darwin') {
    return { transparent: true, vibrancy: 'fullscreen-ui', visualEffectState: 'active' }
  }
  if (platform === 'win32') return { backgroundMaterial: 'acrylic' }
  return { transparent: true }
}

/**
 * BrowserWindow options for an alert: frameless, fixed-size, above everything and on every
 * workspace. It is created hidden and shown with `showInactive()`, so it never takes
 * keyboard focus from what the user is typing. On macOS it is a non-activating panel,
 * which also lets it float over full-screen apps.
 *
 * A fullscreen alert is a window sized to the display's whole bounds, not native
 * fullscreen (which would open a Space of its own on macOS): it cannot be moved, has no
 * shadow or rounded corners, may cover the macOS menu bar and is see-through (see
 * `fullscreenBackdrop`).
 */
export function buildAlertWindowOptions({
  platform,
  dark,
  theme,
  display,
  preloadPath,
  layout = { fullscreen: false, size: ALERT_WINDOW_SIZE }
}: AlertWindowOptionsInput): BrowserWindowConstructorOptions {
  const fullscreen = layout.fullscreen
  const { x, y, width, height } = fullscreen
    ? display.bounds
    : { ...layout.size, ...centerOn(display.workArea, layout.size) }
  return {
    width,
    height,
    x,
    y,
    ...(platform === 'darwin' ? { type: 'panel' } : {}),
    // A frameless window may only go over the menu bar when it may exceed the screen.
    ...(fullscreen && platform === 'darwin' ? { enableLargerThanScreen: true } : {}),
    frame: false,
    show: false,
    resizable: false,
    ...(fullscreen ? { movable: false } : {}),
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    ...(fullscreen ? { hasShadow: false, roundedCorners: false } : {}),
    ...(fullscreen ? fullscreenBackdrop(platform) : {}),
    backgroundColor: fullscreen ? TRANSPARENT : resolveWindowColors({ dark, theme }).background,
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
  /** The display under the cursor (Electron's `screen`). */
  cursorDisplay: () => AlertDisplay
  /** Creates the `BrowserWindow` (and attaches the window guards). */
  createWindow: (options: BrowserWindowConstructorOptions) => AlertWindowLike
  log: Pick<Console, 'error'>
}

/** One plugin's alert window, as the main-module context exposes it. */
export interface PluginAlerts {
  open(route: string, data: unknown, options?: DesktopAlertOptions): void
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
    layout: AlertWindowLayout
  ): void => {
    const window = options.createWindow(
      buildAlertWindowOptions({
        ...options.appearance(),
        platform: options.platform,
        display: options.cursorDisplay(),
        preloadPath: options.preloadPath,
        layout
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
      open(route, data, alertOptions) {
        const url = appUrl(origin, route, id)
        const layout = resolveAlertLayout(id, alertOptions)
        const entry = current(id)
        // The layout applies when the window is created: an open alert keeps its own.
        if (!entry) return create(id, url, data, layout)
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

// The tray popover (`desktop.tray.leftClick: 'popover'`): a small window under the tray icon that
// a left click opens and closes, and that hides when it loses focus. Described without Electron
// so it can be tested with fakes; `index.ts` gives it real windows and the screen.
import type { BrowserWindowConstructorOptions, Rectangle } from 'electron'
import type { ThemeId } from './appearance-store'
import { resolveWindowColors } from './window-chrome'

/** The popover's size in pixels. */
export interface PopoverSize {
  width: number
  height: number
}

/**
 * Where the popover opens: centered on the tray icon, just below it when the icon is in the top
 * half of the display (the macOS menu bar), else just above it (a taskbar at the bottom), and
 * kept inside `workArea`, the display without its menu bar, Dock or taskbar.
 */
/**
 * Whether hiding the popover with a tray click should hide the app, so the app used before it is
 * active again. macOS only, and only when the popover is the app's only window: hiding the app
 * hides every window, a minimized one or an alert that is about to show included.
 */
export function hidesAppAfterPopover(platform: NodeJS.Platform, otherWindows: number): boolean {
  return platform === 'darwin' && otherWindows === 0
}

export function popoverPosition(
  icon: Rectangle,
  size: PopoverSize,
  workArea: Rectangle
): { x: number; y: number } {
  const clamp = (value: number, start: number, length: number, extent: number): number =>
    Math.max(start, Math.min(value, start + length - extent))
  const centered = Math.round(icon.x + icon.width / 2 - size.width / 2)
  const below = icon.y + icon.height / 2 < workArea.y + workArea.height / 2
  const y = below ? icon.y + icon.height : icon.y - size.height
  return {
    x: clamp(centered, workArea.x, workArea.width, size.width),
    y: clamp(y, workArea.y, workArea.height, size.height)
  }
}

export interface PopoverWindowOptionsInput {
  platform: NodeJS.Platform
  dark: boolean
  theme: ThemeId
  size: PopoverSize
  preloadPath: string
}

/** A fully transparent background, so the native material shows through the page. */
const TRANSPARENT = '#00000000'

/**
 * BrowserWindow options for the popover: frameless, fixed, above the other windows and out of the
 * taskbar, created hidden. On macOS it has the system's popover material behind a see-through
 * background (kept while the app is inactive); a page with a transparent background shows it.
 * Elsewhere it paints the theme's background until the page loads.
 */
export function buildPopoverWindowOptions({
  platform,
  dark,
  theme,
  size,
  preloadPath
}: PopoverWindowOptionsInput): BrowserWindowConstructorOptions {
  return {
    width: size.width,
    height: size.height,
    frame: false,
    show: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    ...(platform === 'darwin'
      ? { vibrancy: 'popover', visualEffectState: 'active', backgroundColor: TRANSPARENT }
      : { backgroundColor: resolveWindowColors({ dark, theme }).background }),
    webPreferences: {
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  }
}

/** The slice of `BrowserWindow` the popover needs. */
export interface PopoverWindowLike {
  isDestroyed(): boolean
  isVisible(): boolean
  loadURL(url: string): Promise<void>
  show(): void
  hide(): void
  focus(): void
  close(): void
  setPosition(x: number, y: number): void
  setVisibleOnAllWorkspaces(
    visible: boolean,
    options: { visibleOnFullScreen: boolean; skipTransformProcessType: boolean }
  ): void
  once(event: 'ready-to-show', listener: () => void): void
  on(event: 'blur' | 'closed', listener: () => void): void
}

export interface PopoverOptions {
  /** The page it shows, on the app's origin. */
  url: string
  size: PopoverSize
  platform: NodeJS.Platform
  preloadPath: string
  /** The current appearance, for the background painted before the page loads. */
  appearance: () => { dark: boolean; theme: ThemeId }
  /** The tray icon's bounds on screen (Electron's `tray.getBounds()`). */
  anchor: () => Rectangle
  /** The work area of the display nearest that point (Electron's `screen`). */
  workAreaNear: (point: { x: number; y: number }) => Rectangle
  /** Creates the `BrowserWindow` (and attaches the window guards). */
  createWindow: (options: BrowserWindowConstructorOptions) => PopoverWindowLike
  /** Milliseconds, for telling the click that blurred the popover from a later one. */
  now: () => number
  /**
   * Makes the app the active one (Electron's `app.focus({ steal: true })`). A background app is
   * not active, so the shown popover would have focus but get no keystrokes.
   */
  activate: () => void
  /**
   * Hands the app back when a tray click hid the popover: the app it activated would otherwise
   * stay in front with no window, and the keyboard would go nowhere. Not called when a click
   * elsewhere hid it, since that click already made another app the active one.
   */
  deactivate: () => void
  log: Pick<Console, 'error'>
}

export interface Popover {
  /** Shows the popover under the tray icon, or hides it when it shows. */
  toggle(): void
  /** Whether `window` is the popover's window (it is not one of the app's windows). */
  owns(window: unknown): boolean
}

/**
 * A click on the tray icon while the popover shows first takes its focus, which hides it, then
 * reaches the icon. A toggle this soon after a blur hid the popover belongs to that click, so it
 * leaves the popover hidden instead of opening it again.
 */
export const BLUR_CLICK_MS = 300

/**
 * The tray popover. Its window is created on the first toggle and kept, hidden, between uses, so
 * the page keeps its state and opens at once; a closed window is created again on the next one.
 */
export function createPopover(options: PopoverOptions): Popover {
  const { size, log } = options
  let window: PopoverWindowLike | undefined
  // Set while the first page loads: a toggle then has nothing to show yet.
  let loading = false
  let hiddenByBlurAt = Number.NEGATIVE_INFINITY

  // Where the icon is now: the menu bar may have moved it, or it may be on another display.
  const position = (): { x: number; y: number } => {
    const anchor = options.anchor()
    return popoverPosition(anchor, size, options.workAreaNear({ x: anchor.x, y: anchor.y }))
  }

  const reveal = (target: PopoverWindowLike): void => {
    target.show()
    target.focus()
    options.activate()
  }

  const create = (): void => {
    const created = options.createWindow({
      ...buildPopoverWindowOptions({
        ...options.appearance(),
        platform: options.platform,
        size,
        preloadPath: options.preloadPath
      }),
      ...position()
    })
    window = created
    loading = true
    created.on('closed', () => {
      if (window === created) window = undefined
    })
    created.on('blur', () => {
      if (!created.isVisible()) return
      hiddenByBlurAt = options.now()
      created.hide()
    })
    // It opens on the Space the user is on, full-screen apps included. Skipping the process
    // type change keeps a background app's Dock icon hidden.
    created.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
    created.once('ready-to-show', () => {
      loading = false
      reveal(created)
    })
    // A page that failed to load never gets ready to show: close it, so the next toggle tries
    // again in a new window instead of waiting on this one.
    created.loadURL(options.url).catch((error: unknown) => {
      log.error('[popover] the page failed to load', error)
      if (window === created) loading = false
      if (!created.isDestroyed()) created.close()
    })
  }

  return {
    toggle() {
      const current = window && !window.isDestroyed() ? window : undefined
      if (!current) return create()
      if (loading) return
      if (current.isVisible()) {
        current.hide()
        return options.deactivate()
      }
      if (options.now() - hiddenByBlurAt < BLUR_CLICK_MS) return
      const { x, y } = position()
      current.setPosition(x, y)
      reveal(current)
    },
    owns: (candidate) => candidate !== undefined && candidate === window
  }
}

import { dirname } from 'node:path'

/** A rectangle in screen points, as Electron's `Rectangle`. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

/** The main window's last size, position and maximized state. */
export interface WindowState {
  bounds: Rect
  maximized: boolean
}

const FILE_VERSION = 1
/** The top strip of the window that must be on a display: the title bar, where it is dragged. */
const TITLE_BAR_HEIGHT = 40
/** How much of that strip must be visible to grab it. */
const GRAB_WIDTH = 100
const GRAB_HEIGHT = 20
const DEFAULT_DEBOUNCE_MS = 500

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
}

function isRect(raw: unknown): raw is Rect {
  if (!isPlainObject(raw)) return false
  const { x, y, width, height } = raw
  return (
    [x, y, width, height].every((value) => typeof value === 'number' && Number.isFinite(value)) &&
    (width as number) > 0 &&
    (height as number) > 0
  )
}

/** Strict on the bounds, lenient on the flag. Never throws. */
export function parseWindowState(raw: unknown): WindowState | undefined {
  if (!isPlainObject(raw) || !isRect(raw.bounds)) return undefined
  const { x, y, width, height } = raw.bounds
  return { bounds: { x, y, width, height }, maximized: raw.maximized === true }
}

/**
 * Whether the window's title bar can be grabbed on `area`: enough of its top strip lies on the
 * display. A window may span displays or sit a few pixels past an edge (Windows counts its
 * invisible resize border, about 7 px, in the bounds of a snapped window).
 */
function titleBarOn(bounds: Rect, area: Rect): boolean {
  const top = Math.min(bounds.height, TITLE_BAR_HEIGHT)
  const width = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
  const height = Math.min(bounds.y + top, area.y + area.height) - Math.max(bounds.y, area.y)
  return width >= Math.min(GRAB_WIDTH, bounds.width) && height >= Math.min(GRAB_HEIGHT, top)
}

/**
 * Where the main window opens: the saved bounds when its title bar can be grabbed on one of
 * the connected displays' work areas, otherwise the default size (Electron centers it). A
 * display that was unplugged must not leave the window out of reach. The maximized state is
 * kept either way.
 */
export function initialWindowBounds(
  saved: WindowState | undefined,
  workAreas: Rect[],
  fallback: Size,
  minimum: Size
): { bounds: Rect | Size; maximized: boolean } {
  if (!saved) return { bounds: { ...fallback }, maximized: false }
  if (!workAreas.some((area) => titleBarOn(saved.bounds, area))) {
    return { bounds: { ...fallback }, maximized: saved.maximized }
  }
  return {
    bounds: {
      ...saved.bounds,
      width: Math.max(saved.bounds.width, minimum.width),
      height: Math.max(saved.bounds.height, minimum.height)
    },
    maximized: saved.maximized
  }
}

/** The slice of `BrowserWindow` the store watches. */
export interface TrackedWindow {
  on(event: 'resize' | 'move' | 'maximize' | 'unmaximize' | 'close', listener: () => void): void
  /** The bounds the window returns to when it is no longer maximized or full screen. */
  getNormalBounds(): Rect
  isMaximized(): boolean
  isMinimized(): boolean
}

/**
 * Synchronous on purpose: the last write happens in the window's `close` event, while the app
 * may be quitting, and an asynchronous write could be cut short. The file is tiny.
 */
export interface WindowStateFs {
  readFileSync(path: string, encoding: 'utf8'): string
  writeFileSync(path: string, data: string, encoding: 'utf8'): void
  renameSync(from: string, to: string): void
  mkdirSync(path: string, options: { recursive: true }): unknown
}

export interface WindowStateStoreOptions {
  filePath: string
  fs: WindowStateFs
  /** How long the window must stay still before its state is written. */
  debounceMs?: number
  log?: { warn(...args: unknown[]): void }
}

export interface WindowStateStore {
  /** The saved state, or nothing when there is none or it cannot be read. */
  load(): WindowState | undefined
  /** Writes the window's state after it moves or resizes, and when it closes. */
  track(window: TrackedWindow): void
}

export function createWindowStateStore({
  filePath,
  fs,
  debounceMs = DEFAULT_DEBOUNCE_MS,
  log = console
}: WindowStateStoreOptions): WindowStateStore {
  const tmpPath = `${filePath}.tmp`
  let written: string | undefined

  function load(): WindowState | undefined {
    let text: string
    try {
      text = fs.readFileSync(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
        log.warn('[window-state] could not read the saved window state', error)
      }
      return undefined
    }
    try {
      const state = parseWindowState(JSON.parse(text))
      if (!state) log.warn('[window-state] the saved window state is not valid, ignoring it')
      return state
    } catch (error) {
      log.warn('[window-state] the saved window state is not valid JSON, ignoring it', error)
      return undefined
    }
  }

  function write(state: WindowState): void {
    const text = JSON.stringify({ version: FILE_VERSION, ...state })
    if (text === written) return
    try {
      fs.mkdirSync(dirname(filePath), { recursive: true })
      fs.writeFileSync(tmpPath, text, 'utf8')
      fs.renameSync(tmpPath, filePath)
      written = text
    } catch (error) {
      log.warn('[window-state] could not save the window state', error)
    }
  }

  function track(window: TrackedWindow): void {
    let timer: ReturnType<typeof setTimeout> | undefined

    const save = (): void => {
      timer = undefined
      // A minimized window reports a stale frame (macOS) or -32000 (Windows): keep the last good one.
      if (window.isMinimized()) return
      write({ bounds: window.getNormalBounds(), maximized: window.isMaximized() })
    }

    const schedule = (): void => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(save, debounceMs)
    }

    for (const event of ['resize', 'move', 'maximize', 'unmaximize'] as const) {
      window.on(event, schedule)
    }
    window.on('close', () => {
      if (timer !== undefined) clearTimeout(timer)
      save()
    })
  }

  return { load, track }
}

import type { BrowserWindowConstructorOptions } from 'electron'
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  BLUR_CLICK_MS,
  buildPopoverWindowOptions,
  createPopover,
  hidesAppAfterPopover,
  popoverPosition,
  type PopoverWindowLike
} from './popover-window'

const WORK_AREA = { x: 0, y: 25, width: 1440, height: 875 }
const SIZE = { width: 360, height: 480 }

describe('hidesAppAfterPopover', () => {
  it('on macOS, hides the app when the popover is its only window', () => {
    expect(hidesAppAfterPopover('darwin', 0)).toBe(true)
  })

  // Hiding the app would hide a minimized main window too, or an alert that is about to show:
  // the caller counts every other window, not just the ones that show.
  it('keeps the app when it has any other window', () => {
    expect(hidesAppAfterPopover('darwin', 1)).toBe(false)
  })

  it('elsewhere, never hides the app', () => {
    expect(hidesAppAfterPopover('win32', 0)).toBe(false)
    expect(hidesAppAfterPopover('linux', 0)).toBe(false)
  })
})

describe('popoverPosition', () => {
  it('opens just below a menu-bar icon, centered on it', () => {
    const icon = { x: 1000, y: 0, width: 24, height: 24 }
    expect(popoverPosition(icon, SIZE, WORK_AREA)).toEqual({ x: 832, y: 25 })
  })

  it('stays on the display when the icon is near its right edge', () => {
    const icon = { x: 1410, y: 0, width: 24, height: 24 }
    expect(popoverPosition(icon, SIZE, WORK_AREA)).toEqual({ x: 1080, y: 25 })
  })

  it('stays on the display when the icon is near its left edge', () => {
    const icon = { x: 10, y: 0, width: 24, height: 24 }
    expect(popoverPosition(icon, SIZE, WORK_AREA)).toEqual({ x: 0, y: 25 })
  })

  it('opens above an icon in a taskbar at the bottom (Windows)', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 }
    const icon = { x: 1700, y: 1044, width: 32, height: 32 }
    expect(popoverPosition(icon, SIZE, workArea)).toEqual({ x: 1536, y: 560 })
  })
})

describe('buildPopoverWindowOptions', () => {
  const base = { dark: false, theme: 'default' as const, size: SIZE, preloadPath: '/p.cjs' }

  it('is a frameless, fixed window above the others, out of the taskbar, created hidden', () => {
    const options = buildPopoverWindowOptions({ ...base, platform: 'win32' })
    expect(options).toMatchObject({
      width: 360,
      height: 480,
      frame: false,
      show: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: {
        preload: '/p.cjs',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    expect(options.backgroundColor).toMatch(/^#[0-9a-f]{6}$/i)
    expect(options.vibrancy).toBeUndefined()
  })

  it('on macOS, shows the popover material behind a see-through page, even when inactive', () => {
    const options = buildPopoverWindowOptions({ ...base, platform: 'darwin' })
    expect(options).toMatchObject({
      vibrancy: 'popover',
      visualEffectState: 'active',
      backgroundColor: '#00000000'
    })
  })
})

interface FakeWindow extends PopoverWindowLike {
  options: BrowserWindowConstructorOptions
  visible: boolean
  destroyed: boolean
  emit(event: 'blur' | 'closed' | 'ready-to-show'): void
}

interface Setup {
  popover: ReturnType<typeof createPopover>
  windows: FakeWindow[]
  activate: Mock
  deactivate: Mock
  createWindow: Mock
  log: { error: Mock }
  advance(ms: number): void
}

function setup(options: { loadError?: Error } = {}): Setup {
  let time = 10_000
  const windows: FakeWindow[] = []
  const log = { error: vi.fn() }
  const activate = vi.fn()
  const deactivate = vi.fn()
  const createWindow = vi.fn((windowOptions: BrowserWindowConstructorOptions): FakeWindow => {
    const listeners: Record<string, (() => void)[]> = {}
    const on = (event: string, listener: () => void): void => {
      ;(listeners[event] ??= []).push(listener)
    }
    const window: FakeWindow = {
      options: windowOptions,
      visible: false,
      destroyed: false,
      emit: (event) => {
        const list = listeners[event] ?? []
        if (event === 'ready-to-show') listeners[event] = []
        for (const listener of list) listener()
      },
      isDestroyed: () => window.destroyed,
      isVisible: () => window.visible,
      loadURL: vi.fn(async () => {
        if (options.loadError) throw options.loadError
      }),
      show: vi.fn(() => void (window.visible = true)),
      hide: vi.fn(() => void (window.visible = false)),
      focus: vi.fn(),
      close: vi.fn(),
      setPosition: vi.fn(),
      setVisibleOnAllWorkspaces: vi.fn(),
      once: on,
      on
    }
    windows.push(window)
    return window
  })
  const popover = createPopover({
    url: 'http://127.0.0.1:3000/nudge',
    size: SIZE,
    platform: 'darwin',
    preloadPath: '/p.cjs',
    appearance: () => ({ dark: true, theme: 'default' }),
    anchor: () => ({ x: 1000, y: 0, width: 24, height: 24 }),
    workAreaNear: () => WORK_AREA,
    createWindow,
    now: () => time,
    activate,
    deactivate,
    log
  })
  return {
    popover,
    windows,
    activate,
    deactivate,
    createWindow,
    log,
    advance: (ms: number) => void (time += ms)
  }
}

describe('createPopover', () => {
  it('the first toggle creates the window under the icon, loads the page and shows it once ready', () => {
    const { popover, windows } = setup()
    popover.toggle()
    const window = windows[0]
    expect(window?.options).toMatchObject({
      x: 832,
      y: 25,
      width: 360,
      height: 480,
      vibrancy: 'popover'
    })
    expect(window?.loadURL).toHaveBeenCalledWith('http://127.0.0.1:3000/nudge')
    expect(window?.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
    expect(window?.show).not.toHaveBeenCalled()
    window?.emit('ready-to-show')
    expect(window?.show).toHaveBeenCalledOnce()
    expect(window?.focus).toHaveBeenCalledOnce()
  })

  // A background app is not active: its window would have focus, but get no keystrokes.
  it('activates the app each time it shows, so the page gets the keyboard', () => {
    const { popover, windows, activate, advance } = setup()
    popover.toggle()
    expect(activate).not.toHaveBeenCalled()
    windows[0]?.emit('ready-to-show')
    expect(activate).toHaveBeenCalledOnce()
    popover.toggle()
    advance(BLUR_CLICK_MS + 1)
    popover.toggle()
    expect(activate).toHaveBeenCalledTimes(2)
  })

  // The app was made active to show it: without this, the keyboard goes nowhere after a hide.
  it('hands the app back when a toggle hides it, but not when a click elsewhere did', () => {
    const { popover, windows, deactivate, advance } = setup()
    popover.toggle()
    windows[0]?.emit('ready-to-show')
    popover.toggle()
    expect(deactivate).toHaveBeenCalledOnce()
    advance(BLUR_CLICK_MS + 1)
    popover.toggle()
    windows[0]?.emit('blur')
    expect(windows[0]?.isVisible()).toBe(false)
    expect(deactivate).toHaveBeenCalledOnce()
  })

  it('a toggle while it shows hides it, and the next shows the same window again', () => {
    const { popover, windows, createWindow, advance } = setup()
    popover.toggle()
    windows[0]?.emit('ready-to-show')
    popover.toggle()
    expect(windows[0]?.visible).toBe(false)
    advance(BLUR_CLICK_MS + 1)
    popover.toggle()
    expect(windows[0]?.visible).toBe(true)
    expect(windows[0]?.setPosition).toHaveBeenLastCalledWith(832, 25)
    expect(createWindow).toHaveBeenCalledOnce()
  })

  it('hides when it loses focus', () => {
    const { popover, windows } = setup()
    popover.toggle()
    windows[0]?.emit('ready-to-show')
    windows[0]?.emit('blur')
    expect(windows[0]?.hide).toHaveBeenCalledOnce()
  })

  // Clicking the icon while the popover shows blurs it first: that click must not reopen it.
  it('a toggle right after a blur hid it leaves it hidden; a later one shows it', () => {
    const { popover, windows, advance } = setup()
    popover.toggle()
    windows[0]?.emit('ready-to-show')
    windows[0]?.emit('blur')
    advance(BLUR_CLICK_MS - 1)
    popover.toggle()
    expect(windows[0]?.visible).toBe(false)
    advance(2)
    popover.toggle()
    expect(windows[0]?.visible).toBe(true)
  })

  it('a toggle before the first page is ready does not show it twice', () => {
    const { popover, windows, createWindow } = setup()
    popover.toggle()
    popover.toggle()
    windows[0]?.emit('ready-to-show')
    expect(createWindow).toHaveBeenCalledOnce()
    expect(windows[0]?.show).toHaveBeenCalledOnce()
  })

  it('opens a new window when the old one was closed', () => {
    const { popover, windows, createWindow } = setup()
    popover.toggle()
    windows[0]!.destroyed = true
    windows[0]?.emit('closed')
    popover.toggle()
    expect(createWindow).toHaveBeenCalledTimes(2)
    expect(popover.owns(windows[0])).toBe(false)
    expect(popover.owns(windows[1])).toBe(true)
  })

  it('logs a page that fails to load, and the next toggle tries again in a new window', async () => {
    const { popover, windows, log, createWindow } = setup({ loadError: new Error('refused') })
    popover.toggle()
    await vi.waitFor(() => expect(windows[0]?.close).toHaveBeenCalledOnce())
    windows[0]!.destroyed = true
    windows[0]?.emit('closed')
    popover.toggle()
    expect(createWindow).toHaveBeenCalledTimes(2)
    await vi.waitFor(() =>
      expect(log.error).toHaveBeenCalledWith('[popover] the page failed to load', expect.any(Error))
    )
  })

  it('owns only its own window', () => {
    const { popover, windows } = setup()
    expect(popover.owns({})).toBe(false)
    popover.toggle()
    expect(popover.owns(windows[0])).toBe(true)
  })
})

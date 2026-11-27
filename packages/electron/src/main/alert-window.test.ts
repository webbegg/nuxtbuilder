import { describe, expect, it, vi, type Mock } from 'vitest'
import type { BrowserWindowConstructorOptions } from 'electron'
import {
  ALERT_DATA_CHANNEL,
  ALERT_WINDOW_SIZE,
  buildAlertWindowOptions,
  createAlertWindows,
  resolveAlertLayout,
  type AlertWindowLike,
  type AlertWindows
} from './alert-window'

const BASE = {
  platform: 'darwin' as NodeJS.Platform,
  dark: false,
  theme: 'mono' as const,
  display: {
    bounds: { x: 1440, y: 0, width: 1920, height: 1080 },
    workArea: { x: 1440, y: 25, width: 1920, height: 1055 }
  },
  preloadPath: '/app/out/preload/index.cjs'
}

const WEB_PREFERENCES = {
  preload: '/app/out/preload/index.cjs',
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false
}

describe('buildAlertWindowOptions', () => {
  it('is frameless, fixed and hidden until it can be shown without focus', () => {
    expect(buildAlertWindowOptions(BASE)).toMatchObject({
      frame: false,
      show: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true
    })
  })

  it('stays above other windows from creation', () => {
    expect(buildAlertWindowOptions(BASE).alwaysOnTop).toBe(true)
  })

  it('is a non-activating panel on macOS, so it floats over full-screen apps', () => {
    expect(buildAlertWindowOptions(BASE).type).toBe('panel')
    expect(buildAlertWindowOptions({ ...BASE, platform: 'win32' })).not.toHaveProperty('type')
    expect(buildAlertWindowOptions({ ...BASE, platform: 'linux' })).not.toHaveProperty('type')
  })

  it('is centered on the work area it is given (the display under the cursor)', () => {
    const { width, height } = ALERT_WINDOW_SIZE
    expect(buildAlertWindowOptions(BASE)).toMatchObject({
      width,
      height,
      x: 1440 + Math.round((1920 - width) / 2),
      y: 25 + Math.round((1055 - height) / 2)
    })
  })

  it('never starts outside a work area smaller than the alert', () => {
    const options = buildAlertWindowOptions({
      ...BASE,
      display: { ...BASE.display, workArea: { x: -800, y: 0, width: 300, height: 200 } }
    })
    expect(options).toMatchObject({ x: -800, y: 0 })
  })

  it('paints the background of the current appearance before the page loads', () => {
    expect(buildAlertWindowOptions(BASE).backgroundColor).toBe('#ffffff')
    expect(buildAlertWindowOptions({ ...BASE, dark: true }).backgroundColor).toBe('#0a0a0a')
  })

  it('uses the same sandboxed preload as the main window', () => {
    expect(buildAlertWindowOptions(BASE).webPreferences).toEqual(WEB_PREFERENCES)
    expect(
      buildAlertWindowOptions({ ...BASE, layout: { fullscreen: true } }).webPreferences
    ).toEqual(WEB_PREFERENCES)
  })

  it('builds the same options as before fullscreen alerts for a sized alert', () => {
    const sized = {
      width: 420,
      height: 360,
      x: 1440 + Math.round((1920 - 420) / 2),
      y: 25 + Math.round((1055 - 360) / 2),
      type: 'panel',
      frame: false,
      show: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#ffffff',
      webPreferences: WEB_PREFERENCES
    }
    expect(buildAlertWindowOptions(BASE)).toEqual(sized)
    expect(
      buildAlertWindowOptions({
        ...BASE,
        layout: { fullscreen: false, size: { ...ALERT_WINDOW_SIZE } }
      })
    ).toEqual(sized)
  })

  const FULLSCREEN = {
    x: 1440,
    y: 0,
    width: 1920,
    height: 1080,
    frame: false,
    show: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    roundedCorners: false,
    backgroundColor: '#00000000',
    webPreferences: WEB_PREFERENCES
  }

  it('covers the whole display, menu bar included, over a blurred desktop on macOS', () => {
    expect(buildAlertWindowOptions({ ...BASE, layout: { fullscreen: true } })).toEqual({
      ...FULLSCREEN,
      type: 'panel',
      enableLargerThanScreen: true,
      transparent: true,
      vibrancy: 'fullscreen-ui',
      visualEffectState: 'active'
    })
  })

  it('covers the whole display over an acrylic backdrop on Windows', () => {
    expect(
      buildAlertWindowOptions({ ...BASE, platform: 'win32', layout: { fullscreen: true } })
    ).toEqual({ ...FULLSCREEN, backgroundMaterial: 'acrylic' })
  })

  it('covers the whole display with a transparent window on Linux (no native blur)', () => {
    expect(
      buildAlertWindowOptions({ ...BASE, platform: 'linux', layout: { fullscreen: true } })
    ).toEqual({ ...FULLSCREEN, transparent: true })
  })

  it('never uses native fullscreen, which would open a Space of its own on macOS', () => {
    const options = buildAlertWindowOptions({ ...BASE, layout: { fullscreen: true } })
    expect(options.fullscreenable).toBe(false)
    expect(options).not.toHaveProperty('fullscreen')
    expect(options).not.toHaveProperty('simpleFullscreen')
  })
})

describe('resolveAlertLayout', () => {
  it('opens a sized alert at the default size when the plugin gives no options', () => {
    expect(resolveAlertLayout('calendar')).toEqual({
      fullscreen: false,
      size: { width: 420, height: 360 }
    })
    expect(resolveAlertLayout('calendar', {})).toEqual({
      fullscreen: false,
      size: { width: 420, height: 360 }
    })
  })

  it('resolves the size of an alert that is not fullscreen', () => {
    expect(resolveAlertLayout('calendar', { fullscreen: false, width: 500.4 })).toEqual({
      fullscreen: false,
      size: { width: 500, height: 360 }
    })
  })

  it('opens a fullscreen alert without a size', () => {
    expect(resolveAlertLayout('calendar', { fullscreen: true })).toEqual({ fullscreen: true })
  })

  it.each([{ width: 500 }, { height: 300 }, { width: 500, height: 300 }])(
    'refuses %j together with fullscreen, naming the plugin',
    (size) => {
      expect(() => resolveAlertLayout('calendar', { fullscreen: true, ...size })).toThrow(
        `Plugin "calendar": a fullscreen alert covers the whole display, so it takes no width or height, got ${JSON.stringify(size)}.`
      )
    }
  )

  it.each(['yes', 1, null])('refuses the fullscreen option %j, which is not a boolean', (value) => {
    expect(() =>
      resolveAlertLayout('calendar', { fullscreen: value as unknown as boolean })
    ).toThrow(
      `Plugin "calendar": the alert fullscreen option must be true or false, got ${JSON.stringify(value)}.`
    )
  })
})

interface FakeWindow {
  options: BrowserWindowConstructorOptions
  loadURL: Mock<(url: string) => Promise<void>>
  showInactive: Mock<() => void>
  close: Mock<() => void>
  setAlwaysOnTop: Mock<(flag: boolean, level: string) => void>
  setVisibleOnAllWorkspaces: Mock<(visible: boolean, options: object) => void>
  send: Mock<(channel: string, data: unknown) => void>
  /** Simulates Electron events on the window, and `did-finish-load` on its page. */
  emit(event: 'ready-to-show' | 'closed' | 'did-finish-load'): void
  isDestroyed(): boolean
}

const ORIGIN = 'http://127.0.0.1:4000'
const CURSOR_AREA = { x: 1440, y: 25, width: 1920, height: 1055 }
const CURSOR_DISPLAY = {
  bounds: { x: 1440, y: 0, width: 1920, height: 1080 },
  workArea: CURSOR_AREA
}

function setup(): {
  alerts: AlertWindows
  windows: FakeWindow[]
  createWindow: Mock<(options: BrowserWindowConstructorOptions) => AlertWindowLike>
  log: { error: Mock }
} {
  const windows: FakeWindow[] = []
  const log = { error: vi.fn() }
  const createWindow = vi.fn((options: BrowserWindowConstructorOptions): AlertWindowLike => {
    const listeners = new Map<string, (() => void)[]>()
    let destroyed = false
    const window: FakeWindow = {
      options,
      loadURL: vi.fn(async () => {}),
      showInactive: vi.fn(),
      close: vi.fn(() => window.emit('closed')),
      setAlwaysOnTop: vi.fn(),
      setVisibleOnAllWorkspaces: vi.fn(),
      send: vi.fn(),
      emit(event) {
        if (event === 'closed') destroyed = true
        for (const listener of listeners.get(event) ?? []) listener()
      },
      isDestroyed: () => destroyed
    }
    windows.push(window)
    return {
      ...window,
      on: (event, listener) =>
        void listeners.set(event, [...(listeners.get(event) ?? []), listener]),
      once: (event, listener) =>
        void listeners.set(event, [...(listeners.get(event) ?? []), listener]),
      webContents: {
        send: window.send,
        on: (event, listener) =>
          void listeners.set(event, [...(listeners.get(event) ?? []), listener])
      }
    }
  })
  const alerts = createAlertWindows({
    origin: ORIGIN,
    platform: 'darwin',
    preloadPath: '/app/out/preload/index.cjs',
    appearance: () => ({ dark: true, theme: 'mono' }),
    cursorDisplay: () => CURSOR_DISPLAY,
    createWindow,
    log
  })
  return { alerts, windows, createWindow, log }
}

describe('createAlertWindows', () => {
  it('opens a window on the display under the cursor and loads the route on the app origin', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', { n: 1 })
    expect(windows).toHaveLength(1)
    expect(windows[0]?.options).toEqual(
      buildAlertWindowOptions({
        platform: 'darwin',
        dark: true,
        theme: 'mono',
        display: CURSOR_DISPLAY,
        preloadPath: '/app/out/preload/index.cjs'
      })
    )
    expect(windows[0]?.loadURL).toHaveBeenCalledWith('http://127.0.0.1:4000/calendar/alert')
  })

  it('raises it to the highest level and onto every workspace, full-screen ones included', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {})
    expect(windows[0]?.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver')
    expect(windows[0]?.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
  })

  it('shows it without taking focus once it is ready to show', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {})
    expect(windows[0]?.showInactive).not.toHaveBeenCalled()
    windows[0]?.emit('ready-to-show')
    expect(windows[0]?.showInactive).toHaveBeenCalledOnce()
  })

  it('sends the data it was opened with to the page once the page has loaded', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', { n: 1 })
    expect(windows[0]?.send).not.toHaveBeenCalled()
    windows[0]?.emit('did-finish-load')
    expect(windows[0]?.send).toHaveBeenCalledExactlyOnceWith(ALERT_DATA_CHANNEL, { n: 1 })
  })

  it('sends a loading page the latest data, not the data it was opened with', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', { n: 1 })
    calendar.update({ n: 2 })
    windows[0]?.emit('did-finish-load')
    expect(windows[0]?.send).toHaveBeenLastCalledWith(ALERT_DATA_CHANNEL, { n: 2 })
  })

  it('sends the data again once a navigated window loaded its new route', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', { n: 1 })
    windows[0]?.emit('did-finish-load')
    calendar.open('/calendar/other', { n: 2 })
    windows[0]?.emit('did-finish-load')
    expect(windows[0]?.send).toHaveBeenLastCalledWith(ALERT_DATA_CHANNEL, { n: 2 })
  })

  it('reuses the open window when the same plugin opens again, sending it the new data', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', { n: 1 })
    calendar.open('/calendar/alert', { n: 2 })
    expect(windows).toHaveLength(1)
    expect(windows[0]?.loadURL).toHaveBeenCalledOnce()
    expect(windows[0]?.send).toHaveBeenCalledWith(ALERT_DATA_CHANNEL, { n: 2 })
  })

  it('navigates the reused window when the route changed', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', {})
    calendar.open('/calendar/other', {})
    expect(windows).toHaveLength(1)
    expect(windows[0]?.loadURL).toHaveBeenLastCalledWith('http://127.0.0.1:4000/calendar/other')
  })

  it('gives each plugin a window of its own', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {})
    alerts.forPlugin('mail').open('/mail/alert', {})
    expect(windows).toHaveLength(2)
    alerts.forPlugin('mail').close()
    expect(windows[0]?.close).not.toHaveBeenCalled()
    expect(windows[1]?.close).toHaveBeenCalledOnce()
  })

  it('sends updates to the open window only', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.update({ ignored: true })
    expect(windows).toHaveLength(0)
    calendar.open('/calendar/alert', {})
    calendar.update({ n: 3 })
    expect(windows[0]?.send).toHaveBeenCalledWith(ALERT_DATA_CHANNEL, { n: 3 })
  })

  it('closes the window, after which opening creates a new one', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.close()
    calendar.open('/calendar/alert', {})
    calendar.close()
    expect(windows[0]?.close).toHaveBeenCalledOnce()
    calendar.update({ n: 1 })
    expect(windows[0]?.send).not.toHaveBeenCalled()
    calendar.open('/calendar/alert', {})
    expect(windows).toHaveLength(2)
  })

  it('opens a new window after the previous one was closed some other way', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', {})
    windows[0]?.emit('closed')
    calendar.open('/calendar/alert', {})
    expect(windows).toHaveLength(2)
  })

  it.each([
    'calendar/alert',
    '//evil.example/alert',
    '/\\evil.example/alert',
    'https://evil.example/',
    '',
    42
  ])('refuses the route %j, which is not an app path, and opens nothing', (route) => {
    const { alerts, windows } = setup()
    expect(() => alerts.forPlugin('calendar').open(route as string, {})).toThrow(
      /must be an app path/
    )
    expect(windows).toHaveLength(0)
  })

  it.each([
    '/mail/alert',
    '/calendarx/alert',
    '/',
    '/calendar/../mail/alert',
    '/calendar/%2e%2e/mail/alert'
  ])('refuses the route %j, which is outside the plugin namespace, and opens nothing', (route) => {
    const { alerts, windows } = setup()
    expect(() => alerts.forPlugin('calendar').open(route, {})).toThrow(
      'Plugin "calendar": the alert route must live under "/calendar/", got'
    )
    expect(windows).toHaveLength(0)
  })

  it('refuses a route outside the namespace without touching the open alert', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', { n: 1 })
    expect(() => calendar.open('/mail/alert', { n: 2 })).toThrow(/must live under "\/calendar\/"/)
    expect(windows).toHaveLength(1)
    expect(windows[0]?.loadURL).toHaveBeenCalledOnce()
    expect(windows[0]?.send).not.toHaveBeenCalled()
  })

  it('accepts the namespace root and routes with a query', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar', {})
    alerts.forPlugin('mail').open('/mail/alert?tab=1', {})
    expect(windows[0]?.loadURL).toHaveBeenCalledWith('http://127.0.0.1:4000/calendar')
    expect(windows[1]?.loadURL).toHaveBeenCalledWith('http://127.0.0.1:4000/mail/alert?tab=1')
  })

  it('opens at the default size when the plugin gives none', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {})
    expect(windows[0]?.options).toMatchObject({ width: 420, height: 360 })
  })

  it('opens at the size the plugin gives, centered on the display under the cursor', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {}, { width: 520, height: 300 })
    expect(windows[0]?.options).toMatchObject({
      width: 520,
      height: 300,
      x: 1440 + Math.round((1920 - 520) / 2),
      y: 25 + Math.round((1055 - 300) / 2)
    })
  })

  it('keeps the size of an open alert that opens again with another size', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', { n: 1 }, { width: 520, height: 300 })
    calendar.open('/calendar/alert', { n: 2 }, { width: 800, height: 600 })
    expect(windows).toHaveLength(1)
    expect(windows[0]?.options).toMatchObject({ width: 520, height: 300 })
    expect(windows[0]?.send).toHaveBeenCalledWith(ALERT_DATA_CHANNEL, { n: 2 })

    windows[0]?.emit('closed')
    calendar.open('/calendar/alert', { n: 3 }, { width: 800, height: 600 })
    expect(windows).toHaveLength(2)
    expect(windows[1]?.options).toMatchObject({ width: 800, height: 600 })
  })

  it('keeps the default for the dimension the plugin leaves out', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {}, { height: 480 })
    expect(windows[0]?.options).toMatchObject({ width: 420, height: 480 })
  })

  it('keeps a size outside the bounds within them, rounding to whole pixels', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {}, { width: 5000, height: 10 })
    alerts.forPlugin('mail').open('/mail/alert', {}, { width: 1, height: 9000 })
    alerts.forPlugin('notes').open('/notes/alert', {}, { width: 450.6, height: 300.2 })
    expect(windows[0]?.options).toMatchObject({ width: 960, height: 160 })
    expect(windows[1]?.options).toMatchObject({ width: 280, height: 800 })
    expect(windows[2]?.options).toMatchObject({ width: 451, height: 300 })
  })

  it.each([{ width: Number.NaN }, { height: Number.POSITIVE_INFINITY }, { width: '500' }])(
    'refuses the size %j, which is not a number of pixels, and opens nothing',
    (size) => {
      const { alerts, windows } = setup()
      expect(() =>
        alerts.forPlugin('calendar').open('/calendar/alert', {}, size as { width: number })
      ).toThrow(/Plugin "calendar": the alert (width|height) must be a finite number/)
      expect(windows).toHaveLength(0)
    }
  )

  it('opens a fullscreen alert over the whole display under the cursor', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', { n: 1 }, { fullscreen: true })
    expect(windows).toHaveLength(1)
    expect(windows[0]?.options).toEqual(
      buildAlertWindowOptions({
        platform: 'darwin',
        dark: true,
        theme: 'mono',
        display: CURSOR_DISPLAY,
        preloadPath: '/app/out/preload/index.cjs',
        layout: { fullscreen: true }
      })
    )
    expect(windows[0]?.options).toMatchObject(CURSOR_DISPLAY.bounds)
  })

  it('raises a fullscreen alert like any alert and shows it without taking focus', () => {
    const { alerts, windows } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {}, { fullscreen: true })
    expect(windows[0]?.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver')
    expect(windows[0]?.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    })
    windows[0]?.emit('ready-to-show')
    expect(windows[0]?.showInactive).toHaveBeenCalledOnce()
    expect(windows[0]?.loadURL).toHaveBeenCalledWith('http://127.0.0.1:4000/calendar/alert')
  })

  it('keeps the mode of an open alert that opens again with another one', () => {
    const { alerts, windows } = setup()
    const calendar = alerts.forPlugin('calendar')
    calendar.open('/calendar/alert', { n: 1 }, { fullscreen: true })
    calendar.open('/calendar/alert', { n: 2 }, { width: 520 })
    calendar.open('/calendar/alert', { n: 3 })
    expect(windows).toHaveLength(1)
    expect(windows[0]?.options).toMatchObject({ width: 1920, height: 1080, transparent: true })
    expect(windows[0]?.send).toHaveBeenLastCalledWith(ALERT_DATA_CHANNEL, { n: 3 })

    windows[0]?.emit('closed')
    calendar.open('/calendar/alert', { n: 4 })
    expect(windows).toHaveLength(2)
    expect(windows[1]?.options).toMatchObject({ width: 420, height: 360 })
    expect(windows[1]?.options).not.toHaveProperty('transparent')

    calendar.open('/calendar/alert', { n: 5 }, { fullscreen: true })
    expect(windows).toHaveLength(2)
  })

  it.each([
    [
      { fullscreen: true, width: 500 },
      /Plugin "calendar": a fullscreen alert covers the whole display/
    ],
    [{ fullscreen: 'yes' }, /Plugin "calendar": the alert fullscreen option must be true or false/]
  ])('refuses the options %j and opens nothing', (options, message) => {
    const { alerts, windows } = setup()
    expect(() =>
      alerts.forPlugin('calendar').open('/calendar/alert', {}, options as { fullscreen: boolean })
    ).toThrow(message)
    expect(windows).toHaveLength(0)
  })

  it('logs a page that fails to load, naming the plugin', async () => {
    const { alerts, windows, log } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {})
    const failure = new Error('ERR_CONNECTION_REFUSED')
    windows[0]?.loadURL.mockRejectedValueOnce(failure)
    alerts.forPlugin('calendar').open('/calendar/other', {})
    await vi.waitFor(() =>
      expect(log.error).toHaveBeenCalledWith('[alerts] "calendar" alert failed to load', failure)
    )
  })

  it('tells its own windows apart from other windows', () => {
    const { alerts, createWindow } = setup()
    alerts.forPlugin('calendar').open('/calendar/alert', {})
    expect(alerts.owns(createWindow.mock.results[0]?.value)).toBe(true)
    expect(alerts.owns({})).toBe(false)
  })
})

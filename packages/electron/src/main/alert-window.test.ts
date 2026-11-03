import { describe, expect, it, vi, type Mock } from 'vitest'
import type { BrowserWindowConstructorOptions } from 'electron'
import {
  ALERT_DATA_CHANNEL,
  ALERT_WINDOW_SIZE,
  buildAlertWindowOptions,
  createAlertWindows,
  type AlertWindowLike,
  type AlertWindows
} from './alert-window'

const BASE = {
  platform: 'darwin' as NodeJS.Platform,
  dark: false,
  theme: 'mono' as const,
  workArea: { x: 1440, y: 25, width: 1920, height: 1055 },
  preloadPath: '/app/out/preload/index.cjs'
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
      workArea: { x: -800, y: 0, width: 300, height: 200 }
    })
    expect(options).toMatchObject({ x: -800, y: 0 })
  })

  it('paints the background of the current appearance before the page loads', () => {
    expect(buildAlertWindowOptions(BASE).backgroundColor).toBe('#ffffff')
    expect(buildAlertWindowOptions({ ...BASE, dark: true }).backgroundColor).toBe('#0a0a0a')
  })

  it('uses the same sandboxed preload as the main window', () => {
    expect(buildAlertWindowOptions(BASE).webPreferences).toEqual({
      preload: '/app/out/preload/index.cjs',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    })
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
    cursorWorkArea: () => CURSOR_AREA,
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
        workArea: CURSOR_AREA,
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

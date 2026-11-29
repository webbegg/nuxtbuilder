import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Appearance } from './appearance-store'
import type { NuxtServer } from './nuxt-server'
import type { WindowLike } from './native-appearance'
import { startMain, type PopoverRequest, type StartupDeps } from './startup'
import type { TrayMenuItem, TrayOptions } from './tray-menu'
import type {
  DesktopAppConfig,
  DesktopMainContext,
  DesktopMainRegister
} from '@nuxtbuilder/kit/main'
import {
  registerPluginContributions,
  type PluginContribution,
  type RegisteredPlugins
} from './plugin-contributions'

const STORED: Appearance = { colorMode: 'dark', theme: 'mono' }
const URL_ = 'http://127.0.0.1:4000'
const APP_ID = 'com.acme.notes'
const TRAY_BOUNDS = { x: 1000, y: 0, width: 24, height: 24 }

type Listener = (...args: never[]) => void

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

interface Ctx {
  deps: StartupDeps
  calls: string[]
  listeners: Record<string, Listener>
  windows: WindowLike[]
  nativeTheme: { themeSource: 'system' | 'light' | 'dark'; shouldUseDarkColors: boolean; on: Mock }
  load: Deferred<Appearance>
  resolveNuxt: Deferred<NuxtServer>
  nuxt: NuxtServer
  setWindowTotal(n: number): void
  /** Every tray the host registered, with the menus it set, latest last. */
  trays: { options: TrayOptions; menus: TrayMenuItem[][]; titles: string[] }[]
  /** Every popover the host asked for, with its toggle. */
  popovers: { request: PopoverRequest; toggle: Mock }[]
  /** Clicks the item with this label in the latest menu of the only tray. */
  clickTray(label: string): void
  /** Closes the last window, as Electron does: without a listener, the app quits. */
  closeAllWindows(): void
  /** Closes the main window (its `closed` event). */
  closeMainWindow(): void
  /** The clocks the host watches, moved by hand. */
  clock: {
    /** Lets `ms` of awake time pass, with the wall clock moved `jump` ms more, then checks. */
    check(ms?: number, jump?: number): void
    /** Changes the time zone (its name and offset). */
    setZone(zone: string): void
    /** Whether the host is watching the clocks. */
    watching(): boolean
  }
}

interface SetupOptions {
  isDev?: boolean
  windowCount?: number
  desktop?: DesktopAppConfig
  /** Whether the OS started the app at login. */
  startedAtLogin?: boolean
  /** Whether the open-at-login default was applied on an earlier run. */
  defaultApplied?: boolean
  platform?: NodeJS.Platform
  /** Whether this instance gets the single-instance lock (another copy is not running). */
  lockGranted?: boolean
  /** Whether a main window exists for `focusMainWindow` to show. */
  mainWindowOpen?: boolean
  /** Whether the main window is open and has focus (`isMainWindowFocused`). */
  mainWindowFocused?: boolean
  /** Plugin main modules, registered for real by the fake `registerIpc`. */
  plugins?: PluginContribution[]
  /** The arguments the app was launched with (Windows and Linux pass a deep link there). */
  launchArgs?: string[]
  /** The deep links macOS delivered before startup (`open-url`). */
  earlyOpenUrls?: string[]
}

/** Registers `contributions` the way the host does, against a fake ipcMain. */
function registerPlugins(
  contributions: readonly PluginContribution[],
  log: Pick<Console, 'error'>
): Promise<RegisteredPlugins> {
  return registerPluginContributions({
    contributions,
    ipcMain: { handle: () => {} },
    guard: () => {},
    log
  })
}

const plugin = (id: string, register: DesktopMainRegister): PluginContribution => ({
  id,
  channels: [],
  load: async () => ({ default: register })
})

function setup(options: SetupOptions = {}): Ctx {
  const {
    isDev = false,
    windowCount = 0,
    desktop = {},
    startedAtLogin = false,
    defaultApplied = false,
    platform = 'linux',
    lockGranted = true,
    mainWindowOpen = false,
    mainWindowFocused = false,
    plugins = [],
    launchArgs = ['/app'],
    earlyOpenUrls = []
  } = options
  const log = { log: vi.fn(), error: vi.fn() }
  const trays: Ctx['trays'] = []
  const popovers: Ctx['popovers'] = []
  const calls: string[] = []
  const listeners: Record<string, Listener> = {}
  const windows: WindowLike[] = []
  let windowTotal = windowCount

  const load = deferred<Appearance>()
  const resolveNuxt = deferred<NuxtServer>()
  const nuxt: NuxtServer = { url: URL_, close: vi.fn(async () => {}) }

  let wall = Date.UTC(2026, 10, 3, 9, 0, 0)
  let monotonic = 1_000
  let zone = 'Europe/Madrid -60'
  let tick: (() => void) | undefined

  const nativeTheme = {
    _source: 'system' as 'system' | 'light' | 'dark',
    get themeSource() {
      return this._source
    },
    set themeSource(value: 'system' | 'light' | 'dark') {
      calls.push(`themeSource=${value}`)
      this._source = value
    },
    shouldUseDarkColors: true,
    on: vi.fn((event: string, listener: Listener) => {
      calls.push(`nativeTheme.on:${event}`)
      listeners[`nativeTheme:${event}`] = listener
    })
  }

  const deps: StartupDeps = {
    isDev,
    platform,
    appId: APP_ID,
    desktop,
    setAppId: vi.fn((appId: string) => calls.push(`setAppId:${appId}`)),
    store: {
      load: () => {
        calls.push('store.load')
        return load.promise
      },
      save: vi.fn()
    },
    resolveNuxt: () => {
      calls.push('resolveNuxt')
      return resolveNuxt.promise
    },
    app: {
      exit: vi.fn((code: number) => calls.push(`exit:${code}`)),
      quit: vi.fn(),
      on: vi.fn((event: string, listener: Listener) => {
        calls.push(`app.on:${event}`)
        listeners[`app:${event}`] = listener
      })
    },
    nativeTheme,
    getWindows: () => windows,
    windowCount: () => windowTotal,
    showErrorBox: vi.fn((title: string, content: string) =>
      calls.push(`dialog:${title}|${content}`)
    ),
    registerIpc: vi.fn(() => {
      calls.push('registerIpc')
      return registerPlugins(plugins, log)
    }),
    applyCsp: vi.fn(() => calls.push('csp')),
    createWindow: vi.fn(() => {
      calls.push('createWindow')
      windowTotal++
    }),
    loginItem: {
      getState: vi.fn(async () => 'disabled' as const),
      setEnabled: vi.fn(async (enabled: boolean) => {
        calls.push(`loginItem.setEnabled:${enabled}`)
        return enabled ? ('enabled' as const) : ('disabled' as const)
      }),
      wasStartedAtLogin: vi.fn(() => startedAtLogin)
    },
    loginItemDefault: {
      isApplied: vi.fn(async () => defaultApplied),
      markApplied: vi.fn(async () => {
        calls.push('loginItemDefault.markApplied')
      })
    },
    focusMainWindow: vi.fn(() => {
      calls.push('focusMainWindow')
      return mainWindowOpen
    }),
    isMainWindowFocused: vi.fn(() => mainWindowFocused),
    closeMainWindow: vi.fn(() => calls.push('closeMainWindow')),
    singleInstance: {
      requestLock: vi.fn(() => {
        calls.push('requestLock')
        return lockGranted
      })
    },
    setApplicationMenu: vi.fn(() => calls.push('applicationMenu')),
    sendMenuAction: vi.fn((action: string) => calls.push(`menuAction:${action}`)),
    dock: {
      hide: vi.fn(() => calls.push('dock.hide')),
      show: vi.fn(() => calls.push('dock.show'))
    },
    deepLinks: {
      register: vi.fn((scheme: string) => calls.push(`protocol:${scheme}`)),
      launchArgs,
      takeOpenUrls: vi.fn(() => earlyOpenUrls.splice(0)),
      onOpenUrl: vi.fn((listener: (url: string) => void) => {
        listeners['app:open-url'] = listener
      }),
      send: vi.fn((link: unknown) => calls.push(`deepLink:${JSON.stringify(link)}`))
    },
    setBadgeCount: vi.fn((count: number) => calls.push(`badge:${count}`)),
    onMainWindowClosed: vi.fn((listener: Listener) => {
      listeners['mainWindow:closed'] = listener
    }),
    powerMonitor: {
      on: vi.fn((event: string, listener: Listener) => {
        listeners[`powerMonitor:${event}`] = listener
      })
    },
    clock: {
      wallNow: () => wall,
      monotonicNow: () => monotonic,
      timeZone: () => zone,
      setInterval: vi.fn((fn: () => void) => {
        tick = fn
        return 'clock-interval'
      }),
      clearInterval: vi.fn(() => void (tick = undefined))
    },
    tray: {
      create: vi.fn((trayOptions: TrayOptions) => {
        calls.push('tray.create')
        const tray = { options: trayOptions, menus: [] as TrayMenuItem[][], titles: [] as string[] }
        trays.push(tray)
        return {
          setMenu: (items: TrayMenuItem[]) => tray.menus.push(items),
          setTitle: (title: string) => tray.titles.push(title),
          bounds: () => TRAY_BOUNDS
        }
      })
    },
    popover: {
      create: vi.fn((request: PopoverRequest) => {
        calls.push('popover.create')
        const toggle = vi.fn()
        popovers.push({ request, toggle })
        return { toggle }
      })
    },
    log
  }
  return {
    deps,
    calls,
    listeners,
    windows,
    nativeTheme,
    load,
    resolveNuxt,
    nuxt,
    setWindowTotal: (n: number) => (windowTotal = n),
    trays,
    popovers,
    clickTray: (label: string) => {
      expect(trays).toHaveLength(1)
      const item = trays[0].menus.at(-1)?.find((i) => i.type === 'normal' && i.label === label)
      if (item?.type !== 'normal') throw new Error(`No tray item labelled ${label}`)
      item.click()
    },
    clock: {
      check(ms = 10_000, jump = 0) {
        monotonic += ms
        wall += ms + jump
        tick?.()
      },
      setZone: (next) => void (zone = next),
      watching: () => tick !== undefined
    },
    closeMainWindow: () => {
      ;(listeners['mainWindow:closed'] as (() => void) | undefined)?.()
    },
    closeAllWindows: () => {
      windowTotal = 0
      const listener = listeners['app:window-all-closed'] as (() => void) | undefined
      if (listener) listener()
      else deps.app.quit()
    }
  }
}

/** Runs the startup with the stored appearance and a server that starts. */
async function run(ctx: Ctx): Promise<Ctx> {
  const done = startMain(ctx.deps)
  ctx.load.resolve(STORED)
  ctx.resolveNuxt.resolve(ctx.nuxt)
  await done
  return ctx
}

const started = (options: SetupOptions = {}): Promise<Ctx> => run(setup(options))

describe('startup: loading', () => {
  it('loads the stored appearance in parallel with resolving the server', async () => {
    const ctx = setup()
    const done = startMain(ctx.deps)
    // Neither promise has settled yet, yet both were started.
    expect(ctx.calls).toEqual([`setAppId:${APP_ID}`, 'requestLock', 'store.load', 'resolveNuxt'])
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await done
  })

  it('logs the server url once it is listening', async () => {
    const ctx = await started()
    expect(ctx.deps.log.log).toHaveBeenCalledWith('[nuxt] listening on', URL_)
  })
})

describe('startup: server failure', () => {
  async function failed(): Promise<Ctx> {
    const ctx = setup()
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.reject(new Error('boom'))
    await done
    return ctx
  }

  it('logs the error, shows the error dialog and exits with code 1', async () => {
    const ctx = await failed()
    expect(ctx.deps.log.error).toHaveBeenCalledWith('[nuxt] failed to start', expect.any(Error))
    expect(ctx.deps.showErrorBox).toHaveBeenCalledWith(
      'Unable to start the application',
      'The Nuxt server failed to start.\n\nboom'
    )
    expect(ctx.deps.app.exit).toHaveBeenCalledWith(1)
    expect(ctx.calls.indexOf('exit:1')).toBeGreaterThan(
      ctx.calls.findIndex((c) => c.startsWith('dialog:'))
    )
  })

  it('creates no window and registers nothing else', async () => {
    const ctx = await failed()
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
    expect(ctx.deps.registerIpc).not.toHaveBeenCalled()
    expect(ctx.deps.applyCsp).not.toHaveBeenCalled()
    expect(ctx.deps.app.on).not.toHaveBeenCalled()
    expect(ctx.nativeTheme.on).not.toHaveBeenCalled()
  })
})

describe('startup: IPC registration failure', () => {
  async function failed(error: unknown, kind: 'reject' | 'throw' = 'reject'): Promise<Ctx> {
    const ctx = setup()
    ctx.deps.registerIpc = vi.fn(() => {
      ctx.calls.push('registerIpc')
      if (kind === 'throw') throw error
      return Promise.reject(error)
    })
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await done
    return ctx
  }

  it('logs the error, shows the error dialog with the detail and exits with code 1', async () => {
    const ctx = await failed(new Error('Plugin "hello" failed to register'))
    expect(ctx.deps.log.error).toHaveBeenCalledWith('[ipc] failed to register', expect.any(Error))
    expect(ctx.deps.showErrorBox).toHaveBeenCalledWith(
      'Unable to start the application',
      'The main-process handlers failed to register.\n\nPlugin "hello" failed to register'
    )
    expect(ctx.deps.app.exit).toHaveBeenCalledWith(1)
    expect(ctx.calls.indexOf('exit:1')).toBeGreaterThan(
      ctx.calls.findIndex((c) => c.startsWith('dialog:'))
    )
  })

  it('handles a synchronous throw the same way', async () => {
    const ctx = await failed(new Error('sync boom'), 'throw')
    expect(ctx.deps.showErrorBox).toHaveBeenCalledWith(
      'Unable to start the application',
      'The main-process handlers failed to register.\n\nsync boom'
    )
    expect(ctx.deps.app.exit).toHaveBeenCalledWith(1)
  })

  it('closes the already running server before exiting, since exit() skips before-quit', async () => {
    const ctx = await failed(new Error('boom'))
    expect(ctx.nuxt.close).toHaveBeenCalledOnce()
  })

  it('still exits when closing the server fails', async () => {
    const ctx = setup()
    ctx.nuxt.close = vi.fn(async () => {
      throw new Error('close failed')
    })
    ctx.deps.registerIpc = vi.fn(() => Promise.reject(new Error('boom')))
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await done
    expect(ctx.deps.app.exit).toHaveBeenCalledWith(1)
  })

  it('creates no window and applies no CSP', async () => {
    const ctx = await failed(new Error('boom'))
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
    expect(ctx.deps.applyCsp).not.toHaveBeenCalled()
    expect(ctx.nativeTheme.on).not.toHaveBeenCalled()
  })

  it('waits for an asynchronous registration before applying the CSP and creating the window', async () => {
    const ctx = setup()
    const registration = deferred<RegisteredPlugins>()
    ctx.deps.registerIpc = vi.fn(() => {
      ctx.calls.push('registerIpc')
      return registration.promise
    })
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
    expect(ctx.deps.applyCsp).not.toHaveBeenCalled()
    registration.resolve(await registerPlugins([], ctx.deps.log))
    await done
    expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.applyCsp).toHaveBeenCalledOnce()
  })
})

describe('startup: wiring', () => {
  it('registers a before-quit handler that defers the quit until the server closes', async () => {
    const ctx = await started()
    const preventDefault = vi.fn()
    ;(ctx.listeners['app:before-quit'] as (e: unknown) => void)({ preventDefault })
    expect(preventDefault).toHaveBeenCalled()
    await vi.waitFor(() => expect(ctx.nuxt.close).toHaveBeenCalled())
    await vi.waitFor(() => expect(ctx.deps.app.quit).toHaveBeenCalled())
  })

  it('registers IPC for the Nuxt origin with the loaded appearance as initial', async () => {
    const ctx = await started()
    expect(ctx.deps.registerIpc).toHaveBeenCalledWith({
      trustedOrigin: URL_,
      initial: STORED,
      onApplied: expect.any(Function),
      loginItem: expect.any(Object)
    })
  })

  it('onApplied sets the native theme and syncs live windows', async () => {
    const ctx = await started()
    const win = {
      isDestroyed: () => false,
      setBackgroundColor: vi.fn(),
      setTitleBarOverlay: vi.fn()
    }
    ctx.windows.push(win)
    const { onApplied } = vi.mocked(ctx.deps.registerIpc).mock.calls[0][0]
    ctx.nativeTheme.shouldUseDarkColors = false
    onApplied({ colorMode: 'light', theme: 'mono' })
    expect(ctx.nativeTheme.themeSource).toBe('light')
    expect(win.setBackgroundColor).toHaveBeenCalledWith('#ffffff')
  })

  it('applies the CSP for the Nuxt origin outside dev', async () => {
    const ctx = await started({ isDev: false })
    expect(ctx.deps.applyCsp).toHaveBeenCalledWith(URL_)
  })

  it('skips the CSP in dev', async () => {
    const ctx = await started({ isDev: true })
    expect(ctx.deps.applyCsp).not.toHaveBeenCalled()
  })

  it('re-syncs windows when the native theme reports an update', async () => {
    const ctx = await started()
    const win = {
      isDestroyed: () => false,
      setBackgroundColor: vi.fn(),
      setTitleBarOverlay: vi.fn()
    }
    ctx.windows.push(win)
    ctx.nativeTheme.shouldUseDarkColors = false
    ;(ctx.listeners['nativeTheme:updated'] as () => void)()
    expect(win.setBackgroundColor).toHaveBeenCalledWith('#ffffff')
  })
})

describe('startup: ordering', () => {
  it('sets themeSource before the window exists, after IPC and CSP, with listeners before the window', async () => {
    const ctx = await started()
    expect(ctx.calls).toEqual([
      `setAppId:${APP_ID}`,
      'requestLock',
      'store.load',
      'resolveNuxt',
      'app.on:before-quit',
      'registerIpc',
      'csp',
      'themeSource=dark',
      'nativeTheme.on:updated',
      'applicationMenu',
      'app.on:second-instance',
      'app.on:window-all-closed',
      'createWindow',
      'app.on:activate'
    ])
  })

  it('passes the loaded appearance to the first window', async () => {
    const ctx = await started()
    expect(ctx.deps.createWindow).toHaveBeenCalledWith(URL_, STORED)
  })
})

describe('startup: activate', () => {
  it('re-creates the window when none exist', async () => {
    const ctx = await started()
    ctx.setWindowTotal(0)
    ;(ctx.listeners['app:activate'] as () => void)()
    expect(ctx.deps.createWindow).toHaveBeenCalledTimes(2)
    expect(ctx.deps.createWindow).toHaveBeenLastCalledWith(URL_, STORED)
  })

  it('does nothing when a window already exists', async () => {
    const ctx = await started()
    ctx.setWindowTotal(1)
    ;(ctx.listeners['app:activate'] as () => void)()
    expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
  })

  it('creates the new window with the latest applied appearance', async () => {
    const ctx = await started()
    const light: Appearance = { colorMode: 'light', theme: 'coral' }
    vi.mocked(ctx.deps.registerIpc).mock.calls[0][0].onApplied(light)
    ctx.setWindowTotal(0)
    ;(ctx.listeners['app:activate'] as () => void)()
    expect(ctx.deps.createWindow).toHaveBeenLastCalledWith(URL_, light)
  })
})

describe('startup: app ID', () => {
  it("sets the app's own app ID before anything else, never the generic Electron one", async () => {
    const ctx = await started()
    expect(ctx.deps.setAppId).toHaveBeenCalledExactlyOnceWith(APP_ID)
    expect(ctx.calls[0]).toBe(`setAppId:${APP_ID}`)
    expect(ctx.deps.setAppId).not.toHaveBeenCalledWith('com.electron')
  })

  it('sets the app ID even when the server fails to start', async () => {
    const ctx = setup()
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.reject(new Error('boom'))
    await done
    expect(ctx.deps.setAppId).toHaveBeenCalledExactlyOnceWith(APP_ID)
  })
})

describe('startup: app desktop config', () => {
  it('without a desktop section, opens one main window at start as before', async () => {
    const ctx = await started({ desktop: {} })
    expect(ctx.deps.createWindow).toHaveBeenCalledExactlyOnceWith(URL_, STORED)
  })
})

describe('startup: started at login', () => {
  it('creates no main window at start when the OS started the app at login', async () => {
    const ctx = await started({ startedAtLogin: true })
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
  })

  it('still finishes the startup (IPC, CSP, theme) without a window', async () => {
    const ctx = await started({ startedAtLogin: true })
    expect(ctx.calls).toEqual([
      `setAppId:${APP_ID}`,
      'requestLock',
      'store.load',
      'resolveNuxt',
      'app.on:before-quit',
      'registerIpc',
      'csp',
      'themeSource=dark',
      'nativeTheme.on:updated',
      'applicationMenu',
      'app.on:second-instance',
      'app.on:window-all-closed',
      'app.on:activate'
    ])
  })

  it('opens the main window later, when the user activates the app', async () => {
    const ctx = await started({ startedAtLogin: true })
    ;(ctx.listeners['app:activate'] as () => void)()
    expect(ctx.deps.createWindow).toHaveBeenCalledExactlyOnceWith(URL_, STORED)
  })

  it('creates the main window at start when the user started the app', async () => {
    const ctx = await started({ startedAtLogin: false })
    expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
  })

  it('still registers the tray of a background app started at login', async () => {
    const ctx = await started({
      startedAtLogin: true,
      desktop: { backgroundMode: true, tray: { tooltip: 'Notes' } }
    })
    expect(ctx.trays).toHaveLength(1)
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
  })
})

describe('startup: open at login default', () => {
  const ON: DesktopAppConfig = { openAtLogin: { default: true } }

  it('switches open at login on during the first run when the app defaults it on', async () => {
    const ctx = await started({ desktop: ON })
    expect(ctx.deps.loginItem.setEnabled).toHaveBeenCalledExactlyOnceWith(true)
    expect(ctx.deps.loginItemDefault.markApplied).toHaveBeenCalledOnce()
  })

  it('applies the default after IPC registration and before the window opens', async () => {
    const ctx = await started({ desktop: ON })
    const at = (call: string): number => ctx.calls.indexOf(call)
    expect(at('loginItem.setEnabled:true')).toBeGreaterThan(at('registerIpc'))
    expect(at('loginItemDefault.markApplied')).toBeGreaterThan(at('loginItem.setEnabled:true'))
    expect(at('loginItemDefault.markApplied')).toBeLessThan(at('createWindow'))
  })

  it("never overwrites the user's choice on later starts", async () => {
    const ctx = await started({ desktop: ON, defaultApplied: true })
    expect(ctx.deps.loginItem.setEnabled).not.toHaveBeenCalled()
    expect(ctx.deps.loginItemDefault.markApplied).not.toHaveBeenCalled()
  })

  it.each([
    ['declares no desktop section', {}],
    ['declares no default', { openAtLogin: {} }],
    ['defaults it off', { openAtLogin: { default: false } }]
  ] as const)('leaves the login item alone when the app %s', async (_, desktop) => {
    const ctx = await started({ desktop })
    expect(ctx.deps.loginItem.setEnabled).not.toHaveBeenCalled()
    expect(ctx.deps.loginItemDefault.isApplied).not.toHaveBeenCalled()
    expect(ctx.deps.loginItemDefault.markApplied).not.toHaveBeenCalled()
  })

  it('logs a failure, does not mark the default applied and still opens the window', async () => {
    const ctx = setup({ desktop: ON })
    vi.mocked(ctx.deps.loginItem.setEnabled).mockRejectedValue(new Error('denied'))
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await done
    expect(ctx.deps.log.error).toHaveBeenCalledWith(
      '[login-item] could not apply the open-at-login default',
      expect.any(Error)
    )
    expect(ctx.deps.loginItemDefault.markApplied).not.toHaveBeenCalled()
    expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
  })

  it('does not apply the default when IPC registration fails', async () => {
    const ctx = setup({ desktop: ON })
    ctx.deps.registerIpc = vi.fn(() => Promise.reject(new Error('boom')))
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await done
    expect(ctx.deps.loginItem.setEnabled).not.toHaveBeenCalled()
  })
})

describe('startup: open at login in dev', () => {
  const ON: DesktopAppConfig = { openAtLogin: { default: true } }

  it('never registers the login item for the default in dev', async () => {
    const ctx = await started({ isDev: true, desktop: ON })
    expect(ctx.deps.loginItem.setEnabled).not.toHaveBeenCalled()
    expect(ctx.deps.loginItemDefault.markApplied).not.toHaveBeenCalled()
  })

  it('hands IPC a login item that reports unsupported and never registers in dev', async () => {
    const ctx = await started({ isDev: true })
    const { loginItem } = vi.mocked(ctx.deps.registerIpc).mock.calls[0][0]
    await expect(loginItem.getState()).resolves.toBe('unsupported')
    await expect(loginItem.setEnabled(true)).resolves.toBe('unsupported')
    expect(ctx.deps.loginItem.setEnabled).not.toHaveBeenCalled()
  })

  it('hands IPC the real login item outside dev', async () => {
    const ctx = await started({ isDev: false })
    const { loginItem } = vi.mocked(ctx.deps.registerIpc).mock.calls[0][0]
    await expect(loginItem.setEnabled(true)).resolves.toBe('enabled')
    expect(ctx.deps.loginItem.setEnabled).toHaveBeenCalledExactlyOnceWith(true)
  })
})

const BACKGROUND: DesktopAppConfig = {
  backgroundMode: true,
  tray: { icon: 'build/trayTemplate.png', tooltip: 'Notes' }
}

describe('startup: background mode', () => {
  it('registers the tray with the declared icon and tooltip and creates no main window', async () => {
    const ctx = await started({ desktop: BACKGROUND })
    expect(ctx.trays).toHaveLength(1)
    expect(ctx.trays[0].options).toMatchObject({ icon: 'build/trayTemplate.png', tooltip: 'Notes' })
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
  })
})

describe('startup: closing every window', () => {
  it('without background mode, quits when every window closes', async () => {
    const ctx = await started({ platform: 'linux' })
    ctx.closeAllWindows()
    expect(ctx.deps.app.quit).toHaveBeenCalledOnce()
  })

  it('without background mode on macOS, keeps running when every window closes', async () => {
    const ctx = await started({ platform: 'darwin' })
    ctx.closeAllWindows()
    expect(ctx.deps.app.quit).not.toHaveBeenCalled()
  })

  it.each(['linux', 'win32', 'darwin'] as const)(
    'in background mode on %s, keeps running when every window closes',
    async (platform) => {
      const ctx = await started({ desktop: BACKGROUND, platform })
      ctx.closeAllWindows()
      expect(ctx.deps.app.quit).not.toHaveBeenCalled()
    }
  )
})

describe('startup: Dock icon', () => {
  it('in background mode on macOS, hides the Dock icon before the server starts', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'darwin' })
    expect(ctx.deps.dock.hide).toHaveBeenCalledOnce()
    expect(ctx.calls.indexOf('dock.hide')).toBeLessThan(ctx.calls.indexOf('resolveNuxt'))
  })

  it('in background mode elsewhere, leaves the Dock alone (there is none)', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'win32' })
    expect(ctx.deps.dock.hide).not.toHaveBeenCalled()
  })

  it('without background mode on macOS, keeps the Dock icon', async () => {
    const ctx = await started({ platform: 'darwin' })
    expect(ctx.deps.dock.hide).not.toHaveBeenCalled()
  })

  it('in background mode on macOS, shows the Dock icon before Open creates the main window, so it is in Cmd+Tab', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'darwin', mainWindowOpen: false })
    ctx.clickTray('Open')
    expect(ctx.deps.dock.show).toHaveBeenCalledOnce()
    expect(ctx.calls.indexOf('dock.show')).toBeLessThan(ctx.calls.indexOf('createWindow'))
  })

  it('in background mode on macOS, shows it when Open or a second launch brings back the main window', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'darwin', mainWindowOpen: true })
    ctx.clickTray('Open')
    ctx.listeners['app:second-instance']!()
    expect(ctx.deps.dock.show).toHaveBeenCalledTimes(2)
    expect(ctx.calls.indexOf('dock.show')).toBeLessThan(ctx.calls.indexOf('focusMainWindow'))
  })

  it('in background mode on macOS, hides it again when the main window closes, and keeps running in the tray', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'darwin' })
    ctx.clickTray('Open')
    ctx.closeMainWindow()
    ctx.closeAllWindows()
    expect(ctx.deps.dock.hide).toHaveBeenCalledTimes(2)
    expect(ctx.calls.at(-1)).toBe('dock.hide')
    expect(ctx.deps.app.quit).not.toHaveBeenCalled()
  })

  it('in background mode elsewhere, Open and closing the main window leave the Dock alone', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'win32' })
    ctx.clickTray('Open')
    ctx.closeMainWindow()
    expect(ctx.deps.dock.show).not.toHaveBeenCalled()
    expect(ctx.deps.dock.hide).not.toHaveBeenCalled()
  })

  it('without background mode on macOS, closing the main window keeps the Dock icon', async () => {
    const ctx = await started({ platform: 'darwin' })
    ctx.closeMainWindow()
    expect(ctx.deps.dock.hide).not.toHaveBeenCalled()
  })
})

describe('startup: tray', () => {
  it('without background mode, registers no tray', async () => {
    const ctx = await started({ desktop: { tray: { icon: 'build/trayTemplate.png' } } })
    expect(ctx.deps.tray.create).not.toHaveBeenCalled()
  })

  it('on macOS, renders the declared icon as a template image', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'darwin' })
    expect(ctx.trays[0].options.template).toBe(true)
  })

  it('elsewhere, renders the declared icon as is', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'win32' })
    expect(ctx.trays[0].options.template).toBe(false)
  })

  it('by default, a left click opens the menu (no click handler)', async () => {
    const ctx = await started({ desktop: BACKGROUND, platform: 'darwin' })
    expect(ctx.trays[0].options.onClick).toBeUndefined()
  })

  const TOGGLE: DesktopAppConfig = {
    ...BACKGROUND,
    tray: { ...BACKGROUND.tray, leftClick: 'toggle-window' }
  }

  it.each(['darwin', 'win32'] as const)(
    'with leftClick toggle-window on %s, a left click with no window open creates the main window',
    async (platform) => {
      const ctx = await started({ desktop: TOGGLE, platform, mainWindowOpen: false })
      ctx.trays[0].options.onClick?.()
      expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
      expect(ctx.deps.closeMainWindow).not.toHaveBeenCalled()
    }
  )

  it('with leftClick toggle-window, a left click brings an open window that lost focus to the front', async () => {
    const ctx = await started({ desktop: TOGGLE, platform: 'darwin', mainWindowOpen: true })
    ctx.trays[0].options.onClick?.()
    expect(ctx.deps.focusMainWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.dock.show).toHaveBeenCalledOnce()
    expect(ctx.deps.closeMainWindow).not.toHaveBeenCalled()
  })

  it('with leftClick toggle-window, a left click closes the main window when it has focus', async () => {
    const ctx = await started({
      desktop: TOGGLE,
      platform: 'darwin',
      mainWindowOpen: true,
      mainWindowFocused: true
    })
    ctx.trays[0].options.onClick?.()
    expect(ctx.deps.closeMainWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.focusMainWindow).not.toHaveBeenCalled()
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
  })

  it('with leftClick toggle-window, still offers the menu (for a right click)', async () => {
    const ctx = await started({ desktop: TOGGLE, platform: 'darwin' })
    expect(trayLabels(ctx)).toEqual(['Open', 'Quit'])
  })

  it('with leftClick toggle-window on Linux, keeps the menu on every click (tray clicks are unreliable there)', async () => {
    const ctx = await started({ desktop: TOGGLE, platform: 'linux' })
    expect(ctx.trays[0].options.onClick).toBeUndefined()
  })

  const POPOVER: DesktopAppConfig = {
    ...BACKGROUND,
    tray: { ...BACKGROUND.tray, leftClick: 'popover', popover: { route: '/nudge/today' } }
  }

  it.each(['darwin', 'win32'] as const)(
    'with leftClick popover on %s, a left click toggles the popover on the app page, under the icon',
    async (platform) => {
      const ctx = await started({ desktop: POPOVER, platform })
      expect(ctx.popovers).toHaveLength(1)
      const [popover] = ctx.popovers
      expect(popover?.request).toMatchObject({
        url: `${URL_}/nudge/today`,
        size: { width: 360, height: 480 }
      })
      expect(popover?.request.anchor()).toEqual(TRAY_BOUNDS)
      expect(popover?.toggle).not.toHaveBeenCalled()
      ctx.trays[0].options.onClick?.()
      expect(popover?.toggle).toHaveBeenCalledOnce()
      expect(ctx.deps.createWindow).not.toHaveBeenCalled()
      expect(ctx.deps.dock.show).not.toHaveBeenCalled()
    }
  )

  it('with leftClick popover, opens at the size the app gives and still offers the menu', async () => {
    const desktop: DesktopAppConfig = {
      ...POPOVER,
      tray: { leftClick: 'popover', popover: { route: '/nudge', width: 320, height: 600 } }
    }
    const ctx = await started({ desktop, platform: 'darwin' })
    expect(ctx.popovers[0]?.request.size).toEqual({ width: 320, height: 600 })
    expect(trayLabels(ctx)).toEqual(['Open', 'Quit'])
  })

  it('with leftClick popover on Linux, keeps the menu on every click and makes no popover', async () => {
    const ctx = await started({ desktop: POPOVER, platform: 'linux' })
    expect(ctx.trays[0].options.onClick).toBeUndefined()
    expect(ctx.deps.popover.create).not.toHaveBeenCalled()
  })

  // The desktop module refuses this when the app builds; the host must not leave a dead icon.
  it('with leftClick popover but no popover page, keeps the menu on the left click and says why', async () => {
    const desktop: DesktopAppConfig = { ...BACKGROUND, tray: { leftClick: 'popover' } }
    const ctx = await started({ desktop, platform: 'darwin' })
    expect(ctx.trays[0].options.onClick).toBeUndefined()
    expect(ctx.deps.popover.create).not.toHaveBeenCalled()
    expect(ctx.deps.log.error).toHaveBeenCalledWith(
      '[tray] desktop.tray.leftClick is "popover" but desktop.tray.popover is not set: the left click opens the menu.'
    )
  })

  it('without background mode, makes no popover', async () => {
    const ctx = await started({ desktop: { tray: POPOVER.tray }, platform: 'darwin' })
    expect(ctx.deps.popover.create).not.toHaveBeenCalled()
  })

  it('without a declared icon, asks for the framework icon, never as a template', async () => {
    const ctx = await started({ desktop: { backgroundMode: true }, platform: 'darwin' })
    expect(ctx.trays[0].options).toEqual({ icon: undefined, tooltip: undefined, template: false })
  })

  it('shows Open then Quit', async () => {
    const ctx = await started({ desktop: BACKGROUND })
    const menu = ctx.trays[0].menus.at(-1) ?? []
    expect(menu.map((item) => (item.type === 'normal' ? item.label : '-'))).toEqual([
      'Open',
      'Quit'
    ])
  })

  it('Open creates the main window when there is none, with the latest appearance', async () => {
    const ctx = await started({ desktop: BACKGROUND, mainWindowOpen: false })
    const light: Appearance = { colorMode: 'light', theme: 'coral' }
    vi.mocked(ctx.deps.registerIpc).mock.calls[0][0].onApplied(light)
    ctx.clickTray('Open')
    expect(ctx.deps.createWindow).toHaveBeenCalledExactlyOnceWith(URL_, light)
  })

  it('Open shows the existing main window instead of creating another', async () => {
    const ctx = await started({ desktop: BACKGROUND, mainWindowOpen: true })
    ctx.clickTray('Open')
    expect(ctx.deps.focusMainWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
  })

  it('Quit quits through the before-quit path, which closes the server first', async () => {
    const ctx = await started({ desktop: BACKGROUND })
    ctx.clickTray('Quit')
    expect(ctx.deps.app.quit).toHaveBeenCalledOnce()
    // The quit Electron then starts runs the before-quit handler, which defers it.
    const preventDefault = vi.fn()
    ;(ctx.listeners['app:before-quit'] as (e: { preventDefault(): void }) => void)({
      preventDefault
    })
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(ctx.nuxt.close).toHaveBeenCalledOnce()
  })

  it('registers the tray only once startup succeeded', async () => {
    const ctx = setup({ desktop: BACKGROUND })
    vi.mocked(ctx.deps.registerIpc).mockImplementation(() => {
      throw new Error('boom')
    })
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.resolve(ctx.nuxt)
    await done
    expect(ctx.deps.tray.create).not.toHaveBeenCalled()
  })
})

describe('startup: application menu', () => {
  const openSettings = (ctx: Ctx): void =>
    vi.mocked(ctx.deps.setApplicationMenu).mock.calls[0]![0].openSettings()

  it('sets the menu once the plugins started', async () => {
    const ctx = await started()
    expect(ctx.deps.setApplicationMenu).toHaveBeenCalledOnce()
  })

  it('Settings… shows the main window, then asks it to open Settings', async () => {
    const ctx = await started({ mainWindowOpen: true })
    openSettings(ctx)
    expect(ctx.calls.slice(-2)).toEqual(['focusMainWindow', 'menuAction:open-settings'])
  })

  it('Settings… creates the main window when there is none (tray app)', async () => {
    const ctx = await started({ desktop: BACKGROUND, mainWindowOpen: false })
    openSettings(ctx)
    expect(ctx.deps.createWindow).toHaveBeenCalledExactlyOnceWith(URL_, STORED)
    expect(ctx.calls.at(-1)).toBe('menuAction:open-settings')
  })

  it('sets no menu when the startup fails', async () => {
    const ctx = setup()
    const done = startMain(ctx.deps)
    ctx.load.resolve(STORED)
    ctx.resolveNuxt.reject(new Error('boom'))
    await done
    expect(ctx.deps.setApplicationMenu).not.toHaveBeenCalled()
  })
})

describe('startup: single instance', () => {
  it('without background mode, takes the lock before starting the server too', async () => {
    // Two windowed copies would each start a server and the plugins over the same data.
    const ctx = await started()
    expect(ctx.deps.singleInstance.requestLock).toHaveBeenCalledOnce()
    expect(ctx.calls.indexOf('requestLock')).toBeLessThan(ctx.calls.indexOf('resolveNuxt'))
  })

  it('without background mode, a second launch quits at once', async () => {
    const ctx = setup({ lockGranted: false })
    await startMain(ctx.deps)
    expect(ctx.deps.app.quit).toHaveBeenCalledOnce()
    expect(ctx.calls).toEqual([`setAppId:${APP_ID}`, 'requestLock'])
  })

  it('without background mode, another launch shows the existing main window', async () => {
    const ctx = await started({ mainWindowOpen: true })
    ;(ctx.listeners['app:second-instance'] as () => void)()
    expect(ctx.deps.focusMainWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
  })

  it('without background mode, another launch reopens a closed main window (macOS)', async () => {
    const ctx = await started({ platform: 'darwin', mainWindowOpen: false })
    ;(ctx.listeners['app:second-instance'] as () => void)()
    expect(ctx.deps.createWindow).toHaveBeenCalledTimes(2)
    expect(ctx.calls).not.toContain('dock.show')
  })

  it('in background mode, takes the lock before starting the server', async () => {
    const ctx = await started({ desktop: BACKGROUND })
    expect(ctx.deps.singleInstance.requestLock).toHaveBeenCalledOnce()
    expect(ctx.calls.indexOf('requestLock')).toBeLessThan(ctx.calls.indexOf('resolveNuxt'))
  })

  it('a second launch quits at once: no server, no tray, no window, no Dock change', async () => {
    const ctx = setup({ desktop: BACKGROUND, platform: 'darwin', lockGranted: false })
    await startMain(ctx.deps)
    expect(ctx.deps.app.quit).toHaveBeenCalledOnce()
    expect(ctx.calls).toEqual([`setAppId:${APP_ID}`, 'requestLock'])
    expect(ctx.trays).toEqual([])
  })

  it('when another copy launches, creates the main window if there is none', async () => {
    const ctx = await started({ desktop: BACKGROUND, mainWindowOpen: false })
    ;(ctx.listeners['app:second-instance'] as () => void)()
    expect(ctx.deps.createWindow).toHaveBeenCalledExactlyOnceWith(URL_, STORED)
  })

  it('when another copy launches, shows the existing main window', async () => {
    const ctx = await started({ desktop: BACKGROUND, mainWindowOpen: true })
    ;(ctx.listeners['app:second-instance'] as () => void)()
    expect(ctx.deps.focusMainWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
  })
})

/** The labels of the latest menu of the only tray, separators as '-'. */
const trayLabels = (ctx: Ctx): string[] =>
  (ctx.trays[0]?.menus.at(-1) ?? []).map((item) => (item.type === 'normal' ? item.label : '-'))

const quitNow = (ctx: Ctx): void =>
  (ctx.listeners['app:before-quit'] as (e: { preventDefault(): void }) => void)({
    preventDefault: () => {}
  })

afterEach(() => {
  vi.useRealTimers()
})

describe('startup: plugin start hooks', () => {
  it('runs the start hooks after IPC registration succeeds, before the CSP and the window', async () => {
    const ctx = setup({
      plugins: [plugin('a', ({ onStart }) => onStart(() => void ctx.calls.push('start:a')))]
    })
    await run(ctx)
    const at = (call: string): number => ctx.calls.indexOf(call)
    expect(at('start:a')).toBeGreaterThan(at('registerIpc'))
    expect(at('start:a')).toBeLessThan(at('csp'))
    expect(at('start:a')).toBeLessThan(at('createWindow'))
    expect(ctx.deps.app.exit).not.toHaveBeenCalled()
  })

  it('runs no start hook when the registration fails', async () => {
    const start = vi.fn()
    const ctx = await started({
      plugins: [
        plugin('a', ({ onStart }) => onStart(start)),
        plugin('broken', () => {
          throw new Error('cannot register')
        })
      ]
    })
    expect(start).not.toHaveBeenCalled()
    expect(ctx.deps.app.exit).toHaveBeenCalledWith(1)
  })

  async function failedStart(options: SetupOptions = {}): Promise<Ctx> {
    const ctx = setup({
      plugins: [
        plugin('broken', ({ onStart }) =>
          onStart(() => {
            throw new Error('cannot schedule')
          })
        )
      ],
      ...options
    })
    vi.mocked(ctx.nuxt.close).mockImplementation(async () => void ctx.calls.push('nuxt.close'))
    return run(ctx)
  }

  it('a failing start hook shows the "Unable to start the application" dialog and exits with code 1', async () => {
    const ctx = await failedStart()
    expect(ctx.deps.log.error).toHaveBeenCalledWith('[plugins] failed to start', expect.any(Error))
    expect(ctx.deps.showErrorBox).toHaveBeenCalledWith(
      'Unable to start the application',
      'A plugin failed to start.\n\nPlugin "broken" failed to start: cannot schedule'
    )
    expect(ctx.deps.app.exit).toHaveBeenCalledWith(1)
  })

  it('closes the Nuxt server before exiting, since exit() skips before-quit', async () => {
    const ctx = await failedStart()
    expect(ctx.calls.indexOf('nuxt.close')).toBeGreaterThan(-1)
    expect(ctx.calls.indexOf('nuxt.close')).toBeLessThan(ctx.calls.indexOf('exit:1'))
  })

  it('stops the plugins that already started before exiting', async () => {
    const ctx = setup({
      plugins: [
        plugin('ok', ({ onStop }) => onStop(() => void ctx.calls.push('stop:ok'))),
        plugin('broken', ({ onStart }) =>
          onStart(() => Promise.reject(new Error('cannot schedule')))
        )
      ]
    })
    await run(ctx)
    expect(ctx.calls.indexOf('stop:ok')).toBeGreaterThan(-1)
    expect(ctx.calls.indexOf('stop:ok')).toBeLessThan(ctx.calls.indexOf('exit:1'))
  })

  it('creates no window and no tray, applies no CSP and does not listen for resume', async () => {
    const ctx = await failedStart({ desktop: BACKGROUND })
    expect(ctx.deps.createWindow).not.toHaveBeenCalled()
    expect(ctx.deps.applyCsp).not.toHaveBeenCalled()
    expect(ctx.deps.tray.create).not.toHaveBeenCalled()
    expect(ctx.deps.powerMonitor.on).not.toHaveBeenCalled()
    expect(ctx.clock.watching()).toBe(false)
  })
})

describe('startup: plugin stop hooks', () => {
  it('runs the stop hooks in the before-quit path, before the quit goes through', async () => {
    const ctx = await started({
      plugins: [plugin('a', ({ onStop }) => onStop(() => void ctx.calls.push('stop:a')))]
    })
    vi.mocked(ctx.deps.app.quit).mockImplementation(() => void ctx.calls.push('quit'))
    quitNow(ctx)
    await vi.waitFor(() => expect(ctx.deps.app.quit).toHaveBeenCalled())
    expect(ctx.calls.indexOf('stop:a')).toBeGreaterThan(-1)
    expect(ctx.calls.indexOf('stop:a')).toBeLessThan(ctx.calls.indexOf('quit'))
    expect(ctx.nuxt.close).toHaveBeenCalledOnce()
  })

  it('a stop hook that never finishes holds the quit no longer than the shutdown timeout', async () => {
    const ctx = await started({
      plugins: [plugin('hung', ({ onStop }) => onStop(() => new Promise(() => {})))]
    })
    vi.useFakeTimers()
    quitNow(ctx)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(ctx.deps.app.quit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(ctx.deps.app.quit).toHaveBeenCalledOnce()
    // The hung hook does not keep the server from closing.
    expect(ctx.nuxt.close).toHaveBeenCalledOnce()
    expect(ctx.deps.log.error).toHaveBeenCalledWith(
      '[shutdown] did not close cleanly',
      expect.objectContaining({
        message: 'Timed out after 5000ms waiting for the plugin stop hooks to close'
      })
    )
  })

  it('names the Nuxt server, not the plugins, when the server is what does not close', async () => {
    const ctx = await started({
      plugins: [plugin('a', ({ onStop }) => onStop(() => {}))]
    })
    vi.mocked(ctx.nuxt.close).mockImplementation(() => new Promise(() => {}))
    vi.useFakeTimers()
    quitNow(ctx)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(ctx.deps.app.quit).toHaveBeenCalledOnce()
    expect(ctx.deps.log.error).toHaveBeenCalledWith(
      '[shutdown] did not close cleanly',
      expect.objectContaining({
        message: 'Timed out after 5000ms waiting for the Nuxt server to close'
      })
    )
  })
})

describe('startup: plugin resume hooks', () => {
  it('runs the resume hooks each time the system resumes', async () => {
    const resume = vi.fn()
    const ctx = await started({ plugins: [plugin('a', ({ onResume }) => onResume(resume))] })
    const onResume = ctx.listeners['powerMonitor:resume'] as () => void
    onResume()
    onResume()
    await vi.waitFor(() => expect(resume).toHaveBeenCalledTimes(2))
  })
})

describe('startup: plugin clock-change hooks', () => {
  const watched = (): { clockChange: Mock; started: () => Promise<Ctx> } => {
    const clockChange = vi.fn()
    return {
      clockChange,
      started: () =>
        started({ plugins: [plugin('a', ({ onClockChange }) => onClockChange(clockChange))] })
    }
  }

  it('runs the clock-change hooks when the wall clock jumps, forward or back', async () => {
    const { clockChange, started } = watched()
    const ctx = await started()
    ctx.clock.check(10_000, 60 * 60_000)
    await vi.waitFor(() => expect(clockChange).toHaveBeenCalledOnce())
    ctx.clock.check(10_000, -5 * 60_000)
    await vi.waitFor(() => expect(clockChange).toHaveBeenCalledTimes(2))
  })

  it('runs the clock-change hooks when the time zone changes', async () => {
    const { clockChange, started } = watched()
    const ctx = await started()
    ctx.clock.setZone('America/New_York 300')
    ctx.clock.check()
    await vi.waitFor(() => expect(clockChange).toHaveBeenCalledOnce())
  })

  it('does not run them as time passes normally, small drift included', async () => {
    const { clockChange, started } = watched()
    const ctx = await started()
    ctx.clock.check()
    ctx.clock.check(10_000, 500)
    ctx.clock.check(10_000, -500)
    await new Promise((resolve) => setImmediate(resolve))
    expect(clockChange).not.toHaveBeenCalled()
  })

  it('stops watching the clock when the app quits', async () => {
    const { started } = watched()
    const ctx = await started()
    expect(ctx.clock.watching()).toBe(true)
    quitNow(ctx)
    await vi.waitFor(() => expect(ctx.deps.app.quit).toHaveBeenCalled())
    expect(ctx.clock.watching()).toBe(false)
  })
})

describe('startup: deep links', () => {
  const LINKS: DesktopAppConfig = { protocol: 'notes' }
  const sent = (ctx: Ctx): string[] => ctx.calls.filter((call) => call.startsWith('deepLink:'))
  const openUrl = (ctx: Ctx, url: string): void =>
    (ctx.listeners['app:open-url'] as (url: string) => void)(url)

  it('registers the scheme with the system, except in dev', async () => {
    expect((await started({ desktop: LINKS })).calls).toContain('protocol:notes')
    // In dev the executable is the bare Electron binary, which would take the links instead.
    expect((await started({ desktop: LINKS, isDev: true })).calls).not.toContain('protocol:notes')
  })

  it('has no deep links when the app sets no protocol', async () => {
    const ctx = await started({ launchArgs: ['/app', 'notes://ai-chat'] })
    expect(ctx.deps.deepLinks.register).not.toHaveBeenCalled()
    expect(ctx.deps.deepLinks.onOpenUrl).not.toHaveBeenCalled()
    expect(sent(ctx)).toEqual([])
  })

  it('refuses a scheme the app may not own, and starts without deep links', async () => {
    const ctx = await started({ desktop: { protocol: 'https' }, launchArgs: ['/app', 'https://x'] })
    expect(ctx.deps.deepLinks.register).not.toHaveBeenCalled()
    expect(ctx.deps.log.error).toHaveBeenCalledWith(
      '[deep-link] no deep links',
      expect.objectContaining({
        message: expect.stringMatching(/belongs to the system or the web/)
      })
    )
    expect(ctx.calls).toContain('createWindow')
    expect(sent(ctx)).toEqual([])
  })

  it('opens the page a launch link names, once the main window is there', async () => {
    const ctx = await started({
      desktop: LINKS,
      mainWindowOpen: true,
      launchArgs: ['/app', 'notes://ai-chat']
    })
    const window = ctx.calls.indexOf('createWindow')
    expect(window).toBeGreaterThan(-1)
    expect(ctx.calls.indexOf('deepLink:{"kind":"page","path":"/ai-chat"}')).toBeGreaterThan(window)
    expect(ctx.calls.filter((call) => call === 'createWindow')).toHaveLength(1)
  })

  it('opens the main window of a background app for a link', async () => {
    const ctx = await started({
      desktop: { ...BACKGROUND, ...LINKS },
      platform: 'darwin',
      earlyOpenUrls: ['notes://settings/appearance']
    })
    expect(ctx.calls.slice(-4)).toEqual([
      'dock.show',
      'focusMainWindow',
      'createWindow',
      'deepLink:{"kind":"settings","section":"appearance"}'
    ])
  })

  it('opens a link macOS delivers while the app runs', async () => {
    const ctx = await started({ desktop: LINKS, mainWindowOpen: true })
    openUrl(ctx, 'notes://settings')
    expect(ctx.calls.slice(-2)).toEqual(['focusMainWindow', 'deepLink:{"kind":"settings"}'])
  })

  it('opens the link of a second launch in the running copy', async () => {
    const ctx = await started({ desktop: LINKS, mainWindowOpen: true })
    ;(ctx.listeners['app:second-instance'] as (event: unknown, argv: string[]) => void)({}, [
      '/app',
      'notes://planner'
    ])
    expect(ctx.calls.slice(-2)).toEqual([
      'focusMainWindow',
      'deepLink:{"kind":"page","path":"/planner"}'
    ])
  })

  it('opens the window once for a launch with several links, at the last one', async () => {
    const ctx = await started({ desktop: LINKS, mainWindowOpen: true })
    const before = ctx.calls.length
    ;(ctx.listeners['app:second-instance'] as (event: unknown, argv: string[]) => void)({}, [
      '/app',
      'notes://a',
      'notes://b'
    ])
    expect(ctx.calls.slice(before)).toEqual([
      'focusMainWindow',
      'deepLink:{"kind":"page","path":"/b"}'
    ])
  })

  it('ignores an invalid link, showing nothing', async () => {
    const ctx = await started({ desktop: LINKS, mainWindowOpen: true })
    const before = ctx.calls.length
    openUrl(ctx, 'notes://ai-chat/../settings')
    openUrl(ctx, 'https://example.com')
    expect(ctx.calls.slice(before)).toEqual([])
  })
})

describe('startup: badge', () => {
  it("shows the plugins' total count on the app icon, with or without background mode", async () => {
    for (const desktop of [{}, BACKGROUND]) {
      const badges: Record<string, DesktopMainContext['badge']> = {}
      const ctx = await started({
        desktop,
        plugins: ['a', 'b'].map((id) => plugin(id, ({ badge }) => void (badges[id] = badge)))
      })

      badges.a?.set(2)
      badges.b?.set(1)
      badges.a?.clear()

      expect(ctx.calls.filter((call) => call.startsWith('badge:'))).toEqual([
        'badge:2',
        'badge:3',
        'badge:1'
      ])
    }
  })
})

describe('startup: badge set while plugins register and start', () => {
  it('shows a count set in register or in a start hook', async () => {
    const ctx = await started({
      plugins: [
        plugin('a', ({ badge }) => badge.set(2)),
        plugin('b', ({ badge, onStart }) => onStart(() => badge.set(1)))
      ]
    })

    expect(ctx.calls.filter((call) => call.startsWith('badge:')).at(-1)).toBe('badge:3')
  })

  it('shows nothing at start when no plugin set a count', async () => {
    const ctx = await started({ plugins: [plugin('a', () => {})] })
    expect(ctx.calls.filter((call) => call.startsWith('badge:'))).toEqual([])
  })
})

describe('startup: plugin tray items', () => {
  /** Starts in background mode with plugins that hand out their tray. */
  async function withTrays(
    ids: string[],
    options: SetupOptions = { desktop: BACKGROUND }
  ): Promise<{ ctx: Ctx; trays: Record<string, DesktopMainContext['tray']> }> {
    const trays: Record<string, DesktopMainContext['tray']> = {}
    const ctx = await started({
      ...options,
      plugins: ids.map((id) => plugin(id, ({ tray }) => void (trays[id] = tray)))
    })
    return { ctx, trays }
  }

  it("shows a plugin's items in their own group after the host items", async () => {
    const ctx = await started({
      desktop: BACKGROUND,
      plugins: [
        plugin('calendar', ({ tray }) =>
          tray.set([
            { label: 'Next: Standup', enabled: false, click: () => {} },
            { label: 'Sync now', click: () => {} }
          ])
        )
      ]
    })
    expect(trayLabels(ctx)).toEqual(['Open', 'Quit', '-', 'Next: Standup', 'Sync now'])
    const next = ctx.trays[0]?.menus.at(-1)?.[3]
    expect(next).toMatchObject({ label: 'Next: Standup', enabled: false })
  })

  it("calls the plugin's callback when its item is clicked", async () => {
    const click = vi.fn()
    const ctx = await started({
      desktop: BACKGROUND,
      plugins: [plugin('calendar', ({ tray }) => tray.set([{ label: 'Sync now', click }]))]
    })
    ctx.clickTray('Sync now')
    expect(click).toHaveBeenCalledOnce()
  })

  it("updating a plugin's items at runtime changes only its own group", async () => {
    const { ctx, trays } = await withTrays(['a', 'b'])
    trays.a?.set([{ label: 'A', click: () => {} }])
    trays.b?.set([{ label: 'B', click: () => {} }])
    trays.a?.set([{ label: 'A updated', click: () => {} }])
    expect(trayLabels(ctx)).toEqual(['Open', 'Quit', '-', 'A updated', '-', 'B'])
  })

  it("clearing a plugin's items removes only its own group", async () => {
    const { ctx, trays } = await withTrays(['a', 'b'])
    trays.a?.set([{ label: 'A', click: () => {} }])
    trays.b?.set([{ label: 'B', click: () => {} }])
    trays.a?.clear()
    expect(trayLabels(ctx)).toEqual(['Open', 'Quit', '-', 'B'])
  })

  it("two plugins cannot overwrite each other's items, even with the same labels", async () => {
    const { ctx, trays } = await withTrays(['a', 'b'])
    const a = vi.fn()
    const b = vi.fn()
    trays.a?.set([{ label: 'Sign in', click: a }])
    trays.b?.set([{ label: 'Sign in', click: b }])
    expect(trayLabels(ctx)).toEqual(['Open', 'Quit', '-', 'Sign in', '-', 'Sign in'])
    const menu = ctx.trays[0]?.menus.at(-1) ?? []
    for (const item of menu) if (item.type === 'normal' && item.label === 'Sign in') item.click()
    expect(a).toHaveBeenCalledOnce()
    expect(b).toHaveBeenCalledOnce()
  })

  it('without background mode, accepts tray items and shows nothing', async () => {
    const { ctx, trays } = await withTrays(['a'], {})
    expect(() => trays.a?.set([{ label: 'A', click: () => {} }])).not.toThrow()
    expect(() => trays.a?.setTitle('3m')).not.toThrow()
    expect(ctx.deps.tray.create).not.toHaveBeenCalled()
  })

  it("shows the plugins' title beside the icon, without rebuilding the menu", async () => {
    const { ctx, trays } = await withTrays(['a', 'b'])
    const menus = ctx.trays[0]?.menus.length
    trays.b?.setTitle('Focus 25m')
    trays.a?.setTitle('Standup 12m')
    trays.a?.setTitle('')
    expect(ctx.trays[0]?.titles).toEqual(['', 'Focus 25m', 'Standup 12m · Focus 25m', 'Focus 25m'])
    expect(ctx.trays[0]?.menus.length).toBe(menus)
  })

  it('shows a title a plugin set while registering', async () => {
    const ctx = await started({
      desktop: BACKGROUND,
      plugins: [plugin('timer', ({ tray }) => tray.setTitle('25m'))]
    })
    expect(ctx.trays[0]?.titles).toEqual(['25m'])
  })
})

describe('startup: plugins that only use handle', () => {
  it('start, open the main window and quit as before', async () => {
    const ctx = await started({
      plugins: [
        {
          id: 'hello',
          channels: ['plugin:hello:greet'],
          load: async () => ({
            default: ({ handle }) => handle('plugin:hello:greet', () => 'hi')
          })
        }
      ]
    })
    expect(ctx.deps.createWindow).toHaveBeenCalledOnce()
    expect(ctx.deps.app.exit).not.toHaveBeenCalled()
    quitNow(ctx)
    await vi.waitFor(() => expect(ctx.deps.app.quit).toHaveBeenCalledOnce())
    expect(ctx.nuxt.close).toHaveBeenCalledOnce()
  })
})

import { describe, expect, it, vi, type Mock } from 'vitest'
import type { Appearance } from './appearance-store'
import type { NuxtServer } from './nuxt-server'
import type { WindowLike } from './native-appearance'
import { startMain, type StartupDeps } from './startup'
import type { DesktopAppConfig } from '@nuxtbuilder/kit/main'

const STORED: Appearance = { colorMode: 'dark', primary: 'violet', neutral: 'zinc' }
const URL_ = 'http://127.0.0.1:4000'
const APP_ID = 'com.acme.notes'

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
}

interface SetupOptions {
  isDev?: boolean
  windowCount?: number
  desktop?: DesktopAppConfig
}

function setup(options: SetupOptions = {}): Ctx {
  const { isDev = false, windowCount = 0, desktop = {} } = options
  const calls: string[] = []
  const listeners: Record<string, Listener> = {}
  const windows: WindowLike[] = []
  let windowTotal = windowCount

  const load = deferred<Appearance>()
  const resolveNuxt = deferred<NuxtServer>()
  const nuxt: NuxtServer = { url: URL_, close: vi.fn(async () => {}) }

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
    platform: 'linux',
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
    }),
    applyCsp: vi.fn(() => calls.push('csp')),
    createWindow: vi.fn(() => {
      calls.push('createWindow')
      windowTotal++
    }),
    log: { log: vi.fn(), error: vi.fn() }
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
    setWindowTotal: (n: number) => (windowTotal = n)
  }
}

async function started(options: SetupOptions = {}): Promise<Ctx> {
  const ctx = setup(options)
  const done = startMain(ctx.deps)
  ctx.load.resolve(STORED)
  ctx.resolveNuxt.resolve(ctx.nuxt)
  await done
  return ctx
}

describe('startup: loading', () => {
  it('loads the stored appearance in parallel with resolving the server', async () => {
    const ctx = setup()
    const done = startMain(ctx.deps)
    // Neither promise has settled yet, yet both were started.
    expect(ctx.calls).toEqual([`setAppId:${APP_ID}`, 'store.load', 'resolveNuxt'])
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
    const registration = deferred<void>()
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
    registration.resolve()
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
      onApplied: expect.any(Function)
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
    onApplied({ colorMode: 'light', primary: 'violet', neutral: 'zinc' })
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
      'store.load',
      'resolveNuxt',
      'app.on:before-quit',
      'registerIpc',
      'csp',
      'themeSource=dark',
      'nativeTheme.on:updated',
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
    const light: Appearance = { colorMode: 'light', primary: 'violet', neutral: 'stone' }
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

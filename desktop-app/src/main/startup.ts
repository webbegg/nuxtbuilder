import type { Appearance, AppearanceStore } from './appearance-store'
import { createNativeAppearance, type NativeThemePort, type WindowLike } from './native-appearance'
import { createQuitHandler, describeStartupError, type NuxtServer } from './nuxt-server'

const SHUTDOWN_TIMEOUT_MS = 5000

export interface IpcRegistration {
  trustedOrigin: string
  initial: Appearance
  onApplied: (appearance: Appearance) => void
}

/** Everything `startMain` needs from Electron, injected so it can be faked. */
export interface StartupDeps {
  isDev: boolean
  platform: NodeJS.Platform
  store: AppearanceStore
  resolveNuxt: () => Promise<NuxtServer>
  app: {
    exit(code: number): void
    quit(): void
    on(event: 'before-quit', listener: (event: { preventDefault(): void }) => void): void
    on(event: 'activate', listener: () => void): void
  }
  nativeTheme: NativeThemePort & { on(event: 'updated', listener: () => void): void }
  getWindows: () => WindowLike[]
  windowCount: () => number
  showErrorBox: (title: string, content: string) => void
  registerIpc: (registration: IpcRegistration) => void
  applyCsp: (appOrigin: string) => void
  createWindow: (nuxtUrl: string, appearance: Appearance) => void
  log: Pick<Console, 'log' | 'error'>
}

/** Orchestrates the main process startup once Electron is ready. */
export async function startMain(deps: StartupDeps): Promise<void> {
  const { app, nativeTheme, log } = deps

  let appearance: Appearance
  let nuxt: NuxtServer
  try {
    // Load the stored preferences in parallel with the server start; the load never rejects.
    ;[appearance, nuxt] = await Promise.all([deps.store.load(), deps.resolveNuxt()])
  } catch (error) {
    // Without the server there is nothing to show: report it and exit.
    log.error('[nuxt] failed to start', error)
    const { title, content } = describeStartupError(error)
    deps.showErrorBox(title, content)
    app.exit(1)
    return
  }
  const nuxtUrl = nuxt.url
  log.log('[nuxt] listening on', nuxtUrl)

  const nativeAppearance = createNativeAppearance({
    initial: appearance,
    nativeTheme,
    getWindows: deps.getWindows,
    platform: deps.platform
  })

  // Electron owns the server: close it (Nitro `close` hooks) before quitting.
  app.on(
    'before-quit',
    createQuitHandler({ close: nuxt.close, quit: () => app.quit(), timeoutMs: SHUTDOWN_TIMEOUT_MS })
  )

  const origin = new URL(nuxtUrl).origin
  deps.registerIpc({
    trustedOrigin: origin,
    initial: appearance,
    onApplied: nativeAppearance.apply
  })

  // The Nuxt dev server needs Vite's HMR and eval, so the CSP applies to production only.
  if (!deps.isDev) deps.applyCsp(origin)

  // themeSource must be set before the window exists so the first paint matches.
  nativeAppearance.applyThemeSource()
  nativeTheme.on('updated', nativeAppearance.sync)
  deps.createWindow(nuxtUrl, nativeAppearance.current())

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (deps.windowCount() === 0) deps.createWindow(nuxtUrl, nativeAppearance.current())
  })
}

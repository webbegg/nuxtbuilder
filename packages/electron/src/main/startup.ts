import type { DesktopAppConfig } from '@nuxtbuilder/kit/main'
import type { Appearance, AppearanceStore } from './appearance-store'
import { createNativeAppearance, type NativeThemePort, type WindowLike } from './native-appearance'
import {
  closeWithTimeout,
  createQuitHandler,
  describeStartupError,
  type NuxtServer
} from './nuxt-server'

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
  /** The app's own app ID, from its packaging config (`appId` in `electron-builder.yml`). */
  appId: string
  /** Registers the app ID with the OS (login item naming, notifications, taskbar grouping). */
  setAppId: (appId: string) => void
  /** The app's `desktop` config section; `{}` when the app declares none. */
  desktop: DesktopAppConfig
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
  /** May be asynchronous (plugins register there); a failure aborts the startup. */
  registerIpc: (registration: IpcRegistration) => void | Promise<void>
  applyCsp: (appOrigin: string) => void
  createWindow: (nuxtUrl: string, appearance: Appearance) => void
  log: Pick<Console, 'log' | 'error'>
}

/** Builds the text shown in the error dialog when a main-process handler cannot register. */
export function describeIpcRegistrationError(error: unknown): { title: string; content: string } {
  const detail = error instanceof Error ? error.message : String(error)
  return {
    title: 'Unable to start the application',
    content: `The main-process handlers failed to register.\n\n${detail}`
  }
}

/** Orchestrates the main process startup once Electron is ready. */
export async function startMain(deps: StartupDeps): Promise<void> {
  const { app, nativeTheme, log } = deps

  // Before any window exists, so every OS integration belongs to the app from the start.
  deps.setAppId(deps.appId)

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
  try {
    await deps.registerIpc({
      trustedOrigin: origin,
      initial: appearance,
      onApplied: nativeAppearance.apply
    })
  } catch (error) {
    // A plugin failed to register: fail fast rather than run without its handlers.
    log.error('[ipc] failed to register', error)
    const { title, content } = describeIpcRegistrationError(error)
    deps.showErrorBox(title, content)
    // exit() skips before-quit, so stop the server here to run its Nitro close hooks.
    await closeWithTimeout(nuxt.close, SHUTDOWN_TIMEOUT_MS, log)
    app.exit(1)
    return
  }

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

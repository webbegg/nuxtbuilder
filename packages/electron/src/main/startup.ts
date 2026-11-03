import type { DesktopAppConfig } from '@nuxtbuilder/kit/main'
import type { Appearance, AppearanceStore } from './appearance-store'
import type { LoginItem, LoginItemDefaultMarker } from './login-item'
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
  /** Backs the open-at-login channels; in dev it reports `unsupported` and never registers. */
  loginItem: LoginItem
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
  /** The app's OS login item ("open at login"). */
  loginItem: LoginItem
  /** Remembers that the app config's open-at-login default was applied (first run only). */
  loginItemDefault: LoginItemDefaultMarker
  log: Pick<Console, 'log' | 'error'>
}

/**
 * In dev the executable is the bare Electron binary: registering it would start Electron
 * at every login. The login item then reports `unsupported` (the switch is hidden).
 */
function devLoginItem(loginItem: LoginItem): LoginItem {
  return {
    getState: async () => 'unsupported',
    setEnabled: async () => 'unsupported',
    wasStartedAtLogin: () => loginItem.wasStartedAtLogin()
  }
}

/**
 * Applies the app config's open-at-login default on the first run only; afterwards the
 * OS state is the source of truth. Never throws: a failure is logged and retried next start.
 */
async function applyOpenAtLoginDefault(deps: StartupDeps): Promise<void> {
  if (deps.isDev || deps.desktop.openAtLogin?.default !== true) return
  try {
    if (await deps.loginItemDefault.isApplied()) return
    await deps.loginItem.setEnabled(true)
    await deps.loginItemDefault.markApplied()
  } catch (error) {
    deps.log.error('[login-item] could not apply the open-at-login default', error)
  }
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
      onApplied: nativeAppearance.apply,
      loginItem: deps.isDev ? devLoginItem(deps.loginItem) : deps.loginItem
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

  await applyOpenAtLoginDefault(deps)

  // The Nuxt dev server needs Vite's HMR and eval, so the CSP applies to production only.
  if (!deps.isDev) deps.applyCsp(origin)

  // themeSource must be set before the window exists so the first paint matches.
  nativeAppearance.applyThemeSource()
  nativeTheme.on('updated', nativeAppearance.sync)

  // The one decision on whether the main window opens at start. Started at login, the
  // app opens no window; activating it (the Dock icon on macOS) opens one later.
  const createMainWindowAtStart = !deps.loginItem.wasStartedAtLogin()
  if (createMainWindowAtStart) deps.createWindow(nuxtUrl, nativeAppearance.current())
  else log.log('[startup] started at login: no window at start')

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (deps.windowCount() === 0) deps.createWindow(nuxtUrl, nativeAppearance.current())
  })
}

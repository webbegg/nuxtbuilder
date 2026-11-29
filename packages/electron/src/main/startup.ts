import { TRAY_POPOVER_SIZE, type DesktopAppConfig } from '@nuxtbuilder/kit/main'
import { watchClockChanges, type ClockSources } from './clock-watch'
import type { Appearance, AppearanceStore } from './appearance-store'
import { checkProtocolScheme, errorMessage } from '@nuxtbuilder/kit/main'
import { deepLinksIn, parseDeepLink, type DeepLink } from './deep-link'
import type { LoginItem, LoginItemDefaultMarker } from './login-item'
import { createNativeAppearance, type NativeThemePort, type WindowLike } from './native-appearance'
import {
  closeWithTimeout,
  createQuitHandler,
  describeStartupError,
  type NuxtServer,
  type ShutdownPart
} from './nuxt-server'
import type { RegisteredPlugins } from './plugin-contributions'
import { buildTrayMenu, type TrayBounds, type TrayHandle, type TrayOptions } from './tray-menu'
import type { MenuAction } from './app-menu'

const SHUTDOWN_TIMEOUT_MS = 5000

export interface IpcRegistration {
  trustedOrigin: string
  initial: Appearance
  onApplied: (appearance: Appearance) => void
  /** Backs the open-at-login channels; in dev it reports `unsupported` and never registers. */
  loginItem: LoginItem
}

/** What the host asks for when it makes the tray popover (`desktop.tray.leftClick: 'popover'`). */
export interface PopoverRequest {
  /** The page it shows: `desktop.tray.popover.route` on the app's origin. */
  url: string
  size: { width: number; height: number }
  /** The tray icon's bounds now, to open under it. */
  anchor: () => TrayBounds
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
    on(event: 'window-all-closed', listener: () => void): void
    on(event: 'second-instance', listener: (event: unknown, argv?: readonly string[]) => void): void
  }
  nativeTheme: NativeThemePort & { on(event: 'updated', listener: () => void): void }
  getWindows: () => WindowLike[]
  windowCount: () => number
  showErrorBox: (title: string, content: string) => void
  /**
   * May be asynchronous (plugins register there); a failure aborts the startup.
   * Resolves with the registered plugins, whose lifecycle hooks and tray items startup drives.
   */
  registerIpc: (registration: IpcRegistration) => RegisteredPlugins | Promise<RegisteredPlugins>
  applyCsp: (appOrigin: string) => void
  createWindow: (nuxtUrl: string, appearance: Appearance) => void
  /** The app's OS login item ("open at login"). */
  loginItem: LoginItem
  /** Remembers that the app config's open-at-login default was applied (first run only). */
  loginItemDefault: LoginItemDefaultMarker
  /** Installs the application menu (`buildApplicationMenu`) with the host's handlers. */
  setApplicationMenu: (handlers: { openSettings: () => void }) => void
  /** Sends the main window a menu command; one still loading gets it once its page loaded. */
  sendMenuAction: (action: MenuAction) => void
  /** Shows and focuses the main window; `false` when there is none to show. */
  focusMainWindow: () => boolean
  /** Whether the main window is open, visible and has focus. */
  isMainWindowFocused: () => boolean
  /** Closes the main window, if there is one. */
  closeMainWindow: () => void
  /** One running copy per app (Electron's single-instance lock). */
  singleInstance: { requestLock(): boolean }
  /**
   * The macOS Dock. A background app shows its icon only while the main window is open, so
   * the window is in Cmd+Tab; closed, the app lives in the tray only.
   */
  dock: { hide(): void; show(): void }
  /** The app's deep links (`desktop.protocol`; see `deep-link.ts`). */
  deepLinks: {
    /** Makes the app the system's handler of `scheme` (`app.setAsDefaultProtocolClient`). */
    register(scheme: string): void
    /** The arguments the app was launched with: Windows and Linux pass a link there. */
    launchArgs: readonly string[]
    /** The links macOS delivered (`open-url`) before startup listened, each taken once. */
    takeOpenUrls(): string[]
    /** Calls `listener` with each link macOS delivers from now on. */
    onOpenUrl(listener: (url: string) => void): void
    /** Sends the main window's page a link to open; a page still loading gets it once loaded. */
    send(link: DeepLink): void
  }
  /** Shows a count on the app icon (Electron's `app.setBadgeCount`); 0 takes it off. */
  setBadgeCount: (count: number) => void
  /** Calls `listener` whenever the main window closes. */
  onMainWindowClosed: (listener: () => void) => void
  /** The host's single system tray, registered in background mode. */
  tray: { create(options: TrayOptions): TrayHandle }
  /** The tray popover (`popover-window.ts`), made once the tray exists. */
  popover: { create(request: PopoverRequest): { toggle(): void } }
  /** Electron's `powerMonitor`: `resume` fires when the system wakes from sleep. */
  powerMonitor: { on(event: 'resume', listener: () => void): void }
  /** The clocks watched for wall-clock and time zone changes (`systemClockSources`). */
  clock: ClockSources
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
  const detail = errorMessage(error)
  return {
    title: 'Unable to start the application',
    content: `The main-process handlers failed to register.\n\n${detail}`
  }
}

/** Builds the text shown in the error dialog when a plugin's start hook fails. */
export function describePluginStartError(error: unknown): { title: string; content: string } {
  const detail = errorMessage(error)
  return {
    title: 'Unable to start the application',
    content: `A plugin failed to start.\n\n${detail}`
  }
}

/** Orchestrates the main process startup once Electron is ready. */
export async function startMain(deps: StartupDeps): Promise<void> {
  const { app, nativeTheme, log } = deps
  const background = deps.desktop.backgroundMode === true

  // Before any window exists, so every OS integration belongs to the app from the start.
  deps.setAppId(deps.appId)

  // The app runs once: a second launch hands over to the running copy (which gets
  // `second-instance`) and quits before starting anything. Two copies would each start a
  // server and the plugins over the same stored data.
  if (!deps.singleInstance.requestLock()) {
    app.quit()
    return
  }

  // A background app lives in the tray only; hide its Dock icon before anything shows.
  if (background && deps.platform === 'darwin') deps.dock.hide()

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

  // Set once the plugins registered; until then there are no stop hooks to run.
  let plugins: RegisteredPlugins | undefined
  // Replaced once the plugins started; the clock watching stops before their stop hooks run.
  let stopWatchingClock = (): void => {}
  const server: ShutdownPart = { name: 'the Nuxt server', close: () => nuxt.close() }
  // Stops the plugins and closes the server (Nitro `close` hooks) side by side, so a stop
  // hook that hangs cannot keep the server from closing; a timeout names what still runs.
  const shutdown: ShutdownPart[] = [
    {
      name: 'the plugin stop hooks',
      close: async () => {
        stopWatchingClock()
        await plugins?.stop()
      }
    },
    server
  ]

  // Electron owns the server and the plugins: shut them down before quitting.
  app.on(
    'before-quit',
    createQuitHandler({
      close: shutdown,
      quit: () => app.quit(),
      timeoutMs: SHUTDOWN_TIMEOUT_MS,
      log
    })
  )

  const origin = new URL(nuxtUrl).origin
  try {
    plugins = await deps.registerIpc({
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
    await closeWithTimeout([server], SHUTDOWN_TIMEOUT_MS, log)
    app.exit(1)
    return
  }

  // The plugins' total count on the app icon, re-shown whenever a plugin changes its own: from
  // here, so a count set in a start hook shows, and once now for one set while registering.
  const registeredPlugins = plugins
  const showBadge = (): void => deps.setBadgeCount(registeredPlugins.badgeCount())
  registeredPlugins.onBadgeChange(showBadge)
  if (registeredPlugins.badgeCount() > 0) showBadge()

  try {
    // Every plugin registered: the host is ready, so plugins may begin their work.
    await plugins.start()
  } catch (error) {
    log.error('[plugins] failed to start', error)
    const { title, content } = describePluginStartError(error)
    deps.showErrorBox(title, content)
    // exit() skips before-quit: stop the plugins that started and the server here.
    await closeWithTimeout(shutdown, SHUTDOWN_TIMEOUT_MS, log)
    app.exit(1)
    return
  }
  const registered = plugins
  deps.powerMonitor.on('resume', () => void registered.resume())
  stopWatchingClock = watchClockChanges(() => void registered.clockChange(), deps.clock)

  await applyOpenAtLoginDefault(deps)

  // The Nuxt dev server needs Vite's HMR and eval, so the CSP applies to production only.
  if (!deps.isDev) deps.applyCsp(origin)

  // themeSource must be set before the window exists so the first paint matches.
  nativeAppearance.applyThemeSource()
  nativeTheme.on('updated', nativeAppearance.sync)

  // A background app on macOS has a Dock icon (and so a place in Cmd+Tab) only while its
  // main window is open.
  const usesDock = background && deps.platform === 'darwin'

  // Shows the main window, or creates it when there is none (tray Open, second launch).
  const openMainWindow = (): void => {
    if (usesDock) deps.dock.show()
    if (!deps.focusMainWindow()) deps.createWindow(nuxtUrl, nativeAppearance.current())
  }

  // Settings… brings the main window up (creating it for a tray app) with Settings open.
  deps.setApplicationMenu({
    openSettings: () => {
      openMainWindow()
      deps.sendMenuAction('open-settings')
    }
  })

  // Closing the main window keeps the app running in the tray, without its Dock icon.
  if (usesDock) deps.onMainWindowClosed(() => deps.dock.hide())

  if (background) {
    // `toggle-window`: a left click opens the main window, or closes it when it has focus.
    // `popover`: a left click opens or closes the popover under the icon. Linux trays often
    // report no clicks at all, so there the menu stays on every click.
    const config = deps.desktop.tray
    let leftClick = deps.platform === 'linux' ? 'menu' : (config?.leftClick ?? 'menu')
    // The desktop module refuses this when the app builds; never leave an icon that does nothing.
    if (leftClick === 'popover' && config?.popover === undefined) {
      log.error(
        '[tray] desktop.tray.leftClick is "popover" but desktop.tray.popover is not set: the left click opens the menu.'
      )
      leftClick = 'menu'
    }
    const toggleMainWindow = (): void => {
      if (deps.isMainWindowFocused()) deps.closeMainWindow()
      else openMainWindow()
    }
    // Made once the tray exists, since it opens under the icon; a click before cannot happen.
    let popover: { toggle(): void } | undefined
    const onClick = {
      menu: undefined,
      'toggle-window': toggleMainWindow,
      popover: () => popover?.toggle()
    }[leftClick]
    const tray = deps.tray.create({
      icon: config?.icon,
      tooltip: config?.tooltip,
      template: deps.platform === 'darwin' && config?.icon !== undefined,
      ...(onClick ? { onClick } : {})
    })
    if (leftClick === 'popover' && config?.popover !== undefined) {
      const { route, width, height } = config.popover
      popover = deps.popover.create({
        url: new URL(route, origin).href,
        size: {
          width: width ?? TRAY_POPOVER_SIZE.width,
          height: height ?? TRAY_POPOVER_SIZE.height
        },
        anchor: () => tray.bounds()
      })
    }
    // Host items first, then each plugin's group; re-rendered whenever a plugin changes its items.
    const renderTray = (): void =>
      tray.setMenu(
        buildTrayMenu({ open: openMainWindow, quit: () => app.quit() }, registered.trayGroups())
      )
    renderTray()
    registered.onTrayChange(renderTray)
    // The title changes apart from the menu (a countdown, each second): the menu is not rebuilt.
    const renderTitle = (): void => tray.setTitle(registered.trayTitle())
    renderTitle()
    registered.onTrayTitleChange(renderTitle)
  }

  // Deep links: each valid one brings up the main window and opens its page there. A link
  // that is not one of the app's is ignored: any page or app can make the user open one.
  // Several at once (a launch with several, or with links macOS delivered meanwhile) open the
  // window once, at the last one: each would replace the page the one before showed.
  const scheme = deepLinkScheme(deps)
  const openLinks = (links: readonly DeepLink[]): void => {
    const last = links.at(-1)
    if (last === undefined) return
    openMainWindow()
    deps.deepLinks.send(last)
  }
  if (scheme !== undefined && !deps.isDev) deps.deepLinks.register(scheme)

  // Another launch of the app: bring up the running copy's main window instead, with the page
  // its link names (Windows and Linux pass the link to the new launch's arguments).
  app.on('second-instance', (_event, argv) => {
    const links = scheme === undefined ? [] : deepLinksIn(argv, scheme)
    if (links.length === 0) openMainWindow()
    else openLinks(links)
  })

  // Electron quits when the last window closes unless someone listens. A background app
  // keeps running in the tray; otherwise quit, except on macOS, where apps stay active
  // until the user quits explicitly with Cmd + Q.
  app.on('window-all-closed', () => {
    if (!background && deps.platform !== 'darwin') app.quit()
  })

  // The one place that decides whether the main window opens at start: not for a background
  // app, and not when the OS started the app at login (activating it, such as clicking the
  // Dock icon on macOS, opens one later).
  const startedAtLogin = deps.loginItem.wasStartedAtLogin()
  const openWindowAtStart = !background && !startedAtLogin
  if (openWindowAtStart) deps.createWindow(nuxtUrl, nativeAppearance.current())
  else if (startedAtLogin) log.log('[startup] started at login: no window at start')

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (deps.windowCount() === 0) deps.createWindow(nuxtUrl, nativeAppearance.current())
  })

  // The links the app was launched with, and those macOS delivered meanwhile; then each one
  // macOS delivers while it runs.
  if (scheme !== undefined) {
    const parse = (url: string): DeepLink[] => {
      const link = parseDeepLink(url, scheme)
      if (!link) log.log('[deep-link] ignored a link the app does not open')
      return link ? [link] : []
    }
    const atLaunch = [
      ...deepLinksIn(deps.deepLinks.launchArgs, scheme),
      ...deps.deepLinks.takeOpenUrls().flatMap(parse)
    ]
    openLinks(atLaunch)
    deps.deepLinks.onOpenUrl((url) => openLinks(parse(url)))
  }
}

/** The app's deep-link scheme, or `undefined` when it has none or one it may not own (logged). */
function deepLinkScheme(deps: StartupDeps): string | undefined {
  const scheme = deps.desktop.protocol
  if (scheme === undefined) return undefined
  try {
    checkProtocolScheme(scheme)
    return scheme
  } catch (error) {
    deps.log.error('[deep-link] no deep links', error)
    return undefined
  }
}

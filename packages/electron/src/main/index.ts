import {
  app,
  shell,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  screen,
  safeStorage,
  session,
  Tray,
  type BrowserWindowConstructorOptions,
  type IpcMainInvokeEvent,
  type Rectangle
} from 'electron'
import { join } from 'path'
import { homedir } from 'node:os'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { resolveNuxtUrl } from './nuxt-server'
import { isTrustedSender } from './trusted-sender'
import { createAppearanceHandlers } from './appearance-ipc'
import { createAppearanceStore, type Appearance, type ThemeId } from './appearance-store'
import { autostartDirectory, createLoginItem, createLoginItemDefaultMarker } from './login-item'
import { createLoginItemHandlers } from './login-item-ipc'
import { createNotifications } from './notifications'
import { checkUpdatesConfig, nodeTimers } from '@nuxtbuilder/kit/main'
import {
  createUpdateChecker,
  createUpdateHandlers,
  UPDATE_CHANNEL,
  type LatestRelease,
  type UpdateChecker
} from './update-check'
import {
  attachWindowGuards,
  buildMainWindowOptions,
  MAIN_WINDOW_MIN_SIZE,
  MAIN_WINDOW_SIZE
} from './main-window'
import { createWindowStateStore, initialWindowBounds, type WindowStateStore } from './window-state'
import { buildApplicationMenu, MENU_ACTION_CHANNEL, type MenuAction } from './app-menu'
import { createAlertWindows, type AlertWindows } from './alert-window'
import { createPluginPush } from './plugin-push'
import { startMain, type IpcRegistration, type PopoverRequest } from './startup'
import { createPopover, hidesAppAfterPopover, type Popover } from './popover-window'
import { DEEP_LINK_CHANNEL } from './deep-link'
import { COMMAND_DONE_CHANNEL, SET_COMMANDS_CHANNEL } from './page-commands'
import { createMainWindowCommands } from './main-window-commands'
import { systemClockSources } from './clock-watch'
import { withCsp } from './csp'
import type { TrayHandle, TrayOptions } from './tray-menu'
import { registerPluginContributions, type RegisteredPlugins } from './plugin-contributions'
import { createSystemBrowserSignIn } from './system-browser-sign-in'
import { createPluginStorage, type PluginStorage } from './plugin-storage'
import { createSecretStore, type SecretStore } from './secret-store'
import { devSeedFor } from './dev-seed'
import { createPluginDataDirectories } from './plugin-data-directory'
import { createFolderPicker } from './folder-picker'
import contributions from '#desktop/main-contributions'
import desktopConfig from '#desktop/app-config'
import desktopShell from '#desktop/shell'
import icon from '../../resources/icon.png?asset'

// Electron glue (not unit-tested; the logic lives in startup.ts, main-window.ts,
// main-window-commands.ts, native-appearance.ts and tray-menu.ts).

// The main window, tracked so the tray and a second launch can bring it back.
let mainWindow: BrowserWindow | undefined
// Called when the main window closes (startup hides the Dock icon of a background app).
const mainWindowClosedListeners: Array<() => void> = []

// The commands of the main window's page, which the assistant panel's plugin may run (ADR 0010).
const { commands: pageCommands, track: trackPageCommands } = createMainWindowCommands(
  () => mainWindow
)

// The main window's size, position and maximized state, kept across launches.
let windowState: WindowStateStore | undefined

function createWindow(nuxtUrl: string, appearance: Appearance): void {
  windowState ??= createWindowStateStore({
    filePath: join(app.getPath('userData'), 'window-state.json'),
    fs: fsSync
  })
  const initial = initialWindowBounds(
    windowState.load(),
    screen.getAllDisplays().map((display) => display.workArea),
    MAIN_WINDOW_SIZE,
    MAIN_WINDOW_MIN_SIZE
  )

  // Create the browser window.
  const window = new BrowserWindow(
    buildMainWindowOptions({
      platform: process.platform,
      dark: nativeTheme.shouldUseDarkColors,
      theme: appearance.theme,
      icon,
      preloadPath: join(__dirname, '../preload/index.cjs'),
      bounds: initial.bounds
    })
  )
  windowState.track(window)

  mainWindow = window
  // A page that loads again, or a closed window, offers no commands until it publishes them.
  trackPageCommands(window)
  window.on('closed', () => {
    if (mainWindow !== window) return
    mainWindow = undefined
    for (const listener of mainWindowClosedListeners) listener()
  })

  window.on('ready-to-show', () => {
    // Right before the first show: maximize() also shows the window, so calling it earlier
    // would reveal it before the page painted.
    if (initial.maximized) window.maximize()
    window.show()
  })

  attachWindowGuards(window.webContents, {
    nuxtUrl,
    openExternal: (url) => shell.openExternal(url)
  })

  window.loadURL(nuxtUrl)
}

/** Sends the main window's page `payload` on `channel`, once a page still loading has loaded. */
function sendToMainWindow(channel: string, payload: unknown): void {
  const window = mainWindow
  if (!window || window.isDestroyed()) return
  const send = (): void => window.webContents.send(channel, payload)
  // A window created for this command has no page yet; the preload keeps what arrives early.
  if (window.webContents.isLoading()) window.webContents.once('did-finish-load', send)
  else send()
}

function sendMenuAction(action: MenuAction): void {
  sendToMainWindow(MENU_ACTION_CHANNEL, action)
}

// macOS delivers deep links as `open-url`, also before the app is ready when a link launched
// it: they wait here until startup listens (see `deepLinks` in startup.ts).
// Only the last few: a launch opens only its last link.
const earlyOpenUrls: string[] = []
let openUrlListener: ((url: string) => void) | undefined
app.on('open-url', (event, url) => {
  event.preventDefault()
  if (openUrlListener) openUrlListener(url)
  else earlyOpenUrls.splice(0, Math.max(0, earlyOpenUrls.length - 9), url)
})

function focusMainWindow(): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  return true
}

/** GitHub's latest published release of `repo` (drafts and pre-releases are never "latest"). */
async function fetchLatestRelease(repo: string): Promise<LatestRelease> {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(15_000)
  })
  return { status: response.status, body: response.ok ? await response.json() : null }
}

/**
 * The update notice's checker: only in a packaged app whose `desktop.updates` is valid (checked
 * when the app built; a bad one here only turns the checks off). Each new state goes to the
 * app's windows.
 */
function createAppUpdateChecker(): UpdateChecker | undefined {
  const config = desktopConfig.updates
  if (config === undefined || !app.isPackaged) return undefined
  try {
    checkUpdatesConfig(config)
  } catch (error) {
    console.error('[updates] no update checks', error)
    return undefined
  }
  return createUpdateChecker({
    repo: config.github,
    currentVersion: app.getVersion(),
    fetchLatest: fetchLatestRelease,
    timers: nodeTimers,
    now: Date.now,
    onChange: (state) => {
      for (const window of appWindows()) {
        // A window that is closing has no page to tell.
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
          window.webContents.send(UPDATE_CHANNEL, state)
        }
      }
    },
    log: console
  })
}

const updateChecker = createAppUpdateChecker()

// Created once the Nuxt origin is known (IPC registration); alert windows load routes there.
let alertWindows: AlertWindows | undefined

function createAlertBrowserWindow(
  options: BrowserWindowConstructorOptions,
  nuxtUrl: string
): BrowserWindow {
  const window = new BrowserWindow(options)
  attachWindowGuards(window.webContents, {
    nuxtUrl,
    openExternal: (url) => shell.openExternal(url)
  })
  return window
}

// The appearance's theme, once IPC registration loaded it (the popover is made after that).
let windowTheme: () => ThemeId = () => 'default'

// The tray popover (`desktop.tray.leftClick: 'popover'`), made once the tray exists.
let popover: Popover | undefined

// Set when hiding the popover hid the app. The app had no other window then, so the next one is
// new: unhide the app first, or that window would stay hidden with it.
let appHiddenByPopover = false
app.on('browser-window-created', () => {
  if (!appHiddenByPopover) return
  appHiddenByPopover = false
  app.show()
})

function createTrayPopover(request: PopoverRequest): Popover {
  const origin = new URL(request.url).origin
  popover = createPopover({
    ...request,
    platform: process.platform,
    preloadPath: join(__dirname, '../preload/index.cjs'),
    appearance: () => ({ dark: nativeTheme.shouldUseDarkColors, theme: windowTheme() }),
    workAreaNear: (point) => screen.getDisplayNearestPoint(point).workArea,
    // Alert windows and the popover get the same guards: links leave for the browser.
    createWindow: (options) => createAlertBrowserWindow(options, origin),
    now: () => Date.now(),
    activate: () => {
      appHiddenByPopover = false
      app.focus({ steal: true })
    },
    // Hiding the app makes the one used before it active again.
    deactivate: () => {
      const others = BrowserWindow.getAllWindows().filter((window) => !popover?.owns(window))
      if (!hidesAppAfterPopover(process.platform, others.length)) return
      app.hide()
      appHiddenByPopover = true
    },
    log: console
  })
  return popover
}

// Held at module level: a Tray that is garbage-collected disappears from the menu bar.
let tray: Tray | undefined

function createTray({ icon: iconPath, tooltip, template, onClick }: TrayOptions): TrayHandle {
  // The app's icon lives in its own folder (the asar once packaged, see electron-builder
  // `files`); without one, use the framework icon at tray size.
  const image = iconPath
    ? nativeImage.createFromPath(join(app.getAppPath(), iconPath))
    : nativeImage.createFromPath(icon).resize({ width: 16, height: 16 })
  if (image.isEmpty()) console.error('[tray] cannot load the tray icon', iconPath ?? icon)
  image.setTemplateImage(template)
  tray = new Tray(image)
  tray.setToolTip(tooltip ?? app.getName())
  console.log('[tray] registered', iconPath ?? 'with the framework icon')
  // macOS only (Electron ignores it elsewhere). Digits keep one width, so a countdown in the
  // title does not shift the menu-bar icons beside it.
  const setTitle = (title: string): void => tray?.setTitle(title, { fontType: 'monospacedDigit' })
  const bounds = (): Rectangle => tray?.getBounds() ?? { x: 0, y: 0, width: 0, height: 0 }
  if (!onClick) {
    return {
      setMenu: (items) => tray?.setContextMenu(Menu.buildFromTemplate(items)),
      setTitle,
      bounds
    }
  }
  // A context menu would open on every click, so keep the menu and pop it up on a right click.
  let menu = Menu.buildFromTemplate([])
  tray.on('click', onClick)
  tray.on('right-click', () => tray?.popUpContextMenu(menu))
  return {
    setMenu: (items) => {
      menu = Menu.buildFromTemplate(items)
    },
    setTitle,
    bounds
  }
}

function isMainWindowFocused(): boolean {
  return (
    mainWindow !== undefined &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    mainWindow.isFocused()
  )
}

function closeMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close()
}

// Only answer IPC calls coming from pages on the Nuxt origin.
async function registerIpcHandlers(
  { trustedOrigin, initial, onApplied, loginItem }: IpcRegistration,
  appearanceStore: ReturnType<typeof createAppearanceStore>,
  secretStore: SecretStore,
  pluginStorage: PluginStorage
): Promise<RegisteredPlugins> {
  const guard = (event: IpcMainInvokeEvent): void => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigin)) {
      throw new Error('Untrusted IPC sender')
    }
  }

  // Alert windows and the popover paint the latest theme background before their page loads.
  let theme = initial.theme
  windowTheme = () => theme
  const appearance = createAppearanceHandlers({
    store: appearanceStore,
    guard,
    onApplied: (applied) => {
      theme = applied.theme
      onApplied(applied)
    },
    initial
  })
  ipcMain.handle('desktop:get-appearance', (event) => appearance.get(event))
  ipcMain.handle('desktop:set-appearance', (event, payload: unknown) =>
    appearance.set(event, payload)
  )

  const openAtLogin = createLoginItemHandlers({ loginItem, guard })
  ipcMain.handle('desktop:get-open-at-login', (event) => openAtLogin.get(event))
  ipcMain.handle('desktop:set-open-at-login', (event, enabled: unknown) =>
    openAtLogin.set(event, enabled)
  )

  // OS notifications from plugins, behind the "Desktop notifications" switch in
  // Settings → Notifications (saved in <userData>/notifications.json, on by default).
  const notifications = createNotifications({
    filePath: join(app.getPath('userData'), 'notifications.json'),
    fs,
    guard,
    isSupported: () => Notification.isSupported(),
    create: (options) => new Notification(options)
  })
  await notifications.load()
  ipcMain.handle('desktop:get-notifications-enabled', (event) => notifications.get(event))
  ipcMain.handle('desktop:set-notifications-enabled', (event, enabled: unknown) =>
    notifications.set(event, enabled)
  )

  // The update notice (`desktop.updates`): `idle` without a checker.
  const updates = createUpdateHandlers({
    checker: updateChecker,
    guard,
    openExternal: (url) => shell.openExternal(url)
  })
  ipcMain.handle('desktop:get-update', (event) => updates.get(event))
  ipcMain.handle('desktop:open-update', (event) => updates.open(event))

  // Only the main window's page is heard: `pageCommands` checks the sender.
  ipcMain.handle(SET_COMMANDS_CHANNEL, (event, commands: unknown) => {
    guard(event)
    pageCommands.publish(event.sender, commands)
  })
  ipcMain.handle(COMMAND_DONE_CHANNEL, (event, reply: unknown) => {
    guard(event)
    pageCommands.done(event.sender, reply)
  })

  ipcMain.handle('desktop:ping', (event) => {
    guard(event)
    return 'pong'
  })
  ipcMain.handle('desktop:get-versions', (event) => {
    guard(event)
    return {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node
    }
  })

  const alerts = createAlertWindows({
    origin: trustedOrigin,
    platform: process.platform,
    preloadPath: join(__dirname, '../preload/index.cjs'),
    appearance: () => ({ dark: nativeTheme.shouldUseDarkColors, theme }),
    cursorDisplay: () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()),
    createWindow: (options) => createAlertBrowserWindow(options, trustedOrigin),
    log: console
  })
  alertWindows = alerts

  // Plugin pushes reach only the windows, alert windows included, that show the plugin's pages;
  // those of the plugin that fills the assistant panel also reach the main window on any page, and
  // those of the app's own main code reach every page that is not a plugin's (ADR 0013).
  const pluginPush = createPluginPush({
    origin: trustedOrigin,
    targets: () => BrowserWindow.getAllWindows().map((window) => window.webContents),
    ...(desktopShell.plugins !== undefined && { plugins: desktopShell.plugins }),
    ...(desktopShell.assistantPanel !== null && {
      assistantPanel: {
        pluginId: desktopShell.assistantPanel,
        mainWindow: () => (mainWindow?.isDestroyed() ? undefined : mainWindow?.webContents)
      }
    })
  })

  // Plugin handlers go through the same sender guard and may only use their declared channels.
  // They also get a push channel to their own pages, their own alert window, the system
  // browser, the system-browser sign-in, their own namespace of the secret store and of the
  // plain plugin storage, their own data directory, the folder picker and OS notifications.
  const signIn = createSystemBrowserSignIn({
    openBrowser: (url) => shell.openExternal(url),
    fetch: (input, init) => fetch(input, init),
    appName: app.getName()
  })
  // Development sample data only for the plugins NUXTBUILDER_DEV_SEED lists, never when packaged.
  const devSeed = devSeedFor({ isPackaged: app.isPackaged, env: process.env })
  // Each plugin's own folder for its files, and the system folder dialog over the focused window.
  const dataDirectories = createPluginDataDirectories({
    directory: join(app.getPath('userData'), 'plugin-data')
  })
  const pickFolder = createFolderPicker({
    showOpenDialog: (options) => {
      const parent = BrowserWindow.getFocusedWindow()
      return parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options)
    }
  })
  return registerPluginContributions({
    contributions,
    ipcMain,
    guard,
    // The assistant panel's plugin runs the plugins' actions and opens pages as deep links do
    // (ADR 0009). The page applies the deep link's rules again (core's `handleOpenLinks`).
    ...(desktopShell.assistantPanel !== null && {
      assistant: {
        pluginId: desktopShell.assistantPanel,
        pages: desktopShell.pages ?? [],
        settingsSections: desktopShell.settingsSections ?? [],
        open: (link) => {
          if (!focusMainWindow()) return false
          sendToMainWindow(DEEP_LINK_CHANNEL, link)
          return true
        },
        commands: () => pageCommands.list(),
        runCommand: (id, options) => pageCommands.run(id, options)
      }
    }),
    servicesFor: (pluginId) => ({
      alerts: alerts.forPlugin(pluginId),
      notify: (notification) => notifications.show(notification),
      push: pluginPush.forPlugin(pluginId),
      openExternal: (url) => shell.openExternal(url),
      signIn,
      secrets: secretStore.forPlugin(pluginId),
      storage: pluginStorage.forPlugin(pluginId),
      devSeed: devSeed(pluginId),
      dataDirectory: () => dataDirectories.forPlugin(pluginId),
      pickFolder
    })
  })
}

function applyContentSecurityPolicy(appOrigin: string): void {
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: [`${appOrigin}/*`] },
    (details, callback) => {
      callback({ responseHeaders: withCsp(details.responseHeaders, details.url, appOrigin) })
    }
  )
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
/** The open windows, alert windows and the tray popover excluded. */
function appWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter(
    (window) => !alertWindows?.owns(window) && !popover?.owns(window)
  )
}

app.whenReady().then(async () => {
  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const appearanceStore = createAppearanceStore({
    filePath: join(app.getPath('userData'), 'appearance.json'),
    fs
  })

  // Plugin secrets, encrypted with the OS keychain (safeStorage needs the app to be ready).
  const secretStore = createSecretStore({
    directory: join(app.getPath('userData'), 'secrets'),
    fs,
    safeStorage,
    platform: process.platform
  })

  // Plain plugin state that is not secret, one JSON file per plugin.
  const pluginStorage = createPluginStorage({
    directory: join(app.getPath('userData'), 'plugin-storage'),
    fs
  })

  const appId = __NUXTBUILDER_APP_ID__
  const loginItem = createLoginItem({
    platform: process.platform,
    appId,
    appName: app.getName(),
    // Inside an AppImage, process.execPath is in a temporary mount: autostart the AppImage.
    execPath: process.env.APPIMAGE ?? process.execPath,
    argv: process.argv,
    electron: {
      getLoginItemSettings: (options) => app.getLoginItemSettings(options),
      setLoginItemSettings: (settings) => app.setLoginItemSettings(settings)
    },
    fs,
    autostartDir: autostartDirectory(process.env, homedir())
  })

  await startMain({
    isDev: is.dev,
    platform: process.platform,
    // Baked in at build time from the app's packaging config (see defineDesktopConfig).
    appId,
    // Sets the Windows app user model id (in dev, the Electron executable, as the toolkit does).
    setAppId: (appId) => electronApp.setAppUserModelId(appId),
    desktop: desktopConfig,
    store: appearanceStore,
    resolveNuxt: () =>
      resolveNuxtUrl({
        isDev: is.dev,
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        appPath: app.getAppPath(),
        env: process.env
      }),
    app,
    nativeTheme,
    // Only app windows: alerts have no title bar overlay to keep in step with the
    // appearance, and an open alert must not stop activation from opening the app window.
    getWindows: appWindows,
    windowCount: () => appWindows().length,
    showErrorBox: (title, content) => dialog.showErrorBox(title, content),
    registerIpc: (registration) =>
      registerIpcHandlers(registration, appearanceStore, secretStore, pluginStorage),
    applyCsp: applyContentSecurityPolicy,
    createWindow,
    loginItem,
    loginItemDefault: createLoginItemDefaultMarker({
      filePath: join(app.getPath('userData'), 'login-item.json'),
      fs
    }),
    setApplicationMenu: ({ openSettings }) =>
      Menu.setApplicationMenu(
        Menu.buildFromTemplate(
          buildApplicationMenu({
            platform: process.platform,
            appName: app.getName(),
            isDev: is.dev,
            openSettings
          })
        )
      ),
    sendMenuAction,
    focusMainWindow,
    isMainWindowFocused,
    closeMainWindow,
    singleInstance: { requestLock: () => app.requestSingleInstanceLock() },
    dock: {
      hide: () => app.dock?.hide(),
      // Showing the icon is asynchronous; bring the app forward once it is a regular app again.
      show: () => void app.dock?.show().then(() => app.focus({ steal: true }))
    },
    deepLinks: {
      // On Windows the system runs the app with the link as an argument: `--` ends the switches
      // first, so a link cannot pass one to Chromium (the CVE-2018-1000006 kind).
      register: (scheme) =>
        void (process.platform === 'win32'
          ? app.setAsDefaultProtocolClient(scheme, process.execPath, ['--'])
          : app.setAsDefaultProtocolClient(scheme)),
      launchArgs: process.argv,
      takeOpenUrls: () => earlyOpenUrls.splice(0),
      onOpenUrl: (listener) => void (openUrlListener = listener),
      send: (link) => sendToMainWindow(DEEP_LINK_CHANNEL, link)
    },
    // Linux shows it only in a launcher that supports counts; Windows has no app-icon count.
    setBadgeCount: (count) => void app.setBadgeCount(count),
    onMainWindowClosed: (listener) => mainWindowClosedListeners.push(listener),
    tray: { create: createTray },
    popover: { create: createTrayPopover },
    powerMonitor,
    clock: systemClockSources,
    log: console
  })

  updateChecker?.start()
  app.on('will-quit', () => updateChecker?.stop())
})

// Route termination signals through app.quit() so they hit the same before-quit path.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => app.quit())
}

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.

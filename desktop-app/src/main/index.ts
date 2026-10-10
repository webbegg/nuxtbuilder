import {
  app,
  shell,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  session,
  type IpcMainInvokeEvent
} from 'electron'
import { join } from 'path'
import fs from 'node:fs/promises'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import {
  createQuitHandler,
  describeStartupError,
  resolveNuxtUrl,
  type NuxtServer
} from './nuxt-server'
import { isTrustedSender } from './trusted-sender'
import { createAppearanceHandlers } from './appearance-ipc'
import { createAppearanceStore, type Appearance } from './appearance-store'
import { buildChromeOptions, overlayFor, resolveWindowColors } from './window-chrome'
import { withCsp } from './csp'
import icon from '../../resources/icon.png?asset'

const SHUTDOWN_TIMEOUT_MS = 5000

// Latest preferences, loaded before the first window and updated on every accepted set.
let currentAppearance: Appearance

// Electron glue (not unit-tested; the logic lives in window-chrome.ts).
function syncAllWindows(): void {
  const chrome = {
    platform: process.platform,
    dark: nativeTheme.shouldUseDarkColors,
    neutral: currentAppearance.neutral
  }
  const overlay = overlayFor(chrome)
  const { background } = resolveWindowColors(chrome)
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue
    window.setBackgroundColor(background)
    if (overlay) window.setTitleBarOverlay(overlay)
  }
}

function applyNativeAppearance(appearance: Appearance): void {
  currentAppearance = appearance
  nativeTheme.themeSource = appearance.colorMode
  syncAllWindows()
}

function createWindow(nuxtUrl: string): void {
  const nuxtOrigin = new URL(nuxtUrl).origin

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    ...buildChromeOptions({
      platform: process.platform,
      dark: nativeTheme.shouldUseDarkColors,
      neutral: currentAppearance.neutral
    }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // Only http(s) links leave the app, and they open in the system browser.
  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // Keep the window on the Nuxt origin.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== nuxtOrigin) event.preventDefault()
  })

  mainWindow.loadURL(nuxtUrl)
}

// Only answer IPC calls coming from pages on the Nuxt origin.
function registerIpcHandlers(
  trustedOrigin: string,
  appearanceStore: ReturnType<typeof createAppearanceStore>
): void {
  const guard = (event: IpcMainInvokeEvent): void => {
    if (!isTrustedSender(event.senderFrame?.url, trustedOrigin)) {
      throw new Error('Untrusted IPC sender')
    }
  }

  const appearance = createAppearanceHandlers({
    store: appearanceStore,
    guard,
    onApplied: applyNativeAppearance,
    initial: currentAppearance
  })
  ipcMain.handle('desktop:get-appearance', (event) => appearance.get(event))
  ipcMain.handle('desktop:set-appearance', (event, payload: unknown) =>
    appearance.set(event, payload)
  )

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
app.whenReady().then(async () => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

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

  let nuxt: NuxtServer
  try {
    // Load the stored preferences in parallel with the server start; the load never rejects.
    const [loaded, resolved] = await Promise.all([
      appearanceStore.load(),
      resolveNuxtUrl({
        isDev: is.dev,
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        appPath: app.getAppPath(),
        env: process.env
      })
    ])
    currentAppearance = loaded
    nuxt = resolved
  } catch (error) {
    // Without the server there is nothing to show: report it and exit.
    console.error('[nuxt] failed to start', error)
    const { title, content } = describeStartupError(error)
    dialog.showErrorBox(title, content)
    app.exit(1)
    return
  }
  const nuxtUrl = nuxt.url
  console.log('[nuxt] listening on', nuxtUrl)

  // Electron owns the server: close it (Nitro `close` hooks) before quitting.
  app.on(
    'before-quit',
    createQuitHandler({ close: nuxt.close, quit: () => app.quit(), timeoutMs: SHUTDOWN_TIMEOUT_MS })
  )

  registerIpcHandlers(new URL(nuxtUrl).origin, appearanceStore)

  // The Nuxt dev server needs Vite's HMR and eval, so the CSP applies to production only.
  if (!is.dev) applyContentSecurityPolicy(new URL(nuxtUrl).origin)

  // themeSource must be set before the window exists so the first paint matches.
  nativeTheme.themeSource = currentAppearance.colorMode
  nativeTheme.on('updated', syncAllWindows)
  createWindow(nuxtUrl)

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow(nuxtUrl)
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// Route termination signals through app.quit() so they hit the same before-quit path.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => app.quit())
}

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.

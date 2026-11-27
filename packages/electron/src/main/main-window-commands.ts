// The commands of the main window's page, wired to that window (kit ADR 0010). Main process only;
// the window is a narrow interface, so this runs in tests without Electron.
import type { DesktopTimers } from '@nuxtbuilder/kit/main'
import { createPageCommands, RUN_COMMAND_CHANNEL, type PageCommands } from './page-commands'

/** What the commands need of a `BrowserWindow`. */
export interface CommandsWindow {
  isDestroyed(): boolean
  on(event: 'closed', listener: () => void): unknown
  webContents: {
    isLoading(): boolean
    send(channel: string, ...args: unknown[]): void
    on(event: 'did-navigate' | 'render-process-gone', listener: () => void): unknown
  }
}

export interface MainWindowCommands {
  commands: PageCommands
  /**
   * Call with each new main window: its page's list is forgotten, and its waiting runs fail, when
   * the page navigates or reloads, its renderer goes away, or the window closes.
   */
  track(window: CommandsWindow): void
}

/** The main window's page commands; `mainWindow` answers the current main window, if any. */
export function createMainWindowCommands(
  mainWindow: () => CommandsWindow | undefined,
  options: { timers?: DesktopTimers; timeoutMs?: number } = {}
): MainWindowCommands {
  const current = (): CommandsWindow | undefined => {
    const window = mainWindow()
    return window === undefined || window.isDestroyed() ? undefined : window
  }
  const commands = createPageCommands({
    ...options,
    isMainWindow: (sender) => {
      const window = current()
      return window !== undefined && sender === window.webContents
    },
    // Not to a page still loading: its commands are not known yet, and the run would reach the
    // next page after `did-navigate` already failed it.
    send: (request) => {
      const window = current()
      if (!window || window.webContents.isLoading()) return false
      window.webContents.send(RUN_COMMAND_CHANNEL, request)
      return true
    }
  })

  return {
    commands,
    track(window) {
      const forget = (): void => {
        if (mainWindow() === window) commands.clear()
      }
      window.webContents.on('did-navigate', forget)
      window.webContents.on('render-process-gone', forget)
      // The host may already have let go of the window when this runs; no other main window yet
      // still means this one's list goes.
      window.on('closed', () => {
        const now = mainWindow()
        if (now === undefined || now === window) commands.clear()
      })
    }
  }
}

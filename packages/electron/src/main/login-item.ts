import { dirname, join } from 'node:path'

/** What the OS reports about the app's login item ("open at login"). */
export type LoginItemState = 'enabled' | 'disabled' | 'requires-approval' | 'unsupported'

/**
 * The argument the host adds to the login entry it registers on Windows and Linux, so a
 * start at login can be told apart from a start by the user. macOS reports it directly.
 */
export const OPENED_AT_LOGIN_ARG = '--opened-at-login'

/** The app's login item: read from and written to the OS, which is the source of truth. */
export interface LoginItem {
  getState(): Promise<LoginItemState>
  /** Registers or removes the login item, then reports the resulting state. */
  setEnabled(enabled: boolean): Promise<LoginItemState>
  /** Whether the OS started this process at login. */
  wasStartedAtLogin(): boolean
}

/** The fields of Electron's `app.getLoginItemSettings()` this module reads. */
export interface ElectronLoginItemSettings {
  openAtLogin: boolean
  /** macOS only. */
  wasOpenedAtLogin?: boolean
  /** macOS 13 and up only. */
  status?: 'not-registered' | 'enabled' | 'requires-approval' | 'not-found'
  /** Windows only: false when the entry is turned off in Task Manager. */
  executableWillLaunchAtLogin?: boolean
}

/** Electron's login-item API (`app.getLoginItemSettings` / `app.setLoginItemSettings`). */
export interface ElectronLoginItemPort {
  getLoginItemSettings(options?: { path?: string; args?: string[] }): ElectronLoginItemSettings
  setLoginItemSettings(settings: {
    openAtLogin: boolean
    path?: string
    args?: string[]
    name?: string
  }): void
}

/** The file system calls behind the Linux autostart entry (`node:fs/promises` fits). */
export interface AutostartFs {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
  rm(path: string, options: { force: true }): Promise<void>
}

export interface LoginItemOptions {
  platform: NodeJS.Platform
  /** The app's own app ID: names the Windows login entry and the Linux autostart file. */
  appId: string
  /** The app's display name, shown in the Linux desktop's startup applications. */
  appName: string
  /** The executable the OS starts at login (on Linux, the AppImage when there is one). */
  execPath: string
  argv: readonly string[]
  electron: ElectronLoginItemPort
  fs: AutostartFs
  /** The XDG autostart directory; see `autostartDirectory`. */
  autostartDir: string
  log?: { warn(...args: unknown[]): void }
}

/** `$XDG_CONFIG_HOME/autostart`, or `~/.config/autostart` when it is unset. */
export function autostartDirectory(env: NodeJS.ProcessEnv, home: string): string {
  const config = env.XDG_CONFIG_HOME?.startsWith('/') ? env.XDG_CONFIG_HOME : join(home, '.config')
  return join(config, 'autostart')
}

/**
 * Quotes one `Exec` argument as the desktop entry spec asks: reserved characters are
 * backslash-escaped inside double quotes, `%` is doubled (field codes), and the general
 * string escaping (`\` as `\\`) is applied on top.
 */
function quoteExecArg(arg: string): string {
  const quoted = `"${arg.replace(/["`$\\]/g, (char) => `\\${char}`)}"`
  return quoted.replaceAll('%', '%%').replaceAll('\\', '\\\\')
}

function renderDesktopEntry(appName: string, execPath: string): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    `Name=${appName.replace(/[\r\n]/g, ' ')}`,
    `Exec=${quoteExecArg(execPath)} ${OPENED_AT_LOGIN_ARG}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    ''
  ].join('\n')
}

/** An entry the user turned off in the desktop settings is kept but marked as such. */
function isTurnedOff(entry: string): boolean {
  return /^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(entry)
}

function createMacLoginItem({ electron, argv }: LoginItemOptions): LoginItem {
  const getState = async (): Promise<LoginItemState> => {
    const { status, openAtLogin } = electron.getLoginItemSettings()
    if (status === undefined) return openAtLogin ? 'enabled' : 'disabled'
    if (status === 'enabled' || status === 'requires-approval') return status
    return 'disabled'
  }
  return {
    getState,
    async setEnabled(enabled) {
      electron.setLoginItemSettings({ openAtLogin: enabled })
      return getState()
    },
    wasStartedAtLogin: () =>
      electron.getLoginItemSettings().wasOpenedAtLogin === true ||
      argv.includes(OPENED_AT_LOGIN_ARG)
  }
}

function createWindowsLoginItem({ electron, argv, appId, execPath }: LoginItemOptions): LoginItem {
  // Windows matches the entry by executable and arguments, so read with the same ones.
  const entry = { path: execPath, args: [OPENED_AT_LOGIN_ARG] }
  const getState = async (): Promise<LoginItemState> => {
    const { openAtLogin, executableWillLaunchAtLogin } = electron.getLoginItemSettings(entry)
    return openAtLogin && executableWillLaunchAtLogin !== false ? 'enabled' : 'disabled'
  }
  return {
    getState,
    async setEnabled(enabled) {
      electron.setLoginItemSettings({ openAtLogin: enabled, ...entry, name: appId })
      return getState()
    },
    wasStartedAtLogin: () => argv.includes(OPENED_AT_LOGIN_ARG)
  }
}

function createLinuxLoginItem(options: LoginItemOptions): LoginItem {
  const { fs, argv, appId, appName, execPath, autostartDir, log = console } = options
  const filePath = join(autostartDir, `${appId}.desktop`)
  const tmpPath = `${filePath}.tmp`

  const getState = async (): Promise<LoginItemState> => {
    let entry: string
    try {
      entry = await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
        log.warn('[login-item] could not read the autostart entry', error)
      }
      return 'disabled'
    }
    return isTurnedOff(entry) ? 'disabled' : 'enabled'
  }

  return {
    getState,
    async setEnabled(enabled) {
      if (enabled) {
        await fs.mkdir(autostartDir, { recursive: true })
        await fs.writeFile(tmpPath, renderDesktopEntry(appName, execPath), 'utf8')
        await fs.rename(tmpPath, filePath)
      } else {
        await fs.rm(filePath, { force: true })
      }
      return getState()
    },
    wasStartedAtLogin: () => argv.includes(OPENED_AT_LOGIN_ARG)
  }
}

const unsupported: LoginItem = {
  getState: async () => 'unsupported',
  setEnabled: async () => 'unsupported',
  wasStartedAtLogin: () => false
}

/**
 * The app's login item for the current platform: Electron's login-item API on macOS and
 * Windows, a standard autostart desktop entry on Linux (where that API does nothing).
 */
export function createLoginItem(options: LoginItemOptions): LoginItem {
  switch (options.platform) {
    case 'darwin':
      return createMacLoginItem(options)
    case 'win32':
      return createWindowsLoginItem(options)
    case 'linux':
      return createLinuxLoginItem(options)
    default:
      return unsupported
  }
}

/** Remembers that the app config's open-at-login default was applied (first run only). */
export interface LoginItemDefaultMarker {
  isApplied(): Promise<boolean>
  markApplied(): Promise<void>
}

export interface LoginItemDefaultMarkerOptions {
  /** A file in the app's user data directory, e.g. `login-item.json`. */
  filePath: string
  fs: Omit<AutostartFs, 'rm'>
}

/**
 * Only a missing file means "first run". An unreadable or corrupt file counts as applied:
 * applying the default again could overwrite the user's own choice.
 */
export function createLoginItemDefaultMarker({
  filePath,
  fs
}: LoginItemDefaultMarkerOptions): LoginItemDefaultMarker {
  const tmpPath = `${filePath}.tmp`
  return {
    async isApplied() {
      let text: string
      try {
        text = await fs.readFile(filePath, 'utf8')
      } catch (error) {
        return (error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT'
      }
      try {
        const parsed: unknown = JSON.parse(text)
        return (parsed as { defaultApplied?: unknown } | null)?.defaultApplied !== false
      } catch {
        return true
      }
    },
    async markApplied() {
      await fs.mkdir(dirname(filePath), { recursive: true })
      await fs.writeFile(tmpPath, JSON.stringify({ version: 1, defaultApplied: true }), 'utf8')
      await fs.rename(tmpPath, filePath)
    }
  }
}

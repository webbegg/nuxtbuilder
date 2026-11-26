interface DesktopVersions {
  electron: string
  chrome: string
  node: string
}

type ColorModePreference = 'light' | 'dark' | 'system'
/** The framework's theme presets (mirrors `THEME_IDS` in main/appearance-store.ts). */
type ThemeId =
  | 'default'
  | 'mono'
  | 'cobalt'
  | 'sky'
  | 'mint'
  | 'iris'
  | 'crimson'
  | 'coral'
  | 'sunset'
  | 'carbon'
  | 'bubblegum'
  | 'parchment'

interface DesktopAppearance {
  colorMode: ColorModePreference
  theme: ThemeId
}

/**
 * The app's login item, as the OS reports it: `requires-approval` is macOS only (the user
 * must allow it in System Settings), `unsupported` means it cannot be switched here
 * (including in dev, where the host never registers it).
 */
type DesktopLoginItemState = 'enabled' | 'disabled' | 'requires-approval' | 'unsupported'

/** What the update notice shows; see `getUpdate`. */
type DesktopUpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date'; checkedAt: number }
  | { status: 'available'; version: string; checkedAt: number }
  | { status: 'error'; checkedAt: number }

interface DesktopApi {
  /** Static `process.platform` value of the host. */
  readonly platform: string
  ping(): Promise<string>
  getVersions(): Promise<DesktopVersions>
  getAppearance(): Promise<DesktopAppearance>
  setAppearance(prefs: DesktopAppearance): Promise<DesktopAppearance>
  getOpenAtLogin(): Promise<DesktopLoginItemState>
  /** Registers or removes the login item; resolves with the resulting state. */
  setOpenAtLogin(enabled: boolean): Promise<DesktopLoginItemState>
  /** Whether the "Desktop notifications" switch (Settings → Notifications) is on. */
  getNotificationsEnabled(): Promise<boolean>
  /** Turns every OS notification of the app on or off; resolves with the saved value. */
  setNotificationsEnabled(enabled: boolean): Promise<boolean>
  /**
   * The update notice's state (`desktop.updates`): `available` with the newer release's
   * `version`, or `idle`, `checking`, `up-to-date` or `error`. Always `idle` in dev and in
   * an app that sets no `desktop.updates`.
   */
  getUpdate(): Promise<DesktopUpdateState>
  /** Opens the available update's release page in the system browser; does nothing without one. */
  openUpdate(): Promise<void>
  /** Calls `listener` with each new update state; returns the unsubscribe function. */
  onUpdate(listener: (state: DesktopUpdateState) => void): () => void
  /**
   * Calls a plugin IPC handler. Rejects for any channel outside the generated
   * allowlist (the renderer-side type narrows `channel` to the app's channels).
   */
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  /**
   * Calls `listener` with each data the host sends to this alert page (a plugin's
   * `alerts.open` and `alerts.update`), starting with the last data sent before it
   * subscribed, if any. Returns the unsubscribe function. Other windows never receive
   * anything.
   */
  onAlertData(listener: (data: unknown) => void): () => void
  /**
   * Calls `listener` with the data of each push on `channel` (a plugin's `ctx.push`) and
   * returns the unsubscribe function. `channel` must be declared by the plugin whose page
   * this is (`/<id>` and below); any other channel throws. Pushes sent before subscribing,
   * or while the window shows a page of another plugin, are not delivered.
   */
  onPush(channel: string, listener: (data: unknown) => void): () => void
  /**
   * Calls `listener` with each application-menu command for the page (Settings… is
   * `open-settings`), including the ones sent before anything subscribed, which go to the
   * first listener only. Returns the unsubscribe function.
   */
  onMenuAction(listener: (action: 'open-settings') => void): () => void
  /**
   * Calls `listener` with each deep link the host opens (`desktop.protocol`): a page of the app
   * (`{ kind: 'page', path }`, a plain path with no query) or Settings (`{ kind: 'settings',
   * section? }`). A link that arrives before anything listens, such as the one that launched the
   * app, goes to the first listener only. Returns the unsubscribe function.
   */
  onOpenLink(
    listener: (
      link: { kind: 'page'; path: string } | { kind: 'settings'; section?: string }
    ) => void
  ): () => void
  /**
   * Sends the host the commands this page offers (core's `useCommands`), for the assistant panel's
   * plugin (kit ADR 0010). The host keeps only the main window's list.
   */
  setCommands(commands: { id: string; label: string }[]): Promise<void>
  /**
   * Calls `listener` with the id of each command the host asks this page to run, and answers the
   * host once it resolves, or with the error it throws. The last listener takes the runs. Returns
   * the unsubscribe function.
   */
  onRunCommand(listener: (id: string) => void | Promise<void>): () => void
  /**
   * The absolute path of a `File` the user dropped onto the page or picked with a file input,
   * or `''` for a `File` built in the page. Electron removed `File.path`; this is its
   * replacement (`webUtils.getPathForFile`), resolved in the preload without IPC.
   */
  pathForFile(file: File): string
}

interface Window {
  desktop?: DesktopApi
}

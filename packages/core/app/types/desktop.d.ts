// Mirrors the API exposed by packages/electron/src/preload (window.desktop).
// It only exists when the app runs inside the Electron shell, client-side.
interface DesktopVersions {
  electron: string
  chrome: string
  node: string
}

type ColorModePreference = 'light' | 'dark' | 'system'
/** The framework's theme presets (`THEME_IDS` in app/utils/theme). */
type ThemeId = import('../utils/theme').ThemeId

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
type DesktopUpdateState
  = | { status: 'idle' }
    | { status: 'checking' }
    | { status: 'up-to-date', checkedAt: number }
    | { status: 'available', version: string, checkedAt: number }
    | { status: 'error', checkedAt: number }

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
   * Calls a plugin IPC handler. `channel` is limited to the channels the app's plugins
   * declare (`DesktopChannel`, generated into `.nuxt/desktop/channels.d.ts`), and the
   * preload rejects anything outside that list at runtime.
   */
  invoke(
    channel: import('#build/desktop/channels').DesktopChannel,
    ...args: unknown[]
  ): Promise<unknown>

  /**
   * Calls `listener` with each data the host sends to this alert page (a plugin's
   * `alerts.open` and `alerts.update`), starting with the last data sent before it
   * subscribed, if any. Returns the unsubscribe function. Other windows never receive
   * anything.
   */
  onAlertData(listener: (data: unknown) => void): () => void

  /**
   * Calls `listener` with each event a plugin's main module pushes on `channel`
   * (`ctx.push`). Only channels declared by the plugin whose page is shown are accepted, and
   * those of the plugin that fills the assistant panel, on any page. Returns the unsubscribe
   * function.
   */
  onPush(
    channel: import('#build/desktop/channels').DesktopChannel,
    listener: (data: unknown) => void,
  ): () => void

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
    listener: (link: { kind: 'page', path: string } | { kind: 'settings', section?: string }) => void
  ): () => void

  /**
   * Sends the host the commands this page offers (core's `useCommands`), for the assistant panel's
   * plugin (kit ADR 0010). The host keeps only the main window's list.
   */
  setCommands(commands: { id: string, label: string }[]): Promise<void>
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

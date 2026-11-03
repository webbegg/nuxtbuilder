// Mirrors the API exposed by packages/electron/src/preload (window.desktop).
// It only exists when the app runs inside the Electron shell, client-side.
interface DesktopVersions {
  electron: string
  chrome: string
  node: string
}

type ColorModePreference = 'light' | 'dark' | 'system'
type PrimaryColor
  = | 'red'
    | 'orange'
    | 'amber'
    | 'yellow'
    | 'lime'
    | 'green'
    | 'emerald'
    | 'teal'
    | 'cyan'
    | 'sky'
    | 'blue'
    | 'indigo'
    | 'violet'
    | 'purple'
    | 'fuchsia'
    | 'pink'
    | 'rose'
type NeutralColor
  = 'slate' | 'gray' | 'zinc' | 'neutral' | 'stone' | 'taupe' | 'mauve' | 'mist' | 'olive'

interface DesktopAppearance {
  colorMode: ColorModePreference
  primary: PrimaryColor
  neutral: NeutralColor
}

/**
 * The app's login item, as the OS reports it: `requires-approval` is macOS only (the user
 * must allow it in System Settings), `unsupported` means it cannot be switched here
 * (including in dev, where the host never registers it).
 */
type DesktopLoginItemState = 'enabled' | 'disabled' | 'requires-approval' | 'unsupported'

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
}

interface Window {
  desktop?: DesktopApi
}

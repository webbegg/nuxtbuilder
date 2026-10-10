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

interface DesktopApi {
  /** Static `process.platform` value of the host. */
  readonly platform: string
  ping(): Promise<string>
  getVersions(): Promise<DesktopVersions>
  getAppearance(): Promise<DesktopAppearance>
  setAppearance(prefs: DesktopAppearance): Promise<DesktopAppearance>
  /**
   * Calls a plugin IPC handler. `channel` is limited to the channels the app's plugins
   * declare (`DesktopChannel`, generated into `.nuxt/desktop/channels.d.ts`), and the
   * preload rejects anything outside that list at runtime.
   */
  invoke(
    channel: import('#build/desktop/channels').DesktopChannel,
    ...args: unknown[]
  ): Promise<unknown>
}

interface Window {
  desktop?: DesktopApi
}

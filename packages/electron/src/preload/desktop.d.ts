interface DesktopVersions {
  electron: string
  chrome: string
  node: string
}

type ColorModePreference = 'light' | 'dark' | 'system'
type PrimaryColor =
  | 'red'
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
type NeutralColor =
  'slate' | 'gray' | 'zinc' | 'neutral' | 'stone' | 'taupe' | 'mauve' | 'mist' | 'olive'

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
   * Calls a plugin IPC handler. Rejects for any channel outside the generated
   * allowlist (the renderer-side type narrows `channel` to the app's channels).
   */
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
}

interface Window {
  desktop?: DesktopApi
}

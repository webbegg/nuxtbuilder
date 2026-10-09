interface DesktopVersions {
  electron: string
  chrome: string
  node: string
}

interface DesktopApi {
  ping(): Promise<string>
  getVersions(): Promise<DesktopVersions>
}

interface Window {
  desktop?: DesktopApi
}

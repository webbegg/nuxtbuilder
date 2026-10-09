// Mirrors the API exposed by desktop-app/src/preload (window.desktop).
// It only exists when the app runs inside the Electron shell, client-side.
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

import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload: only `electron` may be required. Expose a narrow,
// promise-based API; never hand the raw `ipcRenderer` to the page.
const desktop: DesktopApi = {
  platform: process.platform,
  ping: () => ipcRenderer.invoke('desktop:ping'),
  getVersions: () => ipcRenderer.invoke('desktop:get-versions'),
  getAppearance: () => ipcRenderer.invoke('desktop:get-appearance'),
  setAppearance: (prefs) => ipcRenderer.invoke('desktop:set-appearance', prefs)
}

contextBridge.exposeInMainWorld('desktop', desktop)

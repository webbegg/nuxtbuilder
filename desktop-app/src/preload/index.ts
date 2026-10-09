import { contextBridge, ipcRenderer } from 'electron'

// Sandboxed preload: only `electron` may be required. Expose a narrow,
// promise-based API; never hand the raw `ipcRenderer` to the page.
const desktop: DesktopApi = {
  ping: () => ipcRenderer.invoke('desktop:ping'),
  getVersions: () => ipcRenderer.invoke('desktop:get-versions')
}

contextBridge.exposeInMainWorld('desktop', desktop)

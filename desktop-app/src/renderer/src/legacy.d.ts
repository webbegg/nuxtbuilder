// The legacy Vue renderer is no longer loaded by the main process, and the
// preload no longer exposes `window.electron`. This keeps its sources type-checking.
interface Window {
  electron: {
    ipcRenderer: { send(channel: string, ...args: unknown[]): void }
    process: { versions: Record<string, string> }
  }
}

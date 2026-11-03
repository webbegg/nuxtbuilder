// The host sends an open alert page its new data on this channel. Kept in step with
// `ALERT_DATA_CHANNEL` in main/alert-window.ts (pinned by alert-data.test.ts); not
// imported from there so the sandboxed preload bundle stays small.
const CHANNEL = 'desktop:alert-data'

type Listener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` the subscription needs. */
export interface IpcRendererLike {
  on(channel: string, listener: Listener): void
  removeListener(channel: string, listener: Listener): void
}

/**
 * Builds `window.desktop.onAlertData`: calls `listener` with each data the host sends
 * to this alert page, and returns the unsubscribe function. Receive-only: it adds no
 * channel the page can call, and the raw IPC event never reaches the page.
 */
export function createOnAlertData(
  ipcRenderer: IpcRendererLike
): (listener: (data: unknown) => void) => () => void {
  return (listener) => {
    const forward: Listener = (_event, data) => listener(data)
    ipcRenderer.on(CHANNEL, forward)
    return () => ipcRenderer.removeListener(CHANNEL, forward)
  }
}

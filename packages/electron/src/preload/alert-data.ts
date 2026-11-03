// The host sends an open alert page its new data on this channel. Kept in step with
// `ALERT_DATA_CHANNEL` in main/alert-window.ts (pinned by alert-data.test.ts); not
// imported from there so the sandboxed preload bundle stays small.
const CHANNEL = 'desktop:alert-data'

type Listener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` the subscription needs. */
export interface IpcRendererLike {
  on(channel: string, listener: Listener): void
}

/**
 * Builds `window.desktop.onAlertData`: calls `listener` with each data the host sends
 * to this alert page, and returns the unsubscribe function. It listens from the moment
 * the preload runs and keeps the last data, which a listener gets right away when it
 * subscribes: the host sends the data once the page has loaded, which may be before the
 * page subscribed. Receive-only: it adds no channel the page can call, and the raw IPC
 * event never reaches the page.
 */
export function createOnAlertData(
  ipcRenderer: IpcRendererLike
): (listener: (data: unknown) => void) => () => void {
  const listeners = new Set<(data: unknown) => void>()
  let last: { data: unknown } | undefined
  ipcRenderer.on(CHANNEL, (_event, data) => {
    last = { data }
    for (const listener of [...listeners]) listener(data)
  })
  return (listener) => {
    // A function of its own, so the same listener subscribed twice unsubscribes once each.
    const forward = (data: unknown): void => listener(data)
    listeners.add(forward)
    if (last) forward(last.data)
    return () => void listeners.delete(forward)
  }
}

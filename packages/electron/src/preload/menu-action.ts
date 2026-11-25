// The host sends the main window its application-menu commands on this channel. Kept in
// step with `MENU_ACTION_CHANNEL` and `MENU_ACTIONS` in main/app-menu.ts (pinned by
// menu-action.test.ts); not imported from there so the sandboxed preload bundle stays small.
export const MENU_ACTION_CHANNEL = 'desktop:menu-action'
export const PRELOAD_MENU_ACTIONS = ['open-settings'] as const

type MenuAction = (typeof PRELOAD_MENU_ACTIONS)[number]

type Listener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` the subscription needs. */
export interface IpcRendererLike {
  on(channel: string, listener: Listener): void
}

function isMenuAction(value: unknown): value is MenuAction {
  return (PRELOAD_MENU_ACTIONS as readonly unknown[]).includes(value)
}

/**
 * Builds `window.desktop.onMenuAction`: calls `listener` with each menu command the host sends
 * (Settings… is `open-settings`) and returns the unsubscribe function. Commands that arrive
 * before anything subscribed, such as Settings… opening a window that is still loading, wait
 * for the first listener and go to it alone. Receive-only: it adds no channel the page can
 * call, unknown values are dropped and the raw IPC event never reaches the page.
 */
export function createOnMenuAction(
  ipcRenderer: IpcRendererLike
): (listener: (action: MenuAction) => void) => () => void {
  const listeners = new Set<(action: MenuAction) => void>()
  let pending: MenuAction[] = []
  ipcRenderer.on(MENU_ACTION_CHANNEL, (_event, action) => {
    if (!isMenuAction(action)) return
    if (listeners.size === 0) pending.push(action)
    for (const listener of [...listeners]) listener(action)
  })
  return (listener) => {
    // A function of its own, so the same listener subscribed twice unsubscribes once each.
    const forward = (action: MenuAction): void => listener(action)
    listeners.add(forward)
    const queued = pending
    pending = []
    for (const action of queued) forward(action)
    return () => void listeners.delete(forward)
  }
}

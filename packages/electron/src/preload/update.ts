// The host pushes the update notice's state on this channel. Kept in step with `UPDATE_CHANNEL`
// in main/update-check.ts (pinned by update.test.ts); not imported from there so the sandboxed
// preload bundle stays small.
export const UPDATE_CHANGED_CHANNEL = 'desktop:update-changed'

/** What the update pill shows; see `UpdateState` in main/update-check.ts. */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date'; checkedAt: number }
  | { status: 'available'; version: string; checkedAt: number }
  | { status: 'error'; checkedAt: number }

type Listener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` the subscription needs. */
export interface IpcRendererLike {
  on(channel: string, listener: Listener): void
}

// The versions the host accepts from a release tag, without its `v`.
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

/** `value` as a state the host sends, copied field by field, or `undefined`. */
export function toUpdateState(value: unknown): UpdateState | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { status, version, checkedAt } = value as Record<string, unknown>
  if (status === 'idle' || status === 'checking') return { status }
  if (typeof checkedAt !== 'number') return undefined
  if (status === 'up-to-date' || status === 'error') return { status, checkedAt }
  if (status === 'available' && typeof version === 'string' && VERSION.test(version)) {
    return { status, version, checkedAt }
  }
  return undefined
}

/**
 * Builds `window.desktop.onUpdate`: calls `listener` with each new update state the host pushes
 * and returns the unsubscribe function. Receive-only: anything but a state the host sends is
 * dropped, and the raw IPC event never reaches the page. A page reads the current state with
 * `getUpdate()` first.
 */
export function createOnUpdate(
  ipcRenderer: IpcRendererLike
): (listener: (state: UpdateState) => void) => () => void {
  const listeners = new Set<(state: UpdateState) => void>()
  ipcRenderer.on(UPDATE_CHANGED_CHANNEL, (_event, value) => {
    const state = toUpdateState(value)
    if (state) for (const listener of [...listeners]) listener(state)
  })
  return (listener) => {
    const forward = (state: UpdateState): void => listener(state)
    listeners.add(forward)
    return () => void listeners.delete(forward)
  }
}

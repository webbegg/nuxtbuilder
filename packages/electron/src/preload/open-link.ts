// The host sends the main window the deep links it opens on this channel. Kept in step with
// `DEEP_LINK_CHANNEL` in main/deep-link.ts (pinned by open-link.test.ts); not imported from there
// so the sandboxed preload bundle stays small.
export const OPEN_LINK_CHANNEL = 'desktop:open-link'

/** What a deep link opens: a page of the app, or Settings (at a section). */
export type OpenLink = { kind: 'page'; path: string } | { kind: 'settings'; section?: string }

type Listener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` the subscription needs. */
export interface IpcRendererLike {
  on(channel: string, listener: Listener): void
}

// The shapes `parseDeepLink` makes: plain segments only.
const PAGE_PATH = /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/
const SECTION = /^[A-Za-z0-9_-]+$/

/** `value` as a link the host makes, copied field by field, or `undefined`. */
function toOpenLink(value: unknown): OpenLink | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, path, section } = value as Record<string, unknown>
  if (kind === 'page' && typeof path === 'string' && PAGE_PATH.test(path)) return { kind, path }
  if (kind !== 'settings') return undefined
  if (section === undefined) return { kind }
  return typeof section === 'string' && SECTION.test(section) ? { kind, section } : undefined
}

/**
 * Builds `window.desktop.onOpenLink`: calls `listener` with each deep link the host opens and
 * returns the unsubscribe function. The last link that arrives before anything subscribed, such
 * as the link that launched the app, waits for the first listener and goes to it alone (each link
 * replaces the page the one before showed). Receive-only: it
 * adds no channel the page can call, anything but a link the host makes is dropped, and the raw
 * IPC event never reaches the page.
 */
export function createOnOpenLink(
  ipcRenderer: IpcRendererLike
): (listener: (link: OpenLink) => void) => () => void {
  const listeners = new Set<(link: OpenLink) => void>()
  let pending: OpenLink | undefined
  ipcRenderer.on(OPEN_LINK_CHANNEL, (_event, value) => {
    const link = toOpenLink(value)
    if (!link) return
    if (listeners.size === 0) pending = link
    for (const listener of [...listeners]) listener(link)
  })
  return (listener) => {
    // A function of its own, so the same listener subscribed twice unsubscribes once each.
    const forward = (link: OpenLink): void => listener(link)
    listeners.add(forward)
    const queued = pending
    pending = undefined
    if (queued) forward(queued)
    return () => void listeners.delete(forward)
  }
}

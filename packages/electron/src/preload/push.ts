// Bundled into the sandboxed preload: `@nuxtbuilder/kit/shared` imports nothing, so it
// adds no `require` beyond 'electron'.
import { isPluginPagePath } from '@nuxtbuilder/kit/shared'

type IpcListener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` a push subscription needs. */
export interface IpcRendererLike {
  on(channel: string, listener: IpcListener): void
  removeListener(channel: string, listener: IpcListener): void
}

export type OnPush = (channel: string, listener: (data: unknown) => void) => () => void

/** The plugin id of a declared channel (`plugin:<id>:<name>`). */
const pluginIdOf = (channel: string): string | undefined => /^plugin:([^:]+):/.exec(channel)?.[1]

/**
 * Builds `window.desktop.onPush`: calls `listener` with the data of each push on `channel`
 * and returns the unsubscribe function. Receive-only: it adds no channel the page can call,
 * and the raw IPC event never reaches the page.
 *
 * `channel` must be in `allowed` (the channels the app's plugins declared, matched exactly)
 * and belong to the plugin whose page is shown (`pagePath` is `/<id>` or below); any other
 * channel throws without listening. A push that arrives once the window shows a page of
 * another plugin is dropped. The main process only pushes to the plugin's own pages too;
 * this keeps a page from listening on another plugin's channels. The list is copied, so it
 * cannot be widened afterwards.
 *
 * The exception is `panelPluginId`, the plugin that fills the shell's assistant panel, which
 * sits beside every page: its declared channels can be listened on from any page. (The main
 * process sends them only to the main window, on any page, and to the plugin's own pages.)
 */
export function createOnPush(
  allowed: readonly string[],
  ipcRenderer: IpcRendererLike,
  pagePath: () => string,
  panelPluginId: string | null = null
): OnPush {
  const channels = new Set<unknown>(allowed)
  const reaches = (pluginId: string): boolean =>
    pluginId === panelPluginId || isPluginPagePath(pluginId, pagePath())
  return (channel, listener) => {
    const pluginId = channels.has(channel) ? pluginIdOf(channel) : undefined
    if (pluginId === undefined) throw new Error(`Channel not allowed: ${String(channel)}`)
    if (!reaches(pluginId)) throw new Error(`Channel not allowed on this page: ${channel}`)
    if (typeof listener !== 'function') throw new Error('The push listener must be a function.')
    // A function of its own, so the same listener subscribed twice unsubscribes once each.
    const forward: IpcListener = (_event, data) => {
      if (reaches(pluginId)) listener(data)
    }
    ipcRenderer.on(channel, forward)
    // `void`: Electron's `removeListener` returns `ipcRenderer`, which must never reach the page.
    return () => void ipcRenderer.removeListener(channel, forward)
  }
}

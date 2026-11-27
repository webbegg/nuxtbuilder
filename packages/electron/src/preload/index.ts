import { contextBridge, ipcRenderer, webUtils } from 'electron'
// Inlined into this bundle at build time (the sandboxed preload may only require 'electron').
import channels from '#desktop/channels'
import shell from '#desktop/shell'
import { createGuardedInvoke } from './channel-allowlist'
import { createOnAlertData } from './alert-data'
import { createOnPush } from './push'
import { createOnMenuAction } from './menu-action'
import { createOnOpenLink } from './open-link'
import { createPageCommandBridge } from './page-commands'
import { createOnUpdate } from './update'

// Sandboxed preload: only `electron` may be required. Expose a narrow,
// promise-based API; never hand the raw `ipcRenderer` to the page.
const pageCommands = createPageCommandBridge(ipcRenderer)

const desktop: DesktopApi = {
  platform: process.platform,
  ping: () => ipcRenderer.invoke('desktop:ping'),
  getVersions: () => ipcRenderer.invoke('desktop:get-versions'),
  getAppearance: () => ipcRenderer.invoke('desktop:get-appearance'),
  setAppearance: (prefs) => ipcRenderer.invoke('desktop:set-appearance', prefs),
  getOpenAtLogin: () => ipcRenderer.invoke('desktop:get-open-at-login'),
  setOpenAtLogin: (enabled) => ipcRenderer.invoke('desktop:set-open-at-login', enabled),
  getNotificationsEnabled: () => ipcRenderer.invoke('desktop:get-notifications-enabled'),
  setNotificationsEnabled: (enabled) =>
    ipcRenderer.invoke('desktop:set-notifications-enabled', enabled),
  getUpdate: () => ipcRenderer.invoke('desktop:get-update'),
  openUpdate: () => ipcRenderer.invoke('desktop:open-update'),
  // Receive-only: each new state of the update notice, as checked states.
  onUpdate: createOnUpdate(ipcRenderer),
  // Only the channels plugins declared; the main process enforces the same list.
  invoke: createGuardedInvoke(channels, (channel, ...args) => ipcRenderer.invoke(channel, ...args)),
  // Receive-only: the data the host sends to an open alert page.
  onAlertData: createOnAlertData(ipcRenderer),
  // Receive-only: pushes on the declared channels of the plugin whose page is shown, and of
  // the plugin that fills the assistant panel, which is beside every page.
  onPush: createOnPush(
    channels,
    ipcRenderer,
    () => location.pathname,
    shell.assistantPanel,
    shell.plugins
  ),
  // Receive-only: the application menu's commands for the page, such as Settings….
  onMenuAction: createOnMenuAction(ipcRenderer),
  // Receive-only: the deep links the host opens, as checked pages or Settings sections.
  onOpenLink: createOnOpenLink(ipcRenderer),
  // The page's commands for the assistant panel's plugin, and the runs it asks for (ADR 0010).
  setCommands: pageCommands.setCommands,
  onRunCommand: pageCommands.onRunCommand,
  // Local only: the path of a `File` the user dropped or picked; no IPC.
  pathForFile: (file) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('desktop', desktop)

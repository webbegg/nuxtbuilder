import { isPluginId, isPluginPagePath } from '@nuxtbuilder/kit/main'

/** The id the app's own main code runs as (`desktop.main`, kit ADR 0013). */
const APP_ID = 'app'

/** The slice of a window's `webContents` a push needs. */
export interface PushTargetLike {
  /** The page's id (Electron's `webContents.id`), unique among open windows. */
  readonly id: number
  isDestroyed(): boolean
  /** The URL of the page the window shows now (Electron's `webContents.getURL`). */
  getURL(): string
  send(channel: string, data: unknown): void
}

export interface PluginPushOptions {
  /** The Nuxt origin; only pages served there receive pushes. */
  origin: string
  /** The pages of every open window, alert windows included, looked up on each push. */
  targets: () => readonly PushTargetLike[]
  /**
   * The plugin that fills the shell's assistant panel (`ctx.addAssistantPanel`) and the main
   * window, looked up on each push: the panel is beside every page there, so that plugin's
   * pushes reach the main window on any page of the origin. Absent when no plugin adds a panel.
   */
  assistantPanel?: { pluginId: string; mainWindow: () => PushTargetLike | undefined }
  /**
   * Every plugin's id. With it, the pushes of the app's own main code ("app") reach every page of
   * the origin that is not a plugin's; without it (an older build), only `/app` pages.
   */
  plugins?: readonly string[]
}

export interface PluginPush {
  /** The push of plugin `pluginId`, for its main-module context (`ctx.push`). */
  forPlugin(pluginId: string): (channel: string, data: unknown) => void
}

/**
 * The host side of the plugin push channel. A plugin's push goes to every window whose
 * page is, at that moment, one of the plugin's own pages (`/<id>` and below) on the Nuxt
 * origin; any other window gets nothing. The one exception is the plugin that fills the
 * assistant panel: the main window gets its pushes on any page of the origin. The app's own main
 * code ("app") is the other: given `plugins`, its pushes reach every page that is not a plugin's.
 * The channel is not checked here: the main-module
 * context only lets the plugin push on its declared channels. A push that cannot be sent
 * (data that does not survive structured cloning, or a page that went away meanwhile) throws
 * to the plugin, as Electron's `send` does, once every other window got it.
 */
export function createPluginPush({
  origin,
  targets,
  assistantPanel,
  plugins
}: PluginPushOptions): PluginPush {
  // A `plugins` that is no list of ids (a damaged shell.mjs) counts as unknown: it must not widen
  // where the app's pushes go.
  const known =
    Array.isArray(plugins) && plugins.every((id: unknown) => isPluginId(id)) ? plugins : undefined
  return {
    forPlugin: (pluginId) => (channel, data) => {
      const panelWindow =
        assistantPanel?.pluginId === pluginId ? assistantPanel.mainWindow() : undefined
      const appPages = pluginId === APP_ID && known !== undefined
      let failure: { error: unknown } | undefined
      for (const target of targets()) {
        // A page that went away meanwhile throws even when asked its URL: the others still get it.
        try {
          if (target.isDestroyed()) continue
          const url = target.getURL()
          const reaches =
            showsPluginPage(url, origin, pluginId) ||
            (target.id === panelWindow?.id && onOrigin(url, origin)) ||
            (appPages && showsAppPage(url, origin, known))
          if (reaches) target.send(channel, data)
        } catch (error) {
          failure ??= { error }
        }
      }
      if (failure) throw failure.error
    }
  }
}

/**
 * Whether `url` is a page served by `origin`. A `blob:` URL the origin created reports that
 * origin too, but is not one of its pages.
 */
function onOrigin(url: string, origin: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.origin === origin && parsed.href.startsWith(`${origin}/`)
  } catch {
    return false
  }
}

/**
 * Whether `url` is a page served by `origin` that is none of `plugins`' pages. Routes match any
 * case (`/Tasks` is the tasks page), and plugin ids are lowercase, so the path is lower-cased.
 */
function showsAppPage(url: string, origin: string, plugins: readonly string[]): boolean {
  if (!onOrigin(url, origin)) return false
  const pathname = new URL(url).pathname.toLowerCase()
  return !plugins.some((id) => isPluginPagePath(id, pathname))
}

/** Whether `url` is one of plugin `pluginId`'s pages served by `origin`. */
function showsPluginPage(url: string, origin: string, pluginId: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.origin === origin && isPluginPagePath(pluginId, parsed.pathname)
  } catch {
    return false
  }
}

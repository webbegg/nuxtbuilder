import { isPluginPagePath } from '@nuxtbuilder/kit/main'

/** The slice of a window's `webContents` a push needs. */
export interface PushTargetLike {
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
}

export interface PluginPush {
  /** The push of plugin `pluginId`, for its main-module context (`ctx.push`). */
  forPlugin(pluginId: string): (channel: string, data: unknown) => void
}

/**
 * The host side of the plugin push channel. A plugin's push goes to every window whose
 * page is, at that moment, one of the plugin's own pages (`/<id>` and below) on the Nuxt
 * origin; any other window gets nothing. The channel is not checked here: the main-module
 * context only lets the plugin push on its declared channels. A push that cannot be sent
 * (data that does not survive structured cloning) throws to the plugin, as Electron's
 * `send` does.
 */
export function createPluginPush({ origin, targets }: PluginPushOptions): PluginPush {
  return {
    forPlugin: (pluginId) => (channel, data) => {
      for (const target of targets()) {
        if (!target.isDestroyed() && showsPluginPage(target.getURL(), origin, pluginId)) {
          target.send(channel, data)
        }
      }
    }
  }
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

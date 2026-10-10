import type {
  DesktopMainHandler,
  DesktopMainRegister,
  IpcMainInvokeEventLike
} from '@nuxtbuilder/kit/main'

/** One entry of the generated `main-contributions.mjs` manifest. */
export interface PluginContribution {
  /** Plugin id; names the plugin in error messages. */
  id: string
  /** The only channels this plugin may handle. */
  channels: readonly string[]
  /** Default export of the plugin's main-process module. */
  register: DesktopMainRegister
}

/** The part of Electron's `ipcMain` the registration needs, injected so it can be faked. */
export interface IpcMainLike<E> {
  handle(channel: string, listener: (event: E, ...args: unknown[]) => unknown): void
}

export interface RegisterPluginsOptions<E extends IpcMainInvokeEventLike> {
  contributions: readonly PluginContribution[]
  ipcMain: IpcMainLike<E>
  /** Throws when the IPC sender is not trusted (the guard the appearance IPC uses). */
  guard: (event: E) => void
}

/** A plugin broke the registration contract; the message already names the plugin. */
class PluginContributionError extends Error {
  override name = 'PluginContributionError'
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Calls every plugin's `register({ handle })` in manifest order and awaits each one.
 *
 * `handle` only accepts channels the plugin declared in the manifest and wraps the
 * handler with the trusted-sender guard, so a plugin cannot answer an undeclared
 * channel or an untrusted page.
 *
 * Failure policy: fail fast. The first plugin whose `register` throws or rejects (or
 * that handles an undeclared channel) aborts the registration with an error naming
 * the plugin; later plugins are not registered. The caller reports it as a startup
 * error. Skipping the plugin would leave the app running with a feature silently
 * missing and its renderer calls rejecting, which is harder to diagnose than a
 * startup failure the developer sees on the first run.
 */
export async function registerPluginContributions<E extends IpcMainInvokeEventLike>({
  contributions,
  ipcMain,
  guard
}: RegisterPluginsOptions<E>): Promise<void> {
  for (const { id, channels, register } of contributions) {
    const declared = new Set(channels)
    const handle = (channel: string, handler: DesktopMainHandler): void => {
      if (!declared.has(channel)) {
        throw new PluginContributionError(
          `Plugin "${id}" tried to handle undeclared channel "${channel}". ` +
            'Declare it in the plugin `main.channels` option.'
        )
      }
      ipcMain.handle(channel, (event, ...args) => {
        guard(event)
        return handler(event, ...args)
      })
    }
    try {
      await register({ handle })
    } catch (error) {
      if (error instanceof PluginContributionError) throw error
      throw new PluginContributionError(
        `Plugin "${id}" failed to register its main-process handlers: ${messageOf(error)}`,
        { cause: error }
      )
    }
  }
}

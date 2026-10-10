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
  /**
   * Loads the plugin's main-process module (a dynamic `import()` in the generated
   * manifest). Lazy on purpose: evaluating the module can throw, and that must be
   * handled per plugin like a failing `register`, not crash the bundle on load.
   */
  load: () => Promise<{ default: DesktopMainRegister }>
}

/** How long a plugin may take to load and register before startup fails. */
export const PLUGIN_REGISTER_TIMEOUT_MS = 10_000

/** The part of Electron's `ipcMain` the registration needs, injected so it can be faked. */
export interface IpcMainLike<E> {
  handle(channel: string, listener: (event: E, ...args: unknown[]) => unknown): void
}

export interface RegisterPluginsOptions<E extends IpcMainInvokeEventLike> {
  contributions: readonly PluginContribution[]
  ipcMain: IpcMainLike<E>
  /** Throws when the IPC sender is not trusted (the guard the appearance IPC uses). */
  guard: (event: E) => void
  /** Time allowed per plugin to load its module and finish `register`. */
  timeoutMs?: number
}

/** A plugin broke the registration contract; the message already names the plugin. */
class PluginContributionError extends Error {
  override name = 'PluginContributionError'
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Rejects when `run` does not settle within `ms`; the timer never outlives `run`. */
function withTimeout<T>(id: string, ms: number, run: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new PluginContributionError(`Plugin "${id}" did not finish registering within ${ms}ms`)
        ),
      ms
    )
  })
  return Promise.race([run(), timeout]).finally(() => clearTimeout(timer))
}

/**
 * Loads every plugin's main module, calls its `register({ handle })` in manifest order
 * and awaits each one.
 *
 * `handle` only accepts channels the plugin declared in the manifest and wraps the
 * handler with the trusted-sender guard, so a plugin cannot answer an undeclared
 * channel or an untrusted page.
 *
 * Failure policy: fail fast. The first plugin whose module throws while loading,
 * whose `register` throws or rejects, that handles an undeclared channel or the same
 * channel twice, or that does not finish within `timeoutMs` aborts the registration with an error naming the
 * plugin; later plugins are not registered. The caller reports it as a startup error.
 * Skipping the plugin would leave the app running with a feature silently missing
 * and its renderer calls rejecting, which is harder to diagnose than a startup
 * failure the developer sees on the first run.
 *
 * Registration is atomic per plugin: `handle` only records the handler, and the
 * handlers reach `ipcMain` once the plugin's `register` has settled in time. A plugin
 * that fails or times out therefore leaves nothing registered, and a `register` that
 * resumes after that point gets an error from `handle` instead of registering late.
 * (Its remaining code cannot be cancelled; the failed startup exits the process.)
 */
export async function registerPluginContributions<E extends IpcMainInvokeEventLike>({
  contributions,
  ipcMain,
  guard,
  timeoutMs = PLUGIN_REGISTER_TIMEOUT_MS
}: RegisterPluginsOptions<E>): Promise<void> {
  for (const { id, channels, load } of contributions) {
    const declared = new Set(channels)
    const handlers = new Map<string, DesktopMainHandler>()
    let open = true
    const handle = (channel: string, handler: DesktopMainHandler): void => {
      if (!open) {
        throw new PluginContributionError(
          `Plugin "${id}" called handle("${channel}") after registration ended.`
        )
      }
      if (!declared.has(channel)) {
        throw new PluginContributionError(
          `Plugin "${id}" tried to handle undeclared channel "${channel}". ` +
            'Declare it in the plugin `main.channels` option.'
        )
      }
      if (handlers.has(channel)) {
        throw new PluginContributionError(
          `Plugin "${id}" called handle("${channel}") twice. Each channel takes one handler.`
        )
      }
      handlers.set(channel, handler)
    }
    try {
      await withTimeout(id, timeoutMs, async () => {
        const { default: register } = await load()
        if (typeof register !== 'function') {
          throw new PluginContributionError(
            `Plugin "${id}": the main module must have a default export created with defineDesktopMain.`
          )
        }
        await register({ handle })
      })
      open = false
      for (const [channel, handler] of handlers) {
        ipcMain.handle(channel, (event, ...args) => {
          guard(event)
          return handler(event, ...args)
        })
      }
    } catch (error) {
      if (error instanceof PluginContributionError) throw error
      throw new PluginContributionError(
        `Plugin "${id}" failed to register its main-process handlers: ${messageOf(error)}`,
        { cause: error }
      )
    } finally {
      open = false
    }
  }
}

// Entry point `@nuxtbuilder/kit/main`: types and helpers for a plugin's
// main-process code. It is bundled into the Electron main process, so it must
// stay free of `nuxt` imports and of any dependency on `electron`.

export type { DesktopAppConfig, DesktopMainContribution } from './types'

/**
 * The part of Electron's `IpcMainInvokeEvent` a plugin handler may rely on.
 * Declared structurally so the kit does not depend on `electron`.
 */
export interface IpcMainInvokeEventLike {
  readonly senderFrame?: { readonly url: string } | null
}

export type DesktopMainHandler = (event: IpcMainInvokeEventLike, ...args: unknown[]) => unknown

/** Handed to a plugin's `main` module by the Electron host. */
export interface DesktopMainContext {
  /**
   * Registers an `ipcMain.handle` handler for a channel the plugin declared. The
   * host checks that the channel was declared and that the sender is trusted
   * before calling `handler`.
   */
  handle(channel: string, handler: DesktopMainHandler): void
}

export type DesktopMainRegister = (ctx: DesktopMainContext) => void | Promise<void>

/**
 * Identity helper that types a plugin's main-process module:
 *
 * ```ts
 * export default defineDesktopMain(({ handle }) => {
 *   handle('plugin:hello:ping', () => 'pong')
 * })
 * ```
 */
export function defineDesktopMain(register: DesktopMainRegister): DesktopMainRegister {
  return register
}

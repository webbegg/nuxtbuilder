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

/** A lifecycle hook; the host awaits a returned promise. */
export type DesktopLifecycleHook = () => void | Promise<void>

/** One of the plugin's own items in the host's tray menu. */
export interface DesktopTrayItem {
  label: string
  /** `false` shows the item greyed out; defaults to `true`. */
  enabled?: boolean
  click: () => void
}

/**
 * The plugin's own group of items in the host's tray menu. The group is keyed by the
 * plugin id, so a plugin can only change its own items. The tray exists in background
 * mode only; elsewhere these calls are accepted and nothing is shown.
 */
export interface DesktopTray {
  /** Shows `items` as the plugin's group, replacing the items set before (call it again to update). */
  set(items: readonly DesktopTrayItem[]): void
  /** Removes the plugin's items from the tray. */
  clear(): void
}

/** Handed to a plugin's `main` module by the Electron host. */
export interface DesktopMainContext {
  /**
   * Registers an `ipcMain.handle` handler for a channel the plugin declared. The
   * host checks that the channel was declared and that the sender is trusted
   * before calling `handler`.
   */
  handle(channel: string, handler: DesktopMainHandler): void
  /**
   * Runs `hook` once the host is ready (every plugin registered), whether or not a
   * window is open. Start work there, such as timers. A hook that throws, rejects or
   * does not finish in time fails the startup like a failing registration.
   */
  onStart(hook: DesktopLifecycleHook): void
  /**
   * Runs `hook` when the app quits, within the host's shutdown timeout. Cancel timers
   * and finish in-flight work there. A failure is logged and does not stop the quit.
   */
  onStop(hook: DesktopLifecycleHook): void
  /** Runs `hook` when the system wakes from sleep. A failure is logged. */
  onResume(hook: DesktopLifecycleHook): void
  /** The plugin's own items in the tray menu; usable at any time. */
  tray: DesktopTray
}

/**
 * A plugin's `register`. `handle`, `onStart`, `onStop` and `onResume` may only be called
 * while it runs; `tray` works at any time.
 */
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

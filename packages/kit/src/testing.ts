// Entry point `@nuxtbuilder/kit/testing`: a fake main-process context for a plugin's
// tests. Like `@nuxtbuilder/kit/main`, it depends on neither a test runner nor Electron.

import type {
  DesktopAlertSize,
  DesktopLifecycleHook,
  DesktopMainContext,
  DesktopMainHandler,
  DesktopTrayItem
} from './main'

/** A `DesktopMainContext` that works in memory and records what the plugin did with it. */
export interface FakeDesktopMainContext extends DesktopMainContext {
  /** The handlers `handle` registered, by channel. */
  handlers: Map<string, DesktopMainHandler>
  /** The hooks `onStart`, `onStop` and `onResume` registered, in order. */
  hooks: { start: DesktopLifecycleHook[]; stop: DesktopLifecycleHook[]; resume: DesktopLifecycleHook[] }
  /** The tray items as last set (none once cleared). */
  trayItems: readonly DesktopTrayItem[]
  /**
   * The open alert's route, latest data and the size it was opened with (only when
   * given), or `undefined` when it is closed.
   */
  alert: { route: string; data: unknown; size?: DesktopAlertSize } | undefined
  /** The URLs given to `openExternal`, in order. */
  openedUrls: string[]
  /** What `secrets` holds. */
  secretValues: Map<string, string>
  /** What `storage` holds; values are stored as JSON copies, like the host does. */
  storedValues: Map<string, unknown>
}

/**
 * A fake context for testing a plugin's `register` without Electron:
 *
 * ```ts
 * const ctx = fakeDesktopMainContext({ signIn: async () => ({ accessToken: 'token' }) })
 * await register(ctx)
 * for (const hook of ctx.hooks.start) await hook()
 * const greet = ctx.handlers.get('plugin:hello:greet')
 * ```
 *
 * Every member works in memory and records into the fields above; `signIn` rejects unless
 * given. A member in `overrides` (such as a test runner's mock) replaces the fake's own, which
 * then records nothing.
 */
export function fakeDesktopMainContext<O extends Partial<DesktopMainContext> = object>(
  overrides: O = {} as O
): Omit<FakeDesktopMainContext, keyof O> & O {
  const ctx: FakeDesktopMainContext = {
    handlers: new Map(),
    hooks: { start: [], stop: [], resume: [] },
    trayItems: [],
    alert: undefined,
    openedUrls: [],
    secretValues: new Map(),
    storedValues: new Map(),
    handle: (channel, handler) => void ctx.handlers.set(channel, handler),
    onStart: (hook) => void ctx.hooks.start.push(hook),
    onStop: (hook) => void ctx.hooks.stop.push(hook),
    onResume: (hook) => void ctx.hooks.resume.push(hook),
    tray: {
      set: (items) => void (ctx.trayItems = [...items]),
      clear: () => void (ctx.trayItems = [])
    },
    alerts: {
      open: (route, data, size) =>
        void (ctx.alert = size === undefined ? { route, data } : { route, data, size }),
      update: (data) => void (ctx.alert &&= { ...ctx.alert, data }),
      close: () => void (ctx.alert = undefined)
    },
    openExternal: async (url) => void ctx.openedUrls.push(url),
    signIn: () => Promise.reject(new Error('signIn is not faked: pass one in the overrides.')),
    secrets: {
      get: async (key) => ctx.secretValues.get(key),
      set: async (key, value) => void ctx.secretValues.set(key, value),
      delete: async (key) => void ctx.secretValues.delete(key)
    },
    storage: {
      get: async (key) => copy(ctx.storedValues.get(key)),
      set: async (key, value) => void ctx.storedValues.set(key, copy(value)),
      delete: async (key) => void ctx.storedValues.delete(key)
    }
  }
  return Object.assign(ctx, overrides)
}

const copy = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value))

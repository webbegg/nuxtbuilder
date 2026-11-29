// Entry point `@nuxtbuilder/kit/testing`: a fake main-process context for a plugin's
// tests. Like `@nuxtbuilder/kit/main`, it depends on neither a test runner nor Electron.

import type {
  DesktopAction,
  DesktopAlertOptions,
  DesktopAlertSize,
  DesktopLifecycleHook,
  DesktopMainContext,
  DesktopMainHandler,
  DesktopNotification,
  DesktopTimers,
  DesktopTrayItem
} from './main'
import {
  checkBadgeCount,
  checkDesktopAction,
  checkDesktopNotification,
  checkTrayTitle,
  runDesktopAction
} from './main'

/** A `DesktopMainContext` that works in memory and records what the plugin did with it. */
export interface FakeDesktopMainContext extends DesktopMainContext {
  /** The handlers `handle` registered, by channel. */
  handlers: Map<string, DesktopMainHandler>
  /** The hooks `onStart`, `onStop`, `onResume` and `onClockChange` registered, in order. */
  hooks: {
    start: DesktopLifecycleHook[]
    stop: DesktopLifecycleHook[]
    resume: DesktopLifecycleHook[]
    clockChange: DesktopLifecycleHook[]
  }
  /**
   * The pushes the plugin sent, in order. Each `data` is a structured clone taken when it was
   * pushed, as the host sends it; a push whose data cannot be cloned throws, as on the host.
   */
  pushed: { channel: string; data: unknown }[]
  /** The tray items as last set (none once cleared). */
  trayItems: readonly DesktopTrayItem[]
  /** The tray title as last set; `''` when none was set or it was taken off. */
  trayTitle: string
  /**
   * The open alert's route, latest data and the options it was opened with, or
   * `undefined` when it is closed: `size` holds the width and height (when options were
   * given and are not only `fullscreen`), `fullscreen` the mode (only when given).
   */
  alert:
    | { route: string; data: unknown; size?: DesktopAlertSize; fullscreen?: boolean }
    | undefined
  /** The plugin's count on the app icon as last set; 0 until set and once cleared. */
  badgeCount: number
  /** The URLs given to `openExternal`, in order. */
  openedUrls: string[]
  /** The notifications `notify` showed, in order; none while `notificationsEnabled` is `false`. */
  notifications: DesktopNotification[]
  /** Whether `notify` shows anything, as the user's Settings switch; `true` unless set. */
  notificationsEnabled: boolean
  /** What `secrets` holds. */
  secretValues: Map<string, string>
  /** What `storage` holds; values are stored as JSON copies, like the host does. */
  storedValues: Map<string, unknown>
  /**
   * The answers `pickFolder` gives, in order: each call takes the first one, `undefined`
   * standing for a cancel. Once it is empty, `pickFolder` resolves with `undefined`, as when
   * the user cancels. Push the folders a test expects the user to choose.
   */
  folderPicks: (string | undefined)[]
  /** The actions `addAction` added, by name. */
  actions: Map<string, DesktopAction>
  /**
   * Runs the added action `name` with `input` checked against its schema, as the host's
   * `assistant.runAction` does; rejects for an unknown name or a refused input.
   */
  runAction(name: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown>
}

/** What `fakeDesktopMainContext` starts from, besides the members it replaces. */
export interface FakeDesktopMainContextOptions {
  /**
   * What `secrets` holds. Give the same map to two contexts to share the data, as two
   * instances of a plugin would across a restart. Defaults to a new, empty map.
   */
  secretValues?: Map<string, string>
  /** What `storage` holds, shared like `secretValues`. Defaults to a new, empty map. */
  storedValues?: Map<string, unknown>
  /**
   * Wraps each `secrets` and `storage` method, such as a test runner's `vi.fn` or `jest.fn`,
   * so a test can count, inspect and replace their calls while they keep working on the maps.
   * Called with the fake's own method; the context calls what it returns instead.
   */
  spy?: FakeSpy
  /**
   * A fake clock whose `clockChanged` runs this context's `onClockChange` hooks, as the host
   * does when the wall clock or the time zone changes.
   */
  clock?: FakeClock
  /** The plugin id `addAction` checks action ids with; `plugin` when left out. */
  pluginId?: string
}

/** A function wrapper such as `vi.fn` or `jest.fn`: returns a function to call instead. */
export type FakeSpy = (implementation: (...args: never[]) => unknown) => (...args: never[]) => unknown

/** What the fake keeps of `alerts.open`, in `FakeDesktopMainContext.alert`'s shape. */
function recordAlert(
  route: string,
  data: unknown,
  options: DesktopAlertOptions | undefined
): FakeDesktopMainContext['alert'] {
  if (options === undefined) return { route, data }
  const { fullscreen, ...size } = options
  if (fullscreen === undefined) return { route, data, size }
  return Object.keys(size).length > 0 ? { route, data, size, fullscreen } : { route, data, fullscreen }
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
 * given, `pickFolder` answers from `folderPicks`, `dataDirectory` is a path that does not
 * exist unless given (`fakeDesktopMainContext({ dataDirectory: tmp })`), `devSeed` is `false` unless given, and the plugin options (`ctx.options`) are `{}`
 * unless given (`fakeDesktopMainContext({ options: { ... } })`). A member in `overrides` (such
 * as a test runner's mock) replaces the fake's own, which then records nothing. `options` (the
 * second argument) gives `secrets` and `storage` shared backing maps and a spy for their calls,
 * and a fake clock that runs the clock-change hooks:
 *
 * ```ts
 * const clock = fakeClock(Date.UTC(2026, 0, 1))
 * const storedValues = new Map<string, unknown>()
 * const ctx = fakeDesktopMainContext({}, { storedValues, spy: vi.fn, clock })
 * vi.mocked(ctx.storage.set).mockRejectedValueOnce(new Error('read-only disk'))
 * ```
 */
export function fakeDesktopMainContext<O extends Partial<DesktopMainContext> = object>(
  overrides: O = {} as O,
  options: FakeDesktopMainContextOptions = {}
): Omit<FakeDesktopMainContext, keyof O> & O {
  const spy = <F extends (...args: never[]) => unknown>(method: F): F =>
    options.spy ? (options.spy(method) as F) : method
  const ctx: FakeDesktopMainContext = {
    handlers: new Map(),
    hooks: { start: [], stop: [], resume: [], clockChange: [] },
    pushed: [],
    trayItems: [],
    trayTitle: '',
    alert: undefined,
    badgeCount: 0,
    openedUrls: [],
    notifications: [],
    notificationsEnabled: true,
    secretValues: options.secretValues ?? new Map(),
    storedValues: options.storedValues ?? new Map(),
    folderPicks: [],
    actions: new Map(),
    addAction: (action) => {
      checkDesktopAction(options.pluginId ?? 'plugin', action)
      if (ctx.actions.has(action.name)) {
        throw new Error(`Plugin "${options.pluginId ?? 'plugin'}" added the action "${action.name}" twice.`)
      }
      ctx.actions.set(action.name, action)
    },
    runAction: (name, input, { signal } = {}) => {
      const action = ctx.actions.get(name)
      if (!action) return Promise.reject(new Error(`The plugin added no action "${name}".`))
      return runDesktopAction(action, input, name, signal)
    },
    handle: (channel, handler) => void ctx.handlers.set(channel, handler),
    push: (channel, data) => void ctx.pushed.push({ channel, data: structuredClone(data) }),
    onStart: (hook) => void ctx.hooks.start.push(hook),
    onStop: (hook) => void ctx.hooks.stop.push(hook),
    onResume: (hook) => void ctx.hooks.resume.push(hook),
    onClockChange: (hook) => {
      ctx.hooks.clockChange.push(hook)
      options.clock?.onClockChange(hook)
    },
    tray: {
      set: (items) => void (ctx.trayItems = [...items]),
      clear: () => void (ctx.trayItems = []),
      setTitle: (title) => {
        checkTrayTitle(title)
        ctx.trayTitle = title
      }
    },
    alerts: {
      open: (route, data, options) => void (ctx.alert = recordAlert(route, data, options)),
      update: (data) => void (ctx.alert &&= { ...ctx.alert, data }),
      close: () => void (ctx.alert = undefined)
    },
    badge: {
      set: (count) => {
        checkBadgeCount(count)
        ctx.badgeCount = count
      },
      clear: () => void (ctx.badgeCount = 0)
    },
    notify: (notification) => {
      checkDesktopNotification(notification)
      if (!ctx.notificationsEnabled) return false
      ctx.notifications.push(notification)
      return true
    },
    openExternal: async (url) => void ctx.openedUrls.push(url),
    signIn: () => Promise.reject(new Error('signIn is not faked: pass one in the overrides.')),
    secrets: {
      get: spy(async (key: string) => ctx.secretValues.get(key)),
      set: spy(async (key: string, value: string) => void ctx.secretValues.set(key, value)),
      delete: spy(async (key: string) => void ctx.secretValues.delete(key))
    },
    storage: {
      get: spy(async (key: string) => copy(ctx.storedValues.get(key))),
      set: spy(async (key: string, value: unknown) => void ctx.storedValues.set(key, copy(value))),
      delete: spy(async (key: string) => void ctx.storedValues.delete(key))
    },
    // A path only: the fake creates no folder. Pass a real one (such as a temporary folder)
    // in the overrides to let the plugin write files there.
    dataDirectory: '/nonexistent/nuxtbuilder-plugin-data',
    pickFolder: async () => ctx.folderPicks.shift(),
    devSeed: false,
    options: {}
  }
  return Object.assign(ctx, overrides)
}

const copy = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value))

/**
 * A fake clock for the timer seam. `now` is the wall clock; timers run on a separate
 * monotonic clock, like Node's: `advance` lets time pass while awake (both clocks move and
 * due timers fire in order, each with the clocks at its own time), `sleep` moves only the
 * wall clock (timers do not run during sleep), and `setWall` changes the wall clock as a
 * user or network time would. `clockChanged` then reports the change, as the host does:
 * it runs the `onClockChange` hooks of every fake context given this clock.
 */
export interface FakeClock {
  /** The wall clock, in milliseconds since the epoch; use it as the plugin's `Date.now`. */
  now(): number
  /** The monotonic clock: the awake time passed since the clock was made. */
  monotonicNow(): number
  /** Timers on the monotonic clock; any delay is accepted, as with `nodeTimers`. */
  timers: DesktopTimers
  /** Lets `ms` of awake time pass, firing due timers in order and letting their promises settle. */
  advance(ms: number): Promise<void>
  /** Lets awake time pass until the wall clock reads `at`. */
  advanceTo(at: number): Promise<void>
  /** Sleeps for `ms`: the wall clock moves, the monotonic clock and the timers do not. */
  sleep(ms: number): void
  /** Sets the wall clock to `at` without reporting it; call `clockChanged` to report it. */
  setWall(at: number): void
  /** Runs every clock-change hook registered through the fake contexts, awaiting each. */
  clockChanged(): Promise<void>
  /** Adds a hook for `clockChanged`; the fake context given this clock calls it. */
  onClockChange(hook: DesktopLifecycleHook): void
  /** How many timers are set and not yet fired or cleared. */
  pendingTimers(): number
}

/** A `FakeClock` whose wall clock starts at `start` (milliseconds since the epoch). */
export function fakeClock(start = 0): FakeClock {
  let wall = start
  let monotonic = 0
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  const hooks: DesktopLifecycleHook[] = []
  // Due timers in order of their time, then of when they were set.
  const nextTimer = (until: number) =>
    [...timers.entries()]
      .filter(([, timer]) => timer.at <= until)
      .sort(([idA, a], [idB, b]) => a.at - b.at || idA - idB)[0]
  const clock: FakeClock = {
    now: () => wall,
    monotonicNow: () => monotonic,
    timers: {
      setTimeout: (fn, ms) => {
        const id = nextId++
        timers.set(id, { at: monotonic + Math.max(0, ms), fn })
        return id
      },
      clearTimeout: (id) => void timers.delete(id as number)
    },
    async advance(ms) {
      const until = monotonic + ms
      for (let entry = nextTimer(until); entry; entry = nextTimer(until)) {
        const [id, timer] = entry
        wall += timer.at - monotonic
        monotonic = timer.at
        timers.delete(id)
        timer.fn()
        await flush()
      }
      wall += until - monotonic
      monotonic = until
      await flush()
    },
    advanceTo: (at) => clock.advance(at - wall),
    sleep(ms) {
      wall += ms
    },
    setWall(at) {
      wall = at
    },
    async clockChanged() {
      for (const hook of [...hooks]) await hook()
      await flush()
    },
    onClockChange: (hook) => void hooks.push(hook),
    pendingTimers: () => timers.size
  }
  return clock
}

/** Lets pending promise callbacks (such as storage writes) run. */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

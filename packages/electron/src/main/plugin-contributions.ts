import type {
  DesktopAction,
  DesktopActionInfo,
  DesktopCommandInfo,
  DesktopAlerts,
  DesktopAppPage,
  DesktopAssistant,
  DesktopLifecycleHook,
  DesktopMainContext,
  DesktopMainHandler,
  DesktopMainRegister,
  DesktopPluginOptionValues,
  DesktopSecrets,
  DesktopStorage,
  DesktopTrayItem,
  IpcMainInvokeEventLike
} from '@nuxtbuilder/kit/main'
import {
  actionId,
  checkBadgeCount,
  checkDesktopAction,
  checkDesktopNotification,
  checkTrayTitle,
  errorMessage,
  runDesktopAction
} from '@nuxtbuilder/kit/main'
import { assistantLinkOf, type DeepLink } from './deep-link'
import type { HostNotification } from './notifications'
import { withTimeout } from './timeout'
import type { TrayMenuGroup } from './tray-menu'

/** One entry of the generated `main-contributions.mjs` manifest. */
export interface PluginContribution {
  /** Plugin id; names the plugin in error messages. */
  id: string
  /** The only channels this plugin may handle. */
  channels: readonly string[]
  /** The plugin's options from the app's build, handed to it as `ctx.options`; none when absent. */
  options?: DesktopPluginOptionValues
  /**
   * Loads the plugin's main-process module (a dynamic `import()` in the generated
   * manifest). Lazy on purpose: evaluating the module can throw, and that must be
   * handled per plugin like a failing `register`, not crash the bundle on load.
   */
  load: () => Promise<{ default: DesktopMainRegister }>
}

/** How long a plugin may take to load and register, or to run its start hooks, before startup fails. */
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
  /** Time allowed per plugin to load its module and finish `register`, and to run its start hooks. */
  timeoutMs?: number
  /** Where failing stop, resume and clock-change hooks, and tray clicks that throw, are reported. */
  log?: Pick<Console, 'error'>
  /**
   * The host services of plugin `pluginId`, called once per plugin before its `register`.
   * A service it leaves out fails every call as not available in this host.
   */
  servicesFor?: (pluginId: string) => Partial<PluginServices>
  /**
   * The plugin that fills the assistant panel, and what the host gives it besides the actions
   * (`ctx.assistant`, ADR 0009); left out when the app has no panel, so no plugin gets one.
   */
  assistant?: AssistantHost
}

/** What the host knows of the assistant panel, for `ctx.assistant`. */
export interface AssistantHost {
  /** The plugin that fills the panel: the only one that gets `ctx.assistant`. */
  pluginId: string
  /** The app's nav items. */
  pages: readonly DesktopAppPage[]
  /** The ids of the Settings sections. */
  settingsSections: readonly string[]
  /** Shows a checked link in the main window, as a deep link; `false` when there is no main window. */
  open: (link: DeepLink) => boolean
  /** The commands the main window's page offers now (ADR 0010). */
  commands: () => readonly DesktopCommandInfo[]
  /** Asks the main window's page to run a command, and waits for its answer. */
  runCommand: (id: string, options?: { signal?: AbortSignal }) => Promise<void>
}

/** What the host provides a plugin beyond its handlers, hooks and tray. */
export interface PluginServices {
  /** The plugin's own alert window (see `createAlertWindows`). */
  alerts: DesktopAlerts
  /**
   * Sends a push to the windows that show the plugin's own pages, and to the main window on
   * any page when the plugin fills the assistant panel (see `createPluginPush`).
   * Only channels the plugin declared reach it.
   */
  push: DesktopMainContext['push']
  /**
   * Shows an OS notification (see `createNotifications`); `false` when the user turned
   * notifications off or the system cannot show them. Only checked notifications reach it,
   * with a click handler that logs its own failures.
   */
  notify: (notification: HostNotification) => boolean
  /** Opens a URL in the system browser (Electron's `shell.openExternal`); only http(s) URLs reach it. */
  openExternal: (url: string) => Promise<void>
  /** The host's system-browser sign-in. */
  signIn: DesktopMainContext['signIn']
  /** The plugin's namespace of the host's encrypted secret store. */
  secrets: DesktopSecrets
  /** The plugin's namespace of the host's plain JSON storage. */
  storage: DesktopStorage
  /** Whether the plugin gets its development seed (see `devSeedFor`); `false` when left out. */
  devSeed: boolean
  /**
   * Creates the plugin's own data directory when it does not exist and resolves with its path
   * (see `createPluginDataDirectories`); awaited before the plugin's `register`.
   */
  dataDirectory: () => Promise<string>
  /** The host's folder picker (see `createFolderPicker`). */
  pickFolder: DesktopMainContext['pickFolder']
}

/** The registered plugins, as the host drives them after registration. */
export interface RegisteredPlugins {
  /**
   * Runs every plugin's start hooks in manifest order, awaiting each one. Fails fast:
   * the first hook that throws, rejects or does not finish within the timeout rejects
   * with an error naming the plugin, and later plugins do not start.
   */
  start(): Promise<void>
  /**
   * Runs the stop hooks of every plugin whose start ran (including one whose start
   * failed), concurrently. Never rejects: a failing hook is logged.
   */
  stop(): Promise<void>
  /** Runs every resume hook, concurrently. Never rejects: a failing hook is logged. */
  resume(): Promise<void>
  /** Runs every clock-change hook, concurrently. Never rejects: a failing hook is logged. */
  clockChange(): Promise<void>
  /** Each plugin's tray items, one group per plugin that has items, in manifest order. */
  trayGroups(): TrayMenuGroup[]
  /** Calls `listener` whenever a plugin sets or clears its tray items. */
  onTrayChange(listener: () => void): void
  /** Every plugin's tray title, trimmed, in manifest order, joined with ` · `; blank ones are left out. */
  trayTitle(): string
  /** Calls `listener` whenever a plugin sets its tray title. */
  onTrayTitleChange(listener: () => void): void
  /** The total of every plugin's badge count, for the app icon; 0 when none set one. */
  badgeCount(): number
  /** Calls `listener` whenever a plugin sets or clears its badge count. */
  onBadgeChange(listener: () => void): void
}

/** What the host keeps per registered plugin. */
interface PluginState {
  id: string
  start: DesktopLifecycleHook[]
  stop: DesktopLifecycleHook[]
  resume: DesktopLifecycleHook[]
  clockChange: DesktopLifecycleHook[]
  tray: TrayMenuGroup['items']
  trayTitle: string
  badge: number
  /** The plugin's actions, by name; listed once its registration has succeeded. */
  actions: Map<string, DesktopAction>
}

/** A plugin broke the registration contract; the message already names the plugin. */
class PluginContributionError extends Error {
  override name = 'PluginContributionError'
}

/**
 * Loads every plugin's main module, calls its `register(ctx)` in manifest order and
 * awaits each one. Resolves with the registered plugins, whose lifecycle hooks and tray
 * items the host drives from then on (see `RegisteredPlugins`).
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
 * `onStart`, `onStop`, `onResume` and `onClockChange` follow the same rule as `handle`; `tray` and
 * `alerts`, `secrets` and `storage` are bound to the plugin's own id and work at any time,
 * so a plugin cannot change another plugin's items or alert, or read its secrets or
 * stored values. `push` also works at any time, only on the plugin's declared channels,
 * and reaches only the plugin's own pages. `signIn`
 * and `openExternal` also work at any time; `openExternal` only opens http(s) URLs.
 * `dataDirectory` is the plugin's own folder, created before its `register` runs (a failure
 * to create it fails the registration like a failing `register`); `pickFolder` works at any
 * time.
 *
 * `addAction` follows the same rule as `handle`: a plugin's actions join the registry once its
 * `register` has settled in time. Only the plugin `assistant` names gets `ctx.assistant`, which
 * lists and runs every registered plugin's actions and opens pages (ADR 0009).
 */
export async function registerPluginContributions<E extends IpcMainInvokeEventLike>({
  contributions,
  ipcMain,
  guard,
  timeoutMs = PLUGIN_REGISTER_TIMEOUT_MS,
  log = console,
  servicesFor = () => ({}),
  assistant: assistantHost
}: RegisterPluginsOptions<E>): Promise<RegisteredPlugins> {
  const plugins: PluginState[] = []
  const trayListeners: (() => void)[] = []
  const trayChanged = (): void => trayListeners.forEach((listener) => listener())
  const titleListeners: (() => void)[] = []
  const titleChanged = (): void => titleListeners.forEach((listener) => listener())
  const badgeListeners: (() => void)[] = []
  const badgeChanged = (): void => badgeListeners.forEach((listener) => listener())

  // Every registered plugin's actions, by id: only plugins whose registration succeeded.
  const actions = new Map<string, { pluginId: string; action: DesktopAction }>()
  const assistant: DesktopAssistant | undefined = assistantHost && {
    actions: () =>
      [...actions.entries()].map(([id, { pluginId, action }]): DesktopActionInfo => ({
        id,
        pluginId,
        name: action.name,
        ...(action.title !== undefined && { title: action.title }),
        description: action.description,
        readOnly: action.readOnly === true,
        input: action.input
      })),
    runAction: async (id, input, { signal } = {}) => {
      const entry = actions.get(id)
      if (!entry) throw new Error(`The app has no action ${JSON.stringify(id)}.`)
      return runDesktopAction(entry.action, input, id, signal)
    },
    commands: () => assistantHost.commands(),
    runCommand: (id, options) => assistantHost.runCommand(id, options),
    pages: Object.freeze(assistantHost.pages.map((page) => Object.freeze({ ...page }))),
    settingsSections: Object.freeze([...assistantHost.settingsSections]),
    open: (link) => {
      const checked = assistantLinkOf(link)
      return checked !== undefined && assistantHost.open(checked)
    }
  }

  for (const { id, channels, options = {}, load } of contributions) {
    const state: PluginState = {
      id,
      start: [],
      stop: [],
      resume: [],
      clockChange: [],
      tray: [],
      trayTitle: '',
      badge: 0,
      actions: new Map()
    }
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
    const addAction = (added: DesktopAction): void => {
      // A frozen copy, taken first and the only one checked and kept: the plugin cannot change an
      // action once added, such as its `readOnly`, nor pass the check with a getter and then change.
      const action: unknown =
        typeof added === 'object' && added !== null ? Object.freeze({ ...added }) : added
      const name = (action as { name?: unknown } | null)?.name
      if (!open) {
        throw new PluginContributionError(
          `Plugin "${id}" called addAction(${JSON.stringify(name)}) after registration ended.`
        )
      }
      try {
        checkDesktopAction(id, action)
      } catch (error) {
        throw new PluginContributionError(errorMessage(error))
      }
      if (state.actions.has(action.name)) {
        throw new PluginContributionError(`Plugin "${id}" added the action "${action.name}" twice.`)
      }
      // The schema as read now, frozen: `assistant.actions()` hands it to the panel's plugin, which
      // must not be able to swap the `safeParse` that `runAction` checks input with, nor a field of
      // the shape that Zod checks with (it gets a frozen copy; the field schemas stay shared).
      const { shape, safeParse } = action.input
      const input = Object.freeze({
        shape: Object.freeze({ ...shape }),
        safeParse: safeParse.bind(action.input)
      })
      state.actions.set(action.name, Object.freeze({ ...action, input }))
    }
    const hook =
      (name: 'onStart' | 'onStop' | 'onResume' | 'onClockChange', into: DesktopLifecycleHook[]) =>
      (fn: DesktopLifecycleHook): void => {
        if (!open) {
          throw new PluginContributionError(
            `Plugin "${id}" called ${name}() after registration ended.`
          )
        }
        into.push(fn)
      }
    const services = servicesFor(id)
    const openExternal = services.openExternal ?? unavailableOpenExternal
    const signIn = services.signIn ?? signInUnavailable
    const push = services.push ?? unavailablePush(id)
    const pickFolder = services.pickFolder ?? pickFolderUnavailable
    // A host without notifications shows none, as when the user turned them off.
    const notify = services.notify ?? (() => false)
    // Set once the host has created the directory, before `register` runs.
    let dataDirectory: string | undefined
    const ctx: DesktopMainContext = {
      handle,
      push: (channel, data) => {
        if (!declared.has(channel)) {
          throw new PluginContributionError(
            `Plugin "${id}" tried to push on undeclared channel "${channel}". ` +
              'Declare it in the plugin `main.channels` option.'
          )
        }
        push(channel, data)
      },
      onStart: hook('onStart', state.start),
      onStop: hook('onStop', state.stop),
      onResume: hook('onResume', state.resume),
      onClockChange: hook('onClockChange', state.clockChange),
      tray: {
        set: (items) => {
          state.tray = items.map((item) =>
            toTrayItem(item, (error) =>
              log.error(`[plugins] "${id}" failed to handle a tray click`, error)
            )
          )
          trayChanged()
        },
        clear: () => {
          state.tray = []
          trayChanged()
        },
        setTitle: (title) => {
          try {
            checkTrayTitle(title)
          } catch (error) {
            throw new PluginContributionError(`Plugin "${id}": ${errorMessage(error)}`)
          }
          state.trayTitle = title
          titleChanged()
        }
      },
      alerts: services.alerts ?? unavailableAlerts(id),
      badge: {
        set: (count) => {
          try {
            checkBadgeCount(count)
          } catch (error) {
            throw new PluginContributionError(`Plugin "${id}": ${errorMessage(error)}`)
          }
          state.badge = count
          badgeChanged()
        },
        clear: () => {
          state.badge = 0
          badgeChanged()
        }
      },
      notify: (notification) => {
        try {
          checkDesktopNotification(notification)
        } catch (error) {
          throw new PluginContributionError(`Plugin "${id}": ${errorMessage(error)}`)
        }
        const { title, body, onClick } = notification
        return notify({
          title,
          body,
          onClick:
            onClick &&
            (() => {
              Promise.resolve()
                .then(onClick)
                .catch((error: unknown) =>
                  log.error(`[plugins] "${id}" failed to handle a notification click`, error)
                )
            })
        })
      },
      openExternal: async (url) => {
        if (!isWebUrl(url)) {
          throw new PluginContributionError(
            `Plugin "${id}": openExternal only opens http(s) URLs, got ${JSON.stringify(url)}.`
          )
        }
        await openExternal(url)
      },
      signIn: (provider, options) => signIn(provider, options),
      secrets: services.secrets ?? secretsUnavailable(),
      storage: services.storage ?? storageUnavailable(),
      devSeed: services.devSeed ?? false,
      get dataDirectory() {
        if (dataDirectory === undefined) {
          throw new PluginContributionError(
            `Plugin "${id}": the plugin data directory is not available in this host.`
          )
        }
        return dataDirectory
      },
      pickFolder: (options) => pickFolder(options),
      options,
      addAction,
      assistant: assistantHost?.pluginId === id ? assistant : undefined
    }
    try {
      await withTimeout(
        (async () => {
          if (services.dataDirectory) dataDirectory = await services.dataDirectory()
          const { default: register } = await load()
          if (typeof register !== 'function') {
            throw new PluginContributionError(
              `Plugin "${id}": the main module must have a default export created with defineDesktopMain.`
            )
          }
          await register(ctx)
        })(),
        timeoutMs,
        () =>
          new PluginContributionError(
            `Plugin "${id}" did not finish registering within ${timeoutMs}ms`
          )
      )
      open = false
      plugins.push(state)
      for (const [name, action] of state.actions)
        actions.set(actionId(id, name), { pluginId: id, action })
      for (const [channel, handler] of handlers) {
        ipcMain.handle(channel, (event, ...args) => {
          guard(event)
          return handler(event, ...args)
        })
      }
    } catch (error) {
      if (error instanceof PluginContributionError) throw error
      throw new PluginContributionError(
        `Plugin "${id}" failed to register its main-process handlers: ${errorMessage(error)}`,
        { cause: error }
      )
    } finally {
      open = false
    }
  }

  // Plugins whose start ran (or was attempted), so only those are stopped.
  const started: PluginState[] = []
  const settleAll = async (
    of: readonly PluginState[],
    hooks: (plugin: PluginState) => DesktopLifecycleHook[],
    action: string
  ): Promise<void> => {
    await Promise.all(
      of.flatMap((plugin) =>
        hooks(plugin).map(async (fn) => {
          try {
            await fn()
          } catch (error) {
            log.error(`[plugins] "${plugin.id}" failed to ${action}`, error)
          }
        })
      )
    )
  }

  return {
    async start() {
      for (const plugin of plugins) {
        started.push(plugin)
        try {
          await withTimeout(
            (async () => {
              for (const fn of plugin.start) await fn()
            })(),
            timeoutMs,
            () =>
              new PluginContributionError(
                `Plugin "${plugin.id}" did not finish starting within ${timeoutMs}ms`
              )
          )
        } catch (error) {
          if (error instanceof PluginContributionError) throw error
          throw new PluginContributionError(
            `Plugin "${plugin.id}" failed to start: ${errorMessage(error)}`,
            { cause: error }
          )
        }
      }
    },
    stop: () => settleAll(started, (plugin) => plugin.stop, 'stop'),
    resume: () => settleAll(plugins, (plugin) => plugin.resume, 'resume'),
    clockChange: () => settleAll(plugins, (plugin) => plugin.clockChange, 'handle a clock change'),
    trayGroups: () =>
      plugins
        .filter((plugin) => plugin.tray.length > 0)
        .map((plugin) => ({ id: plugin.id, items: [...plugin.tray] })),
    onTrayChange(listener) {
      trayListeners.push(listener)
    },
    trayTitle: () =>
      plugins
        .map((plugin) => plugin.trayTitle.trim())
        .filter((title) => title !== '')
        .join(' · '),
    onTrayTitleChange(listener) {
      titleListeners.push(listener)
    },
    // Only registered plugins count: a plugin whose registration failed shows nothing.
    badgeCount: () => plugins.reduce((total, plugin) => total + plugin.badge, 0),
    onBadgeChange(listener) {
      badgeListeners.push(listener)
    }
  }
}

/** Whether `url` is an absolute `http:` or `https:` URL, the only ones `openExternal` opens. */
function isWebUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** For hosts without alert windows (the default): every call fails, naming the plugin. */
function unavailableAlerts(id: string): DesktopAlerts {
  const fail = (): never => {
    throw new PluginContributionError(
      `Plugin "${id}": alert windows are not available in this host.`
    )
  }
  return { open: fail, update: fail, close: fail }
}

/** For hosts without a push channel: every push fails, naming the plugin. */
function unavailablePush(id: string): DesktopMainContext['push'] {
  return () => {
    throw new PluginContributionError(
      `Plugin "${id}": the push channel is not available in this host.`
    )
  }
}

async function unavailableOpenExternal(): Promise<void> {
  throw new Error('openExternal is not available in this host.')
}

const signInUnavailable = (): Promise<never> =>
  Promise.reject(new Error('Sign-in is not available in this host.'))

const secretsUnavailable = (): DesktopSecrets => {
  const unavailable = (): Promise<never> =>
    Promise.reject(new Error('The secret store is not available in this host.'))
  return { get: unavailable, set: unavailable, delete: unavailable }
}

const pickFolderUnavailable = (): Promise<never> =>
  Promise.reject(new Error('The folder picker is not available in this host.'))

const storageUnavailable = (): DesktopStorage => {
  const unavailable = (): Promise<never> =>
    Promise.reject(new Error('Plugin storage is not available in this host.'))
  return { get: unavailable, set: unavailable, delete: unavailable }
}

/**
 * Copies a plugin's item into the host's menu shape, so later mutations do not leak in. A click
 * callback that throws goes to `onError` instead of escaping into Electron's menu handling.
 */
function toTrayItem(
  { label, enabled, click }: DesktopTrayItem,
  onError: (error: unknown) => void
): TrayMenuGroup['items'][number] {
  const safeClick = (): void => {
    try {
      click()
    } catch (error) {
      onError(error)
    }
  }
  return enabled === undefined
    ? { type: 'normal', label, click: safeClick }
    : { type: 'normal', label, enabled, click: safeClick }
}

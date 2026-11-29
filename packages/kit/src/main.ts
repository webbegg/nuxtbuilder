// Entry point `@nuxtbuilder/kit/main`: types and helpers for a plugin's
// main-process code. It is bundled into the Electron main process, so it must
// stay free of `nuxt` imports and of any dependency on `electron`.

import type { DesktopAction, DesktopAssistant } from './action'
import type { DesktopPluginOptionValues } from './types'

export type { DesktopAppConfig, DesktopMainContribution, DesktopPluginOptionValues } from './types'
export { isPluginId } from './namespace'
export {
  checkProtocolScheme,
  checkTrayConfig,
  checkUpdatesConfig,
  errorMessage,
  TRAY_POPOVER_BOUNDS,
  TRAY_POPOVER_SIZE,
  isPluginPagePath,
  pluginPagePrefix,
  type OAuthAccount,
  type OAuthIdentity
} from './shared'
export {
  createOAuthSession,
  OAuthTransientError,
  type OAuthClient,
  type OAuthProvider,
  type OAuthSession,
  type OAuthSessionContext,
  type OAuthSessionOptions
} from './oauth-session'
export {
  actionId,
  checkDesktopAction,
  defineAction,
  inputProblem,
  MAX_ACTION_ID_LENGTH,
  runDesktopAction,
  type DesktopAction,
  type DesktopActionInfo,
  type DesktopActionInput,
  type DesktopActionParse,
  type DesktopActionRun,
  type DesktopAppPage,
  type DesktopAssistant,
  type DesktopCommandInfo,
  type DesktopOpenLink
} from './action'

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
  /**
   * Shows `title` beside the tray icon, in the macOS menu bar (other systems show none), such
   * as a countdown; `''` takes it off. One title per plugin, replacing the one set before; the
   * menu bar shows every plugin's title, in manifest order, joined with ` · `. Digits keep one
   * width, so a countdown does not shift the icons beside it. `checkTrayTitle` is the check:
   * anything but one line of at most `TRAY_TITLE_MAX_LENGTH` characters throws.
   */
  setTitle(title: string): void
}

/** The longest title a plugin can show beside the tray icon; the menu bar has little room. */
export const TRAY_TITLE_MAX_LENGTH = 40

/**
 * Throws unless `value` is a title `DesktopTray.setTitle` accepts: a string of one line, with no
 * control characters or bidi overrides, at most `TRAY_TITLE_MAX_LENGTH` characters. The host and `fakeDesktopMainContext` both check with it.
 */
export function checkTrayTitle(value: unknown): asserts value is string {
  if (typeof value !== 'string') {
    throw new TypeError(`Tray title must be a string, got ${JSON.stringify(value) ?? String(value)}.`)
  }
  // Control characters (line breaks, tabs, ANSI escapes), line and paragraph separators, and
  // bidi overrides, which could make the menu bar show text in another order than it was set.
  if (/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value)) {
    throw new TypeError('Tray title must be one line of text, with no control characters.')
  }
  if ([...value].length > TRAY_TITLE_MAX_LENGTH) {
    throw new TypeError(`Tray title must be at most ${TRAY_TITLE_MAX_LENGTH} characters.`)
  }
}

/** The plugin's one tray group split into parts, from `createTrayParts`. */
export interface DesktopTrayParts {
  /** Adds a part after the ones created before; its `set` and `clear` change only its own items. */
  part(): DesktopTray
}

/**
 * Splits the plugin's one tray group into parts that each set or clear their own items,
 * such as a sign-in item and a status line kept by different parts of the plugin. The
 * group shows every part's items in the order the parts were created, and is cleared
 * when no part has items.
 */
export function createTrayParts(tray: DesktopTray): DesktopTrayParts {
  const parts: DesktopTrayItem[][] = []
  const show = (): void => {
    const items = parts.flat()
    if (items.length === 0) tray.clear()
    else tray.set(items)
  }
  return {
    part() {
      const index = parts.push([]) - 1
      return {
        set(items) {
          parts[index] = [...items]
          show()
        },
        clear() {
          parts[index] = []
          show()
        },
        // The plugin has one title: every part sets that same one.
        setTitle: (title) => tray.setTitle(title)
      }
    }
  }
}

/**
 * The plugin's own alert window: frameless, above every window (full-screen apps
 * included), on every workspace, on the display under the cursor, shown without taking
 * keyboard focus. Each plugin has at most one; it loads a route of the app, so its page
 * can only call the plugin's declared channels, like any other page.
 *
 * `data` must survive structured cloning (plain objects, arrays, strings, numbers...).
 * The page receives the data of `open` and of every later `update` through
 * `window.desktop.onAlertData`, including the data sent before it subscribed: the host
 * sends the latest data once the page has loaded, and a late subscriber gets it right
 * away. The page may also read its data through one of the plugin's own channels (core:
 * `useAlertData` does both).
 */
export interface DesktopAlerts {
  /**
   * Shows the alert on `route` (an app path such as `/my-plugin/alert`) with `data`.
   * When the plugin's alert is already open it is reused: it navigates if `route`
   * changed and receives `data`. Throws for a route that is not an app path or that is
   * outside the plugin's own pages (`/<id>` and below).
   *
   * `options` apply when the alert opens (an open alert keeps its mode and size).
   * `width` and `height` set the window's size in pixels: each left out takes the
   * default, 420 × 360; the host keeps it within 280–960 wide and 160–800 high.
   * `fullscreen: true` covers the whole display under the cursor instead (the macOS menu
   * bar included) with a transparent window over a native blur of the desktop (macOS
   * vibrancy, Windows acrylic; none on Linux), so the page paints its own translucent
   * background. Throws for a dimension that is not a finite number, for a `fullscreen`
   * that is not a boolean and for a width or height given with `fullscreen: true`.
   */
  open(route: string, data: unknown, options?: DesktopAlertOptions): void
  /** Sends new `data` to the open alert page; does nothing when no alert is open. */
  update(data: unknown): void
  /** Closes the alert; does nothing when none is open. */
  close(): void
}

/** An OS notification a plugin shows with `notify`. */
export interface DesktopNotification {
  /** The notification's title; a non-empty string. */
  title: string
  /** The text under the title. */
  body?: string
  /**
   * Runs in the main process when the user clicks the notification, such as opening what it
   * is about with `openExternal`. A failure is logged.
   */
  onClick?: () => void | Promise<void>
}

/**
 * Throws unless `value` is a notification `notify` accepts: an object with a non-empty
 * `title`, an optional string `body` and an optional function `onClick`. The host and
 * `fakeDesktopMainContext` both check with it.
 */
export function checkDesktopNotification(value: unknown): asserts value is DesktopNotification {
  if (typeof value !== 'object' || value === null) throw new TypeError('Notification must be an object')
  const { title, body, onClick } = value as Record<string, unknown>
  if (typeof title !== 'string' || title.trim() === '') {
    throw new TypeError('Notification title must be a non-empty string')
  }
  if (body !== undefined && typeof body !== 'string') throw new TypeError('Notification body must be a string')
  if (onClick !== undefined && typeof onClick !== 'function') {
    throw new TypeError('Notification onClick must be a function')
  }
}

/**
 * A plugin's count on the app icon (the macOS Dock badge, or the Linux launcher's count):
 * how many things wait for the user, such as unread messages. The icon shows the total of
 * every plugin's count, and nothing when it is 0.
 */
export interface DesktopBadge {
  /** Sets the plugin's count; 0 takes it off. Throws unless it is a non-negative integer. */
  set(count: number): void
  /** Takes the plugin's count off, as `set(0)`. */
  clear(): void
}

/**
 * Throws unless `value` is a count `DesktopBadge.set` accepts: a non-negative integer. The host
 * and `fakeDesktopMainContext` both check with it.
 */
export function checkBadgeCount(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    const shown = typeof value === 'number' ? String(value) : JSON.stringify(value)
    throw new TypeError(`Badge count must be a non-negative integer, got ${shown}.`)
  }
}

/** The size an alert opens at, in pixels; see `DesktopAlerts.open`. */
export interface DesktopAlertSize {
  width?: number
  height?: number
}

/** How an alert opens: its size, or fullscreen; see `DesktopAlerts.open`. */
export interface DesktopAlertOptions extends DesktopAlertSize {
  /** Cover the whole display under the cursor; takes no `width` or `height`. */
  fullscreen?: boolean
}

/** Where and how to sign in, for `signIn`: an OAuth 2.0 provider with a loopback redirect. */
export interface DesktopSignInProvider {
  authorizationEndpoint: string
  tokenEndpoint: string
  clientId: string
  /** For providers that require one even for desktop clients (Google's is not confidential). */
  clientSecret?: string
  scopes: readonly string[]
  /**
   * Extra query parameters for the authorization URL, such as Google's
   * `access_type: 'offline'`. They cannot replace the parameters the host sets.
   */
  authorizationParams?: Readonly<Record<string, string>>
}

/** The tokens a successful `signIn` resolves with. */
export interface DesktopSignInTokens {
  accessToken: string
  /** Absent when the provider did not issue one. */
  refreshToken?: string
  /** Seconds the access token is valid for, counted from when `signIn` resolved. */
  expiresIn?: number
  /** The OpenID Connect ID token, when the scopes asked for one. */
  idToken?: string
  /** The scopes the provider granted, space-separated. */
  scope?: string
  tokenType?: string
}

/** Options of one `signIn`. */
export interface DesktopSignInOptions {
  /**
   * Aborting it cancels the sign-in: the host stops listening for the redirect and
   * `signIn` rejects with code `cancelled`. Use it to start over when the user asks to
   * sign in again while a sign-in is pending (an abandoned browser tab).
   */
  signal?: AbortSignal
}

/**
 * Why a `signIn` failed, on the rejected error's `code`: the user did not finish in time
 * (`timeout`), the plugin aborted it through its `signal` (`cancelled`), the provider redirected with an error such as a refused consent (`denied`),
 * the redirect did not carry the `state` the host sent (`state-mismatch`), the redirect
 * had no code (`invalid-response`), the token endpoint failed or answered with an error
 * (`token-exchange`), the browser could not be opened (`browser`), or the host could not
 * listen on a loopback port (`loopback`).
 */
export type DesktopSignInErrorCode =
  | 'timeout'
  | 'cancelled'
  | 'denied'
  | 'state-mismatch'
  | 'invalid-response'
  | 'token-exchange'
  | 'browser'
  | 'loopback'

/**
 * The plugin's own encrypted secrets: string values by key, encrypted with the OS keychain
 * (Electron `safeStorage`) and kept in the app's user data directory. Other plugins cannot
 * read them. `set` rejects when the OS offers no encryption; nothing is ever written in
 * plaintext.
 */
export interface DesktopSecrets {
  /** Resolves with the value, or `undefined` when nothing is stored under `key`. */
  get(key: string): Promise<string | undefined>
  set(key: string, value: string): Promise<void>
  /** Removes `key`; does nothing when it is not stored. */
  delete(key: string): Promise<void>
}

/**
 * The plugin's own plain storage: JSON values by key, kept unencrypted in the app's user
 * data directory, for state that is not secret (use `secrets` for anything sensitive).
 * Other plugins cannot read it. `get` resolves with a fresh copy of the stored value.
 */
export interface DesktopStorage {
  /** Resolves with the value, or `undefined` when nothing is stored under `key`. */
  get(key: string): Promise<unknown>
  /** Stores `value`, which must survive `JSON.stringify` (plain objects, arrays, strings...). */
  set(key: string, value: unknown): Promise<void>
  /** Removes `key`; does nothing when it is not stored. */
  delete(key: string): Promise<void>
}

/** Options of one `pickFolder`; both are optional. */
export interface DesktopFolderPickerOptions {
  /** The dialog's title, such as `Link a folder`. */
  title?: string
  /** The folder the dialog opens in. */
  defaultPath?: string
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
  /**
   * Runs `hook` when the wall clock jumps (set by the user or by network time) or the time
   * zone changes, but not as time passes normally. Re-plan work tied to wall-clock times
   * there, as on `onResume`; timers keep counting awake time and do not follow the change.
   * The host notices a change within seconds, so a wake from sleep may also run it once.
   * A failure is logged.
   */
  onClockChange(hook: DesktopLifecycleHook): void
  /**
   * Pushes `data` on `channel` to the plugin's pages: the host sends it to every window
   * that shows one of the plugin's own pages (`/<id>` and below) on the app's origin, and
   * the page receives it through `window.desktop.onPush`. Other windows, and pages of other
   * plugins, never receive it. Use it to stream data to a page without polling. The plugin
   * that adds the assistant panel (`ctx.addAssistantPanel`) is the exception: the main
   * window gets its pushes on any page, since the panel is beside every page.
   *
   * `channel` must be one the plugin declared in `main.channels`; any other channel
   * throws. `data` must survive structured cloning (plain objects, arrays, strings,
   * numbers...). A push reaches only the pages open at that moment: nothing is kept for a
   * page that subscribes later, so send what a page needs on load through a `handle`
   * channel. Usable at any time.
   */
  push(channel: string, data: unknown): void
  /** The plugin's own items in the tray menu, and its title beside the icon; usable at any time. */
  tray: DesktopTray
  /** The plugin's own alert window; usable at any time. */
  alerts: DesktopAlerts
  /**
   * The plugin's own count on the app icon, added to the other plugins' counts; usable at any
   * time. A background app's Dock icon, and so its badge, shows only while its main window is open.
   */
  badge: DesktopBadge
  /**
   * Shows an OS notification. Returns `false`, showing nothing, when the user turned
   * desktop notifications off in Settings → Notifications or the system cannot show them;
   * `true` once shown. Throws for a missing or empty `title`, a `body` that is not a string
   * and an `onClick` that is not a function. Usable at any time.
   */
  notify(notification: DesktopNotification): boolean
  /**
   * Opens an `http:` or `https:` URL in the system browser; rejects for any other URL
   * and when the browser cannot be opened. Usable at any time.
   */
  openExternal(url: string): Promise<void>
  /**
   * Signs the user in through the system browser: opens the provider's authorization page
   * with PKCE and a `state` value, receives the redirect once on a `127.0.0.1` port, shows
   * a "you can return to the app" page and exchanges the code for tokens. Rejects with an
   * error whose `code` is a `DesktopSignInErrorCode`; trying again starts a new flow.
   * Aborting `options.signal` cancels the flow and frees its port.
   */
  signIn(provider: DesktopSignInProvider, options?: DesktopSignInOptions): Promise<DesktopSignInTokens>
  /** The plugin's own encrypted secret store; usable at any time. */
  secrets: DesktopSecrets
  /** The plugin's own plain (unencrypted) JSON storage; usable at any time. */
  storage: DesktopStorage
  /**
   * The absolute path of the plugin's own data directory, for files it keeps (such as caches
   * or worktrees): `<userData>/plugin-data/<plugin id>`, inside the app's user data folder and
   * readable by the user only. The host creates it before `register` runs and keeps what is in
   * it across runs; no other plugin gets the same directory. Usable at any time.
   */
  dataDirectory: string
  /**
   * Asks the user for a folder with the system's folder dialog, which also lets them create
   * one. Resolves with the chosen folder's absolute path, or with `undefined` when the user
   * cancels. Usable at any time.
   */
  pickFolder(options?: DesktopFolderPickerOptions): Promise<string | undefined>
  /**
   * Whether the plugin should load its development sample data (its development seed):
   * `true` when the developer lists the plugin id in the comma-separated
   * `NUXTBUILDER_DEV_SEED` environment variable, such as
   * `NUXTBUILDER_DEV_SEED=my-plugin pnpm dev`. Always `false` in a packaged app, whatever
   * the environment, so sample data never reaches users.
   */
  devSeed: boolean
  /**
   * The options the app set for this plugin in its `nuxt.config` (under the plugin's
   * config key), merged over the plugin's defaults when the app was built; `{}` when there
   * are none. A JSON copy: check each value's type before using it. They are part of the
   * main bundle only, so a value such as an OAuth client secret never reaches page code.
   * The host always sets it; it is optional only so contexts built by hand still type-check.
   */
  options?: DesktopPluginOptionValues
  /**
   * Adds an action the assistant may run (ADR 0009): what the plugin lets it do, such as listing
   * the user's tickets. Its id is `<plugin id>__<name>`. Throws for an invalid action (see
   * `checkDesktopAction`) and for a name added twice. Only while `register` runs; a plugin whose
   * registration fails leaves no action behind.
   */
  addAction(action: DesktopAction): void
  /**
   * Every plugin's actions and the app's pages, for the plugin that fills the assistant panel
   * (`ctx.addAssistantPanel`); `undefined` for every other plugin. That plugin asks the user before
   * each action that is not `readOnly`. Usable at any time, and lists actions added later too.
   */
  assistant?: DesktopAssistant
}

/**
 * A plugin's `register`. `handle`, `addAction`, `onStart`, `onStop`, `onResume` and `onClockChange` may only be called
 * while it runs; `push`, `tray`, `alerts`, `badge`, `notify`, `openExternal`, `signIn`, `secrets`, `storage`,
 * `dataDirectory`, `pickFolder` and `options` work at any time. `devSeed` is fixed for the whole run.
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

/** The longest delay Node's `setTimeout` accepts (2^31 - 1 ms, about 24.8 days). */
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1

/**
 * The timer seam: schedules a plugin's work, injected so tests can run on a fake clock
 * (`fakeClock` in `@nuxtbuilder/kit/testing`). Delays count time the process is awake,
 * like Node's timers: they do not run during sleep, so re-plan from the wall clock on
 * `onResume` and `onClockChange`.
 */
export interface DesktopTimers {
  /** Runs `fn` once after `ms` milliseconds; returns a timer to give `clearTimeout`. */
  setTimeout(fn: () => void, ms: number): unknown
  /** Cancels `timer`; does nothing for a timer that already fired or was cleared. */
  clearTimeout(timer: unknown): void
}

/** A `nodeTimers` timer: the Node timeout armed for the current step. */
interface NodeTimer {
  current: ReturnType<typeof setTimeout>
}

/**
 * `DesktopTimers` on Node's timers. A delay above `MAX_TIMER_DELAY_MS`, which Node would
 * fire after 1 ms instead, is armed in steps of at most that limit until the whole delay
 * has passed.
 */
export const nodeTimers: DesktopTimers = {
  setTimeout(fn, ms) {
    const timer = {} as NodeTimer
    const arm = (remaining: number): void => {
      timer.current =
        remaining > MAX_TIMER_DELAY_MS
          ? setTimeout(() => arm(remaining - MAX_TIMER_DELAY_MS), MAX_TIMER_DELAY_MS)
          : setTimeout(fn, remaining)
    }
    arm(ms)
    return timer
  },
  clearTimeout(timer) {
    const current = (timer as Partial<NodeTimer> | undefined)?.current
    if (current !== undefined) clearTimeout(current)
  }
}

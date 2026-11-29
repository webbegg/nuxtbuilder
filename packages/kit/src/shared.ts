// Entry point `@nuxtbuilder/kit/shared`: helpers that run anywhere, in the Electron main
// process and in the renderer (pages and components). It imports nothing, so it stays free
// of `nuxt`, `electron` and Node built-ins. `@nuxtbuilder/kit/main` re-exports it.

/** The message of a thrown value, which may not be an `Error`. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** The prefix every page of plugin `id` lives under: `/<id>/`. */
export const pluginPagePrefix = (id: string): string => `/${id}/`

/** Whether `path` is a page path of plugin `id`: `/<id>` itself or below `pluginPagePrefix(id)`. */
export const isPluginPagePath = (id: string, path: string): boolean =>
  path === `/${id}` || path.startsWith(pluginPagePrefix(id))

// `owner/name` as GitHub allows them, and nothing that could step out of an address (`..`).
const GITHUB_REPOSITORY = /^[A-Za-z0-9-]+\/(?!\.\.?$)[A-Za-z0-9._-]+$/

/**
 * Throws unless `updates` is a valid `desktop.updates`: `{ github: 'owner/name' }`, the GitHub
 * repository whose latest published release the app checks for. The desktop module checks it
 * when the app builds, and the host when it starts.
 */
export function checkUpdatesConfig(updates: unknown): asserts updates is { github: string } {
  const github = typeof updates === 'object' && updates !== null ? (updates as { github?: unknown }).github : undefined
  if (typeof github !== 'string' || !GITHUB_REPOSITORY.test(github)) {
    throw new Error(
      `desktop.updates.github must be a GitHub repository as "owner/name", such as "acme/notes"; ` +
        `got ${JSON.stringify(github)}.`
    )
  }
}

/** The size the tray popover opens at when the app gives none (`desktop.tray.popover`). */
export const TRAY_POPOVER_SIZE = { width: 360, height: 480 } as const

/** The sizes `desktop.tray.popover` may set, in pixels. */
export const TRAY_POPOVER_BOUNDS = {
  min: { width: 240, height: 160 },
  max: { width: 640, height: 800 }
} as const

const LEFT_CLICKS = ['menu', 'toggle-window', 'popover']

// A path of the app: one `/`, then no second `/` or `\` (which would name another host), no space.
const APP_PAGE = /^\/(?![/\\])[^\s\\]*$/

/**
 * Throws unless `tray` is a valid `desktop.tray`: a known `leftClick`, and with `'popover'` a
 * `popover.route` that is a page path of the app and sizes within `TRAY_POPOVER_BOUNDS`. A
 * `popover` without `leftClick: 'popover'` throws too, since nothing would open it. The desktop
 * module checks it when the app builds.
 */
export function checkTrayConfig(tray: unknown): void {
  if (typeof tray !== 'object' || tray === null) {
    throw new Error(`desktop.tray must be an object, got ${JSON.stringify(tray)}.`)
  }
  const { leftClick, popover } = tray as { leftClick?: unknown; popover?: unknown }
  if (leftClick !== undefined && !LEFT_CLICKS.includes(leftClick as string)) {
    throw new Error(
      `desktop.tray.leftClick must be "menu", "toggle-window" or "popover"; got ${JSON.stringify(leftClick)}.`
    )
  }
  if (leftClick !== 'popover') {
    if (popover !== undefined) {
      throw new Error('desktop.tray.popover is set, but only opens with desktop.tray.leftClick: "popover".')
    }
    return
  }
  const { route, width, height } = (typeof popover === 'object' && popover !== null ? popover : {}) as {
    route?: unknown
    width?: unknown
    height?: unknown
  }
  if (typeof route !== 'string' || !APP_PAGE.test(route)) {
    throw new Error(
      `desktop.tray.popover.route must be a page of the app, a path such as "/nudge"; got ${JSON.stringify(route)}.`
    )
  }
  for (const [name, value] of [
    ['width', width],
    ['height', height]
  ] as const) {
    const { min, max } = TRAY_POPOVER_BOUNDS
    if (value === undefined) continue
    if (!Number.isInteger(value) || (value as number) < min[name] || (value as number) > max[name]) {
      throw new Error(
        `desktop.tray.popover.${name} must be a whole number of pixels from ${min[name]} to ${max[name]}; ` +
          `got ${JSON.stringify(value)}.`
      )
    }
  }
}

// Schemes the system, the browser engine or the web own: an app claiming one would take over
// the user's links or the app's own pages.
const RESERVED = new Set([
  'about',
  'blob',
  'chrome',
  'data',
  'devtools',
  'electron',
  'file',
  'ftp',
  'http',
  'https',
  'javascript',
  'mailto',
  'sms',
  'tel',
  'vbscript',
  'view-source',
  'ws',
  'wss'
])

/**
 * Throws unless `scheme` is a URL scheme the app may own for its deep links (`desktop.protocol`).
 * The desktop module checks it when the app builds, and the host when it starts.
 */
export function checkProtocolScheme(scheme: string): void {
  if (typeof scheme !== 'string' || !/^[a-z][a-z0-9+.-]*$/.test(scheme)) {
    throw new Error(
      `desktop.protocol must be a URL scheme: a lowercase letter, then lowercase letters, digits, ` +
        `"+", "-" or "." (such as "acme-notes"); got ${JSON.stringify(scheme)}.`
    )
  }
  if (RESERVED.has(scheme)) {
    throw new Error(
      `desktop.protocol "${scheme}" belongs to the system or the web: use a scheme of the app's own.`
    )
  }
}

/**
 * The account identity of an OAuth session, such as `{ email: string }`: a plain object of JSON
 * values. It is stored next to the refresh token and spread into the signed-in `OAuthAccount`,
 * so it cannot use the keys `refreshToken`, `status` or `error`.
 */
export type OAuthIdentity = object & { refreshToken?: never; status?: never; error?: never }

/**
 * The account of an OAuth session (`createOAuthSession` in `@nuxtbuilder/kit/main`), as a
 * Settings section shows it. `Identity` is the provider's account identity, such as
 * `{ email: string }`, which a signed-in account carries.
 */
export type OAuthAccount<Identity extends OAuthIdentity = OAuthIdentity> =
  /** No OAuth client was given, so sign-in is not possible. */
  | { status: 'unconfigured' }
  /** Signed out. `error` says why the last sign-in failed. */
  | { status: 'signed-out'; error?: string }
  /** A browser sign-in is under way. */
  | { status: 'signing-in' }
  /**
   * Signed in. `error` says why the provider refuses to refresh the access token for a reason
   * signing in again would not fix, such as a misconfigured OAuth client.
   */
  | ({ status: 'signed-in'; error?: string } & Identity)

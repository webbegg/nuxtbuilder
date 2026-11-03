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

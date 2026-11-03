// Entry point `@nuxtbuilder/kit/shared`: helpers that run anywhere, in the Electron main
// process and in the renderer (pages and components). It imports nothing, so it stays free
// of `nuxt`, `electron` and Node built-ins. `@nuxtbuilder/kit/main` re-exports it.

/** The message of a thrown value, which may not be an `Error`. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

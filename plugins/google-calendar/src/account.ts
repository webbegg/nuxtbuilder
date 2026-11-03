// The Google account as Settings → General shows it, and the channels that read and change
// it. Shared by the main module and the settings section, so it stays free of Nuxt and
// Electron imports.

export const ACCOUNT_CHANNELS = {
  /** Answers the current `GoogleAccount`. */
  account: 'plugin:google-calendar:account',
  /** Signs in through the system browser; answers the `GoogleAccount` once signed in. */
  signIn: 'plugin:google-calendar:sign-in',
  /** Signs out and removes the stored tokens; answers the `GoogleAccount`. */
  signOut: 'plugin:google-calendar:sign-out'
} as const

export type GoogleAccount =
  /** No OAuth client was configured at build time, so sign-in is not possible. */
  | { status: 'unconfigured' }
  | { status: 'signed-out' }
  /** A browser sign-in is under way. */
  | { status: 'signing-in' }
  | { status: 'signed-in'; email: string }

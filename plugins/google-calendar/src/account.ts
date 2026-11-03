// The Google account as Settings → General shows it, and the channels that read and change
// it. Shared by the main module and the settings section, so it stays free of Nuxt and
// Electron imports.

import type { OAuthAccount } from '@nuxtbuilder/kit/shared'

export const ACCOUNT_CHANNELS = {
  /** Answers the current `GoogleAccount`. */
  account: 'plugin:google-calendar:account',
  /** Signs in through the system browser; answers the `GoogleAccount` once signed in. */
  signIn: 'plugin:google-calendar:sign-in',
  /** Signs out and removes the stored tokens; answers the `GoogleAccount`. */
  signOut: 'plugin:google-calendar:sign-out'
} as const

/**
 * The Google account, in the kit's four OAuth account states. Signed in, it carries the email
 * read from Google's identity token. `unconfigured`: no OAuth client was configured at build
 * time. `signed-out`: `error` says why the last sign-in failed, also one started from the tray.
 * `signed-in`: `error` says why Google refuses to refresh the session's access token for a
 * reason signing in again would not fix, such as a misconfigured OAuth client.
 */
export type GoogleAccount = OAuthAccount<{ email: string }>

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

/** One of the account channels. */
export type AccountChannel = (typeof ACCOUNT_CHANNELS)[keyof typeof ACCOUNT_CHANNELS]

/**
 * The Google account, in the kit's four OAuth account states. Signed in, it carries the email
 * read from Google's identity token. `unconfigured`: no OAuth client was configured at build
 * time. `signed-out`: `error` says why the last sign-in failed, also one started from the tray.
 * `signed-in`: `error` says why Google refuses to refresh the session's access token for a
 * reason signing in again would not fix, such as a misconfigured OAuth client.
 */
export type GoogleAccount = OAuthAccount<{ email: string }>

/**
 * Calls account `channel` through `invoke` and gives `show` the account it answers. When the
 * call fails, the account is read again first, since a failed sign-in or sign-out may still have
 * changed the session (for example, cleared it), and the call's error is rethrown; when that
 * read fails too, its error is thrown instead. The settings section runs it as its action.
 */
export async function requestAccount(
  invoke: (channel: AccountChannel) => Promise<GoogleAccount | undefined>,
  channel: AccountChannel,
  show: (account: GoogleAccount | undefined) => void
): Promise<void> {
  let next: GoogleAccount | undefined
  try {
    next = await invoke(channel)
  } catch (cause) {
    show(await invoke(ACCOUNT_CHANNELS.account))
    throw cause
  }
  if (next) show(next)
}

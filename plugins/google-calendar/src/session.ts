import {
  createOAuthSession,
  OAuthTransientError,
  type DesktopMainContext,
  type OAuthClient,
  type OAuthProvider
} from '@nuxtbuilder/kit/main'
import { ACCOUNT_CHANNELS, type GoogleAccount } from './account'
import type { RuntimeDeps } from './deps'
import { GoogleUnreachable } from './unreachable'

/** The part of the main context the session uses. */
export type GoogleSessionContext = Pick<
  DesktopMainContext,
  'handle' | 'onStart' | 'onResume' | 'tray' | 'signIn' | 'secrets'
>

export interface GoogleSessionOptions extends Pick<RuntimeDeps, 'fetch' | 'now' | 'log'> {
  /** The OAuth client; without one, sign-in is not possible and the account is `unconfigured`. */
  client?: OAuthClient
  /** Called after every change of the account (signed in, signed out, signing in). */
  onChange?: (account: GoogleAccount) => void
}

export interface GoogleSession {
  /**
   * A current access token, refreshed when needed; `undefined` when signed out or when Google
   * refuses the refresh. Rejects with `GoogleUnreachable` when Google cannot be reached, does
   * not answer in time or answers with a server error (5xx).
   * `refresh` gets a new one even before the current one expires (Google refused it).
   */
  accessToken(options?: { refresh?: boolean }): Promise<string | undefined>
}

const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'
/**
 * The key of the stored session in the plugin's secret store, holding the JSON
 * `{ refreshToken, email }`. Signed-in users' sessions are stored there: do not change it.
 */
const SESSION_KEY = 'session'

export const SIGN_IN_LABEL = 'Sign in to Google…'
const RESTART_SIGN_IN_LABEL = 'Restart Google sign-in…'
const UNCONFIGURED_LABEL = 'Google sign-in is not configured'
const MISCONFIGURED_LABEL = 'Google sign-in is misconfigured'

/** The email in an id token's payload. The token came straight from Google's token endpoint. */
function emailOf(idToken: string | undefined): string | undefined {
  const payload = idToken?.split('.')[1]
  if (!payload) return undefined
  try {
    const { email } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      email?: unknown
    }
    return typeof email === 'string' ? email : undefined
  } catch {
    return undefined
  }
}

/** Google's endpoints and scopes, and the account email from the identity token. */
const GOOGLE: OAuthProvider<{ email: string }> = {
  name: 'Google',
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  scopes: ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly'],
  // `offline` with `consent` makes Google return a refresh token on every sign-in.
  authorizationParams: { access_type: 'offline', prompt: 'consent' },
  identity: ({ idToken }) => {
    const email = emailOf(idToken)
    if (!email) throw new Error('Google returned no account email. Try again.')
    return { email }
  },
  storedIdentity: ({ email }) => (typeof email === 'string' ? { email } : undefined),
  clientRefused: (code) =>
    `Google refused this build's OAuth client (${code}). Check the plugin's clientId and clientSecret options.`
}

/**
 * The plugin's Google session, on the kit's OAuth session (`createOAuthSession`): signs in
 * through the system browser, keeps the refresh token in the plugin's secret store so it stays
 * signed in across restarts, and clears the session when Google refuses to refresh it (revoked
 * or expired). Signing out also revokes the access at Google. While signed out, the plugin's
 * tray item reads "Sign in to Google…" and starts sign-in. Settings → General reads and changes
 * it through `ACCOUNT_CHANNELS`.
 */
export function registerGoogleSession(
  { handle, onStart, onResume, tray, signIn, secrets }: GoogleSessionContext,
  { client, fetch, now, log, onChange }: GoogleSessionOptions
): GoogleSession {
  /** Signs in from a tray click, which has no caller to tell when it fails. */
  const signInFromTray = (): void => {
    startSignIn().catch((error: unknown) => {
      log.error('[google-calendar] cannot sign in to Google', error)
    })
  }

  const showTray = (account: GoogleAccount): void => {
    switch (account.status) {
      case 'unconfigured':
        tray.set([{ label: UNCONFIGURED_LABEL, enabled: false, click: () => {} }])
        break
      case 'signed-out':
        // A failed sign-in leaves the item in place to try again.
        tray.set([{ label: SIGN_IN_LABEL, click: signInFromTray }])
        break
      case 'signing-in':
        // A browser tab closed or lost mid sign-in must not leave the plugin stuck.
        tray.set([{ label: RESTART_SIGN_IN_LABEL, click: signInFromTray }])
        break
      case 'signed-in':
        if (account.error === undefined) tray.clear()
        else tray.set([{ label: MISCONFIGURED_LABEL, enabled: false, click: () => {} }])
    }
  }

  const session = createOAuthSession(
    { onStart, onResume, signIn, secrets },
    {
      provider: {
        ...GOOGLE,
        // Best effort: also revoke the app's access at Google.
        revoke: (token, { signal }) =>
          fetch(REVOKE_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token }).toString(),
            signal
          })
      },
      ...(client === undefined ? {} : { client }),
      secretKey: SESSION_KEY,
      fetch,
      now,
      onChange: (account) => {
        showTray(account)
        onChange?.(account)
      }
    }
  )

  onStart(() => {
    const account = session.account()
    if (account.status === 'unconfigured') showTray(account)
  })

  /**
   * Signs in; starting again while a sign-in is under way cancels it and opens a fresh one.
   * Without a client it rejects with the plugin's own message, which names the option to set,
   * rather than the kit's generic one.
   */
  const startSignIn = (): Promise<GoogleAccount> =>
    client
      ? session.signIn()
      : Promise.reject(
          new Error('Google sign-in is not configured: set the plugin\'s clientId option.')
        )

  const accessToken = async (options?: { refresh?: boolean }): Promise<string | undefined> => {
    try {
      return await session.accessToken(options)
    } catch (error) {
      if (error instanceof OAuthTransientError) throw new GoogleUnreachable(error.message, { cause: error })
      throw error
    }
  }

  handle(ACCOUNT_CHANNELS.account, () => session.account())
  handle(ACCOUNT_CHANNELS.signIn, () => startSignIn())
  handle(ACCOUNT_CHANNELS.signOut, () => session.signOut())

  return { accessToken }
}

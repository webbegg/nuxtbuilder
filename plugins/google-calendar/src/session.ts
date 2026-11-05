import {
  createOAuthSession,
  OAuthTransientError,
  type DesktopMainContext,
  type OAuthClient,
  type OAuthProvider
} from '@nuxtbuilder/kit/main'
import { ACCOUNT_CHANNELS, CLIENT_CHANNELS, type GoogleAccount, type GoogleClientSetting } from './account'
import type { RuntimeDeps } from './deps'
import { clientFromInput, storedClientFrom } from './options'
import { GoogleUnreachable } from './unreachable'

/** The part of the main context the session uses. */
export type GoogleSessionContext = Pick<
  DesktopMainContext,
  'handle' | 'onStart' | 'onResume' | 'tray' | 'signIn' | 'secrets'
>

export interface GoogleSessionOptions extends Pick<RuntimeDeps, 'fetch' | 'now' | 'log'> {
  /**
   * The OAuth client from the build. Without one, a client entered in Settings is used, and
   * without that the account is `unconfigured`.
   */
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
/**
 * The key of the OAuth client entered in Settings, in the plugin's secret store, holding the
 * JSON `{ clientId, clientSecret? }`. Used only when the build has no client: do not change it.
 */
const CLIENT_KEY = 'oauth-client'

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
  storedIdentity: ({ email }) => (typeof email === 'string' ? { email } : undefined)
}

/**
 * The plugin's Google session, on the kit's OAuth session (`createOAuthSession`): signs in
 * through the system browser, keeps the refresh token in the plugin's secret store so it stays
 * signed in across restarts, and clears the session when Google refuses to refresh it (revoked
 * or expired). Signing out also revokes the access at Google. While signed out, the plugin's
 * tray item reads "Sign in to Google…" and starts sign-in. Settings → General reads and changes
 * it through `ACCOUNT_CHANNELS`. When the build has no OAuth client, Settings can enter one
 * through `CLIENT_CHANNELS`; it is kept in the secret store under `CLIENT_KEY` and read at start.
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

  /** The client entered in Settings that the session uses, if any. */
  let settingsClient: OAuthClient | undefined
  /** How many changes of it were started: the read at start yields to them. */
  let settingsChanges = 0

  const loadClient = async (): Promise<OAuthClient | undefined> => {
    const before = settingsChanges
    const loaded = storedClientFrom(await secrets.get(CLIENT_KEY))
    if (settingsChanges === before) settingsClient = loaded
    return loaded
  }

  const session = createOAuthSession(
    { onStart, onResume, signIn, secrets },
    {
      provider: {
        ...GOOGLE,
        clientRefused: (code) =>
          settingsClient
            ? `Google refused the OAuth client set in Settings (${code}). Check its client id and secret.`
            : `Google refused this build's OAuth client (${code}). Check the plugin's clientId and clientSecret options.`,
        // Best effort: also revoke the app's access at Google.
        revoke: (token, { signal }) =>
          fetch(REVOKE_ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token }).toString(),
            signal
          })
      },
      ...(client === undefined ? { loadClient } : { client }),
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
   * Without a client it rejects with the plugin's own message, which says where to set one,
   * rather than the kit's generic one.
   */
  const startSignIn = (): Promise<GoogleAccount> =>
    session.account().status === 'unconfigured'
      ? Promise.reject(
          new Error(
            'Google sign-in is not configured: add an OAuth client in Settings, or set the plugin\'s clientId option.'
          )
        )
      : session.signIn()

  const clientSetting = (): GoogleClientSetting =>
    client
      ? { source: 'build' }
      : settingsClient
        ? { source: 'settings', clientId: settingsClient.clientId }
        : { source: 'none' }

  /** The changes of the client entered in Settings, one after another. */
  let saving: Promise<unknown> = Promise.resolve()

  /**
   * Stores the client entered in Settings (or removes it, `null`), then gives it to the session,
   * which signs out a session of the previous client. When the session refuses (its stored
   * session cannot be removed), the previous stored client is put back.
   */
  const setSettingsClient = (input: unknown): Promise<GoogleAccount> => {
    if (client) {
      return Promise.reject(new Error('This build has its own Google OAuth client, so it cannot be changed in Settings.'))
    }
    let next: OAuthClient | undefined
    try {
      next = input === null ? undefined : clientFromInput(input)
    } catch (error) {
      return Promise.reject(error)
    }
    const change = saving.then(async () => {
      const previous = await secrets.get(CLIENT_KEY).catch(() => undefined)
      if (next) await secrets.set(CLIENT_KEY, JSON.stringify(next))
      else await secrets.delete(CLIENT_KEY)
      settingsChanges++
      try {
        const account = await session.setClient(next)
        settingsClient = next
        return account
      } catch (error) {
        // Best effort: the stored client goes back to the one the session still uses.
        await (previous === undefined ? secrets.delete(CLIENT_KEY) : secrets.set(CLIENT_KEY, previous)).catch(() => {})
        throw error
      }
    })
    saving = change.catch(() => {})
    return change
  }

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
  handle(CLIENT_CHANNELS.client, () => clientSetting())
  handle(CLIENT_CHANNELS.setClient, (_event, input) => setSettingsClient(input))

  return { accessToken }
}

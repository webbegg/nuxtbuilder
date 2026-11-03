import type { DesktopMainContext, DesktopSignInProvider, DesktopSignInTokens } from '@nuxtbuilder/kit/main'
import { ACCOUNT_CHANNELS, type GoogleAccount } from './account'

/** A Google Cloud "Desktop app" OAuth client. Its secret is not confidential and may ship. */
export interface GoogleClient {
  clientId: string
  clientSecret?: string
}

/** The part of the main-module context the session uses. */
export type GoogleSessionContext = Pick<
  DesktopMainContext,
  'handle' | 'onStart' | 'onResume' | 'tray' | 'signIn' | 'secrets'
>

export interface GoogleSessionOptions {
  /** The OAuth client; without one, sign-in is not possible and the account is `unconfigured`. */
  client?: GoogleClient
  fetch: typeof fetch
  now: () => number
  /** Called after every change of the account (signed in, signed out, signing in). */
  onChange?: (account: GoogleAccount) => void
}

export interface GoogleSession {
  /** A current access token, refreshed when needed; `undefined` when signed out or offline. */
  accessToken(): Promise<string | undefined>
}

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly']
/** The key of the stored session in the plugin's secret store. */
const SESSION_KEY = 'session'
/** An access token is refreshed this long before it expires. */
const EXPIRY_MARGIN_MS = 60_000
const DEFAULT_LIFETIME_S = 3600

export const SIGN_IN_LABEL = 'Sign in to Google…'
const RESTART_SIGN_IN_LABEL = 'Restart Google sign-in…'
const UNCONFIGURED_LABEL = 'Google sign-in is not configured'

/** What is kept across restarts: the refresh token, and the email shown in Settings. */
interface StoredSession {
  refreshToken: string
  email: string
}

type State =
  | { status: 'unconfigured' }
  | { status: 'signed-out' }
  | { status: 'signing-in' }
  | { status: 'signed-in'; session: StoredSession }

/** A browser sign-in under way, and the one that replaced it when it was started again. */
interface SignInFlow {
  controller: AbortController
  result: Promise<GoogleAccount>
  replacedBy?: SignInFlow
}

/** `revoked` means the refresh token no longer works; `unavailable` that Google could not be reached. */
type RefreshResult = 'refreshed' | 'revoked' | 'unavailable'

const provider = ({ clientId, clientSecret }: GoogleClient): DesktopSignInProvider => ({
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: TOKEN_ENDPOINT,
  clientId,
  ...(clientSecret === undefined ? {} : { clientSecret }),
  scopes: SCOPES,
  // `offline` with `consent` makes Google return a refresh token on every sign-in.
  authorizationParams: { access_type: 'offline', prompt: 'consent' }
})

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

function sessionFrom(tokens: DesktopSignInTokens): StoredSession {
  if (!tokens.refreshToken) {
    throw new Error('Google returned no refresh token, so the sign-in cannot be kept. Try again.')
  }
  const email = emailOf(tokens.idToken)
  if (!email) throw new Error('Google returned no account email. Try again.')
  return { refreshToken: tokens.refreshToken, email }
}

function parseSession(value: string | undefined): StoredSession | undefined {
  if (value === undefined) return undefined
  try {
    const { refreshToken, email } = JSON.parse(value) as Partial<StoredSession>
    return typeof refreshToken === 'string' && typeof email === 'string'
      ? { refreshToken, email }
      : undefined
  } catch {
    return undefined
  }
}

/**
 * The plugin's Google session: signs in through the system browser, keeps the refresh token
 * in the plugin's secret store so it stays signed in across restarts, and clears the session
 * when Google refuses to refresh it (revoked or expired). While signed out, the plugin's tray
 * item reads "Sign in to Google…" and starts sign-in. Settings → General reads and changes it
 * through `ACCOUNT_CHANNELS`.
 */
export function registerGoogleSession(
  { handle, onStart, onResume, tray, signIn, secrets }: GoogleSessionContext,
  { client, fetch, now, onChange }: GoogleSessionOptions
): GoogleSession {
  let state: State = client ? { status: 'signed-out' } : { status: 'unconfigured' }
  let access: { token: string; expiresAt: number } | undefined
  let signingIn: SignInFlow | undefined
  let refreshing: Promise<RefreshResult> | undefined

  const account = (): GoogleAccount =>
    state.status === 'signed-in' ? { status: 'signed-in', email: state.session.email } : { status: state.status }

  const keepAccess = (token: string, expiresIn: number | undefined): void => {
    access = { token, expiresAt: now() + (expiresIn ?? DEFAULT_LIFETIME_S) * 1000 }
  }

  const showTray = (): void => {
    switch (state.status) {
      case 'unconfigured':
        tray.set([{ label: UNCONFIGURED_LABEL, enabled: false, click: () => {} }])
        break
      case 'signed-out':
        // A failed sign-in leaves the item in place to try again.
        tray.set([{ label: SIGN_IN_LABEL, click: () => void startSignIn().catch(() => {}) }])
        break
      case 'signing-in':
        // A browser tab closed or lost mid sign-in must not leave the plugin stuck.
        tray.set([{ label: RESTART_SIGN_IN_LABEL, click: () => void startSignIn().catch(() => {}) }])
        break
      case 'signed-in':
        tray.clear()
    }
  }

  const setState = (next: State): void => {
    state = next
    showTray()
    onChange?.(account())
  }

  /** Forgets the session, in memory and in the secret store. */
  const clearSession = async (): Promise<void> => {
    access = undefined
    setState({ status: 'signed-out' })
    try {
      await secrets.delete(SESSION_KEY)
    } catch {
      // Signed out in memory already; a later start clears it again.
    }
  }

  const refresh = async ({ refreshToken }: StoredSession): Promise<RefreshResult> => {
    let response: Response
    try {
      response = await fetch(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: client!.clientId,
          ...(client!.clientSecret === undefined ? {} : { client_secret: client!.clientSecret })
        }).toString()
      })
    } catch {
      return 'unavailable'
    }
    // Google answers a revoked or expired refresh token with 400 `invalid_grant`.
    if (response.status === 400 || response.status === 401) return 'revoked'
    if (!response.ok) return 'unavailable'
    const body = (await response.json().catch(() => undefined)) as
      | { access_token?: unknown; expires_in?: unknown }
      | undefined
    if (typeof body?.access_token !== 'string') return 'unavailable'
    keepAccess(body.access_token, typeof body.expires_in === 'number' ? body.expires_in : undefined)
    return 'refreshed'
  }

  const accessToken = async (): Promise<string | undefined> => {
    if (state.status !== 'signed-in') return undefined
    if (access && access.expiresAt - EXPIRY_MARGIN_MS > now()) return access.token
    const session = state.session
    refreshing ??= refresh(session).finally(() => {
      refreshing = undefined
    })
    const result = await refreshing
    // A sign-out or another sign-in during the refresh wins over its result.
    if (state.status !== 'signed-in' || state.session !== session) return access?.token
    if (result === 'revoked') await clearSession()
    return result === 'refreshed' ? access?.token : undefined
  }

  const runSignIn = async (oauthClient: GoogleClient, signal: AbortSignal): Promise<GoogleAccount> => {
    setState({ status: 'signing-in' })
    try {
      const tokens = await signIn(provider(oauthClient), { signal })
      // A sign-in started again meanwhile replaced this one, even if this one finished.
      if (signal.aborted) throw signal.reason
      const session = sessionFrom(tokens)
      await secrets.set(SESSION_KEY, JSON.stringify(session))
      keepAccess(tokens.accessToken, tokens.expiresIn)
      setState({ status: 'signed-in', session })
      return account()
    } catch (error) {
      if (!signal.aborted) setState({ status: 'signed-out' })
      throw error
    }
  }

  /** The outcome of `flow`, or of the sign-in that replaced it. */
  const outcome = async (flow: SignInFlow): Promise<GoogleAccount> => {
    try {
      return await flow.result
    } catch (error) {
      if (flow.replacedBy) return outcome(flow.replacedBy)
      throw error
    }
  }

  /**
   * Signs in. Starting again while a sign-in is under way cancels it and opens a fresh one, so
   * a browser tab that was closed or lost does not leave the plugin stuck; every caller gets
   * the outcome of the latest sign-in.
   */
  const startSignIn = (): Promise<GoogleAccount> => {
    if (!client) {
      return Promise.reject(
        new Error(
          'Google sign-in is not configured: build the app with MAIN_VITE_GOOGLE_CLIENT_ID set.'
        )
      )
    }
    if (state.status === 'signed-in') return Promise.resolve(account())
    const controller = new AbortController()
    const flow: SignInFlow = { controller, result: runSignIn(client, controller.signal) }
    if (signingIn) {
      signingIn.replacedBy = flow
      signingIn.controller.abort()
    }
    signingIn = flow
    const forget = () => {
      if (signingIn === flow) signingIn = undefined
    }
    flow.result.then(forget, forget)
    return outcome(flow)
  }

  const signOut = async (): Promise<GoogleAccount> => {
    if (state.status !== 'signed-in') return account()
    const { refreshToken } = state.session
    // Removing the stored tokens is what signing out means: a failure leaves the session.
    await secrets.delete(SESSION_KEY)
    access = undefined
    setState({ status: 'signed-out' })
    // Best effort: also revoke Indaface's access at Google, without waiting for it.
    fetch(REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }).toString()
    }).catch(() => {})
    return account()
  }

  onStart(async () => {
    if (state.status === 'unconfigured') return showTray()
    let session: StoredSession | undefined
    try {
      session = parseSession(await secrets.get(SESSION_KEY))
    } catch {
      // An unreadable store (no OS encryption, a damaged file) reads as signed out.
      session = undefined
    }
    if (state.status !== 'signed-out') return // a sign-in started meanwhile
    setState(session ? { status: 'signed-in', session } : { status: 'signed-out' })
    // Checks the stored session with Google without holding up the start of the app.
    void accessToken()
  })

  onResume(() => {
    void accessToken()
  })

  handle(ACCOUNT_CHANNELS.account, () => account())
  handle(ACCOUNT_CHANNELS.signIn, () => startSignIn())
  handle(ACCOUNT_CHANNELS.signOut, () => signOut())

  return { accessToken }
}

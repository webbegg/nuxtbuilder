import type { DesktopMainContext, DesktopSignInProvider, DesktopSignInTokens } from '@nuxtbuilder/kit/main'
import { ACCOUNT_CHANNELS, type GoogleAccount } from './account'
import { GoogleUnreachable } from './unreachable'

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
  /** Where a failed sign-in started from the tray is reported. */
  log: Pick<Console, 'error'>
  /** Called after every change of the account (signed in, signed out, signing in). */
  onChange?: (account: GoogleAccount) => void
}

export interface GoogleSession {
  /**
   * A current access token, refreshed when needed; `undefined` when signed out or when Google
   * refuses or fails the refresh. Rejects with `GoogleUnreachable` when Google cannot be reached.
   * `refresh` gets a new one even before the current one expires (Google refused it).
   */
  accessToken(options?: { refresh?: boolean }): Promise<string | undefined>
}

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly']
/** The key of the stored session in the plugin's secret store. */
const SESSION_KEY = 'session'
/** An access token is refreshed this long before it expires. */
const EXPIRY_MARGIN_MS = 60_000
const DEFAULT_LIFETIME_S = 3600
/** How long one refresh request to Google may take before it counts as unreachable. */
const REFRESH_TIMEOUT_MS = 30_000

export const SIGN_IN_LABEL = 'Sign in to Google…'
const RESTART_SIGN_IN_LABEL = 'Restart Google sign-in…'
const UNCONFIGURED_LABEL = 'Google sign-in is not configured'
const MISCONFIGURED_LABEL = 'Google sign-in is misconfigured'

/** What is kept across restarts: the refresh token, and the email shown in Settings. */
interface StoredSession {
  refreshToken: string
  email: string
}

type State =
  | { status: 'unconfigured' }
  | { status: 'signed-out'; error?: string }
  | { status: 'signing-in' }
  | { status: 'signed-in'; session: StoredSession; error?: string }

/** A browser sign-in under way, and the one that replaced it when it was started again. */
interface SignInFlow {
  controller: AbortController
  result: Promise<GoogleAccount>
  replacedBy?: SignInFlow
}

/**
 * `refreshed` carries the new access token; `revoked` means the refresh token no longer works,
 * `misconfigured` that Google refuses the OAuth client itself, `unreachable` that the request
 * got no answer (offline, a timeout), `unavailable` that Google answered with an error.
 */
type RefreshResult =
  | { kind: 'refreshed'; token: string; expiresAt: number }
  | { kind: 'revoked' }
  | { kind: 'misconfigured'; error: string }
  | { kind: 'unreachable' }
  | { kind: 'unavailable' }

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
  { client, fetch, now, log, onChange }: GoogleSessionOptions
): GoogleSession {
  let state: State = client ? { status: 'signed-out' } : { status: 'unconfigured' }
  let access: { token: string; expiresAt: number } | undefined
  let signingIn: SignInFlow | undefined
  /** The refresh under way, and the session it refreshes. */
  let refreshing: { session: StoredSession; result: Promise<RefreshResult> } | undefined

  const account = (): GoogleAccount => {
    switch (state.status) {
      case 'signed-in': {
        const { session, error } = state
        return error === undefined
          ? { status: 'signed-in', email: session.email }
          : { status: 'signed-in', email: session.email, error }
      }
      case 'signed-out':
        return state.error === undefined ? { status: 'signed-out' } : { status: 'signed-out', error: state.error }
      default:
        return { status: state.status }
    }
  }

  /** Signs in from a tray click, which has no caller to tell when it fails. */
  const signInFromTray = (): void => {
    startSignIn().catch((error: unknown) => {
      log.error('[google-calendar] cannot sign in to Google', error)
    })
  }

  /** When an access token that Google just gave, valid for `expiresIn` seconds, expires. */
  const expiresAt = (expiresIn: number | undefined): number =>
    now() + (expiresIn ?? DEFAULT_LIFETIME_S) * 1000

  const showTray = (): void => {
    switch (state.status) {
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
        if (state.error === undefined) tray.clear()
        else tray.set([{ label: MISCONFIGURED_LABEL, enabled: false, click: () => {} }])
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
        }).toString(),
        signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS)
      })
    } catch {
      return { kind: 'unreachable' }
    }
    if (response.status === 400 || response.status === 401) {
      const { error } = ((await response.json().catch(() => undefined)) ?? {}) as { error?: unknown }
      // Google answers a revoked or expired refresh token with 400 `invalid_grant`. Any other
      // refusal (401 `invalid_client`, 400 `unauthorized_client`) is about the OAuth client,
      // which signing in again would not fix.
      if (response.status === 400 && error === 'invalid_grant') return { kind: 'revoked' }
      const code = typeof error === 'string' ? error : `HTTP ${response.status}`
      return {
        kind: 'misconfigured',
        error: `Google refused this build's OAuth client (${code}). Check MAIN_VITE_GOOGLE_CLIENT_ID and MAIN_VITE_GOOGLE_CLIENT_SECRET.`
      }
    }
    if (!response.ok) return { kind: 'unavailable' }
    const body = (await response.json().catch(() => undefined)) as
      | { access_token?: unknown; expires_in?: unknown }
      | undefined
    if (typeof body?.access_token !== 'string') return { kind: 'unavailable' }
    return {
      kind: 'refreshed',
      token: body.access_token,
      expiresAt: expiresAt(typeof body.expires_in === 'number' ? body.expires_in : undefined)
    }
  }

  /** Records a configuration error of the signed-in session, or clears it (`undefined`). */
  const setError = (session: StoredSession, error: string | undefined): void => {
    if (state.status === 'signed-in' && state.error !== error) {
      setState(error === undefined ? { status: 'signed-in', session } : { status: 'signed-in', session, error })
    }
  }

  const accessToken = async ({ refresh: force = false } = {}): Promise<string | undefined> => {
    if (state.status !== 'signed-in') return undefined
    if (!force && access && access.expiresAt - EXPIRY_MARGIN_MS > now()) return access.token
    const session = state.session
    if (refreshing?.session !== session) {
      const current = { session, result: refresh(session) }
      refreshing = current
      void current.result.finally(() => {
        if (refreshing === current) refreshing = undefined
      })
    }
    const result = await refreshing.result
    // A sign-out or another sign-in during the refresh wins: its token is neither kept nor given.
    if (state.status !== 'signed-in' || state.session !== session) return undefined
    switch (result.kind) {
      case 'refreshed':
        access = { token: result.token, expiresAt: result.expiresAt }
        setError(session, undefined)
        return result.token
      case 'revoked':
        await clearSession()
        return undefined
      case 'misconfigured':
        setError(session, result.error)
        return undefined
      case 'unreachable':
        throw new GoogleUnreachable('Google cannot be reached to refresh the access token')
      case 'unavailable':
        return undefined
    }
  }

  const runSignIn = async (oauthClient: GoogleClient, signal: AbortSignal): Promise<GoogleAccount> => {
    setState({ status: 'signing-in' })
    try {
      const tokens = await signIn(provider(oauthClient), { signal })
      // A sign-in started again meanwhile replaced this one, even if this one finished.
      if (signal.aborted) throw signal.reason
      const session = sessionFrom(tokens)
      await secrets.set(SESSION_KEY, JSON.stringify(session))
      access = { token: tokens.accessToken, expiresAt: expiresAt(tokens.expiresIn) }
      setState({ status: 'signed-in', session })
      return account()
    } catch (error) {
      // Settings shows why, also for a sign-in started from the tray.
      if (!signal.aborted) {
        setState({ status: 'signed-out', error: error instanceof Error ? error.message : String(error) })
      }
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
    accessToken().catch(() => {})
  })

  onResume(() => {
    accessToken().catch(() => {})
  })

  handle(ACCOUNT_CHANNELS.account, () => account())
  handle(ACCOUNT_CHANNELS.signIn, () => startSignIn())
  handle(ACCOUNT_CHANNELS.signOut, () => signOut())

  return { accessToken }
}

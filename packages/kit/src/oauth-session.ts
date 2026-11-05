// The OAuth session helper of `@nuxtbuilder/kit/main`: keeps a plugin signed in on top of the
// host's `signIn`. Like the rest of the main entry point, it imports neither Nuxt nor Electron.

import type { DesktopMainContext, DesktopSignInProvider, DesktopSignInTokens } from './main'
import { errorMessage, type OAuthAccount, type OAuthIdentity } from './shared'

/** An OAuth client registered with the provider, such as a Google "Desktop app" client. */
export interface OAuthClient {
  clientId: string
  /** For providers that require one even for desktop clients (Google's is not confidential). */
  clientSecret?: string
}

/**
 * The provider of an `OAuthSession`, given as data plus how to read the account identity
 * (`OAuthIdentity`, such as `{ email: string }`).
 */
export interface OAuthProvider<Identity extends OAuthIdentity> {
  /** The provider's name in messages, such as `Google` in "Google returned no refresh token". */
  name: string
  authorizationEndpoint: string
  /** Where both the sign-in's code exchange and every refresh go. */
  tokenEndpoint: string
  scopes: readonly string[]
  /** Extra query parameters for the authorization URL, as in `DesktopSignInProvider`. */
  authorizationParams?: Readonly<Record<string, string>>
  /** Reads the account identity from a sign-in's tokens; throwing refuses the sign-in. */
  identity(tokens: DesktopSignInTokens): Identity
  /**
   * Reads the identity back from the stored session (every stored key but `refreshToken`);
   * `undefined` discards the stored session, which then starts signed out.
   */
  storedIdentity(stored: Readonly<Record<string, unknown>>): Identity | undefined
  /**
   * Revokes the refresh token at the provider after a sign-out. Best effort: the session does
   * not wait for it, and a failure is ignored. `signal` aborts after `refreshTimeoutMs`; pass it
   * to `fetch` so a revoke request that does not answer is given up.
   */
  revoke?(refreshToken: string, options: { signal: AbortSignal }): unknown
  /**
   * The error shown on the signed-in account when the provider refuses the client itself
   * (any refusal but `invalid_grant`); `code` is its OAuth error or `HTTP <status>`. Defaults
   * to "<name> refused the OAuth client (<code>)."
   */
  clientRefused?(code: string): string
}

/** The part of the main context an `OAuthSession` uses. */
export type OAuthSessionContext = Pick<DesktopMainContext, 'onStart' | 'onResume' | 'signIn' | 'secrets'>

export interface OAuthSessionOptions<Identity extends OAuthIdentity> {
  provider: OAuthProvider<Identity>
  /** Without a client the account is `unconfigured` and sign-in is refused. */
  client?: OAuthClient
  /**
   * Reads the client at start when no `client` is given, such as one the user entered and the
   * plugin stored; `undefined` or a rejection leaves the account `unconfigured`. The stored
   * session is read once it answers. `setClient` changes the client later.
   */
  loadClient?(): Promise<OAuthClient | undefined>
  /** The key of the stored session in the plugin's secret store; defaults to `session`. */
  secretKey?: string
  /** Called after every change of the account. */
  onChange?(account: OAuthAccount<Identity>): void
  /** Reaches the token endpoint; defaults to the global `fetch`. */
  fetch?: typeof fetch
  /** The wall clock in milliseconds since the epoch; defaults to `Date.now`. */
  now?: () => number
  /** How long before it expires an access token is refreshed; defaults to 60 seconds. */
  expiryMarginMs?: number
  /**
   * How long one refresh request may take before it fails as transient, and how long the
   * provider's `revoke` is given; defaults to 30 seconds.
   */
  refreshTimeoutMs?: number
}

export interface OAuthSession<Identity extends OAuthIdentity> {
  /** The account as it is now. */
  account(): OAuthAccount<Identity>
  /**
   * A current access token, refreshed when it expires within the margin, or always with
   * `refresh` (such as after the provider refused it); concurrent callers share one refresh.
   * `undefined` while not signed in, when the grant was rejected (which signs out), when the
   * provider refuses the client (shown on the account's `error`) or answers with another
   * client error or an unreadable answer. Rejects with `OAuthTransientError` when the provider
   * cannot be reached, does not answer in time or answers with a server error (5xx), which
   * keeps the session.
   */
  accessToken(options?: { refresh?: boolean }): Promise<string | undefined>
  /**
   * Signs in through the host's `signIn` and stores the session. Starting again while a
   * sign-in is pending cancels it and starts a fresh one; every caller gets the outcome of
   * the latest. Resolves with the account at once when already signed in.
   */
  signIn(): Promise<OAuthAccount<Identity>>
  /**
   * Removes the stored session, then calls the provider's `revoke`. When the stored session
   * cannot be removed it rejects and stays signed in.
   */
  signOut(): Promise<OAuthAccount<Identity>>
  /**
   * Changes the client, or removes it (`undefined`, which leaves the account `unconfigured`).
   * A refresh token belongs to the client that issued it, so the stored session is removed
   * first (also one the start has not read yet), as `signOut` does: when it cannot be removed it
   * rejects and keeps both the client and the session. A sign-in under way is cancelled (it
   * rejects), and a refresh that answers after the change gives no token. Wins over a
   * `loadClient` still reading at start.
   */
  setClient(client: OAuthClient | undefined): Promise<OAuthAccount<Identity>>
}

/**
 * The access token could not be refreshed for now: the request failed or timed out without an
 * answer, or the provider answered with a server error (5xx). It usually ends when the network
 * or the provider comes back; the session is kept.
 */
export class OAuthTransientError extends Error {
  override name = 'OAuthTransientError'
}

const DEFAULT_SECRET_KEY = 'session'
const DEFAULT_EXPIRY_MARGIN_MS = 60_000
const DEFAULT_REFRESH_TIMEOUT_MS = 30_000
const DEFAULT_LIFETIME_S = 3600

/** What is kept across restarts: the refresh token and the account identity. */
interface StoredSession<Identity extends OAuthIdentity> {
  refreshToken: string
  identity: Identity
}

type State<Identity extends OAuthIdentity> =
  | { status: 'unconfigured' }
  | { status: 'signed-out'; error?: string }
  | { status: 'signing-in' }
  | { status: 'signed-in'; session: StoredSession<Identity>; error?: string }

/** A sign-in under way, and the one that replaced it when it was started again. */
interface SignInFlow<Identity extends OAuthIdentity> {
  controller: AbortController
  result: Promise<OAuthAccount<Identity>>
  replacedBy?: SignInFlow<Identity>
}

/**
 * `revoked`: the refresh grant is rejected; `refused`: the provider refuses the client;
 * `transient`: no answer (offline, a timeout) or a server error; `unavailable`: another error
 * answer, or one without an access token.
 */
type RefreshResult =
  | { kind: 'refreshed'; token: string; expiresAt: number }
  | { kind: 'revoked' }
  | { kind: 'refused'; error: string }
  | { kind: 'transient'; message: string }
  | { kind: 'unavailable' }

/**
 * An OAuth session for a plugin, built on the host's `signIn` (PKCE, the loopback redirect and
 * the code exchange). Call it while `register` runs: it reads the stored session in an
 * `onStart` hook (and checks it with a refresh without holding up the start), and refreshes an
 * expired access token in an `onResume` hook. The refresh token and the identity are kept as
 * JSON (`{ ...identity, refreshToken }`) under `secretKey` in the plugin's secret store, so the
 * user stays signed in across restarts. An unreadable or invalid stored session reads as
 * signed out.
 */
export function createOAuthSession<Identity extends OAuthIdentity>(
  { onStart, onResume, signIn: hostSignIn, secrets }: OAuthSessionContext,
  {
    provider,
    client: givenClient,
    loadClient,
    secretKey = DEFAULT_SECRET_KEY,
    onChange,
    fetch = globalThis.fetch,
    now = Date.now,
    expiryMarginMs = DEFAULT_EXPIRY_MARGIN_MS,
    refreshTimeoutMs = DEFAULT_REFRESH_TIMEOUT_MS
  }: OAuthSessionOptions<Identity>
): OAuthSession<Identity> {
  let client = givenClient
  let state: State<Identity> = client ? { status: 'signed-out' } : { status: 'unconfigured' }
  let access: { token: string; expiresAt: number } | undefined
  let signingIn: SignInFlow<Identity> | undefined
  /** How many sign-ins were started: the start's read of the stored session yields to them. */
  let signInsStarted = 0
  /** How many client changes were started: the start's reads yield to them too. */
  let clientChanges = 0
  /** The sign-ins' writes of the stored session, one after another. */
  let writes: Promise<unknown> = Promise.resolve()
  /** The refresh under way, and the session it refreshes. */
  let refreshing: { session: StoredSession<Identity>; result: Promise<RefreshResult> } | undefined

  const account = (): OAuthAccount<Identity> => {
    switch (state.status) {
      case 'signed-in': {
        const { session, error } = state
        return {
          ...session.identity,
          status: 'signed-in',
          ...(error === undefined ? {} : { error })
        } as OAuthAccount<Identity>
      }
      case 'signed-out':
        return state.error === undefined ? { status: 'signed-out' } : { status: 'signed-out', error: state.error }
      default:
        return { status: state.status }
    }
  }

  const setState = (next: State<Identity>): void => {
    state = next
    onChange?.(account())
  }

  /** When an access token valid for `expiresIn` seconds from now expires. */
  const expiresAt = (expiresIn: number | undefined): number => now() + (expiresIn ?? DEFAULT_LIFETIME_S) * 1000

  const parseSession = (value: string | undefined): StoredSession<Identity> | undefined => {
    if (value === undefined) return undefined
    try {
      const parsed: unknown = JSON.parse(value)
      if (typeof parsed !== 'object' || parsed === null) return undefined
      const { refreshToken, ...rest } = parsed as Record<string, unknown>
      if (typeof refreshToken !== 'string') return undefined
      const identity = provider.storedIdentity(rest)
      return identity === undefined ? undefined : { refreshToken, identity }
    } catch {
      return undefined
    }
  }

  const sessionFrom = (tokens: DesktopSignInTokens): StoredSession<Identity> => {
    if (!tokens.refreshToken) {
      throw new Error(`${provider.name} returned no refresh token, so the sign-in cannot be kept. Try again.`)
    }
    return { refreshToken: tokens.refreshToken, identity: provider.identity(tokens) }
  }

  /** Forgets the session, in memory and in the secret store. */
  const clearSession = async (): Promise<void> => {
    access = undefined
    setState({ status: 'signed-out' })
    try {
      await secrets.delete(secretKey)
    } catch {
      // Signed out in memory already; a later start reads what is left.
    }
  }

  const refresh = async ({ refreshToken }: StoredSession<Identity>, oauthClient: OAuthClient): Promise<RefreshResult> => {
    let response: Response
    try {
      response = await fetch(provider.tokenEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: oauthClient.clientId,
          ...(oauthClient.clientSecret === undefined ? {} : { client_secret: oauthClient.clientSecret })
        }).toString(),
        signal: AbortSignal.timeout(refreshTimeoutMs)
      })
    } catch {
      return { kind: 'transient', message: `${provider.name} cannot be reached to refresh the access token` }
    }
    if (response.status === 400 || response.status === 401) {
      const { error } = ((await response.json().catch(() => undefined)) ?? {}) as { error?: unknown }
      // A revoked or expired refresh token is answered with 400 `invalid_grant` (RFC 6749,
      // section 5.2). Any other refusal is about the client, which signing in again would not fix.
      if (response.status === 400 && error === 'invalid_grant') return { kind: 'revoked' }
      const code = typeof error === 'string' ? error : `HTTP ${response.status}`
      return {
        kind: 'refused',
        error: provider.clientRefused?.(code) ?? `${provider.name} refused the OAuth client (${code}).`
      }
    }
    if (response.status >= 500) {
      return { kind: 'transient', message: `${provider.name} failed to refresh the access token (HTTP ${response.status})` }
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

  /** Records the client error of the signed-in session, or clears it (`undefined`). */
  const setError = (session: StoredSession<Identity>, error: string | undefined): void => {
    if (state.status === 'signed-in' && state.error !== error) {
      setState(error === undefined ? { status: 'signed-in', session } : { status: 'signed-in', session, error })
    }
  }

  const accessToken = async ({ refresh: force = false } = {}): Promise<string | undefined> => {
    if (state.status !== 'signed-in' || !client) return undefined
    if (!force && access && access.expiresAt - expiryMarginMs > now()) return access.token
    const session = state.session
    if (refreshing?.session !== session) {
      const current = { session, result: refresh(session, client) }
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
      case 'refused':
        setError(session, result.error)
        return undefined
      case 'transient':
        throw new OAuthTransientError(result.message)
      case 'unavailable':
        return undefined
    }
  }

  const signInProvider = ({ clientId, clientSecret }: OAuthClient): DesktopSignInProvider => ({
    authorizationEndpoint: provider.authorizationEndpoint,
    tokenEndpoint: provider.tokenEndpoint,
    clientId,
    ...(clientSecret === undefined ? {} : { clientSecret }),
    scopes: provider.scopes,
    ...(provider.authorizationParams === undefined ? {} : { authorizationParams: provider.authorizationParams })
  })

  /**
   * Stores the session of a sign-in, after the writes of the sign-ins it replaced. A sign-in
   * replaced while it writes takes its write back: the one that replaced it decides what is
   * stored, even when it fails.
   */
  const store = (session: StoredSession<Identity>, signal: AbortSignal): Promise<void> => {
    const write = writes.then(async () => {
      if (signal.aborted) throw signal.reason
      // The refresh token comes last, so no identity key can take its place.
      await secrets.set(secretKey, JSON.stringify({ ...session.identity, refreshToken: session.refreshToken }))
      if (signal.aborted) {
        await secrets.delete(secretKey).catch(() => {})
        throw signal.reason
      }
    })
    writes = write.catch(() => {})
    return write
  }

  const runSignIn = async (oauthClient: OAuthClient, signal: AbortSignal): Promise<OAuthAccount<Identity>> => {
    setState({ status: 'signing-in' })
    try {
      const tokens = await hostSignIn(signInProvider(oauthClient), { signal })
      // A sign-in started again meanwhile replaced this one, even if this one finished.
      if (signal.aborted) throw signal.reason
      const session = sessionFrom(tokens)
      await store(session, signal)
      access = { token: tokens.accessToken, expiresAt: expiresAt(tokens.expiresIn) }
      setState({ status: 'signed-in', session })
      return account()
    } catch (error) {
      if (!signal.aborted) setState({ status: 'signed-out', error: errorMessage(error) })
      throw error
    }
  }

  /** The outcome of `flow`, or of the sign-in that replaced it. */
  const outcome = async (flow: SignInFlow<Identity>): Promise<OAuthAccount<Identity>> => {
    try {
      return await flow.result
    } catch (error) {
      if (flow.replacedBy) return outcome(flow.replacedBy)
      throw error
    }
  }

  const signIn = (): Promise<OAuthAccount<Identity>> => {
    if (!client) {
      return Promise.reject(new Error(`${provider.name} sign-in is not configured: no OAuth client was given.`))
    }
    if (state.status === 'signed-in') return Promise.resolve(account())
    signInsStarted++
    const controller = new AbortController()
    const flow: SignInFlow<Identity> = { controller, result: runSignIn(client, controller.signal) }
    if (signingIn) {
      signingIn.replacedBy = flow
      signingIn.controller.abort()
    }
    signingIn = flow
    const forget = (): void => {
      if (signingIn === flow) signingIn = undefined
    }
    flow.result.then(forget, forget)
    return outcome(flow)
  }

  /** Best effort: the session does not wait for the provider's revoke, and ignores a failure. */
  const revoke = (refreshToken: string): void => {
    try {
      Promise.resolve(provider.revoke?.(refreshToken, { signal: AbortSignal.timeout(refreshTimeoutMs) })).catch(() => {})
    } catch {
      // Best effort, like a revoke that rejects.
    }
  }

  const signOut = async (): Promise<OAuthAccount<Identity>> => {
    if (state.status !== 'signed-in') return account()
    const { refreshToken } = state.session
    // Removing the stored tokens is what signing out means: a failure leaves the session.
    await secrets.delete(secretKey)
    access = undefined
    setState({ status: 'signed-out' })
    revoke(refreshToken)
    return account()
  }

  const setClient = async (next: OAuthClient | undefined): Promise<OAuthAccount<Identity>> => {
    clientChanges++
    // Also when not signed in: a stored session the start has not read yet belongs to the
    // previous client. As in `signOut`, a failure keeps the session, and so its client.
    await secrets.delete(secretKey)
    if (state.status === 'signed-in') revoke(state.session.refreshToken)
    if (signingIn) {
      const flow = signingIn
      signingIn = undefined
      flow.controller.abort()
    }
    access = undefined
    client = next
    setState(next ? { status: 'signed-out' } : { status: 'unconfigured' })
    return account()
  }

  onStart(async () => {
    const clientChangesBefore = clientChanges
    if (!client && loadClient) {
      let loaded: OAuthClient | undefined
      try {
        loaded = await loadClient()
      } catch {
        // An unreadable client reads as none.
        loaded = undefined
      }
      // A client set meanwhile decides it.
      if (clientChanges !== clientChangesBefore || !loaded) return
      client = loaded
      setState({ status: 'signed-out' })
    }
    if (state.status === 'unconfigured') return
    const signInsBefore = signInsStarted
    let session: StoredSession<Identity> | undefined
    try {
      session = parseSession(await secrets.get(secretKey))
    } catch {
      // An unreadable store (no OS encryption, a damaged file) reads as signed out.
      session = undefined
    }
    // A sign-in or a client change started meanwhile decides the account, even once it failed.
    if (signInsStarted !== signInsBefore || clientChanges !== clientChangesBefore || state.status !== 'signed-out') return
    setState(session ? { status: 'signed-in', session } : { status: 'signed-out' })
    // Checks the stored session with the provider without holding up the start of the app.
    accessToken().catch(() => {})
  })

  onResume(() => {
    accessToken().catch(() => {})
  })

  return { account, accessToken, signIn, signOut, setClient }
}

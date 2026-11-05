import { describe, expect, it, vi } from 'vitest'
import {
  createOAuthSession,
  defineDesktopMain,
  OAuthTransientError,
  type DesktopSignInOptions,
  type DesktopSignInProvider,
  type DesktopSignInTokens,
  type OAuthAccount,
  type OAuthProvider,
  type OAuthSession,
  type OAuthSessionOptions
} from './main'
import { fakeDesktopMainContext } from './testing'

// The OAuth session, exercised at a plugin's main-module seam: a register function driven by
// the fake main context (shared secret map, faked `signIn`) and a fake token endpoint.

const NOW = Date.UTC(2026, 10, 3, 9, 0, 0)
const CLIENT = { clientId: 'client-id', clientSecret: 'client-secret' }

type Identity = { email: string }

interface FakeResponse {
  status: number
  body?: unknown
}
type Respond = (form: URLSearchParams, signal: AbortSignal | undefined) => FakeResponse | Promise<FakeResponse>

const refreshed =
  (token = 'access-2', expiresIn = 3600): Respond =>
  () => ({ status: 200, body: { access_token: token, expires_in: expiresIn } })

const tokens = (email = 'ada@example.com', refreshToken = 'refresh-1'): DesktopSignInTokens => ({
  accessToken: 'access-1',
  refreshToken,
  expiresIn: 3600,
  idToken: email
})

/** A provider that reads the email from the id token as is (a real one would decode it). */
const provider = (revoke = vi.fn()): OAuthProvider<Identity> & { revoke: typeof revoke } => ({
  name: 'Example',
  authorizationEndpoint: 'https://accounts.example.com/auth',
  tokenEndpoint: 'https://oauth2.example.com/token',
  scopes: ['openid', 'email'],
  authorizationParams: { access_type: 'offline' },
  identity: ({ idToken }) => {
    if (!idToken) throw new Error('Example returned no account email.')
    return { email: idToken }
  },
  storedIdentity: ({ email }) => (typeof email === 'string' ? { email } : undefined),
  revoke
})

async function started(
  options: {
    secretValues?: Map<string, string>
    respond?: Respond
    session?: Partial<OAuthSessionOptions<Identity>>
  } = {}
) {
  const secretValues = options.secretValues ?? new Map<string, string>()
  let respond = options.respond ?? refreshed()
  const requests: Array<{ url: string; form: URLSearchParams; signal?: AbortSignal }> = []
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const form = new URLSearchParams(String(init?.body ?? ''))
    const signal = init?.signal ?? undefined
    requests.push({ url: String(input), form, ...(signal ? { signal } : {}) })
    const { status, body } = await respond(form, signal)
    return new Response(JSON.stringify(body ?? {}), { status })
  }) as typeof globalThis.fetch
  const ctx = fakeDesktopMainContext(
    {
      signIn: vi.fn<(provider: DesktopSignInProvider, options?: DesktopSignInOptions) => Promise<DesktopSignInTokens>>(
        async () => tokens()
      )
    },
    { secretValues, spy: vi.fn }
  )
  const clock = { now: NOW }
  const changes: OAuthAccount<Identity>[] = []
  const oauthProvider = provider()
  let session!: OAuthSession<Identity>
  await defineDesktopMain((context) => {
    session = createOAuthSession(context, {
      provider: oauthProvider,
      client: CLIENT,
      fetch,
      now: () => clock.now,
      onChange: (account) => changes.push(account),
      ...options.session
    })
  })(ctx)
  for (const hook of ctx.hooks.start) await hook()
  const resume = async (): Promise<void> => {
    for (const hook of ctx.hooks.resume) await hook()
  }
  return {
    ctx,
    session,
    secretValues,
    requests,
    clock,
    changes,
    revoke: oauthProvider.revoke,
    resume,
    respondWith: (next: Respond) => void (respond = next)
  }
}

/** A session stored the way the Google Calendar plugin stored it before this helper existed. */
const storedSession = (): Map<string, string> =>
  new Map([['session', '{"refreshToken":"refresh-0","email":"ada@example.com"}']])

/** A token endpoint whose answer waits until `release` is called. */
function held(answer: FakeResponse) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { respond: (async () => (await gate, answer)) as Respond, release }
}

describe('createOAuthSession: signing in', () => {
  it('signs in with the provider and client, keeps the refresh token and identity in the secret store', async () => {
    const { ctx, session, secretValues } = await started()

    expect(await session.signIn()).toEqual({ status: 'signed-in', email: 'ada@example.com' })

    expect(ctx.signIn).toHaveBeenCalledWith(
      {
        authorizationEndpoint: 'https://accounts.example.com/auth',
        tokenEndpoint: 'https://oauth2.example.com/token',
        clientId: 'client-id',
        clientSecret: 'client-secret',
        scopes: ['openid', 'email'],
        authorizationParams: { access_type: 'offline' }
      },
      { signal: expect.any(AbortSignal) }
    )
    expect(JSON.parse(secretValues.get('session')!)).toEqual({
      refreshToken: 'refresh-1',
      email: 'ada@example.com'
    })
    expect(await session.accessToken()).toBe('access-1')
  })

  it('refuses tokens without a refresh token, which could not keep the session', async () => {
    const { ctx, session, secretValues } = await started()
    ctx.signIn.mockResolvedValueOnce({ ...tokens(), refreshToken: undefined })

    await expect(session.signIn()).rejects.toThrow(
      'Example returned no refresh token, so the sign-in cannot be kept. Try again.'
    )
    expect(secretValues.size).toBe(0)
    expect(session.account()).toEqual({
      status: 'signed-out',
      error: 'Example returned no refresh token, so the sign-in cannot be kept. Try again.'
    })
  })

  it('refuses a sign-in the provider cannot read an identity from', async () => {
    const { ctx, session, secretValues } = await started()
    ctx.signIn.mockResolvedValueOnce({ ...tokens(), idToken: undefined })

    await expect(session.signIn()).rejects.toThrow('Example returned no account email.')
    expect(secretValues.size).toBe(0)
    expect(session.account()).toEqual({ status: 'signed-out', error: 'Example returned no account email.' })
  })

  it('stays signed out when the secret store refuses the tokens', async () => {
    const { ctx, session } = await started()
    vi.mocked(ctx.secrets.set).mockRejectedValueOnce(new Error('no encryption'))

    await expect(session.signIn()).rejects.toThrow('no encryption')
    expect(session.account()).toEqual({ status: 'signed-out', error: 'no encryption' })
  })

  it('cancels a pending sign-in when a new one starts, and gives every caller the new outcome', async () => {
    const { ctx, session } = await started()
    ctx.signIn.mockImplementationOnce(
      (_provider, options) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('The sign-in was cancelled.'), { code: 'cancelled' }))
          )
        )
    )
    const abandoned = session.signIn()
    const firstSignal = ctx.signIn.mock.calls[0]![1]?.signal
    ctx.signIn.mockResolvedValueOnce(tokens('grace@example.com', 'refresh-2'))

    const fresh = session.signIn()

    expect(firstSignal?.aborted).toBe(true)
    expect(ctx.signIn).toHaveBeenCalledTimes(2)
    expect(await fresh).toEqual({ status: 'signed-in', email: 'grace@example.com' })
    expect(await abandoned).toEqual({ status: 'signed-in', email: 'grace@example.com' })
  })
  it('stores the refresh token over an identity key of the same name', async () => {
    const sneaky = { ...provider(), identity: () => ({ email: 'ada@example.com', refreshToken: 'not-it' }) as never }
    const { session, secretValues } = await started({ session: { provider: sneaky } })

    await session.signIn()

    expect(JSON.parse(secretValues.get('session')!)).toMatchObject({ refreshToken: 'refresh-1' })
  })

  it('leaves nothing stored when a sign-in restarted during its write then fails', async () => {
    const { ctx, session, secretValues } = await started()
    const write = held({ status: 200 })
    const set = ctx.secrets.set
    vi.mocked(set).mockImplementationOnce(async (key, value) => {
      await write.respond(new URLSearchParams(), undefined)
      secretValues.set(key, value)
    })
    const abandoned = session.signIn()
    await vi.waitFor(() => expect(set).toHaveBeenCalledOnce())
    ctx.signIn.mockRejectedValueOnce(new Error('The browser sign-in failed.'))

    const fresh = session.signIn()
    write.release()

    await expect(fresh).rejects.toThrow('The browser sign-in failed.')
    await expect(abandoned).rejects.toThrow('The browser sign-in failed.')
    expect(session.account()).toEqual({ status: 'signed-out', error: 'The browser sign-in failed.' })
    expect(secretValues.has('session')).toBe(false)
  })

  it('keeps the session of a sign-in that replaced one still writing its own', async () => {
    const { ctx, session, secretValues } = await started()
    const write = held({ status: 200 })
    const set = ctx.secrets.set
    vi.mocked(set).mockImplementationOnce(async (key, value) => {
      await write.respond(new URLSearchParams(), undefined)
      secretValues.set(key, value)
    })
    const abandoned = session.signIn()
    await vi.waitFor(() => expect(set).toHaveBeenCalledOnce())
    ctx.signIn.mockResolvedValueOnce(tokens('grace@example.com', 'refresh-2'))

    const fresh = session.signIn()
    setTimeout(write.release, 5)

    expect(await fresh).toEqual({ status: 'signed-in', email: 'grace@example.com' })
    expect(await abandoned).toEqual({ status: 'signed-in', email: 'grace@example.com' })
    expect(JSON.parse(secretValues.get('session')!)).toEqual({ refreshToken: 'refresh-2', email: 'grace@example.com' })
    expect(await session.accessToken()).toBe('access-1')
  })

  it('keeps the error of a sign-in that failed while the start still read the stored session', async () => {
    const read = held({ status: 200 })
    const ctx = fakeDesktopMainContext({ signIn: vi.fn(async () => tokens()) }, { spy: vi.fn })
    vi.mocked(ctx.secrets.get).mockImplementationOnce(async () => {
      await read.respond(new URLSearchParams(), undefined)
      return undefined
    })
    let session!: OAuthSession<Identity>
    await defineDesktopMain((context) => {
      session = createOAuthSession(context, { provider: provider(), client: CLIENT })
    })(ctx)
    const starting = Promise.all(ctx.hooks.start.map((hook) => hook()))
    vi.mocked(ctx.signIn).mockRejectedValueOnce(new Error('The browser sign-in failed.'))

    await expect(session.signIn()).rejects.toThrow('The browser sign-in failed.')
    read.release()
    await starting

    expect(session.account()).toEqual({ status: 'signed-out', error: 'The browser sign-in failed.' })
  })
})

describe('createOAuthSession: account states', () => {
  it('is unconfigured without a client: sign-in is refused and the host sign-in never runs', async () => {
    const { ctx, session, changes } = await started({ session: { client: undefined } })

    expect(session.account()).toEqual({ status: 'unconfigured' } satisfies OAuthAccount)
    await expect(session.signIn()).rejects.toThrow('Example sign-in is not configured: no OAuth client was given.')
    expect(ctx.signIn).not.toHaveBeenCalled()
    expect(changes).toEqual([])
  })

  it('goes from signed out, to signing in, to signed in, telling `onChange` each time', async () => {
    const { ctx, session, changes } = await started()
    let finish!: (value: DesktopSignInTokens) => void
    ctx.signIn.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    expect(session.account()).toEqual({ status: 'signed-out' })

    const pending = session.signIn()
    expect(session.account()).toEqual({ status: 'signing-in' })
    finish(tokens())
    await pending

    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(changes).toEqual([
      { status: 'signed-out' },
      { status: 'signing-in' },
      { status: 'signed-in', email: 'ada@example.com' }
    ])
  })
})

describe('createOAuthSession: across restarts', () => {
  it('stays signed in from a session stored in the layout plugins used before, without a new sign-in', async () => {
    const { ctx, session, requests } = await started({ secretValues: storedSession() })

    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(await session.accessToken()).toBe('access-2')
    expect(ctx.signIn).not.toHaveBeenCalled()
    expect(requests[0]!.url).toBe('https://oauth2.example.com/token')
    expect(Object.fromEntries(requests[0]!.form)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh-0',
      client_id: 'client-id',
      client_secret: 'client-secret'
    })
  })

  it('keeps the session for the next start of the plugin', async () => {
    const secretValues = new Map<string, string>()
    const first = await started({ secretValues })
    await first.session.signIn()

    const second = await started({ secretValues })

    expect(second.session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(second.ctx.signIn).not.toHaveBeenCalled()
  })

  it.each([
    ['not JSON', 'refresh-0'],
    ['no refresh token', '{"email":"ada@example.com"}'],
    ['no identity', '{"refreshToken":"refresh-0"}']
  ])('starts signed out from a stored session with %s', async (_name, stored) => {
    const { session } = await started({ secretValues: new Map([['session', stored]]) })

    expect(session.account()).toEqual({ status: 'signed-out' })
  })

  it('reads an unreadable secret store as signed out, without deleting it', async () => {
    const secretValues = storedSession()
    const ctx = fakeDesktopMainContext({}, { secretValues, spy: vi.fn })
    vi.mocked(ctx.secrets.get).mockRejectedValueOnce(new Error('Cannot read the secrets'))
    let session!: OAuthSession<Identity>
    await defineDesktopMain((context) => {
      session = createOAuthSession(context, { provider: provider(), client: CLIENT })
    })(ctx)
    for (const hook of ctx.hooks.start) await hook()

    expect(session.account()).toEqual({ status: 'signed-out' })
    expect(secretValues.has('session')).toBe(true)
  })

  it('uses the secret key it is given', async () => {
    const { session, secretValues } = await started({ session: { secretKey: 'account' } })

    await session.signIn()

    expect([...secretValues.keys()]).toEqual(['account'])
  })
})

describe('createOAuthSession: refreshing the access token', () => {
  it('refreshes the access token shortly before it expires, not earlier', async () => {
    const { session, requests, clock } = await started()
    await session.signIn()

    clock.now = NOW + 3600_000 - 60_000 - 1
    expect(await session.accessToken()).toBe('access-1')
    expect(requests).toHaveLength(0)

    clock.now = NOW + 3600_000 - 60_000
    expect(await session.accessToken()).toBe('access-2')
    expect(requests).toHaveLength(1)
  })

  it('refreshes before expiry when asked to, such as after the provider refused the token', async () => {
    const { session, requests } = await started()
    await session.signIn()

    expect(await session.accessToken({ refresh: true })).toBe('access-2')
    expect(requests).toHaveLength(1)
  })

  it('refreshes on resume once the access token expired', async () => {
    const { session, requests, clock, resume } = await started()
    await session.signIn()

    await resume()
    expect(requests).toHaveLength(0)
    clock.now += 3600_000
    await resume()

    await vi.waitFor(() => expect(requests).toHaveLength(1))
  })

  it('shares one refresh under way between concurrent callers', async () => {
    const { respond, release } = held({ status: 200, body: { access_token: 'access-2', expires_in: 3600 } })
    const { session, requests } = await started({ secretValues: storedSession(), respond })
    // The start hook already began checking the stored session.
    expect(requests).toHaveLength(1)

    const first = session.accessToken()
    const second = session.accessToken()
    release()

    expect(await Promise.all([first, second])).toEqual(['access-2', 'access-2'])
    expect(requests).toHaveLength(1)
  })

  it('gives up on a refresh request that does not answer in time, as transient', async () => {
    const hang: Respond = (_form, signal) =>
      new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))
    const { session, secretValues, requests } = await started({
      secretValues: storedSession(),
      respond: hang,
      session: { refreshTimeoutMs: 20 }
    })

    await expect(session.accessToken()).rejects.toBeInstanceOf(OAuthTransientError)

    expect(requests[0]!.signal?.aborted).toBe(true)
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(secretValues.has('session')).toBe(true)
  })

  it('reports a network failure as transient and stays signed in', async () => {
    const { session, secretValues } = await started({
      secretValues: storedSession(),
      respond: () => {
        throw new TypeError('fetch failed')
      }
    })

    const failure = session.accessToken({ refresh: true })

    await expect(failure).rejects.toBeInstanceOf(OAuthTransientError)
    await expect(failure).rejects.toThrow('Example cannot be reached to refresh the access token')
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(secretValues.has('session')).toBe(true)
  })

  it('treats a rejected refresh grant as revoked: signs out and clears the stored tokens', async () => {
    const { session, secretValues, changes, respondWith } = await started()
    await session.signIn()
    respondWith(() => ({ status: 400, body: { error: 'invalid_grant' } }))

    expect(await session.accessToken({ refresh: true })).toBeUndefined()

    expect(session.account()).toEqual({ status: 'signed-out' })
    expect(secretValues.has('session')).toBe(false)
    expect(changes.at(-1)).toEqual({ status: 'signed-out' })
  })

  it.each([
    ['401 invalid_client', { status: 401, body: { error: 'invalid_client' } }, 'invalid_client'],
    ['400 unauthorized_client', { status: 400, body: { error: 'unauthorized_client' } }, 'unauthorized_client'],
    ['401 without a body', { status: 401 }, 'HTTP 401']
  ])('stays signed in with an error when the provider refuses the client (%s)', async (_name, answer, code) => {
    const { session, secretValues, respondWith } = await started()
    await session.signIn()
    respondWith(() => answer)

    expect(await session.accessToken({ refresh: true })).toBeUndefined()

    expect(session.account()).toEqual({
      status: 'signed-in',
      email: 'ada@example.com',
      error: `Example refused the OAuth client (${code}).`
    })
    expect(secretValues.has('session')).toBe(true)

    respondWith(refreshed())
    expect(await session.accessToken({ refresh: true })).toBe('access-2')
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
  })

  it('words the refused-client error the way the provider asks', async () => {
    const { session, respondWith } = await started({
      session: { provider: { ...provider(), clientRefused: (code) => `Check the client (${code}).` } }
    })
    await session.signIn()
    respondWith(() => ({ status: 401, body: { error: 'invalid_client' } }))

    await session.accessToken({ refresh: true })

    expect(session.account()).toMatchObject({ error: 'Check the client (invalid_client).' })
  })

  it.each([500, 503])('reports a server error (%s) as transient and stays signed in', async (status) => {
    const { session, secretValues, respondWith } = await started()
    await session.signIn()
    respondWith(() => ({ status }))

    const failure = session.accessToken({ refresh: true })

    await expect(failure).rejects.toBeInstanceOf(OAuthTransientError)
    await expect(failure).rejects.toThrow(`Example failed to refresh the access token (HTTP ${status})`)
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(secretValues.has('session')).toBe(true)
  })

  it.each([
    ['a 404', { status: 404 }],
    ['an answer without an access token', { status: 200, body: {} }]
  ])('answers no token and keeps the session for %s', async (_name, answer) => {
    const { session, secretValues, respondWith } = await started()
    await session.signIn()
    respondWith(() => answer)

    expect(await session.accessToken({ refresh: true })).toBeUndefined()
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(secretValues.has('session')).toBe(true)
  })

  it('neither keeps nor gives a token refreshed for a session signed out meanwhile', async () => {
    const { respond, release } = held({ status: 200, body: { access_token: 'access-stale', expires_in: 3600 } })
    const { session } = await started({ secretValues: storedSession(), respond })
    const pending = session.accessToken()

    await session.signOut()
    release()

    expect(await pending).toBeUndefined()
    expect(await session.accessToken()).toBeUndefined()
  })

  it('answers no token while signed out, without a request', async () => {
    const { session, requests } = await started()

    expect(await session.accessToken()).toBeUndefined()
    expect(requests).toHaveLength(0)
  })
})

describe('createOAuthSession: identity types', () => {
  it('refuses an identity with a key the stored session or the account uses', () => {
    // @ts-expect-error `refreshToken` is the stored session's own key
    const refreshToken: OAuthProvider<{ email: string; refreshToken: string }> | undefined = undefined
    // @ts-expect-error `status` is the account's own key
    const status: OAuthProvider<{ email: string; status: string }> | undefined = undefined
    // @ts-expect-error `error` is the account's own key
    const error: OAuthProvider<{ email: string; error: string }> | undefined = undefined
    expect([refreshToken, status, error]).toEqual([undefined, undefined, undefined])
  })
})

describe('createOAuthSession: signing out', () => {
  it('clears the stored tokens, then calls the provider revoke step with the refresh token', async () => {
    const { session, secretValues, revoke } = await started({ secretValues: storedSession() })

    expect(await session.signOut()).toEqual({ status: 'signed-out' })

    expect(secretValues.has('session')).toBe(false)
    expect(revoke).toHaveBeenCalledExactlyOnceWith('refresh-0', { signal: expect.any(AbortSignal) })
    expect(await session.accessToken()).toBeUndefined()
  })

  it('gives the revoke step a signal that gives up after the request timeout', async () => {
    const { session, revoke } = await started({
      secretValues: storedSession(),
      session: { refreshTimeoutMs: 20 }
    })

    await session.signOut()

    const signal = revoke.mock.calls[0]![1]?.signal as AbortSignal
    expect(signal.aborted).toBe(false)
    await vi.waitFor(() => expect(signal.aborted).toBe(true))
  })

  it('signs out even when the revoke step fails', async () => {
    const revoke = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    const { session, secretValues } = await started({
      secretValues: storedSession(),
      session: { provider: { ...provider(), revoke } }
    })

    expect(await session.signOut()).toEqual({ status: 'signed-out' })
    expect(secretValues.has('session')).toBe(false)
  })

  it('stays signed in, without revoking, when the stored tokens cannot be removed', async () => {
    const { ctx, session, revoke } = await started({ secretValues: storedSession() })
    vi.mocked(ctx.secrets.delete).mockRejectedValueOnce(new Error('disk full'))

    await expect(session.signOut()).rejects.toThrow('disk full')
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(revoke).not.toHaveBeenCalled()
  })
})

describe('createOAuthSession: a client loaded at start or changed later', () => {
  const OTHER = { clientId: 'other-id' }

  it('reads the client from `loadClient` at start when none is given, then the stored session', async () => {
    const loadClient = vi.fn(async () => CLIENT)
    const { session, requests } = await started({
      secretValues: storedSession(),
      session: { client: undefined, loadClient }
    })

    expect(loadClient).toHaveBeenCalledOnce()
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    expect(requests[0]!.form.get('client_id')).toBe('client-id')
  })

  it('stays unconfigured, and leaves the stored session, when `loadClient` finds none or fails', async () => {
    for (const loadClient of [async () => undefined, async () => Promise.reject(new Error('unreadable'))]) {
      const { session, secretValues, changes } = await started({
        secretValues: storedSession(),
        session: { client: undefined, loadClient }
      })

      expect(session.account()).toEqual({ status: 'unconfigured' })
      expect(changes).toEqual([])
      expect(secretValues.has('session')).toBe(true)
    }
  })

  it('does not call `loadClient` when a client is given', async () => {
    const loadClient = vi.fn(async () => OTHER)
    const { session } = await started({ session: { loadClient } })

    expect(loadClient).not.toHaveBeenCalled()
    expect(session.account()).toEqual({ status: 'signed-out' })
  })

  it('leaves unconfigured once a client is set, and signs in with it', async () => {
    const { ctx, session, changes } = await started({ session: { client: undefined } })

    expect(await session.setClient(OTHER)).toEqual({ status: 'signed-out' })
    await session.signIn()

    expect(ctx.signIn).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ clientId: 'other-id' }),
      expect.anything()
    )
    expect(ctx.signIn.mock.calls[0]![0]).not.toHaveProperty('clientSecret')
    expect(changes[0]).toEqual({ status: 'signed-out' })
    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
  })

  it('goes back to unconfigured when the client is removed: sign-in is refused again', async () => {
    const { ctx, session } = await started()

    expect(await session.setClient(undefined)).toEqual({ status: 'unconfigured' })

    await expect(session.signIn()).rejects.toThrow('Example sign-in is not configured')
    expect(ctx.signIn).not.toHaveBeenCalled()
  })

  it('signs out when the client changes while signed in: the stored session is removed and revoked', async () => {
    const { session, secretValues, revoke, requests, respondWith } = await started({ secretValues: storedSession() })
    await vi.waitFor(() => expect(requests).toHaveLength(1))

    expect(await session.setClient(OTHER)).toEqual({ status: 'signed-out' })

    expect(secretValues.has('session')).toBe(false)
    expect(revoke).toHaveBeenCalledExactlyOnceWith('refresh-0', { signal: expect.any(AbortSignal) })
    respondWith(refreshed('access-3'))
    expect(await session.accessToken()).toBeUndefined()
  })

  it('keeps the client and the session when the stored session cannot be removed', async () => {
    const { ctx, session, revoke } = await started({ secretValues: storedSession() })
    vi.mocked(ctx.secrets.delete).mockRejectedValueOnce(new Error('disk full'))

    await expect(session.setClient(OTHER)).rejects.toThrow('disk full')

    expect(session.account()).toEqual({ status: 'signed-in', email: 'ada@example.com' })
    expect(revoke).not.toHaveBeenCalled()
  })

  it('cancels a sign-in under way: it rejects, nothing is stored, and the account is signed out', async () => {
    const { ctx, session, secretValues } = await started()
    let finish!: (value: DesktopSignInTokens) => void
    ctx.signIn.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    const pending = session.signIn()
    pending.catch(() => {})

    expect(await session.setClient(OTHER)).toEqual({ status: 'signed-out' })
    finish(tokens())

    await expect(pending).rejects.toThrow()
    expect(ctx.signIn.mock.calls[0]![1]?.signal?.aborted).toBe(true)
    expect(secretValues.has('session')).toBe(false)
    expect(session.account()).toEqual({ status: 'signed-out' })
  })

  it('gives no access token from a refresh that was under way when the client changed', async () => {
    const { session, requests, respondWith } = await started({ secretValues: storedSession() })
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    const { respond, release } = held({ status: 200, body: { access_token: 'access-old', expires_in: 3600 } })
    respondWith(respond)
    const token = session.accessToken({ refresh: true })

    await session.setClient(OTHER)
    release()

    expect(await token).toBeUndefined()
    expect(session.account()).toEqual({ status: 'signed-out' })
  })

  it('lets a client set while `loadClient` is still reading win over the loaded one', async () => {
    let finishLoad!: (client: typeof CLIENT) => void
    const loadClient = () => new Promise<typeof CLIENT>((resolve) => (finishLoad = resolve))
    const secretValues = storedSession()
    const ctx = fakeDesktopMainContext({ signIn: vi.fn(async () => tokens()) }, { secretValues, spy: vi.fn })
    let session!: OAuthSession<Identity>
    await defineDesktopMain((context) => {
      session = createOAuthSession(context, { provider: provider(), loadClient })
    })(ctx)
    const starting = Promise.all(ctx.hooks.start.map((hook) => hook()))

    await session.setClient(OTHER)
    finishLoad(CLIENT)
    await starting
    await session.signIn()

    expect(ctx.signIn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ clientId: 'other-id' }), expect.anything())
  })

  it('removes a stored session not yet read at start when the client changes', async () => {
    let finishLoad!: (client: typeof CLIENT) => void
    const loadClient = () => new Promise<typeof CLIENT>((resolve) => (finishLoad = resolve))
    const secretValues = storedSession()
    const ctx = fakeDesktopMainContext({}, { secretValues, spy: vi.fn })
    let session!: OAuthSession<Identity>
    await defineDesktopMain((context) => {
      session = createOAuthSession(context, { provider: provider(), loadClient })
    })(ctx)
    const starting = Promise.all(ctx.hooks.start.map((hook) => hook()))

    expect(await session.setClient(OTHER)).toEqual({ status: 'signed-out' })
    finishLoad(CLIENT)
    await starting

    expect(secretValues.has('session')).toBe(false)
    expect(session.account()).toEqual({ status: 'signed-out' })
  })
})

import { describe, expect, it, vi } from 'vitest'
import type {
  DesktopLifecycleHook,
  DesktopMainHandler,
  DesktopSignInOptions,
  DesktopSignInProvider,
  DesktopSignInTokens,
  DesktopTrayItem
} from '@nuxtbuilder/kit/main'
import { ACCOUNT_CHANNELS, type GoogleAccount } from './account'
import { createGoogleCalendarMain, type GoogleCalendarMainOptions } from './main'
import { registerGoogleSession } from './session'

// The Google session, exercised at the plugin's main-module seam: a fake context with a
// Map-backed secret store, a fake sign-in and a fake token endpoint.

const NOW = Date.UTC(2026, 10, 3, 9, 0, 0)
const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/settings' } }
const CLIENT = { clientId: 'client-id.apps.googleusercontent.com', clientSecret: 'client-secret' }
const SESSION_KEY = 'session'

/** An id token whose payload names `email` (the signature is not checked). */
function idToken(email: string): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'RS256' })}.${part({ email, sub: '42' })}.signature`
}

const tokens = (email = 'ada@example.com'): DesktopSignInTokens => ({
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresIn: 3600,
  idToken: idToken(email)
})

interface FakeResponse {
  status: number
  body: unknown
}

type Respond = (url: string, form: URLSearchParams) => FakeResponse | Promise<FakeResponse>

/** A fake `fetch` answering every request with `respond`, recording each request. */
function fakeFetch(respond: Respond): {
  fetch: typeof fetch
  requests: Array<{ url: string; form: URLSearchParams; signal?: AbortSignal | null }>
} {
  const requests: Array<{ url: string; form: URLSearchParams; signal?: AbortSignal | null }> = []
  const stub = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const form = new URLSearchParams(String(init?.body ?? ''))
    requests.push({ url, form, signal: init?.signal })
    const { status, body } = await respond(url, form)
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }) as unknown as typeof fetch
  return { fetch: stub, requests }
}

const refreshed: Respond = () => ({
  status: 200,
  body: { access_token: 'access-2', expires_in: 3600 }
})

/** A fake main-module context; `secrets` is backed by `stored`. */
function fakeContext(stored: Map<string, string>) {
  return {
    handle: vi.fn<(channel: string, handler: DesktopMainHandler) => void>(),
    onStart: vi.fn<(hook: DesktopLifecycleHook) => void>(),
    onStop: vi.fn<(hook: DesktopLifecycleHook) => void>(),
    onResume: vi.fn<(hook: DesktopLifecycleHook) => void>(),
    tray: { set: vi.fn<(items: readonly DesktopTrayItem[]) => void>(), clear: vi.fn() },
    alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
    openExternal: vi.fn(async () => {}),
    signIn: vi.fn<
      (provider: DesktopSignInProvider, options?: DesktopSignInOptions) => Promise<DesktopSignInTokens>
    >(
      async () => tokens()
    ),
    secrets: {
      get: vi.fn(async (key: string) => stored.get(key)),
      set: vi.fn(async (key: string, value: string) => {
        stored.set(key, value)
      }),
      delete: vi.fn(async (key: string) => {
        stored.delete(key)
      })
    },
    storage: { get: vi.fn(async () => undefined), set: vi.fn(async () => {}), delete: vi.fn(async () => {}) }
  }
}

interface Started {
  ctx: ReturnType<typeof fakeContext>
  stored: Map<string, string>
  requests: Array<{ url: string; form: URLSearchParams }>
  call: (channel: string, ...args: unknown[]) => Promise<unknown>
  resume: () => Promise<void>
  /** The labels and enabled flags of the plugin's tray items, as last set (none once cleared). */
  trayItems: () => Array<{ label: string; enabled: boolean }>
  /** Clicks the tray item labelled `label`. */
  click: (label: string) => void
  clock: { now: number }
  log: { error: ReturnType<typeof vi.fn> }
}

async function started(
  options: {
    stored?: Map<string, string>
    respond?: Respond
    google?: GoogleCalendarMainOptions['google']
  } = {}
): Promise<Started> {
  const { stored = new Map<string, string>(), respond = refreshed } = options
  // `google: undefined` means no OAuth client, not the default one.
  const google = 'google' in options ? options.google : CLIENT
  const ctx = fakeContext(stored)
  const { fetch, requests } = fakeFetch(respond)
  const clock = { now: NOW }
  const log = { error: vi.fn() }
  await createGoogleCalendarMain({
    meetings: [],
    log,
    now: () => clock.now,
    watchClock: () => () => {},
    google,
    fetch
  })(ctx)
  for (const [hook] of ctx.onStart.mock.calls) await hook()
  const handlers = new Map(ctx.handle.mock.calls)
  const call = async (channel: string, ...args: unknown[]): Promise<unknown> =>
    handlers.get(channel)!(EVENT, ...args)
  const resume = async (): Promise<void> => {
    for (const [hook] of ctx.onResume.mock.calls) await hook()
  }
  const lastItems = (): readonly DesktopTrayItem[] => {
    const setAt = ctx.tray.set.mock.invocationCallOrder.at(-1) ?? -1
    const clearedAt = ctx.tray.clear.mock.invocationCallOrder.at(-1) ?? -1
    return setAt > clearedAt ? ctx.tray.set.mock.calls.at(-1)![0] : []
  }
  const trayItems = (): Array<{ label: string; enabled: boolean }> =>
    lastItems().map(({ label, enabled }) => ({ label, enabled: enabled ?? true }))
  const click = (label: string): void => {
    lastItems()
      .find((item) => item.label === label)!
      .click()
  }
  return { ctx, stored, requests, call, resume, trayItems, click, clock, log }
}

const storedSession = (email = 'ada@example.com'): Map<string, string> =>
  new Map([[SESSION_KEY, JSON.stringify({ refreshToken: 'refresh-0', email })]])

const SIGN_IN = { label: 'Sign in to Google…', enabled: true }

describe('google-calendar session: signing in', () => {
  it('offers "Sign in to Google…" in the tray at start when no session is stored', async () => {
    const { trayItems, call } = await started()

    expect(trayItems()).toEqual([SIGN_IN])
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'signed-out' } satisfies GoogleAccount)
  })

  it('signs in from the tray with the Google desktop client, read-only calendar and identity scopes', async () => {
    const { ctx, click } = await started()

    click(SIGN_IN.label)

    await vi.waitFor(() => expect(ctx.signIn).toHaveBeenCalledOnce())
    expect(ctx.signIn).toHaveBeenCalledWith({
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      clientId: CLIENT.clientId,
      clientSecret: CLIENT.clientSecret,
      scopes: ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly'],
      authorizationParams: { access_type: 'offline', prompt: 'consent' }
    }, { signal: expect.any(AbortSignal) })
  })

  it('stores the session in its secret store and clears its tray item once signed in', async () => {
    const { ctx, stored, call, trayItems } = await started()

    expect(await call(ACCOUNT_CHANNELS.signIn)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com'
    } satisfies GoogleAccount)

    expect(JSON.parse(stored.get(SESSION_KEY)!)).toEqual({
      refreshToken: 'refresh-1',
      email: 'ada@example.com'
    })
    expect(trayItems()).toEqual([])
    expect(ctx.tray.clear).toHaveBeenCalled()
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com'
    })
  })
})

describe('google-calendar session: signing in, failures', () => {
  it('shows "Restart Google sign-in…" while the browser sign-in runs', async () => {
    const { ctx, call, trayItems } = await started()
    let finish!: (value: DesktopSignInTokens) => void
    ctx.signIn.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))

    const pending = call(ACCOUNT_CHANNELS.signIn)

    expect(trayItems()).toEqual([{ label: 'Restart Google sign-in…', enabled: true }])
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'signing-in' })
    finish(tokens())
    expect(await pending).toEqual({ status: 'signed-in', email: 'ada@example.com' })
  })

  /** Makes every `signIn` hang until its signal aborts, then reject as the host does. */
  const hangUntilCancelled = (ctx: ReturnType<typeof fakeContext>): void => {
    ctx.signIn.mockImplementation(
      (_provider, options) =>
        new Promise((_resolve, reject) =>
          options?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('The sign-in was cancelled.'), { code: 'cancelled' }))
          )
        )
    )
  }

  it.each([
    ['the tray', (s: Started) => s.click('Restart Google sign-in…')],
    ['Settings', (s: Started) => void s.call(ACCOUNT_CHANNELS.signIn)]
  ])('starts over from %s while a sign-in is pending: cancels it and starts a fresh one', async (_from, again) => {
    const s = await started()
    hangUntilCancelled(s.ctx)
    const abandoned = s.call(ACCOUNT_CHANNELS.signIn)
    const firstSignal = s.ctx.signIn.mock.calls[0]![1]?.signal

    s.ctx.signIn.mockImplementationOnce(async () => tokens('grace@example.com'))
    again(s)

    await vi.waitFor(() => expect(s.ctx.signIn).toHaveBeenCalledTimes(2))
    expect(firstSignal?.aborted).toBe(true)
    // The first caller gets the outcome of the sign-in that replaced its own.
    expect(await abandoned).toEqual({ status: 'signed-in', email: 'grace@example.com' })
    expect(await s.call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-in',
      email: 'grace@example.com'
    })
    expect(JSON.parse(s.stored.get(SESSION_KEY)!)).toMatchObject({ email: 'grace@example.com' })
  })

  it('does not let a cancelled sign-in sign out the one that replaced it', async () => {
    const s = await started()
    hangUntilCancelled(s.ctx)
    void s.call(ACCOUNT_CHANNELS.signIn).catch(() => {})

    void s.call(ACCOUNT_CHANNELS.signIn).catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(await s.call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'signing-in' })
    expect(s.trayItems()).toEqual([{ label: 'Restart Google sign-in…', enabled: true }])
  })

  it('reports a failed sign-in and stays signed out, ready to try again', async () => {
    const { ctx, stored, call, trayItems } = await started()
    ctx.signIn.mockRejectedValueOnce(new Error('The sign-in was cancelled or refused (access_denied).'))

    await expect(call(ACCOUNT_CHANNELS.signIn)).rejects.toThrow('access_denied')

    expect(trayItems()).toEqual([SIGN_IN])
    expect(stored.size).toBe(0)
    expect(await call(ACCOUNT_CHANNELS.signIn)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com'
    })
  })

  it('logs a sign-in started from the tray that fails, and shows why in the account', async () => {
    const { ctx, call, click, log } = await started()
    const failure = new Error('The sign-in was cancelled or refused (access_denied).')
    ctx.signIn.mockRejectedValueOnce(failure)

    click(SIGN_IN.label)

    await vi.waitFor(() => expect(log.error).toHaveBeenCalledWith('[google-calendar] cannot sign in to Google', failure))
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-out',
      error: 'The sign-in was cancelled or refused (access_denied).'
    })
    expect(await call(ACCOUNT_CHANNELS.signIn)).toEqual({ status: 'signed-in', email: 'ada@example.com' })
  })

  it('refuses tokens without a refresh token, which could not keep the session', async () => {
    const { ctx, stored, call } = await started()
    ctx.signIn.mockResolvedValueOnce({ ...tokens(), refreshToken: undefined })

    await expect(call(ACCOUNT_CHANNELS.signIn)).rejects.toThrow('Google returned no refresh token')
    expect(stored.size).toBe(0)
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-out',
      error: 'Google returned no refresh token, so the sign-in cannot be kept. Try again.'
    })
  })

  it('stays signed out when the secret store refuses the tokens', async () => {
    const { ctx, call, trayItems } = await started()
    ctx.secrets.set.mockRejectedValueOnce(new Error('the operating system offers no encryption'))

    await expect(call(ACCOUNT_CHANNELS.signIn)).rejects.toThrow('no encryption')
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-out',
      error: 'the operating system offers no encryption'
    })
    expect(trayItems()).toEqual([SIGN_IN])
  })
})

describe('google-calendar session: across restarts', () => {
  it('stays signed in from the stored session, checking it with a refresh at start', async () => {
    const { call, trayItems, requests, ctx } = await started({ stored: storedSession() })

    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com'
    })
    expect(trayItems()).toEqual([])
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    expect(requests[0]!.url).toBe('https://oauth2.googleapis.com/token')
    expect(Object.fromEntries(requests[0]!.form)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh-0',
      client_id: CLIENT.clientId,
      client_secret: CLIENT.clientSecret
    })
    expect(ctx.signIn).not.toHaveBeenCalled()
  })

  it('clears the session when Google refuses the refresh token (400 invalid_grant), and offers sign-in again', async () => {
    const { stored, call, trayItems, click, ctx } = await started({
      stored: storedSession(),
      respond: () => ({
        status: 400,
        body: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }
      })
    })

    await vi.waitFor(() => expect(trayItems()).toEqual([SIGN_IN]))
    expect(stored.has(SESSION_KEY)).toBe(false)
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'signed-out' })

    click(SIGN_IN.label)
    await vi.waitFor(() => expect(trayItems()).toEqual([]))
    expect(ctx.signIn).toHaveBeenCalledOnce()
    expect(JSON.parse(stored.get(SESSION_KEY)!)).toMatchObject({ refreshToken: 'refresh-1' })
  })

  it.each([
    ['401 invalid_client', { status: 401, body: { error: 'invalid_client' } }, 'invalid_client'],
    ['400 unauthorized_client', { status: 400, body: { error: 'unauthorized_client' } }, 'unauthorized_client']
  ])('keeps the session and reports a configuration error when Google refuses the OAuth client (%s)', async (_name, answer, code) => {
    const { stored, call, trayItems, ctx } = await started({ stored: storedSession(), respond: () => answer })

    const error = `Google refused this build's OAuth client (${code}). Check MAIN_VITE_GOOGLE_CLIENT_ID and MAIN_VITE_GOOGLE_CLIENT_SECRET.`
    await vi.waitFor(() =>
      expect(trayItems()).toEqual([{ label: 'Google sign-in is misconfigured', enabled: false }])
    )
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com',
      error
    })
    expect(stored.has(SESSION_KEY)).toBe(true)
    expect(ctx.signIn).not.toHaveBeenCalled()
  })

  it.each([
    ['offline', (): FakeResponse => { throw new TypeError('fetch failed') }],
    ['a server error', (): FakeResponse => ({ status: 503, body: {} })]
  ])('keeps the session when Google cannot be reached (%s)', async (_name, respond) => {
    const { stored, call, trayItems, requests } = await started({ stored: storedSession(), respond })

    await vi.waitFor(() => expect(requests).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(stored.has(SESSION_KEY)).toBe(true)
    expect(trayItems()).toEqual([])
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com'
    })
  })

  it('reads an unreadable secret store as signed out, without deleting it', async () => {
    const stored = storedSession()
    const ctx = fakeContext(stored)
    ctx.secrets.get.mockRejectedValueOnce(new Error('Cannot read the secrets of plugin "google-calendar"'))
    await createGoogleCalendarMain({
      meetings: [],
      watchClock: () => () => {},
      google: CLIENT,
      fetch: fakeFetch(refreshed).fetch
    })(ctx)
    for (const [hook] of ctx.onStart.mock.calls) await hook()

    expect(ctx.tray.set).toHaveBeenLastCalledWith([expect.objectContaining({ label: SIGN_IN.label })])
    expect(stored.has(SESSION_KEY)).toBe(true)
  })

  it('refreshes an expired access token on resume, and clears the session if Google refuses', async () => {
    let refuse = false
    const { stored, trayItems, requests, resume, clock } = await started({
      stored: storedSession(),
      respond: () =>
        refuse
          ? { status: 400, body: { error: 'invalid_grant' } }
          : { status: 200, body: { access_token: 'access-2', expires_in: 3600 } }
    })
    await vi.waitFor(() => expect(requests).toHaveLength(1))

    await resume()
    expect(requests).toHaveLength(1) // still valid

    clock.now += 3600 * 1000
    refuse = true
    await resume()
    await vi.waitFor(() => expect(trayItems()).toEqual([SIGN_IN]))
    expect(requests).toHaveLength(2)
    expect(stored.has(SESSION_KEY)).toBe(false)
  })
})

/** A token endpoint whose first refresh waits for `release`; later requests answer at once. */
function heldRefresh() {
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  let first = true
  const respond: Respond = async (url) => {
    if (url.endsWith('/revoke')) return { status: 200, body: {} }
    if (first) {
      first = false
      await held
      return { status: 200, body: { access_token: 'access-stale', expires_in: 3600 } }
    }
    return { status: 200, body: { access_token: 'access-2', expires_in: 3600 } }
  }
  return { respond, release }
}

/** The session module on its own, so a test can ask it for access tokens. */
async function sessionStarted(stored: Map<string, string>, respond: Respond) {
  const ctx = fakeContext(stored)
  const { fetch, requests } = fakeFetch(respond)
  const clock = { now: NOW }
  const session = registerGoogleSession(ctx, { client: CLIENT, fetch, now: () => clock.now, log: { error: vi.fn() } })
  for (const [hook] of ctx.onStart.mock.calls) await hook()
  const handlers = new Map(ctx.handle.mock.calls)
  const call = async (channel: string): Promise<unknown> => handlers.get(channel)!(EVENT)
  return { ctx, session, requests, call, clock }
}

describe('google-calendar session: a refresh under way while the session changes', () => {
  it('neither keeps nor returns a token refreshed for a session signed out meanwhile', async () => {
    const { respond, release } = heldRefresh()
    const { session, call, requests } = await sessionStarted(storedSession(), respond)
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    const pending = session.accessToken()

    await call(ACCOUNT_CHANNELS.signOut)
    await call(ACCOUNT_CHANNELS.signIn)
    release()

    expect(await pending).toBeUndefined()
    expect(await session.accessToken()).toBe('access-1')
  })

  it('refreshes a session signed in again with its own refresh token, not by joining the old refresh', async () => {
    const { respond, release } = heldRefresh()
    const { ctx, session, call, requests } = await sessionStarted(storedSession(), respond)
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    await call(ACCOUNT_CHANNELS.signOut)
    ctx.signIn.mockResolvedValueOnce({ ...tokens(), expiresIn: 0 })
    await call(ACCOUNT_CHANNELS.signIn)

    expect(await session.accessToken()).toBe('access-2')
    const refreshes = requests.filter(({ url }) => url.endsWith('/token'))
    expect(refreshes.map(({ form }) => form.get('refresh_token'))).toEqual(['refresh-0', 'refresh-1'])
    release()
  })

  it('gives every refresh request a timeout', async () => {
    const { requests } = await sessionStarted(storedSession(), refreshed)

    await vi.waitFor(() => expect(requests).toHaveLength(1))
    expect(requests[0]!.signal).toBeInstanceOf(AbortSignal)
  })
})

describe('google-calendar session: signing out', () => {
  it('removes the stored tokens, revokes them at Google and offers sign-in again', async () => {
    const { stored, call, trayItems, requests } = await started({ stored: storedSession() })
    await vi.waitFor(() => expect(requests).toHaveLength(1))

    expect(await call(ACCOUNT_CHANNELS.signOut)).toEqual({ status: 'signed-out' })

    expect(stored.has(SESSION_KEY)).toBe(false)
    expect(trayItems()).toEqual([SIGN_IN])
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    expect(requests[1]!.url).toBe('https://oauth2.googleapis.com/revoke')
    expect(Object.fromEntries(requests[1]!.form)).toEqual({ token: 'refresh-0' })
  })

  it('signs out even when Google cannot be reached to revoke', async () => {
    const { stored, call } = await started({
      stored: storedSession(),
      respond: (url) => {
        if (url.endsWith('/revoke')) throw new TypeError('fetch failed')
        return { status: 200, body: { access_token: 'access-2' } }
      }
    })

    expect(await call(ACCOUNT_CHANNELS.signOut)).toEqual({ status: 'signed-out' })
    expect(stored.has(SESSION_KEY)).toBe(false)
  })

  it('stays signed in when the stored tokens cannot be removed', async () => {
    const { ctx, call } = await started({ stored: storedSession() })
    ctx.secrets.delete.mockRejectedValueOnce(new Error('disk full'))

    await expect(call(ACCOUNT_CHANNELS.signOut)).rejects.toThrow('disk full')
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({
      status: 'signed-in',
      email: 'ada@example.com'
    })
  })
})

describe('google-calendar session: without an OAuth client', () => {
  it('is unconfigured: a disabled tray item, and sign-in is refused', async () => {
    const { call, trayItems, ctx } = await started({ google: undefined })

    expect(trayItems()).toEqual([{ label: 'Google sign-in is not configured', enabled: false }])
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'unconfigured' })
    await expect(call(ACCOUNT_CHANNELS.signIn)).rejects.toThrow(
      'Google sign-in is not configured: build the app with MAIN_VITE_GOOGLE_CLIENT_ID set.'
    )
    expect(ctx.signIn).not.toHaveBeenCalled()
  })
})

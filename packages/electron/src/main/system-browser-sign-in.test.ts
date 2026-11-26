import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  DesktopSignInOptions,
  DesktopSignInProvider,
  DesktopSignInTokens
} from '@nuxtbuilder/kit/main'
import { createSystemBrowserSignIn } from './system-browser-sign-in'

const PROVIDER: DesktopSignInProvider = {
  authorizationEndpoint: 'https://accounts.example.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.example.com/token',
  clientId: 'client-123',
  clientSecret: 'not-so-secret',
  scopes: ['openid', 'email', 'calendar.readonly'],
  authorizationParams: { access_type: 'offline', prompt: 'consent' }
}

const TOKEN_RESPONSE = {
  access_token: 'access-1',
  refresh_token: 'refresh-1',
  expires_in: 3599,
  id_token: 'id-1',
  scope: 'openid email calendar.readonly',
  token_type: 'Bearer'
}

interface Page {
  status: number
  body: string
}

/**
 * A fake system browser: records the URL it was asked to open, and lets the test play
 * the provider's redirect against the host's real loopback listener.
 */
interface FakeBrowser {
  opened: URL[]
  open: (url: string) => void
  authorizationUrl(): Promise<URL>
  redirect(params: Record<string, string>, path?: string): Promise<Page>
}

function fakeBrowser(): FakeBrowser {
  const opened: URL[] = []
  return {
    opened,
    open: vi.fn((url: string) => {
      opened.push(new URL(url))
    }),
    /** Waits until the browser was opened and returns the authorization URL. */
    async authorizationUrl(): Promise<URL> {
      await vi.waitFor(() => expect(opened).toHaveLength(1), { interval: 2 })
      return opened[0]!
    },
    /** Follows the provider's redirect to the loopback URI with `params`. */
    async redirect(params: Record<string, string>, path?: string): Promise<Page> {
      const auth = await this.authorizationUrl()
      const target = new URL(auth.searchParams.get('redirect_uri')!)
      if (path) target.pathname = path
      for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value)
      const response = await fetch(target)
      return { status: response.status, body: await response.text() }
    }
  }
}

type TokenRequest = { url: string; method: string; headers: Headers; body: URLSearchParams }

/** A fake token endpoint answering with `respond`, recording the requests it received. */
function fakeTokenEndpoint(
  respond: (init?: RequestInit) => Response | Promise<Response> = () =>
    Response.json(TOKEN_RESPONSE)
): { requests: TokenRequest[]; fetch: typeof fetch } {
  const requests: TokenRequest[] = []
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: new URLSearchParams(String(init?.body ?? ''))
    })
    return respond(init)
  })
  return { requests, fetch: fetchFn as unknown as typeof fetch }
}

function setup(
  options: {
    respond?: (init?: RequestInit) => Response | Promise<Response>
    timeoutMs?: number
  } = {}
): {
  browser: FakeBrowser
  tokens: { requests: TokenRequest[] }
  signIn: (
    provider: DesktopSignInProvider,
    options?: DesktopSignInOptions
  ) => Promise<DesktopSignInTokens>
} {
  const browser = fakeBrowser()
  const tokens = fakeTokenEndpoint(options.respond)
  const signIn = createSystemBrowserSignIn({
    openBrowser: browser.open,
    fetch: tokens.fetch,
    appName: 'Example App',
    timeoutMs: options.timeoutMs
  })
  return { browser, tokens, signIn }
}

const base64url = (buffer: Buffer): string => buffer.toString('base64url')

afterEach(() => {
  vi.useRealTimers()
})

describe('system-browser sign-in', () => {
  it('opens the browser with PKCE and state, takes the loopback redirect, exchanges the code and resolves', async () => {
    const { browser, tokens, signIn } = setup()

    const result = signIn(PROVIDER)
    const auth = await browser.authorizationUrl()
    const page = await browser.redirect({ code: 'code-1', state: auth.searchParams.get('state')! })

    await expect(result).resolves.toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 3599,
      idToken: 'id-1',
      scope: 'openid email calendar.readonly',
      tokenType: 'Bearer'
    })

    // The authorization request.
    expect(`${auth.origin}${auth.pathname}`).toBe(PROVIDER.authorizationEndpoint)
    const query = auth.searchParams
    expect(query.get('response_type')).toBe('code')
    expect(query.get('client_id')).toBe('client-123')
    expect(query.get('scope')).toBe('openid email calendar.readonly')
    expect(query.get('code_challenge_method')).toBe('S256')
    expect(query.get('access_type')).toBe('offline')
    expect(query.get('prompt')).toBe('consent')
    expect(query.get('state')).toMatch(/^[A-Za-z0-9_-]{32,}$/)
    const redirectUri = new URL(query.get('redirect_uri')!)
    expect(redirectUri.protocol).toBe('http:')
    expect(redirectUri.hostname).toBe('127.0.0.1')
    expect(Number(redirectUri.port)).toBeGreaterThan(0)

    // The token exchange proves it holds the verifier behind the challenge.
    expect(tokens.requests).toHaveLength(1)
    const [request] = tokens.requests
    expect(request!.url).toBe(PROVIDER.tokenEndpoint)
    expect(request!.method).toBe('POST')
    expect(request!.headers.get('content-type')).toBe('application/x-www-form-urlencoded')
    const body = request!.body
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('code')).toBe('code-1')
    expect(body.get('redirect_uri')).toBe(query.get('redirect_uri'))
    expect(body.get('client_id')).toBe('client-123')
    expect(body.get('client_secret')).toBe('not-so-secret')
    const verifier = body.get('code_verifier')!
    expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/)
    expect(query.get('code_challenge')).toBe(
      base64url(createHash('sha256').update(verifier).digest())
    )

    // The browser tab tells the user where to go next.
    expect(page.status).toBe(200)
    expect(page.body).toContain('You can return to Example App')
  })

  it('rejects a redirect whose state does not match, without exchanging the code', async () => {
    const { browser, tokens, signIn } = setup()

    const result = signIn(PROVIDER)
    const rejected = expect(result).rejects.toMatchObject({ code: 'state-mismatch' })
    const page = await browser.redirect({ code: 'code-1', state: 'forged' })

    await rejected
    expect(tokens.requests).toHaveLength(0)
    expect(page.status).toBe(400)
    expect(page.body).toContain('Return to Example App to try again')
  })

  it('rejects as denied when the provider redirects with an error, such as a refused consent', async () => {
    const { browser, tokens, signIn } = setup()

    const result = signIn(PROVIDER)
    const rejected = expect(result).rejects.toMatchObject({
      code: 'denied',
      message: 'The sign-in was cancelled or refused (access_denied).'
    })
    const state = (await browser.authorizationUrl()).searchParams.get('state')!
    const page = await browser.redirect({ error: 'access_denied', state })

    await rejected
    expect(tokens.requests).toHaveLength(0)
    expect(page.status).toBe(400)
  })

  it('rejects a redirect that carries no code', async () => {
    const { browser, tokens, signIn } = setup()

    const result = signIn(PROVIDER)
    const rejected = expect(result).rejects.toMatchObject({ code: 'invalid-response' })
    const state = (await browser.authorizationUrl()).searchParams.get('state')!
    await browser.redirect({ state })

    await rejected
    expect(tokens.requests).toHaveLength(0)
  })

  it('times out an abandoned sign-in, closes its listener, and a new sign-in works', async () => {
    const { browser, signIn } = setup({ timeoutMs: 200 })

    const abandoned = signIn(PROVIDER)
    const firstAuth = await browser.authorizationUrl()
    await expect(abandoned).rejects.toMatchObject({
      code: 'timeout',
      message: 'The sign-in was not completed in time.'
    })
    // Nothing listens on the abandoned redirect URI any more.
    await expect(fetch(firstAuth.searchParams.get('redirect_uri')!)).rejects.toThrow()

    browser.opened.length = 0
    const retry = signIn(PROVIDER)
    const auth = await browser.authorizationUrl()
    expect(auth.searchParams.get('state')).not.toBe(firstAuth.searchParams.get('state'))
    await browser.redirect({ code: 'code-2', state: auth.searchParams.get('state')! })
    await expect(retry).resolves.toMatchObject({ accessToken: 'access-1' })
  })

  it('cancels a sign-in when its signal aborts, closes its listener, and a new sign-in works', async () => {
    const { browser, signIn } = setup()
    const controller = new AbortController()

    const cancelled = signIn(PROVIDER, { signal: controller.signal })
    const firstAuth = await browser.authorizationUrl()
    controller.abort()
    await expect(cancelled).rejects.toMatchObject({
      code: 'cancelled',
      message: 'The sign-in was cancelled.'
    })
    await expect(fetch(firstAuth.searchParams.get('redirect_uri')!)).rejects.toThrow()

    browser.opened.length = 0
    const retry = signIn(PROVIDER)
    const auth = await browser.authorizationUrl()
    await browser.redirect({ code: 'code-2', state: auth.searchParams.get('state')! })
    await expect(retry).resolves.toMatchObject({ accessToken: 'access-1' })
  })

  it('does not start a sign-in whose signal already aborted', async () => {
    const { browser, signIn } = setup()

    await expect(signIn(PROVIDER, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      code: 'cancelled'
    })
    expect(browser.open).not.toHaveBeenCalled()
  })

  it('answers other paths with 404 and keeps waiting for the redirect', async () => {
    const { browser, signIn } = setup()

    const result = signIn(PROVIDER)
    const state = (await browser.authorizationUrl()).searchParams.get('state')!
    const favicon = await browser.redirect({}, '/favicon.ico')
    expect(favicon.status).toBe(404)

    await browser.redirect({ code: 'code-1', state })
    await expect(result).resolves.toMatchObject({ accessToken: 'access-1' })
  })

  describe('token exchange errors', () => {
    /** Runs a sign-in whose redirect is valid, against a token endpoint answering with `respond`. */
    async function signInAgainst(
      respond: () => Response | Promise<Response>
    ): Promise<{ error: unknown; page: Page }> {
      const { browser, signIn } = setup({ respond })
      const result = signIn(PROVIDER).catch((error: unknown) => error)
      const state = (await browser.authorizationUrl()).searchParams.get('state')!
      const page = await browser.redirect({ code: 'code-1', state })
      return { error: await result, page }
    }

    it('reports the OAuth error the token endpoint answers with', async () => {
      const { error, page } = await signInAgainst(() =>
        Response.json({ error: 'invalid_grant', error_description: 'Bad Request' }, { status: 400 })
      )
      expect(error).toMatchObject({
        name: 'SignInError',
        code: 'token-exchange',
        message: 'The token exchange failed: invalid_grant (Bad Request).'
      })
      expect(page.status).toBe(400)
      expect(page.body).toContain('Return to Example App to try again')
    })

    it('reports the HTTP status when the error has no OAuth body', async () => {
      const { error } = await signInAgainst(() => new Response('oops', { status: 502 }))
      expect(error).toMatchObject({
        code: 'token-exchange',
        message: 'The token exchange failed: HTTP 502.'
      })
    })

    it('reports a network failure and keeps its cause', async () => {
      const cause = new TypeError('fetch failed')
      const { error } = await signInAgainst(() => Promise.reject(cause))
      expect(error).toMatchObject({
        code: 'token-exchange',
        message: 'The token exchange failed: fetch failed.'
      })
      expect((error as Error).cause).toBe(cause)
    })

    it('reports a success response that carries no access token', async () => {
      const { error } = await signInAgainst(() => Response.json({ token_type: 'Bearer' }))
      expect(error).toMatchObject({
        code: 'token-exchange',
        message: 'The token exchange failed: the response carried no access token.'
      })
    })
  })

  it('rejects and closes its listener when the browser cannot be opened', async () => {
    let redirectUri = ''
    const cause = new Error('no default browser')
    const signIn = createSystemBrowserSignIn({
      openBrowser: (url) => {
        redirectUri = new URL(url).searchParams.get('redirect_uri')!
        return Promise.reject(cause)
      },
      fetch: fakeTokenEndpoint().fetch,
      appName: 'Example App'
    })

    const error = await signIn(PROVIDER).catch((e: unknown) => e)

    expect(error).toMatchObject({
      code: 'browser',
      message: 'The browser could not be opened: no default browser.'
    })
    expect((error as Error).cause).toBe(cause)
    await expect(fetch(redirectUri)).rejects.toThrow()
  })

  it('listens only once: the listener is closed after the redirect is answered', async () => {
    const { browser, signIn } = setup()

    const result = signIn(PROVIDER)
    const auth = await browser.authorizationUrl()
    await browser.redirect({ code: 'code-1', state: auth.searchParams.get('state')! })
    await result

    await expect(fetch(auth.searchParams.get('redirect_uri')!)).rejects.toThrow()
  })

  it('takes only the first redirect, even while its token exchange is still running', async () => {
    let answer: (response: Response) => void = () => {}
    const { browser, tokens, signIn } = setup({
      respond: () => new Promise<Response>((resolve) => (answer = resolve))
    })

    const result = signIn(PROVIDER)
    const state = (await browser.authorizationUrl()).searchParams.get('state')!
    const first = browser.redirect({ code: 'code-1', state })
    await vi.waitFor(() => expect(tokens.requests).toHaveLength(1), { interval: 2 })
    const second = await browser.redirect({ code: 'code-2', state })
    answer(Response.json(TOKEN_RESPONSE))

    expect(second.status).toBe(404)
    expect((await first).status).toBe(200)
    await expect(result).resolves.toMatchObject({ accessToken: 'access-1' })
    expect(tokens.requests).toHaveLength(1)
  })

  it('times out a token exchange that hangs, aborting the request and answering the tab', async () => {
    const { browser, signIn } = setup({
      // Time for the redirect to reach the listener first: on a loaded machine 200 ms ran out
      // before it connected, and the closing listener reset the browser's connection.
      timeoutMs: 2_000,
      respond: (init) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        )
    })

    const result = signIn(PROVIDER).catch((error: unknown) => error)
    const state = (await browser.authorizationUrl()).searchParams.get('state')!
    const page = await browser.redirect({ code: 'code-1', state })

    expect(await result).toMatchObject({ code: 'timeout' })
    expect(page.status).toBe(400)
  })
})

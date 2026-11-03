import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type {
  DesktopSignInErrorCode,
  DesktopSignInOptions,
  DesktopSignInProvider,
  DesktopSignInTokens
} from '@nuxtbuilder/kit/main'
import { errorMessage } from './error-message'

/** How long the user has to finish signing in before the flow gives up and frees its port. */
export const SIGN_IN_TIMEOUT_MS = 5 * 60_000

/** The loopback path the provider redirects to. */
const CALLBACK_PATH = '/callback'

export interface SystemBrowserSignInOptions {
  /** Opens a URL in the user's default browser (Electron `shell.openExternal`). */
  openBrowser(url: string): void | Promise<void>
  /** Sends the token request; injected so tests can fake the token endpoint. */
  fetch: typeof fetch
  /** Named on the page the browser shows once the redirect arrives. */
  appName: string
  /** Time the whole flow may take, from opening the browser to receiving the tokens. */
  timeoutMs?: number
}

/** A failed sign-in; `code` says why (see `DesktopSignInErrorCode`). */
export class SignInError extends Error {
  override name = 'SignInError'
  constructor(
    readonly code: DesktopSignInErrorCode,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, options)
  }
}

const base64url = (bytes: Buffer): string => bytes.toString('base64url')

const timedOut = (): SignInError =>
  new SignInError('timeout', 'The sign-in was not completed in time.')

const cancelled = (): SignInError => new SignInError('cancelled', 'The sign-in was cancelled.')

/** The host's system-browser sign-in, as plugins get it (`ctx.signIn`). */
export type SystemBrowserSignIn = (
  provider: DesktopSignInProvider,
  options?: DesktopSignInOptions
) => Promise<DesktopSignInTokens>

/**
 * Creates the host's system-browser sign-in (OAuth 2.0 authorization code with PKCE and
 * a loopback redirect, RFC 8252). Each call opens its own one-shot listener on
 * `127.0.0.1` on a random port; the listener closes once the redirect is answered, the
 * flow fails, the timeout passes or the caller's `signal` aborts, so an abandoned sign-in
 * never blocks the next one.
 */
export function createSystemBrowserSignIn({
  openBrowser,
  fetch,
  appName,
  timeoutMs = SIGN_IN_TIMEOUT_MS
}: SystemBrowserSignInOptions): SystemBrowserSignIn {
  return (provider, { signal } = {}) =>
    new Promise<DesktopSignInTokens>((resolve, reject) => {
      if (signal?.aborted) return reject(cancelled())
      const verifier = base64url(randomBytes(32))
      const challenge = base64url(createHash('sha256').update(verifier).digest())
      const state = base64url(randomBytes(32))
      let redirectUri = ''
      let settled = false
      // Set by the first redirect: any later one is not part of this sign-in.
      let received = false
      // Cancels a token exchange still running when the flow ends.
      const exchangeAbort = new AbortController()

      const server = createServer((request, response) => {
        void onRequest(request, response)
      })
      const timer = setTimeout(() => fail(timedOut()), timeoutMs)
      const onAbort = (): void => fail(cancelled())
      signal?.addEventListener('abort', onAbort, { once: true })

      /**
       * Stops listening. Once the redirect was answered, its response (sent with
       * `Connection: close`) finishes on its own and only idle sockets are dropped;
       * otherwise every socket goes, so an abandoned flow leaves nothing open.
       */
      function close(): void {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        exchangeAbort.abort()
        server.close()
        if (received) server.closeIdleConnections()
        else server.closeAllConnections()
      }
      function fail(error: SignInError): void {
        if (settled) return
        settled = true
        close()
        reject(error)
      }
      function succeed(tokens: DesktopSignInTokens): void {
        if (settled) return
        settled = true
        close()
        resolve(tokens)
      }

      async function onRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
        const url = new URL(request.url ?? '/', redirectUri)
        if (url.pathname !== CALLBACK_PATH || received || settled) {
          respond(response, 404, 'Not found', 'This page is not part of the sign-in.')
          return
        }
        received = true
        try {
          const code = readRedirect(url.searchParams)
          const tokens = await exchange(code)
          respond(
            response,
            200,
            'Signed in',
            `You are signed in. You can return to ${appName} and close this tab.`
          )
          succeed(tokens)
        } catch (error) {
          // After a timeout the flow already failed; the tab still gets an answer.
          const failure = settled ? timedOut() : (error as SignInError)
          respond(
            response,
            400,
            'Sign-in failed',
            `${failure.message} Return to ${appName} to try again.`
          )
          fail(failure)
        }
      }

      /** Returns the authorization code, or throws when the redirect cannot be trusted. */
      function readRedirect(query: URLSearchParams): string {
        if (query.get('state') !== state) {
          throw new SignInError(
            'state-mismatch',
            'The sign-in response did not match the sign-in that was started.'
          )
        }
        const error = query.get('error')
        if (error) {
          throw new SignInError('denied', `The sign-in was cancelled or refused (${error}).`)
        }
        const code = query.get('code')
        if (!code) {
          throw new SignInError('invalid-response', 'The sign-in response carried no code.')
        }
        return code
      }

      async function exchange(code: string): Promise<DesktopSignInTokens> {
        const body = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: provider.clientId,
          code_verifier: verifier
        })
        if (provider.clientSecret) body.set('client_secret', provider.clientSecret)
        let response: Response
        try {
          response = await fetch(provider.tokenEndpoint, {
            method: 'POST',
            headers: {
              'content-type': 'application/x-www-form-urlencoded',
              accept: 'application/json'
            },
            body: body.toString(),
            signal: exchangeAbort.signal
          })
        } catch (error) {
          throw exchangeError(errorMessage(error), error)
        }
        const raw = await readJson(response)
        if (!response.ok) {
          const reason =
            typeof raw?.error === 'string'
              ? typeof raw.error_description === 'string'
                ? `${raw.error} (${raw.error_description})`
                : raw.error
              : `HTTP ${response.status}`
          throw exchangeError(reason)
        }
        if (typeof raw?.access_token !== 'string' || raw.access_token === '') {
          throw exchangeError('the response carried no access token')
        }
        return toTokens(raw)
      }

      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo
        redirectUri = `http://127.0.0.1:${port}${CALLBACK_PATH}`
        const auth = new URL(provider.authorizationEndpoint)
        const params: Record<string, string> = {
          ...provider.authorizationParams,
          response_type: 'code',
          client_id: provider.clientId,
          redirect_uri: redirectUri,
          scope: provider.scopes.join(' '),
          state,
          code_challenge: challenge,
          code_challenge_method: 'S256'
        }
        for (const [key, value] of Object.entries(params)) auth.searchParams.set(key, value)
        Promise.resolve()
          .then(() => openBrowser(auth.toString()))
          .catch((error: unknown) =>
            fail(
              new SignInError(
                'browser',
                `The browser could not be opened: ${errorMessage(error)}.`,
                {
                  cause: error
                }
              )
            )
          )
      })
      // Without a listener, a failing `listen` would be an uncaught error in the main process.
      server.on('error', (error) =>
        fail(
          new SignInError(
            'loopback',
            `The sign-in could not listen for the redirect: ${error.message}.`,
            {
              cause: error
            }
          )
        )
      )
    })
}

const exchangeError = (reason: string, cause?: unknown): SignInError =>
  new SignInError('token-exchange', `The token exchange failed: ${reason}.`, { cause })

/** The response body as a JSON object, or `undefined` when it is not one. */
async function readJson(response: Response): Promise<Record<string, unknown> | undefined> {
  try {
    const value: unknown = await response.json()
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

function toTokens(raw: Record<string, unknown>): DesktopSignInTokens {
  const tokens: DesktopSignInTokens = { accessToken: String(raw.access_token) }
  if (typeof raw.refresh_token === 'string') tokens.refreshToken = raw.refresh_token
  if (typeof raw.expires_in === 'number') tokens.expiresIn = raw.expires_in
  if (typeof raw.id_token === 'string') tokens.idToken = raw.id_token
  if (typeof raw.scope === 'string') tokens.scope = raw.scope
  if (typeof raw.token_type === 'string') tokens.tokenType = raw.token_type
  return tokens
}

function respond(response: ServerResponse, status: number, title: string, message: string): void {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'close'
  })
  response.end(
    `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>` +
      `<body style="font-family: system-ui, sans-serif; margin: 4rem auto; max-width: 32rem">` +
      `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></body></html>`
  )
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

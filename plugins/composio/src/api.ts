// Composio's REST API (v3.1), the few calls the plugin makes, with the user's key in `x-api-key`.
// Plain `fetch`, no SDK (kit ADR 0014). An error never repeats the key.
import { COMPOSIO_API } from './composio'

/** How long one request may take. */
export const REQUEST_TIMEOUT_MS = 30_000

/** A request Composio answered with an error status. */
export class ComposioError extends Error {
  constructor(
    message: string,
    readonly status: number,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = 'ComposioError'
  }
}

interface Request {
  query?: Record<string, string>
  body?: unknown
  signal?: AbortSignal
}

export interface ComposioApi {
  /** Resolves when Composio accepts the key. */
  check(userId: string, signal?: AbortSignal): Promise<void>
  /** The user's connected accounts, as Composio answers them (`items`). */
  accounts(userId: string, signal?: AbortSignal): Promise<unknown[]>
  /** Makes a session for the user; answers its id. */
  createSession(userId: string, signal?: AbortSignal): Promise<string>
  /** Starts connecting `toolkit` in the session; answers the Connect Link and the new account's id. */
  link(session: string, toolkit: string, signal?: AbortSignal): Promise<{ redirectUrl: unknown; accountId: unknown }>
  /** Composio's answer to a tool search in the session. */
  search(session: string, query: string, signal?: AbortSignal): Promise<Record<string, unknown>>
  /** The tools of the slugs, as Composio answers them (`items`). */
  tools(slugs: readonly string[], signal?: AbortSignal): Promise<unknown[]>
  /** Composio's answer to running a tool in the session. */
  execute(session: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>>
  /** Deletes the connected account `id`. */
  deleteAccount(id: string, signal?: AbortSignal): Promise<void>
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** The message in a Composio error body, `{ error: { message } }`, if any. */
function messageOf(body: unknown): string | undefined {
  const error = record(body).error
  const message = typeof error === 'string' ? error : record(error).message
  return typeof message === 'string' && message.trim() !== '' ? message.trim().slice(0, 500) : undefined
}

export function createComposioApi(fetch: typeof globalThis.fetch, key: string): ComposioApi {
  /** `text` with the key taken out, should Composio ever repeat it. */
  const redacted = (text: string): string => text.split(key).join('[key]')

  async function request(method: string, path: string, { query, body, signal }: Request = {}): Promise<unknown> {
    const url = new URL(`${COMPOSIO_API}${path}`)
    for (const [name, value] of Object.entries(query ?? {})) url.searchParams.set(name, value)
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    let response: Response
    try {
      response = await fetch(url, {
        method,
        headers: { 'x-api-key': key, accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      })
    } catch (cause) {
      if (signal?.aborted) throw new Error('The Composio request was stopped.', { cause })
      if (timeout.aborted) throw new Error('Composio did not answer in time.', { cause })
      throw new Error('Could not reach Composio. Check the network.', { cause })
    }
    let answer: unknown
    try {
      answer = await response.json()
    } catch {
      answer = undefined
    }
    if (response.ok) return answer
    if (response.status === 401) {
      throw new ComposioError('Composio refused the key. Check it in Settings → Integrations.', 401)
    }
    const message = messageOf(answer)
    if (response.status === 403) {
      throw new ComposioError(
        redacted(`The Composio key lacks a permission this needs${message ? `: ${message}` : '.'}`),
        403
      )
    }
    throw new ComposioError(
      redacted(`Composio answered ${response.status}${message ? `: ${message}` : '.'}`),
      response.status
    )
  }

  const items = (answer: unknown): unknown[] => {
    const list = record(answer).items
    return Array.isArray(list) ? list : []
  }

  return {
    async check(userId, signal) {
      await request('GET', '/connected_accounts', { query: { user_ids: userId, limit: '1' }, signal })
    },

    async accounts(userId, signal) {
      return items(await request('GET', '/connected_accounts', { query: { user_ids: userId, limit: '100' }, signal }))
    },

    async createSession(userId, signal) {
      const answer = await request('POST', '/tool_router/session', {
        // Only what the plugin asks for: no agent-side connection tools, no code workbench, and no
        // runs on Composio's own paid accounts.
        body: { user_id: userId, manage_connections: { enable: false }, workbench: { enable: false }, instant: false },
        signal
      })
      const id = record(answer).session_id
      if (typeof id !== 'string' || id === '') throw new Error('Composio did not answer a session id.')
      return id
    },

    async link(session, toolkit, signal) {
      const answer = record(
        await request('POST', `/tool_router/session/${encodeURIComponent(session)}/link`, { body: { toolkit }, signal })
      )
      return { redirectUrl: answer.redirect_url, accountId: answer.connected_account_id }
    },

    async search(session, query, signal) {
      return record(
        await request('POST', `/tool_router/session/${encodeURIComponent(session)}/search`, {
          body: { queries: [{ use_case: query }] },
          signal
        })
      )
    },

    async tools(slugs, signal) {
      if (slugs.length === 0) return []
      return items(await request('GET', '/tools', { query: { tool_slugs: slugs.join(','), limit: String(slugs.length) }, signal }))
    },

    async execute(session, body, signal) {
      return record(await request('POST', `/tool_router/session/${encodeURIComponent(session)}/execute`, { body, signal }))
    },

    async deleteAccount(id, signal) {
      await request('DELETE', `/connected_accounts/${encodeURIComponent(id)}`, { signal })
    }
  }
}

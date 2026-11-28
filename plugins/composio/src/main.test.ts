import { describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createComposioMain } from './main'
import { COMPOSIO_API, COMPOSIO_CHANNELS } from './composio'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const KEY = 'ak_test_0123456789'
const USER = 'nuxtbuilder-user-1'

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const account = (id: string, toolkit: string, extra: Record<string, unknown> = {}) => ({
  id,
  toolkit: { slug: toolkit },
  auth_config: { id: 'ac_1', is_composio_managed: true },
  status: 'ACTIVE',
  alias: null,
  word_id: `${toolkit}_red-castle`,
  is_disabled: false,
  created_at: '2026-11-28T10:00:00Z',
  updated_at: '2026-11-28T10:00:00Z',
  // A connection's state can hold credentials: it must never reach a page or the model.
  state: { authScheme: 'OAUTH2', val: { proxy_password: 'state-secret' } },
  ...extra
})

const LIST_ISSUES = {
  toolkit: 'linear',
  tool_slug: 'LINEAR_LIST_LINEAR_ISSUES',
  description: 'Lists issues',
  input_schema: { type: 'object', properties: { first: { type: 'integer' } } },
  hasFullSchema: true
}

interface FakeOptions {
  key?: string
  accounts?: unknown[]
  /** What execute answers. */
  execute?: Record<string, unknown>
  /** Sessions Composio no longer knows. */
  goneSessions?: Set<string>
  /** The keys it accepts, besides `key`. */
  otherKeys?: string[]
  /** Held before answering the first session it makes. */
  holdFirstSession?: Promise<void>
  /** Execute answers 404, as for a tool Composio does not know. */
  executeNotFound?: boolean
  /** Execute answers only once the request is stopped. */
  hangExecute?: boolean
  /** The accounts in pages, by cursor, instead of `accounts`. */
  accountPages?: unknown[][]
}

/** A Composio backend that accepts `KEY`; every request is recorded. */
function fakeComposio({
  key = KEY,
  accounts = [account('ca_1', 'linear')],
  execute,
  goneSessions = new Set(),
  otherKeys = [],
  holdFirstSession,
  executeNotFound = false,
  hangExecute = false,
  accountPages
}: FakeOptions = {}) {
  const requests: Array<{ method: string; url: URL; body: unknown; init: RequestInit; key: string | null }> = []
  /** Session id → the key it was made with. */
  const sessionKeys = new Map<string, string>()
  let sessions = 0
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    const sentKey = new Headers(init.headers).get('x-api-key')
    requests.push({ method, url, body, init, key: sentKey })
    const aborted = (): never => {
      throw new DOMException('The operation was aborted.', 'AbortError')
    }
    if (init.signal?.aborted) aborted()
    if (sentKey !== key && !otherKeys.includes(sentKey ?? '')) {
      return json({ error: { message: `Invalid API key ${sentKey}`, status: 401 } }, 401)
    }
    const path = url.pathname.replace('/api/v3.1', '')
    const session = /^\/tool_router\/session\/([^/]+)\/(\w+)$/.exec(path)
    if (session && goneSessions.has(session[1]!)) return json({ error: { message: 'Session not found', status: 404 } }, 404)
    const sessionInfo = /^\/tool_router\/session\/([^/]+)$/.exec(path)
    if (method === 'GET' && sessionInfo) {
      return goneSessions.has(sessionInfo[1]!)
        ? json({ error: { message: 'Session not found', status: 404 } }, 404)
        : json({ session_id: sessionInfo[1] })
    }
    if (method === 'GET' && path === '/connected_accounts') {
      if (!accountPages) return json({ items: accounts, next_cursor: null })
      const page = Number(url.searchParams.get('cursor') ?? '0')
      return json({ items: accountPages[page], next_cursor: page + 1 < accountPages.length ? String(page + 1) : null })
    }
    if (method === 'POST' && path === '/tool_router/session') {
      const id = `trs_${++sessions}`
      sessionKeys.set(id, sentKey!)
      if (sessions === 1 && holdFirstSession) {
        await Promise.race([holdFirstSession, new Promise((resolve) => init.signal?.addEventListener('abort', resolve))])
        if (init.signal?.aborted) aborted()
      }
      return json({ session_id: id, mcp: {} }, 201)
    }
    if (method === 'POST' && session?.[2] === 'link') {
      return json({ link_token: 'lt', redirect_url: 'https://connect.composio.dev/link/lk_1', connected_account_id: 'ca_new' }, 201)
    }
    if (method === 'POST' && session?.[2] === 'search') {
      return json({
        success: true,
        error: null,
        results: [{ index: 1, use_case: body.queries[0].use_case, primary_tool_slugs: ['LINEAR_LIST_LINEAR_ISSUES', 'LINEAR_CREATE_LINEAR_ISSUE'], related_tool_slugs: [], toolkits: ['linear'] }],
        toolkit_connection_statuses: [{ toolkit: 'linear', description: 'Linear', has_active_connection: true, status_message: 'ok', current_user_info: { email: 'me@x' } }],
        tool_schemas: {
          LINEAR_LIST_LINEAR_ISSUES: LIST_ISSUES,
          LINEAR_CREATE_LINEAR_ISSUE: { toolkit: 'linear', tool_slug: 'LINEAR_CREATE_LINEAR_ISSUE', description: 'Creates an issue', hasFullSchema: false, schemaRef: {} }
        }
      })
    }
    if (method === 'GET' && path === '/tools') {
      return json({
        items: (url.searchParams.get('tool_slugs') ?? '').split(',').map((slug) => ({
          slug,
          name: slug,
          description: `About ${slug}`,
          toolkit: { slug: 'linear' },
          input_parameters: { type: 'object', properties: { title: { type: 'string' } } },
          tags: []
        }))
      })
    }
    if (method === 'POST' && session?.[2] === 'execute') {
      if (executeNotFound) return json({ error: { message: 'Tool not found', status: 404 } }, 404)
      if (hangExecute) {
        await new Promise((resolve) => init.signal?.addEventListener('abort', resolve))
        throw new DOMException('The operation was aborted.', 'AbortError')
      }
      return json(execute ?? { result_type: 'completed', data: { issues: [{ id: 'LIN-1' }] }, error: null, log_id: 'log_1' })
    }
    if (method === 'DELETE' && path.startsWith('/connected_accounts/')) return json({ success: true })
    return json({ error: { message: 'Not found' } }, 404)
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, requests, sessionKeys }
}

async function setup({ fake = fakeComposio(), key }: { fake?: ReturnType<typeof fakeComposio>; key?: string } = {}) {
  const secretValues = new Map<string, string>()
  const storedValues = new Map<string, unknown>()
  const openExternal = vi.fn<(url: string) => Promise<void>>(async () => {})
  const ctx = fakeDesktopMainContext({ openExternal }, { secretValues, storedValues })
  let ids = 0
  await createComposioMain({ fetch: fake.fetch, newUserId: () => `nuxtbuilder-user-${++ids}` })(ctx)
  const call = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler for ${channel}`)
    return handler(EVENT, ...args)
  }
  if (key !== undefined) await call(COMPOSIO_CHANNELS.setKey, key)
  const run = (name: string, input: unknown, signal = new AbortController().signal) =>
    ctx.runAction(name, input, { signal })
  return { ctx, call, run, secretValues, storedValues, openExternal, requests: fake.requests }
}

const everything = (s: Awaited<ReturnType<typeof setup>>): string =>
  JSON.stringify([...s.storedValues.values()])

describe('the Composio key', () => {
  it('is not set at first', async () => {
    const { call } = await setup()
    expect(await call(COMPOSIO_CHANNELS.connection)).toEqual({ status: 'none' })
  })

  it('is checked with Composio, kept in the secrets and never answered', async () => {
    const s = await setup()
    expect(await s.call(COMPOSIO_CHANNELS.setKey, `  ${KEY} `)).toEqual({ status: 'connected' })
    expect(s.requests[0]!.url.href).toMatch(/^https:\/\/backend\.composio\.dev\/api\/v3\.1\/connected_accounts\?/)
    expect([...s.secretValues.values()]).toContain(KEY)
    expect(everything(s)).not.toContain(KEY)
    expect(JSON.stringify(await s.call(COMPOSIO_CHANNELS.connection))).not.toContain(KEY)
  })

  it('is refused when Composio refuses it, without repeating it, and nothing is kept', async () => {
    const s = await setup()
    const error = await s.call(COMPOSIO_CHANNELS.setKey, 'ak_wrong_secret').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/refused the key/)
    expect((error as Error).message).not.toContain('ak_wrong_secret')
    expect(s.secretValues.size).toBe(0)
    expect(await s.call(COMPOSIO_CHANNELS.connection)).toEqual({ status: 'none' })
  })

  it('is refused before any request when malformed', async () => {
    const s = await setup()
    await expect(s.call(COMPOSIO_CHANNELS.setKey, 'uak_123')).rejects.toThrow(/project API key/)
    expect(s.requests).toHaveLength(0)
  })

  it('is removed with the session made for it', async () => {
    const s = await setup({ key: KEY })
    await s.call(COMPOSIO_CHANNELS.connect, 'notion')
    expect(await s.call(COMPOSIO_CHANNELS.removeKey)).toEqual({ status: 'none' })
    expect(s.secretValues.size).toBe(0)
    expect(everything(s)).not.toContain('trs_')
  })
})

describe('the user id', () => {
  it('is made once and sent on every user\'s call', async () => {
    const s = await setup({ key: KEY })
    await s.call(COMPOSIO_CHANNELS.accounts)
    await s.call(COMPOSIO_CHANNELS.accounts)
    const ids = s.requests.filter((r) => r.url.pathname.endsWith('/connected_accounts')).map((r) => r.url.searchParams.getAll('user_ids'))
    expect(ids.every((list) => list.length === 1 && list[0] === USER)).toBe(true)
  })
})

describe('the connected accounts', () => {
  it('are none without a key, and ask Composio nothing', async () => {
    const s = await setup()
    expect(await s.call(COMPOSIO_CHANNELS.accounts)).toEqual([])
    expect(s.requests).toHaveLength(0)
  })

  it('are read page by page', async () => {
    const s = await setup({
      fake: fakeComposio({ accountPages: [[account('ca_1', 'linear')], [account('ca_2', 'notion')]] }),
      key: KEY
    })
    expect(((await s.call(COMPOSIO_CHANNELS.accounts)) as Array<{ id: string }>).map((a) => a.id)).toEqual(['ca_1', 'ca_2'])
  })

  it('are the user\'s own, without their state', async () => {
    const s = await setup({
      fake: fakeComposio({ accounts: [account('ca_1', 'linear'), account('ca_2', 'notion', { alias: 'work', status: 'INITIATED' })] }),
      key: KEY
    })
    const answer = await s.call(COMPOSIO_CHANNELS.accounts)
    expect(answer).toEqual([
      { id: 'ca_1', toolkit: 'linear', label: 'linear_red-castle', status: 'ACTIVE' },
      { id: 'ca_2', toolkit: 'notion', label: 'work', status: 'INITIATED' }
    ])
    expect(JSON.stringify(answer)).not.toContain('state-secret')
  })

  it('connect an app by opening Composio\'s Connect Link in the browser, from one session', async () => {
    const s = await setup({ key: KEY })
    expect(await s.call(COMPOSIO_CHANNELS.connect, 'notion')).toEqual({ accountId: 'ca_new' })
    await s.call(COMPOSIO_CHANNELS.connect, 'slack')
    expect(s.openExternal).toHaveBeenCalledWith('https://connect.composio.dev/link/lk_1')
    const made = s.requests.filter((r) => r.url.pathname.endsWith('/tool_router/session'))
    expect(made).toHaveLength(1)
    expect(made[0]!.body).toEqual({ user_id: USER, manage_connections: { enable: false }, workbench: { enable: false }, instant: false })
    expect(s.requests.filter((r) => r.url.pathname.endsWith('/link')).map((r) => r.body)).toEqual([{ toolkit: 'notion' }, { toolkit: 'slack' }])
  })

  it('refuse a malformed app, asking Composio nothing', async () => {
    const s = await setup({ key: KEY })
    const before = s.requests.length
    await expect(s.call(COMPOSIO_CHANNELS.connect, '../admin')).rejects.toThrow(/app/)
    expect(s.requests).toHaveLength(before)
  })

  it('open only a Connect Link on Composio\'s own HTTPS site', async () => {
    const fake = fakeComposio()
    const fetch = fake.fetch
    const evil = vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
      String(input).endsWith('/link')
        ? json({ redirect_url: 'file:///Applications/Calculator.app', connected_account_id: 'ca_x' }, 201)
        : fetch(input, init)
    )
    const s = await setup({ fake: { ...fake, fetch: evil as unknown as typeof globalThis.fetch }, key: KEY })
    await expect(s.call(COMPOSIO_CHANNELS.connect, 'notion')).rejects.toThrow(/link/)
    expect(s.openExternal).not.toHaveBeenCalled()
  })

  it('make a new session when Composio forgot the saved one', async () => {
    const s = await setup({ fake: fakeComposio({ goneSessions: new Set(['trs_1']) }), key: KEY })
    expect(await s.call(COMPOSIO_CHANNELS.connect, 'notion')).toEqual({ accountId: 'ca_new' })
    expect(s.requests.filter((r) => r.url.pathname.endsWith('/tool_router/session'))).toHaveLength(2)
  })

  it('never use a session made for the key before, even one still being made', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const fake = fakeComposio({ otherKeys: ['ak_other_key'], holdFirstSession: held })
    const s = await setup({ fake, key: KEY })
    const first = s.run('search-tools', { query: 'x' })
    await vi.waitFor(() => expect(fake.sessionKeys.size).toBe(1))
    await s.call(COMPOSIO_CHANNELS.setKey, 'ak_other_key')
    const second = s.run('search-tools', { query: 'y' })
    release()
    await Promise.all([first, second])
    for (const request of s.requests.filter((r) => /\/session\/[^/]+\//.test(r.url.pathname))) {
      const id = /\/session\/([^/]+)\//.exec(request.url.pathname)![1]!
      expect(fake.sessionKeys.get(id)).toBe(request.key)
    }
    expect(fake.sessionKeys.get(s.storedValues.get('session') as string)).toBe('ak_other_key')
  })

  it('make a session another call is waiting on even when the first caller stops', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const s = await setup({ fake: fakeComposio({ holdFirstSession: held }), key: KEY })
    const stop = new AbortController()
    const stopped = s.run('search-tools', { query: 'x' }, stop.signal)
    const waiting = s.call(COMPOSIO_CHANNELS.searchTools, 'y')
    stop.abort()
    // The stopped run ends at once, not when the session is made.
    await expect(stopped).rejects.toThrow(/stopped/)
    release()
    await expect(waiting).resolves.toMatchObject({ apps: [{ toolkit: 'linear' }] })
  })

  it('make a new session for a new key', async () => {
    const s = await setup({ key: KEY })
    await s.call(COMPOSIO_CHANNELS.connect, 'notion')
    await s.call(COMPOSIO_CHANNELS.setKey, KEY)
    await s.call(COMPOSIO_CHANNELS.connect, 'notion')
    expect(s.requests.filter((r) => r.url.pathname.endsWith('/tool_router/session'))).toHaveLength(2)
  })

  it('disconnect only one of the user\'s own accounts', async () => {
    const s = await setup({ key: KEY })
    await expect(s.call(COMPOSIO_CHANNELS.disconnect, 'ca_someone_else')).rejects.toThrow(/account/)
    expect(s.requests.some((r) => r.method === 'DELETE')).toBe(false)
    await s.call(COMPOSIO_CHANNELS.disconnect, 'ca_1')
    expect(s.requests.filter((r) => r.method === 'DELETE').map((r) => r.url.pathname)).toEqual(['/api/v3.1/connected_accounts/ca_1'])
  })
})

describe('the read-only tools', () => {
  it('are none at first, and saved as given', async () => {
    const s = await setup()
    expect(await s.call(COMPOSIO_CHANNELS.readOnlyTools)).toEqual([])
    expect(await s.call(COMPOSIO_CHANNELS.setReadOnlyTools, ['LINEAR_LIST_LINEAR_ISSUES', 'LINEAR_LIST_LINEAR_ISSUES'])).toEqual([
      'LINEAR_LIST_LINEAR_ISSUES'
    ])
    expect(await s.call(COMPOSIO_CHANNELS.readOnlyTools)).toEqual(['LINEAR_LIST_LINEAR_ISSUES'])
    await expect(s.call(COMPOSIO_CHANNELS.setReadOnlyTools, 'all')).rejects.toThrow(/read-only/)
  })
})

describe('the actions', () => {
  it('are search-tools and read, which only read, and run, which asks first', async () => {
    const { ctx } = await setup()
    expect([...ctx.actions.values()].map((a) => [a.name, a.readOnly ?? false])).toEqual([
      ['search-tools', true],
      ['read', true],
      ['run', false]
    ])
  })

  it('say to set the key in Settings when there is none', async () => {
    const s = await setup()
    await expect(s.run('search-tools', { query: 'my linear issues' })).rejects.toThrow(/Settings/)
    await expect(s.run('run', { tool: 'LINEAR_LIST_LINEAR_ISSUES', arguments: {} })).rejects.toThrow(/Settings/)
  })

  it('search-tools finds tools with their input schemas, connection states and whether they only read', async () => {
    const s = await setup({ key: KEY })
    await s.call(COMPOSIO_CHANNELS.setReadOnlyTools, ['LINEAR_LIST_LINEAR_ISSUES'])
    const answer = await s.run('search-tools', { query: 'my linear issues' })
    expect(s.requests.find((r) => r.url.pathname.endsWith('/search'))!.body).toEqual({ queries: [{ use_case: 'my linear issues' }] })
    expect(answer).toEqual({
      tools: [
        { slug: 'LINEAR_LIST_LINEAR_ISSUES', toolkit: 'linear', description: 'Lists issues', input: LIST_ISSUES.input_schema, onReadOnlyList: true },
        {
          slug: 'LINEAR_CREATE_LINEAR_ISSUE',
          toolkit: 'linear',
          description: 'Creates an issue',
          input: { type: 'object', properties: { title: { type: 'string' } } },
          onReadOnlyList: false
        }
      ],
      apps: [{ toolkit: 'linear', connected: true }]
    })
    expect(s.requests.find((r) => r.url.pathname.endsWith('/tools'))!.url.searchParams.get('tool_slugs')).toBe('LINEAR_CREATE_LINEAR_ISSUE')
    expect(JSON.stringify(answer)).not.toContain('me@x')
  })

  it('read runs a tool on the user\'s read-only list', async () => {
    const s = await setup({ key: KEY })
    await s.call(COMPOSIO_CHANNELS.setReadOnlyTools, ['LINEAR_LIST_LINEAR_ISSUES'])
    expect(await s.run('read', { tool: 'LINEAR_LIST_LINEAR_ISSUES', arguments: { first: 5 }, account: 'ca_1' })).toEqual({
      issues: [{ id: 'LIN-1' }]
    })
    // The user's only Linear account: Composio picks it, and refuses `account` unless the
    // project has multi-account on.
    expect(s.requests.find((r) => r.url.pathname.endsWith('/execute'))!.body).toEqual({
      tool_slug: 'LINEAR_LIST_LINEAR_ISSUES',
      arguments: { first: 5 }
    })
  })

  it('name the account only when the user has more than one for its app', async () => {
    const s = await setup({
      fake: fakeComposio({ accounts: [account('ca_1', 'linear'), account('ca_2', 'linear'), account('ca_3', 'notion')] }),
      key: KEY
    })
    await s.run('run', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {}, account: 'ca_2' })
    await s.run('run', { tool: 'NOTION_CREATE_PAGE', arguments: {}, account: 'ca_3' })
    const bodies = s.requests.filter((r) => r.url.pathname.endsWith('/execute')).map((r) => r.body)
    expect(bodies).toEqual([
      { tool_slug: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {}, account: 'ca_2' },
      { tool_slug: 'NOTION_CREATE_PAGE', arguments: {} }
    ])
  })

  it('read refuses any other tool, asking Composio nothing', async () => {
    const s = await setup({ key: KEY })
    await expect(s.run('read', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {} })).rejects.toThrow(/read-only list/)
    expect(s.requests.some((r) => r.url.pathname.endsWith('/execute'))).toBe(false)
  })

  it('run runs any tool, and says why one failed', async () => {
    const s = await setup({ key: KEY })
    expect(await s.run('run', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: { title: 'x' } })).toEqual({ issues: [{ id: 'LIN-1' }] })
    for (const [answer, reason] of [
      [{ result_type: 'failed', data: {}, error: 'Title is required', log_id: 'l' }, /Title is required/],
      [{ result_type: 'blocked', reason: {}, message: 'A hook stopped it' }, /A hook stopped it/],
      [{ result_type: 'input_required', input_requests: [] }, /input/]
    ] as const) {
      const t = await setup({ fake: fakeComposio({ execute: answer }), key: KEY })
      await expect(t.run('run', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {} })).rejects.toThrow(reason)
    }
  })

  it('refuse a malformed tool slug', async () => {
    const s = await setup({ key: KEY })
    await expect(s.run('run', { tool: 'not a slug', arguments: {} })).rejects.toThrow()
  })

  it('stop their request when the run stops', async () => {
    const s = await setup({ fake: fakeComposio({ hangExecute: true }), key: KEY })
    const stop = new AbortController()
    const running = s.run('run', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {} }, stop.signal)
    await vi.waitFor(() => expect(s.requests.some((r) => r.url.pathname.endsWith('/execute'))).toBe(true))
    stop.abort()
    await expect(running).rejects.toThrow(/stopped/)
  })

  it('never run a tool twice when Composio answers 404 for a session it still knows', async () => {
    const s = await setup({ fake: fakeComposio({ executeNotFound: true }), key: KEY })
    await expect(s.run('run', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {} })).rejects.toThrow(/Tool not found/)
    expect(s.requests.filter((r) => r.url.pathname.endsWith('/execute'))).toHaveLength(1)
    expect(s.requests.filter((r) => r.url.pathname.endsWith('/tool_router/session') && r.method === 'POST')).toHaveLength(1)
  })

  it('run a tool only as one of the user\'s own accounts', async () => {
    const s = await setup({ key: KEY })
    await expect(s.run('run', { tool: 'LINEAR_CREATE_LINEAR_ISSUE', arguments: {}, account: 'ca_someone_else' })).rejects.toThrow(
      /account/
    )
    expect(s.requests.some((r) => r.url.pathname.endsWith('/execute'))).toBe(false)
  })

  it('never repeat the key in an error', async () => {
    const s = await setup({ key: KEY })
    s.secretValues.set('api-key', 'ak_rotated_secret')
    const error = await s.run('search-tools', { query: 'x' }).catch((cause: unknown) => cause)
    expect((error as Error).message).toMatch(/refused the key/)
    expect((error as Error).message).not.toContain('ak_rotated_secret')
  })
})

describe('the pages\' calls', () => {
  it('search the tools as the action does', async () => {
    const s = await setup({ key: KEY })
    expect(await s.call(COMPOSIO_CHANNELS.searchTools, 'my linear issues')).toMatchObject({ apps: [{ toolkit: 'linear', connected: true }] })
  })

  it('read only with tools on the read-only list', async () => {
    const s = await setup({ key: KEY })
    await expect(s.call(COMPOSIO_CHANNELS.read, { tool: 'LINEAR_LIST_LINEAR_ISSUES', arguments: {} })).rejects.toThrow(/read-only list/)
    await s.call(COMPOSIO_CHANNELS.setReadOnlyTools, ['LINEAR_LIST_LINEAR_ISSUES'])
    expect(await s.call(COMPOSIO_CHANNELS.read, { tool: 'LINEAR_LIST_LINEAR_ISSUES', arguments: {} })).toEqual({ issues: [{ id: 'LIN-1' }] })
    await expect(s.call(COMPOSIO_CHANNELS.read, { tool: 'LINEAR_LIST_LINEAR_ISSUES', arguments: 'x' })).rejects.toThrow()
  })

  it('reach Composio\'s API base only', () => {
    expect(COMPOSIO_API).toBe('https://backend.composio.dev/api/v3.1')
  })
})

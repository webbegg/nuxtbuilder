import { describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createJiraMain, type JiraMainDependencies } from './main'
import { MAX_TICKETS, OPEN_TICKETS_JQL, RECENT_OPEN_TICKETS_JQL } from './jira'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const SITE = 'https://acme.atlassian.net'
const EMAIL = 'me@acme.com'
const TOKEN = 'ATATT3xFfGF0-test-token'
const AUTHORIZATION = `Basic ${Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')}`

const issue = (key: string, site = SITE) => ({
  key,
  self: `${site}/rest/api/3/issue/${key}`,
  fields: {
    summary: `Summary of ${key}`,
    status: { name: 'To Do', statusCategory: { key: 'new' } },
    priority: { name: 'Medium' },
    issuetype: { name: 'Task' }
  }
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A board of the IND project: To Do (status 1), In Progress (3), In Review (4), Done (5). */
const IND_BOARD = {
  boards: { values: [{ id: 9, type: 'kanban', location: { projectKey: 'IND' } }], isLast: true },
  configuration: {
    id: 9,
    columnConfig: {
      columns: [
        { name: 'To Do', statuses: [{ id: '1' }] },
        { name: 'In Progress', statuses: [{ id: '3' }] },
        { name: 'In Review', statuses: [{ id: '4' }] },
        { name: 'Done', statuses: [{ id: '5' }] }
      ]
    }
  }
}

const onBoard = (key: string, statusId: string, updated: string) => ({
  ...issue(key),
  fields: { ...issue(key).fields, status: { id: statusId, name: `Status ${statusId}`, statusCategory: { key: 'indeterminate' } }, updated }
})

/**
 * A Jira site that accepts `TOKEN` for `EMAIL` and lists `keys` (or `issues`), with the IND board
 * when `board` is set; every request is recorded.
 */
function fakeJira(
  keys = ['IND-1', 'IND-2'],
  { issues, board = false, comments = {} }: { issues?: unknown[]; board?: boolean; comments?: Record<string, Response | unknown> } = {}
) {
  const requests: Array<{ url: string; init: RequestInit }> = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    requests.push({ url, init })
    const headers = new Headers(init.headers)
    if (headers.get('authorization') !== AUTHORIZATION) return json({ errorMessages: ['nope'] }, 401)
    if (url === `${SITE}/rest/api/3/myself`) return json({ accountId: 'a1', emailAddress: EMAIL })
    const commented = /\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/comment\?/.exec(url)?.[1]
    if (commented !== undefined && commented in comments) {
      const answer = comments[commented]
      return answer instanceof Response ? answer.clone() : json({ comments: answer })
    }
    if (url === `${SITE}/rest/api/3/search/jql`) return json({ issues: issues ?? keys.map((key) => issue(key)), isLast: true })
    if (board && url === `${SITE}/rest/agile/1.0/board?projectKeyOrId=IND`) return json(IND_BOARD.boards)
    if (board && url === `${SITE}/rest/agile/1.0/board/9/configuration`) return json(IND_BOARD.configuration)
    return new Response('<html>not found</html>', { status: 404, headers: { 'content-type': 'text/html' } })
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, requests, mock: fetch }
}

interface SetupOptions {
  fetch?: typeof globalThis.fetch
  acli?: Partial<JiraMainDependencies['acli']>
  secretValues?: Map<string, string>
  storedValues?: Map<string, unknown>
}

async function setup({ fetch = fakeJira().fetch, acli = {}, secretValues, storedValues }: SetupOptions = {}) {
  const ctx = fakeDesktopMainContext({}, { secretValues, storedValues })
  const deps: JiraMainDependencies = {
    fetch,
    acli: { find: async () => undefined, run: async () => '[]', ...acli }
  }
  await createJiraMain(deps)(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return handler(EVENT, ...args)
  }
  return { ctx, call }
}

const CONNECT = { site: 'acme.atlassian.net', email: EMAIL, token: TOKEN }

describe('jira connection channels', () => {
  it('reports no connection at first', async () => {
    const { call } = await setup()
    expect(await call('plugin:jira:connection')).toEqual({ status: 'none' })
  })

  it('checks the credentials with Jira, then stores the token encrypted and the site and email plainly', async () => {
    const jira = fakeJira()
    const { ctx, call } = await setup({ fetch: jira.fetch })

    expect(await call('plugin:jira:connect', CONNECT)).toEqual({ status: 'api-token', site: SITE, email: EMAIL })

    expect(jira.requests.map((request) => request.url)).toEqual([`${SITE}/rest/api/3/myself`])
    expect([...ctx.secretValues.values()]).toEqual([TOKEN])
    expect(JSON.stringify([...ctx.storedValues.values()])).not.toContain(TOKEN)
    expect(await call('plugin:jira:connection')).toEqual({ status: 'api-token', site: SITE, email: EMAIL })
  })

  it('never answers the token', async () => {
    const { call } = await setup()
    const answers = [await call('plugin:jira:connect', CONNECT), await call('plugin:jira:connection')]
    expect(JSON.stringify(answers)).not.toContain(TOKEN)
  })

  it('stores nothing when Jira refuses the credentials', async () => {
    const { ctx, call } = await setup()

    await expect(call('plugin:jira:connect', { ...CONNECT, token: 'ATATT-wrong' })).rejects.toThrow(
      'Jira refused the email and API token.'
    )
    expect(ctx.secretValues.size).toBe(0)
    expect(ctx.storedValues.size).toBe(0)
  })

  it('refuses a malformed request without calling Jira, and without echoing the token', async () => {
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch })

    const refusal = call('plugin:jira:connect', { ...CONNECT, token: 'bad token here' })
    await expect(refusal).rejects.toThrow(
      'Plugin "jira" cannot connect to Jira: The API token can only hold letters, digits and symbols, with no spaces.'
    )
    await expect(refusal).rejects.not.toThrow('bad token here')
    await expect(call('plugin:jira:connect', 'nope')).rejects.toThrow('Enter your Jira site, email and API token.')
    expect(jira.requests).toEqual([])
  })

  it('removes the token and the site on disconnect', async () => {
    const { ctx, call } = await setup()
    await call('plugin:jira:connect', CONNECT)

    expect(await call('plugin:jira:disconnect')).toEqual({ status: 'none' })
    expect(ctx.secretValues.size).toBe(0)
    expect(ctx.storedValues.size).toBe(0)
  })

  it('reports no connection when the stored site is unusable, even with a token', async () => {
    const { call } = await setup({
      secretValues: new Map([['api-token', TOKEN]]),
      storedValues: new Map<string, unknown>([['connection', { site: 'http://evil.example', email: EMAIL }]])
    })
    expect(await call('plugin:jira:connection')).toEqual({ status: 'none' })
  })
})

describe('jira tickets channel, with an API token', () => {
  it('searches the open tickets assigned to the user, with Basic auth, and lists them', async () => {
    const jira = fakeJira(['IND-7', 'OPS-3'])
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = await call('plugin:jira:tickets')

    expect(answer).toEqual({
      source: 'api',
      tickets: [
        { key: 'IND-7', summary: 'Summary of IND-7', status: 'To Do', statusCategory: 'new', priority: 'Medium', type: 'Task' },
        { key: 'OPS-3', summary: 'Summary of OPS-3', status: 'To Do', statusCategory: 'new', priority: 'Medium', type: 'Task' }
      ]
    })
    const search = jira.requests.find((request) => request.url === `${SITE}/rest/api/3/search/jql`)!
    expect(search.init.method).toBe('POST')
    expect(search.init.redirect).toBe('manual')
    expect(JSON.parse(String(search.init.body))).toEqual({
      jql: OPEN_TICKETS_JQL,
      fields: ['summary', 'status', 'priority', 'issuetype', 'updated'],
      maxResults: MAX_TICKETS
    })
  })

  it('orders the tickets by their project\'s board: the last column first, then the latest update, without its done column', async () => {
    const jira = fakeJira([], {
      board: true,
      issues: [
        onBoard('IND-1', '1', '2026-11-05T09:00:00.000+0000'),
        onBoard('IND-2', '3', '2026-11-04T09:00:00.000+0000'),
        onBoard('IND-3', '5', '2026-11-06T09:00:00.000+0000'),
        onBoard('IND-4', '4', '2026-11-01T09:00:00.000+0000'),
        onBoard('IND-5', '3', '2026-11-05T09:00:00.000+0000')
      ]
    })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = (await call('plugin:jira:tickets')) as { tickets: Array<{ key: string }> }
    expect(answer.tickets.map((ticket) => ticket.key)).toEqual(['IND-4', 'IND-5', 'IND-2', 'IND-1'])
    const board = jira.requests.find((request) => request.url.includes('/rest/agile/1.0/board?'))!
    expect(board.init.redirect).toBe('manual')
    expect(new Headers(board.init.headers).get('authorization')).toBe(AUTHORIZATION)
  })

  it('reads each project\'s board once per connection', async () => {
    const jira = fakeJira([], { board: true, issues: [onBoard('IND-1', '1', '2026-11-05T09:00:00.000+0000')] })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    await call('plugin:jira:tickets')
    await call('plugin:jira:tickets')
    expect(jira.requests.filter((request) => request.url.includes('/rest/agile/')).map((request) => request.url)).toEqual([
      `${SITE}/rest/agile/1.0/board?projectKeyOrId=IND`,
      `${SITE}/rest/agile/1.0/board/9/configuration`
    ])
  })

  it('lists the tickets in progress before the ones to do when the board cannot be read, and tries again next time', async () => {
    const todo = issue('IND-1')
    const doing = { ...issue('IND-2'), fields: { ...issue('IND-2').fields, status: { id: '3', name: 'Doing', statusCategory: { key: 'indeterminate' } } } }
    const jira = fakeJira([], { issues: [todo, doing] })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = (await call('plugin:jira:tickets')) as { tickets: Array<{ key: string }> }
    expect(answer.tickets.map((ticket) => ticket.key)).toEqual(['IND-2', 'IND-1'])
    await call('plugin:jira:tickets')
    expect(jira.requests.filter((request) => request.url.includes('/rest/agile/1.0/board?'))).toHaveLength(2)
  })

  it('does not run the Atlassian CLI', async () => {
    const run = vi.fn(async () => '[]')
    const { call } = await setup({ acli: { find: async () => '/opt/homebrew/bin/acli', run } })
    await call('plugin:jira:connect', CONNECT)

    await call('plugin:jira:tickets')
    expect(run).not.toHaveBeenCalled()
  })

  it.each([
    [401, 'Jira refused the email and API token.'],
    [403, 'Jira refused access to the search.'],
    [404, `No Jira site answered at ${SITE}.`],
    [429, 'Jira is limiting requests: try again in a minute.'],
    [500, 'Jira answered HTTP 500.']
  ])('explains an HTTP %i answer', async (status, message) => {
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)
    jira.mock.mockResolvedValueOnce(json({ errorMessages: ['x'] }, status))

    await expect(call('plugin:jira:tickets')).rejects.toThrow(message)
  })

  it('treats a redirect or an answer that is not JSON as no Jira site', async () => {
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    jira.mock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://id.atlassian.com' } }))
    await expect(call('plugin:jira:tickets')).rejects.toThrow(`No Jira site answered at ${SITE}.`)
    jira.mock.mockResolvedValueOnce(new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }))
    await expect(call('plugin:jira:tickets')).rejects.toThrow(`No Jira site answered at ${SITE}.`)
  })

  it('explains a network failure', async () => {
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)
    jira.mock.mockRejectedValueOnce(new TypeError('fetch failed'))

    await expect(call('plugin:jira:tickets')).rejects.toThrow(`Jira cannot be reached at ${SITE}.`)
  })
})

describe('jira tickets channel, without an API token', () => {
  it('lists the tickets from the Atlassian CLI when it is installed', async () => {
    const run = vi.fn(async () => JSON.stringify([issue('IND-9')]))
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch, acli: { find: async () => '/opt/homebrew/bin/acli', run } })

    expect(await call('plugin:jira:tickets')).toEqual({
      source: 'cli',
      tickets: [{ key: 'IND-9', summary: 'Summary of IND-9', status: 'To Do', statusCategory: 'new', priority: 'Medium', type: 'Task' }]
    })
    expect(run).toHaveBeenCalledWith('/opt/homebrew/bin/acli', [
      'jira', 'workitem', 'search', '--jql', OPEN_TICKETS_JQL,
      '--fields', 'key,summary,status,priority,issuetype', '--limit', String(MAX_TICKETS), '--json'
    ])
    expect(jira.requests).toEqual([])
  })

  it('answers no source when the Atlassian CLI is not installed', async () => {
    const { call } = await setup()
    expect(await call('plugin:jira:tickets')).toEqual({ source: 'none' })
  })

  it('explains a failing Atlassian CLI with its first line of output', async () => {
    const run = vi.fn(async () => {
      throw new Error('unauthorized: please log in\nrun acli jira auth login')
    })
    const { call } = await setup({ acli: { find: async () => '/usr/local/bin/acli', run } })

    await expect(call('plugin:jira:tickets')).rejects.toThrow(
      'The Atlassian CLI could not list your tickets (unauthorized: please log in). Sign in with `acli jira auth login`, or set an API token in Settings → General.'
    )
  })

  it('explains an Atlassian CLI answer that is not JSON', async () => {
    const { call } = await setup({ acli: { find: async () => '/usr/local/bin/acli', run: async () => 'Key Summary\nIND-1 x' } })
    await expect(call('plugin:jira:tickets')).rejects.toThrow('The Atlassian CLI did not answer JSON.')
  })
})

const recent = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString().replace('Z', '+0000')

const jiraComment = (id: string, hoursAgo: number, accountId = 'b2', author = 'Ana Pérez') => ({
  id,
  author: { accountId, displayName: author },
  body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: `Comment ${id}` }] }] },
  created: recent(hoursAgo)
})

describe('jira comments channel, with an API token', () => {
  it('searches the recent open tickets, then reads each one\'s comments, newest first', async () => {
    const jira = fakeJira(['IND-1', 'IND-2'], {
      comments: {
        'IND-1': [jiraComment('11', 30), jiraComment('12', 2)],
        'IND-2': [jiraComment('21', 10)]
      }
    })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = (await call('plugin:jira:comments')) as { source: string; comments: Array<Record<string, unknown>> }

    expect(answer.source).toBe('api')
    expect(answer.comments.map((comment) => comment.id)).toEqual(['12', '21', '11'])
    expect(answer.comments[0]).toEqual({
      id: '12',
      ticketKey: 'IND-1',
      ticketSummary: 'Summary of IND-1',
      author: 'Ana Pérez',
      body: 'Comment 12',
      created: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      url: `${SITE}/browse/IND-1?focusedCommentId=12`
    })
    const search = jira.requests.find((request) => request.url === `${SITE}/rest/api/3/search/jql`)!
    expect(JSON.parse(String(search.init.body)).jql).toBe(RECENT_OPEN_TICKETS_JQL)
    const reads = jira.requests.filter((request) => request.url.includes('/comment?'))
    expect(reads.map((request) => request.url).sort()).toEqual([
      `${SITE}/rest/api/3/issue/IND-1/comment?orderBy=-created&maxResults=20`,
      `${SITE}/rest/api/3/issue/IND-2/comment?orderBy=-created&maxResults=20`
    ])
    for (const read of reads) {
      expect(read.init.redirect).toBe('manual')
      expect(new Headers(read.init.headers).get('authorization')).toBe(AUTHORIZATION)
    }
  })

  it('leaves out the user\'s own comments and the ones older than 7 days', async () => {
    const jira = fakeJira(['IND-1'], {
      comments: { 'IND-1': [jiraComment('1', 1, 'a1', 'Me'), jiraComment('2', 24 * 8), jiraComment('3', 5)] }
    })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = (await call('plugin:jira:comments')) as { comments: Array<{ id: string }> }
    expect(answer.comments.map((comment) => comment.id)).toEqual(['3'])
  })

  it('skips a ticket whose comments cannot be read, and keeps the others', async () => {
    const jira = fakeJira(['IND-1', 'IND-2'], {
      comments: { 'IND-1': json({ errorMessages: ['x'] }, 500), 'IND-2': [jiraComment('21', 3)] }
    })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = (await call('plugin:jira:comments')) as { comments: Array<{ id: string }> }
    expect(answer.comments.map((comment) => comment.id)).toEqual(['21'])
  })

  it('reads the comments of at most 20 tickets and answers at most 50 comments', async () => {
    const keys = Array.from({ length: 30 }, (_, index) => `IND-${index + 1}`)
    const comments = Object.fromEntries(
      keys.map((key, index) => [key, [jiraComment(`${index}a`, index + 1), jiraComment(`${index}b`, index + 1.5), jiraComment(`${index}c`, index + 1.75)]])
    )
    const jira = fakeJira(keys, { comments })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    const answer = (await call('plugin:jira:comments')) as { comments: unknown[] }
    expect(jira.requests.filter((request) => request.url.includes('/comment?'))).toHaveLength(20)
    expect(answer.comments).toHaveLength(50)
  })

  it('explains a failing search like the tickets channel does', async () => {
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)
    jira.mock.mockResolvedValueOnce(json({ errorMessages: ['x'] }, 429))

    await expect(call('plugin:jira:comments')).rejects.toThrow('Jira is limiting requests: try again in a minute.')
  })

  it('never answers the token', async () => {
    const jira = fakeJira(['IND-1'], { comments: { 'IND-1': [jiraComment('1', 1)] } })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)

    expect(JSON.stringify(await call('plugin:jira:comments'))).not.toContain(TOKEN)
  })

  it('never writes to Jira', async () => {
    const jira = fakeJira(['IND-1'], { comments: { 'IND-1': [jiraComment('1', 1)] } })
    const { call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)
    jira.requests.length = 0

    await call('plugin:jira:comments')
    const writes = jira.requests.filter((request) => !['GET', undefined].includes(request.init.method))
    expect(writes.map((request) => request.url)).toEqual([`${SITE}/rest/api/3/search/jql`])
  })
})

describe('jira comments channel, without an API token', () => {
  it('answers the CLI source with no comments when the Atlassian CLI is installed', async () => {
    const run = vi.fn(async () => '[]')
    const jira = fakeJira()
    const { call } = await setup({ fetch: jira.fetch, acli: { find: async () => '/opt/homebrew/bin/acli', run } })

    expect(await call('plugin:jira:comments')).toEqual({ source: 'cli', comments: [] })
    expect(jira.requests).toEqual([])
    expect(run).not.toHaveBeenCalled()
  })

  it('answers no source and no comments with neither a token nor the CLI', async () => {
    const { call } = await setup()
    expect(await call('plugin:jira:comments')).toEqual({ source: 'none', comments: [] })
  })
})

describe('jira open channel', () => {
  it('opens a ticket on the connected site', async () => {
    const { ctx, call } = await setup()
    await call('plugin:jira:connect', CONNECT)

    await call('plugin:jira:open', 'IND-7')
    expect(ctx.openedUrls).toEqual([`${SITE}/browse/IND-7`])
  })

  it('opens a ticket on the site the Atlassian CLI listed it from', async () => {
    const other = 'https://other.atlassian.net'
    const { ctx, call } = await setup({
      acli: { find: async () => '/usr/local/bin/acli', run: async () => JSON.stringify([issue('IND-9', other)]) }
    })
    await call('plugin:jira:tickets')

    await call('plugin:jira:open', 'IND-9')
    expect(ctx.openedUrls).toEqual([`${other}/browse/IND-9`])
  })

  it('refuses a key that is not a Jira key, or when no site is known', async () => {
    const { ctx, call } = await setup()
    await expect(call('plugin:jira:open', 'IND-7')).rejects.toThrow('Plugin "jira" cannot open the ticket: no Jira site is known.')
    await call('plugin:jira:connect', CONNECT)
    await expect(call('plugin:jira:open', '../../x')).rejects.toThrow('Plugin "jira" cannot open the ticket: that is not a Jira ticket key.')
    expect(ctx.openedUrls).toEqual([])
  })
})

describe('jira actions for the assistant', () => {
  it('hands every request the run\'s signal, so a stopped chat stops the reads', async () => {
    const jira = fakeJira(['IND-1'], { board: true, comments: { 'IND-1': [jiraComment('1', 1)] } })
    const { ctx, call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)
    jira.mock.mockClear()
    const run = new AbortController()
    await ctx.runAction('tickets', {}, { signal: run.signal })
    await ctx.runAction('comments', {}, { signal: run.signal })
    expect(jira.mock.mock.calls.length).toBeGreaterThan(2)
    run.abort()
    for (const [, init] of jira.mock.mock.calls as unknown as Array<[string, RequestInit]>) expect(init.signal?.aborted).toBe(true)
  })

  it('keeps each request\'s own timeout next to the run\'s signal', async () => {
    const timeout = new AbortController()
    const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal)
    try {
      const jira = fakeJira(['IND-1'])
      const { ctx, call } = await setup({ fetch: jira.fetch })
      await call('plugin:jira:connect', CONNECT)
      jira.mock.mockClear()
      const run = new AbortController()
      await ctx.runAction('tickets', {}, { signal: run.signal })
      const sent = (jira.mock.mock.calls[0] as unknown as [string, RequestInit])[1].signal!
      expect(sent.aborted).toBe(false)
      timeout.abort()
      expect(sent.aborted).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  /** A Jira that stops the run, and fails, when `url` matches `stopAt`: a run stopped mid-way. */
  async function stoppedAt(stopAt: RegExp, options: Parameters<typeof fakeJira>[1]) {
    const jira = fakeJira(['IND-1'], options)
    const { ctx, call } = await setup({ fetch: jira.fetch })
    await call('plugin:jira:connect', CONNECT)
    const run = new AbortController()
    const answer = jira.mock.getMockImplementation()!
    jira.mock.mockImplementation(async (input, init) => {
      if (stopAt.test(String(input))) {
        run.abort()
        throw new DOMException('This operation was aborted', 'AbortError')
      }
      return answer(input, init)
    })
    return { ctx, signal: run.signal }
  }

  it('rejects, rather than answering no comments, when the run stops during the comment reads', async () => {
    const { ctx, signal } = await stoppedAt(/\/comment\?/, { comments: { 'IND-1': [jiraComment('1', 1)] } })
    await expect(ctx.runAction('comments', {}, { signal })).rejects.toThrow('The Jira read was stopped.')
  })

  it('rejects, rather than answering unordered tickets, when the run stops during the board read', async () => {
    const { ctx, signal } = await stoppedAt(/\/board\?/, { board: true })
    await expect(ctx.runAction('tickets', {}, { signal })).rejects.toThrow('The Jira read was stopped.')
  })

  it('says a stopped read stopped, not that Jira cannot be reached', async () => {
    const { ctx, signal } = await stoppedAt(/\/search/, {})
    await expect(ctx.runAction('tickets', {}, { signal })).rejects.toThrow('The Jira read was stopped.')
  })

  it('says a stopped Atlassian CLI read stopped', async () => {
    const stop = new AbortController()
    const run = vi.fn(async () => {
      stop.abort()
      throw new Error('The operation was aborted')
    })
    const { ctx } = await setup({ acli: { find: async () => '/opt/homebrew/bin/acli', run } })
    await expect(ctx.runAction('tickets', {}, { signal: stop.signal })).rejects.toThrow('The Jira read was stopped.')
  })

  it('hands the Atlassian CLI the run\'s signal', async () => {
    const run = vi.fn(async () => '[]')
    const { ctx } = await setup({ acli: { find: async () => '/opt/homebrew/bin/acli', run } })
    const { signal } = new AbortController()
    await ctx.runAction('tickets', {}, { signal })
    expect((run.mock.calls[0] as unknown[])[2]).toEqual({ signal })
  })

  it('lists the open tickets and the recent comments, read-only, as the channels do', async () => {
    const { ctx, call } = await setup()
    await call('plugin:jira:connect', CONNECT)

    expect([...ctx.actions.values()].map(({ name, readOnly }) => [name, readOnly])).toEqual([
      ['tickets', true],
      ['comments', true]
    ])
    expect(await ctx.runAction('tickets', {})).toEqual(await call('plugin:jira:tickets'))
    expect(await ctx.runAction('comments', {})).toEqual(await call('plugin:jira:comments'))
  })

  it('never answers the token', async () => {
    const { ctx, call } = await setup()
    await call('plugin:jira:connect', CONNECT)
    const answers = [await ctx.runAction('tickets', {}), await ctx.runAction('comments', {})]
    expect(JSON.stringify(answers)).not.toContain(TOKEN)
  })
})

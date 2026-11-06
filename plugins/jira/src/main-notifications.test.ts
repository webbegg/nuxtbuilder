import { describe, expect, it, vi } from 'vitest'
import { fakeClock, fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { CHECK_INTERVAL_MS, MAX_NOTIFICATIONS_PER_CHECK, createJiraMain, type JiraMainDependencies } from './main'
import { OPEN_TICKETS_JQL, newTicketsJql } from './jira'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const SITE = 'https://acme.atlassian.net'
const CREDENTIALS = { connection: { site: SITE, email: 'me@acme.com' }, token: 'ATATT-token' }
const ASSIGNED_JQL = newTicketsJql('assigned', [])!
const WATCHED_JQL = newTicketsJql('watched', [])!

const issue = (key: string) => ({
  key,
  self: `${SITE}/rest/api/3/issue/${key}`,
  fields: { summary: `Summary of ${key}`, status: { name: 'To Do', statusCategory: { key: 'new' } } }
})

/** A Jira site whose searches answer the keys `results` holds for their JQL; others answer none. */
function fakeJira(results: Map<string, string[]>) {
  const searches: string[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    if (url !== `${SITE}/rest/api/3/search/jql`) return new Response('{}', { status: 404 })
    const { jql } = JSON.parse(String(init.body)) as { jql: string }
    searches.push(jql)
    if (jql === 'FAIL') return new Response('{}', { status: 500 })
    const keys = results.get(jql) ?? []
    return new Response(JSON.stringify({ issues: keys.map(issue) }), { headers: { 'content-type': 'application/json' } })
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, searches }
}

interface Setup {
  token?: boolean
  settings?: unknown
  results?: Map<string, string[]>
  acli?: Partial<JiraMainDependencies['acli']>
}

async function setup({ token = true, settings, results = new Map(), acli = {} }: Setup = {}) {
  const storedValues = new Map<string, unknown>()
  const secretValues = new Map<string, string>()
  if (token) {
    storedValues.set('connection', CREDENTIALS.connection)
    secretValues.set('api-token', CREDENTIALS.token)
  }
  if (settings !== undefined) storedValues.set('notifications', settings)
  const clock = fakeClock(Date.UTC(2026, 10, 6, 9))
  const ctx = fakeDesktopMainContext({}, { storedValues, secretValues, clock })
  const jira = fakeJira(results)
  const log = { warn: vi.fn() }
  await createJiraMain({
    fetch: jira.fetch,
    acli: { find: async () => undefined, run: async () => '[]', ...acli },
    timers: clock.timers,
    log
  })(ctx)
  const call = (channel: string, ...args: unknown[]) => ctx.handlers.get(channel)!(EVENT, ...args)
  const start = async () => {
    for (const hook of ctx.hooks.start) await hook()
    await clock.advance(0)
  }
  return { ctx, clock, jira, log, call, start, results }
}

describe('jira notification settings channels', () => {
  it('answers the defaults, unavailable with no token and no Atlassian CLI', async () => {
    const { call } = await setup({ token: false })
    expect(await call('plugin:jira:notification-settings')).toEqual({
      newTickets: false,
      scope: 'assigned',
      available: false
    })
  })

  it('is available with an API token, or with the Atlassian CLI installed', async () => {
    expect(await (await setup()).call('plugin:jira:notification-settings')).toMatchObject({ available: true })
    const cli = await setup({ token: false, acli: { find: async () => '/opt/homebrew/bin/acli' } })
    expect(await cli.call('plugin:jira:notification-settings')).toMatchObject({ available: true })
  })

  it('saves the settings and answers them', async () => {
    const { call, ctx } = await setup()
    expect(await call('plugin:jira:set-notification-settings', { newTickets: true, scope: 'watched' })).toEqual({
      newTickets: true,
      scope: 'watched',
      available: true
    })
    expect(ctx.storedValues.get('notifications')).toEqual({ newTickets: true, scope: 'watched' })
  })

  it('refuses settings that are not valid, storing nothing', async () => {
    const { call, ctx } = await setup()
    await expect(call('plugin:jira:set-notification-settings', { newTickets: true, scope: 'all' })).rejects.toThrow(
      'Plugin "jira" cannot save the notification settings: The scope must be one of assigned, projects, watched.'
    )
    expect(ctx.storedValues.has('notifications')).toBe(false)
  })
})

describe('jira new-ticket notifications', () => {
  const ON = { newTickets: true, scope: 'assigned' }

  it('notifies nothing on the first check, then each ticket a later check sees for the first time', async () => {
    const results = new Map([[ASSIGNED_JQL, ['IND-1', 'IND-2']]])
    const { ctx, clock, start } = await setup({ settings: ON, results })
    await start()
    expect(ctx.notifications).toEqual([])

    results.set(ASSIGNED_JQL, ['IND-3', 'IND-1', 'IND-2'])
    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications).toEqual([
      { title: 'New Jira ticket', body: 'IND-3 Summary of IND-3', onClick: expect.any(Function) }
    ])

    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications).toHaveLength(1)
  })

  it('opens the ticket on its site when the notification is clicked', async () => {
    const results = new Map([[ASSIGNED_JQL, ['IND-1']]])
    const { ctx, clock, start } = await setup({ settings: ON, results })
    await start()
    results.set(ASSIGNED_JQL, ['IND-2', 'IND-1'])
    await clock.advance(CHECK_INTERVAL_MS)

    await ctx.notifications[0]!.onClick!()
    expect(ctx.openedUrls).toEqual([`${SITE}/browse/IND-2`])
  })

  it('searches nothing while the switch is off', async () => {
    const { ctx, clock, jira, start } = await setup({ settings: { newTickets: false, scope: 'assigned' } })
    await start()
    await clock.advance(CHECK_INTERVAL_MS * 3)
    expect(jira.searches).toEqual([])
    expect(ctx.notifications).toEqual([])
  })

  it('starts again from nothing when the scope changes, so the first check of the new scope notifies nothing', async () => {
    const results = new Map([
      [ASSIGNED_JQL, ['IND-1']],
      [WATCHED_JQL, ['OPS-7', 'OPS-8']]
    ])
    const { ctx, clock, call, start } = await setup({ settings: ON, results })
    await start()
    await call('plugin:jira:set-notification-settings', { newTickets: true, scope: 'watched' })
    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications).toEqual([])

    results.set(WATCHED_JQL, ['OPS-9', 'OPS-7', 'OPS-8'])
    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications.map((notification) => notification.body)).toEqual(['OPS-9 Summary of OPS-9'])
  })

  it('searches the projects of the tickets assigned to the user for the projects scope', async () => {
    const projectsJql = newTicketsJql('projects', ['IND', 'OPS'])!
    const results = new Map([
      [OPEN_TICKETS_JQL, ['IND-1', 'OPS-2', 'IND-4']],
      [projectsJql, ['IND-1']]
    ])
    const { ctx, clock, jira, start } = await setup({ settings: { newTickets: true, scope: 'projects' }, results })
    await start()
    results.set(projectsJql, ['IND-9', 'IND-1'])
    await clock.advance(CHECK_INTERVAL_MS)

    expect(jira.searches).toContain(projectsJql)
    expect(ctx.notifications.map((notification) => notification.body)).toEqual(['IND-9 Summary of IND-9'])
  })

  it('reads the new tickets from the Atlassian CLI without an API token', async () => {
    let keys = ['IND-1']
    const run = vi.fn(async (_program: string, args: readonly string[]) => {
      expect(args).toContain(ASSIGNED_JQL)
      return JSON.stringify(keys.map(issue))
    })
    const { ctx, clock, start } = await setup({
      token: false,
      settings: ON,
      acli: { find: async () => '/opt/homebrew/bin/acli', run }
    })
    await start()
    keys = ['IND-2', 'IND-1']
    await clock.advance(CHECK_INTERVAL_MS)

    expect(ctx.notifications.map((notification) => notification.body)).toEqual(['IND-2 Summary of IND-2'])
    await ctx.notifications[0]!.onClick!()
    expect(ctx.openedUrls).toEqual([`${SITE}/browse/IND-2`])
  })

  it(`shows at most ${MAX_NOTIFICATIONS_PER_CHECK} notifications per check`, async () => {
    const results = new Map([[ASSIGNED_JQL, ['IND-1']]])
    const { ctx, clock, start } = await setup({ settings: ON, results })
    await start()
    results.set(ASSIGNED_JQL, ['IND-2', 'IND-3', 'IND-4', 'IND-5', 'IND-6', 'IND-7', 'IND-1'])
    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications).toHaveLength(MAX_NOTIFICATIONS_PER_CHECK)

    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications).toHaveLength(MAX_NOTIFICATIONS_PER_CHECK)
  })

  it('logs a failed check and checks again later', async () => {
    const results = new Map([[ASSIGNED_JQL, ['IND-1']]])
    const { ctx, clock, log, start, jira } = await setup({ settings: ON, results })
    const fetch = vi.mocked(jira.fetch)
    fetch.mockRejectedValueOnce(new Error('offline'))
    await start()
    expect(log.warn).toHaveBeenCalledWith('[jira] could not check for new tickets', expect.any(Error))

    await clock.advance(CHECK_INTERVAL_MS)
    results.set(ASSIGNED_JQL, ['IND-2', 'IND-1'])
    await clock.advance(CHECK_INTERVAL_MS)
    expect(ctx.notifications.map((notification) => notification.body)).toEqual(['IND-2 Summary of IND-2'])
  })

  it('stops checking when the app stops', async () => {
    const results = new Map([[ASSIGNED_JQL, ['IND-1']]])
    const { ctx, clock, jira, start } = await setup({ settings: ON, results })
    await start()
    for (const hook of ctx.hooks.stop) await hook()
    const searches = jira.searches.length
    await clock.advance(CHECK_INTERVAL_MS * 3)
    expect(jira.searches).toHaveLength(searches)
  })
})

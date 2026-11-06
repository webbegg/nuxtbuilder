import { describe, expect, it, vi } from 'vitest'
import { fakeClock, fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { CHECK_INTERVAL_MS, MAX_NOTIFICATIONS_PER_CHECK, createGithubMain, type GithubMainDependencies } from './main'
import { GH_REPOSITORIES_ARGS, GH_USER_ARGS } from './gh'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const GH = '/opt/homebrew/bin/gh'

const watched = (repo: string, newPullRequests = true, reviewRequests = true) => ({ repo, newPullRequests, reviewRequests })
const ON = { newPullRequests: true, repositories: [watched('acme/web')] }

const node = (repo: string, number: number) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  updatedAt: '2026-11-06T08:00:00Z',
  repository: { nameWithOwner: repo },
  author: { login: 'dana' }
})

/**
 * A `gh` whose watched searches answer the pull request numbers `results` holds for
 * `<repo>#new` and `<repo>#review`; `fail` makes the next watched query fail.
 */
function fakeGh(results: Map<string, number[]>) {
  const queries: string[] = []
  const state = { fail: false, signedIn: true }
  const run = vi.fn(async (_program: string, args: string[]) => {
    if (args.join(' ') === GH_USER_ARGS.join(' ')) {
      if (!state.signedIn) throw new Error('You are not logged into any GitHub hosts. To log in, run: gh auth login\nmore')
      return JSON.stringify({ login: 'mjuan' })
    }
    if (args.join(' ') === GH_REPOSITORIES_ARGS.join(' ')) {
      return JSON.stringify({
        data: { viewer: { repositories: { nodes: [{ nameWithOwner: 'acme/web', description: 'The site' }] } } }
      })
    }
    const query = args.at(-1)!
    queries.push(query)
    if (state.fail) {
      state.fail = false
      throw new Error('HTTP 502')
    }
    const data: Record<string, unknown> = {}
    for (const [, alias, search] of query.matchAll(/(s\d+): search\(type: ISSUE, first: \d+, query: "([^"]+)"\)/g)) {
      const repo = /repo:(\S+)/.exec(search!)![1]!
      const kind = search!.includes('review-requested:@me') ? 'review' : 'new'
      data[alias!] = { nodes: (results.get(`${repo}#${kind}`) ?? []).map((number) => node(repo, number)) }
    }
    return JSON.stringify({ data })
  })
  return { run, queries, state }
}

interface Setup {
  settings?: unknown
  results?: Map<string, number[]>
  gh?: Partial<GithubMainDependencies['gh']>
}

async function setup({ settings, results = new Map(), gh = {} }: Setup = {}) {
  const storedValues = new Map<string, unknown>()
  if (settings !== undefined) storedValues.set('notifications', settings)
  const clock = fakeClock(Date.UTC(2026, 10, 6, 9))
  const ctx = fakeDesktopMainContext({}, { storedValues, clock })
  const fake = fakeGh(results)
  const log = { warn: vi.fn() }
  await createGithubMain({ gh: { find: async () => GH, run: fake.run, ...gh }, timers: clock.timers, log })(ctx)
  const call = (channel: string, ...args: unknown[]) => ctx.handlers.get(channel)!(EVENT, ...args)
  const start = async () => {
    for (const hook of ctx.hooks.start) await hook()
    await clock.advance(0)
  }
  const nextCheck = () => clock.advance(CHECK_INTERVAL_MS)
  return { ctx, clock, fake, log, call, start, nextCheck, results }
}

describe('github account and repositories channels', () => {
  it('answers the signed-in login of the GitHub CLI', async () => {
    const { call } = await setup()
    expect(await call('plugin:github:account')).toEqual({ status: 'signed-in', login: 'mjuan' })
  })

  it('answers signed out with the first line of what gh said, or none when gh is not installed', async () => {
    const { call, fake } = await setup()
    fake.state.signedIn = false
    expect(await call('plugin:github:account')).toEqual({
      status: 'signed-out',
      reason: 'You are not logged into any GitHub hosts. To log in, run: gh auth login'
    })
    const missing = await setup({ gh: { find: async () => undefined } })
    expect(await missing.call('plugin:github:account')).toEqual({ status: 'none' })
  })

  it('lists the repositories the account can see', async () => {
    const { call } = await setup()
    expect(await call('plugin:github:repositories')).toEqual({
      source: 'gh',
      repositories: [{ name: 'acme/web', description: 'The site' }]
    })
    const missing = await setup({ gh: { find: async () => undefined } })
    expect(await missing.call('plugin:github:repositories')).toEqual({ source: 'none' })
  })
})

describe('github notification settings channels', () => {
  it('answers the defaults, available while gh is signed in', async () => {
    const { call, fake } = await setup()
    expect(await call('plugin:github:notification-settings')).toEqual({
      newPullRequests: false,
      repositories: [],
      available: true
    })
    fake.state.signedIn = false
    expect(await call('plugin:github:notification-settings')).toMatchObject({ available: false })
  })

  it('saves valid settings and answers them', async () => {
    const { ctx, call } = await setup()
    expect(await call('plugin:github:set-notification-settings', ON)).toEqual({ ...ON, available: true })
    expect(ctx.storedValues.get('notifications')).toEqual(ON)
  })

  it('refuses invalid settings, storing nothing', async () => {
    const { ctx, call } = await setup()
    await expect(call('plugin:github:set-notification-settings', { newPullRequests: true, repositories: 'acme/web' })).rejects.toThrow(
      'Plugin "github" cannot save the notification settings: The repositories must be a list.'
    )
    expect(ctx.storedValues.has('notifications')).toBe(false)
  })
})

describe('github new pull request check', () => {
  it('runs nothing while the switch is off', async () => {
    const { start, nextCheck, fake } = await setup({ settings: { ...ON, newPullRequests: false } })
    await start()
    await nextCheck()
    expect(fake.queries).toEqual([])
  })

  it('learns the pull requests already there on its first check, then notifies about new ones', async () => {
    const results = new Map([['acme/web#new', [1]]])
    const { ctx, start, nextCheck } = await setup({ settings: ON, results })
    await start()
    expect(ctx.notifications).toEqual([])

    results.set('acme/web#new', [2, 1])
    results.set('acme/web#review', [3])
    await nextCheck()
    expect(ctx.notifications).toEqual([
      { title: 'New pull request', body: 'acme/web#2 PR 2 · by dana', onClick: expect.any(Function) },
      { title: 'Review requested', body: 'acme/web#3 PR 3 · by dana', onClick: expect.any(Function) }
    ])
    await ctx.notifications[0]!.onClick!()
    expect(ctx.openedUrls).toEqual(['https://github.com/acme/web/pull/2'])
  })

  it('notifies once, as a review request, about a new pull request that asks for the user’s review', async () => {
    const results = new Map<string, number[]>()
    const { ctx, start, nextCheck } = await setup({ settings: ON, results })
    await start()
    results.set('acme/web#new', [4])
    results.set('acme/web#review', [4])
    await nextCheck()
    expect(ctx.notifications.map(({ title, body }) => [title, body])).toEqual([['Review requested', 'acme/web#4 PR 4 · by dana']])
  })

  it('searches only the boxes checked for each repository', async () => {
    const { start, fake } = await setup({
      settings: { newPullRequests: true, repositories: [watched('acme/web', false, true), watched('acme/api', false, false)] }
    })
    await start()
    expect(fake.queries).toHaveLength(1)
    expect(fake.queries[0]).toContain('review-requested:@me repo:acme/web')
    expect(fake.queries[0]).not.toContain('repo:acme/api')
    expect(fake.queries[0]).not.toContain('-author:@me repo:acme/web')
  })

  it('learns a repository added later on its first check, still notifying about the others', async () => {
    const results = new Map<string, number[]>([['acme/api#new', [7]]])
    const { ctx, call, start, nextCheck } = await setup({ settings: ON, results })
    await start()
    await call('plugin:github:set-notification-settings', { newPullRequests: true, repositories: [watched('acme/web'), watched('acme/api')] })
    results.set('acme/web#new', [5])
    await nextCheck()
    expect(ctx.notifications.map(({ body }) => body)).toEqual(['acme/web#5 PR 5 · by dana'])
  })

  it('learns again after the switch is turned off and on', async () => {
    const results = new Map<string, number[]>()
    const { ctx, call, start, nextCheck } = await setup({ settings: ON, results })
    await start()
    await call('plugin:github:set-notification-settings', { ...ON, newPullRequests: false })
    await call('plugin:github:set-notification-settings', ON)
    results.set('acme/web#new', [6])
    await nextCheck()
    expect(ctx.notifications).toEqual([])
  })

  it(`shows at most ${MAX_NOTIFICATIONS_PER_CHECK} notifications per check, marking the rest seen`, async () => {
    const results = new Map<string, number[]>()
    const { ctx, start, nextCheck } = await setup({ settings: ON, results })
    await start()
    results.set('acme/web#new', [11, 12, 13, 14, 15, 16])
    await nextCheck()
    expect(ctx.notifications).toHaveLength(MAX_NOTIFICATIONS_PER_CHECK)
    await nextCheck()
    expect(ctx.notifications).toHaveLength(MAX_NOTIFICATIONS_PER_CHECK)
  })

  it('reports a failed check and keeps checking', async () => {
    const results = new Map<string, number[]>()
    const { ctx, start, nextCheck, fake, log } = await setup({ settings: ON, results })
    await start()
    fake.state.fail = true
    await nextCheck()
    expect(log.warn).toHaveBeenCalledWith('[github] could not check for new pull requests', expect.any(Error))
    results.set('acme/web#new', [8])
    await nextCheck()
    expect(ctx.notifications.map(({ body }) => body)).toEqual(['acme/web#8 PR 8 · by dana'])
  })

  it('stops checking when the app stops', async () => {
    const { ctx, start, nextCheck, fake } = await setup({ settings: ON })
    await start()
    for (const hook of ctx.hooks.stop) await hook()
    await nextCheck()
    expect(fake.queries).toHaveLength(1)
  })
})

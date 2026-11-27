import { describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createGithubMain, type GithubMainDependencies } from './main'
import { GH_ARGS } from './gh'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const GH = '/opt/local/bin/gh'
const URL_1 = 'https://github.com/acme/web/pull/1'

const ANSWER = {
  data: {
    toReview: {
      nodes: [
        {
          number: 1,
          title: 'Review me',
          url: URL_1,
          updatedAt: '2026-11-06T08:00:00Z',
          repository: { nameWithOwner: 'acme/web' },
          author: { login: 'dana' },
          reviewDecision: 'REVIEW_REQUIRED',
          commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }
        }
      ]
    },
    mine: { nodes: [] }
  }
}

async function setup(gh: Partial<GithubMainDependencies['gh']> = {}) {
  const ctx = fakeDesktopMainContext()
  const run = vi.fn(async () => JSON.stringify(ANSWER))
  await createGithubMain({ gh: { find: async () => GH, run, ...gh } })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return handler(EVENT, ...args)
  }
  return { ctx, call, run }
}

describe('github pull-requests channel', () => {
  it('runs the query with the installed gh and lists both searches', async () => {
    const { call, run } = await setup()

    expect(await call('plugin:github:pull-requests')).toEqual({
      source: 'gh',
      toReview: [
        {
          url: URL_1,
          repo: 'acme/web',
          number: 1,
          title: 'Review me',
          author: 'dana',
          updatedAt: '2026-11-06T08:00:00Z',
          review: 'review_required',
          checks: 'pass',
          approvals: 0,
          comments: 0
        }
      ],
      mine: []
    })
    expect(run).toHaveBeenCalledWith(GH, [...GH_ARGS])
  })

  it('answers source none without running anything when gh is not installed', async () => {
    const run = vi.fn()
    const { call } = await setup({ find: async () => undefined, run })

    expect(await call('plugin:github:pull-requests')).toEqual({ source: 'none' })
    expect(run).not.toHaveBeenCalled()
  })

  it('names the first line of a gh failure and how to sign in', async () => {
    const { call } = await setup({
      run: async () => {
        throw new Error('To get started with GitHub CLI, please run:  gh auth login\nmore')
      }
    })

    await expect(call('plugin:github:pull-requests')).rejects.toThrow(
      'The GitHub CLI could not list your pull requests (To get started with GitHub CLI, please run:  gh auth login). Sign in with `gh auth login`.'
    )
  })

  it('refuses an answer that is not JSON', async () => {
    const { call } = await setup({ run: async () => 'not json' })

    await expect(call('plugin:github:pull-requests')).rejects.toThrow('The GitHub CLI did not answer JSON.')
  })
})

describe('github open channel', () => {
  it('opens a github.com pull request URL in the browser', async () => {
    const { ctx, call } = await setup()

    await call('plugin:github:open', URL_1)
    expect(ctx.openedUrls).toEqual([URL_1])
  })

  it('refuses anything else, opening nothing', async () => {
    const { ctx, call } = await setup()

    for (const url of ['https://evil.example/acme/web/pull/1', 'file:///etc/passwd', 42]) {
      await expect(call('plugin:github:open', url)).rejects.toThrow(
        'Plugin "github" cannot open the pull request: that is not a GitHub pull request URL.'
      )
    }
    expect(ctx.openedUrls).toEqual([])
  })
})

describe('github actions for the assistant', () => {
  it('lists the pull requests and the unread notifications, read-only, as the channels do', async () => {
    const { ctx, call } = await setup()

    expect([...ctx.actions.values()].map(({ name, readOnly }) => [name, readOnly])).toEqual([
      ['pull-requests', true],
      ['notifications', true]
    ])
    expect(await ctx.runAction('pull-requests', {})).toEqual(await call('plugin:github:pull-requests'))
  })

  it('hands gh the run\'s signal, so a stopped chat stops the query', async () => {
    const { ctx, run } = await setup()
    const { signal } = new AbortController()
    await ctx.runAction('pull-requests', {}, { signal })
    await ctx.runAction('notifications', {}, { signal })
    expect(run.mock.calls.length).toBeGreaterThan(1)
    for (const call of run.mock.calls) expect((call as unknown[])[2]).toEqual({ signal })
  })

it('rejects, rather than answering without comments, when the run stops during the comment reads', async () => {
    const notification = {
      id: '1',
      unread: true,
      reason: 'comment',
      updated_at: '2026-11-06T08:00:00Z',
      subject: {
        title: 'Thread 1',
        url: 'https://api.github.com/repos/acme/web/issues/1',
        latest_comment_url: 'https://api.github.com/repos/acme/web/issues/comments/7',
        type: 'Issue'
      },
      repository: { full_name: 'acme/web', html_url: 'https://github.com/acme/web' }
    }
    const stop = new AbortController()
    const run = vi.fn(async (_file: string, args: string[]) => {
      if (args.includes('repos/acme/web/issues/comments/7')) {
        stop.abort()
        throw new Error('The operation was aborted')
      }
      return JSON.stringify([notification])
    })
    const { ctx } = await setup({ run })
    await expect(ctx.runAction('notifications', {}, { signal: stop.signal })).rejects.toThrow()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('reads the unread notifications through gh', async () => {
    const run = vi.fn(async () => '[]')
    const { ctx } = await setup({ run })
    expect(await ctx.runAction('notifications', {})).toEqual({ source: 'gh', notifications: [] })
  })
})

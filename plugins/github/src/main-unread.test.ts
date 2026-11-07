import { describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createGithubMain, type GithubMainDependencies } from './main'
import { GH_UNREAD_ARGS, ghApiArgs } from './gh'
import { MAX_UNREAD_COMMENTS } from './github'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const GH = '/opt/homebrew/bin/gh'
const API = 'https://api.github.com/repos/acme/web'

const pull = (id: string, updatedAt = '2026-11-06T08:00:00Z') => ({
  id,
  unread: true,
  reason: 'review_requested',
  updated_at: updatedAt,
  subject: { title: `PR ${id}`, url: `${API}/pulls/${id}`, latest_comment_url: `${API}/pulls/${id}`, type: 'PullRequest' },
  repository: { full_name: 'acme/web', html_url: 'https://github.com/acme/web' }
})

/** A notification about a comment: its latest comment differs from its subject. */
const commented = (id: string, updatedAt = '2026-11-06T08:00:00Z') => ({
  ...pull(id, updatedAt),
  reason: 'mention',
  subject: { ...pull(id).subject, latest_comment_url: `${API}/issues/comments/${id}` }
})

const COMMENT = (id: string) => ({
  user: { login: 'dana' },
  body: `Comment ${id}`,
  html_url: `https://github.com/acme/web/pull/${id}#issuecomment-${id}`
})

/** A `gh` answering the notification list and, by path, the comments in `comments` (others fail). */
function fakeGh(notifications: unknown, comments: Record<string, unknown> = {}) {
  return vi.fn(async (_program: string, args: string[]) => {
    if (args.join(' ') === GH_UNREAD_ARGS.join(' ')) return JSON.stringify(notifications)
    const path = args[1]!
    if (args.length === 2 && path in comments) return JSON.stringify(comments[path])
    throw new Error('HTTP 404')
  })
}

async function setup(run: GithubMainDependencies['gh']['run'], find: GithubMainDependencies['gh']['find'] = async () => GH) {
  const ctx = fakeDesktopMainContext()
  await createGithubMain({ gh: { find, run } })(ctx)
  const call = () => ctx.handlers.get('plugin:github:unread')!(EVENT)
  return { ctx, call }
}

describe('github unread channel handler', () => {
  it('lists the unread notifications, newest first, with the comment text of the ones about a comment', async () => {
    const run = fakeGh([pull('12', '2026-11-06T08:00:00Z'), commented('13', '2026-11-06T09:00:00Z')], {
      'repos/acme/web/issues/comments/13': COMMENT('13')
    })
    const { call } = await setup(run)

    expect(await call()).toEqual({ source: 'gh', notifications: [
      {
        id: '13',
        reason: 'mention',
        type: 'PullRequest',
        repo: 'acme/web',
        title: 'PR 13',
        url: 'https://github.com/acme/web/pull/13',
        updatedAt: '2026-11-06T09:00:00Z',
        comment: { author: 'dana', body: 'Comment 13', url: 'https://github.com/acme/web/pull/13#issuecomment-13' }
      },
      {
        id: '12',
        reason: 'review_requested',
        type: 'PullRequest',
        repo: 'acme/web',
        title: 'PR 12',
        url: 'https://github.com/acme/web/pull/12',
        updatedAt: '2026-11-06T08:00:00Z'
      }
    ] })
    expect(run).toHaveBeenCalledWith(GH, [...GH_UNREAD_ARGS])
    expect(run).toHaveBeenCalledWith(GH, ghApiArgs('repos/acme/web/issues/comments/13'))
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('only ever reads: every gh call is a plain `gh api <path>`', async () => {
    const run = fakeGh([pull('1'), commented('2')], { 'repos/acme/web/issues/comments/2': COMMENT('2') })
    const { call } = await setup(run)
    await call()

    expect(GH_UNREAD_ARGS).toEqual(['api', 'notifications?per_page=50'])
    for (const [, args] of run.mock.calls) {
      expect(args).toHaveLength(2)
      expect(args[0]).toBe('api')
      expect(args.join(' ')).not.toMatch(/-X|--method|-f|-F|--field|--input|PATCH|PUT|DELETE|POST/)
    }
  })

  it('drops only the comment when its fetch fails or is unreadable', async () => {
    const run = fakeGh([commented('1'), commented('2')], { 'repos/acme/web/issues/comments/2': { body: 5 } })
    const { call } = await setup(run)

    const answer = ((await call()) as { notifications: Array<{ id: string; comment?: unknown }> }).notifications
    expect(answer.map(({ id }) => id).sort()).toEqual(['1', '2'])
    expect(answer.every((item) => !('comment' in item))).toBe(true)
  })

  it('fetches the comment of at most the first MAX_UNREAD_COMMENTS notifications', async () => {
    const count = MAX_UNREAD_COMMENTS + 5
    const items = Array.from({ length: count }, (_, index) =>
      commented(String(index), new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString())
    )
    const comments = Object.fromEntries(items.map(({ id }) => [`repos/acme/web/issues/comments/${id}`, COMMENT(id)]))
    const run = fakeGh(items, comments)
    const { call } = await setup(run)

    const answer = ((await call()) as { notifications: Array<{ id: string; comment?: unknown }> }).notifications
    expect(answer).toHaveLength(count)
    expect(answer.filter(({ comment }) => comment !== undefined)).toHaveLength(MAX_UNREAD_COMMENTS)
    expect(answer.slice(0, MAX_UNREAD_COMMENTS).every(({ comment }) => comment !== undefined)).toBe(true)
    expect(run).toHaveBeenCalledTimes(1 + MAX_UNREAD_COMMENTS)
  })

  it('answers that gh is missing, without running anything, when it is not installed', async () => {
    const run = vi.fn()
    const { call } = await setup(run, async () => undefined)

    expect(await call()).toEqual({ source: 'none' })
    expect(run).not.toHaveBeenCalled()
  })

  it('names the first line of a gh failure and how to sign in', async () => {
    const { call } = await setup(async () => {
      throw new Error('To get started with GitHub CLI, please run:  gh auth login\nmore')
    })

    await expect(call()).rejects.toThrow(
      'The GitHub CLI could not list your unread notifications (To get started with GitHub CLI, please run:  gh auth login). Sign in with `gh auth login`.'
    )
  })

  it('refuses an answer that is not JSON', async () => {
    const { call } = await setup(async () => 'not json')

    await expect(call()).rejects.toThrow('The GitHub CLI did not answer JSON.')
  })
})

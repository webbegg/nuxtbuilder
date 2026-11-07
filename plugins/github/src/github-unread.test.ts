import { describe, expect, it } from 'vitest'
import { GITHUB_CHANNELS, MAX_COMMENT_CHARS, MAX_UNREAD, apiPathFrom, unreadCommentFrom, unreadEntriesFrom } from './github'

const notification = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  unread: true,
  reason: 'review_requested',
  updated_at: '2026-11-06T08:00:00Z',
  subject: {
    title: `Thread ${id}`,
    url: `https://api.github.com/repos/acme/web/pulls/${id}`,
    latest_comment_url: `https://api.github.com/repos/acme/web/pulls/${id}`,
    type: 'PullRequest'
  },
  repository: { full_name: 'acme/web', html_url: 'https://github.com/acme/web' },
  ...overrides
})

const subject = (overrides: Record<string, unknown>) => ({
  ...notification('1').subject,
  ...overrides
})

describe('github unread channel', () => {
  it('is named plugin:github:unread', () => {
    expect(GITHUB_CHANNELS.unread).toBe('plugin:github:unread')
  })
})

describe('github unread notifications', () => {
  it('reads a pull request notification with its html URL, newest first', () => {
    const entries = unreadEntriesFrom([
      notification('12', { updated_at: '2026-11-06T08:00:00Z' }),
      notification('13', { updated_at: '2026-11-06T09:30:00Z', reason: 'mention' })
    ])

    expect(entries.map(({ unread }) => unread)).toEqual([
      {
        id: '13',
        reason: 'mention',
        type: 'PullRequest',
        repo: 'acme/web',
        title: 'Thread 13',
        url: 'https://github.com/acme/web/pull/13',
        updatedAt: '2026-11-06T09:30:00Z'
      },
      {
        id: '12',
        reason: 'review_requested',
        type: 'PullRequest',
        repo: 'acme/web',
        title: 'Thread 12',
        url: 'https://github.com/acme/web/pull/12',
        updatedAt: '2026-11-06T08:00:00Z'
      }
    ])
  })

  it('converts issue and commit API URLs, and falls back to the repository page for the rest', () => {
    const urls = unreadEntriesFrom([
      notification('1', { subject: subject({ type: 'Issue', url: 'https://api.github.com/repos/acme/web/issues/5' }) }),
      notification('2', { subject: subject({ type: 'Commit', url: 'https://api.github.com/repos/acme/web/commits/abc123' }) }),
      notification('3', { subject: subject({ type: 'Release', url: 'https://api.github.com/repos/acme/web/releases/9' }) }),
      notification('4', { subject: subject({ type: 'Discussion', url: null, latest_comment_url: null }) }),
      notification('5', { subject: subject({ url: 'https://evil.example/repos/acme/web/pulls/5' }) })
    ]).map(({ unread }) => unread.url)

    expect(urls).toEqual([
      'https://github.com/acme/web/issues/5',
      'https://github.com/acme/web/commit/abc123',
      'https://github.com/acme/web',
      'https://github.com/acme/web',
      'https://github.com/acme/web'
    ])
  })

  it('builds the repository page from its name when the notification names no html_url', () => {
    const [entry] = unreadEntriesFrom([
      notification('1', { subject: subject({ url: null }), repository: { full_name: 'acme/web' } })
    ])

    expect(entry!.unread.url).toBe('https://github.com/acme/web')
  })

  it('keeps the API path of the latest comment only when it differs from the subject', () => {
    const entries = unreadEntriesFrom([
      notification('1'),
      notification('2', {
        subject: subject({
          url: 'https://api.github.com/repos/acme/web/issues/2',
          latest_comment_url: 'https://api.github.com/repos/acme/web/issues/comments/777'
        })
      }),
      notification('3', { subject: subject({ latest_comment_url: null }) })
    ])

    expect(entries.map(({ commentPath }) => commentPath)).toEqual([undefined, 'repos/acme/web/issues/comments/777', undefined])
  })

  it('skips malformed notifications and read ones, and reads anything but a list as none', () => {
    const entries = unreadEntriesFrom([
      notification('1', { unread: false }),
      notification('2', { id: 2 }),
      notification('3', { repository: null }),
      notification('4', { updated_at: undefined }),
      notification('5', { subject: null }),
      'nope',
      notification('6')
    ])

    expect(entries.map(({ unread }) => unread.id)).toEqual(['6'])
    for (const answer of [undefined, null, {}, 'x']) expect(unreadEntriesFrom(answer)).toEqual([])
  })

  it('lists at most MAX_UNREAD, the newest', () => {
    const many = Array.from({ length: MAX_UNREAD + 5 }, (_, index) =>
      notification(String(index), { updated_at: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString() })
    )
    const entries = unreadEntriesFrom(many)

    expect(entries).toHaveLength(MAX_UNREAD)
    expect(entries[0]!.unread.id).toBe(String(MAX_UNREAD + 4))
  })
})

describe('github unread comment', () => {
  it('reads the author, body and page of a comment', () => {
    expect(
      unreadCommentFrom({
        user: { login: 'dana' },
        body: 'Looks good, one nit.',
        html_url: 'https://github.com/acme/web/pull/12#issuecomment-777'
      })
    ).toEqual({ author: 'dana', body: 'Looks good, one nit.', url: 'https://github.com/acme/web/pull/12#issuecomment-777' })
  })

  it('truncates the body to MAX_COMMENT_CHARS', () => {
    const comment = unreadCommentFrom({ user: { login: 'dana' }, body: 'x'.repeat(MAX_COMMENT_CHARS + 500), html_url: 'https://github.com/a/b' })

    expect(comment!.body).toHaveLength(MAX_COMMENT_CHARS)
  })

  it('reads a deleted author as ghost and anything unreadable as no comment', () => {
    expect(unreadCommentFrom({ user: null, body: 'hi', html_url: 'https://github.com/a/b' })?.author).toBe('ghost')
    for (const answer of [undefined, null, 'x', { user: { login: 'dana' }, body: 1, html_url: 'https://github.com/a/b' }, { body: 'hi' }]) {
      expect(unreadCommentFrom(answer)).toBeUndefined()
    }
  })
})

describe('github api path', () => {
  it('reads the path of an api.github.com repository URL', () => {
    expect(apiPathFrom('https://api.github.com/repos/acme/web/issues/comments/1')).toBe('repos/acme/web/issues/comments/1')
  })

  it('refuses any other host, path or traversal', () => {
    for (const url of [
      'https://evil.example/repos/acme/web/issues/comments/1',
      'https://api.github.com/user',
      'https://api.github.com/repos/../admin',
      'http://api.github.com/repos/acme/web/issues/comments/1',
      null,
      42
    ]) {
      expect(apiPathFrom(url)).toBeUndefined()
    }
  })
})

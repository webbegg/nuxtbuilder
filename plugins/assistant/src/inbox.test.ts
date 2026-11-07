import { describe, expect, it } from 'vitest'
import { inboxFrom, isItemKey, itemKey, type InboxSources } from './inbox'

const notification = {
  id: '77',
  reason: 'review_requested',
  type: 'PullRequest',
  repo: 'acme/web',
  title: 'Add login page',
  url: 'https://github.com/acme/web/pull/3',
  updatedAt: '2026-11-07T09:00:00Z'
}
const commented = {
  ...notification,
  id: '78',
  reason: 'comment',
  updatedAt: '2026-11-07T10:30:00Z',
  comment: { author: 'ada', body: 'Can you rebase?', url: 'https://github.com/acme/web/pull/3#issuecomment-1' }
}
const comment = {
  id: '9001',
  ticketKey: 'ABC-1',
  ticketSummary: 'Fix the login',
  author: 'Grace',
  body: 'Any news on this?',
  created: '2026-11-07T08:00:00.000Z',
  url: 'https://acme.atlassian.net/browse/ABC-1?focusedCommentId=9001'
}
const ticket = {
  key: 'ABC-2',
  summary: 'Write the docs',
  status: 'In Progress',
  statusCategory: 'indeterminate' as const,
  updated: '2026-11-07T11:00:00.000+0100'
}

const connected: InboxSources = {
  github: { source: 'gh', notifications: [notification, commented] },
  jiraComments: { source: 'api', comments: [comment] },
  jiraTickets: { source: 'api', tickets: [ticket] }
}

describe('inboxFrom', () => {
  it('merges the three sources, newest first, each item keyed by source, kind and id', () => {
    const { items, missing } = inboxFrom(connected)
    expect(missing).toEqual([])
    expect(items.map((item) => item.key)).toEqual([
      'github:notification:78',
      'jira:ticket:ABC-2',
      'github:notification:77',
      'jira:comment:9001'
    ])
  })

  it('maps a GitHub notification, with its latest comment when there is one', () => {
    const { items } = inboxFrom(connected)
    expect(items.find((item) => item.key === 'github:notification:77')).toEqual({
      key: 'github:notification:77',
      source: 'github',
      kind: 'notification',
      title: 'Add login page',
      detail: 'acme/web · review requested',
      url: 'https://github.com/acme/web/pull/3',
      updatedAt: '2026-11-07T09:00:00.000Z'
    })
    expect(items.find((item) => item.key === 'github:notification:78')).toMatchObject({
      author: 'ada',
      body: 'Can you rebase?',
      url: 'https://github.com/acme/web/pull/3#issuecomment-1'
    })
  })

  it('maps a Jira comment and a Jira ticket, the ticket linking to its site', () => {
    const { items } = inboxFrom(connected)
    expect(items.find((item) => item.key === 'jira:comment:9001')).toEqual({
      key: 'jira:comment:9001',
      source: 'jira',
      kind: 'comment',
      title: 'Fix the login',
      detail: 'ABC-1',
      author: 'Grace',
      body: 'Any news on this?',
      url: comment.url,
      updatedAt: '2026-11-07T08:00:00.000Z'
    })
    expect(items.find((item) => item.key === 'jira:ticket:ABC-2')).toEqual({
      key: 'jira:ticket:ABC-2',
      source: 'jira',
      kind: 'ticket',
      title: 'Write the docs',
      detail: 'ABC-2 · In Progress',
      url: 'https://acme.atlassian.net/browse/ABC-2',
      updatedAt: '2026-11-07T10:00:00.000Z'
    })
  })

  it('leaves a ticket\'s url empty when no comment tells the Jira site', () => {
    const { items } = inboxFrom({ ...connected, jiraComments: { source: 'api', comments: [] } })
    expect(items.find((item) => item.kind === 'ticket')!.url).toBe('')
  })

  it('reports the sources that are not connected', () => {
    expect(inboxFrom({
      github: { source: 'none' },
      jiraComments: { source: 'none', comments: [] },
      jiraTickets: { source: 'none' }
    })).toEqual({ items: [], missing: ['github', 'jira-comments', 'jira'] })
  })

  it('has tickets but no comments when Jira is read through the CLI', () => {
    const { items, missing } = inboxFrom({
      ...connected,
      jiraComments: { source: 'cli', comments: [] },
      jiraTickets: { source: 'cli', tickets: [ticket] }
    })
    expect(missing).toEqual(['jira-comments'])
    expect(items.some((item) => item.kind === 'ticket')).toBe(true)
  })

  it('sorts an item with an unreadable date last, and skips what is not an item', () => {
    const { items } = inboxFrom({
      ...connected,
      github: { source: 'gh', notifications: [{ ...notification, updatedAt: 'soon' }, null as never, { id: 5 } as never] }
    })
    expect(items.at(-1)).toMatchObject({ key: 'github:notification:77', updatedAt: '1970-01-01T00:00:00.000Z' })
    expect(items).toHaveLength(3)
  })
})

describe('item keys', () => {
  it('builds and recognizes keys', () => {
    expect(itemKey('github', 'notification', '77')).toBe('github:notification:77')
    expect(isItemKey('jira:ticket:ABC-1')).toBe(true)
    expect(isItemKey('jira:comment:9001')).toBe(true)
    for (const bad of ['', 'jira:ticket:', 'slack:comment:1', 'jira:thing:1', 42, null, `jira:ticket:${'x'.repeat(400)}`]) {
      expect(isItemKey(bad)).toBe(false)
    }
  })
})

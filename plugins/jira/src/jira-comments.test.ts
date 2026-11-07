import { describe, expect, it } from 'vitest'
import {
  COMMENT_BODY_MAX,
  MAX_COMMENTS,
  RECENT_OPEN_TICKETS_JQL,
  accountIdFrom,
  adfToText,
  commentsFrom,
  latestComments,
  type JiraComment
} from './jira'

const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content })
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })
const text = (value: string) => ({ type: 'text', text: value })

describe('adfToText', () => {
  it('joins the paragraphs of a document with a line break', () => {
    expect(adfToText(doc(paragraph(text('First.')), paragraph(text('Second '), text('part.'))))).toBe('First.\nSecond part.')
  })

  it('reads a hard break as a line break and a mention as its text', () => {
    const body = doc(
      paragraph(
        { type: 'mention', attrs: { id: 'a1', text: '@Ana' } },
        text(' please look'),
        { type: 'hardBreak' },
        text('at this')
      )
    )
    expect(adfToText(body)).toBe('@Ana please look\nat this')
  })

  it('falls back to a bare @ for a mention without text', () => {
    expect(adfToText(doc(paragraph({ type: 'mention', attrs: { id: 'a1' } })))).toBe('@')
  })

  it('writes bullet and ordered lists one item per line', () => {
    const item = (value: string) => ({ type: 'listItem', content: [paragraph(text(value))] })
    const body = doc(
      { type: 'bulletList', content: [item('one'), item('two')] },
      { type: 'orderedList', content: [item('first'), item('second')] }
    )
    expect(adfToText(body)).toBe('- one\n- two\n1. first\n2. second')
  })

  it('indents the lines of a nested list under its item', () => {
    const item = (...content: unknown[]) => ({ type: 'listItem', content })
    const body = doc({
      type: 'bulletList',
      content: [item(paragraph(text('outer')), { type: 'bulletList', content: [item(paragraph(text('inner')))] })]
    })
    expect(adfToText(body)).toBe('- outer\n  - inner')
  })

  it('recurses into the content of unknown nodes', () => {
    const body = doc({ type: 'panel', attrs: { panelType: 'info' }, content: [paragraph(text('Heads up'))] })
    expect(adfToText(body)).toBe('Heads up')
    expect(adfToText({ type: 'somethingNew', content: [text('a'), text('b')] })).toBe('ab')
  })

  it('reads the text of an emoji or a link card and skips what carries none', () => {
    const body = doc(
      paragraph(
        { type: 'emoji', attrs: { shortName: ':smile:', text: '😄' } },
        { type: 'inlineCard', attrs: { url: 'https://acme.atlassian.net/browse/IND-1' } },
        { type: 'media', attrs: { id: 'x' } }
      )
    )
    expect(adfToText(body)).toBe('😄https://acme.atlassian.net/browse/IND-1')
  })

  it('answers plain strings as they are and nothing for anything else', () => {
    expect(adfToText('already text')).toBe('already text')
    expect(adfToText(undefined)).toBe('')
    expect(adfToText(null)).toBe('')
    expect(adfToText(42)).toBe('')
    expect(adfToText({ type: 'doc' })).toBe('')
  })
})

const NOW = Date.parse('2026-11-07T12:00:00.000Z')
const SELECTION = {
  site: 'https://acme.atlassian.net',
  accountId: 'me',
  ticket: { key: 'IND-7', summary: 'Fix the login' },
  now: NOW
}

const comment = (id: string, created: string, accountId = 'other', name = 'Ana Pérez', body: unknown = doc(paragraph(text(`Comment ${id}`)))) => ({
  id,
  author: { accountId, displayName: name },
  body,
  created
})

describe('accountIdFrom', () => {
  it('reads the account id of a /myself answer', () => {
    expect(accountIdFrom({ accountId: 'a1', emailAddress: 'me@acme.com' })).toBe('a1')
  })

  it('answers nothing without one', () => {
    expect(accountIdFrom({})).toBeUndefined()
    expect(accountIdFrom({ accountId: '' })).toBeUndefined()
    expect(accountIdFrom('nope')).toBeUndefined()
  })
})

describe('commentsFrom', () => {
  it('lists the comments by others with the ticket, a plain text body, an ISO date and a link', () => {
    const answer = { comments: [comment('10001', '2026-11-06T09:30:00.000+0100')] }

    expect(commentsFrom(answer, SELECTION)).toEqual([
      {
        id: '10001',
        ticketKey: 'IND-7',
        ticketSummary: 'Fix the login',
        author: 'Ana Pérez',
        body: 'Comment 10001',
        created: '2026-11-06T08:30:00.000Z',
        url: 'https://acme.atlassian.net/browse/IND-7?focusedCommentId=10001'
      }
    ])
  })

  it('keeps the comments of the last 7 days only', () => {
    const answer = {
      comments: [
        comment('1', '2026-11-07T11:00:00.000+0000'),
        comment('2', '2026-10-31T12:00:01.000+0000'),
        comment('3', '2026-10-31T11:59:59.000+0000'),
        comment('4', '2026-10-01T00:00:00.000+0000')
      ]
    }
    expect(commentsFrom(answer, SELECTION).map(({ id }) => id)).toEqual(['1', '2'])
  })

  it('drops the comments of the current user', () => {
    const answer = {
      comments: [comment('1', '2026-11-06T09:00:00.000+0000', 'me', 'Me'), comment('2', '2026-11-06T10:00:00.000+0000')]
    }
    expect(commentsFrom(answer, SELECTION).map(({ id }) => id)).toEqual(['2'])
  })

  it('keeps a comment without a known author, as unknown', () => {
    const answer = { comments: [{ id: '1', body: doc(paragraph(text('hi'))), created: '2026-11-06T09:00:00.000+0000' }] }
    expect(commentsFrom(answer, SELECTION)[0]).toMatchObject({ id: '1', author: 'Unknown' })
  })

  it('truncates the body to the limit', () => {
    const long = 'x'.repeat(COMMENT_BODY_MAX + 500)
    const answer = { comments: [comment('1', '2026-11-06T09:00:00.000+0000', 'other', 'Ana', doc(paragraph(text(long))))] }
    expect(commentsFrom(answer, SELECTION)[0]!.body).toBe('x'.repeat(COMMENT_BODY_MAX))
  })

  it('skips malformed comments and answers', () => {
    const answer = {
      comments: [
        null,
        'x',
        { author: { accountId: 'other' }, created: '2026-11-06T09:00:00.000+0000' },
        { id: '2', created: 'not a date' },
        { id: '3' },
        comment('4', '2026-11-06T09:00:00.000+0000')
      ]
    }
    expect(commentsFrom(answer, SELECTION).map(({ id }) => id)).toEqual(['4'])
    expect(commentsFrom({}, SELECTION)).toEqual([])
    expect(commentsFrom('nope', SELECTION)).toEqual([])
  })
})

describe('latestComments', () => {
  const at = (id: string, created: string): JiraComment => ({
    id,
    ticketKey: 'IND-7',
    ticketSummary: '',
    author: 'Ana',
    body: '',
    created,
    url: ''
  })

  it('sorts newest first', () => {
    const sorted = latestComments([at('a', '2026-11-05T10:00:00.000Z'), at('b', '2026-11-07T10:00:00.000Z'), at('c', '2026-11-06T10:00:00.000Z')])
    expect(sorted.map(({ id }) => id)).toEqual(['b', 'c', 'a'])
  })

  it('keeps at most the limit', () => {
    const many = Array.from({ length: MAX_COMMENTS + 10 }, (_, index) =>
      at(String(index), new Date(NOW - index * 60_000).toISOString())
    )
    const kept = latestComments(many)
    expect(kept).toHaveLength(MAX_COMMENTS)
    expect(kept[0]!.id).toBe('0')
  })
})

describe('RECENT_OPEN_TICKETS_JQL', () => {
  it('is the open assigned tickets, updated in the last 7 days', () => {
    expect(RECENT_OPEN_TICKETS_JQL).toBe(
      'assignee = currentUser() AND statusCategory != Done AND updated >= -7d ORDER BY updated DESC'
    )
  })
})

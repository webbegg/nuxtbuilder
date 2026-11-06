import { describe, expect, it } from 'vitest'
import {
  boardColumnsFrom,
  boardIdFrom,
  browseUrl,
  connectProblem,
  emailProblem,
  isTicketKey,
  normalizeSite,
  orderTickets,
  projectOf,
  siteFromIssues,
  siteProblem,
  ticketsFrom,
  tokenProblem,
  type JiraTicket
} from './jira'

const issue = (key: string, fields: Record<string, unknown> = {}) => ({
  id: '10001',
  key,
  self: `https://acme.atlassian.net/rest/api/3/issue/${key}`,
  fields: {
    summary: `Summary of ${key}`,
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate', name: 'In Progress' } },
    priority: { name: 'High' },
    issuetype: { name: 'Bug' },
    ...fields
  }
})

describe('normalizeSite', () => {
  it('keeps the https origin of a site URL, without a path or a trailing slash', () => {
    expect(normalizeSite('https://acme.atlassian.net/jira/software/projects/IND/boards/1')).toBe(
      'https://acme.atlassian.net'
    )
    expect(normalizeSite('  https://Acme.atlassian.net/  ')).toBe('https://acme.atlassian.net')
  })

  it('reads a bare host name as https', () => {
    expect(normalizeSite('acme.atlassian.net')).toBe('https://acme.atlassian.net')
  })

  it('refuses plain http, credentials in the URL, hosts without a dot and non-text', () => {
    expect(normalizeSite('http://acme.atlassian.net')).toBeUndefined()
    expect(normalizeSite('https://me:secret@acme.atlassian.net')).toBeUndefined()
    expect(normalizeSite('localhost')).toBeUndefined()
    expect(normalizeSite('')).toBeUndefined()
    expect(normalizeSite(42)).toBeUndefined()
  })
})

describe('connection checks', () => {
  it('accepts a site, an email and a token', () => {
    expect(siteProblem('acme.atlassian.net')).toBeUndefined()
    expect(emailProblem(' me@acme.com ')).toBeUndefined()
    expect(tokenProblem(' ATATT3xFfGF0-token_value=123 ')).toBeUndefined()
    expect(
      connectProblem({ site: 'acme.atlassian.net', email: 'me@acme.com', token: 'ATATT3x' })
    ).toBeUndefined()
  })

  it('explains what is wrong with each field', () => {
    expect(siteProblem('http://acme.atlassian.net')).toBe(
      'Enter your Jira site, such as https://your-team.atlassian.net.'
    )
    expect(emailProblem('not an email')).toBe('Enter the email of your Atlassian account.')
    expect(tokenProblem('')).toBe('Enter an API token.')
    expect(tokenProblem('with a space')).toBe(
      'The API token can only hold letters, digits and symbols, with no spaces.'
    )
    expect(tokenProblem('x'.repeat(2049))).toBe('The API token is too long (at most 2048 characters).')
    expect(connectProblem('nope')).toBe('Enter your Jira site, email and API token.')
  })

  it('never repeats the token in its reason', () => {
    const token = 'secret token'
    expect(tokenProblem(token)).not.toContain(token)
    expect(connectProblem({ site: 'acme.atlassian.net', email: 'me@acme.com', token })).not.toContain(token)
  })
})

describe('ticketsFrom', () => {
  it('reads the issues of a REST search answer', () => {
    expect(ticketsFrom({ issues: [issue('IND-1')], isLast: true })).toEqual([
      {
        key: 'IND-1',
        summary: 'Summary of IND-1',
        status: 'In Progress',
        statusCategory: 'indeterminate',
        priority: 'High',
        type: 'Bug'
      }
    ])
  })

  it('reads a bare array of issues, as the Atlassian CLI prints', () => {
    expect(ticketsFrom([issue('IND-2'), issue('OPS-10')]).map((ticket) => ticket.key)).toEqual([
      'IND-2',
      'OPS-10'
    ])
  })

  it('skips entries without a valid key, and fills in missing fields', () => {
    const tickets = ticketsFrom([
      { key: 'not a key', fields: {} },
      null,
      { key: 'IND-3' },
      issue('IND-4', { summary: 7, status: { name: 'To Do', statusCategory: { key: 'weird' } } })
    ])
    expect(tickets).toEqual([
      { key: 'IND-3', summary: '', status: '', statusCategory: 'unknown' },
      {
        key: 'IND-4',
        summary: '',
        status: 'To Do',
        statusCategory: 'unknown',
        priority: 'High',
        type: 'Bug'
      }
    ])
  })

  it('reads the status id and when the ticket was last updated', () => {
    const [ticket] = ticketsFrom([
      issue('IND-5', {
        status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
        updated: '2026-11-05T10:22:33.123+0100'
      })
    ])
    expect(ticket).toMatchObject({ key: 'IND-5', statusId: '3', updated: '2026-11-05T10:22:33.123+0100' })
  })

  it('answers no tickets for anything that is not a list of issues', () => {
    expect(ticketsFrom(undefined)).toEqual([])
    expect(ticketsFrom({ errorMessages: ['bad'] })).toEqual([])
    expect(ticketsFrom('IND-1')).toEqual([])
  })
})

describe('ticket keys and links', () => {
  it('recognises Jira issue keys', () => {
    expect(isTicketKey('IND-142')).toBe(true)
    expect(isTicketKey('A1_B-7')).toBe(true)
    expect(isTicketKey('ind-142')).toBe(false)
    expect(isTicketKey('IND-142/../x')).toBe(false)
    expect(isTicketKey(142)).toBe(false)
  })

  it('links a ticket on its site', () => {
    expect(browseUrl('https://acme.atlassian.net', 'IND-142')).toBe(
      'https://acme.atlassian.net/browse/IND-142'
    )
  })

  it('takes the site from the first issue whose self link is https', () => {
    expect(siteFromIssues([{ self: 'http://x.example/1' }, issue('IND-1')])).toBe(
      'https://acme.atlassian.net'
    )
    expect(siteFromIssues({ issues: [issue('IND-1')] })).toBe('https://acme.atlassian.net')
    expect(siteFromIssues([{ key: 'IND-1' }])).toBeUndefined()
  })
})

describe('boards', () => {
  it('reads a board\'s columns in order, as the ids of their statuses, without empty columns', () => {
    const configuration = {
      id: 7,
      columnConfig: {
        columns: [
          { name: 'Backlog', statuses: [] },
          { name: 'To Do', statuses: [{ id: '10000', self: 'x' }] },
          { name: 'In Progress', statuses: [{ id: '3' }, { id: '10004' }] },
          { name: 'Done', statuses: [{ id: '10001' }, { id: 5 }] }
        ]
      }
    }
    expect(boardColumnsFrom(configuration)).toEqual([['10000'], ['3', '10004'], ['10001']])
    expect(boardColumnsFrom({})).toEqual([])
    expect(boardColumnsFrom(null)).toEqual([])
  })

  it('takes the project\'s own board, else the first board listed', () => {
    const boards = {
      values: [
        { id: 4, location: { projectKey: 'OPS' } },
        { id: 9, location: { projectKey: 'IND' } }
      ]
    }
    expect(boardIdFrom(boards, 'IND')).toBe(9)
    expect(boardIdFrom(boards, 'WEB')).toBe(4)
    expect(boardIdFrom({ values: [] }, 'IND')).toBeUndefined()
    expect(boardIdFrom({ values: [{ id: 'x' }] }, 'IND')).toBeUndefined()
  })

  it('reads a ticket\'s project from its key', () => {
    expect(projectOf('IND-142')).toBe('IND')
    expect(projectOf('A2B-7')).toBe('A2B')
  })
})

describe('orderTickets', () => {
  const ticket = (key: string, statusId: string, updated: string, statusCategory: JiraTicket['statusCategory'] = 'new'): JiraTicket => ({
    key,
    summary: key,
    status: statusId,
    statusCategory,
    statusId,
    updated
  })
  // To Do, In Progress, In Review, Done.
  const board = [['1'], ['3'], ['4'], ['5']]
  const keys = (tickets: JiraTicket[]) => tickets.map((t) => t.key)

  it('lists the last column of the board first, and the most recently updated first within a column', () => {
    const tickets = [
      ticket('IND-1', '1', '2026-11-05T09:00:00.000+0000'),
      ticket('IND-2', '3', '2026-11-04T09:00:00.000+0000'),
      ticket('IND-3', '4', '2026-11-01T09:00:00.000+0000'),
      ticket('IND-4', '3', '2026-11-05T09:00:00.000+0100'),
      ticket('IND-5', '1', '2026-11-06T09:00:00.000+0000')
    ]
    expect(keys(orderTickets(tickets, new Map([['IND', board]])))).toEqual(['IND-3', 'IND-4', 'IND-2', 'IND-5', 'IND-1'])
  })

  it('hides the tickets in the board\'s done column', () => {
    const tickets = [ticket('IND-1', '5', '2026-11-05T09:00:00.000+0000'), ticket('IND-2', '1', '2026-11-05T09:00:00.000+0000')]
    expect(keys(orderTickets(tickets, new Map([['IND', board]])))).toEqual(['IND-2'])
  })

  it('without a board, or off it, lists the tickets in progress before the ones to do', () => {
    const tickets = [
      ticket('OPS-1', '1', '2026-11-06T09:00:00.000+0000', 'new'),
      ticket('OPS-2', '3', '2026-11-01T09:00:00.000+0000', 'indeterminate'),
      ticket('IND-9', '77', '2026-11-02T09:00:00.000+0000', 'indeterminate')
    ]
    expect(keys(orderTickets(tickets, new Map([['IND', board]])))).toEqual(['IND-9', 'OPS-2', 'OPS-1'])
  })

  it('puts the tickets without an update date last, and does not change the list it is given', () => {
    const tickets = [{ key: 'IND-1', summary: '', status: '', statusCategory: 'new' as const }, ticket('IND-2', '1', '2026-11-01T09:00:00.000+0000')]
    const copy = structuredClone(tickets)
    expect(keys(orderTickets(tickets, new Map()))).toEqual(['IND-2', 'IND-1'])
    expect(tickets).toEqual(copy)
  })
})

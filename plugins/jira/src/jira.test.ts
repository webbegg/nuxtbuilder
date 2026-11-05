import { describe, expect, it } from 'vitest'
import {
  browseUrl,
  connectProblem,
  emailProblem,
  isTicketKey,
  normalizeSite,
  siteFromIssues,
  siteProblem,
  ticketsFrom,
  tokenProblem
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

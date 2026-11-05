// The Jira tickets and connection as the renderer sees them, the channels that read and change
// them, and the checks and parsers both halves share. Free of Nuxt, Electron and Node imports.
// The API token never leaves the main process: no channel answers it.

export const JIRA_CHANNELS = {
  /** Answers the `JiraConnection`. */
  connection: 'plugin:jira:connection',
  /** Checks a `JiraConnectRequest` with Jira, then stores it; answers the `JiraConnection`. */
  connect: 'plugin:jira:connect',
  /** Removes the stored site, email and token; answers the `JiraConnection`. */
  disconnect: 'plugin:jira:disconnect',
  /** Answers the `JiraTicketList`. */
  tickets: 'plugin:jira:tickets',
  /** Opens the ticket of the key it is given in the default browser. */
  open: 'plugin:jira:open'
} as const

export type JiraChannel = (typeof JIRA_CHANNELS)[keyof typeof JIRA_CHANNELS]

/** The stored Jira connection. It never carries the API token. */
export type JiraConnection = { status: 'api-token'; site: string; email: string } | { status: 'none' }

/** What Settings sends to connect: the site URL, the account email and an API token. */
export interface JiraConnectRequest {
  site: string
  email: string
  token: string
}

/** Jira's status categories; `unknown` for anything else. */
export type StatusCategory = 'new' | 'indeterminate' | 'done' | 'unknown'

export interface JiraTicket {
  key: string
  summary: string
  /** The status name, such as `In Progress`. */
  status: string
  statusCategory: StatusCategory
  priority?: string
  /** The issue type name, such as `Bug`. */
  type?: string
}

/**
 * The open tickets assigned to the user, from the Jira API (an API token is set) or from the
 * Atlassian CLI (no token is set); `none` when there is no token and the CLI is not installed.
 */
export type JiraTicketList = { source: 'api' | 'cli'; tickets: JiraTicket[] } | { source: 'none' }

/** The tickets listed: assigned to the user and not done, most important first. */
export const OPEN_TICKETS_JQL =
  'assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC, updated DESC'

/** The issue fields a search asks for (Jira answers only ids without them). */
export const TICKET_FIELDS = ['summary', 'status', 'priority', 'issuetype'] as const

/** The most tickets listed. */
export const MAX_TICKETS = 50

/** The longest API token accepted; Atlassian's are about two hundred characters. */
export const TOKEN_MAX_LENGTH = 2048

/**
 * The https origin of a Jira site URL, such as `https://acme.atlassian.net`, or `undefined`
 * when `value` is not one. A bare host name reads as https; plain http, credentials in the URL
 * and hosts without a dot are refused, so the token only ever goes over https to a real host.
 */
export function normalizeSite(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (text === '') return undefined
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return undefined
  if (!url.hostname.includes('.')) return undefined
  return url.origin
}

export const siteProblem = (value: unknown): string | undefined =>
  normalizeSite(value) === undefined ? 'Enter your Jira site, such as https://your-team.atlassian.net.' : undefined

export const emailProblem = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
    ? undefined
    : 'Enter the email of your Atlassian account.'

/** Why `value` is not an acceptable API token, once trimmed; the reason never repeats it. */
export function tokenProblem(value: unknown): string | undefined {
  if (typeof value !== 'string') return 'The API token must be text.'
  const token = value.trim()
  if (token === '') return 'Enter an API token.'
  if (token.length > TOKEN_MAX_LENGTH) return `The API token is too long (at most ${TOKEN_MAX_LENGTH} characters).`
  if (!/^[\x21-\x7E]+$/.test(token)) return 'The API token can only hold letters, digits and symbols, with no spaces.'
  return undefined
}

/** Why `value` is not an acceptable `JiraConnectRequest`, or `undefined` when it is. */
export function connectProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'Enter your Jira site, email and API token.'
  const request = value as Partial<Record<keyof JiraConnectRequest, unknown>>
  return siteProblem(request.site) ?? emailProblem(request.email) ?? tokenProblem(request.token)
}

/** Whether `value` is a Jira issue key, such as `IND-142`. */
export const isTicketKey = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]*-[1-9]\d*$/.test(value)

/** The page of ticket `key` on `site` (an origin from `normalizeSite`). */
export const browseUrl = (site: string, key: string): string => `${site}/browse/${encodeURIComponent(key)}`

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/** The issues of a search answer: a REST answer's `issues`, or a bare array as the CLI prints. */
function issuesOf(answer: unknown): unknown[] {
  if (Array.isArray(answer)) return answer
  const issues = record(answer)?.issues
  return Array.isArray(issues) ? issues : []
}

const CATEGORIES: readonly StatusCategory[] = ['new', 'indeterminate', 'done']

function ticketFrom(value: unknown): JiraTicket | undefined {
  const issue = record(value)
  if (!issue || !isTicketKey(issue.key)) return undefined
  const fields = record(issue.fields) ?? {}
  const status = record(fields.status)
  const category = text(record(status?.statusCategory)?.key) as StatusCategory | undefined
  const priority = text(record(fields.priority)?.name)
  const type = text(record(fields.issuetype)?.name)
  return {
    key: issue.key,
    summary: text(fields.summary) ?? '',
    status: text(status?.name) ?? '',
    statusCategory: category && CATEGORIES.includes(category) ? category : 'unknown',
    ...(priority !== undefined && { priority }),
    ...(type !== undefined && { type })
  }
}

/** The tickets of a Jira search answer (REST or Atlassian CLI), skipping malformed issues. */
export const ticketsFrom = (answer: unknown): JiraTicket[] =>
  issuesOf(answer).flatMap((issue) => ticketFrom(issue) ?? [])

/** The site of a search answer: the https origin of the first issue's `self` link. */
export function siteFromIssues(answer: unknown): string | undefined {
  for (const issue of issuesOf(answer)) {
    const self = text(record(issue)?.self)
    if (self?.startsWith('https://')) return normalizeSite(self)
  }
  return undefined
}

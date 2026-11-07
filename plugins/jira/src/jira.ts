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
  /** Answers the `JiraCommentsResult`. */
  comments: 'plugin:jira:comments',
  /** Opens the ticket of the key it is given in the default browser. */
  open: 'plugin:jira:open',
  /** Answers the `JiraNotificationState`. */
  notificationSettings: 'plugin:jira:notification-settings',
  /** Saves `JiraNotificationSettings`; answers the `JiraNotificationState`. */
  setNotificationSettings: 'plugin:jira:set-notification-settings'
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
  /** The status id, which a board's columns map. */
  statusId?: string
  /** When the ticket was last updated, as Jira writes it (`2026-11-05T10:22:33.123+0100`). */
  updated?: string
  priority?: string
  /** The issue type name, such as `Bug`. */
  type?: string
}

/**
 * The open tickets assigned to the user, from the Jira API (an API token is set) or from the
 * Atlassian CLI (no token is set); `none` when there is no token and the CLI is not installed.
 */
export type JiraTicketList = { source: 'api' | 'cli'; tickets: JiraTicket[] } | { source: 'none' }

/**
 * A comment by someone else on one of the user's open tickets. Jira Cloud has no unread state,
 * so these are the recent ones.
 */
export interface JiraComment {
  id: string
  ticketKey: string
  ticketSummary: string
  /** The author's display name. */
  author: string
  /** The comment as plain text, at most `COMMENT_BODY_MAX` characters. */
  body: string
  /** When the comment was created, as an ISO date. */
  created: string
  /** The comment on its ticket's page: `<site>/browse/<KEY>?focusedCommentId=<id>`. */
  url: string
}

/**
 * The recent comments by others on the user's open tickets, newest first, from the Jira API.
 * The Atlassian CLI (`cli`) reads tickets only, so it answers no comments; `none` when there is
 * no token and the CLI is not installed.
 */
export type JiraCommentsResult = { source: 'api'; comments: JiraComment[] } | { source: 'cli' | 'none'; comments: [] }

/** The tickets listed: assigned to the user and not done, the most recently updated first. */
export const OPEN_TICKETS_JQL = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'

/** How many days back a comment, or the update of its ticket, still counts as recent. */
export const COMMENT_WINDOW_DAYS = 7

/** The open tickets assigned to the user that were updated within `COMMENT_WINDOW_DAYS`. */
export const RECENT_OPEN_TICKETS_JQL = `assignee = currentUser() AND statusCategory != Done AND updated >= -${COMMENT_WINDOW_DAYS}d ORDER BY updated DESC`

/** The most tickets whose comments are read. */
export const MAX_COMMENT_TICKETS = 20

/** The most comments read per ticket, the newest. */
export const COMMENTS_PER_TICKET = 20

/** The most comments answered. */
export const MAX_COMMENTS = 50

/** The longest comment body answered, in characters. */
export const COMMENT_BODY_MAX = 2000

/** The issue fields a search asks for (Jira answers only ids without them). */
export const TICKET_FIELDS = ['summary', 'status', 'priority', 'issuetype', 'updated'] as const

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
  const statusId = text(status?.id)
  const updated = text(fields.updated)
  const priority = text(record(fields.priority)?.name)
  const type = text(record(fields.issuetype)?.name)
  return {
    key: issue.key,
    summary: text(fields.summary) ?? '',
    status: text(status?.name) ?? '',
    statusCategory: category && CATEGORIES.includes(category) ? category : 'unknown',
    ...(statusId !== undefined && { statusId }),
    ...(updated !== undefined && { updated }),
    ...(priority !== undefined && { priority }),
    ...(type !== undefined && { type })
  }
}

/** The tickets of a Jira search answer (REST or Atlassian CLI), skipping malformed issues. */
export const ticketsFrom = (answer: unknown): JiraTicket[] =>
  issuesOf(answer).flatMap((issue) => ticketFrom(issue) ?? [])

/** The account id of a `/rest/api/3/myself` answer. */
export function accountIdFrom(answer: unknown): string | undefined {
  const id = text(record(answer)?.accountId)
  return id === undefined || id === '' ? undefined : id
}

/** Nodes whose text runs on within their parent's line. */
const INLINE_NODES = new Set(['text', 'hardBreak', 'mention', 'emoji', 'inlineCard', 'status', 'date'])

function adfNodeText(node: unknown, depth: number): string {
  const value = record(node)
  if (!value || depth > 50) return ''
  const attrs = record(value.attrs)
  switch (value.type) {
    case 'text':
      return text(value.text) ?? ''
    case 'hardBreak':
      return '\n'
    case 'mention':
      return text(attrs?.text) ?? '@'
    case 'emoji':
      return text(attrs?.text) ?? text(attrs?.shortName) ?? ''
    case 'inlineCard':
      return text(attrs?.url) ?? ''
    case 'status':
      return text(attrs?.text) ?? ''
    case 'bulletList':
    case 'orderedList': {
      const items = Array.isArray(value.content) ? value.content : []
      return items
        .map((item, index) => {
          const marker = value.type === 'orderedList' ? `${index + 1}. ` : '- '
          const [first = '', ...rest] = adfNodeText(item, depth + 1).split('\n')
          return [marker + first, ...rest.map((line) => (line === '' ? line : `  ${line}`))].join('\n')
        })
        .join('\n')
    }
  }
  // Paragraphs, list items and unknown nodes: their content, inline runs side by side, blocks on lines.
  const children = Array.isArray(value.content) ? value.content : []
  const textBlock = value.type === 'paragraph' || value.type === 'heading' || value.type === 'codeBlock'
  const inline = textBlock || children.every((child) => INLINE_NODES.has(String(record(child)?.type)))
  return children.map((child) => adfNodeText(child, depth + 1)).join(inline ? '' : '\n')
}

/**
 * The plain text of an Atlassian Document Format body: paragraphs and list items on their own lines,
 * mentions as their `@name`, and the content of nodes it does not know. A plain string is returned
 * as it is; anything else is empty.
 */
export function adfToText(body: unknown): string {
  if (typeof body === 'string') return body
  return adfNodeText(body, 0)
}

export interface CommentSelection {
  /** The origin comment links point to. */
  site: string
  /** The current user's account id: their own comments are left out. */
  accountId: string
  ticket: Pick<JiraTicket, 'key' | 'summary'>
  /** The current time in milliseconds. */
  now: number
}

/**
 * The comments of a `/rest/api/3/issue/{key}/comment` answer that others wrote within
 * `COMMENT_WINDOW_DAYS` of `now`, skipping malformed ones. Order is the answer's.
 */
export function commentsFrom(answer: unknown, { site, accountId, ticket, now }: CommentSelection): JiraComment[] {
  const comments = record(answer)?.comments
  const since = now - COMMENT_WINDOW_DAYS * 24 * 3_600_000
  return (Array.isArray(comments) ? comments : []).flatMap((value) => {
    const comment = record(value)
    const id = text(comment?.id)
    if (!comment || id === undefined || id === '') return []
    const author = record(comment.author)
    if (text(author?.accountId) === accountId) return []
    // Jira writes dates as `2026-11-05T10:22:33.123+0100`.
    const created = Date.parse(text(comment.created) ?? '')
    if (Number.isNaN(created) || created < since) return []
    return [
      {
        id,
        ticketKey: ticket.key,
        ticketSummary: ticket.summary,
        author: text(author?.displayName) || 'Unknown',
        body: adfToText(comment.body).trim().slice(0, COMMENT_BODY_MAX),
        created: new Date(created).toISOString(),
        url: `${browseUrl(site, ticket.key)}?focusedCommentId=${encodeURIComponent(id)}`
      }
    ]
  })
}

/** The newest `MAX_COMMENTS` of `comments`, newest first. */
export const latestComments = (comments: readonly JiraComment[]): JiraComment[] =>
  [...comments].sort((a, b) => Date.parse(b.created) - Date.parse(a.created)).slice(0, MAX_COMMENTS)

/** The site of a search answer: the https origin of the first issue's `self` link. */
export function siteFromIssues(answer: unknown): string | undefined {
  for (const issue of issuesOf(answer)) {
    const self = text(record(issue)?.self)
    if (self?.startsWith('https://')) return normalizeSite(self)
  }
  return undefined
}

/** The project of a ticket key: `IND` for `IND-142`. */
export const projectOf = (key: string): string => key.slice(0, key.lastIndexOf('-'))

/**
 * The board a project's tickets are ordered by, from a board list answer
 * (`/rest/agile/1.0/board?projectKeyOrId=…`): the one located in the project, else the first.
 */
export function boardIdFrom(answer: unknown, project: string): number | undefined {
  const values = record(answer)?.values
  const boards = (Array.isArray(values) ? values : []).flatMap((value) => {
    const board = record(value)
    return board && typeof board.id === 'number' ? [{ id: board.id, project: text(record(board.location)?.projectKey) }] : []
  })
  return (boards.find((board) => board.project === project) ?? boards[0])?.id
}

/**
 * A board's columns in order, each as the ids of the statuses mapped to it, from its configuration
 * (`/rest/agile/1.0/board/{id}/configuration`). Columns without statuses are left out, so the last
 * one is the board's done column, as Jira treats it.
 */
export function boardColumnsFrom(answer: unknown): string[][] {
  const columns = record(record(answer)?.columnConfig)?.columns
  return (Array.isArray(columns) ? columns : []).flatMap((column) => {
    const statuses = record(column)?.statuses
    const ids = (Array.isArray(statuses) ? statuses : []).flatMap((status) => text(record(status)?.id) ?? [])
    return ids.length > 0 ? [ids] : []
  })
}

/** How far along a ticket is off a board: in progress halfway, to do (or unknown) at the start. */
const CATEGORY_PROGRESS: Record<StatusCategory, number> = { new: 0, indeterminate: 0.5, done: 1, unknown: 0 }

/**
 * The tickets in working order. On its project's board (`boards`: project → columns), a ticket is as
 * far along as its column: the last column first, and the board's done column left out. Off a board,
 * the ones in progress come before the ones to do. Within each step, the most recently updated first.
 */
export function orderTickets(tickets: readonly JiraTicket[], boards: ReadonlyMap<string, string[][]>): JiraTicket[] {
  const ranked = tickets.flatMap((ticket) => {
    const columns = boards.get(projectOf(ticket.key)) ?? []
    const column = ticket.statusId === undefined ? -1 : columns.findIndex((ids) => ids.includes(ticket.statusId!))
    if (column >= 0 && columns.length > 1 && column === columns.length - 1) return []
    const progress = column >= 0 && columns.length > 1 ? column / (columns.length - 1) : CATEGORY_PROGRESS[ticket.statusCategory]
    const updated = ticket.updated === undefined ? Number.NaN : Date.parse(ticket.updated)
    // Without a date it goes last.
    return [{ ticket, progress, updated: Number.isNaN(updated) ? 0 : updated }]
  })
  return ranked.sort((a, b) => b.progress - a.progress || b.updated - a.updated).map(({ ticket }) => ticket)
}

/** Which new tickets notify the user (Settings → Notifications). */
export const NEW_TICKET_SCOPES = ['assigned', 'projects', 'watched'] as const

export type NewTicketScope = (typeof NEW_TICKET_SCOPES)[number]

/** Whether new tickets notify the user, and which ones. */
export interface JiraNotificationSettings {
  newTickets: boolean
  scope: NewTicketScope
}

/**
 * The settings as Settings → Notifications shows them. `available` says whether tickets can be
 * read at all: an API token is set, or the Atlassian CLI is installed.
 */
export interface JiraNotificationState extends JiraNotificationSettings {
  available: boolean
}

export const DEFAULT_NOTIFICATION_SETTINGS: JiraNotificationSettings = { newTickets: false, scope: 'assigned' }

const isScope = (value: unknown): value is NewTicketScope =>
  typeof value === 'string' && (NEW_TICKET_SCOPES as readonly string[]).includes(value)

/** The stored settings, keeping the valid fields and defaulting the rest. Never throws. */
export function parseNotificationSettings(value: unknown): JiraNotificationSettings {
  const stored = record(value) ?? {}
  return {
    newTickets: typeof stored.newTickets === 'boolean' ? stored.newTickets : DEFAULT_NOTIFICATION_SETTINGS.newTickets,
    scope: isScope(stored.scope) ? stored.scope : DEFAULT_NOTIFICATION_SETTINGS.scope
  }
}

/** Why `value` is not acceptable `JiraNotificationSettings`, or `undefined` when it is. */
export function notificationSettingsProblem(value: unknown): string | undefined {
  const settings = record(value)
  if (!settings) return 'The notification settings must be an object.'
  if (typeof settings.newTickets !== 'boolean') return 'The new-tickets switch must be true or false.'
  if (!isScope(settings.scope)) return `The scope must be one of ${NEW_TICKET_SCOPES.join(', ')}.`
  return undefined
}

const isProjectKey = (value: string): boolean => /^[A-Z][A-Z0-9_]*$/.test(value)

/**
 * The search for the new tickets of `scope`: the open ones, the most recently created first.
 * `projects` scopes to the projects given, the ones of the tickets assigned to the user;
 * `undefined` when there is none to search.
 */
export function newTicketsJql(scope: NewTicketScope, projects: readonly string[]): string | undefined {
  const open = 'statusCategory != Done ORDER BY created DESC'
  if (scope === 'assigned') return `assignee = currentUser() AND ${open}`
  if (scope === 'watched') return `watcher = currentUser() AND ${open}`
  const keys = projects.filter(isProjectKey)
  return keys.length === 0 ? undefined : `project in (${keys.map((key) => `"${key}"`).join(', ')}) AND ${open}`
}

// The inbox: GitHub's unread notifications, the recent Jira comments by others and the open Jira
// tickets as one list, newest first. Pure and free of Nuxt, Electron and Node imports, so the
// main module and the Home card both import it. The upstream answers are described by the
// minimal shapes read here (the github and jira plugins' own types fit them), so the assistant
// depends on no other plugin.

export type InboxSource = 'github' | 'jira'
export type InboxKind = 'notification' | 'comment' | 'ticket'

/** What an inbox item came from; `missing` in `Inbox` names the ones that are not connected. */
export type MissingSource = 'github' | 'jira-comments' | 'jira'

export interface InboxItem {
  /** `${source}:${kind}:${id}`, the id being the notification thread's, the comment's or the ticket key. */
  key: string
  source: InboxSource
  kind: InboxKind
  title: string
  /** Where it is, such as `acme/web · review requested` or `ABC-1`. */
  detail?: string
  /** Who wrote the comment, when it is about one. */
  author?: string
  /** The comment's text. */
  body?: string
  /** Its page; empty for a Jira ticket when the Jira site is not known. */
  url: string
  /** ISO 8601, the last activity. */
  updatedAt: string
}

export interface Inbox {
  items: InboxItem[]
  missing: MissingSource[]
}

/** The answers of `plugin:github:unread`, `plugin:jira:comments` and the Jira tickets channel. */
export interface InboxSources {
  github: {
    source: string
    notifications?: readonly {
      id: string
      reason: string
      title: string
      repo: string
      url: string
      updatedAt: string
      comment?: { author: string; body: string; url: string }
    }[]
  }
  jiraComments: {
    source: string
    comments?: readonly {
      id: string
      ticketKey: string
      ticketSummary: string
      author: string
      body: string
      created: string
      url: string
    }[]
  }
  jiraTickets: {
    source: string
    tickets?: readonly { key: string; summary: string; status: string; updated?: string }[]
  }
}

const ITEM_KEY = /^(github|jira):(notification|comment|ticket):\S{1,200}$/

export const itemKey = (source: InboxSource, kind: InboxKind, id: string): string => `${source}:${kind}:${id}`

export const isItemKey = (value: unknown): value is string => typeof value === 'string' && ITEM_KEY.test(value)

const EPOCH = new Date(0).toISOString()

/** A date as ISO 8601 (Jira writes `+0100` offsets); the epoch for one that cannot be read. */
export function isoDate(value: unknown): string {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isNaN(time) ? EPOCH : new Date(time).toISOString()
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/** The Jira site's origin, read from the URL of any comment; undefined when there is none. */
function jiraSite(comments: readonly { url: string }[]): string | undefined {
  for (const { url } of comments) {
    try {
      return new URL(url).origin
    } catch {
      // Not a URL: try the next comment.
    }
  }
  return undefined
}

function githubItems({ source, notifications }: InboxSources['github']): InboxItem[] {
  if (source !== 'gh' || !Array.isArray(notifications)) return []
  const items: InboxItem[] = []
  for (const entry of notifications as unknown[]) {
    if (!isObject(entry)) continue
    const { id, reason, repo, title, url, updatedAt, comment } = entry
    if (!text(id) || !text(title)) continue
    const detail = [text(repo), text(reason)?.replaceAll('_', ' ')].filter(Boolean).join(' · ')
    const latest = isObject(comment) && text(comment.author) && typeof comment.body === 'string' ? comment : undefined
    items.push({
      key: itemKey('github', 'notification', id as string),
      source: 'github',
      kind: 'notification',
      title: title as string,
      ...(detail ? { detail } : {}),
      ...(latest ? { author: latest.author as string, body: latest.body as string } : {}),
      url: text(latest?.url) ?? text(url) ?? '',
      updatedAt: isoDate(updatedAt)
    })
  }
  return items
}

function jiraCommentItems({ source, comments }: InboxSources['jiraComments']): InboxItem[] {
  if (source !== 'api' || !Array.isArray(comments)) return []
  const items: InboxItem[] = []
  for (const entry of comments as unknown[]) {
    if (!isObject(entry)) continue
    const { id, ticketKey, ticketSummary, author, body, created, url } = entry
    if (!text(id) || !text(ticketKey)) continue
    items.push({
      key: itemKey('jira', 'comment', id as string),
      source: 'jira',
      kind: 'comment',
      title: text(ticketSummary) ?? (ticketKey as string),
      detail: ticketKey as string,
      ...(text(author) ? { author: author as string } : {}),
      ...(typeof body === 'string' ? { body } : {}),
      url: text(url) ?? '',
      updatedAt: isoDate(created)
    })
  }
  return items
}

function jiraTicketItems({ source, tickets }: InboxSources['jiraTickets'], site: string | undefined): InboxItem[] {
  if ((source !== 'api' && source !== 'cli') || !Array.isArray(tickets)) return []
  const items: InboxItem[] = []
  for (const entry of tickets as unknown[]) {
    if (!isObject(entry)) continue
    const { key, summary, status, updated } = entry
    if (!text(key)) continue
    items.push({
      key: itemKey('jira', 'ticket', key as string),
      source: 'jira',
      kind: 'ticket',
      title: text(summary) ?? (key as string),
      detail: [key, text(status)].filter(Boolean).join(' · '),
      url: site ? `${site}/browse/${encodeURIComponent(key as string)}` : '',
      updatedAt: isoDate(updated)
    })
  }
  return items
}

/**
 * The upstream answers as one inbox, newest first, with the sources that are not connected: no
 * `gh`, no Jira API token (the CLI reads tickets only) or neither token nor CLI.
 */
export function inboxFrom({ github, jiraComments, jiraTickets }: InboxSources): Inbox {
  const comments = jiraCommentItems(jiraComments)
  const site = jiraSite(comments)
  const items = [...githubItems(github), ...comments, ...jiraTicketItems(jiraTickets, site)]
  items.sort((x, y) => Date.parse(y.updatedAt) - Date.parse(x.updatedAt))
  const missing: MissingSource[] = []
  if (github.source !== 'gh') missing.push('github')
  if (jiraComments.source !== 'api') missing.push('jira-comments')
  if (jiraTickets.source !== 'api' && jiraTickets.source !== 'cli') missing.push('jira')
  return { items, missing }
}

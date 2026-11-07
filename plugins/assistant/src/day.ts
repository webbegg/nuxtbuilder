// The Home card's orchestration, free of Vue, Nuxt and Electron: it reads the day from the other
// plugins' channels, asks Claude through ai-chat's `ask`, checks the plan against the free spots
// and applies it to the planner. Every function takes the page's `invoke`, so the tests run it
// against fakes. Other plugins' answers are described by the minimal shapes read here (as in
// `inbox`), so the plugin depends on no other plugin's code.
import type { daySummary } from '@nuxtbuilder/plugin-google-calendar/day-view'
import { PLANNER_CHANNELS, parsePlacements, parseTask, spotKey, type Placements, type PlannerTask } from '@nuxtbuilder/plugin-planner/planner'
import { briefingFrom, briefingPrompt, briefingRequest, type Briefing, type BriefingTask } from './briefing'
import { followupRequest } from './followup'
import { inboxFrom, type Inbox, type InboxItem, type InboxSources } from './inbox'
import { applyPlan, validatePlan, type AcceptedPlacement, type DroppedPlacement, type Spot } from './plan'
import { ASSISTANT_CHANNELS, parseTriage, visible, type SnoozePreset, type Triage } from './triage'

/** The other plugins' channels the card reads and opens things with. */
export const SOURCE_CHANNELS = {
  agenda: 'plugin:google-calendar:today',
  unread: 'plugin:github:unread',
  pullRequests: 'plugin:github:pull-requests',
  jiraComments: 'plugin:jira:comments',
  jiraTickets: 'plugin:jira:tickets',
  ask: 'plugin:ai-chat:ask',
  /** Opens a github.com pull request URL. */
  openPullRequest: 'plugin:github:open',
  /** Opens a Jira ticket, given its key. */
  openTicket: 'plugin:jira:open'
} as const

/** The page's bridge to the main process: `window.desktop.invoke`. */
export type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>

/** The timed events `daySummary` takes: the agenda's. */
export type TimedEvents = Parameters<typeof daySummary>[0]

/** The free blocks of the day from `from` on: `daySummary(timed, day, from).free`. */
export type FreeBlocks = (timed: TimedEvents, day: number, from: number) => [number, number][]

export interface Agenda {
  allDay: { title: string }[]
  timed: TimedEvents
}

/** The answer of `plugin:github:pull-requests`, as far as the card reads it. */
export interface PullRequestsAnswer {
  source: string
  toReview?: readonly { repo: string, number: number, title: string, review?: string }[]
  mine?: readonly { repo: string, number: number, title: string, review?: string }[]
}

/** What the sources answered. */
export interface Sources extends InboxSources {
  /** Undefined when the calendar could not be read (signed out, offline). */
  agenda: Agenda | undefined
  pullRequests: PullRequestsAnswer
  triage: Triage
  placements: Placements
}

/** The day, ready to brief. */
export interface Day {
  /** Epoch milliseconds. */
  now: number
  agenda: Agenda
  /** Whether the calendar could be read; without it there are no free spots to plan into. */
  calendar: boolean
  pullRequestsConnected: boolean
  inbox: Inbox
  triage: Triage
  placements: Placements
  tasks: BriefingTask[]
  /** The free spots of the rest of the day. */
  spots: Spot[]
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): value is string => typeof value === 'string' && value !== ''

const NONE = { source: 'none' } as const

function parseAgenda(value: unknown): Agenda | undefined {
  if (!isObject(value) || !Array.isArray(value.timed) || !Array.isArray(value.allDay)) return undefined
  const timed = (value.timed as unknown[]).filter(
    (event) => isObject(event) && typeof event.title === 'string' && Number.isFinite(event.start) && Number.isFinite(event.end)
  )
  const allDay = (value.allDay as unknown[]).flatMap((event) =>
    isObject(event) && typeof event.title === 'string' ? [{ title: event.title }] : []
  )
  // The calendar plugin's own answer (`TodayAgenda`), checked for the fields read here.
  return { allDay, timed: timed as TimedEvents }
}

/** Reads every source at once; one that fails or answers nonsense counts as not connected. */
export async function fetchSources(invoke: Invoke): Promise<Sources> {
  const [agenda, github, pullRequests, jiraComments, jiraTickets, triage, placements] = await Promise.allSettled([
    invoke(SOURCE_CHANNELS.agenda),
    invoke(SOURCE_CHANNELS.unread),
    invoke(SOURCE_CHANNELS.pullRequests),
    invoke(SOURCE_CHANNELS.jiraComments),
    invoke(SOURCE_CHANNELS.jiraTickets),
    invoke(ASSISTANT_CHANNELS.triage),
    invoke(PLANNER_CHANNELS.placements)
  ])
  const answer = <T extends { source: string }>(result: PromiseSettledResult<unknown>): T =>
    (result.status === 'fulfilled' && isObject(result.value) && text(result.value.source) ? result.value : NONE) as unknown as T
  return {
    agenda: agenda.status === 'fulfilled' ? parseAgenda(agenda.value) : undefined,
    github: answer(github),
    pullRequests: answer(pullRequests),
    jiraComments: answer(jiraComments),
    jiraTickets: answer(jiraTickets),
    triage: parseTriage(triage.status === 'fulfilled' ? triage.value : undefined),
    placements: parsePlacements(placements.status === 'fulfilled' ? placements.value : undefined)
  }
}

/**
 * The tasks the plan may place: the open Jira tickets and the pull requests to review or of the
 * user's own, with the ids, labels and titles the Jira and GitHub rows give the planner
 * (`data-task-*`), so a placement made here is the one a drag would make.
 */
export function candidateTasks({ jiraTickets, pullRequests }: Pick<Sources, 'jiraTickets' | 'pullRequests'>): BriefingTask[] {
  const tasks: BriefingTask[] = []
  const add = (value: unknown, detail: string | undefined): void => {
    const task = parseTask(value)
    if (task && !tasks.some((other) => other.id === task.id)) tasks.push({ ...task, ...(detail ? { detail } : {}) })
  }
  if ((jiraTickets.source === 'api' || jiraTickets.source === 'cli') && Array.isArray(jiraTickets.tickets)) {
    for (const ticket of jiraTickets.tickets as unknown[]) {
      if (!isObject(ticket) || !text(ticket.key)) continue
      add(
        { id: `jira:${ticket.key}`, source: 'jira', label: ticket.key, title: typeof ticket.summary === 'string' ? ticket.summary : '' },
        text(ticket.status) ? ticket.status : undefined
      )
    }
  }
  if (pullRequests.source === 'gh') {
    const pullRequest = (value: unknown, detail: (review: unknown) => string): void => {
      if (!isObject(value) || !text(value.repo) || typeof value.number !== 'number' || typeof value.title !== 'string') return
      add(
        { id: `github:${value.repo}#${value.number}`, source: 'github', label: `${value.repo.split('/').pop()}#${value.number}`, title: value.title },
        detail(value.review)
      )
    }
    for (const value of (pullRequests.toReview ?? []) as unknown[]) pullRequest(value, () => 'review requested')
    for (const value of (pullRequests.mine ?? []) as unknown[]) {
      pullRequest(value, (review) => (review === 'changes_requested' ? 'yours, changes requested' : 'yours'))
    }
  }
  return tasks
}

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0)

/** The sources as the day to brief; `freeBlocks` finds the free time from now on. */
export function buildDay(sources: Sources, now: number, freeBlocks: FreeBlocks): Day {
  const agenda = sources.agenda ?? { allDay: [], timed: [] }
  // Without the calendar every spot would look free: plan into none.
  const spots = sources.agenda
    ? freeBlocks(agenda.timed, startOfDay(now), now).map(([start, end]) => ({ start, end }))
    : []
  return {
    now,
    agenda,
    calendar: sources.agenda !== undefined,
    pullRequestsConnected: sources.pullRequests.source === 'gh',
    inbox: inboxFrom(sources),
    triage: sources.triage,
    placements: sources.placements,
    tasks: candidateTasks(sources),
    spots
  }
}

const MISSING_LABELS = { github: 'GitHub', 'jira-comments': 'Jira comments', jira: 'Jira tickets' } as const

/** What is left out of the day because it is not connected (or did not answer). */
export function unavailableLabels(day: Pick<Day, 'calendar' | 'pullRequestsConnected' | 'inbox'>): string[] {
  const labels: string[] = day.calendar ? [] : ['Google Calendar']
  for (const source of day.inbox.missing) labels.push(MISSING_LABELS[source])
  if (!day.pullRequestsConnected && !day.inbox.missing.includes('github')) labels.push('GitHub pull requests')
  return labels
}

/** The inbox items to show, and the ones the user snoozed or discarded. */
export function splitInbox(items: readonly InboxItem[], triage: Triage, now: number): { shown: InboxItem[], hidden: InboxItem[] } {
  const shown = visible(items, triage, now)
  const keys = new Set(shown.map(({ key }) => key))
  return { shown, hidden: items.filter(({ key }) => !keys.has(key)) }
}

/** The planner's task alone: the card's extra details stay out of what is stored. */
const plannerTask = ({ id, source, label, title }: BriefingTask): PlannerTask => ({ id, source, label, title })

export interface BriefResult {
  briefing: Briefing
  /** The session to resume for follow-up questions, when Claude named one. */
  session: string | undefined
  accepted: AcceptedPlacement[]
  dropped: DroppedPlacement[]
}

interface Answer {
  text: string
  session?: string
  structured?: unknown
}

function answerFrom(value: unknown): Answer {
  const record = isObject(value) ? value : {}
  return {
    text: typeof record.text === 'string' ? record.text : '',
    ...(text(record.session) ? { session: record.session } : {}),
    ...('structured' in record ? { structured: record.structured } : {})
  }
}

/** Asks Claude to brief the day; rejects with the message of a failed `ask`. */
export async function brief(invoke: Invoke, day: Day): Promise<BriefResult> {
  const { shown } = splitInbox(day.inbox.items, day.triage, day.now)
  const prompt = briefingPrompt({ now: day.now, agenda: day.agenda, freeSpots: day.spots, inbox: shown, tasks: day.tasks })
  const answer = answerFrom(await invoke(SOURCE_CHANNELS.ask, briefingRequest(prompt)))
  const briefing = briefingFrom(answer.structured) ?? (answer.text.trim() !== '' ? { summary: answer.text.trim(), highlights: [], plan: [] } : undefined)
  if (!briefing) throw new Error('Claude sent no briefing. Try again.')
  const { accepted, dropped } = validatePlan(briefing.plan, {
    spots: day.spots,
    tasks: day.tasks.map(plannerTask),
    placements: day.placements
  })
  return { briefing, session: answer.session, accepted, dropped }
}

/** Asks a question on the briefing's session; answers the text and the session to ask the next one on. */
export async function askFollowup(invoke: Invoke, session: string | undefined, question: string): Promise<{ answer: string, session: string }> {
  if (!session) throw new Error('Brief the day first.')
  const request = followupRequest(session, question)
  if (!request) throw new Error('Ask a question first.')
  const answer = answerFrom(await invoke(SOURCE_CHANNELS.ask, request))
  return { answer: answer.text, session: answer.session ?? session }
}

export type TriageAction = { type: 'snooze', preset: SnoozePreset } | { type: 'discard' } | { type: 'restore' }

/** Snoozes, discards or restores an inbox item; answers the triage after it. */
export async function triageItem(invoke: Invoke, item: Pick<InboxItem, 'key' | 'updatedAt'>, action: TriageAction): Promise<Triage> {
  const { key, updatedAt } = item
  const answer =
    action.type === 'snooze'
      ? await invoke(ASSISTANT_CHANNELS.snooze, { key, updatedAt, preset: action.preset })
      : action.type === 'discard'
        ? await invoke(ASSISTANT_CHANNELS.discard, { key, updatedAt })
        : await invoke(ASSISTANT_CHANNELS.restore, key)
  return parseTriage(answer)
}

/**
 * Adds the accepted placements to what the planner holds and saves them. The planner's `save`
 * replaces all placements, so the stored ones are read first and kept. What is sent is plain
 * JSON: the main process clones it, and cannot clone a reactive proxy. Answers the placements
 * the planner stored, which can hold less than was sent (it keeps today's only): see `applyOutcome`.
 */
export async function applyToPlanner(invoke: Invoke, accepted: readonly Pick<AcceptedPlacement, 'task' | 'spot'>[]): Promise<Placements> {
  const stored = parsePlacements(await invoke(PLANNER_CHANNELS.placements))
  const next = JSON.parse(JSON.stringify(applyPlan(stored, accepted))) as Placements
  return parsePlacements(await invoke(PLANNER_CHANNELS.save, next))
}

/**
 * What the planner kept of the accepted placements: how many of them are in `stored` (what
 * `applyToPlanner` answered), in the spot proposed, and the line to show.
 */
export function applyOutcome(
  accepted: readonly Pick<AcceptedPlacement, 'task' | 'spot'>[],
  stored: Placements
): { kept: number, message: string } {
  const kept = accepted.filter(({ task, spot }) => stored[spotKey(spot)]?.tasks.some(({ id }) => id === task.id)).length
  if (kept === accepted.length) return { kept, message: 'Saved to the planner.' }
  if (kept === 0) return { kept, message: 'The planner kept none of these tasks: the day may have changed. Brief again.' }
  return { kept, message: `The planner kept ${kept} of ${accepted.length} tasks: the day may have changed. Brief again for the rest.` }
}

const PULL_REQUEST_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/
const TICKET_KEY = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/

/** A channel that opens the item in the browser, and what it takes. */
export interface OpenTarget {
  channel: typeof SOURCE_CHANNELS.openPullRequest | typeof SOURCE_CHANNELS.openTicket
  arg: string
}

/**
 * How to open an item: a pull request through the github plugin (its page, without a comment
 * anchor), a Jira ticket through the jira plugin by its key. Undefined for an item no channel
 * opens, such as an issue: it is shown without a link.
 */
export function openTarget(item: Pick<InboxItem, 'key' | 'source' | 'kind' | 'detail' | 'url'>): OpenTarget | undefined {
  if (item.source === 'github') {
    const page = item.url.split(/[#?]/)[0] ?? ''
    return PULL_REQUEST_URL.test(page) ? { channel: SOURCE_CHANNELS.openPullRequest, arg: page } : undefined
  }
  const key = item.kind === 'ticket' ? item.key.slice('jira:ticket:'.length) : item.detail?.split(' ')[0]
  return key && TICKET_KEY.test(key) ? { channel: SOURCE_CHANNELS.openTicket, arg: key } : undefined
}

const DROP_LABELS: Record<DroppedPlacement['reason'], string> = {
  'unknown-task': 'unknown task',
  'unknown-spot': 'not a free spot',
  'already-here': 'already in that spot',
  full: 'spot full'
}

/** One line about the plan entries that were dropped; undefined when none was. */
export function droppedSummary(dropped: readonly DroppedPlacement[]): string | undefined {
  if (dropped.length === 0) return undefined
  const counts = new Map<string, number>()
  for (const { reason } of dropped) counts.set(DROP_LABELS[reason], (counts.get(DROP_LABELS[reason]) ?? 0) + 1)
  const parts = [...counts].map(([label, count]) => `${count} ${label}`).join(', ')
  return `${dropped.length} ${dropped.length === 1 ? 'suggestion' : 'suggestions'} skipped (${parts})`
}

/** Why the plan is empty: no calendar to plan around, everything already planned, or nothing fits. */
export function emptyPlanMessage(calendar: boolean, dropped: readonly DroppedPlacement[]): string {
  if (!calendar) return 'Sign in to Google Calendar to plan around your meetings.'
  if (dropped.length > 0 && dropped.every(({ reason }) => reason === 'already-here')) {
    return 'Everything Claude suggested is already in the planner.'
  }
  return 'No placements fit your free time today.'
}

/**
 * The message of a failed call, as the card shows it: Electron wraps what a channel threw as
 * `Error invoking remote method '<channel>': Error: <message>`, and the wrapper means nothing to the user.
 */
export function failureMessage(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause)
  return message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
}

/**
 * Claude's Markdown as plain text for the card: headings, emphasis, code and links lose their
 * marks, list items get a bullet. The result is shown as text, never as HTML.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*```[^\n]*\n?/gm, '')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .trim()
}

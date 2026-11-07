import { describe, expect, it, vi } from 'vitest'
import { PLANNER_CHANNELS, parseTask, spotKey, type Placements } from '@nuxtbuilder/plugin-planner/planner'
import {
  SOURCE_CHANNELS,
  applyOutcome,
  applyToPlanner,
  askFollowup,
  brief,
  buildDay,
  candidateTasks,
  droppedSummary,
  emptyPlanMessage,
  failureMessage,
  fetchSources,
  openTarget,
  plainText,
  splitInbox,
  triageItem,
  unavailableLabels,
  type Day,
  type Invoke,
  type Sources
} from './day'
import { ASSISTANT_CHANNELS } from './triage'
import type { InboxItem } from './inbox'

const HOUR = 3_600_000
const midnight = new Date(2026, 10, 7).getTime()
const now = midnight + 10 * HOUR
const free = (timed: unknown, _day: number, from: number): [number, number][] => [
  [from, midnight + 12 * HOUR],
  [midnight + 14 * HOUR, midnight + 17 * HOUR]
]

const pullRequest = (number: number, extra: object = {}) => ({
  url: `https://github.com/acme/web/pull/${number}`,
  repo: 'acme/web',
  number,
  title: `Pull request ${number}`,
  author: 'ada',
  review: 'review_required',
  ...extra
})

const sources = (extra: Partial<Sources> = {}): Sources => ({
  agenda: {
    allDay: [{ title: 'Offsite' }],
    timed: [{ id: 'e1', title: 'Standup', organizer: 'x', start: now + HOUR, end: now + 2 * HOUR, joinable: false, status: 'later' }]
  },
  github: {
    source: 'gh',
    notifications: [{ id: '77', reason: 'review_requested', title: 'Add login page', repo: 'acme/web', url: 'https://github.com/acme/web/pull/3', updatedAt: '2026-11-07T09:00:00Z' }]
  },
  pullRequests: { source: 'gh', toReview: [pullRequest(3)], mine: [pullRequest(4, { review: 'changes_requested' }), pullRequest(3)] },
  jiraComments: {
    source: 'api',
    comments: [{ id: '9001', ticketKey: 'ABC-1', ticketSummary: 'Fix the login', author: 'Grace', body: 'News?', created: '2026-11-07T08:00:00Z', url: 'https://acme.atlassian.net/browse/ABC-1?focusedCommentId=9001' }]
  },
  jiraTickets: { source: 'api', tickets: [{ key: 'ABC-1', summary: 'Fix the login', status: 'In Progress', updated: '2026-11-07T07:00:00Z' }] },
  triage: {},
  placements: {},
  ...extra
})

const day = (extra: Partial<Sources> = {}): Day => buildDay(sources(extra), now, free as never)

describe('candidateTasks', () => {
  it('builds the ids, labels and titles the planner rows carry', () => {
    const tasks = candidateTasks(sources())
    expect(tasks.map(({ id, source, label, title }) => ({ id, source, label, title }))).toEqual([
      { id: 'jira:ABC-1', source: 'jira', label: 'ABC-1', title: 'Fix the login' },
      { id: 'github:acme/web#3', source: 'github', label: 'web#3', title: 'Pull request 3' },
      { id: 'github:acme/web#4', source: 'github', label: 'web#4', title: 'Pull request 4' }
    ])
    for (const task of tasks) expect(parseTask(task)).toBeDefined()
  })

  it('says where each task stands', () => {
    const [ticket, review, mine] = candidateTasks(sources())
    expect([ticket?.detail, review?.detail, mine?.detail]).toEqual(['In Progress', 'review requested', 'yours, changes requested'])
  })

  it('has none when the sources are not connected or malformed', () => {
    const none = sources({
      jiraTickets: { source: 'none' },
      pullRequests: { source: 'none' }
    })
    expect(candidateTasks(none)).toEqual([])
    const bad = sources({
      jiraTickets: { source: 'api', tickets: [null, { key: 3 }, { key: 'ABC-9' }] as never },
      pullRequests: { source: 'gh', toReview: [{ repo: 'acme/web' }] as never, mine: [] }
    })
    expect(candidateTasks(bad).map(({ id }) => id)).toEqual(['jira:ABC-9'])
  })
})

describe('buildDay', () => {
  it('takes the free spots of the rest of the day from the calendar', () => {
    const built = day()
    expect(built.spots).toEqual([
      { start: now, end: midnight + 12 * HOUR },
      { start: midnight + 14 * HOUR, end: midnight + 17 * HOUR }
    ])
    expect(built.calendar).toBe(true)
    expect(built.inbox.items.map(({ key }) => key)).toContain('github:notification:77')
  })

  it('plans nothing without the calendar', () => {
    const built = day({ agenda: undefined })
    expect(built.calendar).toBe(false)
    expect(built.spots).toEqual([])
    expect(unavailableLabels(built)).toEqual(['Google Calendar'])
  })

  it('names what is not connected, GitHub once', () => {
    const built = day({ github: { source: 'none' }, pullRequests: { source: 'none' }, jiraComments: { source: 'cli' } })
    expect(unavailableLabels(built)).toEqual(['GitHub', 'Jira comments'])
    const prs = day({ pullRequests: { source: 'none' } })
    expect(unavailableLabels(prs)).toEqual(['GitHub pull requests'])
  })
})

describe('fetchSources', () => {
  it('reads every source in parallel and treats a failing one as not connected', async () => {
    const answers: Record<string, unknown> = {
      [SOURCE_CHANNELS.agenda]: { allDay: [], timed: [] },
      [SOURCE_CHANNELS.unread]: { source: 'gh', notifications: [] },
      [SOURCE_CHANNELS.pullRequests]: { source: 'gh', toReview: [], mine: [] },
      [SOURCE_CHANNELS.jiraTickets]: { source: 'api', tickets: [] },
      [ASSISTANT_CHANNELS.triage]: { 'jira:ticket:ABC-1': { state: 'discarded', updatedAt: '2026-11-07T07:00:00Z', at: 1 } },
      [PLANNER_CHANNELS.placements]: {}
    }
    const calls: string[] = []
    const invoke: Invoke = (channel) => {
      calls.push(channel)
      if (channel === SOURCE_CHANNELS.jiraComments) return Promise.reject(new Error('offline'))
      return Promise.resolve(answers[channel])
    }
    const read = await fetchSources(invoke)
    expect(new Set(calls)).toEqual(new Set([...Object.keys(answers), SOURCE_CHANNELS.jiraComments]))
    expect(read.jiraComments).toEqual({ source: 'none' })
    expect(read.agenda).toEqual({ allDay: [], timed: [] })
    expect(Object.keys(read.triage)).toEqual(['jira:ticket:ABC-1'])
  })

  it('has no agenda when the calendar answers nothing usable', async () => {
    const read = await fetchSources(() => Promise.reject(new Error('signed out')))
    expect(read.agenda).toBeUndefined()
    expect(read.github).toEqual({ source: 'none' })
    expect(read.placements).toEqual({})
  })
})

describe('splitInbox', () => {
  it('lists the items to show and the ones triaged away', () => {
    const built = day({ triage: { 'github:notification:77': { state: 'discarded', updatedAt: '2026-11-07T09:00:00.000Z', at: now } } })
    const { shown, hidden } = splitInbox(built.inbox.items, built.triage, now)
    expect(hidden.map(({ key }) => key)).toEqual(['github:notification:77'])
    expect(shown.map(({ key }) => key)).not.toContain('github:notification:77')
    expect(shown.length + hidden.length).toBe(built.inbox.items.length)
  })
})

describe('brief', () => {
  const answer = (structured: unknown, extra: object = {}) => ({ text: 'raw', session: 'sess_1', structured, ...extra })
  const spotA = midnight + 12 * HOUR

  it('asks Claude for the day and validates the plan against the free spots', async () => {
    const built = day()
    const ask = vi.fn<Invoke>().mockResolvedValue(
      answer({
        summary: 'A **busy** day.',
        highlights: [{ key: 'github:notification:77', why: 'Review waits' }],
        plan: [
          { taskId: 'jira:ABC-1', spot: String(spotA), why: 'Focus time' },
          { taskId: 'jira:NOPE-1', spot: String(spotA), why: '' },
          { taskId: 'github:acme/web#3', spot: '1', why: '' }
        ]
      })
    )
    const result = await brief(ask, built)
    const [channel, request] = ask.mock.calls[0] as [string, { prompt: string; schema: unknown }]
    expect(channel).toBe(SOURCE_CHANNELS.ask)
    expect(request.prompt).toContain('Standup')
    expect(request.prompt).toContain('[jira:ABC-1]')
    expect(request.prompt).toContain(`spot ${spotA}`)
    expect(request.schema).toBeDefined()
    expect(result.session).toBe('sess_1')
    expect(result.briefing.summary).toBe('A **busy** day.')
    expect(result.accepted.map(({ task }) => task.id)).toEqual(['jira:ABC-1'])
    expect(result.dropped.map(({ reason }) => reason)).toEqual(['unknown-task', 'unknown-spot'])
  })

  it('keeps the candidate details out of the placements it proposes', async () => {
    const ask: Invoke = () => Promise.resolve(answer({ summary: 's', highlights: [], plan: [{ taskId: 'jira:ABC-1', spot: String(spotA), why: '' }] }))
    const { accepted } = await brief(ask, day())
    expect(Object.keys(accepted[0]!.task).sort()).toEqual(['id', 'label', 'source', 'title'])
  })

  it('does not list the items the user set aside', async () => {
    const ask = vi.fn<Invoke>().mockResolvedValue(answer({ summary: 's', highlights: [], plan: [] }))
    const triage = { 'github:notification:77': { state: 'discarded' as const, updatedAt: '2026-11-07T09:00:00.000Z', at: now } }
    await brief(ask, day({ triage }))
    expect((ask.mock.calls[0]![1] as { prompt: string }).prompt).not.toContain('Add login page')
  })

  it('falls back to the text when the structured output is unusable', async () => {
    const result = await brief(() => Promise.resolve(answer({ nonsense: true }, { text: 'Plain answer' })), day())
    expect(result.briefing).toEqual({ summary: 'Plain answer', highlights: [], plan: [] })
    expect(result.accepted).toEqual([])
  })

  it('rejects with the message of a failed ask, and when there is no answer at all', async () => {
    await expect(brief(() => Promise.reject(new Error('No API key')), day())).rejects.toThrow('No API key')
    await expect(brief(() => Promise.resolve(answer(undefined, { text: '' })), day())).rejects.toThrow('Claude sent no briefing')
  })
})

describe('askFollowup', () => {
  it('resumes the briefing session and answers with the latest one', async () => {
    const ask = vi.fn<Invoke>().mockResolvedValue({ text: 'Yes, at 14:00.', session: 'sess_2' })
    const result = await askFollowup(ask, 'sess_1', ' When am I free? ')
    expect(ask.mock.calls[0]![0]).toBe(SOURCE_CHANNELS.ask)
    expect(ask.mock.calls[0]![1]).toMatchObject({ session: 'sess_1', prompt: 'When am I free?' })
    expect(result).toEqual({ answer: 'Yes, at 14:00.', session: 'sess_2' })
  })

  it('keeps the session when the answer names none, and refuses an empty question', async () => {
    expect(await askFollowup(() => Promise.resolve({ text: 'ok' }), 'sess_1', 'q')).toEqual({ answer: 'ok', session: 'sess_1' })
    await expect(askFollowup(() => Promise.resolve({}), 'sess_1', '  ')).rejects.toThrow('Ask a question first')
    await expect(askFollowup(() => Promise.resolve({}), undefined, 'q')).rejects.toThrow('Brief the day first')
  })
})

describe('triageItem', () => {
  const item: InboxItem = { key: 'jira:ticket:ABC-1', source: 'jira', kind: 'ticket', title: 't', url: '', updatedAt: '2026-11-07T07:00:00.000Z' }
  const stored = { 'jira:ticket:ABC-1': { state: 'discarded', updatedAt: '2026-11-07T07:00:00.000Z', at: 5 } }

  it('sends the item to the matching channel and returns the answered triage', async () => {
    const invoke = vi.fn<Invoke>().mockResolvedValue(stored)
    expect(await triageItem(invoke, item, { type: 'snooze', preset: '1h' })).toEqual(stored)
    expect(invoke).toHaveBeenLastCalledWith(ASSISTANT_CHANNELS.snooze, { key: item.key, updatedAt: item.updatedAt, preset: '1h' })
    await triageItem(invoke, item, { type: 'snooze', preset: 'tomorrow' })
    expect(invoke).toHaveBeenLastCalledWith(ASSISTANT_CHANNELS.snooze, { key: item.key, updatedAt: item.updatedAt, preset: 'tomorrow' })
    await triageItem(invoke, item, { type: 'discard' })
    expect(invoke).toHaveBeenLastCalledWith(ASSISTANT_CHANNELS.discard, { key: item.key, updatedAt: item.updatedAt })
    await triageItem(invoke, item, { type: 'restore' })
    expect(invoke).toHaveBeenLastCalledWith(ASSISTANT_CHANNELS.restore, item.key)
  })
})

describe('applyToPlanner', () => {
  const spot = { start: midnight + 14 * HOUR, end: midnight + 17 * HOUR }
  const task = { id: 'jira:ABC-1', source: 'jira' as const, label: 'ABC-1', title: 'Fix' }
  const other = { id: 'github:acme/web#3', source: 'github' as const, label: 'web#3', title: 'Review' }

  it('reads the placements, merges, and saves plain JSON the main process can clone', async () => {
    const stored: Placements = { [spotKey(spot)]: { ...spot, tasks: [other] } }
    const calls: [string, ...unknown[]][] = []
    const invoke: Invoke = (channel, ...args) => {
      calls.push([channel, ...args])
      // The planner answers the placements it stored, as its `save` does.
      return Promise.resolve(channel === PLANNER_CHANNELS.placements ? stored : args[0])
    }
    // Reactive objects are proxies, which structuredClone refuses: the payload must not hold any.
    const reactive = <T extends object>(value: T): T => new Proxy(value, {})
    const saved = await applyToPlanner(invoke, [{ task: reactive(task), spot: reactive(spot) }])
    expect(calls.map(([channel]) => channel)).toEqual([PLANNER_CHANNELS.placements, PLANNER_CHANNELS.save])
    const payload = calls[1]![1] as Placements
    expect(() => structuredClone(payload)).not.toThrow()
    expect(payload[spotKey(spot)]?.tasks.map(({ id }) => id)).toEqual([other.id, task.id])
    expect(saved).toEqual(payload)
  })

  it('returns what the planner answered to save, not what was sent', async () => {
    // The planner keeps today's placements only: brief at 23:50, apply after midnight, it keeps none.
    const invoke: Invoke = (channel) => Promise.resolve(channel === PLANNER_CHANNELS.placements ? {} : {})
    const kept = await applyToPlanner(invoke, [{ task, spot }])
    expect(kept).toEqual({})

    const partial: Placements = { [spotKey(spot)]: { ...spot, tasks: [other] } }
    const answering: Invoke = (channel) => Promise.resolve(channel === PLANNER_CHANNELS.placements ? {} : partial)
    expect(await applyToPlanner(answering, [{ task, spot }])).toEqual(partial)
  })

  it('parses the planner\'s answer, dropping what is malformed', async () => {
    const invoke: Invoke = (channel) => Promise.resolve(channel === PLANNER_CHANNELS.placements ? {} : 'nonsense')
    expect(await applyToPlanner(invoke, [{ task, spot }])).toEqual({})
  })
})

describe('applyOutcome', () => {
  const spot = { start: midnight + 14 * HOUR, end: midnight + 17 * HOUR }
  const task = { id: 'jira:ABC-1', source: 'jira' as const, label: 'ABC-1', title: 'Fix' }
  const other = { id: 'github:acme/web#3', source: 'github' as const, label: 'web#3', title: 'Review' }
  const accepted = [{ task, spot }, { task: other, spot }]
  const holding = (...tasks: (typeof task | typeof other)[]): Placements => ({ [spotKey(spot)]: { ...spot, tasks } })

  it('is saved when the planner kept every accepted task', () => {
    expect(applyOutcome(accepted, holding(task, other))).toEqual({ kept: 2, message: 'Saved to the planner.' })
  })

  it('says the day may have changed when the planner kept none', () => {
    expect(applyOutcome(accepted, {})).toEqual({
      kept: 0,
      message: 'The planner kept none of these tasks: the day may have changed. Brief again.'
    })
    // A task kept in another spot than the one proposed does not count.
    const elsewhere = { start: spot.start - 5 * HOUR, end: spot.end - 5 * HOUR }
    expect(applyOutcome(accepted, { [spotKey(elsewhere)]: { ...elsewhere, tasks: [task, other] } }).kept).toBe(0)
  })

  it('says how many were kept when only some were', () => {
    expect(applyOutcome(accepted, holding(task))).toEqual({
      kept: 1,
      message: 'The planner kept 1 of 2 tasks: the day may have changed. Brief again for the rest.'
    })
  })
})

describe('openTarget', () => {
  const item = (key: string, url: string, detail?: string): InboxItem =>
    ({ key, source: key.startsWith('jira') ? 'jira' : 'github', kind: 'notification', title: 't', url, updatedAt: '2026-11-07T07:00:00.000Z', ...(detail ? { detail } : {}) })

  it('opens a pull request by its page, dropping a comment anchor', () => {
    expect(openTarget(item('github:notification:1', 'https://github.com/acme/web/pull/3#issuecomment-9'))).toEqual({
      channel: SOURCE_CHANNELS.openPullRequest,
      arg: 'https://github.com/acme/web/pull/3'
    })
  })

  it('opens a Jira ticket by its key, from the ticket or from its comment', () => {
    expect(openTarget(item('jira:ticket:ABC-1', '', 'ABC-1 · In Progress'))).toEqual({ channel: SOURCE_CHANNELS.openTicket, arg: 'ABC-1' })
    expect(openTarget(item('jira:comment:9001', 'https://x.atlassian.net/browse/ABC-1', 'ABC-1'))).toEqual({ channel: SOURCE_CHANNELS.openTicket, arg: 'ABC-1' })
  })

  it('has no link for what no channel opens', () => {
    expect(openTarget(item('github:notification:2', 'https://github.com/acme/web/issues/3'))).toBeUndefined()
    expect(openTarget(item('github:notification:3', 'https://evil.example/acme/web/pull/3'))).toBeUndefined()
    expect(openTarget(item('github:notification:4', 'javascript:alert(1)'))).toBeUndefined()
    expect(openTarget(item('jira:comment:5', '', 'not a key'))).toBeUndefined()
  })
})

describe('text', () => {
  it('shows a failed channel by its own message, without Electron\'s wrapper', () => {
    const wrapped = new Error('Error invoking remote method \'plugin:ai-chat:ask\': Error: Sign in with `claude` in a terminal.')
    expect(failureMessage(wrapped)).toBe('Sign in with `claude` in a terminal.')
    expect(failureMessage(new Error('Brief the day first.'))).toBe('Brief the day first.')
    expect(failureMessage('plain')).toBe('plain')
  })

  it('summarizes the dropped entries', () => {
    expect(droppedSummary([])).toBeUndefined()
    expect(droppedSummary([{ taskId: 'a', reason: 'full' }])).toBe('1 suggestion skipped (1 spot full)')
    expect(droppedSummary([
      { taskId: 'a', reason: 'unknown-task' },
      { taskId: 'b', reason: 'unknown-task' },
      { taskId: 'c', reason: 'already-here' }
    ])).toBe('3 suggestions skipped (2 unknown task, 1 already in that spot)')
  })

  it('says why the plan is empty: no calendar, everything already planned, or nothing fits', () => {
    expect(emptyPlanMessage(false, [])).toBe('Sign in to Google Calendar to plan around your meetings.')
    expect(emptyPlanMessage(true, [
      { taskId: 'a', reason: 'already-here' },
      { taskId: 'b', reason: 'already-here' }
    ])).toBe('Everything Claude suggested is already in the planner.')
    expect(emptyPlanMessage(true, [])).toBe('No placements fit your free time today.')
    expect(emptyPlanMessage(true, [
      { taskId: 'a', reason: 'already-here' },
      { taskId: 'b', reason: 'full' }
    ])).toBe('No placements fit your free time today.')
  })

  it('shows the model\'s markdown as plain text', () => {
    const md = '# Today\n\n- **Two** meetings\n- see [the PR](https://x.example/1) and `code`\n\n```js\nalert(1)\n```'
    expect(plainText(md)).toBe('Today\n\n• Two meetings\n• see the PR and code\n\nalert(1)')
  })

  it('drops single-asterisk emphasis but keeps stray asterisks and bullets', () => {
    expect(plainText('*Out of office* starts at 18:00; all *Por hacer* ("to do")')).toBe(
      'Out of office starts at 18:00; all Por hacer ("to do")'
    )
    expect(plainText('* first\n* second *italic*')).toBe('• first\n• second italic')
    expect(plainText('2 * 3 = 6 and a * b')).toBe('2 * 3 = 6 and a * b')
  })
})

import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { daySummary } from '@nuxtbuilder/plugin-google-calendar/day-view'
import { PLANNER_CHANNELS, spotKey, type Placements } from '@nuxtbuilder/plugin-planner/planner'
import { createAssistantMain } from './main'
import { ASSISTANT_CHANNELS, visible } from './triage'
import { SOURCE_CHANNELS, applyToPlanner, askFollowup, brief, buildDay, fetchSources, type Invoke } from './day'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const HOUR = 3_600_000
const midnight = new Date(2026, 10, 9).getTime()
const NOW = midnight + 10 * HOUR + 15 * 60_000
let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'verify-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })
const sha = async (f: string) => createHash('sha256').update(await readFile(f)).digest('hex')

async function start(now = NOW) {
  const ctx = fakeDesktopMainContext({ dataDirectory: dir })
  await createAssistantMain({ now: () => now })(ctx)
  return (channel: string, ...args: unknown[]) => Promise.resolve().then(() => ctx.handlers.get(channel)!(EVENT, ...args))
}

describe('S4 triage invariants', () => {
  it('rejected commands leave triage.json byte-identical', async () => {
    const call = await start()
    await call(ASSISTANT_CHANNELS.discard, { key: 'github:notification:1', updatedAt: '2026-11-09T08:00:00Z' })
    const file = join(dir, 'triage.json')
    const before = await sha(file)
    const bad: [string, unknown, string][] = [
      [ASSISTANT_CHANNELS.snooze, { key: 'github:notification:1', updatedAt: '2026-11-09T08:00:00Z', preset: '2h' }, 'Invalid snooze preset.'],
      [ASSISTANT_CHANNELS.snooze, { key: 'github:notification:1', updatedAt: '2026-11-09T08:00:00Z' }, 'Invalid snooze preset.'],
      [ASSISTANT_CHANNELS.discard, { key: 'github:notification:1', updatedAt: 'not a date' }, 'Invalid update time.'],
      [ASSISTANT_CHANNELS.discard, { key: '', updatedAt: '2026-11-09T08:00:00Z' }, 'Invalid item key.'],
      [ASSISTANT_CHANNELS.discard, null, 'Invalid item.'],
      [ASSISTANT_CHANNELS.restore, '../../etc', 'Invalid item key.'],
      [ASSISTANT_CHANNELS.restore, 42, 'Invalid item key.']
    ]
    for (const [channel, arg, message] of bad) await expect(call(channel, arg)).rejects.toThrow(message)
    expect(await sha(file)).toBe(before)
  })

  it('"until tomorrow" is 09:00 next day, "1 hour" is +1h; discarded comes back only with newer activity', async () => {
    const call = await start()
    const item = { key: 'jira:comment:10001', updatedAt: '2026-11-09T08:00:00.000Z' }
    const t1 = await call(ASSISTANT_CHANNELS.snooze, { ...item, preset: 'tomorrow' }) as Record<string, { until: number }>
    expect(t1[item.key]!.until).toBe(new Date(2026, 10, 10, 9, 0, 0, 0).getTime())
    const t2 = await call(ASSISTANT_CHANNELS.snooze, { ...item, preset: '1h' }) as Record<string, { until: number }>
    expect(t2[item.key]!.until).toBe(NOW + HOUR)
    const t3 = await call(ASSISTANT_CHANNELS.discard, item) as never
    expect(visible([item], t3, NOW + 100 * HOUR)).toEqual([])
    const newer = { ...item, updatedAt: '2026-11-09T09:00:00.000Z' }
    expect(visible([newer], t3, NOW)).toEqual([newer])
    // restore brings it back
    const t4 = await call(ASSISTANT_CHANNELS.restore, item.key) as never
    expect(visible([item], t4, NOW)).toEqual([item])
    // survives a restart (stored in data dir)
    await call(ASSISTANT_CHANNELS.discard, item)
    const again = await start()
    expect(Object.keys(await again(ASSISTANT_CHANNELS.triage) as object)).toEqual([item.key])
  })
})

/** A fake main process: records every channel; holds planner placements. */
function fakeMain(answers: Record<string, unknown>, stored: Placements = {}) {
  const calls: [string, unknown[]][] = []
  let placements = stored
  const invoke: Invoke = async (channel, ...args) => {
    calls.push([channel, args])
    if (channel === PLANNER_CHANNELS.placements) return placements
    if (channel === PLANNER_CHANNELS.save) { placements = args[0] as Placements; return placements }
    if (channel in answers) { const a = answers[channel]; return typeof a === 'function' ? (a as (...x: unknown[]) => unknown)(...args) : a }
    throw new Error(`no handler for ${channel}`)
  }
  return { invoke, calls, placements: () => placements }
}

describe('S1/S2/S6 orchestration with the real daySummary', () => {
  const meeting = { id: 'm', title: 'Standup', start: midnight + 11 * HOUR, end: midnight + 12 * HOUR, status: 'upcoming' }
  const agenda = { allDay: [], timed: [meeting] }
  const ticket = { key: 'ABC-1', summary: 'Fix login', status: 'In Progress', url: 'https://acme.atlassian.net/browse/ABC-1', updated: '2026-11-09T07:00:00.000+0000' }
  const ticket2 = { ...ticket, key: 'ABC-2', summary: 'Other' }

  it('places only into real free spots, never writes Google Calendar, merges into stored placements', async () => {
    const free = daySummary(agenda.timed as never, midnight, NOW).free
    expect(free.length).toBeGreaterThan(0)
    const longest = [...free].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0]!
    const firstSpot = { start: longest[0], end: longest[1] }
    const existing: Placements = { [spotKey(firstSpot)]: { ...firstSpot, tasks: [{ id: 'jira:OLD-9', source: 'jira', label: 'OLD-9', title: 'Kept' }] } } as Placements
    let askRequest: Record<string, unknown> | undefined
    const main = fakeMain({
      [SOURCE_CHANNELS.agenda]: agenda,
      [SOURCE_CHANNELS.unread]: { source: 'gh', notifications: [] },
      [SOURCE_CHANNELS.pullRequests]: { source: 'none' },
      [SOURCE_CHANNELS.jiraComments]: { source: 'api', comments: [] },
      [SOURCE_CHANNELS.jiraTickets]: { source: 'api', tickets: [ticket, ticket2] },
      [ASSISTANT_CHANNELS.triage]: {},
      [SOURCE_CHANNELS.ask]: (req: Record<string, unknown>) => {
        askRequest ??= req
        return {
          text: '', session: 'sess-1',
          structured: {
            summary: 'Busy **day**', highlights: [],
            plan: [
              { taskId: 'jira:ABC-1', spot: spotKey(firstSpot) },
              { taskId: 'jira:ABC-2', spot: String(meeting.end - 1) }, // not a free spot
              { taskId: 'jira:NOPE-1', spot: spotKey(firstSpot) } // unknown task
            ]
          }
        }
      }
    }, existing)
    const day = buildDay(await fetchSources(main.invoke), NOW, (t, d, f) => daySummary(t, d, f).free)
    const result = await brief(main.invoke, day)
    expect(askRequest).toMatchObject({ system: expect.any(String), schema: expect.any(Object) })
    expect(Object.keys(askRequest!).sort()).toEqual(['prompt', 'schema', 'system'])
    expect(result.accepted.map((a) => a.task.id)).toEqual(['jira:ABC-1'])
    expect(result.dropped.map((d) => d.reason).sort()).toEqual(['unknown-spot', 'unknown-task'])
    // Something else placed in the meantime: apply re-reads and keeps it.
    const saved = await applyToPlanner(main.invoke, result.accepted)
    expect(saved[spotKey(firstSpot)]!.tasks.map((t) => t.id)).toEqual(['jira:OLD-9', 'jira:ABC-1'])
    const written = main.calls.map(([c]) => c).filter((c) => !c.endsWith(':today') && !c.endsWith(':placements') && !c.endsWith(':triage') && !c.endsWith(':unread') && !c.endsWith(':pull-requests') && !c.endsWith(':comments') && !c.endsWith(':tickets'))
    expect(written).toEqual([SOURCE_CHANNELS.ask, PLANNER_CHANNELS.save])
    expect(main.calls.some(([c]) => c.startsWith('plugin:google-calendar:') && !c.endsWith(':today'))).toBe(false)
    // Follow-up resumes the briefing's session
    let followReq: Record<string, unknown> | undefined
    const f = fakeMain({ [SOURCE_CHANNELS.ask]: (r: Record<string, unknown>) => { followReq = r; return { text: 'Yes', session: 'sess-2' } } })
    const reply = await askFollowup(f.invoke, result.session, 'What first?')
    expect(followReq).toMatchObject({ session: 'sess-1', prompt: expect.stringContaining('What first?') })
    expect(reply).toEqual({ answer: 'Yes', session: 'sess-2' })
  })

  it('apply never exceeds capacity when the spot filled up after the briefing', async () => {
    const spot = { start: midnight + 13 * HOUR, end: midnight + 13 * HOUR + 30 * 60_000 } // capacity 1
    const full: Placements = { [spotKey(spot)]: { ...spot, tasks: [{ id: 'jira:X-1', source: 'jira', label: 'X-1', title: 'x' }] } } as Placements
    const main = fakeMain({}, full)
    const saved = await applyToPlanner(main.invoke, [{ task: { id: 'jira:ABC-1', source: 'jira', label: 'ABC-1', title: 'Fix' }, spot }])
    expect(saved[spotKey(spot)]!.tasks.map((t) => t.id)).toEqual(['jira:X-1'])
  })

  it('without the calendar nothing is planned', async () => {
    const day = buildDay({ agenda: undefined, github: { source: 'none' }, pullRequests: { source: 'none' }, jiraComments: { source: 'none', comments: [] }, jiraTickets: { source: 'api', tickets: [ticket] }, triage: {}, placements: {} } as never, NOW, () => [[NOW, NOW + 5 * HOUR]])
    expect(day.spots).toEqual([])
  })
})

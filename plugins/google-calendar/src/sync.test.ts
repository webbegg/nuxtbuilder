import { describe, expect, it, vi } from 'vitest'
import { fakeClock, fakeDesktopMainContext, type FakeClock } from '@nuxtbuilder/kit/testing'
import { ACCOUNT_CHANNELS } from './account'
import { AGENDA_CHANNELS, isAllDayToday, isToday, todayAgenda, tomorrowAgenda, type TodayAgenda } from './agenda'
import { ALERT_ROUTE, CHANNELS, type AlertData } from './alert'
import { createGoogleCalendarMain } from './main'
import {
  fakeGoogleCalendar,
  flush,
  type FakeGoogleCalendar,
  PRIMARY_CALENDAR,
  type GoogleEvent
} from './test-fakes'
import { CALENDAR_CHANNELS, type CalendarChoice } from './calendars'
import { CALENDAR_API, eventsUrl } from './sync'

// Google Calendar sync, exercised at the plugin's main-module seam: a fake context (with a
// stored Google session), a fake clock and a fake Google Calendar API behind a fake `fetch`.

const NOW = Date.UTC(2026, 10, 3, 9, 0, 0)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** The start of NOW's day in the tests' time zone, Europe/Madrid (UTC+1 in November). */
const DAY_START = Date.UTC(2026, 10, 2, 23, 0, 0)
const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/google-calendar/alert' } }
const CLIENT = { clientId: 'client-id.apps.googleusercontent.com', clientSecret: 'client-secret' }
const SESSION = JSON.stringify({ refreshToken: 'refresh-0', email: 'me@example.com' })
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SYNC_MS = 90_000

const iso = (at: number): string => new Date(at).toISOString()

/** A meeting as Google returns it: accepted by me, with one other attendee and a Meet link. */
function event(id: string, start: number, overrides: Partial<GoogleEvent> = {}): GoogleEvent {
  return {
    id,
    status: 'confirmed',
    summary: `Meeting ${id}`,
    start: { dateTime: iso(start) },
    end: { dateTime: iso(start + 30 * MINUTE) },
    organizer: { email: 'ada@example.com', displayName: 'Ada Lovelace' },
    attendees: [
      { email: 'me@example.com', self: true, responseStatus: 'accepted' },
      { email: 'ada@example.com', organizer: true, responseStatus: 'accepted' }
    ],
    hangoutLink: `https://meet.google.com/${id}`,
    ...overrides
  }
}

/**
 * A fake main context; `storage` and `secrets` (spied on) are backed by `storedValues`
 * and `secretValues`, and the secret store holds a Google session unless `signedOut`.
 */
function fakeContext(
  storedValues = new Map<string, unknown>(),
  secretValues = new Map<string, string>(),
  signedOut = false,
  clock?: FakeClock
) {
  const ctx = fakeDesktopMainContext({
    alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
    openExternal: vi.fn(async () => {}),
    signIn: vi.fn(async () => ({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 3600,
      idToken: `e30.${Buffer.from(JSON.stringify({ email: 'me@example.com' })).toString('base64url')}.sig`
    }))
  }, { storedValues, secretValues, spy: vi.fn, clock })
  if (signedOut) secretValues.delete('session')
  else secretValues.set('session', SESSION)
  return ctx
}

/**
 * `offline` makes every request fail; `refused` makes Google refuse to refresh the session
 * (revoked or expired); calendar requests wait for `hold` when it is set.
 */
interface Network {
  offline: boolean
  refused?: boolean
  hold?: Promise<void>
  /** The access token the token endpoint gives (`access-1` by default). */
  accessToken?: string
  /** How many times the token endpoint was asked to refresh. */
  refreshes: number
}

/**
 * A fake `fetch`: Google's token endpoint refreshes to `access-1` (or is unreachable while
 * `offline`), and the calendar requests go to `calendar`.
 */
function fakeFetch(calendar: FakeGoogleCalendar, network: Network): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    if (network.offline) throw new TypeError('fetch failed')
    const url = new URL(String(input))
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (url.href === TOKEN_URL) {
      network.refreshes++
      return network.refused
        ? json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' })
        : json(200, { access_token: network.accessToken ?? 'access-1', expires_in: 3600 })
    }
    if (url.href.startsWith(CALENDAR_API)) await network.hold
    const answer = calendar.respond(url, new Headers(init?.headers))
    if (answer === undefined) return json(404, {})
    if (answer === 'network') throw new TypeError('fetch failed')
    return json(answer.status, answer.body)
  }) as typeof fetch
}

/** Times in the tray as UTC `HH:MM`, so the tests do not depend on the machine's locale. */
const formatTime = (at: number): string => iso(at).slice(11, 16)

interface Options {
  calendar?: FakeGoogleCalendar
  clock?: FakeClock
  storedValues?: Map<string, unknown>
  secretValues?: Map<string, string>
  signedOut?: boolean
  /** A context from `fakeContext`, for a test that replaces its calls before the start. */
  ctx?: ReturnType<typeof fakeContext>
  /** Starts with Google unreachable. */
  offline?: boolean
}

/** Registers the plugin with sync on, runs its start hooks and lets the first sync finish. */
async function started(options: Options = {}) {
  const calendar = options.calendar ?? fakeGoogleCalendar()
  const clock = options.clock ?? fakeClock(NOW)
  const network: Network = { offline: options.offline ?? false, refreshes: 0 }
  const log = { error: vi.fn() }
  const ctx =
    options.ctx ?? fakeContext(options.storedValues, options.secretValues, options.signedOut, clock)
  const { storedValues, secretValues } = ctx
  const before = calendar.requests.length
  await createGoogleCalendarMain({
    now: clock.now,
    timers: clock.timers,
    log,
    google: CLIENT,
    fetch: fakeFetch(calendar, network),
    formatTime
  })(ctx)
  for (const hook of ctx.hooks.start) await hook()
  await flush()
  const handlers = ctx.handlers
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(EVENT, ...args)
  const resume = async () => {
    for (const hook of ctx.hooks.resume) await hook()
    await flush()
  }
  const stop = async () => {
    for (const hook of ctx.hooks.stop) await hook()
  }
  /** What the alert shows now: the last data opened or sent, or `undefined` once closed. */
  const alert = (): AlertData | undefined => {
    const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder.at(-1) ?? -1
    const opened = order(ctx.alerts.open)
    const updated = order(ctx.alerts.update)
    const closed = order(ctx.alerts.close)
    if (closed > opened && closed > updated) return undefined
    if (opened < 0) return undefined
    return updated > opened ? ctx.alerts.update.mock.calls.at(-1)![0] : ctx.alerts.open.mock.calls.at(-1)![1]
  }
  /** The ids of the meetings the alert shows. */
  const alerted = () => alert()?.meetings.map((meeting) => meeting.id) ?? []
  /** The labels of the plugin's tray items, as last set (none once cleared). */
  const trayLabels = (): string[] => {
    return ctx.trayItems.map((item) => item.label)
  }
  /** The query parameters of this plugin instance's calendar requests, in order. */
  const queries = () =>
    calendar.requests.slice(before).map((url) => Object.fromEntries(url.searchParams))
  return { ctx, calendar, clock, storedValues, secretValues, network, log, call, resume, stop, alert, alerted, trayLabels, queries }
}

describe('google-calendar sync: first sync', () => {
  it('lists the primary calendar from the start of the local day to seven days ahead, expanding recurring events', async () => {
    const { calendar, queries } = await started()
    expect(calendar.requests.map((url) => `${url.origin}${url.pathname}`)).toEqual([eventsUrl(PRIMARY_CALENDAR)])
    expect(queries()).toEqual([
      { singleEvents: 'true', timeMin: iso(DAY_START), timeMax: iso(NOW + 7 * DAY) }
    ])
  })

  it('alerts the meetings it lists, one minute before they start', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const { clock, ctx, alerted } = await started({ calendar })
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup'])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, {
      meetings: [
        {
          id: 'standup',
          title: 'Meeting standup',
          start: NOW + 10 * MINUTE,
          end: NOW + 40 * MINUTE,
          organizer: 'Ada Lovelace',
          joinable: true,
          links: [],
          calendarLink: false
        }
      ]
    }, { fullscreen: true })
  })
})

describe('google-calendar sync: pages', () => {
  it('follows nextPageToken through every page of the first sync', async () => {
    const calendar = fakeGoogleCalendar({ pageSize: 2 })
    for (const id of ['a', 'b', 'c', 'd', 'e']) calendar.put(event(id, NOW + 30_000))
    const { alerted, queries } = await started({ calendar })
    expect(alerted()).toEqual(['a', 'b', 'c', 'd', 'e'])
    const window = { singleEvents: 'true', timeMin: iso(DAY_START), timeMax: iso(NOW + 7 * DAY) }
    expect(queries()).toEqual([
      window,
      { ...window, pageToken: 'page-1' },
      { ...window, pageToken: 'page-2' }
    ])
  })
})

describe('google-calendar sync: later syncs', () => {
  it('sends the stored syncToken 90 seconds later, without the window, and applies the changes', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    calendar.put(event('review', NOW + 30_000))
    const { clock, alerted, queries } = await started({ calendar })
    expect(alerted()).toEqual(['standup', 'review'])

    calendar.put(event('planning', NOW + 2 * MINUTE))
    calendar.cancel('review')
    await clock.advance(SYNC_MS - 1)
    expect(queries()).toHaveLength(1)
    await clock.advance(1)
    expect(queries()).toEqual([
      expect.objectContaining({ timeMin: iso(DAY_START) }),
      { singleEvents: 'true', syncToken: 'sync-0-2' }
    ])
    expect(alerted()).toEqual(['standup', 'planning'])
  })

  it('keeps syncing every 90 seconds', async () => {
    const { clock, queries } = await started()
    await clock.advance(3 * SYNC_MS)
    expect(queries().map((query) => query.syncToken)).toEqual([
      undefined,
      'sync-0-0',
      'sync-0-0',
      'sync-0-0'
    ])
  })
})

describe('google-calendar sync: when it runs', () => {
  it('syncs on wake from sleep, without waiting for the 90-second tick', async () => {
    const calendar = fakeGoogleCalendar()
    const { clock, resume, alerted, queries } = await started({ calendar })
    calendar.put(event('standup', NOW + 3 * HOUR + 30_000))
    clock.sleep(3 * HOUR)
    await resume()
    expect(queries()).toHaveLength(2)
    expect(alerted()).toEqual(['standup'])
  })

  it('after a wake, syncs 90 seconds after that sync, not on the tick set before sleep', async () => {
    const { clock, resume, queries } = await started()
    await clock.advance(SYNC_MS / 2)
    clock.sleep(HOUR)
    await resume()
    expect(queries()).toHaveLength(2)
    await clock.advance(SYNC_MS / 2)
    expect(queries()).toHaveLength(2)
    await clock.advance(SYNC_MS / 2)
    expect(queries()).toHaveLength(3)
  })

  it('does not reach Google Calendar while signed out, on start, on a tick or on wake', async () => {
    const { clock, resume, queries } = await started({ signedOut: true })
    await clock.advance(5 * SYNC_MS)
    await resume()
    expect(queries()).toEqual([])
  })

  it('syncs right away once signed in, then every 90 seconds', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    const { clock, call, alerted, queries } = await started({ calendar, signedOut: true })
    await call(ACCOUNT_CHANNELS.signIn)
    await flush()
    expect(queries()).toHaveLength(1)
    expect(alerted()).toEqual(['standup'])
    await clock.advance(SYNC_MS)
    expect(queries()).toHaveLength(2)
  })

  it('stops syncing when the app quits', async () => {
    const { clock, stop, queries } = await started()
    await stop()
    await clock.advance(5 * SYNC_MS)
    expect(queries()).toHaveLength(1)
    expect(clock.pendingTimers()).toBe(0)
  })
})

describe('google-calendar sync: an invalid sync token', () => {
  it('runs a full sync again on 410 GONE, in the same sync, and keeps only what it lists', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    calendar.put(event('review', NOW + 30_000))
    const { clock, alerted, queries, log } = await started({ calendar })
    calendar.invalidateSyncTokens()
    calendar.cancel('review')
    calendar.put(event('planning', NOW + 2 * MINUTE))
    await clock.advance(SYNC_MS)
    expect(queries()).toEqual([
      expect.objectContaining({ timeMin: iso(DAY_START) }),
      { singleEvents: 'true', syncToken: 'sync-0-2' },
      { singleEvents: 'true', timeMin: iso(DAY_START), timeMax: iso(NOW + SYNC_MS + 7 * DAY) }
    ])
    expect(alerted()).toEqual(['standup', 'planning'])
    expect(log.error).not.toHaveBeenCalled()

    await clock.advance(SYNC_MS)
    expect(queries().at(-1)).toEqual({ singleEvents: 'true', syncToken: 'sync-1-4' })
  })
})

describe('google-calendar sync: network failures', () => {
  it.each([
    ['the network is down', 'network' as const],
    ['Google answers a server error', { status: 503 }],
    ['Google limits the rate', { status: 429 }]
  ])('keeps the last known meetings when %s, and retries on the next tick', async (_, failure) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 2 * MINUTE))
    const { clock, alerted, queries, log } = await started({ calendar })
    calendar.put(event('review', NOW + 2 * MINUTE))
    calendar.fail(failure)
    await clock.advance(SYNC_MS)
    expect(queries()).toHaveLength(2)
    expect(alerted()).toEqual(['standup'])
    expect(log.error).toHaveBeenCalled()

    await clock.advance(SYNC_MS)
    expect(queries()[2]).toEqual({ singleEvents: 'true', syncToken: 'sync-0-1' })
    expect(alerted()).toEqual(['standup', 'review'])
  })

  it('retries 15 seconds after Google Calendar could not be reached, so sync resumes soon after the network is back', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 5 * MINUTE))
    const { clock, network, alerted, queries } = await started({ calendar })
    calendar.put(event('review', NOW + 5 * MINUTE))
    network.offline = true
    await clock.advance(SYNC_MS)
    await clock.advance(15_000)
    expect(queries()).toHaveLength(1)

    network.offline = false
    await clock.advance(15_000)
    expect(queries()).toHaveLength(2)
    expect(alerted()).toEqual([])
    await clock.advanceTo(NOW + 4 * MINUTE)
    expect(alerted()).toEqual(['standup', 'review'])
  })

  it('retries 15 seconds after the access token could not be refreshed offline, on wake', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 2 * HOUR + 10 * MINUTE))
    const { clock, network, resume, queries } = await started({ calendar })
    clock.sleep(2 * HOUR) // the access token expires
    network.offline = true
    await resume()
    network.offline = false
    await clock.advance(15_000)
    expect(queries()).toHaveLength(2)
  })

  it('logs Google being unreachable once, not on every retry', async () => {
    const { clock, network, log } = await started()
    network.offline = true
    await clock.advance(SYNC_MS)
    await clock.advance(4 * 15_000)
    expect(log.error).toHaveBeenCalledOnce()
  })

  it.each([
    ['Google answers a server error', { status: 503 }],
    ['Google limits the rate', { status: 429 }]
  ])('does not retry early when %s', async (_, failure) => {
    const { clock, calendar, queries } = await started()
    calendar.fail(failure)
    await clock.advance(SYNC_MS)
    await clock.advance(SYNC_MS - 1)
    expect(queries()).toHaveLength(2)
  })

  it('logs the reason Google gives for an HTTP error', async () => {
    const { clock, calendar, log } = await started()
    const message = 'Google Calendar API has not been used in project 123 before or it is disabled.'
    calendar.fail({ status: 403, body: { error: { code: 403, message } } }, { status: 500, body: 'oops' })
    await clock.advance(SYNC_MS)
    await clock.advance(SYNC_MS)
    expect(log.error.mock.calls.map(([, error]) => (error as Error).message)).toEqual([
      `Google Calendar answered HTTP 403: ${message}`,
      'Google Calendar answered HTTP 500'
    ])
  })

  it('applies nothing from a sync whose later page fails, and starts over from the same token', async () => {
    const calendar = fakeGoogleCalendar({ pageSize: 1 })
    calendar.put(event('standup', NOW + 30_000))
    const { clock, alerted, queries } = await started({ calendar })
    calendar.put(event('review', NOW + 30_000))
    calendar.put(event('planning', NOW + 30_000))
    calendar.fail('pass', 'network')
    await clock.advance(SYNC_MS)
    expect(alerted()).toEqual(['standup'])
    await clock.advance(SYNC_MS)
    expect(queries().slice(1).map(({ syncToken, pageToken }) => [syncToken, pageToken])).toEqual([
      ['sync-0-1', undefined],
      ['sync-0-1', 'page-1'],
      ['sync-0-1', undefined],
      ['sync-0-1', 'page-2']
    ])
    expect(alerted()).toEqual(['standup', 'review', 'planning'])
  })

  it('keeps the meetings when the access token cannot be refreshed, and syncs once it can', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 2 * HOUR + 10 * MINUTE))
    const { clock, network, resume, alerted, queries } = await started({ calendar })
    clock.sleep(2 * HOUR) // the access token expires
    network.offline = true
    await resume()
    await clock.advanceTo(NOW + 2 * HOUR + 9 * MINUTE)
    expect(queries()).toHaveLength(1)
    expect(alerted()).toEqual(['standup'])
    network.offline = false
    await clock.advance(SYNC_MS)
    expect(queries()).toHaveLength(2)
  })
})

describe('google-calendar sync: an access token Google no longer accepts', () => {
  it('refreshes the access token on a 401 and syncs again with the new one, in the same sync', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 2 * MINUTE))
    const { clock, network, alerted, queries, log } = await started({ calendar })
    const refreshes = network.refreshes
    calendar.put(event('review', NOW + 2 * MINUTE))
    calendar.acceptOnly('access-2')
    network.accessToken = 'access-2'

    await clock.advance(SYNC_MS)

    expect(network.refreshes).toBe(refreshes + 1)
    expect(queries()).toHaveLength(3)
    expect(alerted()).toEqual(['standup', 'review'])
    expect(log.error).not.toHaveBeenCalled()
  })

  it('retries only once: a second 401 fails the sync and keeps the meetings', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 2 * MINUTE))
    const { clock, network, alerted, queries, log } = await started({ calendar })
    const refreshes = network.refreshes
    calendar.acceptOnly('access-2')

    await clock.advance(SYNC_MS)

    expect(network.refreshes).toBe(refreshes + 1)
    expect(queries()).toHaveLength(3)
    expect(alerted()).toEqual(['standup'])
    expect(log.error).toHaveBeenCalled()
  })

  it('asks to sign in again when the refresh after a 401 finds the session revoked', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR, { summary: 'Planning' }))
    const { clock, network, secretValues, queries, trayLabels } = await started({ calendar })
    calendar.acceptOnly('access-2')
    network.refused = true

    await clock.advance(SYNC_MS)

    expect(trayLabels()).toEqual(['Sign in to Google…'])
    expect(secretValues.has('sync')).toBe(false)
    await clock.advance(5 * SYNC_MS)
    expect(queries()).toHaveLength(2)
  })
})

describe('google-calendar sync: which events are meetings', () => {
  const me = { email: 'me@example.com', self: true }
  const grace = { email: 'grace@example.com' }
  const room = { email: 'room-1@resource.calendar.google.com', resource: true, responseStatus: 'accepted' as const }

  it.each<[string, Partial<GoogleEvent>]>([
    ['an all-day event', { start: { date: '2026-11-03' }, end: { date: '2026-11-04' } }],
    ['an event I declined', { attendees: [{ ...me, responseStatus: 'declined' }, grace] }],
    ['an event I declined as its only attendee', { attendees: [{ ...me, responseStatus: 'declined' }] }]
  ])('does not alert %s', async (_, overrides) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000, overrides))
    const { alerted } = await started({ calendar })
    expect(alerted()).toEqual([])
  })

  it.each<[string, Partial<GoogleEvent>]>([
    ['an event with no attendees (just my calendar)', { attendees: undefined }],
    ['an event where I am the only attendee', { attendees: [{ ...me, organizer: true, responseStatus: 'accepted' }] }],
    ['an event with only me and a meeting room', { attendees: [{ ...me, responseStatus: 'accepted' }, room] }]
  ])('alerts %s, with no one else invited', async (_, overrides) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000, overrides))
    const { alerted } = await started({ calendar })
    expect(alerted()).toEqual(['standup'])
  })

  it('does not alert a cancelled event (one-off or a cancelled instance of a recurring one)', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    const { clock, alerted } = await started({ calendar })
    expect(alerted()).toEqual(['standup'])
    calendar.cancel('standup')
    calendar.put(event('weekly_20261103T090100Z', NOW + 2 * MINUTE, { status: 'cancelled' }))
    await clock.advance(SYNC_MS)
    expect(alerted()).toEqual([])
  })

  it.each<[string, Partial<GoogleEvent>]>([
    ['accepted', { attendees: [{ ...me, responseStatus: 'accepted' }, grace] }],
    ['tentatively accepted', { attendees: [{ ...me, responseStatus: 'tentative' }, grace] }],
    ['not answered yet', { attendees: [{ ...me, responseStatus: 'needsAction' }, grace] }],
    ['tentatively confirmed by its organizer', { status: 'tentative' }],
    ['one whose guest list Google left out', { attendees: [{ ...me, responseStatus: 'accepted' }], attendeesOmitted: true }]
  ])('alerts an event with another attendee that I have %s', async (_, overrides) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000, overrides))
    const { alerted } = await started({ calendar })
    expect(alerted()).toEqual(['standup'])
  })

  it('reads the start and end in any time zone offset', async () => {
    const calendar = fakeGoogleCalendar()
    // 10:00:30 at UTC+1 is 09:00:30 UTC, 30 seconds after NOW.
    calendar.put(event('standup', 0, {
      start: { dateTime: '2026-11-03T10:00:30+01:00', timeZone: 'Europe/Madrid' },
      end: { dateTime: '2026-11-03T10:30:00+01:00', timeZone: 'Europe/Madrid' }
    }))
    const { alert } = await started({ calendar })
    expect(alert()?.meetings[0]?.start).toBe(NOW + 30_000)
  })

  it('shows the title, and the organizer by name or else by email', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('a', NOW + 30_000, { summary: 'Daily standup' }))
    calendar.put(event('b', NOW + 30_000, { summary: undefined, organizer: { email: 'grace@example.com' } }))
    const { alert } = await started({ calendar })
    expect(alert()?.meetings.map(({ title, organizer }) => [title, organizer])).toEqual([
      ['Daily standup', 'Ada Lovelace'],
      ['(No title)', 'grace@example.com']
    ])
  })
})

describe('google-calendar sync: the Join link', () => {
  const conference = (...entryPoints: Array<{ entryPointType: string; uri: string }>) => ({
    hangoutLink: undefined,
    conferenceData: { entryPoints }
  })

  it.each<[string, Partial<GoogleEvent>, string | undefined]>([
    ['the Google Meet link', { hangoutLink: 'https://meet.google.com/abc-defg-hij' }, 'https://meet.google.com/abc-defg-hij'],
    [
      'the first video entry point of another conference',
      conference(
        { entryPointType: 'phone', uri: 'tel:+1-555-0100' },
        { entryPointType: 'video', uri: 'https://zoom.us/j/1' },
        { entryPointType: 'video', uri: 'https://zoom.us/j/2' }
      ),
      'https://zoom.us/j/1'
    ],
    ['nothing without a video entry point', conference({ entryPointType: 'phone', uri: 'tel:+1-555-0100' }), undefined],
    ['nothing without a conference', { hangoutLink: undefined }, undefined]
  ])('joins with %s', async (_, overrides, url) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000, overrides))
    const { ctx, alert, call } = await started({ calendar })
    expect(alert()?.meetings[0]?.joinable).toBe(url !== undefined)
    if (url === undefined) {
      await expect(call(CHANNELS.join, 'standup')).rejects.toThrow()
    } else {
      await call(CHANNELS.join, 'standup')
      expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith(url)
    }
  })
})

describe('google-calendar sync: what the alert shows of an event', () => {
  /** The listed meeting the alert shows, for an event starting 30 seconds after NOW. */
  const shown = async (overrides: Partial<GoogleEvent>, calendarColor?: string) => {
    const calendar = fakeGoogleCalendar()
    if (calendarColor !== undefined) calendar.updateCalendar(PRIMARY_CALENDAR, { backgroundColor: calendarColor })
    calendar.put(event('standup', NOW + 30_000, overrides))
    const run = await started({ calendar })
    return { ...run, meeting: run.alert()!.meetings[0]! }
  }

  it('shows the end time, and no notes, calendar link, color or other links when the event has none', async () => {
    const { meeting } = await shown({})
    expect(meeting).toEqual({
      id: 'standup',
      title: 'Meeting standup',
      start: NOW + 30_000,
      end: NOW + 30_000 + 30 * MINUTE,
      organizer: 'Ada Lovelace',
      joinable: true,
      calendarLink: false,
      links: []
    })
  })

  it('shows the description as plain text, never as HTML', async () => {
    const { meeting } = await shown({
      description:
        '<p>Agenda:</p><ul><li>Q4 &amp; roadmap</li><li>&lt;demo&gt;</li></ul>Line one<br>line&nbsp;two <a href="https://docs.example/x">the doc</a><script>alert(1)</script>'
    })
    expect(meeting.description).toBe('Agenda:\n• Q4 & roadmap\n• <demo>\n\nLine one\nline two the doc')
  })

  it('leaves the notes out when the description is only markup or space', async () => {
    const { meeting } = await shown({ description: '<p> </p><br>' })
    expect(meeting).not.toHaveProperty('description')
  })

  it("opens the event's Google Calendar page, without marking the meeting handled", async () => {
    const htmlLink = 'https://www.google.com/calendar/event?eid=c3RhbmR1cA'
    const { meeting, call, ctx, alerted } = await shown({ htmlLink })
    expect(meeting.calendarLink).toBe(true)
    await call(CHANNELS.openCalendar, 'standup')
    expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith(htmlLink)
    expect(alerted()).toEqual(['standup'])
  })

  it('refuses to open the calendar page of an event without one, a non-https one, or an unknown id', async () => {
    const { meeting, call, ctx } = await shown({ htmlLink: 'javascript:alert(1)' })
    expect(meeting.calendarLink).toBe(false)
    await expect(call(CHANNELS.openCalendar, 'standup')).rejects.toThrow(/calendar page/)
    await expect(call(CHANNELS.openCalendar, 'nope')).rejects.toThrow(/calendar page/)
    expect(ctx.openExternal).not.toHaveBeenCalled()
  })

  it.each<[string, Partial<GoogleEvent>, string | undefined, string | undefined]>([
    ["the event's own color", { colorId: '11' }, '#039be5', '#d50000'],
    ["the calendar's color when the event has none", {}, '#039BE5', '#039be5'],
    ["the calendar's color when the event's is unknown", { colorId: '99' }, '#039be5', '#039be5'],
    ['no color when neither has one', {}, undefined, undefined],
    ['no color for a calendar color that is not #rrggbb', {}, 'blue', undefined]
  ])('shows %s', async (_, overrides, calendarColor, color) => {
    const { meeting } = await shown(overrides, calendarColor)
    expect(meeting.color).toBe(color)
  })

  it('keeps the notes, calendar page, color and links across a restart while Google cannot be reached', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.updateCalendar(PRIMARY_CALENDAR, { backgroundColor: '#039be5' })
    calendar.put(event('standup', NOW + 30_000, {
      description: 'Agenda',
      htmlLink: 'https://www.google.com/calendar/event?eid=1',
      location: 'https://zoom.us/j/9'
    }))
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    const before = first.alert()!.meetings
    await first.stop()
    const second = await started({ calendar, secretValues, offline: true })
    expect(second.alert()!.meetings).toEqual(before)
    expect(before[0]).toMatchObject({ description: 'Agenda', calendarLink: true, color: '#039be5', links: ['Link in location (zoom.us)'] })
  })

  it('lists the window again after a sync stored before meetings kept these details', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.stop()
    const stored = JSON.parse(secretValues.get('sync')!)
    secretValues.set('sync', JSON.stringify({ ...stored, meetingRules: 5 }))
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
    const relists = second.queries().filter((query) => 'timeMin' in query && !('pageToken' in query))
    expect(relists).toHaveLength(1)
  })

  it('runs a full sync when a stored meeting has a link it does not understand', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.stop()
    const stored = JSON.parse(secretValues.get('sync')!)
    stored.synced[0].meetings[0].links = [{ label: 'Zoom' }]
    secretValues.set('sync', JSON.stringify(stored))
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
    expect(second.queries()[0]).toHaveProperty('timeMin')
  })

  it.each([
    ['a link that is not https', { links: [{ label: 'Zoom', url: 'javascript:alert(1)' }] }],
    ['a calendar page that is not https', { calendarUrl: 'file:///etc/passwd' }],
    ['a color that is not #rrggbb', { color: 'red; background: url(x)' }]
  ])('runs a full sync when a stored meeting has %s', async (_case, details) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.stop()
    const stored = JSON.parse(secretValues.get('sync')!)
    Object.assign(stored.synced[0].meetings[0], details)
    secretValues.set('sync', JSON.stringify(stored))
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
    expect(second.queries()[0]).toHaveProperty('timeMin')
  })

  it('keeps a stored meeting with https links, an https calendar page and a #rrggbb color', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.stop()
    const stored = JSON.parse(secretValues.get('sync')!)
    Object.assign(stored.synced[0].meetings[0], {
      links: [{ label: 'Zoom', url: 'https://zoom.us/j/1' }],
      calendarUrl: 'https://calendar.google.com/event?eid=1',
      color: '#039be5'
    })
    secretValues.set('sync', JSON.stringify(stored))
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
    expect(second.queries()[0]).not.toHaveProperty('timeMin')
  })

  describe('other links to join with', () => {
    const conference = {
      hangoutLink: undefined,
      conferenceData: {
        entryPoints: [
          { entryPointType: 'video', uri: 'https://zoom.us/j/1', label: 'zoom.us/j/1' },
          { entryPointType: 'phone', uri: 'tel:+1-555-0100' },
          { entryPointType: 'sip', uri: 'sip:1@zoomcrc.com' },
          { entryPointType: 'video', uri: 'https://zoom.us/j/2' },
          { entryPointType: 'more', uri: 'https://zoom.us/more' }
        ]
      },
      location: 'Room 4 / https://teams.example.com/l/meetup?x=1 (backup)'
    }

    it("lists the event's other https links, the main video link and phone or SIP ones left out", async () => {
      const { meeting } = await shown(conference)
      expect(meeting.joinable).toBe(true)
      expect(meeting.links).toEqual([
        'Video call (zoom.us)',
        'More joining options (zoom.us)',
        'Link in location (teams.example.com)'
      ])
    })

    it('joins with the chosen link and marks the meeting handled', async () => {
      const { call, ctx, alerted } = await shown(conference)
      await call(CHANNELS.join, 'standup', 2)
      expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://teams.example.com/l/meetup?x=1')
      expect(alerted()).toEqual([])
    })

    it('still joins with the main video link when no link is chosen', async () => {
      const { call, ctx } = await shown(conference)
      await call(CHANNELS.join, 'standup')
      expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://zoom.us/j/1')
    })

    it.each([[3], [-1], [1.5], ['0']])('refuses to join with link %j, which is not one of them', async (link) => {
      const { call, ctx, alerted } = await shown(conference)
      await expect(call(CHANNELS.join, 'standup', link)).rejects.toThrow(/cannot join/)
      expect(ctx.openExternal).not.toHaveBeenCalled()
      expect(alerted()).toEqual(['standup'])
    })

    it('lists a link once, and not the main video link again', async () => {
      const { meeting } = await shown({
        hangoutLink: 'https://meet.google.com/abc',
        conferenceData: {
          entryPoints: [
            { entryPointType: 'video', uri: 'https://meet.google.com/abc' },
            { entryPointType: 'more', uri: 'https://tel.meet/abc' },
            { entryPointType: 'more', uri: 'https://tel.meet/abc' }
          ]
        },
        location: 'https://meet.google.com/abc'
      })
      expect(meeting.links).toEqual(['More joining options (tel.meet)'])
    })

    it('offers the other links of an event without a main video link', async () => {
      const { meeting, call, ctx } = await shown({ hangoutLink: undefined, location: 'https://zoom.us/j/9' })
      expect(meeting.joinable).toBe(false)
      expect(meeting.links).toEqual(['Link in location (zoom.us)'])
      await call(CHANNELS.join, 'standup', 0)
      expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://zoom.us/j/9')
    })
  })
})

describe('google-calendar sync: changes reach the open alert', () => {
  it('updates the open alert when a listed meeting is renamed', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    const { ctx, clock, alert } = await started({ calendar })
    calendar.put(event('standup', NOW + 30_000, { summary: 'Standup (moved room)' }))
    await clock.advance(SYNC_MS)
    expect(ctx.alerts.update).toHaveBeenCalledOnce()
    expect(alert()?.meetings.map((meeting) => meeting.title)).toEqual(['Standup (moved room)'])
  })

  it('updates the start of a listed meeting moved within its alert minute', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 2 * MINUTE))
    calendar.put(event('review', NOW + 2 * MINUTE))
    const { clock, alert } = await started({ calendar })
    await clock.advanceTo(NOW + MINUTE) // the alert time, before the next sync
    expect(alert()?.meetings.map((meeting) => meeting.start)).toEqual([NOW + 2 * MINUTE, NOW + 2 * MINUTE])
    calendar.put(event('standup', NOW + 2 * MINUTE + 30_000))
    await clock.advanceTo(NOW + SYNC_MS)
    expect(alert()?.meetings.map(({ id, start }) => [id, start])).toEqual([
      ['review', NOW + 2 * MINUTE],
      ['standup', NOW + 2 * MINUTE + 30_000]
    ])
  })

  it.each<[string, (calendar: FakeGoogleCalendar) => void]>([
    ['cancelled', (calendar) => calendar.cancel('review')],
    ['declined', (calendar) => calendar.put(event('review', NOW + 30_000, {
      attendees: [{ email: 'me@example.com', self: true, responseStatus: 'declined' }, { email: 'ada@example.com' }]
    }))],
    ['moved to tomorrow', (calendar) => calendar.put(event('review', NOW + DAY))]
  ])('takes a listed meeting off the alert when it is %s, keeping the others', async (_, change) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    calendar.put(event('review', NOW + 30_000))
    const { clock, alerted } = await started({ calendar })
    change(calendar)
    await clock.advance(SYNC_MS)
    expect(alerted()).toEqual(['standup'])
  })

  it('closes the alert when its last meeting is cancelled', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    const { ctx, clock } = await started({ calendar })
    calendar.cancel('standup')
    await clock.advance(SYNC_MS)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
  })
})

describe('google-calendar sync: the next meeting in the tray', () => {
  it("shows the next meeting's title and start time", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR, { summary: 'Planning' }))
    calendar.put(event('standup', NOW + HOUR, { summary: 'Daily standup' }))
    const { trayLabels } = await started({ calendar })
    expect(trayLabels()).toEqual(['Next: Daily standup at 10:00'])
  })

  it('moves on to the following meeting once the next one starts', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR, { summary: 'Planning' }))
    calendar.put(event('standup', NOW + HOUR, { summary: 'Daily standup' }))
    const { clock, trayLabels } = await started({ calendar })
    await clock.advanceTo(NOW + HOUR - 1)
    expect(trayLabels()).toEqual(['Next: Daily standup at 10:00'])
    await clock.advanceTo(NOW + HOUR)
    expect(trayLabels()).toEqual(['Next: Planning at 12:00'])
  })

  it('follows a sync: a new earlier meeting, and nothing once no meeting is left', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR, { summary: 'Planning' }))
    const { clock, trayLabels } = await started({ calendar })
    calendar.put(event('standup', NOW + HOUR, { summary: 'Daily standup' }))
    await clock.advance(SYNC_MS)
    expect(trayLabels()).toEqual(['Next: Daily standup at 10:00'])
    calendar.cancel('standup')
    calendar.cancel('planning')
    await clock.advance(SYNC_MS)
    expect(trayLabels()).toEqual([])
  })

  it('is a label only, greyed out', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR))
    const { ctx } = await started({ calendar })
    expect(ctx.trayItems).toEqual([
      expect.objectContaining({ label: 'Next: Meeting standup at 10:00', enabled: false })
    ])
  })

  it('shares the tray group with "Sign in to Google…": only the sign-in item while signed out', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR, { summary: 'Daily standup' }))
    const { call, trayLabels } = await started({ calendar, signedOut: true })
    expect(trayLabels()).toEqual(['Sign in to Google…'])
    await call(ACCOUNT_CHANNELS.signIn)
    await flush()
    expect(trayLabels()).toEqual(['Next: Daily standup at 10:00'])
  })
})

describe('google-calendar sync: across restarts', () => {
  it('continues from the stored syncToken after a restart', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR))
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.stop()
    calendar.put(event('review', NOW + HOUR))
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
    expect(second.queries()).toEqual([{ singleEvents: 'true', syncToken: 'sync-0-1' }])
    expect(second.trayLabels()).toEqual(['Next: Meeting standup at 10:00'])
    await second.clock.advanceTo(NOW + HOUR - MINUTE)
    expect(second.alerted()).toEqual(['standup', 'review'])
  })

  // An earlier version skipped events with no one else invited, and an incremental sync only
  // returns events that changed, so a skipped event that never changed would stay missing.
  const me = { email: 'me@example.com', self: true, organizer: true, responseStatus: 'accepted' as const }
  /** Stores what a run with `meetingRules` would leave: the sync, but no solo `focus` meeting. */
  const storedByEarlierRules = async (meetingRules: unknown) => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('focus', NOW + HOUR, { attendees: [me] }))
    const secretValues = new Map<string, string>()
    await (await started({ calendar, secretValues })).stop()
    // Before calendars were selected, it stored the primary calendar's sync at the top level.
    const { fullSyncAt, synced } = JSON.parse(secretValues.get('sync')!)
    const earlier = { syncToken: synced[0].syncToken, fullSyncAt, meetings: [], ...(meetingRules === 3 ? { allDay: [] } : {}) }
    secretValues.set('sync', JSON.stringify({ ...(meetingRules === undefined ? {} : { meetingRules }), ...earlier }))
    return { calendar, secretValues }
  }

  it.each([
    ['no meeting rules', undefined],
    ['other meeting rules', 1],
    ['the rules before the agenda', 2],
    ['the rules before calendars were selected', 3]
  ])(
    'lists the window again after a restart when the stored sync has %s',
    async (_, meetingRules) => {
      const { calendar, secretValues } = await storedByEarlierRules(meetingRules)
      const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
      expect(second.queries()).toEqual([expect.objectContaining({ timeMin: expect.any(String) })])
      await second.clock.advanceTo(NOW + HOUR - MINUTE)
      expect(second.alerted()).toEqual(['focus'])
    }
  )

  it('still lists the window again on the next start when that sync failed', async () => {
    const { calendar, secretValues } = await storedByEarlierRules(undefined)
    const stored = secretValues.get('sync')
    calendar.fail({ status: 500 })
    await (await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })).stop()
    expect(secretValues.get('sync')).toBe(stored)
    const third = await started({ calendar, secretValues, clock: fakeClock(NOW + 2 * MINUTE) })
    expect(third.queries()).toEqual([expect.objectContaining({ timeMin: expect.any(String) })])
    await third.clock.advanceTo(NOW + HOUR - MINUTE)
    expect(third.alerted()).toEqual(['focus'])
  })

  it('alerts the last known meetings after a restart while Google cannot be reached', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR))
    const secretValues = new Map<string, string>()
    await (await started({ calendar, secretValues })).stop()
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE), offline: true })
    await second.clock.advanceTo(NOW + HOUR - MINUTE)
    expect(second.alerted()).toEqual(['standup'])
    expect(second.queries()).toEqual([])
  })

  it('forgets meetings that ended while the app was not running', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR))
    calendar.put(event('planning', NOW + 3 * HOUR))
    const secretValues = new Map<string, string>()
    await (await started({ calendar, secretValues })).stop()
    calendar.fail('network')
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + 2 * HOUR) })
    expect(second.trayLabels()).toEqual(['Next: Meeting planning at 12:00'])
    await second.clock.advanceTo(NOW + 3 * HOUR)
    expect(second.alerted()).toEqual(['planning'])
  })

  it('keeps the sync token and the meetings encrypted in the secret store, not in plain storage', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR, { summary: 'Standup' }))
    const { storedValues, secretValues } = await started({ calendar })
    expect(storedValues.has('sync')).toBe(false)
    expect(JSON.parse(secretValues.get('sync')!)).toEqual({
      meetingRules: 6,
      fullSyncAt: NOW,
      calendars: [{ id: PRIMARY_CALENDAR, name: PRIMARY_CALENDAR, primary: true, ticked: true }],
      synced: [
        {
          id: PRIMARY_CALENDAR,
          syncToken: 'sync-0-1',
          meetings: [expect.objectContaining({ id: 'standup', title: 'Standup' })],
          allDay: []
        }
      ]
    })
  })

  it('deletes the meetings an earlier version left in plain storage', async () => {
    const calendar = fakeGoogleCalendar()
    const storedValues = new Map<string, unknown>([['sync', { syncToken: 'old', fullSyncAt: NOW, meetings: [] }]])
    const { queries } = await started({ calendar, storedValues })
    expect(storedValues.has('sync')).toBe(false)
    expect(queries()).toEqual([expect.objectContaining({ timeMin: iso(DAY_START) })])
  })

  it('runs a full sync when what it stored cannot be read or is not understood', async () => {
    const calendar = fakeGoogleCalendar()
    for (const stored of [JSON.stringify({ syncToken: 42 }), 'not json']) {
      const secretValues = new Map([['sync', stored]])
      const { queries } = await started({ calendar, secretValues })
      expect(queries()).toEqual([expect.objectContaining({ timeMin: iso(DAY_START) })])
    }

    const broken = fakeContext()
    const read = vi.mocked(broken.secrets.get).getMockImplementation()!
    vi.mocked(broken.secrets.get).mockImplementation(async (key) =>
      key === 'sync' ? Promise.reject(new Error('Cannot read the secrets')) : read(key)
    )
    const again = await started({ calendar, ctx: broken })
    expect(again.queries()).toEqual([expect.objectContaining({ timeMin: iso(DAY_START) })])
    expect(again.log.error).toHaveBeenCalled()
  })

  it('keeps syncing in memory when the secret store refuses what it syncs', async () => {
    const calendar = fakeGoogleCalendar()
    const ctx = fakeContext()
    const write = vi.mocked(ctx.secrets.set).getMockImplementation()!
    vi.mocked(ctx.secrets.set).mockImplementation(async (key, value) =>
      key === 'sync' ? Promise.reject(new Error('the operating system offers no encryption')) : write(key, value)
    )
    const { clock, queries, log, storedValues } = await started({ calendar, ctx })
    await clock.advance(SYNC_MS)
    expect(queries()[1]).toEqual({ singleEvents: 'true', syncToken: 'sync-0-0' })
    expect(log.error).toHaveBeenCalled()
    expect(storedValues.has('sync')).toBe(false)
  })
})

describe('google-calendar sync: the look-ahead window moves on', () => {
  it('lists the window again once a day, so a meeting set far ahead and never changed still alerts', async () => {
    const calendar = fakeGoogleCalendar()
    const farOff = NOW + 7 * DAY + HOUR // beyond the first window
    calendar.put(event('quarterly', farOff))
    const { clock, queries, trayLabels } = await started({ calendar })
    expect(trayLabels()).toEqual([])
    await clock.advanceTo(NOW + DAY - 1)
    expect(queries().filter((query) => query.timeMin !== undefined)).toHaveLength(1)
    await clock.advanceTo(NOW + DAY + SYNC_MS)
    const full = queries().filter((query) => query.timeMin !== undefined)
    expect(full).toHaveLength(2)
    expect(full[1]!.timeMin).toBe(iso(DAY_START + DAY))
    expect(Date.parse(full[1]!.timeMax!)).toBeGreaterThanOrEqual(NOW + 8 * DAY)
    expect(trayLabels()).toEqual([expect.stringMatching(/^Next: Meeting quarterly at /)])
  })

  it('still applies changes to meetings beyond the window that incremental syncs return', async () => {
    const calendar = fakeGoogleCalendar()
    const { clock, trayLabels } = await started({ calendar })
    calendar.put(event('offsite', NOW + 10 * DAY))
    await clock.advance(SYNC_MS)
    expect(trayLabels()).toEqual(['Next: Meeting offsite at 09:00'])
  })
})

describe('google-calendar sync: signing out', () => {
  it('forgets the meetings, closes the alert and stops syncing', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    calendar.put(event('planning', NOW + HOUR))
    const { ctx, clock, call, secretValues, queries, trayLabels } = await started({ calendar })
    await call(ACCOUNT_CHANNELS.signOut)
    await flush()
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(trayLabels()).toEqual(['Sign in to Google…'])
    expect(secretValues.has('sync')).toBe(false)
    await clock.advance(5 * SYNC_MS)
    expect(queries()).toHaveLength(1)
  })

  it('starts over with a full sync when signing in again', async () => {
    const calendar = fakeGoogleCalendar()
    const { call, queries } = await started({ calendar })
    await call(ACCOUNT_CHANNELS.signOut)
    await call(ACCOUNT_CHANNELS.signIn)
    await flush()
    expect(queries().map((query) => query.syncToken)).toEqual([undefined, undefined])
  })

  it('forgets the stored meetings when it starts signed out', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR))
    const secretValues = new Map<string, string>()
    await (await started({ calendar, secretValues })).stop()
    expect(secretValues.has('sync')).toBe(true)
    const second = await started({ calendar, secretValues, signedOut: true })
    expect(second.trayLabels()).toEqual(['Sign in to Google…'])
    expect(secretValues.has('sync')).toBe(false)
  })

  it('forgets the meetings and stops syncing when Google refuses to refresh the session', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR, { summary: 'Planning' }))
    const { clock, network, resume, secretValues, queries, trayLabels } = await started({ calendar })
    expect(trayLabels()).toEqual(['Next: Planning at 12:00'])
    clock.sleep(2 * HOUR) // the access token expires
    network.refused = true
    await resume()
    expect(trayLabels()).toEqual(['Sign in to Google…'])
    expect(secretValues.has('sync')).toBe(false)
    await clock.advance(5 * SYNC_MS)
    expect(queries()).toHaveLength(1)
  })

  it('drops a sync that finishes after signing out', async () => {
    const calendar = fakeGoogleCalendar()
    const { ctx, clock, call, network, trayLabels } = await started({ calendar })
    calendar.put(event('standup', NOW + SYNC_MS + 30_000))
    let release!: () => void
    network.hold = new Promise((resolve) => (release = resolve))
    await clock.advance(SYNC_MS)
    await call(ACCOUNT_CHANNELS.signOut)
    release()
    await flush()
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    expect(trayLabels()).toEqual(['Sign in to Google…'])
  })
})

describe("google-calendar sync: today's agenda", () => {
  const me = { email: 'me@example.com', self: true }
  const allDay = (date: string, endDate: string) => ({ start: { date }, end: { date: endDate } })
  /** Today's agenda as the Home page reads it. */
  const today = async (call: (channel: string) => unknown) =>
    (await call(AGENDA_CHANNELS.today)) as TodayAgenda

  it("lists today's events from the start of the local day: all-day ones, then timed ones in order", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('planning', NOW + 3 * HOUR, { hangoutLink: undefined }))
    calendar.put(event('early', DAY_START + 8 * HOUR)) // 08:00 local, ended
    calendar.put(event('focus', NOW + HOUR, { attendees: undefined }))
    calendar.put(event('late', DAY_START + 23 * HOUR + 15 * MINUTE)) // 23:15 local
    calendar.put(event('offsite', 0, { summary: 'Offsite', ...allDay('2026-11-03', '2026-11-04') }))
    calendar.put(event('trip', 0, { summary: 'Trip', ...allDay('2026-11-01', '2026-11-05') }))
    const { call } = await started({ calendar })
    expect(await today(call)).toEqual({
      allDay: [
        { id: 'trip', title: 'Trip', organizer: 'Ada Lovelace' },
        { id: 'offsite', title: 'Offsite', organizer: 'Ada Lovelace' }
      ],
      timed: [
        { id: 'early', title: 'Meeting early', organizer: 'Ada Lovelace', start: DAY_START + 8 * HOUR, end: DAY_START + 8 * HOUR + 30 * MINUTE, joinable: true, status: 'finished' },
        { id: 'focus', title: 'Meeting focus', organizer: 'Ada Lovelace', start: NOW + HOUR, end: NOW + HOUR + 30 * MINUTE, joinable: true, status: 'next' },
        { id: 'planning', title: 'Meeting planning', organizer: 'Ada Lovelace', start: NOW + 3 * HOUR, end: NOW + 3 * HOUR + 30 * MINUTE, joinable: false, status: 'later' },
        { id: 'late', title: 'Meeting late', organizer: 'Ada Lovelace', start: DAY_START + 23 * HOUR + 15 * MINUTE, end: DAY_START + 23 * HOUR + 45 * MINUTE, joinable: true, status: 'later' }
      ]
    })
  })

  it('leaves out events of other days, and cancelled and declined ones', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('tomorrow', DAY_START + DAY + 30 * MINUTE)) // 00:30 local tomorrow
    calendar.put(event('yesterday', 0, allDay('2026-11-02', '2026-11-03')))
    calendar.put(event('next-week', 0, allDay('2026-11-04', '2026-11-05')))
    calendar.put(event('declined', NOW + HOUR, { attendees: [{ ...me, responseStatus: 'declined' }] }))
    calendar.put(event('declined-day', 0, { ...allDay('2026-11-03', '2026-11-04'), attendees: [{ ...me, responseStatus: 'declined' }] }))
    calendar.put(event('cancelled', NOW + HOUR))
    calendar.put(event('kept', NOW + 2 * HOUR))
    const { call, clock } = await started({ calendar })
    calendar.cancel('cancelled')
    await clock.advance(SYNC_MS)
    expect(await today(call)).toEqual({ allDay: [], timed: [expect.objectContaining({ id: 'kept' })] })
  })

  it('marks the events under way now, and the next one to start', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW - 10 * MINUTE))
    calendar.put(event('review', NOW + HOUR))
    calendar.put(event('planning', NOW + 2 * HOUR))
    const { call, clock } = await started({ calendar })
    const statuses = async () => (await today(call)).timed.map(({ id, status }) => `${id}:${status}`)
    expect(await statuses()).toEqual(['standup:now', 'review:next', 'planning:later'])
    await clock.advanceTo(NOW + 20 * MINUTE)
    expect(await statuses()).toEqual(['standup:finished', 'review:next', 'planning:later'])
  })

  it("moves on to the next day's events at midnight", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR))
    calendar.put(event('tomorrow', DAY_START + DAY + 9 * HOUR))
    const { call, clock } = await started({ calendar })
    await clock.advanceTo(DAY_START + DAY)
    expect((await today(call)).timed.map(({ id }) => id)).toEqual(['tomorrow'])
  })

  it('keeps alerting as before: a meeting that ended earlier today does not alert', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('early', DAY_START + 8 * HOUR))
    const { alerted, trayLabels } = await started({ calendar })
    expect(alerted()).toEqual([])
    expect(trayLabels()).toEqual([])
  })

  it("shows today's events after a restart while Google cannot be reached, ended ones included", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    calendar.put(event('offsite', 0, allDay('2026-11-03', '2026-11-04')))
    const secretValues = new Map<string, string>()
    await (await started({ calendar, secretValues })).stop()
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + HOUR), offline: true })
    expect(await today(second.call)).toEqual({
      allDay: [expect.objectContaining({ id: 'offsite' })],
      timed: [expect.objectContaining({ id: 'standup', status: 'finished' })]
    })
  })

  it('is empty once signed out', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + HOUR))
    calendar.put(event('offsite', 0, allDay('2026-11-03', '2026-11-04')))
    const { call } = await started({ calendar })
    await call(ACCOUNT_CHANNELS.signOut)
    expect(await today(call)).toEqual({ allDay: [], timed: [] })
  })

  it("Join opens the event's video link and skips its alert", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const { call, ctx, clock, alerted } = await started({ calendar })
    await call(AGENDA_CHANNELS.join, 'standup')
    expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://meet.google.com/standup')
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual([])
  })

  it('Join from the agenda takes a joined meeting out of the open alert', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 30_000))
    calendar.put(event('review', NOW + 30_000))
    const { call, alerted } = await started({ calendar })
    expect(alerted()).toEqual(['standup', 'review'])
    await call(AGENDA_CHANNELS.join, 'standup')
    expect(alerted()).toEqual(['review'])
  })

  it('Join also opens an event that already ended today', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('early', DAY_START + 8 * HOUR))
    const { call, ctx } = await started({ calendar })
    await call(AGENDA_CHANNELS.join, 'early')
    expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://meet.google.com/early')
  })

  it('refuses to join an event of another day, one without a video link, or an unknown id', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('tomorrow', NOW + DAY))
    calendar.put(event('room', NOW + HOUR, { hangoutLink: undefined }))
    const { call, ctx } = await started({ calendar })
    for (const id of ['tomorrow', 'room', 'nope', 42]) {
      await expect(call(AGENDA_CHANNELS.join, id)).rejects.toThrow(
        `Plugin "google-calendar" cannot join ${JSON.stringify(id)}: it is not one of today's events with a video link.`
      )
    }
    expect(ctx.openExternal).not.toHaveBeenCalled()
  })

  it('moves an event that turns all-day to the all-day list, and drops one declined or cancelled later', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('a', NOW + HOUR))
    calendar.put(event('b', NOW + 2 * HOUR))
    calendar.put(event('c', NOW + 3 * HOUR))
    calendar.put(event('trip', 0, allDay('2026-10-30', '2026-11-10')))
    calendar.put(event('yesterday', 0, allDay('2026-11-02', '2026-11-03')))
    const { call, clock, alerted } = await started({ calendar })
    calendar.put(event('a', 0, allDay('2026-11-03', '2026-11-04')))
    calendar.put(event('b', NOW + 2 * HOUR, { attendees: [{ ...me, responseStatus: 'declined' }] }))
    calendar.cancel('c')
    await clock.advance(SYNC_MS)
    const agenda = await today(call)
    expect(agenda.allDay.map((entry) => entry.id)).toEqual(['trip', 'a'])
    expect(agenda.timed).toEqual([])
    await clock.advanceTo(NOW + HOUR - 30_000)
    expect(alerted()).toEqual([])
  })

  it('keeps to the local day: leaves out 00:30 tomorrow, keeps one that crossed midnight into today', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('tomorrow', DAY_START + DAY + 30 * MINUTE))
    calendar.put(event('across', DAY_START - 30 * MINUTE, { end: { dateTime: iso(DAY_START + 30 * MINUTE) } }))
    calendar.put(event('yesterday', DAY_START - 2 * HOUR))
    const { call } = await started({ calendar })
    expect((await today(call)).timed.map((entry) => `${entry.id}:${entry.status}`)).toEqual(['across:finished'])
  })

  it('remembers a Join from the agenda across a restart', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const storedValues = new Map<string, unknown>()
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, storedValues, secretValues })
    await first.call(AGENDA_CHANNELS.join, 'standup')
    await flush()
    await first.stop()
    const second = await started({ calendar, storedValues, secretValues, clock: fakeClock(NOW + 9 * MINUTE + 30_000) })
    expect(second.alerted()).toEqual([])
    expect(second.ctx.alerts.open).not.toHaveBeenCalled()
  })

  it('still alerts an event it refused to join for want of a video link', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('room', NOW + 10 * MINUTE, { hangoutLink: undefined }))
    const { call, clock, alerted } = await started({ calendar })
    await expect(call(AGENDA_CHANNELS.join, 'room')).rejects.toThrow()
    await clock.advanceTo(NOW + 9 * MINUTE + 30_000)
    expect(alerted()).toEqual(['room'])
  })

  it('still alerts an event whose link could not be opened', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const clock = fakeClock(NOW)
    const ctx = fakeContext(undefined, undefined, false, clock)
    ctx.openExternal.mockRejectedValue(new Error('no browser'))
    const { call, alerted } = await started({ calendar, ctx, clock })
    await expect(call(AGENDA_CHANNELS.join, 'standup')).rejects.toThrow('no browser')
    await clock.advanceTo(NOW + 9 * MINUTE + 30_000)
    expect(alerted()).toEqual(['standup'])
  })

  it('counts a 25-hour day (the end of summer time) and marks every event at the next start as next', () => {
    const noon = Date.UTC(2026, 9, 25, 11, 0) // 12:00 in Madrid, the day summer time ends
    const meeting = (id: string, start: number) => ({ id, title: id, organizer: '', start, end: start + 30 * MINUTE })
    const early = meeting('early', Date.UTC(2026, 9, 24, 22, 30)) // 00:30, summer time
    const late = meeting('late', Date.UTC(2026, 9, 25, 22, 30)) // 23:30
    const after = meeting('after', Date.UTC(2026, 9, 25, 23, 30)) // 00:30 the next day
    expect([early, late, after].filter((entry) => isToday(entry, noon)).map((entry) => entry.id)).toEqual(['early', 'late'])
    const agenda = todayAgenda([meeting('x', noon + HOUR), meeting('y', noon + HOUR), meeting('z', noon + 2 * HOUR)], [], noon)
    expect(agenda.timed.map((entry) => entry.status)).toEqual(['next', 'next', 'later'])
    const day = { id: 'd', title: '', organizer: '', date: '2026-10-25', endDate: '2026-10-26' }
    expect(isAllDayToday(day, Date.UTC(2026, 9, 25, 22, 59))).toBe(true)
    expect(isAllDayToday(day, Date.UTC(2026, 9, 25, 23, 0))).toBe(false)
  })
})

describe("google-calendar sync: tomorrow's agenda", () => {
  const allDay = (date: string, endDate: string) => ({ start: { date }, end: { date: endDate } })
  const tomorrow = async (call: (channel: string) => unknown) =>
    (await call(AGENDA_CHANNELS.tomorrow)) as TodayAgenda

  it("lists tomorrow's events from local midnight to midnight: all-day ones, then timed ones in order, none Next", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('today', NOW + HOUR))
    calendar.put(event('retro', DAY_START + DAY + 16 * HOUR, { hangoutLink: undefined })) // 16:00 tomorrow
    calendar.put(event('daily', DAY_START + DAY + 10 * HOUR)) // 10:00 tomorrow
    calendar.put(event('night', DAY_START + DAY - 15 * MINUTE)) // 23:45 today → 00:15 tomorrow
    calendar.put(event('after', DAY_START + 2 * DAY + 30 * MINUTE)) // 00:30 the day after
    calendar.put(event('trip', 0, { summary: 'Trip', ...allDay('2026-11-04', '2026-11-06') }))
    calendar.put(event('offsite', 0, { summary: 'Offsite', ...allDay('2026-11-03', '2026-11-04') }))
    const { call } = await started({ calendar })
    expect(await tomorrow(call)).toEqual({
      allDay: [{ id: 'trip', title: 'Trip', organizer: 'Ada Lovelace' }],
      timed: [
        { id: 'night', title: 'Meeting night', organizer: 'Ada Lovelace', start: DAY_START + DAY - 15 * MINUTE, end: DAY_START + DAY + 15 * MINUTE, joinable: true, status: 'later' },
        { id: 'daily', title: 'Meeting daily', organizer: 'Ada Lovelace', start: DAY_START + DAY + 10 * HOUR, end: DAY_START + DAY + 10 * HOUR + 30 * MINUTE, joinable: true, status: 'later' },
        { id: 'retro', title: 'Meeting retro', organizer: 'Ada Lovelace', start: DAY_START + DAY + 16 * HOUR, end: DAY_START + DAY + 16 * HOUR + 30 * MINUTE, joinable: false, status: 'later' }
      ]
    })
    // Today's agenda is unchanged: 'night' overlaps both days.
    expect(((await call(AGENDA_CHANNELS.today)) as TodayAgenda).timed.map((entry) => `${entry.id}:${entry.status}`)).toEqual([
      'today:next',
      'night:later'
    ])
  })

  it("marks Google's special events as special, today and tomorrow; regular events carry no mark", async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    // Out of office from 18:00 today to 09:30 tomorrow, as Google returns a timed one.
    calendar.put(
      event('ooo', DAY_START + 18 * HOUR, {
        summary: 'Out of office',
        eventType: 'outOfOffice',
        attendees: undefined,
        end: { dateTime: iso(DAY_START + DAY + 9 * HOUR + 30 * MINUTE) }
      })
    )
    calendar.put(event('home', 0, { summary: 'Home', eventType: 'workingLocation', ...allDay('2026-11-03', '2026-11-05') }))
    const { call } = await started({ calendar })
    const marks = (agenda: TodayAgenda) => [
      ...agenda.allDay.map((entry) => `${entry.id}:${entry.special ?? '-'}`),
      ...agenda.timed.map((entry) => `${entry.id}:${entry.special ?? '-'}`)
    ]
    expect(marks((await call(AGENDA_CHANNELS.today)) as TodayAgenda)).toEqual(['home:true', 'standup:-', 'ooo:true'])
    expect(marks(await tomorrow(call))).toEqual(['home:true', 'ooo:true'])
  })

  it("takes tomorrow's events out of the ones it is given", async () => {
    const meeting = (id: string, start: number) => ({ id, title: id, organizer: '', start, end: start + 30 * MINUTE })
    const agenda = tomorrowAgenda([meeting('today', NOW + HOUR), meeting('tomorrow', DAY_START + DAY + 9 * HOUR)], [], NOW)
    expect(agenda.timed.map((entry) => entry.id)).toEqual(['tomorrow'])
  })

  it('counts tomorrow by the calendar across the end of summer time (a 25-hour day)', () => {
    const evening = Date.UTC(2026, 9, 24, 20, 0) // 22:00 in Madrid, the day before summer time ends
    const meeting = (id: string, start: number) => ({ id, title: id, organizer: '', start, end: start + 30 * MINUTE })
    const late = meeting('late', Date.UTC(2026, 9, 25, 22, 30)) // 23:30 on the 25-hour day
    const after = meeting('after', Date.UTC(2026, 9, 25, 23, 30)) // 00:30 the day after
    expect(tomorrowAgenda([late, after], [], evening).timed.map((entry) => entry.id)).toEqual(['late'])
  })
})

describe('google-calendar sync: the selected calendars', () => {
  const WORK = 'me@work.example'
  const query = (url: URL) => Object.fromEntries(url.searchParams)
  const today = async (call: (channel: string) => unknown) => (await call(AGENDA_CHANNELS.today)) as TodayAgenda
  const choices = async (call: (channel: string) => unknown) =>
    (await call(CALENDAR_CHANNELS.calendars)) as CalendarChoice[]
  /** A meeting as the work calendar has it: its own attendee is the work account. */
  const workEvent = (id: string, start: number, responseStatus: 'accepted' | 'declined' = 'accepted') =>
    event(id, start, {
      attendees: [
        { email: WORK, self: true, responseStatus },
        { email: 'ada@example.com', organizer: true, responseStatus: 'accepted' }
      ]
    })
  /** The account: the primary calendar, a ticked work one, an unticked one and a free/busy one. */
  const account = () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const work = calendar.addCalendar({ id: WORK, summary: WORK, summaryOverride: 'Work' })
    work.put(workEvent('review', NOW + 10 * MINUTE))
    const birthdays = calendar.addCalendar({ id: 'birthdays', summary: 'Birthdays', selected: false })
    birthdays.put(event('party', NOW + 10 * MINUTE))
    calendar.addCalendar({ id: 'busy', summary: 'Busy', accessRole: 'freeBusyReader' })
    return { calendar, work, birthdays }
  }

  it('alerts and lists today the events of every calendar ticked in Google Calendar', async () => {
    const { calendar, work, birthdays } = account()
    const { call, clock, alerted } = await started({ calendar })
    expect(calendar.listRequests.map(query)).toEqual([
      { minAccessRole: 'reader' },
      { minAccessRole: 'reader', pageToken: '2' }
    ])
    expect(work.requests.map(query)).toEqual([
      { singleEvents: 'true', timeMin: iso(DAY_START), timeMax: iso(NOW + 7 * DAY) }
    ])
    expect(birthdays.requests).toEqual([])
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'review'])
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup', 'review'])
  })

  it('syncs each calendar from its own sync token', async () => {
    const { calendar, work } = account()
    const { call, clock } = await started({ calendar })
    work.put(workEvent('retro', NOW + HOUR))
    await clock.advance(SYNC_MS)
    expect(work.requests.map(query).at(-1)).toEqual({ singleEvents: 'true', syncToken: 'sync-0-1' })
    expect(calendar.listRequests).toHaveLength(2)
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'review', 'retro'])
  })

  it('shows and alerts an event in two selected calendars once', async () => {
    const { calendar } = account()
    calendar.put(event('review', NOW + 10 * MINUTE))
    const { call, clock, alerted } = await started({ calendar })
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'review'])
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup', 'review'])
  })

  it('hides a work meeting declined from the work account, also when declined later', async () => {
    const { calendar, work } = account()
    work.put(workEvent('offsite', NOW + 2 * HOUR, 'declined'))
    const { call, clock, alerted } = await started({ calendar })
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'review'])
    work.put(workEvent('review', NOW + 10 * MINUTE, 'declined'))
    await clock.advance(SYNC_MS)
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup'])
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup'])
  })

  it('lists the calendars for Settings from Google: the primary first, the ticked ones selected', async () => {
    const { calendar } = account()
    const { call } = await started({ calendar })
    calendar.addCalendar({ id: 'family', summary: 'Family', selected: false })
    expect(await choices(call)).toEqual([
      { id: PRIMARY_CALENDAR, name: PRIMARY_CALENDAR, primary: true, selected: true },
      { id: 'birthdays', name: 'Birthdays', primary: false, selected: false },
      { id: 'family', name: 'Family', primary: false, selected: false },
      { id: WORK, name: 'Work', primary: false, selected: true }
    ])
  })

  it('follows the ticks in Google Calendar until a calendar is selected here', async () => {
    const { calendar } = account()
    const { call } = await started({ calendar })
    calendar.updateCalendar(WORK, { selected: false })
    calendar.updateCalendar('birthdays', { selected: true })
    await choices(call)
    await flush()
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'party'])
  })

  it('alerts and lists the selected calendars only, at once and after a restart', async () => {
    const { calendar } = account()
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.call(CALENDAR_CHANNELS.select, [PRIMARY_CALENDAR, 'birthdays'])
    expect((await today(first.call)).timed.map((entry) => entry.id)).toEqual(['standup', 'party'])
    await first.stop()

    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE), offline: true })
    expect((await choices(second.call)).filter((entry) => entry.selected).map((entry) => entry.id)).toEqual([
      PRIMARY_CALENDAR,
      'birthdays'
    ])
    await second.clock.advanceTo(NOW + 9 * MINUTE)
    expect(second.alerted()).toEqual(['standup', 'party'])
  })

  it('stops alerting the events of a calendar as soon as it is no longer selected', async () => {
    const { calendar } = account()
    const { call, clock, alerted } = await started({ calendar, clock: fakeClock(NOW + 9 * MINUTE) })
    expect(alerted()).toEqual(['standup', 'review'])
    await call(CALENDAR_CHANNELS.select, [WORK])
    expect(alerted()).toEqual(['review'])
    await call(CALENDAR_CHANNELS.select, [])
    expect(alerted()).toEqual([])
    await clock.advance(SYNC_MS)
    expect((await today(call)).timed).toEqual([])
  })

  it('refuses a selection that is not a list of the account\'s calendars, and keeps the current one', async () => {
    const { calendar } = account()
    const { call } = await started({ calendar })
    await expect(call(CALENDAR_CHANNELS.select, ['busy'])).rejects.toThrow(
      'Plugin "google-calendar" cannot select "busy": it is not one of the account\'s calendars.'
    )
    await expect(call(CALENDAR_CHANNELS.select, WORK)).rejects.toThrow(
      `Plugin "google-calendar" cannot select ${JSON.stringify(WORK)}: the selection must be a list of calendar ids.`
    )
    expect((await choices(call)).filter((entry) => entry.selected).map((entry) => entry.id)).toEqual([
      PRIMARY_CALENDAR,
      WORK
    ])
  })

  it('forgets the selection when signing out', async () => {
    const { calendar } = account()
    const { call } = await started({ calendar })
    await call(CALENDAR_CHANNELS.select, ['birthdays'])
    await call(ACCOUNT_CHANNELS.signOut)
    expect(await choices(call)).toEqual([])
    await call(ACCOUNT_CHANNELS.signIn)
    await flush()
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'review'])
  })

  it('keeps syncing the other calendars when one fails, and tries that one again on the next tick', async () => {
    const { calendar, work } = account()
    work.fail({ status: 403, body: { error: { code: 403, message: 'Forbidden' } } })
    const { call, clock, log } = await started({ calendar })
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup'])
    expect(log.error).toHaveBeenCalledWith(
      '[google-calendar] cannot sync the calendar "Work"',
      expect.objectContaining({ message: 'Google Calendar answered HTTP 403: Forbidden' })
    )
    await clock.advance(SYNC_MS)
    expect((await today(call)).timed.map((entry) => entry.id)).toEqual(['standup', 'review'])
  })
})

describe('google-calendar sync: a selection made before the first sync after the upgrade', () => {
  /** A sync stored before calendars were selected: the primary calendar only. */
  const legacy = () =>
    new Map([['sync', JSON.stringify({ meetingRules: 3, syncToken: 'old', fullSyncAt: NOW - HOUR, meetings: [], allDay: [] })]])

  it('keeps alerting the primary calendar once Google can be reached', async () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    const { call, clock, network, alerted } = await started({ calendar, secretValues: legacy(), offline: true })
    await Promise.resolve(call(CALENDAR_CHANNELS.select, [])).catch(() => undefined)
    await Promise.resolve(call(CALENDAR_CHANNELS.select, ['primary'])).catch(() => undefined)
    network.offline = false
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup'])
  })

  it('offers no calendars to select until Google lists them', async () => {
    const { call } = await started({ secretValues: legacy(), offline: true })
    expect(await call(CALENDAR_CHANNELS.calendars)).toEqual([])
    for (const ids of [['primary'], []]) {
      await expect(call(CALENDAR_CHANNELS.select, ids)).rejects.toThrow(
        'Plugin "google-calendar" cannot select calendars: Google has not listed the account\'s calendars yet.'
      )
    }
  })
})

describe("google-calendar sync: Google's special events (out of office, working location, focus time)", () => {
  /** Standup, plus an out-of-office, a focus time and an all-day working location today. */
  const account = () => {
    const calendar = fakeGoogleCalendar()
    calendar.put(event('standup', NOW + 10 * MINUTE))
    calendar.put(event('ooo', NOW + 10 * MINUTE, { summary: 'Out of office', eventType: 'outOfOffice', attendees: undefined }))
    calendar.put(event('focus', NOW + HOUR, { summary: 'Focus time', eventType: 'focusTime', attendees: undefined }))
    calendar.put(
      event('home', 0, {
        summary: 'Home',
        eventType: 'workingLocation',
        start: { date: '2026-11-03' },
        end: { date: '2026-11-04' }
      })
    )
    return calendar
  }
  const ids = async (call: (channel: string) => unknown) => {
    const { timed, allDay } = (await call(AGENDA_CHANNELS.today)) as TodayAgenda
    return { timed: timed.map((entry) => entry.id), allDay: allDay.map((entry) => entry.id) }
  }

  it('shows them in the agenda but does not alert them, by default', async () => {
    const { call, clock, alerted } = await started({ calendar: account() })
    expect(await call(CALENDAR_CHANNELS.specialEvents)).toBe('agenda')
    expect(await ids(call)).toEqual({ timed: ['standup', 'ooo', 'focus'], allDay: ['home'] })
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup'])
  })

  it('never marks them as Next: Next is the next regular event', async () => {
    const statuses = async (call: (channel: string) => unknown) =>
      ((await call(AGENDA_CHANNELS.today)) as TodayAgenda).timed.map(({ id, status }) => [id, status])
    const same = await started({ calendar: account() })
    expect(await statuses(same.call)).toEqual([
      ['standup', 'next'],
      ['ooo', 'later'],
      ['focus', 'later']
    ])

    const calendar = fakeGoogleCalendar()
    calendar.put(event('focus', NOW + 10 * MINUTE, { summary: 'Focus time', eventType: 'focusTime', attendees: undefined }))
    calendar.put(event('review', NOW + HOUR))
    const earlier = await started({ calendar })
    expect(await statuses(earlier.call)).toEqual([
      ['focus', 'later'],
      ['review', 'next']
    ])

    const onlySpecial = fakeGoogleCalendar()
    onlySpecial.put(event('ooo', NOW + 10 * MINUTE, { summary: 'Out of office', eventType: 'outOfOffice', attendees: undefined }))
    expect(await statuses((await started({ calendar: onlySpecial })).call)).toEqual([['ooo', 'later']])
  })

  it('alerts them too when set to "alert", at once', async () => {
    const { call, clock, alerted } = await started({ calendar: account(), clock: fakeClock(NOW + 9 * MINUTE) })
    expect(alerted()).toEqual(['standup'])
    await call(CALENDAR_CHANNELS.setSpecialEvents, 'alert')
    expect(alerted()).toEqual(['standup', 'ooo'])
    await clock.advanceTo(NOW + HOUR - MINUTE)
    expect(alerted()).toContain('focus')
  })

  it('hides them from the agenda and alerts when set to "hide", at once', async () => {
    const { call, clock, alerted } = await started({ calendar: account() })
    await call(CALENDAR_CHANNELS.setSpecialEvents, 'hide')
    expect(await ids(call)).toEqual({ timed: ['standup'], allDay: [] })
    await call(CALENDAR_CHANNELS.setSpecialEvents, 'agenda')
    expect(await ids(call)).toEqual({ timed: ['standup', 'ooo', 'focus'], allDay: ['home'] })
    await clock.advanceTo(NOW + 9 * MINUTE)
    expect(alerted()).toEqual(['standup'])
  })

  it('keeps the setting across restarts and sign-out', async () => {
    const calendar = account()
    const storedValues = new Map<string, unknown>()
    const first = await started({ calendar, storedValues })
    await first.call(CALENDAR_CHANNELS.setSpecialEvents, 'hide')
    await first.call(ACCOUNT_CHANNELS.signOut)
    await first.stop()
    const second = await started({ calendar, storedValues })
    expect(await second.call(CALENDAR_CHANNELS.specialEvents)).toBe('hide')
    expect(await ids(second.call)).toEqual({ timed: ['standup'], allDay: [] })
  })

  it('refuses any other value, and keeps the current one', async () => {
    const { call } = await started({ calendar: account() })
    await expect(call(CALENDAR_CHANNELS.setSpecialEvents, 'never')).rejects.toThrow(
      'Plugin "google-calendar" cannot set special events to "never": it must be "hide", "agenda" or "alert".'
    )
    expect(await call(CALENDAR_CHANNELS.specialEvents)).toBe('agenda')
  })

  it('lists the window again after a sync stored before special events were told apart', async () => {
    const calendar = account()
    const secretValues = new Map<string, string>()
    const first = await started({ calendar, secretValues })
    await first.stop()
    const stored = JSON.parse(secretValues.get('sync')!)
    secretValues.set('sync', JSON.stringify({ ...stored, meetingRules: 4 }))
    const second = await started({ calendar, secretValues, clock: fakeClock(NOW + MINUTE) })
    const relists = second.queries().filter((query) => 'timeMin' in query && !('pageToken' in query))
    expect(relists).toHaveLength(1)
  })
})

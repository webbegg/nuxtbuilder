import { vi } from 'vitest'
import { EVENTS_URL } from './sync'

// Fakes shared by the plugin's main-module tests.

/** A fake plain storage, kept in `values` so a second plugin instance can share it. */
export function fakeStorage(values = new Map<string, unknown>()) {
  return {
    values,
    get: vi.fn(async (key: string) => structuredClone(values.get(key))),
    set: vi.fn(async (key: string, value: unknown) => void values.set(key, structuredClone(value))),
    delete: vi.fn(async (key: string) => void values.delete(key))
  }
}

/** A fake secret store, kept in `values` so a second plugin instance can share it. */
export function fakeSecrets(values = new Map<string, string>()) {
  return {
    values,
    get: vi.fn(async (key: string) => values.get(key)),
    set: vi.fn(async (key: string, value: string) => void values.set(key, value)),
    delete: vi.fn(async (key: string) => void values.delete(key))
  }
}

/** Lets pending promise callbacks (such as storage writes) run. */
export const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

/**
 * A fake clock. `now` is the wall clock; timers run on a separate monotonic clock, like
 * Node's: `advance` lets time pass while awake (both clocks move, due timers fire in
 * order), `sleep` moves only the wall clock (timers do not run during sleep), and
 * `setWall` changes the wall clock as a user or NTP would. `clockChanged` reports a
 * clock or time zone change to whoever watches the clock.
 */
export function fakeClock(start: number) {
  let wall = start
  let monotonic = 0
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  const watchers = new Set<() => void>()
  const nextTimer = (until: number) =>
    [...timers.entries()]
      .filter(([, timer]) => timer.at <= until)
      .sort(([, a], [, b]) => a.at - b.at)[0]
  return {
    now: () => wall,
    timers: {
      setTimeout: (fn: () => void, ms: number) => {
        // Node fires a longer delay after 1 ms instead, which would spin.
        if (ms > 2 ** 31 - 1) throw new Error(`setTimeout delay too long: ${ms}`)
        const id = nextId++
        timers.set(id, { at: monotonic + Math.max(0, ms), fn })
        return id
      },
      clearTimeout: (id: unknown) => void timers.delete(id as number)
    },
    watchClock: (listener: () => void) => {
      watchers.add(listener)
      return () => void watchers.delete(listener)
    },
    async advance(ms: number) {
      const until = monotonic + ms
      for (let entry = nextTimer(until); entry; entry = nextTimer(until)) {
        const [id, timer] = entry
        wall += timer.at - monotonic
        monotonic = timer.at
        timers.delete(id)
        timer.fn()
        await flush()
      }
      wall += until - monotonic
      monotonic = until
      await flush()
    },
    /** Advances until the wall clock reads `at`. */
    async advanceTo(at: number) {
      await this.advance(at - wall)
    },
    sleep(ms: number) {
      wall += ms
    },
    setWall(at: number) {
      wall = at
    },
    async clockChanged() {
      for (const watcher of [...watchers]) watcher()
      await flush()
    },
    pendingTimers: () => timers.size,
    watching: () => watchers.size
  }
}

export type FakeClock = ReturnType<typeof fakeClock>

/** An event as Google Calendar API v3 returns it (only the fields the plugin reads). */
export interface GoogleEvent {
  id: string
  status?: 'confirmed' | 'tentative' | 'cancelled'
  summary?: string
  start?: { dateTime?: string; date?: string; timeZone?: string }
  end?: { dateTime?: string; date?: string; timeZone?: string }
  organizer?: { email?: string; displayName?: string; self?: boolean }
  attendees?: Array<{
    email?: string
    displayName?: string
    self?: boolean
    organizer?: boolean
    resource?: boolean
    responseStatus?: 'needsAction' | 'declined' | 'tentative' | 'accepted'
  }>
  attendeesOmitted?: boolean
  hangoutLink?: string
  conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> }
}

/**
 * What the fake answers a request with instead of its own answer: a network failure or an
 * HTTP status; `pass` lets that request through as usual.
 */
export type CalendarFailure = 'pass' | 'network' | { status: number; body?: unknown }

/**
 * A fake Google Calendar API v3 `events.list` on the primary calendar, following Google's
 * sync rules: a list without `syncToken` returns the events (not cancelled ones) whose end is
 * after `timeMin` and whose start is before `timeMax`; results come `pageSize` at a time with a
 * `nextPageToken`, and the last page carries a `nextSyncToken`. A list with `syncToken` returns
 * every event changed since that token, cancelled ones included and whatever their time, and
 * refuses `timeMin`/`timeMax` with 400. `invalidateSyncTokens` makes every token issued so far
 * answer 410 GONE. Only `Bearer <accessToken>` is accepted.
 */
export function fakeGoogleCalendar({ pageSize = 2, accessToken = 'access-1' } = {}) {
  let version = 0
  let epoch = 0
  const events = new Map<string, { event: GoogleEvent; version: number }>()
  const pages = new Map<string, { items: GoogleEvent[]; syncToken: string }>()
  const failures: CalendarFailure[] = []
  const requests: URL[] = []
  let accepted = accessToken

  const timeOf = (time: GoogleEvent['start']): number =>
    Date.parse(time?.dateTime ?? `${time?.date}T00:00:00Z`)

  const page = (items: GoogleEvent[], syncToken: string) => {
    if (items.length <= pageSize) return { kind: 'calendar#events', items, nextSyncToken: syncToken }
    const nextPageToken = `page-${pages.size + 1}`
    pages.set(nextPageToken, { items: items.slice(pageSize), syncToken })
    return { kind: 'calendar#events', items: items.slice(0, pageSize), nextPageToken }
  }

  const list = (url: URL): { status: number; body: unknown } => {
    const params = url.searchParams
    const pageToken = params.get('pageToken')
    if (pageToken !== null) {
      const rest = pages.get(pageToken)
      if (!rest) return { status: 400, body: { error: { code: 400, message: 'Invalid page token' } } }
      return { status: 200, body: page(rest.items, rest.syncToken) }
    }
    const syncToken = `sync-${epoch}-${version}`
    const since = params.get('syncToken')
    if (since !== null) {
      if (params.has('timeMin') || params.has('timeMax')) {
        return { status: 400, body: { error: { code: 400, message: 'timeMin and timeMax cannot be used with syncToken' } } }
      }
      const [, tokenEpoch, tokenVersion] = since.split('-')
      if (Number(tokenEpoch) !== epoch) {
        return { status: 410, body: { error: { code: 410, message: 'Sync token is no longer valid, a full sync is required.' } } }
      }
      const changed = [...events.values()].filter((entry) => entry.version > Number(tokenVersion))
      return { status: 200, body: page(changed.map((entry) => entry.event), syncToken) }
    }
    const timeMin = Date.parse(params.get('timeMin') ?? '')
    const timeMax = Date.parse(params.get('timeMax') ?? '')
    const items = [...events.values()]
      .map((entry) => entry.event)
      .filter((event) => event.status !== 'cancelled')
      .filter((event) => !(timeOf(event.end) <= timeMin) && !(timeOf(event.start) >= timeMax))
    return { status: 200, body: page(items, syncToken) }
  }

  return {
    requests,
    /** Adds or changes an event. */
    put(event: GoogleEvent) {
      version++
      events.set(event.id, { event, version })
    },
    /** Cancels (deletes) an event: incremental syncs return it with `status: cancelled` only. */
    cancel(id: string) {
      version++
      events.set(id, { event: { id, status: 'cancelled' }, version })
    },
    invalidateSyncTokens() {
      epoch++
    },
    /** From now on accepts only `token`, as when Google revokes an access token before it expires. */
    acceptOnly(token: string) {
      accepted = token
    },
    /** Answers the next calendar requests with `failures`, one each, in order. */
    fail(...next: CalendarFailure[]) {
      failures.push(...next)
    },
    /** Answers one request; `undefined` when `url` is not the events list. */
    respond(url: URL, headers: Headers): { status: number; body: unknown } | 'network' | undefined {
      if (`${url.origin}${url.pathname}` !== EVENTS_URL) return undefined
      requests.push(url)
      const failure = failures.shift()
      if (failure === 'network') return 'network'
      if (failure !== undefined && failure !== 'pass') return { body: {}, ...failure }
      if (headers.get('authorization') !== `Bearer ${accepted}`) {
        return { status: 401, body: { error: { code: 401, message: 'Invalid Credentials' } } }
      }
      return list(url)
    }
  }
}

export type FakeGoogleCalendar = ReturnType<typeof fakeGoogleCalendar>

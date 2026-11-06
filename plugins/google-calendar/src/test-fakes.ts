import { CALENDAR_API, CALENDAR_LIST_URL } from './sync'

// Fakes shared by the plugin's main-module tests.

/** Lets pending promise callbacks (such as storage writes) run. */
export const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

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
  eventType?: 'default' | 'outOfOffice' | 'workingLocation' | 'focusTime' | 'birthday' | 'fromGmail'
  hangoutLink?: string
  conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string; label?: string }> }
  description?: string
  location?: string
  htmlLink?: string
  colorId?: string
}

/**
 * What the fake answers a request with instead of its own answer: a network failure or an
 * HTTP status; `pass` lets that request through as usual.
 */
export type CalendarFailure = 'pass' | 'network' | { status: number; body?: unknown }

/** One of the account's calendars, as Google's `calendarList` lists it. */
export interface GoogleCalendarEntry {
  id: string
  summary?: string
  summaryOverride?: string
  primary?: boolean
  /** Ticked in Google Calendar (its content shows there). */
  selected?: boolean
  accessRole?: 'freeBusyReader' | 'reader' | 'writer' | 'owner'
  /** The calendar's color in Google Calendar, as `#rrggbb`. */
  backgroundColor?: string
}

/** The signed-in account's primary calendar in the fake. */
export const PRIMARY_CALENDAR = 'me@example.com'

const ACCESS_ROLES = ['freeBusyReader', 'reader', 'writer', 'owner']

/**
 * One calendar's `events.list`, following Google's sync rules: a list without `syncToken`
 * returns the events (not cancelled ones) whose end is after `timeMin` and whose start is before
 * `timeMax`; results come `pageSize` at a time with a `nextPageToken`, and the last page carries
 * a `nextSyncToken`. A list with `syncToken` returns every event changed since that token,
 * cancelled ones included and whatever their time, and refuses `timeMin`/`timeMax` with 400.
 * `invalidateSyncTokens` makes every token issued so far answer 410 GONE.
 */
function fakeCalendarEvents(pageSize: number) {
  let version = 0
  let epoch = 0
  const events = new Map<string, { event: GoogleEvent; version: number }>()
  const pages = new Map<string, { items: GoogleEvent[]; syncToken: string }>()
  const failures: CalendarFailure[] = []
  const requests: URL[] = []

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
    /** This calendar's events requests, in order. */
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
    /** Answers this calendar's next events requests with `failures`, one each, in order. */
    fail(...next: CalendarFailure[]) {
      failures.push(...next)
    },
    /** Answers one events request, `authorized` or not. */
    respond(url: URL, authorized: boolean): { status: number; body: unknown } | 'network' {
      requests.push(url)
      const failure = failures.shift()
      if (failure === 'network') return 'network'
      if (failure !== undefined && failure !== 'pass') return { body: {}, ...failure }
      if (!authorized) return { status: 401, body: { error: { code: 401, message: 'Invalid Credentials' } } }
      return list(url)
    }
  }
}

/**
 * A fake Google Calendar API v3: the account's `calendarList` (`minAccessRole` honoured, paged
 * `pageSize` at a time) and each calendar's `events.list` (see `fakeCalendarEvents`). The primary
 * calendar, `PRIMARY_CALENDAR`, is ticked; `put`, `cancel`, `invalidateSyncTokens`, `fail` and
 * `requests` are its own, and `addCalendar` adds another one. Only `Bearer <accessToken>` is
 * accepted.
 */
export function fakeGoogleCalendar({ pageSize = 2, accessToken = 'access-1' } = {}) {
  const entries: GoogleCalendarEntry[] = [
    { id: PRIMARY_CALENDAR, summary: PRIMARY_CALENDAR, primary: true, selected: true, accessRole: 'owner' }
  ]
  const calendars = new Map([[PRIMARY_CALENDAR, fakeCalendarEvents(pageSize)]])
  const primary = calendars.get(PRIMARY_CALENDAR)!
  const listFailures: CalendarFailure[] = []
  const listRequests: URL[] = []
  let accepted = accessToken

  const unauthorized = { status: 401, body: { error: { code: 401, message: 'Invalid Credentials' } } }

  const calendarList = (url: URL, authorized: boolean): { status: number; body: unknown } | 'network' => {
    listRequests.push(url)
    const failure = listFailures.shift()
    if (failure === 'network') return 'network'
    if (failure !== undefined && failure !== 'pass') return { body: {}, ...failure }
    if (!authorized) return unauthorized
    const minRole = ACCESS_ROLES.indexOf(url.searchParams.get('minAccessRole') ?? 'freeBusyReader')
    const items = entries.filter((entry) => ACCESS_ROLES.indexOf(entry.accessRole ?? 'reader') >= minRole)
    const from = Number(url.searchParams.get('pageToken') ?? 0)
    const next = from + pageSize
    return {
      status: 200,
      body: {
        kind: 'calendar#calendarList',
        items: items.slice(from, next),
        ...(next < items.length ? { nextPageToken: String(next) } : { nextSyncToken: 'calendars-sync' })
      }
    }
  }

  return {
    ...primary,
    /** The calendar list's requests, in order. */
    listRequests,
    /** Adds a calendar to the account (ticked, readable, unless `entry` says otherwise). */
    addCalendar(entry: GoogleCalendarEntry) {
      entries.push({ selected: true, accessRole: 'reader', ...entry })
      const events = fakeCalendarEvents(pageSize)
      calendars.set(entry.id, events)
      return events
    },
    /** Takes a calendar off the account's list (unsubscribed); its events then answer 404. */
    removeCalendar(id: string) {
      entries.splice(entries.findIndex((entry) => entry.id === id), 1)
      calendars.delete(id)
    },
    /** Changes a calendar's list entry, such as whether it is ticked. */
    updateCalendar(id: string, change: Partial<GoogleCalendarEntry>) {
      Object.assign(entries.find((entry) => entry.id === id)!, change)
    },
    /** Answers the next calendar list requests with `failures`, one each, in order. */
    failList(...next: CalendarFailure[]) {
      listFailures.push(...next)
    },
    /** From now on accepts only `token`, as when Google revokes an access token before it expires. */
    acceptOnly(token: string) {
      accepted = token
    },
    /** Answers one request; `undefined` when `url` is not the Calendar API. */
    respond(url: URL, headers: Headers): { status: number; body: unknown } | 'network' | undefined {
      const authorized = headers.get('authorization') === `Bearer ${accepted}`
      const path = `${url.origin}${url.pathname}`
      if (path === CALENDAR_LIST_URL) return calendarList(url, authorized)
      if (!path.startsWith(`${CALENDAR_API}/calendars/`) || !path.endsWith('/events')) return undefined
      const id = decodeURIComponent(path.slice(`${CALENDAR_API}/calendars/`.length, -'/events'.length))
      const calendar = calendars.get(id)
      if (!calendar) return { status: 404, body: { error: { code: 404, message: 'Not Found' } } }
      return calendar.respond(url, authorized)
    }
  }
}

export type FakeGoogleCalendar = ReturnType<typeof fakeGoogleCalendar>

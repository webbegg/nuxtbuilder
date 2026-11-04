import type { DesktopSecrets, DesktopStorage } from '@nuxtbuilder/kit/main'
import { localDate, startOfLocalDay, type AllDayEvent } from './agenda'
import type { RuntimeDeps } from './deps'
import { allDayEventFromEvent, meetingFromEvent, type CalendarEvent } from './events'
import type { Meeting, MutableMeetingSet } from './meetings'
import { GoogleUnreachable } from './unreachable'

/** The primary calendar's events (Google Calendar API v3 `events.list`). */
export const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'

const DAY_MS = 24 * 60 * 60_000

/** How far ahead of now a full sync lists events (it lists from the start of the local day). */
export const LOOK_AHEAD_MS = 7 * DAY_MS

/**
 * How often the look-ahead window is listed again (a full sync). Incremental syncs cannot
 * move the window (Google refuses `timeMin`/`timeMax` with a `syncToken`), so this is how an
 * event that was beyond the window, and never changed since, gets in: at the latest
 * `LOOK_AHEAD_MS - FULL_SYNC_EVERY_MS` (six days) before it starts.
 */
export const FULL_SYNC_EVERY_MS = DAY_MS

/** How often the calendar is synced while signed in. */
export const SYNC_INTERVAL_MS = 90_000

/**
 * How soon a sync that could not reach Google (offline, a timeout) is tried again, so syncing
 * resumes soon after the network comes back. An HTTP error waits for the next tick instead.
 */
export const RETRY_INTERVAL_MS = 15_000

/** How long one request to Google Calendar may take before the sync counts as failed. */
const REQUEST_TIMEOUT_MS = 30_000

/** The storage key of what the last sync left. */
const KEY = 'sync'

/**
 * The version of the rules for which events are kept (`events.ts`). A stored sync from other
 * rules lists the window again: an incremental sync returns only changed events, so an event
 * the old rules skipped would stay missing. 2: events with no one else invited count. 3: the
 * window starts at the start of the local day, and all-day events are kept, for today's agenda.
 */
const MEETING_RULES = 3

export interface CalendarSyncOptions extends RuntimeDeps {
  /** Where the synced meetings go; the main module alerts from it. */
  meetings: MutableMeetingSet
  /**
   * A current access token, or `undefined` when signed out or Google cannot be reached.
   * `refresh` asks for a new one even if the current one has not expired.
   */
  accessToken(options?: { refresh?: boolean }): Promise<string | undefined>
  /**
   * Keeps the sync token and the last known meetings across restarts, encrypted: they hold
   * meeting titles, organizers and video links.
   */
  secrets: DesktopSecrets
  /** Plain storage, where an earlier version kept them; `load` deletes what is left there. */
  storage: DesktopStorage
}

export interface CalendarSync {
  /** Reads what the last run stored; call it before `start`. */
  load(): Promise<void>
  /**
   * Starts syncing (call it once signed in): shows the last known meetings, then syncs now
   * and every `SYNC_INTERVAL_MS`.
   */
  start(): void
  /** Syncs now, when started (on wake from sleep). */
  sync(): Promise<void>
  /** Stops syncing and forgets the meetings and the sync token (call it once signed out). */
  reset(): void
  /** Stops syncing and waits for a sync and the writes under way. */
  stop(): Promise<void>
  /**
   * The events known for today's agenda: the timed ones (ended ones of today included) and the
   * all-day ones; none while signed out.
   */
  events(): { timed: readonly Meeting[]; allDay: readonly AllDayEvent[] }
}

/** Google answers 410 GONE when a sync token is no longer valid: a full sync is needed. */
class SyncTokenExpired extends Error {}

/** Google answers 401 when it no longer accepts the access token, even one not yet expired. */
class AccessTokenRefused extends Error {}

interface EventsPage {
  items?: CalendarEvent[]
  nextPageToken?: unknown
  nextSyncToken?: unknown
}

/**
 * What a sync leaves: the token for the next one, when the window was last listed, the meetings
 * (timed events, ended ones of today included) and the all-day events.
 */
interface SyncState {
  syncToken: string
  fullSyncAt: number
  meetings: Map<string, Meeting>
  allDay: Map<string, AllDayEvent>
}

/** `SyncState` as stored. */
interface StoredState {
  meetingRules: number
  syncToken: string
  fullSyncAt: number
  meetings: Meeting[]
  allDay: AllDayEvent[]
}

/**
 * Syncs the signed-in account's primary calendar into `meetings`. The first sync lists the
 * events from the start of the local day to `LOOK_AHEAD_MS` ahead of now (`singleEvents`, so each occurrence of a recurring
 * event is its own event) and keeps the `nextSyncToken` of the last page; later syncs send it
 * and apply only what changed: a qualifying event is set, anything else (cancelled, declined,
 * no longer qualifying) is removed. A 410 GONE answer runs a full sync instead, and so does a
 * day passing since the last one. A 401 refreshes the access token and runs the sync once more.
 * A failed sync (network, HTTP error, no access token) changes nothing and is tried again on
 * the next tick, or after `RETRY_INTERVAL_MS` when Google could not be reached at all. The
 * state is stored after each sync, so the last known meetings alert after a restart even
 * offline. `meetings` gets the meetings that have not ended; `events` also gives the ones that
 * ended today, and the all-day events, for today's agenda.
 */
export function createCalendarSync({
  meetings,
  accessToken,
  secrets,
  storage,
  fetch,
  now,
  timers,
  log
}: CalendarSyncOptions): CalendarSync {
  let state: SyncState | undefined
  /** Whether something may be stored, so a reset must delete it. */
  let stored = false
  let active = false
  /** Counts resets: a sync that started before one is dropped. */
  let generation = 0
  let timer: unknown
  /** Whether the last sync could not reach Google: the next one comes sooner, and is not logged. */
  let unreachable = false
  let running: Promise<void> | undefined
  let writes: Promise<void> = Promise.resolve()

  const write = (task: () => Promise<void>, failure: string): void => {
    writes = writes.then(task).catch((error: unknown) => {
      log.error(`[google-calendar] ${failure}`, error)
    })
  }

  /** Lists every page of `params`; resolves with every event and the next sync token. */
  const listAll = async (
    token: string,
    params: Record<string, string>
  ): Promise<{ events: CalendarEvent[]; syncToken: string }> => {
    const events: CalendarEvent[] = []
    let pageToken: string | undefined
    for (;;) {
      const url = new URL(EVENTS_URL)
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
      if (pageToken !== undefined) url.searchParams.set('pageToken', pageToken)
      let response: Response
      try {
        response = await fetch(url, {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        })
      } catch (cause) {
        throw new GoogleUnreachable('Google Calendar cannot be reached', { cause })
      }
      if (response.status === 410) throw new SyncTokenExpired('The sync token is no longer valid')
      if (response.status === 401) throw new AccessTokenRefused('Google Calendar answered HTTP 401')
      if (!response.ok) {
        const reason = await googleReason(response)
        throw new Error(`Google Calendar answered HTTP ${response.status}${reason ? `: ${reason}` : ''}`)
      }
      const page = (await response.json()) as EventsPage
      events.push(...(Array.isArray(page.items) ? page.items : []))
      if (typeof page.nextPageToken === 'string') {
        pageToken = page.nextPageToken
      } else if (typeof page.nextSyncToken === 'string') {
        return { events, syncToken: page.nextSyncToken }
      } else {
        throw new Error('Google Calendar answered a page with neither nextPageToken nor nextSyncToken')
      }
    }
  }

  /**
   * Applies `events` (changed or listed) to `into`: a qualifying event is set, as a meeting or
   * an all-day event, and removed from the other map; any other event is removed from both.
   */
  const apply = (into: Pick<SyncState, 'meetings' | 'allDay'>, events: readonly CalendarEvent[]): void => {
    for (const event of events) {
      const meeting = meetingFromEvent(event)
      const allDay = meeting ? undefined : allDayEventFromEvent(event)
      // A set keeps the event's place, so the alert keeps its order.
      if (meeting) into.meetings.set(meeting.id, meeting)
      else if (typeof event.id === 'string') into.meetings.delete(event.id)
      if (allDay) into.allDay.set(allDay.id, allDay)
      else if (typeof event.id === 'string') into.allDay.delete(event.id)
    }
  }

  /** Lists the look-ahead window from the start of the local day: every event, and a new sync token. */
  const fullSync = async (token: string): Promise<SyncState> => {
    const at = now()
    const { events, syncToken } = await listAll(token, {
      singleEvents: 'true',
      timeMin: new Date(startOfLocalDay(at)).toISOString(),
      timeMax: new Date(at + LOOK_AHEAD_MS).toISOString()
    })
    const next = { meetings: new Map<string, Meeting>(), allDay: new Map<string, AllDayEvent>() }
    apply(next, events)
    return { syncToken, fullSyncAt: at, ...next }
  }

  /** Fetches what changed since the last sync; an expired token falls back to a full sync. */
  const fetchChanges = async (token: string): Promise<SyncState> => {
    if (!state || now() - state.fullSyncAt >= FULL_SYNC_EVERY_MS) return fullSync(token)
    try {
      const { events, syncToken } = await listAll(token, {
        singleEvents: 'true',
        syncToken: state.syncToken
      })
      const next = { meetings: new Map(state.meetings), allDay: new Map(state.allDay) }
      apply(next, events)
      return { syncToken, fullSyncAt: state.fullSyncAt, ...next }
    } catch (error) {
      if (error instanceof SyncTokenExpired) return fullSync(token)
      throw error
    }
  }

  /** Drops the events that ended before today, and shows the meetings that have not ended. */
  const publish = (): void => {
    if (!state) return
    const at = now()
    const dayStart = startOfLocalDay(at)
    const today = localDate(at)
    for (const [id, meeting] of state.meetings) {
      if (meeting.end <= dayStart) state.meetings.delete(id)
    }
    for (const [id, event] of state.allDay) {
      if (event.endDate <= today) state.allDay.delete(id)
    }
    meetings.replace([...state.meetings.values()].filter((meeting) => meeting.end > at))
  }

  const save = (): void => {
    if (!state) return
    const value: StoredState = {
      meetingRules: MEETING_RULES,
      syncToken: state.syncToken,
      fullSyncAt: state.fullSyncAt,
      meetings: [...state.meetings.values()],
      allDay: [...state.allDay.values()]
    }
    stored = true
    write(() => secrets.set(KEY, JSON.stringify(value)), 'cannot save the synced meetings')
  }

  const run = async (): Promise<void> => {
    const started = generation
    try {
      const token = await accessToken()
      if (token === undefined) return
      let next: SyncState
      try {
        next = await fetchChanges(token)
      } catch (error) {
        if (!(error instanceof AccessTokenRefused)) throw error
        // Once: a fresh token, then the same sync again. A revoked session signs out instead.
        const fresh = await accessToken({ refresh: true })
        if (fresh === undefined || started !== generation) return
        next = await fetchChanges(fresh)
      }
      unreachable = false
      if (started !== generation || !active) return
      state = next
      publish()
      save()
    } catch (error) {
      const wasUnreachable = unreachable
      unreachable = error instanceof GoogleUnreachable
      if (!(unreachable && wasUnreachable)) {
        log.error('[google-calendar] cannot sync with Google Calendar', error)
      }
    }
  }

  const schedule = (): void => {
    if (timer !== undefined) timers.clearTimeout(timer)
    const delay = unreachable ? RETRY_INTERVAL_MS : SYNC_INTERVAL_MS
    timer = active ? timers.setTimeout(() => void sync(), delay) : undefined
  }

  /** Syncs once; a sync under way is shared. Every sync sets the next one. */
  const sync = (): Promise<void> => {
    if (!active) return Promise.resolve()
    if (running) return running
    const current = run().finally(() => {
      // A reset lets go of a sync under way, which then no longer sets the next one.
      if (running !== current) return
      running = undefined
      schedule()
    })
    running = current
    return current
  }

  return {
    async load() {
      write(() => storage.delete(KEY), 'cannot delete the meetings an earlier version stored unencrypted')
      let value: string | undefined
      try {
        value = await secrets.get(KEY)
      } catch (error) {
        log.error('[google-calendar] cannot read the synced meetings', error)
        stored = true
        return
      }
      stored = value !== undefined
      state = value === undefined ? undefined : parseState(parseJson(value))
    },
    start() {
      if (active) return void sync()
      active = true
      publish()
      void sync()
    },
    sync,
    reset() {
      active = false
      generation++
      running = undefined
      schedule()
      if (state && state.meetings.size > 0) meetings.replace([])
      state = undefined
      if (stored) {
        stored = false
        write(() => secrets.delete(KEY), 'cannot forget the synced meetings')
      }
    },
    async stop() {
      active = false
      schedule()
      await running
      await writes
    },
    events() {
      return state ? { timed: [...state.meetings.values()], allDay: [...state.allDay.values()] } : { timed: [], allDay: [] }
    }
  }
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * The `error.message` of a Google API error body, such as why it refused the request (the
 * Calendar API is not enabled), at most 300 characters; `undefined` when there is none.
 */
async function googleReason(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } }
    const message = body?.error?.message
    return typeof message === 'string' && message !== '' ? message.slice(0, 300) : undefined
  } catch {
    return undefined
  }
}

const isMeeting = (value: unknown): value is Meeting => {
  if (typeof value !== 'object' || value === null) return false
  const meeting = value as Record<string, unknown>
  return (
    typeof meeting.id === 'string' &&
    typeof meeting.title === 'string' &&
    Number.isFinite(meeting.start) &&
    Number.isFinite(meeting.end) &&
    typeof meeting.organizer === 'string' &&
    (meeting.videoUrl === undefined || typeof meeting.videoUrl === 'string')
  )
}

const isAllDayEvent = (value: unknown): value is AllDayEvent => {
  if (typeof value !== 'object' || value === null) return false
  const event = value as Record<string, unknown>
  return (
    typeof event.id === 'string' &&
    typeof event.title === 'string' &&
    typeof event.organizer === 'string' &&
    typeof event.date === 'string' &&
    typeof event.endDate === 'string'
  )
}

/**
 * The stored state, or `undefined` when it is missing or not understood (a full sync follows).
 * A state from other meeting rules keeps its meetings, so they alert while Google cannot be
 * reached, but is due a full sync; one from before the agenda has no all-day events.
 */
function parseState(value: unknown): SyncState | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { meetingRules, syncToken, fullSyncAt, meetings, allDay = [] } = value as Partial<Record<keyof StoredState, unknown>>
  if (typeof syncToken !== 'string' || !Number.isFinite(fullSyncAt) || !Array.isArray(meetings)) {
    return undefined
  }
  if (!meetings.every(isMeeting) || !Array.isArray(allDay) || !allDay.every(isAllDayEvent)) {
    return undefined
  }
  return {
    syncToken,
    fullSyncAt: meetingRules === MEETING_RULES ? (fullSyncAt as number) : 0,
    meetings: new Map(meetings.map((meeting) => [meeting.id, meeting])),
    allDay: new Map(allDay.map((event) => [event.id, event]))
  }
}

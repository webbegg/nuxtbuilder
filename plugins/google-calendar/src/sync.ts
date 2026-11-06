import type { DesktopSecrets, DesktopStorage } from '@nuxtbuilder/kit/main'
import { localDate, startOfLocalDay, type AllDayEvent } from './agenda'
import type { RuntimeDeps } from './deps'
import {
  byPrimaryThenName,
  calendarFromEntry,
  COLOR,
  DEFAULT_SPECIAL_EVENTS,
  isSpecialEvents,
  type CalendarChoice,
  type CalendarInfo,
  type CalendarListEntry,
  type SpecialEvents
} from './calendars'
import { allDayEventFromEvent, httpsUrl, meetingFromEvent, type CalendarEvent } from './events'
import type { Meeting, MeetingLink, MutableMeetingSet } from './meetings'
import { GoogleUnreachable } from './unreachable'

/** Google Calendar API v3. */
export const CALENDAR_API = 'https://www.googleapis.com/calendar/v3'

/** The account's calendars (`calendarList.list`). */
export const CALENDAR_LIST_URL = `${CALENDAR_API}/users/me/calendarList`

/** A calendar's events (`events.list`). */
export const eventsUrl = (calendarId: string): string =>
  `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`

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

/** The plain-storage key of how special events show: a preference, kept across sign-out. */
const SPECIAL_EVENTS_KEY = 'special-events'

/**
 * The version of the rules for which events are kept (`events.ts`). A stored sync from other
 * rules lists the window again: an incremental sync returns only changed events, so an event
 * the old rules skipped would stay missing. 2: events with no one else invited count. 3: the
 * window starts at the start of the local day, and all-day events are kept, for today's agenda.
 * 4: every selected calendar is synced, not only the primary one. 5: Google's special events
 * (out of office, working location, focus time) are told apart. 6: meetings keep their notes,
 * calendar page, color and other links for the alert.
 */
const MEETING_RULES = 6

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
  /**
   * Plain storage: how special events show, and where an earlier version kept the meetings;
   * `load` deletes what is left of those.
   */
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
  /**
   * The account's calendars, listed again from Google when it can be reached, and whether each
   * is selected; none while signed out. A newly selected calendar (ticked in Google Calendar)
   * is synced right away.
   */
  calendars(): Promise<CalendarChoice[]>
  /**
   * Selects the calendars whose events alert and show in today's agenda, from then on instead
   * of the ones ticked in Google Calendar, and syncs them. Rejects anything but a list of the
   * account's calendar ids.
   */
  select(ids: unknown): Promise<void>
  /** How Google's special events (out of office, working location, focus time) show. */
  specialEvents(): SpecialEvents
  /** Sets how special events show, at once and from then on; rejects anything else. */
  setSpecialEvents(value: unknown): Promise<void>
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

interface Page<Item> {
  items?: Item[]
  nextPageToken?: unknown
  nextSyncToken?: unknown
}

/**
 * What a sync left of one calendar: the token for its next sync, its meetings (timed events,
 * ended ones of today included) and its all-day events.
 */
interface CalendarEvents {
  syncToken: string
  meetings: Map<string, Meeting>
  allDay: Map<string, AllDayEvent>
}

/** What a sync leaves: when the window was last listed, and each synced calendar. */
interface SyncState {
  fullSyncAt: number
  synced: Map<string, CalendarEvents>
}

/** `SyncState` as stored, with the account's calendars and the user's selection. */
interface StoredState {
  meetingRules: number
  fullSyncAt: number
  calendars: CalendarInfo[]
  chosen?: string[]
  synced: { id: string; syncToken: string; meetings: Meeting[]; allDay: AllDayEvent[] }[]
}

/** What `load` reads back. */
interface Loaded {
  state: SyncState
  calendars: CalendarInfo[]
  chosen: string[] | undefined
}

/**
 * Syncs the signed-in account's selected calendars into `meetings`: the ones the user selected
 * here, or else the ones ticked in Google Calendar. A full sync lists the account's calendars
 * (free/busy-only ones left out), then each selected calendar's events from the start of the
 * local day to `LOOK_AHEAD_MS` ahead of now (`singleEvents`, so each occurrence of a recurring
 * event is its own event), and keeps each calendar's `nextSyncToken`; later syncs send it and
 * apply only what changed: a qualifying event is set, anything else (cancelled, declined, no
 * longer qualifying) is removed. A 410 GONE answer lists that calendar's window again, and a
 * day passing since the last full sync runs a full sync. A 401 refreshes the access token and
 * runs the sync once more. A calendar that fails keeps what it had and is tried again on the
 * next tick; when every selected calendar fails (network, HTTP error, no access token), the
 * sync changes nothing and is tried again on the next tick, or after `RETRY_INTERVAL_MS` when
 * Google could not be reached at all. The state is stored after each sync, so the last known
 * meetings alert after a restart even offline. `meetings` gets the meetings that have not
 * ended, an event in two selected calendars once; `events` also gives the ones that ended
 * today, and the all-day events, for today's agenda.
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
  /** The account's calendars, as last listed. */
  let calendars: CalendarInfo[] = []
  /** The calendars the user selected, or `undefined` to follow Google Calendar's ticks. */
  let chosen: string[] | undefined
  let specialEvents: SpecialEvents = DEFAULT_SPECIAL_EVENTS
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

  /** The selected calendars, primary first. */
  const selected = (list: readonly CalendarInfo[] = calendars): CalendarInfo[] =>
    list.filter((calendar) => (chosen ? chosen.includes(calendar.id) : calendar.ticked))

  /**
   * Lists every page of `url` with `params`; resolves with every item and the sync token of
   * the last page, if any.
   */
  const listPages = async <Item>(
    base: string,
    token: string,
    params: Record<string, string>
  ): Promise<{ items: Item[]; syncToken: string | undefined }> => {
    const items: Item[] = []
    let pageToken: string | undefined
    for (;;) {
      const url = new URL(base)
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
      const page = (await response.json()) as Page<Item>
      items.push(...(Array.isArray(page.items) ? page.items : []))
      if (typeof page.nextPageToken !== 'string') {
        return { items, syncToken: typeof page.nextSyncToken === 'string' ? page.nextSyncToken : undefined }
      }
      pageToken = page.nextPageToken
    }
  }

  /** The account's calendars it can read events of, primary first. */
  const listCalendars = async (token: string): Promise<CalendarInfo[]> => {
    const { items } = await listPages<CalendarListEntry>(CALENDAR_LIST_URL, token, { minAccessRole: 'reader' })
    const list = items.flatMap((entry) => calendarFromEntry(entry) ?? [])
    return [...new Map(list.map((calendar) => [calendar.id, calendar])).values()].sort(byPrimaryThenName)
  }

  /** Lists every page of a calendar's events; resolves with every event and the next sync token. */
  const listEvents = async (
    calendarId: string,
    token: string,
    params: Record<string, string>
  ): Promise<{ events: CalendarEvent[]; syncToken: string }> => {
    const { items, syncToken } = await listPages<CalendarEvent>(eventsUrl(calendarId), token, params)
    if (syncToken === undefined) {
      throw new Error('Google Calendar answered a page with neither nextPageToken nor nextSyncToken')
    }
    return { events: items, syncToken }
  }

  /**
   * Applies `events` (changed or listed) to `into`: a qualifying event is set, as a meeting or
   * an all-day event, and removed from the other map; any other event is removed from both.
   */
  const apply = (into: Pick<CalendarEvents, 'meetings' | 'allDay'>, events: readonly CalendarEvent[]): void => {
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

  /** Lists a calendar's window from the start of the local day: every event, and a new sync token. */
  const listWindow = async (calendarId: string, token: string, at: number): Promise<CalendarEvents> => {
    const { events, syncToken } = await listEvents(calendarId, token, {
      singleEvents: 'true',
      timeMin: new Date(startOfLocalDay(at)).toISOString(),
      timeMax: new Date(at + LOOK_AHEAD_MS).toISOString()
    })
    const next = { meetings: new Map<string, Meeting>(), allDay: new Map<string, AllDayEvent>() }
    apply(next, events)
    return { syncToken, ...next }
  }

  /** Fetches what changed in a calendar since `last`; an expired token lists its window again. */
  const syncCalendar = async (
    calendarId: string,
    token: string,
    at: number,
    last: CalendarEvents | undefined
  ): Promise<CalendarEvents> => {
    if (!last) return listWindow(calendarId, token, at)
    try {
      const { events, syncToken } = await listEvents(calendarId, token, {
        singleEvents: 'true',
        syncToken: last.syncToken
      })
      const next = { meetings: new Map(last.meetings), allDay: new Map(last.allDay) }
      apply(next, events)
      return { syncToken, ...next }
    } catch (error) {
      if (error instanceof SyncTokenExpired) return listWindow(calendarId, token, at)
      throw error
    }
  }

  /**
   * Syncs the selected calendars, after listing the account's calendars on a full sync. A
   * calendar that fails keeps what it had, unless they all fail; Google being unreachable or
   * refusing the access token fails the whole sync.
   */
  const fetchChanges = async (token: string): Promise<{ state: SyncState; calendars?: CalendarInfo[] }> => {
    const at = now()
    const full = !state || at - state.fullSyncAt >= FULL_SYNC_EVERY_MS
    const listed = full ? await listCalendars(token) : undefined
    const synced = new Map<string, CalendarEvents>()
    const failures: { calendar: CalendarInfo; error: unknown }[] = []
    const chosenCalendars = selected(listed)
    for (const calendar of chosenCalendars) {
      const last = state?.synced.get(calendar.id)
      try {
        synced.set(calendar.id, await syncCalendar(calendar.id, token, at, full ? undefined : last))
      } catch (error) {
        if (error instanceof GoogleUnreachable || error instanceof AccessTokenRefused) throw error
        failures.push({ calendar, error })
        if (last) synced.set(calendar.id, last)
      }
    }
    if (failures.length > 0 && failures.length === chosenCalendars.length) throw failures[0]!.error
    for (const { calendar, error } of failures) {
      log.error(`[google-calendar] cannot sync the calendar ${JSON.stringify(calendar.name)}`, error)
    }
    return { state: { fullSyncAt: full ? at : state!.fullSyncAt, synced }, calendars: listed }
  }

  /**
   * The timed and all-day events of the selected calendars, each event once, special events
   * left out when they are hidden.
   */
  const union = (): { timed: Meeting[]; allDay: AllDayEvent[] } => {
    const timed = new Map<string, Meeting>()
    const allDay = new Map<string, AllDayEvent>()
    for (const calendar of selected()) {
      const events = state?.synced.get(calendar.id)
      if (!events) continue
      for (const [id, meeting] of events.meetings) {
        if (timed.has(id)) continue
        // An event without a color of its own shows in its calendar's color.
        timed.set(id, meeting.color || !calendar.color ? meeting : { ...meeting, color: calendar.color })
      }
      for (const [id, event] of events.allDay) if (!allDay.has(id)) allDay.set(id, event)
    }
    const shown = (event: { special?: true }) => specialEvents !== 'hide' || !event.special
    return { timed: [...timed.values()].filter(shown), allDay: [...allDay.values()].filter(shown) }
  }

  /** Drops the events that ended before today, and shows the meetings that have not ended. */
  const publish = (): void => {
    if (!state) return
    const at = now()
    const dayStart = startOfLocalDay(at)
    const today = localDate(at)
    for (const events of state.synced.values()) {
      for (const [id, meeting] of events.meetings) {
        if (meeting.end <= dayStart) events.meetings.delete(id)
      }
      for (const [id, event] of events.allDay) {
        if (event.endDate <= today) events.allDay.delete(id)
      }
    }
    const alerts = (meeting: Meeting) => specialEvents === 'alert' || !meeting.special
    meetings.replace(union().timed.filter((meeting) => meeting.end > at && alerts(meeting)))
  }

  const save = (): void => {
    if (!state) return
    const value: StoredState = {
      meetingRules: MEETING_RULES,
      fullSyncAt: state.fullSyncAt,
      calendars,
      chosen,
      synced: [...state.synced].map(([id, events]) => ({
        id,
        syncToken: events.syncToken,
        meetings: [...events.meetings.values()],
        allDay: [...events.allDay.values()]
      }))
    }
    stored = true
    write(() => secrets.set(KEY, JSON.stringify(value)), 'cannot save the synced meetings')
  }

  const run = async (): Promise<void> => {
    const started = generation
    try {
      const token = await accessToken()
      if (token === undefined) return
      let next: Awaited<ReturnType<typeof fetchChanges>>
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
      state = next.state
      if (next.calendars) calendars = next.calendars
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

  /**
   * The calendars the user can select: the ones Google listed, never the stand-in for the
   * primary calendar of a sync stored before calendars were selected (`EARLIER_PRIMARY`), whose
   * id the next full sync replaces with the real one.
   */
  const offered = (): CalendarInfo[] => calendars.filter((calendar) => calendar !== EARLIER_PRIMARY)

  const choices = (): CalendarChoice[] => {
    const ids = new Set(selected().map((calendar) => calendar.id))
    return offered().map(({ id, name, primary }) => ({ id, name, primary, selected: ids.has(id) }))
  }

  /** Whether a selected calendar has not been synced yet. */
  const unsynced = (): boolean => selected().some((calendar) => !state?.synced.has(calendar.id))

  return {
    async load() {
      write(() => storage.delete(KEY), 'cannot delete the meetings an earlier version stored unencrypted')
      try {
        const preference = await storage.get(SPECIAL_EVENTS_KEY)
        if (isSpecialEvents(preference)) specialEvents = preference
      } catch (error) {
        log.error('[google-calendar] cannot read how special events show', error)
      }
      let value: string | undefined
      try {
        value = await secrets.get(KEY)
      } catch (error) {
        log.error('[google-calendar] cannot read the synced meetings', error)
        stored = true
        return
      }
      stored = value !== undefined
      const loaded = value === undefined ? undefined : parseState(parseJson(value))
      state = loaded?.state
      calendars = loaded?.calendars ?? []
      chosen = loaded?.chosen
    },
    start() {
      if (active) return void sync()
      active = true
      publish()
      void sync()
    },
    async calendars() {
      if (!active) return choices()
      const started = generation
      try {
        const token = await accessToken()
        if (token === undefined) return choices()
        const listed = await listCalendars(token)
        if (started !== generation || !active) return choices()
        calendars = listed
      } catch (error) {
        log.error('[google-calendar] cannot list the calendars', error)
        return choices()
      }
      publish()
      save()
      if (unsynced()) void sync()
      return choices()
    },
    async select(ids) {
      if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) {
        throw new Error(
          `Plugin "google-calendar" cannot select ${JSON.stringify(ids)}: the selection must be a list of calendar ids.`
        )
      }
      if (offered().length === 0) {
        throw new Error('Plugin "google-calendar" cannot select calendars: Google has not listed the account\'s calendars yet.')
      }
      const unknown = ids.find((id) => !offered().some((calendar) => calendar.id === id))
      if (unknown !== undefined) {
        throw new Error(
          `Plugin "google-calendar" cannot select ${JSON.stringify(unknown)}: it is not one of the account's calendars.`
        )
      }
      chosen = [...new Set(ids)]
      publish()
      save()
      if (!unsynced()) return
      // A sync under way started before the selection: one more syncs the new calendars.
      await running
      await sync()
    },
    specialEvents: () => specialEvents,
    async setSpecialEvents(value) {
      if (!isSpecialEvents(value)) {
        throw new Error(
          `Plugin "google-calendar" cannot set special events to ${JSON.stringify(value)}: it must be "hide", "agenda" or "alert".`
        )
      }
      specialEvents = value
      publish()
      write(() => storage.set(SPECIAL_EVENTS_KEY, value), 'cannot save how special events show')
      await writes
    },
    sync,
    reset() {
      active = false
      generation++
      running = undefined
      schedule()
      if (meetings.current().length > 0) meetings.replace([])
      state = undefined
      calendars = []
      chosen = undefined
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
      return union()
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
    optional(meeting.videoUrl, isString) &&
    optional(meeting.links, isLinks) &&
    optional(meeting.description, isString) &&
    optional(meeting.calendarUrl, isHttpsUrl) &&
    optional(meeting.color, isColor) &&
    (meeting.special === undefined || meeting.special === true)
  )
}

const isString = (value: unknown): value is string => typeof value === 'string'

/** Whether `value` is an `https:` URL, as ingest keeps them: the alert opens stored links. */
const isHttpsUrl = (value: unknown): value is string => httpsUrl(value) !== undefined

/** Whether `value` is a `#rrggbb` color, as ingest keeps them: the alert styles with it. */
const isColor = (value: unknown): value is string => isString(value) && COLOR.test(value)

/** Whether `value` is left out or passes `check`. */
const optional = (value: unknown, check: (value: unknown) => boolean): boolean =>
  value === undefined || check(value)

const isLinks = (value: unknown): value is MeetingLink[] =>
  Array.isArray(value) &&
  value.every((link) => {
    const { label, url } = (link ?? {}) as Record<string, unknown>
    return isString(label) && isHttpsUrl(url)
  })

const isAllDayEvent = (value: unknown): value is AllDayEvent => {
  if (typeof value !== 'object' || value === null) return false
  const event = value as Record<string, unknown>
  return (
    typeof event.id === 'string' &&
    typeof event.title === 'string' &&
    typeof event.organizer === 'string' &&
    typeof event.date === 'string' &&
    typeof event.endDate === 'string' &&
    (event.special === undefined || event.special === true)
  )
}

const isCalendarInfo = (value: unknown): value is CalendarInfo => {
  if (typeof value !== 'object' || value === null) return false
  const calendar = value as Record<string, unknown>
  return (
    typeof calendar.id === 'string' &&
    typeof calendar.name === 'string' &&
    typeof calendar.primary === 'boolean' &&
    typeof calendar.ticked === 'boolean' &&
    optional(calendar.color, (color) => isString(color) && COLOR.test(color))
  )
}

/** One calendar's stored events, or `undefined` when they are not understood. */
function parseEvents(value: unknown): CalendarEvents | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { syncToken, meetings, allDay = [] } = value as Record<string, unknown>
  if (typeof syncToken !== 'string' || !Array.isArray(meetings) || !meetings.every(isMeeting)) return undefined
  if (!Array.isArray(allDay) || !allDay.every(isAllDayEvent)) return undefined
  return {
    syncToken,
    meetings: new Map(meetings.map((meeting) => [meeting.id, meeting])),
    allDay: new Map(allDay.map((event) => [event.id, event]))
  }
}

/** Before calendars were selected (rules 1-3), only the primary calendar was synced. */
const EARLIER_PRIMARY: CalendarInfo = { id: 'primary', name: 'Primary', primary: true, ticked: true }

/**
 * The stored state, or `undefined` when it is missing or not understood (a full sync follows).
 * A state from other meeting rules keeps its meetings, so they alert while Google cannot be
 * reached, but is due a full sync; one from before the agenda has no all-day events, and one
 * from before calendars were selected holds the primary calendar's alone.
 */
function parseState(value: unknown): Loaded | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const stored = value as Record<string, unknown>
  if (!Number.isFinite(stored.fullSyncAt)) return undefined
  const fullSyncAt = stored.meetingRules === MEETING_RULES ? (stored.fullSyncAt as number) : 0
  if (!('synced' in stored)) {
    const primary = parseEvents(stored)
    if (!primary) return undefined
    return {
      state: { fullSyncAt: 0, synced: new Map([[EARLIER_PRIMARY.id, primary]]) },
      calendars: [EARLIER_PRIMARY],
      chosen: undefined
    }
  }
  const { calendars, chosen, synced } = stored
  if (!Array.isArray(calendars) || !calendars.every(isCalendarInfo) || !Array.isArray(synced)) return undefined
  if (chosen !== undefined && !(Array.isArray(chosen) && chosen.every((id) => typeof id === 'string'))) {
    return undefined
  }
  const entries = new Map<string, CalendarEvents>()
  for (const entry of synced) {
    const id = (entry as { id?: unknown } | null)?.id
    const events = parseEvents(entry)
    if (typeof id !== 'string' || !events) return undefined
    entries.set(id, events)
  }
  return { state: { fullSyncAt, synced: entries }, calendars, chosen }
}

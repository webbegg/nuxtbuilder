import type { Meeting } from './meetings'

/** The main-module channels of today's agenda (the app's Home page). */
export const AGENDA_CHANNELS = {
  /** Resolves with today's events, as `TodayAgenda`. */
  today: 'plugin:google-calendar:today',
  /** Resolves with tomorrow's events, as `TodayAgenda` (none is Next). */
  tomorrow: 'plugin:google-calendar:tomorrow',
  /** Opens the video link of one of today's events, by id, and skips its alert. */
  join: 'plugin:google-calendar:join-event'
} as const

/** One of the agenda channels. */
export type AgendaChannel = (typeof AGENDA_CHANNELS)[keyof typeof AGENDA_CHANNELS]

/** An all-day event, as synced: its dates are local calendar dates, `endDate` exclusive. */
export interface AllDayEvent {
  id: string
  title: string
  organizer: string
  /** `YYYY-MM-DD`, the first day. */
  date: string
  /** `YYYY-MM-DD`, the day after the last one. */
  endDate: string
  /** Set on Google's special events (an all-day working location or out of office). */
  special?: true
}

/**
 * Where a timed event stands now: it ended, it is under way, it is the next one to start
 * (every event that starts at that time), or it starts later.
 */
export type AgendaStatus = 'finished' | 'now' | 'next' | 'later'

export interface AgendaAllDayEvent {
  id: string
  title: string
  organizer: string
  /** Set on Google's special events (out of office, working location, focus time). */
  special?: true
}

export interface AgendaTimedEvent {
  id: string
  title: string
  organizer: string
  /** Start and end, in milliseconds since the epoch (UTC). */
  start: number
  end: number
  /** Whether it has a video link to join. */
  joinable: boolean
  status: AgendaStatus
  /** Set on Google's special events (out of office, working location, focus time). */
  special?: true
}

/** One day's events (today's or tomorrow's): all-day ones first, by first day, then timed ones by start. */
export interface TodayAgenda {
  allDay: AgendaAllDayEvent[]
  timed: AgendaTimedEvent[]
}

/** The start of the local day of `at` (the system's time zone). */
export function startOfLocalDay(at: number): number {
  return new Date(at).setHours(0, 0, 0, 0)
}

/** The local calendar date of `at`, as `YYYY-MM-DD`. */
export function localDate(at: number): string {
  const date = new Date(at)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The start of the local day after the one of `at`, a DST change included. */
export const startOfNextLocalDay = (at: number): number => {
  const date = new Date(startOfLocalDay(at))
  date.setDate(date.getDate() + 1)
  return date.getTime()
}

/** Whether a timed event happens, at least in part, on the local day that starts at `day`. */
const isOnDay = (meeting: Meeting, day: number): boolean =>
  meeting.end > day && meeting.start < startOfNextLocalDay(day)

/** Whether an all-day event spans the local day that starts at `day`. */
const isAllDayOn = (event: AllDayEvent, day: number): boolean => {
  const date = localDate(day)
  return event.date <= date && date < event.endDate
}

/** Whether a timed event happens, at least in part, on the local day of `now`. */
export const isToday = (meeting: Meeting, now: number): boolean => isOnDay(meeting, startOfLocalDay(now))

/** Whether an all-day event spans the local day of `now`. */
export const isAllDayToday = (event: AllDayEvent, now: number): boolean => isAllDayOn(event, startOfLocalDay(now))

/** The agenda of the local day that starts at `day`, with statuses at `now`. */
function dayAgenda(timed: readonly Meeting[], allDay: readonly AllDayEvent[], day: number, now: number): TodayAgenda {
  const events = timed
    .filter((meeting) => isOnDay(meeting, day))
    .sort((a, b) => a.start - b.start || a.end - b.end)
  // Next is the next regular event of today: never a special event (out of office, focus time...),
  // never one of another day.
  const nextStart =
    day === startOfLocalDay(now) ? events.find((meeting) => meeting.start > now && !meeting.special)?.start : undefined
  const statusOf = (meeting: Meeting): AgendaStatus =>
    meeting.end <= now
      ? 'finished'
      : meeting.start <= now
        ? 'now'
        : meeting.start === nextStart && !meeting.special
          ? 'next'
          : 'later'
  return {
    allDay: allDay
      .filter((event) => isAllDayOn(event, day))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title))
      .map(({ id, title, organizer, special }) => ({ id, title, organizer, ...(special && { special }) })),
    timed: events.map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      organizer: meeting.organizer,
      start: meeting.start,
      end: meeting.end,
      joinable: meeting.videoUrl !== undefined,
      status: statusOf(meeting),
      ...(meeting.special && { special: meeting.special })
    }))
  }
}

/** Today's agenda at `now`, from the timed and all-day events known. */
export function todayAgenda(
  timed: readonly Meeting[],
  allDay: readonly AllDayEvent[],
  now: number
): TodayAgenda {
  return dayAgenda(timed, allDay, startOfLocalDay(now), now)
}

/** Tomorrow's agenda at `now` (the local day after the one of `now`): none of its events is Next. */
export function tomorrowAgenda(
  timed: readonly Meeting[],
  allDay: readonly AllDayEvent[],
  now: number
): TodayAgenda {
  return dayAgenda(timed, allDay, startOfNextLocalDay(now), now)
}

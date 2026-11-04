import type { Meeting } from './meetings'

/** The main-module channels of today's agenda (the app's Home page). */
export const AGENDA_CHANNELS = {
  /** Resolves with today's events, as `TodayAgenda`. */
  today: 'plugin:google-calendar:today',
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
}

/** Today's events: all-day ones first, by first day, then timed ones by start. */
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
const startOfNextLocalDay = (at: number): number => {
  const date = new Date(startOfLocalDay(at))
  date.setDate(date.getDate() + 1)
  return date.getTime()
}

/** Whether a timed event happens, at least in part, on the local day of `now`. */
export const isToday = (meeting: Meeting, now: number): boolean =>
  meeting.end > startOfLocalDay(now) && meeting.start < startOfNextLocalDay(now)

/** Whether an all-day event spans the local day of `now`. */
export const isAllDayToday = (event: AllDayEvent, now: number): boolean => {
  const today = localDate(now)
  return event.date <= today && today < event.endDate
}

/** Today's agenda at `now`, from the timed and all-day events known. */
export function todayAgenda(
  timed: readonly Meeting[],
  allDay: readonly AllDayEvent[],
  now: number
): TodayAgenda {
  const events = timed
    .filter((meeting) => isToday(meeting, now))
    .sort((a, b) => a.start - b.start || a.end - b.end)
  // Google's special events (out of office, focus time...) are never Next: Next is the next regular one.
  const nextStart = events.find((meeting) => meeting.start > now && !meeting.special)?.start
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
      .filter((event) => isAllDayToday(event, now))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title))
      .map(({ id, title, organizer }) => ({ id, title, organizer })),
    timed: events.map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      organizer: meeting.organizer,
      start: meeting.start,
      end: meeting.end,
      joinable: meeting.videoUrl !== undefined,
      status: statusOf(meeting)
    }))
  }
}

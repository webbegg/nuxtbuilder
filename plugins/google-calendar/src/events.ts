import type { AllDayEvent } from './agenda'
import type { Meeting } from './meetings'

/** The fields of a Google Calendar API v3 event the plugin reads. */
export interface CalendarEvent {
  id?: unknown
  status?: unknown
  summary?: unknown
  start?: { dateTime?: unknown; date?: unknown }
  end?: { dateTime?: unknown; date?: unknown }
  organizer?: { email?: unknown; displayName?: unknown }
  attendees?: Array<{ self?: unknown; responseStatus?: unknown }>
  hangoutLink?: unknown
  conferenceData?: { entryPoints?: Array<{ entryPointType?: unknown; uri?: unknown }> }
  eventType?: unknown
}

/** Google's special event types: shown and alerted as the user sets (`SpecialEvents`). */
const SPECIAL_EVENT_TYPES: readonly unknown[] = ['outOfOffice', 'workingLocation', 'focusTime']

/** `{ special: true }` for one of Google's special events, else nothing. */
const specialOf = (event: CalendarEvent): { special?: true } =>
  SPECIAL_EVENT_TYPES.includes(event.eventType) ? { special: true } : {}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** The time of an event's `start` or `end`, `undefined` for an all-day date. */
const timeOf = (time: CalendarEvent['start']): number | undefined => {
  const dateTime = text(time?.dateTime)
  const at = dateTime === undefined ? NaN : Date.parse(dateTime)
  return Number.isFinite(at) ? at : undefined
}

const declinedByMe = (event: CalendarEvent): boolean =>
  (event.attendees ?? []).some(
    (attendee) => attendee.self === true && attendee.responseStatus === 'declined'
  )

/** The Google Meet link, or else the first video entry point of the event's conference. */
const videoUrlOf = (event: CalendarEvent): string | undefined =>
  text(event.hangoutLink) ??
  text(event.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri)

/**
 * The meeting `event` is, or `undefined` when it does not qualify for alerts. A meeting is
 * not all-day (it has a start and end time, not dates), not cancelled, and not declined by me.
 * An event with no one else invited counts too.
 */
export function meetingFromEvent(event: CalendarEvent): Meeting | undefined {
  const id = text(event.id)
  const start = timeOf(event.start)
  const end = timeOf(event.end)
  if (id === undefined || start === undefined || end === undefined) return undefined
  if (event.status === 'cancelled' || declinedByMe(event)) return undefined
  const videoUrl = videoUrlOf(event)
  return {
    id,
    title: text(event.summary) ?? '(No title)',
    start,
    end,
    organizer: text(event.organizer?.displayName) ?? text(event.organizer?.email) ?? '',
    ...(videoUrl === undefined ? {} : { videoUrl }),
    ...specialOf(event)
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** An all-day event's `start` or `end` date (`YYYY-MM-DD`), `undefined` for a time. */
const dateOf = (time: CalendarEvent['start']): string | undefined => {
  const date = text(time?.date)
  return date !== undefined && DATE.test(date) ? date : undefined
}

/**
 * The all-day event `event` is, for today's agenda, or `undefined` when it is not one (it has
 * times, not dates) or is cancelled or declined by me. All-day events never alert.
 */
export function allDayEventFromEvent(event: CalendarEvent): AllDayEvent | undefined {
  const id = text(event.id)
  const date = dateOf(event.start)
  const endDate = dateOf(event.end)
  if (id === undefined || date === undefined || endDate === undefined) return undefined
  if (event.status === 'cancelled' || declinedByMe(event)) return undefined
  return {
    id,
    title: text(event.summary) ?? '(No title)',
    organizer: text(event.organizer?.displayName) ?? text(event.organizer?.email) ?? '',
    date,
    endDate,
    ...specialOf(event)
  }
}

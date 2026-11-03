import type { Meeting } from './meetings'

/** The fields of a Google Calendar API v3 event the plugin reads. */
export interface CalendarEvent {
  id?: unknown
  status?: unknown
  summary?: unknown
  start?: { dateTime?: unknown; date?: unknown }
  end?: { dateTime?: unknown; date?: unknown }
  organizer?: { email?: unknown; displayName?: unknown }
  attendees?: Array<{ self?: unknown; resource?: unknown; responseStatus?: unknown }>
  attendeesOmitted?: unknown
  hangoutLink?: unknown
  conferenceData?: { entryPoints?: Array<{ entryPointType?: unknown; uri?: unknown }> }
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** The time of an event's `start` or `end`, `undefined` for an all-day date. */
const timeOf = (time: CalendarEvent['start']): number | undefined => {
  const dateTime = text(time?.dateTime)
  const at = dateTime === undefined ? NaN : Date.parse(dateTime)
  return Number.isFinite(at) ? at : undefined
}

/**
 * Whether someone other than me (not a meeting room) is invited. When Google left guests out
 * of the event (`attendeesOmitted`), there are others.
 */
const hasOtherAttendees = (event: CalendarEvent): boolean =>
  event.attendeesOmitted === true ||
  (event.attendees ?? []).some((attendee) => attendee.self !== true && attendee.resource !== true)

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
 * not all-day (it has a start and end time, not dates), not cancelled, not declined by me,
 * and has at least one other attendee.
 */
export function meetingFromEvent(event: CalendarEvent): Meeting | undefined {
  const id = text(event.id)
  const start = timeOf(event.start)
  const end = timeOf(event.end)
  if (id === undefined || start === undefined || end === undefined) return undefined
  if (event.status === 'cancelled' || declinedByMe(event) || !hasOtherAttendees(event)) {
    return undefined
  }
  const videoUrl = videoUrlOf(event)
  return {
    id,
    title: text(event.summary) ?? '(No title)',
    start,
    end,
    organizer: text(event.organizer?.displayName) ?? text(event.organizer?.email) ?? '',
    ...(videoUrl === undefined ? {} : { videoUrl })
  }
}

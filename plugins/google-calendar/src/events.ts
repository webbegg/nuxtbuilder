import type { AllDayEvent } from './agenda'
import type { Meeting, MeetingLink } from './meetings'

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
  description?: unknown
  location?: unknown
  htmlLink?: unknown
  colorId?: unknown
}

/**
 * Google Calendar's event colors by `colorId`, as its web app shows them (the API's own
 * `colors` palette is an older, paler one).
 */
const EVENT_COLORS: Readonly<Record<string, string>> = {
  '1': '#7986cb',
  '2': '#33b679',
  '3': '#8e24aa',
  '4': '#e67c73',
  '5': '#f6bf26',
  '6': '#f4511e',
  '7': '#039be5',
  '8': '#616161',
  '9': '#3f51b5',
  '10': '#0b8043',
  '11': '#d50000'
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

/** `value` as an `https:` URL, or `undefined`. */
export const httpsUrl = (value: unknown): string | undefined => {
  const candidate = text(value)
  if (candidate === undefined || !URL.canParse(candidate)) return undefined
  const url = new URL(candidate)
  return url.protocol === 'https:' ? url.href : undefined
}

/** The first `https:` URL written in `value` (a location such as "Room 4 / https://..."). */
const httpsUrlIn = (value: unknown): string | undefined =>
  httpsUrl(text(value)?.match(/https:\/\/[^\s<>"')]+/)?.[0])

/**
 * The event's other links to join with: its other video entry points, its "more joining
 * options" page and a link in its location, each once and never `videoUrl` again. Phone and SIP
 * entry points are left out: only `http:` and `https:` URLs can be opened.
 */
const linksOf = (event: CalendarEvent, videoUrl: string | undefined): MeetingLink[] => {
  const kinds: Readonly<Record<string, string>> = { video: 'Video call', more: 'More joining options' }
  const candidates = [
    ...(event.conferenceData?.entryPoints ?? []).map((entry) => ({
      kind: typeof entry.entryPointType === 'string' ? kinds[entry.entryPointType] : undefined,
      url: httpsUrl(entry.uri)
    })),
    { kind: 'Link in location', url: httpsUrlIn(event.location) }
  ]
  const seen = new Set([videoUrl && httpsUrl(videoUrl)])
  const links: MeetingLink[] = []
  for (const { kind, url } of candidates) {
    if (kind === undefined || url === undefined || seen.has(url)) continue
    seen.add(url)
    links.push({ label: `${kind} (${new URL(url).hostname})`, url })
  }
  return links
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** A character reference (`&amp;`, `&#39;`, `&#x27;`) as its character; unknown ones stay. */
const decodeEntity = (reference: string, name: string): string => {
  const code = name.startsWith('#x') || name.startsWith('#X')
    ? Number.parseInt(name.slice(2), 16)
    : name.startsWith('#') ? Number(name.slice(1)) : NaN
  if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code)
  return ENTITIES[name.toLowerCase()] ?? reference
}

/**
 * The HTML of an event description as plain text, or `undefined` when no text is left: line
 * breaks and blocks become new lines, list items start with "• ", scripts and styles go, any
 * other tag is dropped and character references are decoded last, so decoded text is never
 * read as markup. At most one blank line is kept between paragraphs.
 */
export function plainText(html: string): string | undefined {
  const lines = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeEntity)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
  const result = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return result === '' ? undefined : result
}

/** What the alert shows of `event` beyond its time and title: notes, calendar page, color, links. */
const detailsOf = (event: CalendarEvent, videoUrl: string | undefined): Partial<Meeting> => {
  const links = linksOf(event, videoUrl)
  const description = typeof event.description === 'string' ? plainText(event.description) : undefined
  const calendarUrl = httpsUrl(event.htmlLink)
  const color = typeof event.colorId === 'string' ? EVENT_COLORS[event.colorId] : undefined
  return {
    ...(links.length > 0 ? { links } : {}),
    ...(description === undefined ? {} : { description }),
    ...(calendarUrl === undefined ? {} : { calendarUrl }),
    ...(color === undefined ? {} : { color })
  }
}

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
    ...detailsOf(event, videoUrl),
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

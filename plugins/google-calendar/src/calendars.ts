/** The main-module channels of the calendar selection (Settings → General). */
export const CALENDAR_CHANNELS = {
  /** Resolves with the account's calendars, as `CalendarChoice[]`, listed again from Google. */
  calendars: 'plugin:google-calendar:calendars',
  /** Selects the calendars whose events alert and show in today's agenda: a list of ids. */
  select: 'plugin:google-calendar:select-calendars',
  /** Resolves with how Google's special events show, as `SpecialEvents`. */
  specialEvents: 'plugin:google-calendar:special-events',
  /** Sets how Google's special events show: one of `SPECIAL_EVENTS`. */
  setSpecialEvents: 'plugin:google-calendar:set-special-events'
} as const

/** One of the calendar channels. */
export type CalendarChannel = (typeof CALENDAR_CHANNELS)[keyof typeof CALENDAR_CHANNELS]

/**
 * How Google's special events (out of office, working location, focus time) show: `hide` (not
 * at all), `agenda` (in today's agenda, never alerting) or `alert` (like any event).
 */
export const SPECIAL_EVENTS = ['hide', 'agenda', 'alert'] as const
export type SpecialEvents = (typeof SPECIAL_EVENTS)[number]

/** How special events show until the user sets it. */
export const DEFAULT_SPECIAL_EVENTS: SpecialEvents = 'agenda'

export const isSpecialEvents = (value: unknown): value is SpecialEvents =>
  SPECIAL_EVENTS.includes(value as SpecialEvents)

/** One of the account's calendars, as synced from Google's calendar list. */
export interface CalendarInfo {
  id: string
  /** The name the user sees in Google Calendar. */
  name: string
  primary: boolean
  /** Whether it is ticked in Google Calendar: the default selection follows these. */
  ticked: boolean
  /** Its color in Google Calendar, as lowercase `#rrggbb`; events without their own take it. */
  color?: string
}

/** A calendar as the selection shows it: whether its events alert and show in the agenda. */
export interface CalendarChoice {
  id: string
  name: string
  primary: boolean
  selected: boolean
}

/** A calendar list entry (Google Calendar API v3 `calendarList`; only the fields read). */
export interface CalendarListEntry {
  id?: unknown
  summary?: unknown
  summaryOverride?: unknown
  primary?: unknown
  selected?: unknown
  backgroundColor?: unknown
}

/** The calendar of a list entry, or `undefined` when it has no id. */
export function calendarFromEntry(entry: CalendarListEntry): CalendarInfo | undefined {
  if (typeof entry.id !== 'string' || entry.id === '') return undefined
  const name = [entry.summaryOverride, entry.summary].find(
    (value): value is string => typeof value === 'string' && value !== ''
  )
  const color = typeof entry.backgroundColor === 'string' && COLOR.test(entry.backgroundColor)
    ? entry.backgroundColor.toLowerCase()
    : undefined
  return {
    id: entry.id,
    name: name ?? entry.id,
    primary: entry.primary === true,
    ticked: entry.selected === true,
    ...(color === undefined ? {} : { color })
  }
}

/** A color as `#rrggbb`. */
export const COLOR = /^#[0-9a-f]{6}$/i

/** The primary calendar first, then the others by name. */
export const byPrimaryThenName = (a: CalendarInfo, b: CalendarInfo): number =>
  Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name)

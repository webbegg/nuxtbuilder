/** The main-module channels of the calendar selection (Settings → General). */
export const CALENDAR_CHANNELS = {
  /** Resolves with the account's calendars, as `CalendarChoice[]`, listed again from Google. */
  calendars: 'plugin:google-calendar:calendars',
  /** Selects the calendars whose events alert and show in today's agenda: a list of ids. */
  select: 'plugin:google-calendar:select-calendars'
} as const

/** One of the calendar channels. */
export type CalendarChannel = (typeof CALENDAR_CHANNELS)[keyof typeof CALENDAR_CHANNELS]

/** One of the account's calendars, as synced from Google's calendar list. */
export interface CalendarInfo {
  id: string
  /** The name the user sees in Google Calendar. */
  name: string
  primary: boolean
  /** Whether it is ticked in Google Calendar: the default selection follows these. */
  ticked: boolean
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
}

/** The calendar of a list entry, or `undefined` when it has no id. */
export function calendarFromEntry(entry: CalendarListEntry): CalendarInfo | undefined {
  if (typeof entry.id !== 'string' || entry.id === '') return undefined
  const name = [entry.summaryOverride, entry.summary].find(
    (value): value is string => typeof value === 'string' && value !== ''
  )
  return { id: entry.id, name: name ?? entry.id, primary: entry.primary === true, ticked: entry.selected === true }
}

/** The primary calendar first, then the others by name. */
export const byPrimaryThenName = (a: CalendarInfo, b: CalendarInfo): number =>
  Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name)
